#!/usr/bin/env node
/**
 * The share callables (functions/src/index.ts, Shared) against the Firestore
 * emulator: each handler is run directly (`.run()`), with no functions
 * emulator, so this works where that one can't start.
 *
 *   - making a share: each choice checked, with words for the app; three at
 *     most; the share holds account names, never keys; the keys go where
 *     only the owner's device reads them; the owner's record says so; a link
 *     for 14 days; a wallet the owner manages
 *   - before opening: what the link says; malformed, unknown, expired links
 *   - opening: once, by someone else, with a name; the link then only takes
 *     them back to it; anyone else is told it's taken; the record says who
 *   - changing it (owner): only what's given; what it no longer covers goes
 *     at once; the record lists each change; refusals change nothing
 *   - a new link: only while nobody has opened it, and the same one while it
 *     has a week left
 *   - stopping: the owner or the person it's for; its copy, questions,
 *     links and keys go; the record says who stopped it
 *   - every day (tidyShares): shares past their end end; a last-12-months
 *     share lets its oldest month go; spent links go
 *   - deleting an account (forgetShares): its shares end, the ones it saw
 *     end with a line in their owners' records, its record goes
 *
 * Usage (from the repo):
 *   npx firebase emulators:exec --only firestore --project demo-wallette "node scripts/check-shared-server.mjs"
 */
import { execSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const host = process.env.FIRESTORE_EMULATOR_HOST;
if (!host) {
  console.log('Firestore emulator not running: start this with firebase emulators:exec (see the top of the file).');
  process.exit(1);
}
const project = process.env.GCLOUD_PROJECT || 'demo-wallette';
process.env.GCLOUD_PROJECT = project;
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
execSync('npx tsc -p functions', { cwd: root, stdio: 'inherit' });
const fns = await import(pathToFileURL(join(root, 'functions', 'lib', 'index.js')).href);
const { CODE_ALPHABET } = await import(pathToFileURL(join(root, 'functions', 'lib', 'plans.js')).href);
const { SHARE_REFUSALS: R } = await import(pathToFileURL(join(root, 'functions', 'lib', 'shared.js')).href);

// ── The emulator over REST, as its owner (no rules) ──
const base = `http://${host}/v1/projects/${project}/databases/(default)/documents`;
const headers = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' };
const toRest = v => {
  if (v === null || v === undefined) return { nullValue: null };
  if (v instanceof Date) return { timestampValue: v.toISOString() };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (typeof v === 'string') return { stringValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(toRest) } };
  return { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, toRest(x)])) } };
};
const fromRest = v => {
  if ('nullValue' in v) return null;
  if ('booleanValue' in v) return v.booleanValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return v.doubleValue;
  if ('stringValue' in v) return v.stringValue;
  if ('timestampValue' in v) return { timestamp: v.timestampValue };
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(fromRest);
  if ('mapValue' in v) return Object.fromEntries(Object.entries(v.mapValue.fields || {}).map(([k, x]) => [k, fromRest(x)]));
  return undefined;
};
const put = async (path, data) => {
  const r = await fetch(`${base}/${path}`, { method: 'PATCH', headers, body: JSON.stringify({ fields: toRest(data).mapValue.fields }) });
  if (!r.ok) throw new Error(`put ${path}: ${r.status}`);
};
const get = async path => {
  const r = await fetch(`${base}/${path}`, { headers });
  if (r.status === 404) return null;
  const j = await r.json();
  return fromRest({ mapValue: { fields: j.fields || {} } });
};
const ids = async path => {
  const r = await fetch(`${base}/${path}?pageSize=300`, { headers });
  const j = await r.json();
  return (j.documents || []).map(d => d.name.split('/').pop()).sort();
};
const all = async path => {
  const out = [];
  for (const id of await ids(path)) out.push({ id, ...(await get(`${path}/${id}`)) });
  return out;
};
await fetch(`http://${host}/emulator/v1/projects/${project}/databases/(default)/documents`, { method: 'DELETE' });

