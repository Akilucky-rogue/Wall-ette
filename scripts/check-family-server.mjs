#!/usr/bin/env node
/**
 * The family callables (functions/src/index.ts, from 1.9.0) against the
 * Firestore emulator: each handler is run directly (`.run()`), with no
 * functions emulator, so this works where that one can't start.
 *
 *   - links: the owner's only; the same link comes back; turned off, expired,
 *     malformed and gone links are refused with words for the app
 *   - joining: once, with a name and a share choice; refused in another
 *     family and past 10
 *   - removing (owner) and leaving: the member, the months they shared and
 *     the links they made go; an owner hands over to the longest in; the
 *     last one out deletes the family, its months and its links
 *   - deleting an account (forgetFamily) is leaving
 *   - profiles: taken out by their account or the owner, never by another
 *     member; leaving takes yours with you; deleting an account deletes its
 *     profiles, its bank set-ups and its settings (forgetProfiles); a deleted profile leaves its family
 *     (forgetProfileInFamily)
 *   - Splitz, on the same deletion (forgetHub): the groups others are in keep
 *     their history, and the name in it becomes "Former member"; a pair, which
 *     was called by it, too
 *
 * Usage (from the repo):
 *   npx firebase emulators:exec --only firestore --project demo-wallette "node scripts/check-family-server.mjs"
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
const { FAMILY_REFUSALS: R } = await import(pathToFileURL(join(root, 'functions', 'lib', 'family.js')).href);

// ── The emulator over REST, as its owner (no rules) ──
const base = `http://${host}/v1/projects/${project}/databases/mumbai/documents`;
const headers = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' };
const toRest = v => {
  if (v === null || v === undefined) return { nullValue: null };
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
  if ('timestampValue' in v) return v.timestampValue;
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
await fetch(`http://${host}/emulator/v1/projects/${project}/databases/mumbai/documents`, { method: 'DELETE' });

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

// A family as the app starts it (services/familyStore.ts): its one account.
const start = async (id, uid, name, memberName) => {
  const at = '2026-11-01T00:00:00.000Z';
  await put(`families/${id}`, { name, createdBy: uid, ownerUid: uid, memberUids: [uid], createdAt: at, updatedAt: at });
  await put(`families/${id}/members/${uid}`, { name: memberName, role: 'owner', share: 'totals', shareFrom: '2026-11', joinedAt: at, updatedAt: at });
};
const month = (uid, m) => ({ member: uid, month: m, level: 'totals', spent: 120000, in: 500000, family: 0, household: 0, byCategory: { Groceries: 120000 }, updatedAt: '2026-11-20T00:00:00.000Z' });

// ── Links ──
await start('fam1', 'userA', 'The Raos', 'Asha');
eq('signed out', (await call('familyInvite', null, { familyId: 'fam1' })).error, 'unauthenticated');
const first = await call('familyInvite', 'userA', { familyId: 'fam1' });
ok('the owner gets a link', typeof first.code === 'string' && first.code.length === 10, JSON.stringify(first));
eq('at /app/family/', first.link, `https://wall-ette.com/app/family/${first.code}`);
ok('for 14 days', Math.abs(Date.parse(first.expiresAt) - Date.now() - 14 * 86400000) < 60000);
eq('asking again: the same link', (await call('familyInvite', 'userA', { familyId: 'fam1' })).code, first.code);
eq('someone outside can\'t', (await call('familyInvite', 'userB', { familyId: 'fam1' })).error, 'permission-denied');
eq('which family?', (await call('familyInvite', 'userA', { familyId: 'a/b' })).error, 'invalid-argument');

// ── Before joining ──
eq('what the link says', await call('familyInvitePeek', 'userB', { code: first.code.toLowerCase() }),
  { ok: true, familyId: 'fam1', name: 'The Raos', invitedBy: 'Asha', people: 1, already: false, full: false, inOther: false });

// ── Joining ──
eq('joins', await call('familyJoin', 'userB', { code: first.code, name: 'Bala', share: 'entries', shareFrom: '2026-10' }), { ok: true, familyId: 'fam1' });
const bala = await get('families/fam1/members/userB');
eq('as a member, with what they share', [bala?.name, bala?.role, bala?.share, bala?.shareFrom], ['Bala', 'member', 'entries', '2026-10']);
eq('the family has both', (await get('families/fam1')).memberUids, ['userA', 'userB']);
eq('joining again', await call('familyJoin', 'userB', { code: first.code, name: 'Bala', share: 'entries' }), { ok: true, familyId: 'fam1', already: true });
eq('a member who isn\'t the owner can\'t make links', (await call('familyInvite', 'userB', { familyId: 'fam1' })).error, 'permission-denied');
eq('no name', await call('familyJoin', 'userQ', { code: first.code, name: ' ', share: 'none' }), { ok: false, message: R['no-name'] });
eq('no share choice', await call('familyJoin', 'userQ', { code: first.code, name: 'Q', share: 'all' }), { ok: false, message: R['bad-share'] });

// ── In another family ──
await start('fam2', 'userC', 'The Iyers', 'Chitra');
eq('the link says so', (await call('familyInvitePeek', 'userC', { code: first.code })).inOther, true);
eq('and joining is refused', await call('familyJoin', 'userC', { code: first.code, name: 'Chitra', share: 'none' }), { ok: false, message: R['other-family'] });

// ── Ten at most ──
for (let i = 1; i <= 8; i++) {
  const r = await call('familyJoin', `userD${i}`, { code: first.code, name: `D${i}`, share: 'totals' });
  if (!r.ok) console.log(`  join ${i}: ${JSON.stringify(r)}`);
  await new Promise(res => setTimeout(res, 5)); // distinct join times, for the handover below
}
eq('ten in the family', (await get('families/fam1')).memberUids.length, 10);
eq('the link says it\'s full', (await call('familyInvitePeek', 'userZ', { code: first.code })).full, true);
eq('the eleventh is refused', await call('familyJoin', 'userZ', { code: first.code, name: 'Z', share: 'none' }), { ok: false, message: R.full });

// ── Turned off, expired, malformed, gone ──
eq('turning off links (owner)', await call('familyRevokeInvite', 'userA', { familyId: 'fam1' }), { ok: true, revoked: 1 });
eq('not by a member', (await call('familyRevokeInvite', 'userB', { familyId: 'fam1' })).error, 'permission-denied');
eq('a turned-off link', await call('familyJoin', 'userZ', { code: first.code, name: 'Z', share: 'none' }), { ok: false, message: R.revoked });
eq('a turned-off link, before joining', await call('familyInvitePeek', 'userZ', { code: first.code }), { ok: false, message: R.revoked });
const fresh = await call('familyInvite', 'userA', { familyId: 'fam1' });
ok('a new link after turning them off', fresh.code && fresh.code !== first.code);
const code = c => c.repeat(10);
await put(`familyInvites/${code(CODE_ALPHABET[0])}`, { familyId: 'fam1', createdBy: 'userA', createdAt: '2026-01-01T00:00:00.000Z', expiresAt: '2026-01-15T00:00:00.000Z' });
eq('an expired link', await call('familyJoin', 'userZ', { code: code(CODE_ALPHABET[0]), name: 'Z', share: 'none' }), { ok: false, message: R.expired });
eq('a malformed link', await call('familyJoin', 'userZ', { code: 'abc', name: 'Z', share: 'none' }), { ok: false, message: R.malformed });
eq('a link nobody made', await call('familyInvitePeek', 'userZ', { code: code(CODE_ALPHABET[1]) }), { ok: false, message: R['not-found'] });
await put(`familyInvites/${code(CODE_ALPHABET[2])}`, { familyId: 'famGone', createdBy: 'userA', createdAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 86400000).toISOString() });
eq('a family that\'s gone', await call('familyInvitePeek', 'userZ', { code: code(CODE_ALPHABET[2]) }), { ok: false, message: R.gone });

// ── Removing (owner) ──
await put('families/fam1/months/userB_2026-10', month('userB', '2026-10'));
await put('families/fam1/months/userB_2026-11', month('userB', '2026-11'));
await put('families/fam1/months/userA_2026-11', month('userA', '2026-11'));
eq('a member can\'t remove', (await call('familyRemove', 'userB', { familyId: 'fam1', uid: 'userA' })).error, 'permission-denied');
eq('the owner can\'t remove themselves', (await call('familyRemove', 'userA', { familyId: 'fam1', uid: 'userA' })).error, 'failed-precondition');
eq('nor someone not in it', (await call('familyRemove', 'userA', { familyId: 'fam1', uid: 'userZ' })).error, 'failed-precondition');
eq('removes', await call('familyRemove', 'userA', { familyId: 'fam1', uid: 'userB' }), { ok: true });
eq('their member goes', await get('families/fam1/members/userB'), null);
eq('their months go, the others stay', await ids('families/fam1/months'), ['userA_2026-11']);
eq('they\'re out', (await get('families/fam1')).memberUids.includes('userB'), false);
eq('and can\'t make links', (await call('familyInvite', 'userB', { familyId: 'fam1' })).error, 'permission-denied');

// ── Leaving ──
eq('a member leaves', await call('familyLeave', 'userD1', { familyId: 'fam1' }), { ok: true, deleted: false });
eq('their member goes', await get('families/fam1/members/userD1'), null);
eq('someone outside can\'t "leave"', (await call('familyLeave', 'userZ', { familyId: 'fam1' })).error, 'permission-denied');
eq('the owner leaves', await call('familyLeave', 'userA', { familyId: 'fam1' }), { ok: true, deleted: false });
const after = await get('families/fam1');
eq('the longest in is the owner', after.ownerUid, 'userD2');
eq('with the role', (await get('families/fam1/members/userD2')).role, 'owner');
eq('the old owner\'s months go', await ids('families/fam1/months'), []);
const left = [];
for (const c of await ids('familyInvites')) { const d = await get(`familyInvites/${c}`); if (d.familyId === 'fam1' && d.createdBy === 'userA') left.push(c); }
eq('no links by the old owner remain', left, []);
ok('the new owner makes links', (await call('familyInvite', 'userD2', { familyId: 'fam1' })).code);

// ── The last one out ──
await put('families/fam2/months/userC_2026-11', month('userC', '2026-11'));
ok('the sole owner makes a link', (await call('familyInvite', 'userC', { familyId: 'fam2' })).code);
eq('the last one out', await call('familyLeave', 'userC', { familyId: 'fam2' }), { ok: true, deleted: true });
eq('the family goes', await get('families/fam2'), null);
eq('with its members and months', [await ids('families/fam2/members'), await ids('families/fam2/months')], [[], []]);
const fam2Links = [];
for (const c of await ids('familyInvites')) { const d = await get(`familyInvites/${c}`); if (d.familyId === 'fam2') fam2Links.push(c); }
eq('and its links', fam2Links, []);
eq('now free to join another', (await call('familyInvitePeek', 'userC', { code: (await call('familyInvite', 'userD2', { familyId: 'fam1' })).code })).inOther, false);

// ── Profiles in the family ──
await start('fam4', 'userG', 'The Kapoors', 'Gita');
const g4 = await call('familyInvite', 'userG', { familyId: 'fam4' });
await call('familyJoin', 'userH', { code: g4.code, name: 'Hari', share: 'totals' });
await call('familyJoin', 'userI', { code: g4.code, name: 'Indu', share: 'totals' });
const profile = (manager, name) => ({ name, role: 'profile', managedBy: manager, share: 'totals', shareFrom: '2026-11', joinedAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
await put('families/fam4/members/userH~nani', profile('userH', 'Nani'));
await put('families/fam4/members/userH~kid', profile('userH', 'Kid'));
await put('families/fam4/members/userI~dadu', profile('userI', 'Dadu'));
for (const m of ['userH~nani', 'userH~kid', 'userI~dadu', 'userH']) await put(`families/fam4/months/${m}_2026-11`, month(m, '2026-11'));
eq('a member can\'t take out another\'s profile', (await call('familyRemove', 'userI', { familyId: 'fam4', uid: 'userH~kid' })).error, 'permission-denied');
eq('its account takes a profile out', await call('familyRemove', 'userH', { familyId: 'fam4', uid: 'userH~kid' }), { ok: true });
eq('the profile and its months go', [await get('families/fam4/members/userH~kid'), (await ids('families/fam4/months')).includes('userH~kid_2026-11')], [null, false]);
eq('accounts are as they were', (await get('families/fam4')).memberUids, ['userG', 'userH', 'userI']);
eq('the owner takes one out too', await call('familyRemove', 'userG', { familyId: 'fam4', uid: 'userI~dadu' }), { ok: true });
eq('a profile that isn\'t there', (await call('familyRemove', 'userG', { familyId: 'fam4', uid: 'userI~dadu' })).error, 'failed-precondition');
eq('leaving takes your profiles with you', await call('familyLeave', 'userH', { familyId: 'fam4' }), { ok: true, deleted: false });
eq('their members and months go', [await get('families/fam4/members/userH~nani'), await ids('families/fam4/months')], [null, []]);
await put('users/userJ/profiles/p1', { name: 'P1' });
await put('users/userJ/profiles/p1/months/2026-11', { entries: { e1: { amount: 1 } } });
await put('users/userJ/profiles/p1/settings/preferences', { currency: 'INR' });
await put('users/userJ/bankProfiles/b1', { v: 1, name: 'My bank' });
await put('users/userJ/settings/preferences', { currency: 'INR' });
await put('users/userJ/settings/ledger', { counts: [], valuations: [{ id: 'v1', account: 'asset:property', value: 1, date: '2026-11-30', basis: 'estimate' }] });
await fns.forgetProfiles.run({ params: { uid: 'userJ' }, data: undefined });
eq('deleting an account deletes its profiles, wallets and all', [await ids('users/userJ/profiles'), await ids('users/userJ/profiles/p1/months'), await get('users/userJ/profiles/p1/settings/preferences')], [[], [], null]);
eq('… and its bank set-ups', await ids('users/userJ/bankProfiles'), []);
eq('… and its wallet\'s settings, the ledger\'s too (1.15.0)', await ids('users/userJ/settings'), []);
await put('families/fam4/members/userI~amma', profile('userI', 'Amma'));
await put('families/fam4/members/userI~appa', profile('userI', 'Appa'));
for (const m of ['userI~amma', 'userI~appa']) await put(`families/fam4/months/${m}_2026-11`, month(m, '2026-11'));
await fns.forgetProfileInFamily.run({ params: { uid: 'userI', pid: 'amma' }, data: undefined });
eq('a deleted profile leaves the family, with its months', [await get('families/fam4/members/userI~amma'), (await ids('families/fam4/months')).includes('userI~amma_2026-11')], [null, false]);
eq('its other profiles stay', [!!(await get('families/fam4/members/userI~appa')), (await ids('families/fam4/months')).includes('userI~appa_2026-11')], [true, true]);
eq('and so does its account', (await get('families/fam4')).memberUids.includes('userI'), true);
await fns.forgetProfileInFamily.run({ params: { uid: 'userZ', pid: 'nobody' }, data: undefined });
ok('a profile in no family: nothing to do', true);

// ── Deleting an account ──
await start('fam3', 'userE', 'The Shahs', 'Esha');
const e3 = await call('familyInvite', 'userE', { familyId: 'fam3' });
await call('familyJoin', 'userF', { code: e3.code, name: 'Farhan', share: 'none' });
await put('families/fam3/months/userE_2026-11', month('userE', '2026-11'));
await fns.forgetFamily.run({ params: { uid: 'userE' }, data: undefined });
const fam3 = await get('families/fam3');
eq('deleting the account leaves the family', fam3.memberUids, ['userF']);
eq('the other member owns it', fam3.ownerUid, 'userF');
eq('its months go', await ids('families/fam3/months'), []);
const eLinks = [];
for (const c of await ids('familyInvites')) { const d = await get(`familyInvites/${c}`); if (d.createdBy === 'userE') eLinks.push(c); }
eq('its links go', eLinks, []);
await fns.forgetFamily.run({ params: { uid: 'userF' }, data: undefined });
eq('the last account deleted: the family goes', await get('families/fam3'), null);

// ── Splitz: deleting an account takes its name out of the groups it was in ──
{
  const AT = '2026-12-01T10:00:00.000Z';
  const person = (name, more = {}) => ({ name, addedBy: 'userS', addedAt: AT, ...more });
  await put('hubGroups/trip', { name: 'Goa trip', kind: 'group', createdBy: 'userS', memberUids: ['userS', 'userT', 'userU'], simplify: true, createdAt: AT, updatedAt: AT });
  await put('hubGroups/trip/members/s', person('Sana', { uid: 'userS', upi: 'sana@upi' }));
  await put('hubGroups/trip/members/t', person('Tejas', { uid: 'userT', upi: 'tejas@upi' }));
  await put('hubGroups/trip/members/u', person('Usha', { uid: 'userU' }));
  await put('hubGroups/two', { name: 'Tejas', kind: 'pair', createdBy: 'userS', memberUids: ['userS', 'userT'], simplify: true, createdAt: AT, updatedAt: AT });
  await put('hubGroups/two/members/s', person('Sana', { uid: 'userS' }));
  await put('hubGroups/two/members/t', person('Tejas', { uid: 'userT' }));
  await put('hubGroups/alone', { name: 'Only Tejas', kind: 'group', createdBy: 'userT', memberUids: ['userT'], simplify: true, createdAt: AT, updatedAt: AT });
  await put('hubGroups/alone/members/t', person('Tejas', { uid: 'userT' }));
  await fns.forgetHub.run({ params: { uid: 'userT' }, data: undefined });
  const gone = await get('hubGroups/trip/members/t');
  eq('Splitz: the member stays, with no name, account or UPI ID', [gone.name, gone.uid ?? null, gone.upi ?? null, gone.left], ['Former member', null, null, true]);
  eq('…the others are as they were', [(await get('hubGroups/trip/members/s')).name, (await get('hubGroups/trip/members/s')).upi, (await get('hubGroups/trip')).name, (await get('hubGroups/trip')).memberUids], ['Sana', 'sana@upi', 'Goa trip', ['userS', 'userU']]);
  eq('…a pair isn\'t called by the name either', [(await get('hubGroups/two')).name, (await get('hubGroups/two/members/t')).name], ['Former member', 'Former member']);
  eq('…and a group only they were in goes', await get('hubGroups/alone'), null);
  await fns.forgetHub.run({ params: { uid: 'userU' }, data: undefined });
  eq('a second one in the same group is told apart', (await get('hubGroups/trip/members/u')).name, 'Former member 2');
}

console.log(failures ? `\n${failures} of ${checks} family callable checks failed` : `\nAll ${checks} family callable checks passed`);
process.exit(failures ? 1 : 0);
