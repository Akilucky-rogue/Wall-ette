#!/usr/bin/env node
/**
 * Family in Firestore (1.9.0): services/familyStore.ts against
 * firestore.rules (FAMILY), on the emulator, with three accounts: Asha
 * starts a family, Ravi is in it (added as the server's familyJoin would),
 * Meera is outside it. From 1.10.0, household budgets: the owner sets them,
 * every member reads them; spending categories on the app's list only,
 * twenty at most, nothing else changed with them.
 *
 * Checks that the store's own writes are allowed, and that the rules refuse:
 * reading a family you're not in; starting one with others in it or for
 * someone else; adding an account, changing the owner or deleting from the
 * app; renaming unless you own it; changing anyone's member but your own,
 * or your role; months that aren't yours, aren't at the level you chose,
 * start before the month you chose or aren't in shape; anything once you've
 * left; and any use of links (server only). A profile an account manages
 * ({uid}~{pid}): added, changed and shared by that account only, only if
 * the profile exists, never as an owner; its months at its level and from
 * its first month, trimmed at once when it shares less; never taken out
 * from the app.
 *
 * Needs the Firestore emulator:
 *   npx firebase emulators:exec --only firestore --project demo-wallette "node scripts/check-family-rules.mjs"
 */
import { build } from 'esbuild'; // installed with Vite
import { mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const host = process.env.FIRESTORE_EMULATOR_HOST;
if (!host) {
  console.log('Firestore emulator not running: start this with firebase emulators:exec (see the top of the file).');
  process.exit(1);
}
const [hostname, port] = host.split(':');
const projectId = process.env.GCLOUD_PROJECT || 'demo-wallette';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
// The store, built where Node finds the same firebase package as this script.
const outDir = join(root, 'node_modules', '.cache', 'check-family-rules');
mkdirSync(outDir, { recursive: true });
const outfile = join(outDir, 'familyStore.mjs');
await build({
  entryPoints: [join(root, 'services', 'familyStore.ts')],
  bundle: true, format: 'esm', platform: 'node', outfile, logLevel: 'error',
  external: ['firebase', 'firebase/*'],
});
const S = await import(pathToFileURL(outfile).href);
const { initializeApp } = await import('firebase/app');
const F = await import('firebase/firestore');
F.setLogLevel('silent'); // the refusals below are on purpose

let failures = 0;
let checks = 0;
const eq = (label, actual, expected) => {
  checks++;
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a !== e) { failures++; console.log(`  FAIL ${label}: got ${a}, expected ${e}`); }
};
const allowed = async (label, p) => {
  try { const v = await p; eq(label, 'allowed', 'allowed'); return v; } catch (e) { eq(label, e?.code ?? e?.message, 'allowed'); return undefined; }
};
const refused = async (label, p) => {
  try { await p; eq(`${label} (should be refused)`, 'allowed', 'permission-denied'); } catch (e) { eq(`${label} refused`, e?.code ?? e?.message, 'permission-denied'); }
};