// ── Calling the handlers ──
const call = async (name, uid, data) => {
  try {
    return await fns[name].run({ auth: uid ? { uid, token: {} } : undefined, data, rawRequest: {} });
  } catch (e) {
    return { error: e.code ?? String(e.message ?? e) };
  }
};

let failures = 0;
let checks = 0;
const eq = (label, actual, expected) => {
  checks++;
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a !== e) { failures++; console.log(`  FAIL ${label}: got ${a}, expected ${e}`); }
};
const ok = (label, cond, info = '') => {
  checks++;
  if (!cond) { failures++; console.log(`  FAIL ${label}${info ? `: ${info}` : ''}`); }
};

const DAY = 86_400_000;
const indiaDay = (d = new Date()) => new Date(d.getTime() + 330 * 60_000).toISOString().slice(0, 10);
const thisMonth = indiaDay().slice(0, 7);
const dayText = day => { const [y, m, d] = day.split('-').map(Number); return `${d} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][m - 1]} ${y}`; };
const in30 = indiaDay(new Date(Date.now() + 30 * DAY));
const hdfc = 'hdfc-bank:1234';
const log = async uid => (await all(`users/${uid}/shareLog`)).sort((a, b) => a.at.localeCompare(b.at));

// ── Making a share ──────────────────────────────────────────────────────────
const choice = {
  label: 'My CA', ownerName: 'Asha', level: 'entries', period: 'from', from: '2026-01', notes: true,
  untilDay: in30, accounts: [hdfc], accountNames: ['Salary 5010012345'],
};
eq('signed out', (await call('shareCreate', null, choice)).error, 'unauthenticated');
eq('who it\'s for', await call('shareCreate', 'userA', { ...choice, label: ' ' }), { ok: false, message: R['no-label'] });
eq('your name', await call('shareCreate', 'userA', { ...choice, ownerName: '' }), { ok: false, message: R['no-name'] });
eq('how much', await call('shareCreate', 'userA', { ...choice, level: 'everything' }), { ok: false, message: R['bad-level'] });
eq('which months', await call('shareCreate', 'userA', { ...choice, period: 'from', from: '2030-01' }), { ok: false, message: R['bad-period'] });
eq('an end today', await call('shareCreate', 'userA', { ...choice, untilDay: indiaDay() }), { ok: false, message: R['bad-until'] });
eq('21 accounts', await call('shareCreate', 'userA', { ...choice, accounts: Array.from({ length: 21 }, (_, i) => `bank-${i}:1234`) }), { ok: false, message: R['bad-accounts'] });
eq('a wallet that isn\'t yours', await call('shareCreate', 'userA', { ...choice, profile: 'nope' }), { ok: false, message: R['bad-profile'] });
eq('refusals make nothing', [await ids('shares'), await ids('shareInvites'), await ids('users/userA/shareLog')], [[], [], []]);

const s1 = await call('shareCreate', 'userA', choice);
ok('a share and a link to send', s1.ok && typeof s1.shareId === 'string' && typeof s1.code === 'string' && s1.code.length === 10, JSON.stringify(s1));
eq('at /app/shared/', s1.link, `https://wall-ette.com/app/shared/${s1.code}`);
ok('for 14 days', Math.abs(Date.parse(s1.expiresAt) - Date.now() - 14 * DAY) < 60_000);
const doc1 = await get(`shares/${s1.shareId}`);
eq('the share as chosen', [doc1.ownerUid, doc1.ownerName, doc1.label, doc1.level, doc1.period, doc1.from, doc1.notes, doc1.allAccounts, doc1.untilDay],
  ['userA', 'Asha', 'My CA', 'entries', 'from', '2026-01', true, false, in30]);
