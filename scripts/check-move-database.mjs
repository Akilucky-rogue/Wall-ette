#!/usr/bin/env node
/**
 * The copy of the database to Mumbai (scripts/move-database.mjs), between two
 * databases on the Firestore emulator, with made-up documents. Checks:
 *   - every document arrives exactly as it is: every kind of value (5 and 5.0
 *     apart, times to the microsecond, bytes, places), ids with spaces and
 *     other scripts, documents under a parent that doesn't exist
 *   - the old database is only ever read
 *   - run again, it writes nothing; then it brings only what changed there
 *   - what people did in Mumbai since is never undone: not a change, a new
 *     document or a deletion; a document changed on both sides is left and named
 *   - a change made in Mumbai while it copies isn't lost either
 *   - without its notes of the last run (another computer) it overwrites nothing
 *   - it won't start until the new database is in Mumbai with its index setting
 *   - it names documents without printing whole account ids
 *
 * Usage (from the repo):
 *   npx firebase emulators:exec --only firestore --project demo-wallette "node scripts/check-move-database.mjs"
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const host = process.env.FIRESTORE_EMULATOR_HOST;
if (!host) {
  console.log('Firestore emulator not running: start this with firebase emulators:exec (see the top of the file).');
  process.exit(1);
}
const project = 'demo-move';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const { copy, compare, ready, shortened } = await import(pathToFileURL(join(root, 'scripts', 'move-database.mjs')).href);
const tmp = mkdtempSync(join(tmpdir(), 'wallette-move-'));

let failures = 0;
let checks = 0;
const eq = (label, actual, expected) => {
  checks++;
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a !== e) { failures++; console.log(`  FAIL ${label}: got ${a?.slice(0, 400)}, expected ${e?.slice(0, 400)}`); }
};

const headers = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' };
const base = db => `http://${host}/v1/projects/${project}/databases/${db}/documents`;
const path = p => p.split('/').map(encodeURIComponent).join('/');
const put = async (db, p, fields) => {
  const r = await fetch(`${base(db)}/${path(p)}`, { method: 'PATCH', headers, body: JSON.stringify({ fields }) });
  if (!r.ok) throw new Error(`put ${p}: ${r.status} ${await r.text()}`);
};
const del = async (db, p) => { await fetch(`${base(db)}/${path(p)}`, { method: 'DELETE', headers }); };
const get = async (db, p) => {
  const r = await fetch(`${base(db)}/${path(p)}`, { headers });
  if (r.status === 404) return null;
  const d = await r.json();
  return { fields: d.fields ?? {}, at: d.updateTime };
};
const wipe = async () => { for (const db of ['(default)', 'mumbai']) await fetch(`http://${host}/emulator/v1/projects/${project}/databases/${db}/documents`, { method: 'DELETE' }); };
const text = s => ({ stringValue: s });
const run = (notes, more = {}) => copy({ project, notes: join(tmp, notes), say: () => {}, ...more });
const look = notes => compare({ project, notes: join(tmp, notes), say: () => {} });
const brief = r => ({ copied: r.copied, removed: r.removed, same: r.same, there: r.newerThere, clash: r.clash });

const DIYA = 'a1B2c3D4e5F6g7H8i9J0k1L2m3N4', RAVI = 'z9Y8x7W6v5U4t3S2r1Q0p9O8n7M6';
await wipe();

// ── Everything, exactly ──────────────────────────────────────────────────────
const every = {
  text: text('ज़ेबरा ₹ “quoted” \u0000 end'), empty: text(''), yes: { booleanValue: true }, none: { nullValue: null },
  five: { integerValue: '5' }, fiveAndNothing: { doubleValue: 5 }, half: { doubleValue: 0.1 }, big: { integerValue: '9007199254740993' }, below: { doubleValue: -0.5 },
  notANumber: { doubleValue: 'NaN' }, endless: { doubleValue: '-Infinity' },
  at: { timestampValue: '2026-12-24T07:34:49.398194Z' }, bytes: { bytesValue: 'AAECAwQ=' }, place: { geoPointValue: { latitude: 19.076, longitude: 72.8777 } },
  friend: { referenceValue: `projects/${project}/databases/(default)/documents/users/${RAVI}` },
  list: { arrayValue: { values: [text('a'), { integerValue: '1' }, { mapValue: { fields: { deep: { doubleValue: 2 }, to: { referenceValue: `projects/${project}/databases/(default)/documents/config/app` } } } }] } },
  emptyList: { arrayValue: {} }, emptyMap: { mapValue: {} },
  entries: { mapValue: { fields: { 'e-1': { mapValue: { fields: { amount: { doubleValue: 1200.5 }, date: text('2026-12-04') } } }, 'odd key.with `marks`': { integerValue: '1' } } } },
};
await put('(default)', `users/${DIYA}`, { email: text('diya@example.com') });
await put('(default)', `users/${DIYA}/months/2026-12`, every);
await put('(default)', `users/${DIYA}/months/2026-11`, {});
await put('(default)', `users/${RAVI}/settings/preferences`, { currency: text('INR') }); // users/RAVI itself doesn't exist
await put('(default)', 'config/app', { plansLive: { booleanValue: false } });
await put('(default)', `users/${DIYA}/profiles/p1/months/2026-12`, { entries: { mapValue: { fields: {} } } });
await put('(default)', 'hubGroups/गोवा ट्रिप/items/a b%2Fc', { note: text('x') });
const before = await get('(default)', `users/${DIYA}/months/2026-12`);

const first = await run('a.json');
eq('everything is copied', brief(first), { copied: 7, removed: 0, same: 0, there: 0, clash: [] });
eq('and both sides then hold the same', brief(await look('a.json')), { copied: 0, removed: 0, same: 7, there: 0, clash: [] });
const arrived = await get('mumbai', `users/${DIYA}/months/2026-12`);
const moved = JSON.parse(JSON.stringify(before.fields).replaceAll('databases/(default)', 'databases/mumbai'));
eq('each value exactly as it was, its links now to Mumbai', arrived.fields, moved);
eq('5 and 5.0 stay apart', [arrived.fields.five, arrived.fields.fiveAndNothing], [{ integerValue: '5' }, { doubleValue: 5 }]);
eq('an empty document too', (await get('mumbai', `users/${DIYA}/months/2026-11`))?.fields, {});
eq("a document whose parent doesn't exist", (await get('mumbai', `users/${RAVI}/settings/preferences`))?.fields, { currency: text('INR') });
eq('…whose parent still does not', await get('mumbai', `users/${RAVI}`), null);
eq('any id', (await get('mumbai', 'hubGroups/गोवा ट्रिप/items/a b%2Fc'))?.fields, { note: text('x') });
eq('the old database was only read', (await get('(default)', `users/${DIYA}/months/2026-12`)).at, before.at);

// ── Again, and what changed since ────────────────────────────────────────────
eq('run again, it writes nothing', [brief(await run('a.json')), (await get('mumbai', `users/${DIYA}/months/2026-12`)).at], [{ copied: 0, removed: 0, same: 7, there: 0, clash: [] }, arrived.at]);
await put('(default)', 'config/app', { plansLive: { booleanValue: false }, childAccounts: { booleanValue: true } });
await put('(default)', `users/${RAVI}`, { email: text('ravi@example.com') });
await del('(default)', `users/${DIYA}/months/2026-11`);
eq('a change, a new one and a deletion there come over', brief(await run('a.json')), { copied: 2, removed: 1, same: 5, there: 0, clash: [] });
eq('as they are', [(await get('mumbai', 'config/app')).fields.childAccounts, (await get('mumbai', `users/${RAVI}`))?.fields, await get('mumbai', `users/${DIYA}/months/2026-11`)],
  [{ booleanValue: true }, { email: text('ravi@example.com') }, null]);

// ── What people did in Mumbai stands ─────────────────────────────────────────
await put('mumbai', 'config/app', { plansLive: { booleanValue: true } });
await put('mumbai', `users/${DIYA}/months/2027-01`, { entries: { mapValue: { fields: {} } } });
await del('mumbai', `users/${RAVI}/settings/preferences`);
eq('a change, a new document and a deletion made there are left alone', brief(await run('a.json')), { copied: 0, removed: 0, same: 5, there: 3, clash: [] });
eq('…all three', [(await get('mumbai', 'config/app')).fields, !!(await get('mumbai', `users/${DIYA}/months/2027-01`)), await get('mumbai', `users/${RAVI}/settings/preferences`)],
  [{ plansLive: { booleanValue: true } }, true, null]);

await put('(default)', 'config/app', { plansLive: { booleanValue: false }, note: text('old side') });
await put('(default)', `users/${RAVI}/settings/preferences`, { currency: text('USD') });
await put('mumbai', `users/${DIYA}`, { email: text('new@example.com') });
await del('(default)', `users/${DIYA}`);
const clash = await run('a.json');
eq('changed on both sides: left, and named', brief(clash), { copied: 0, removed: 0, same: 4, there: 1, clash: ['config/app', `users/${DIYA}`, `users/${RAVI}/settings/preferences`] });
eq('…as Mumbai has them', [(await get('mumbai', 'config/app')).fields, (await get('mumbai', `users/${DIYA}`)).fields, await get('mumbai', `users/${RAVI}/settings/preferences`)],
  [{ plansLive: { booleanValue: true } }, { email: text('new@example.com') }, null]);

// ── A change made there in the middle of a copy ──────────────────────────────
await put('(default)', `users/${DIYA}/months/2026-12`, { entries: { mapValue: { fields: { late: text('old phone') } } } });
await put('(default)', `users/${DIYA}/profiles/p2`, { name: text('from the old side') });
const middle = await run('a.json', {
  beforeWriting: async () => { await put('mumbai', `users/${DIYA}/months/2026-12`, { entries: { mapValue: { fields: { now: text('new app') } } } }); await put('mumbai', `users/${DIYA}/profiles/p2`, { name: text('just made') }); },
});
eq("it isn't overwritten", [middle.copied, (await get('mumbai', `users/${DIYA}/months/2026-12`)).fields.entries.mapValue.fields, (await get('mumbai', `users/${DIYA}/profiles/p2`)).fields],
  [0, { now: text('new app') }, { name: text('just made') }]);
eq('and the next run names it', (await run('a.json')).clash.includes(`users/${DIYA}/months/2026-12`), true);

// ── Another computer, without the notes ──────────────────────────────────────
await wipe();
await put('(default)', 'config/app', { a: text('1') });
await put('(default)', 'config/students', { b: text('1') });
await run('b.json');
await put('mumbai', 'config/students', { b: text('2') });
eq('what matches is known again, what differs is left and named', brief(await run('c.json')), { copied: 0, removed: 0, same: 1, there: 0, clash: ['config/students'] });
await put('(default)', 'config/app', { a: text('3') });
eq('and it can bring changes from then on', [brief(await run('c.json')).copied, (await get('mumbai', 'config/app')).fields], [1, { a: text('3') }]);

// ── The last start, noted by both versions ───────────────────────────────────
await wipe();
const account = (at, platform, more = {}) => ({ email: text('diya@example.com'), lastLogin: { timestampValue: at }, platform: text(platform), ...more });
await put('(default)', `users/${DIYA}`, account('2026-12-24T06:00:00Z', 'Linux armv8l'));
eq('an account is copied whole', [brief(await run('e.json')).copied, (await get('mumbai', `users/${DIYA}`)).fields], [1, account('2026-12-24T06:00:00Z', 'Linux armv8l')]);
await put('(default)', `users/${DIYA}`, account('2026-12-24T07:00:00Z', 'Linux armv8l'));
await put('mumbai', `users/${DIYA}`, account('2026-12-24T08:00:00Z', 'Win32'));
eq('opened in both versions since: no difference worth a name', brief(await run('e.json')), { copied: 0, removed: 0, same: 1, there: 0, clash: [] });
eq('nor on another computer', brief(await run('f.json')).clash, []);
await put('mumbai', `users/${DIYA}`, account('2026-12-24T09:00:00Z', 'Win32', { terms: text('2026-12-24') }));
await put('(default)', `users/${DIYA}`, account('2026-12-24T09:30:00Z', 'Win32', { terms: text('2026-12-06') }));
eq('anything else that differs still has one', brief(await run('e.json')).clash, [`users/${DIYA}`]);

// ── Again every minute ───────────────────────────────────────────────────────
{
  const said = [];
  const quiet = known => copy({ project, notes: join(tmp, 'e.json'), say: line => said.push(line), known });
  const one = await quiet();
  const count = said.length;
  eq('what differs on both sides is named', said.some(l => l.includes('users/a1B2…')), true);
  await quiet(one.clash);
  eq('…once, not every minute', said.slice(count), ['Nothing new to copy.']);
}

// ── Many documents ───────────────────────────────────────────────────────────
await wipe();
for (let i = 0; i < 700; i += 100) await Promise.all(Array.from({ length: 100 }, (_, k) => put('(default)', `mail/m${String(i + k).padStart(4, '0')}`, { n: { integerValue: String(i + k) } })));
eq('700 of them, over several pages and batches', brief(await run('d.json')), { copied: 700, removed: 0, same: 0, there: 0, clash: [] });
eq('all there', brief(await look('d.json')).same, 700);

// ── Before it starts ─────────────────────────────────────────────────────────
const answers = (database, field) => async url => (/databases\/mumbai$/.test(url) ? database : /fields\/entries$/.test(url) ? field : null);
const rightPlace = { locationId: 'asia-south1', type: 'FIRESTORE_NATIVE' }, unindexed = { indexConfig: {} };
eq('ready', await ready(answers(rightPlace, unindexed)), null);
eq('no database yet', /isn't there yet/.test(await ready(answers(null, unindexed))), true);
eq('one made in the US by mistake', /nam5, not in Mumbai/.test(await ready(answers({ ...rightPlace, locationId: 'nam5' }, unindexed))), true);
eq('its index setting not deployed', /deploy --only firestore/.test(await ready(answers(rightPlace, { indexConfig: { indexes: [{}], usesAncestorConfig: true } }))), true);

eq('a document is named without the whole account id', [shortened(`users/${DIYA}/months/2026-12`), shortened('config/app'), shortened(`families/fam1/members/${RAVI}~p1`)], ['users/a1B2…/months/2026-12', 'config/app', 'families/fam1/members/z9Y8…~p1']);

await wipe();
rmSync(tmp, { recursive: true, force: true });
console.log(failures ? `\n${failures} of ${checks} checks failed` : `All ${checks} move checks passed`);
process.exit(failures ? 1 : 0);