// The emulator's owner (no rules) stands in for the server.
const base = `http://${host}/v1/projects/${projectId}/databases/mumbai/documents`;
const value = v => {
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (v === null) return { nullValue: null };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(value) } };
  if (typeof v === 'object') return { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, value(x)])) } };
  return { stringValue: String(v) };
};
const server = async (path, data, mask) => {
  const q = mask ? `?${mask.map(f => `updateMask.fieldPaths=${f}`).join('&')}` : '';
  const r = await fetch(`${base}/${path}${q}`, { method: 'PATCH', headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' }, body: JSON.stringify({ fields: value(data).mapValue.fields }) });
  if (!r.ok) throw new Error(`server ${path}: ${r.status} ${await r.text()}`);
};
const serverDelete = path => fetch(`${base}/${path}`, { method: 'DELETE', headers: { Authorization: 'Bearer owner' } });
await fetch(`http://${host}/emulator/v1/projects/${projectId}/databases/mumbai/documents`, { method: 'DELETE' });

let apps = 0;
const as = uid => {
  const app = initializeApp({ projectId, apiKey: 'demo' }, `family-${uid}-${apps++}`);
  const db = F.getFirestore(app, 'mumbai');
  F.connectFirestoreEmulator(db, hostname, Number(port), { mockUserToken: { sub: uid, user_id: uid } });
  return db;
};
const first = (listen, ...args) => new Promise((ok, fail) => {
  const stop = listen(...args, v => { stop(); ok(v); }, e => { stop(); fail(e); });
});

const asha = 'ashaUid', ravi = 'raviUid', meera = 'meeraUid';
const A = as(asha), R = as(ravi), M = as(meera);
const month = (uid, m, level = 'totals', extra = {}) => ({
  member: uid, month: m, level, spent: 1250050, in: 8000000, family: 500000, household: 200000,
  byCategory: { Groceries: 600000, Rent: 650050 }, ...(level === 'entries' ? { entries: [{ d: `${m}-03`, p: 'More', c: 'Groceries', a: 120000, k: 's' }] } : {}),
  updatedAt: '2026-11-20T00:00:00.000Z', ...extra,
});

// ── Starting a family ──
const id = await allowed('Asha starts a family', S.startFamily(A, asha, { name: 'The Raos', memberName: 'Asha', share: 'totals', shareFrom: '2026-11' }));
const fam = F.doc(A, 'families', id);
await refused('starting one with someone else in it', F.setDoc(F.doc(F.collection(A, 'families')), { name: 'X', createdBy: asha, ownerUid: asha, memberUids: [asha, ravi] }));
await refused('starting one for someone else', F.setDoc(F.doc(F.collection(A, 'families')), { name: 'X', createdBy: ravi, ownerUid: ravi, memberUids: [ravi] }));
await refused('starting one owned by someone else', F.setDoc(F.doc(F.collection(A, 'families')), { name: 'X', createdBy: asha, ownerUid: ravi, memberUids: [asha] }));
await refused('starting one with other fields', F.setDoc(F.doc(F.collection(A, 'families')), { name: 'X', createdBy: asha, ownerUid: asha, memberUids: [asha], plan: 'free' }));
await refused('a member of an existing family, from the app', F.setDoc(F.doc(R, 'families', id, 'members', ravi), { name: 'Ravi', role: 'owner', share: 'none', shareFrom: '2026-11', joinedAt: 'x' }));
const famSnap = await allowed('Asha reads it', F.getDoc(fam));
eq('as started', [famSnap?.get('name'), famSnap?.get('ownerUid'), famSnap?.get('memberUids')], ['The Raos', asha, [asha]]);

// ── The server adds Ravi (familyJoin) ──
await server(`families/${id}`, { memberUids: [asha, ravi], updatedAt: '2026-11-02T00:00:00.000Z' }, ['memberUids', 'updatedAt']);
const joined = new Date(Date.now() + 1000).toISOString(); // after Asha started it
await server(`families/${id}/members/${ravi}`, { name: 'Ravi', role: 'member', share: 'entries', shareFrom: '2026-09', joinedAt: joined, updatedAt: joined });

// ── Reading ──
eq('Ravi finds his family', (await allowed('Ravi lists his families', first(S.listenFamily, R, ravi)))?.id, id);
eq('Meera has none', await allowed('Meera lists hers', first(S.listenFamily, M, meera)), null);
await refused('Meera reads the family', F.getDoc(F.doc(M, 'families', id)));
await refused('Meera asks for Asha\'s families', F.getDocs(F.query(F.collection(M, 'families'), F.where('memberUids', 'array-contains', asha))));
await refused('Meera reads its members', first(S.listenMembers, M, id));
await refused('Meera reads its months', first(S.listenMonth, M, id, '2026-11'));
eq('members, longest in first', (await allowed('Ravi reads the members', first(S.listenMembers, R, id)))?.map(m => m.name), ['Asha', 'Ravi']);

// ── The family itself ──
await allowed('the owner renames it', S.renameFamily(A, id, 'Rao household'));
await refused('a member renames it', S.renameFamily(R, id, 'Ravi\'s'));
await refused('the owner adds an account', F.updateDoc(fam, { memberUids: [asha, ravi, meera] }));
await refused('the owner takes one out', F.updateDoc(fam, { memberUids: [asha] }));
await refused('the owner hands it over', F.updateDoc(fam, { ownerUid: ravi }));
await refused('a member leaves from the app', F.updateDoc(F.doc(R, 'families', id), { memberUids: [asha] }));
await refused('a name too long', F.updateDoc(fam, { name: 'x'.repeat(61) }));
await refused('deleting it from the app', F.deleteDoc(fam));

// ── Household budgets (1.10.0) ──
await allowed('the owner sets household budgets', S.setFamilyBudgets(A, id, { Groceries: 1500000, Rent: 2200000, 'Taxi & Cab': 300000 }));
eq('every member reads them', (await allowed('Ravi reads the family', F.getDocFromServer(F.doc(R, 'families', id))))?.get('budgets'), { Groceries: 1500000, Rent: 2200000, 'Taxi & Cab': 300000 });
await refused('a member sets them', S.setFamilyBudgets(R, id, { Groceries: 100 }));
await refused('a member, straight to the document', F.updateDoc(F.doc(R, 'families', id), { budgets: { Groceries: 100 } }));
await refused('a category that isn\'t spending', F.updateDoc(fam, { budgets: { Salary: 100 } }));
await refused('a category off the list', F.updateDoc(fam, { budgets: { Medicine: 100 } }));
await refused('more than twenty', F.updateDoc(fam, { budgets: Object.fromEntries(['Groceries', 'Dining', 'Food Delivery', 'Coffee', 'Transport', 'Fuel', 'Parking', 'Taxi & Cab', 'Metro', 'Train', 'Flights', 'Shopping', 'Online Shopping', 'Electronics', 'Clothing', 'Furniture', 'Entertainment', 'Movies', 'Streaming', 'Music', 'Games'].map(c => [c, 100])) }));
await refused('budgets that aren\'t a map', F.updateDoc(fam, { budgets: [1500000] }));
await refused('budgets with another change', F.updateDoc(fam, { budgets: { Groceries: 100 }, ownerUid: ravi }));
await allowed('the owner clears them', S.setFamilyBudgets(A, id, {}));
eq('none left', (await F.getDocFromServer(fam)).get('budgets'), {});
await allowed('the owner sets them again', S.setFamilyBudgets(A, id, { Groceries: 1500000 }));
await refused('a family started with budgets for someone else', F.setDoc(F.doc(F.collection(A, 'families')), { name: 'X', createdBy: ravi, ownerUid: ravi, memberUids: [ravi], budgets: {} }));

// ── Your own member ──
await allowed('Ravi changes what he shares', S.updateMe(R, id, ravi, { name: 'Ravi R', share: 'entries', shareFrom: '2026-09' }));
await refused('Ravi changes Asha\'s', S.updateMe(R, id, asha, { share: 'entries' }));
await refused('Ravi makes himself owner', F.updateDoc(F.doc(R, 'families', id, 'members', ravi), { role: 'owner' }));
await refused('Ravi changes when he joined', F.updateDoc(F.doc(R, 'families', id, 'members', ravi), { joinedAt: '2020-01-01T00:00:00.000Z' }));
await refused('a share that isn\'t one', F.updateDoc(F.doc(R, 'families', id, 'members', ravi), { share: 'everything' }));
await refused('a month that isn\'t one', F.updateDoc(F.doc(R, 'families', id, 'members', ravi), { shareFrom: '2026-13' }));
await refused('a name too long', F.updateDoc(F.doc(R, 'families', id, 'members', ravi), { name: 'x'.repeat(41) }));
await refused('other fields', F.updateDoc(F.doc(R, 'families', id, 'members', ravi), { phone: '98' }));
await refused('deleting your member from the app', F.deleteDoc(F.doc(R, 'families', id, 'members', ravi)));

// ── Months ──
await allowed('Ravi shares a month, every entry', S.writeMonth(R, id, ravi, month(ravi, '2026-10', 'entries')));
await allowed('and the first month he chose', S.writeMonth(R, id, ravi, month(ravi, '2026-09', 'entries')));
await refused('a month before the one he chose', S.writeMonth(R, id, ravi, month(ravi, '2026-08', 'entries')));
await refused('totals while he chose every entry', S.writeMonth(R, id, ravi, month(ravi, '2026-10')));
await allowed('Asha shares her totals', S.writeMonth(A, id, asha, month(asha, '2026-11')));
await refused('Asha, entries while she chose totals', S.writeMonth(A, id, asha, month(asha, '2026-11', 'entries')));
await refused('Asha, before her first month', S.writeMonth(A, id, asha, month(asha, '2026-10')));
await refused('Ravi writes Asha\'s month', S.writeMonth(R, id, asha, month(asha, '2026-11')));
await refused('his month under another name', F.setDoc(F.doc(R, 'families', id, 'months', `${asha}_2026-10`), month(ravi, '2026-10', 'entries')));
await refused('under another month', F.setDoc(F.doc(R, 'families', id, 'months', `${ravi}_2026-11`), month(ravi, '2026-10', 'entries')));
await refused('less than nothing spent', S.writeMonth(R, id, ravi, month(ravi, '2026-10', 'entries', { spent: -1 })));
await refused('part of a paisa', S.writeMonth(R, id, ravi, month(ravi, '2026-10', 'entries', { spent: 10.5 })));
// 1.15.0: a month's statements for Vault › Family, net worth only with the member's switch on.
const st = (m, extra = {}) => ({ month: m, asOf: `${m}-28`, status: { covered: true, closed: true, reopened: false, revised: false },
  cf: { from: `${m}-01`, to: `${m}-28`, surplus: 0 }, actuals: { lines: [], total: 0 }, toHousehold: 0, fromHousehold: 0,
  waits: { unsorted: { count: 0, amount: 0, outCount: 0, inCount: 0 }, waiting: {}, count: 0, amount: 0 }, ...extra });
await allowed('Asha shares her month with its statements', S.writeMonth(A, id, asha, month(asha, '2026-11', 'totals', { st: st('2026-11') })));
await refused('statements naming another month', S.writeMonth(A, id, asha, month(asha, '2026-11', 'totals', { st: st('2026-10') })));
await refused('statements with another part', S.writeMonth(A, id, asha, month(asha, '2026-11', 'totals', { st: st('2026-11', { entries: [] }) })));
await refused('net worth without her switch', S.writeMonth(A, id, asha, month(asha, '2026-11', 'totals', { st: st('2026-11', { nw: { total: 0 } }) })));
await allowed('Asha turns her family net worth switch on', S.updateMe(A, id, asha, { worth: true }));
await allowed('then her net worth goes with it', S.writeMonth(A, id, asha, month(asha, '2026-11', 'totals', { st: st('2026-11', { nw: { total: 0 }, bridge: { holds: true } }) })));
await refused('Ravi turns Asha\'s switch off', S.updateMe(R, id, asha, { worth: false }));
await refused('entries with totals', S.writeMonth(A, id, asha, { ...month(asha, '2026-11'), entries: [] }));
await refused('other fields', S.writeMonth(R, id, ravi, month(ravi, '2026-10', 'entries', { notes: 'x' })));
await refused('61 categories', S.writeMonth(R, id, ravi, month(ravi, '2026-10', 'entries', { byCategory: Object.fromEntries(Array.from({ length: 61 }, (_, i) => [`c${i}`, 1])) })));
await refused('3,001 entries', S.writeMonth(R, id, ravi, month(ravi, '2026-10', 'entries', { entries: Array.from({ length: 3001 }, () => ({ d: '2026-10-01', p: 'x', c: 'y', a: 1, k: 's' })) })));
await refused('Meera writes a month', S.writeMonth(M, id, meera, month(meera, '2026-11')));
eq('Ravi\'s months', await allowed('Ravi asks which months he shared', S.myMonths(R, id, ravi)), ['2026-09', '2026-10']);
eq('a month as the family sees it', (await allowed('Ravi reads a month', first(S.listenMonth, R, id, '2026-11')))?.map(m => m.member), [asha]);
await refused('Ravi deletes Asha\'s month', S.deleteMonth(R, id, asha, '2026-11'));
await allowed('Ravi deletes his own', S.deleteMonth(R, id, ravi, '2026-09'));
await allowed('Ravi shares nothing', S.updateMe(R, id, ravi, { share: 'none' }));
await refused('then a month', S.writeMonth(R, id, ravi, month(ravi, '2026-10', 'entries')));

// ── A profile Ravi manages ──
await server(`users/${ravi}/profiles/kid`, { name: 'Kid', createdAt: '2026-11-10T00:00:00.000Z', updatedAt: '2026-11-10T00:00:00.000Z' });
const kid = `${ravi}~kid`;
await allowed('Ravi adds his profile', S.addProfileToFamily(R, id, ravi, { id: 'kid', name: 'Kid' }, 'totals', '2026-11'));
await refused('a profile he doesn\'t have', S.addProfileToFamily(R, id, ravi, { id: 'ghost', name: 'Ghost' }, 'totals', '2026-11'));
await refused('one of Asha\'s, from Ravi', F.setDoc(F.doc(R, 'families', id, 'members', `${asha}~kid`), { name: 'Kid', role: 'profile', managedBy: ravi, share: 'none', shareFrom: '2026-11', joinedAt: 'x' }));
await refused('Meera adds one', S.addProfileToFamily(M, id, meera, { id: 'kid', name: 'Kid' }, 'totals', '2026-11'));
await refused('a profile as an owner', F.setDoc(F.doc(R, 'families', id, 'members', `${ravi}~kid2`), { name: 'Kid', role: 'owner', share: 'none', shareFrom: '2026-11', joinedAt: 'x' }));
await refused('Asha changes Ravi\'s profile', S.updateMember(A, id, kid, { share: 'entries' }));
await allowed('Ravi changes it', S.updateMember(R, id, kid, { share: 'entries' }));
await refused('or who manages it', F.updateDoc(F.doc(R, 'families', id, 'members', kid), { managedBy: asha }));
await allowed('Ravi shares its month', S.writeMonth(R, id, kid, month(kid, '2026-11', 'entries')));
await refused('at another level', S.writeMonth(R, id, kid, month(kid, '2026-11')));
await refused('before its first month', S.writeMonth(R, id, kid, month(kid, '2026-10', 'entries')));
await refused('Asha writes its month', S.writeMonth(A, id, kid, month(kid, '2026-11', 'entries')));
await refused('Asha deletes its month', S.deleteMonth(A, id, kid, '2026-11'));
// From the server: Asha's device has her own month cached already.
eq('the family sees it', (await allowed('Asha reads the month', F.getDocsFromServer(F.query(F.collection(A, 'families', id, 'months'), F.where('month', '==', '2026-11')))))?.docs.map(d => d.get('member')).sort(), [asha, kid].sort());
// Sharing less for it, at once (services/familyStore.ts trimShared).
await allowed('Ravi shares only its totals now', S.updateMember(R, id, kid, { share: 'totals' }));
await allowed('its entries are taken out at once', S.trimShared(R, id, kid, 'totals', '2026-11'));
const trimmed = (await F.getDocFromServer(F.doc(R, 'families', id, 'months', `${kid}_2026-11`))).data();
eq('its month: totals, no entries', [trimmed?.level, !!trimmed && 'entries' in trimmed], ['totals', false]);
await allowed('Ravi deletes its month', S.deleteMonth(R, id, kid, '2026-11'));
await refused('taking it out from the app', F.deleteDoc(F.doc(R, 'families', id, 'members', kid)));

// ── Links: server only ──
await refused('reading a link', F.getDoc(F.doc(R, 'familyInvites', 'ABCDEFGHJK')));
await refused('making a link', F.setDoc(F.doc(A, 'familyInvites', 'ABCDEFGHJK'), { familyId: id, createdBy: asha }));

// ── After Ravi is taken out (familyRemove) ──
await server(`families/${id}`, { memberUids: [asha] }, ['memberUids']);
await serverDelete(`families/${id}/members/${ravi}`);
await refused('Ravi reads the family', F.getDoc(F.doc(R, 'families', id)));
// From the server: his device still has the month he read while in it.
await refused('Ravi reads its months', F.getDocsFromServer(F.query(F.collection(R, 'families', id, 'months'), F.where('month', '==', '2026-11'))));
await refused('Ravi writes a month', S.writeMonth(R, id, ravi, month(ravi, '2026-11')));
await refused('Ravi deletes his month', S.deleteMonth(R, id, ravi, '2026-10'));

console.log(failures ? `\n${failures} of ${checks} family rules checks failed` : `\nAll ${checks} family rules checks passed`);
process.exit(failures ? 1 : 0);