eq('its accounts by name, with no number', doc1.accountNames, ['Salary']);
ok('ending at the end of that day in India', doc1.until?.timestamp && Date.parse(doc1.until.timestamp) === Date.parse(`${in30}T00:00:00Z`) + DAY - 330 * 60_000, JSON.stringify(doc1.until));
ok('no account key anywhere in the share', !JSON.stringify(doc1).includes('1234') && !('accountKeys' in doc1));
eq('the keys, where only the owner\'s device reads them', await get('users/userA/shareKeys/accounts'), { [s1.shareId]: [hdfc] });
const made = (await log('userA'))[0];
eq('the owner\'s record', [made.event, made.shareId, made.label, made.level, made.period, made.accounts, made.until, made.notes],
  ['created', s1.shareId, 'My CA', 'entries', 'From Jan 2026', 'Salary', dayText(in30), true]);
ok('no account key in the record', !JSON.stringify(made).includes('1234'));
eq('notes only at Every entry', (await get(`shares/${(await call('shareCreate', 'userB', { ...choice, level: 'summary' })).shareId}`)).notes, false);

const s2 = await call('shareCreate', 'userA', { label: 'Adviser', ownerName: 'Asha', level: 'summary', period: 'last12' });
eq('all accounts, the last 12 months, no end', await get(`shares/${s2.shareId}`).then(d => [d.allAccounts, d.accountNames, d.period, 'until' in d]), [true, [], 'last12', false]);
eq('no keys for all accounts', Object.keys(await get('users/userA/shareKeys/accounts')), [s1.shareId]);
const s3 = await call('shareCreate', 'userA', { label: 'Bank', ownerName: 'Asha', level: 'balances', period: 'fy', from: '2025-06' });
eq('a financial year', await get(`shares/${s3.shareId}`).then(d => [d.from, d.to]), ['2025-04', '2026-03']);
eq('three at most', await call('shareCreate', 'userA', { ...choice, label: 'Fourth' }), { ok: false, message: R.limit });
eq('the fourth made nothing', (await all('shares')).filter(s => s.ownerUid === 'userA').length, 3);

// With paid plans on (the release that turns them on): three on Free and Essential, ten with Plus.
await put('planTesters/userP', { since: new Date().toISOString() });
await put('entitlements/userP', { plan: 'plus', cycle: 'monthly', source: 'play', state: 'active', expiresAt: new Date(Date.now() + 20 * DAY).toISOString() });
for (let i = 1; i <= 10; i++) await call('shareCreate', 'userP', { ...choice, label: `Person ${i}` });
eq('Plus: ten people', (await all('shares')).filter(s => s.ownerUid === 'userP').length, 10);
const eleventh = await call('shareCreate', 'userP', { ...choice, label: 'Eleventh' });
ok('…and no more, the most there can be', eleventh.ok === false && /the most there can be/.test(eleventh.message), JSON.stringify(eleventh));
await put('planTesters/userF', { since: new Date().toISOString() });
for (let i = 1; i <= 3; i++) await call('shareCreate', 'userF', { ...choice, label: `Person ${i}` });
const fourthOnFree = await call('shareCreate', 'userF', { ...choice, label: 'Fourth' });
ok('Free: three, then what Plus holds', fourthOnFree.ok === false && /Plus shares with up to 10/.test(fourthOnFree.message), JSON.stringify(fourthOnFree));
await put('entitlements/userE', { plan: 'plus', cycle: 'monthly', source: 'play', state: 'expired', expiresAt: new Date(Date.now() - 10 * DAY).toISOString() });
await put('planTesters/userE', { since: new Date().toISOString() });
for (let i = 1; i <= 4; i++) await call('shareCreate', 'userE', { ...choice, label: `Person ${i}` });
eq('a Plus that ended past the slack: Free\'s three', (await all('shares')).filter(s => s.ownerUid === 'userE').length, 3);

// A wallet the owner manages.
await put('users/userK/profiles/dad', { name: 'Dad', createdAt: new Date().toISOString() });
const sk = await call('shareCreate', 'userK', { label: 'Dad\'s CA', ownerName: 'Kiran', level: 'summary', period: 'last12', profile: 'dad' });
eq('a wallet you manage', (await get(`shares/${sk.shareId}`))?.profile, 'dad');

