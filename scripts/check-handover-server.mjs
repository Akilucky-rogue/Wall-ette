#!/usr/bin/env node
/**
 * Handing a family member's profile over to their own account (from 1.13.0;
 * functions/src/index.ts handoverCreate, handoverCancel, handoverPeek,
 * handoverAccept, with functions/src/handover.ts) against the Firestore
 * emulator, each handler run directly (`.run()`).
 *
 *   - making a link: your name, a profile you manage, a family member's
 *     (not a business's); /app/handover/, 14 days; the same link again
 *   - before taking it: what it gives (entries, since when, accounts) and
 *     whether this account can take it (its own wallet empty); your own
 *     link, an unknown one
 *   - taking it: an account with entries can't; the wallet's months and
 *     settings become this account's (its own name, set-up and two-step
 *     sign-in kept, or the profile's name if it had none); its place in
 *     the family becomes this account's, months and all; shares of it end
 *     in its manager's record; the profile goes, wallet and links; the link
 *     says it's done, and nobody else can take it
 *   - a second try after a step failed carries on without copying again;
 *     after the profile went, it only finishes
 *   - an account already in a family takes the wallet but not the place
 *   - stopping links; every day, links nobody took go; deleting an account
 *     takes the links it made
 *
 * Usage (from the repo):
 *   npx firebase emulators:exec --only firestore --project demo-wallette "node scripts/check-handover-server.mjs"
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
const { HANDOVER_REFUSALS: R } = await import(pathToFileURL(join(root, 'functions', 'lib', 'handover.js')).href);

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
const AT = '2026-11-01T00:00:00.000Z';
const entries = (n, month) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`${month}-e${i}`, { amount: 100 + i, type: 'EXPENSE', category: 'Groceries', date: `${month}-0${1 + (i % 9)}` }]));

// ── A family with Asha's profile Riya in it, and a share of Riya's wallet ──
await put('users/asha/profiles/riya', { name: 'Riya', type: 'family', relation: 'child', allowance: 200000, createdAt: AT, updatedAt: AT });
await put('users/asha/profiles/riya/settings/preferences', {
  entriesIn: 'months', currency: 'INR', profileName: 'Riya', onboarding: { version: 1, done: true, at: AT, listDismissed: true },
  accounts: { 'sbi:1234': { bank: 'SBI', last4: '1234', opening: 500 }, cash: { bank: 'Cash', opening: 0 } },
  budgets: { Dining: 2000 }, payeeRules: [{ id: 'r1', match: 'canteen', kind: 'counts', category: 'Dining' }], payDay: 5,
});
await put('users/asha/profiles/riya/months/2026-09', { entries: entries(3, '2026-09') });
await put('users/asha/profiles/riya/months/2026-10', { entries: entries(4, '2026-10') });
await put('users/asha/profiles/riya/months/2026-11', { entries: {} });
await put('users/asha/profiles/biz', { name: 'Studio', type: 'business', does: 'shop', form: 'llp', createdAt: AT, updatedAt: AT });
await put('families/fam1', { name: 'Raos', createdBy: 'asha', ownerUid: 'asha', memberUids: ['asha'], createdAt: AT, updatedAt: AT });
await put('families/fam1/members/asha', { name: 'Asha', role: 'owner', share: 'totals', shareFrom: '2026-09', joinedAt: AT, updatedAt: AT });
await put('families/fam1/members/asha~riya', { name: 'Riya', role: 'profile', managedBy: 'asha', share: 'entries', shareFrom: '2026-09', joinedAt: AT, updatedAt: AT });
const famMonth = (member, month) => ({ member, month, level: 'entries', spent: 30000, in: 0, family: 0, household: 0, byCategory: { Dining: 30000 }, entries: [], updatedAt: AT });
await put('families/fam1/months/asha~riya_2026-10', famMonth('asha~riya', '2026-10'));
await put('families/fam1/months/asha~riya_2026-11', famMonth('asha~riya', '2026-11'));
await put('families/fam1/months/asha_2026-11', famMonth('asha', '2026-11'));
await put('shares/riyaShare', { ownerUid: 'asha', ownerName: 'Asha', label: 'Tutor', profile: 'riya', level: 'summary', allAccounts: true, accountNames: [], period: 'last12', from: '2026-01', notes: false, createdAt: AT, updatedAt: AT });
await put('shares/riyaShare/data/balances', { kind: 'balances' });
await put('shares/ownShare', { ownerUid: 'asha', ownerName: 'Asha', label: 'CA', level: 'summary', allAccounts: true, accountNames: [], period: 'last12', from: '2026-01', notes: false, createdAt: AT, updatedAt: AT });

// ── Making a link ───────────────────────────────────────────────────────────
eq('signed out', (await call('handoverCreate', null, { profile: 'riya', fromName: 'Amma' })).error, 'unauthenticated');
eq('your name', await call('handoverCreate', 'asha', { profile: 'riya', fromName: ' ' }), { ok: false, message: R['no-name'] });
eq('a profile you manage', await call('handoverCreate', 'asha', { profile: 'nope', fromName: 'Amma' }), { ok: false, message: R['no-profile'] });
eq('someone else\'s', await call('handoverCreate', 'ravi', { profile: 'riya', fromName: 'Amma' }), { ok: false, message: R['no-profile'] });
eq('a business stays', await call('handoverCreate', 'asha', { profile: 'biz', fromName: 'Amma' }), { ok: false, message: R['not-family'] });
eq('refusals make nothing', await ids('handovers'), []);
const h1 = await call('handoverCreate', 'asha', { profile: 'riya', fromName: 'Amma' });
ok('a link', h1.ok && /^[A-Z0-9]{10}$/.test(h1.code), JSON.stringify(h1));
eq('at /app/handover/', h1.link, `https://wall-ette.com/app/handover/${h1.code}`);
ok('for 14 days', Math.abs(Date.parse(h1.expiresAt) - Date.now() - 14 * DAY) < 60_000);
const doc1 = await get(`handovers/${h1.code}`);
eq('the link as made', [doc1.from, doc1.fromName, doc1.profile, doc1.name, doc1.usedBy ?? null], ['asha', 'Amma', 'riya', 'Riya', null]);
const again = await call('handoverCreate', 'asha', { profile: 'riya', fromName: 'Mummy' });
eq('the same link again, the new name kept', [again.code, (await get(`handovers/${h1.code}`)).fromName], [h1.code, 'Mummy']);

// ── Before taking it ────────────────────────────────────────────────────────
eq('a code that isn\'t one', await call('handoverPeek', 'ravi', { code: 'abc' }), { ok: false, message: R.malformed });
eq('an unknown link', await call('handoverPeek', 'ravi', { code: 'K7QM2XPAHD' }), { ok: false, message: R['not-found'] });
eq('your own link', await call('handoverPeek', 'asha', { code: h1.code }), { ok: false, message: R.own });
const peek = await call('handoverPeek', 'riyaNew', { code: h1.code });
eq('what it gives', [peek.ok, peek.fromName, peek.name, peek.entries, peek.first, peek.accounts, peek.ready, peek.why],
  [true, 'Mummy', 'Riya', 7, '2026-09', 2, true, null]);
await put('users/busy/months/2026-11', { entries: entries(1, '2026-11') });
const busyPeek = await call('handoverPeek', 'busy', { code: h1.code });
eq('an account with entries can\'t take it', [busyPeek.ok, busyPeek.ready, busyPeek.why], [true, false, R['not-empty']]);
await put('users/oldLayout/transactions/t1', { amount: 5 });
eq('nor one with entries the old way', (await call('handoverPeek', 'oldLayout', { code: h1.code })).ready, false);
await put('users/emptyMonths/months/2026-11', { entries: {} });
eq('empty months are empty', (await call('handoverPeek', 'emptyMonths', { code: h1.code })).ready, true);

// ── Taking it ───────────────────────────────────────────────────────────────
eq('the account with entries is refused', await call('handoverAccept', 'busy', { code: h1.code }), { ok: false, message: R['not-empty'] });
eq('and nothing moved', [(await get(`handovers/${h1.code}`)).usedBy ?? null, !!(await get('users/asha/profiles/riya'))], [null, true]);
eq('nor can its manager take it', await call('handoverAccept', 'asha', { code: h1.code }), { ok: false, message: R.own });
await put('users/riyaNew/settings/preferences', { mfaEnabled: true, hubShares: false, currency: 'USD', dailyLimit: 9 });
const taken = await call('handoverAccept', 'riyaNew', { code: h1.code });
eq('taken', taken, { ok: true, name: 'Riya', months: 3 });
eq('its months are hers', await ids('users/riyaNew/months'), ['2026-09', '2026-10', '2026-11']);
eq('entry for entry', Object.keys((await get('users/riyaNew/months/2026-10')).entries).length, 4);
const prefs = await get('users/riyaNew/settings/preferences');
eq('the wallet\'s settings, hers kept', [prefs.currency, prefs.payDay, prefs.budgets, Object.keys(prefs.accounts).sort(), prefs.payeeRules.length, prefs.entriesIn, prefs.mfaEnabled, prefs.hubShares, 'dailyLimit' in prefs],
  ['INR', 5, { Dining: 2000 }, ['cash', 'sbi:1234'], 1, 'months', true, false, false]);
eq('set up, with the profile\'s name as hers', [prefs.onboarding.done, prefs.profileName], [true, 'Riya']);
eq('the family: she\'s in it in the profile\'s place', [(await get('families/fam1')).memberUids, await get('families/fam1/members/asha~riya')], [['asha', 'riyaNew'], null]);
const riyaMember = await get('families/fam1/members/riyaNew');
eq('sharing as the profile did', [riyaMember.role, riyaMember.name, riyaMember.share, riyaMember.shareFrom], ['member', 'Riya', 'entries', '2026-09']);
eq('her months in it, under her', await ids('families/fam1/months'), ['asha_2026-11', 'riyaNew_2026-10', 'riyaNew_2026-11']);
eq('as hers', (await get('families/fam1/months/riyaNew_2026-10')).member, 'riyaNew');
eq('the share of it ends', [await get('shares/riyaShare'), await ids('shares/riyaShare/data')], [null, []]);
eq('in its manager\'s record', (await all('users/asha/shareLog')).map(l => [l.event, l.shareId]), [['ended', 'riyaShare']]);
ok('her manager\'s other share stays', !!(await get('shares/ownShare')));
eq('the profile goes, wallet and all', [await get('users/asha/profiles/riya'), await ids('users/asha/profiles/riya/months'), await ids('users/asha/profiles/riya/settings')], [null, [], []]);
ok('the business stays', !!(await get('users/asha/profiles/biz')));
const doneDoc = await get(`handovers/${h1.code}`);
eq('the link says it\'s done', [doneDoc.usedBy, doneDoc.state, doneDoc.copied, typeof doneDoc.doneAt], ['riyaNew', 'done', true, 'string']);
eq('nobody else can take it', await call('handoverAccept', 'other', { code: h1.code }), { ok: false, message: R.taken });
eq('nor she again', await call('handoverPeek', 'riyaNew', { code: h1.code }), { ok: false, message: R.done });

// ── A second try ────────────────────────────────────────────────────────────
await put('users/asha/profiles/dadi', { name: 'Dadi', type: 'family', createdAt: AT, updatedAt: AT });
await put('users/asha/profiles/dadi/settings/preferences', { entriesIn: 'months', currency: 'INR', profileName: 'Dadi', budgets: { Pharmacy: 1500 } });
await put('users/asha/profiles/dadi/months/2026-11', { entries: entries(2, '2026-11') });
const h2 = await call('handoverCreate', 'asha', { profile: 'dadi', fromName: 'Asha' });
// Copied before, then something failed; since then she's added an entry of her own.
await put(`handovers/${h2.code}`, { ...(await get(`handovers/${h2.code}`)), usedBy: 'dadiNew', state: 'moving', copied: true });
await put('users/dadiNew/months/2026-11', { entries: entries(3, '2026-11') });
await put('users/dadiNew/settings/preferences', { currency: 'INR', budgets: { Pharmacy: 9999 }, profileName: 'Dadi Rao' });
const retry = await call('handoverAccept', 'dadiNew', { code: h2.code });
eq('a second try carries on', [retry.ok, retry.months], [true, 0]);
eq('without copying over what she has since', [Object.keys((await get('users/dadiNew/months/2026-11')).entries).length, (await get('users/dadiNew/settings/preferences')).budgets.Pharmacy], [3, 9999]);
eq('and finishes', [await get('users/asha/profiles/dadi'), (await get(`handovers/${h2.code}`)).state], [null, 'done']);
await put('users/asha/profiles/nani', { name: 'Nani', type: 'family', createdAt: AT, updatedAt: AT });
const h3 = await call('handoverCreate', 'asha', { profile: 'nani', fromName: 'Asha' });
await put(`handovers/${h3.code}`, { ...(await get(`handovers/${h3.code}`)), usedBy: 'naniNew', state: 'moving', copied: true });
await put('users/naniNew/months/2026-11', { entries: entries(2, '2026-11') });
await fetch(`${base}/users/asha/profiles/nani`, { method: 'DELETE', headers });
eq('after the profile went, it only finishes', [await call('handoverAccept', 'naniNew', { code: h3.code }), (await get(`handovers/${h3.code}`)).state], [{ ok: true, name: 'Nani', months: 0 }, 'done']);

// ── Already in a family ─────────────────────────────────────────────────────
await put('users/asha/profiles/kabir', { name: 'Kabir', type: 'family', createdAt: AT, updatedAt: AT });
await put('families/fam1/members/asha~kabir', { name: 'Kabir', role: 'profile', managedBy: 'asha', share: 'totals', shareFrom: '2026-11', joinedAt: AT, updatedAt: AT });
await put('families/fam1/months/asha~kabir_2026-11', famMonth('asha~kabir', '2026-11'));
await put('families/fam2', { name: 'Others', createdBy: 'kabirNew', ownerUid: 'kabirNew', memberUids: ['kabirNew'], createdAt: AT, updatedAt: AT });
const h4 = await call('handoverCreate', 'asha', { profile: 'kabir', fromName: 'Asha' });
eq('one already in a family takes the wallet', (await call('handoverAccept', 'kabirNew', { code: h4.code })).ok, true);
eq('but not the place: the profile just leaves', [(await get('families/fam1')).memberUids, await get('families/fam1/members/asha~kabir'), await get('families/fam1/members/kabirNew'), (await ids('families/fam1/months')).filter(i => i.includes('kabir'))],
  [['asha', 'riyaNew'], null, null, []]);

// ── Stopping, tidying, deleting ─────────────────────────────────────────────
await put('users/asha/profiles/meera', { name: 'Meera', type: 'family', createdAt: AT, updatedAt: AT });
const h5 = await call('handoverCreate', 'asha', { profile: 'meera', fromName: 'Asha' });
eq('stopping a link', [await call('handoverCancel', 'asha', { profile: 'meera' }), await get(`handovers/${h5.code}`)], [{ ok: true, stopped: 1 }, null]);
eq('only your own', (await call('handoverCancel', 'ravi', { profile: 'riya' })).stopped, 0);
const h6 = await call('handoverCreate', 'asha', { profile: 'meera', fromName: 'Asha' });
await put(`handovers/${h6.code}`, { ...(await get(`handovers/${h6.code}`)), expiresAt: '2026-01-01T00:00:00.000Z' });
await fns.tidyShares.run({});
eq('every day, a link nobody took goes; taken ones stay', [await get(`handovers/${h6.code}`), !!(await get(`handovers/${h1.code}`))], [null, true]);
const h7 = await call('handoverCreate', 'asha', { profile: 'meera', fromName: 'Asha' });
await fns.forgetShares.run({ params: { uid: 'asha' }, data: undefined });
eq('deleting the account takes the links it made', [await get(`handovers/${h7.code}`), await get(`handovers/${h1.code}`)], [null, null]);

console.log(failures ? `\n${failures} of ${checks} hand-over server checks failed` : `\nAll ${checks} hand-over server checks passed`);
process.exit(failures ? 1 : 0);