// ── Before opening ──────────────────────────────────────────────────────────
eq('a malformed link', await call('shareInvitePeek', 'userR', { code: 'abc' }), { ok: false, message: R.malformed });
eq('a link nobody made', await call('shareInvitePeek', 'userR', { code: CODE_ALPHABET[1].repeat(10) }), { ok: false, message: R['not-found'] });
await put(`shareInvites/${CODE_ALPHABET[0].repeat(10)}`, { shareId: s3.shareId, createdBy: 'userA', createdAt: '2026-01-01T00:00:00.000Z', expiresAt: '2026-01-15T00:00:00.000Z' });
eq('an expired link', await call('shareInvitePeek', 'userR', { code: CODE_ALPHABET[0].repeat(10) }), { ok: false, message: R.expired });
eq('what the link says, before opening', await call('shareInvitePeek', 'userR', { code: s1.code.toLowerCase() }), {
  ok: true, shareId: s1.shareId, ownerName: 'Asha', level: 'entries', levelName: 'Every entry', period: 'From Jan 2026',
  accounts: 'Salary', until: dayText(in30), notes: true, already: false, own: false, taken: false,
});
eq('the owner\'s own link says so', (await call('shareInvitePeek', 'userA', { code: s1.code })).own, true);
eq('signed out', (await call('shareInvitePeek', null, { code: s1.code })).error, 'unauthenticated');

// ── Opening ─────────────────────────────────────────────────────────────────
eq('the owner can\'t open it', await call('shareAccept', 'userA', { code: s1.code, name: 'Asha' }), { ok: false, message: R.own });
eq('a name first', await call('shareAccept', 'userR', { code: s1.code, name: '  ' }), { ok: false, message: R['no-name'] });
eq('opens', await call('shareAccept', 'userR', { code: s1.code, name: 'Ravi Kumar' }), { ok: true, shareId: s1.shareId, already: false });
const opened = await get(`shares/${s1.shareId}`);
eq('Ravi sees it, under the name he gave', [opened.viewerUid, opened.viewerName, typeof opened.acceptedAt], ['userR', 'Ravi Kumar', 'string']);
eq('the owner\'s record says who', (await log('userA')).filter(l => l.event === 'opened').map(l => [l.shareId, l.viewerName]), [[s1.shareId, 'Ravi Kumar']]);
eq('the link only takes Ravi back to it', await call('shareAccept', 'userR', { code: s1.code, name: 'Ravi' }), { ok: true, shareId: s1.shareId, already: true });
eq('and says so before opening', (await call('shareInvitePeek', 'userR', { code: s1.code })).already, true);
eq('anyone else is told it\'s taken', await call('shareAccept', 'userM', { code: s1.code, name: 'Meera' }), { ok: false, message: R.taken });
eq('even before opening', await call('shareInvitePeek', 'userM', { code: s1.code }), { ok: false, message: R.taken });
eq('still Ravi\'s', (await get(`shares/${s1.shareId}`)).viewerUid, 'userR');

// ── A new link ──────────────────────────────────────────────────────────────
const again = await call('shareRelink', 'userA', { shareId: s2.shareId });
eq('the same link while it has a week left', again.code, s2.code);
eq('not once it\'s opened', await call('shareRelink', 'userA', { shareId: s1.shareId }), { ok: false, message: 'Ravi Kumar opened it already.' });
eq('only the owner', (await call('shareRelink', 'userR', { shareId: s1.shareId })).error, 'permission-denied');
eq('which share?', (await call('shareRelink', 'userA', { shareId: 'a/b' })).error, 'invalid-argument');
eq('a share that\'s gone', (await call('shareRelink', 'userA', { shareId: 'gone' })).error, 'not-found');

// ── Changing it ─────────────────────────────────────────────────────────────
const copyAt = (id, docId, data) => put(`shares/${id}/data/${docId}`, { updatedAt: new Date().toISOString(), ...data });
await copyAt(s1.shareId, 'balances', { kind: 'balances', asOf: '2026-11-30', accounts: [], total: 0, investing: { in: 0, out: 0 }, borrowing: { in: 0, out: 0 } });
await copyAt(s1.shareId, 'm_2026-02', { kind: 'month', month: '2026-02' });
await copyAt(s1.shareId, `m_${thisMonth}`, { kind: 'month', month: thisMonth });
await copyAt(s1.shareId, `e_${thisMonth}_1`, { kind: 'entries', month: thisMonth, part: 1, entries: [] });
await put(`shares/${s1.shareId}/questions/q1`, { entryId: 'x', month: thisMonth, entry: { d: `${thisMonth}-01`, p: 'Rent', a: 100 }, text: 'What is this?', askedAt: new Date().toISOString() });

eq('only the owner', (await call('shareChange', 'userR', { shareId: s1.shareId, level: 'entries' })).error, 'permission-denied');
eq('a refusal changes nothing', await call('shareChange', 'userA', { shareId: s1.shareId, level: 'all' }), { ok: false, message: R['bad-level'] });
eq('still as it was', (await get(`shares/${s1.shareId}`)).level, 'entries');
eq('a share that\'s gone', await call('shareChange', 'userA', { shareId: 'gone', level: 'summary' }), { ok: false, message: R.gone });
eq('less: Summary', await call('shareChange', 'userA', { shareId: s1.shareId, level: 'summary' }), { ok: true, removed: 1 });
eq('its entries go at once, the rest stays', await ids(`shares/${s1.shareId}/data`), ['balances', 'm_2026-02', `m_${thisMonth}`].sort());
const lessened = await get(`shares/${s1.shareId}`);
eq('notes go with Every entry; who sees it stays', [lessened.level, lessened.notes, lessened.viewerUid, lessened.accountNames, lessened.untilDay], ['summary', false, 'userR', ['Salary'], in30]);
eq('the record lists each change', (await log('userA')).filter(l => l.event === 'changed').map(l => l.changes), [['Level: Every entry to Summary', 'Notes: not shared']]);
eq('all accounts, no end', await call('shareChange', 'userA', { shareId: s1.shareId, accounts: [], untilDay: null }), { ok: true, removed: 0 });
const widened = await get(`shares/${s1.shareId}`);
eq('as changed', [widened.allAccounts, widened.accountNames, 'until' in widened, 'untilDay' in widened], [true, [], false, false]);
eq('its keys go', await get('users/userA/shareKeys/accounts'), {});
eq('recorded', (await log('userA')).filter(l => l.event === 'changed').pop().changes, ['Accounts: Salary to All accounts', `Until: ${dayText(in30)} to Until you stop it`]);
eq('a financial year: the months after it go', await call('shareChange', 'userA', { shareId: s1.shareId, period: 'fy', from: '2025-06' }), { ok: true, removed: thisMonth > '2026-03' ? 1 : 0 });
eq('what\'s left', await ids(`shares/${s1.shareId}/data`), ['balances', 'm_2026-02']);
eq('nothing changed, nothing recorded', [await call('shareChange', 'userA', { shareId: s1.shareId, level: 'summary' }), (await log('userA')).filter(l => l.event === 'changed').length], [{ ok: true, removed: 0 }, 3]);
eq('some accounts again', await call('shareChange', 'userA', { shareId: s1.shareId, accounts: [hdfc, 'cash'], accountNames: ['Salary', 'Cash'] }), { ok: true, removed: 0 });
eq('their keys come back', await get('users/userA/shareKeys/accounts'), { [s1.shareId]: [hdfc, 'cash'] });

// ── Stopping ────────────────────────────────────────────────────────────────
eq('not by someone else', (await call('shareStop', 'userM', { shareId: s1.shareId })).error, 'permission-denied');
eq('Ravi stops seeing it', await call('shareStop', 'userR', { shareId: s1.shareId }), { ok: true });
eq('the share, its copy and its questions go', [await get(`shares/${s1.shareId}`), await ids(`shares/${s1.shareId}/data`), await ids(`shares/${s1.shareId}/questions`)], [null, [], []]);
eq('its links go', (await all('shareInvites')).filter(i => i.shareId === s1.shareId).length, 0);
eq('its keys go', await get('users/userA/shareKeys/accounts'), {});
eq('the record says he left', (await log('userA')).pop().event, 'left');
eq('Asha stops another', await call('shareStop', 'userA', { shareId: s2.shareId }), { ok: true });
eq('recorded as stopped', (await log('userA')).pop().event, 'stopped');
eq('its link stops working', await call('shareInvitePeek', 'userR', { code: s2.code }), { ok: false, message: R['not-found'] });
eq('stopping it again', (await call('shareStop', 'userA', { shareId: s2.shareId })).error, 'not-found');
ok('room for another', (await call('shareCreate', 'userA', { label: 'Sister', ownerName: 'Asha', level: 'balances', period: 'last12' })).ok);

// ── Every day ───────────────────────────────────────────────────────────────
const base0 = { ownerName: 'Tara', label: 'CA', level: 'summary', allAccounts: true, accountNames: [], notes: false, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' };
await put('shares/over', { ...base0, ownerUid: 'userT', viewerUid: 'userR', viewerName: 'Ravi', period: 'from', from: '2026-01', until: new Date(Date.now() - DAY), untilDay: indiaDay(new Date(Date.now() - 2 * DAY)) });
await copyAt('over', 'balances', { kind: 'balances' });
await put('shares/roll', { ...base0, ownerUid: 'userT', period: 'last12', from: '2025-01' });
await copyAt('roll', 'm_2025-06', { kind: 'month' });
await copyAt('roll', `m_${thisMonth}`, { kind: 'month' });
await put('shares/lasting', { ...base0, ownerUid: 'userT', period: 'from', from: '2026-01', until: new Date(Date.now() + 5 * DAY), untilDay: indiaDay(new Date(Date.now() + 5 * DAY)) });
await put(`shareInvites/${CODE_ALPHABET[2].repeat(10)}`, { shareId: 'lasting', createdBy: 'userT', createdAt: '2026-01-01T00:00:00.000Z', expiresAt: '2026-01-15T00:00:00.000Z' });
await fns.tidyShares.run({});
eq('a share past its end ends, with its copy', [await get('shares/over'), await ids('shares/over/data')], [null, []]);
eq('its owner\'s record says it ended', (await log('userT')).map(l => [l.event, l.shareId]), [['ended', 'over']]);
eq('a last-12-months share lets its oldest month go', await ids('shares/roll/data'), [`m_${thisMonth}`]);
ok('one still lasting stays', !!(await get('shares/lasting')));
eq('spent links go', await get(`shareInvites/${CODE_ALPHABET[2].repeat(10)}`), null);

// ── Deleting an account ─────────────────────────────────────────────────────
const k2 = await call('shareCreate', 'userK', { label: 'Planner', ownerName: 'Kiran', level: 'entries', period: 'last12', accounts: [hdfc], accountNames: ['Main'] });
await copyAt(k2.shareId, 'balances', { kind: 'balances' });
await put('shares/seenByK', { ...base0, ownerUid: 'userT', viewerUid: 'userK', viewerName: 'Kiran', period: 'from', from: '2026-01' });
await fns.forgetShares.run({ params: { uid: 'userK' }, data: undefined });
eq('the shares it made go, with their copies', [await get(`shares/${k2.shareId}`), await get(`shares/${sk.shareId}`), await ids(`shares/${k2.shareId}/data`)], [null, null, []]);
eq('and their links', (await all('shareInvites')).filter(i => i.createdBy === 'userK').length, 0);
eq('the ones it saw end', await get('shares/seenByK'), null);
eq('their owners\' records say so', (await log('userT')).pop(), { ...(await log('userT')).pop(), event: 'left', shareId: 'seenByK', viewerName: 'Kiran' });
eq('its own record and keys go', [await ids('users/userK/shareLog'), await get('users/userK/shareKeys/accounts')], [[], null]);
ok('others\' shares stay', !!(await get('shares/lasting')) && !!(await get(`shares/${s3.shareId}`)));

console.log(failures ? `\n${failures} of ${checks} shared server checks failed` : `\nAll ${checks} shared server checks passed`);
process.exit(failures ? 1 : 0);
