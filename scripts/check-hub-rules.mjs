#!/usr/bin/env node
/**
 * Hub in Firestore (1.7.0): services/hubStore.ts against firestore.rules
 * (HUB), on the emulator, with three accounts: u1 makes a group, u2 is a
 * friend who joined it (as the server's hubJoin would do), u3 is outside it.
 *
 * Checks that the store's own writes are allowed, and that the rules refuse:
 * reading a group you're not in; adding an account to a group, or tying a
 * member to an account, from the app; changing someone else's name or UPI
 * ID; items in the wrong shape or under someone else's name; confirming
 * your own UPI payment; removing anything while others are in the group;
 * and any use of invites; monthly costs (3 Dec 2026 review) in the wrong
 * shape or added twice when two phones add the same month at once; reminders
 * sent as anyone but yourself. Also that listenHub delivers the group, its
 * members in order and its items newest first.
 *
 * Needs the Firestore emulator:
 *   npx firebase emulators:exec --only firestore --project demo-wallette "node scripts/check-hub-rules.mjs"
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
const outDir = join(root, 'node_modules', '.cache', 'check-hub-rules');
mkdirSync(outDir, { recursive: true });
const outfile = join(outDir, 'hubStore.mjs');
await build({
  entryPoints: [join(root, 'services', 'hubStore.ts')],
  bundle: true, format: 'esm', platform: 'node', outfile, logLevel: 'error',
  external: ['firebase', 'firebase/*'],
});
const store = await import(pathToFileURL(outfile).href);
const { initializeApp, deleteApp } = await import('firebase/app');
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
const serverSets = async (path, fields) => {
  const mask = Object.keys(fields).map(k => `updateMask.fieldPaths=${encodeURIComponent(k)}`).join('&');
  const res = await fetch(`${base}/${path}?${mask}`, {
    method: 'PATCH', headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields: Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, value(v)])) }),
  });
  if (!res.ok) throw new Error(`server write ${path}: ${res.status} ${await res.text()}`);
};
await fetch(`http://${host}/emulator/v1/projects/${projectId}/databases/mumbai/documents`, { method: 'DELETE' });

const client = (uid, name = uid) => {
  const app = initializeApp({ projectId, apiKey: 'demo' }, name);
  const db = F.initializeFirestore(app, {}, 'mumbai');
  F.connectFirestoreEmulator(db, hostname, Number(port), { mockUserToken: { sub: uid, user_id: uid } });
  return { app, db };
};
const u1 = client('u1'), u2 = client('u2'), u3 = client('u3');
const today = '2026-11-28';
const at = '2026-11-28T09:00:00.000Z';

try {
  // ── Making a group ─────────────────────────────────────────────────────────
  const made = store.createGroup(u1.db, 'u1', { name: 'Goa trip', kind: 'group', yourName: 'Asha', friends: ['Ravi', 'Meera'] });
  await allowed('u1 makes a group with two friends by name', made.saved);
  const gid = made.id;
  const membersOf = async (db, g) => {
    const snap = await F.getDocs(F.collection(db, `hubGroups/${g}/members`));
    return Object.fromEntries(snap.docs.map(d => [d.id, d.data()]));
  };
  const m = await membersOf(u1.db, gid);
  const idOf = name => Object.keys(m).find(id => m[id].name === name);
  const asha = idOf('Asha'), ravi = idOf('Ravi'), meera = idOf('Meera');
  eq('the group has you and two placeholders', [Boolean(asha), Boolean(ravi), Boolean(meera), m[asha]?.uid, m[ravi]?.uid ?? null], [true, true, true, 'u1', null]);

  const g1 = F.doc(u1.db, `hubGroups/${gid}`);
  await refused('making a group that lists someone else', F.setDoc(F.doc(F.collection(u1.db, 'hubGroups')), {
    name: 'Sneaky', kind: 'group', createdBy: 'u1', memberUids: ['u1', 'u2'], simplify: true,
  }));
  await refused('making a group in someone else\'s name', F.setDoc(F.doc(F.collection(u1.db, 'hubGroups')), {
    name: 'Sneaky', kind: 'group', createdBy: 'u2', memberUids: ['u1'], simplify: true,
  }));
  await refused('a second member tied to your account', F.setDoc(F.doc(F.collection(u1.db, `hubGroups/${gid}/members`)), {
    name: 'Me again', uid: 'u1', addedBy: 'u1', addedAt: at,
  }));
  await refused('a member tied to someone else\'s account', F.setDoc(F.doc(F.collection(u1.db, `hubGroups/${gid}/members`)), {
    name: 'Ravi', uid: 'u2', addedBy: 'u1', addedAt: at,
  }));
  await refused('a placeholder with a UPI ID', F.setDoc(F.doc(F.collection(u1.db, `hubGroups/${gid}/members`)), {
    name: 'Dev', upi: 'thief@upi', addedBy: 'u1', addedAt: at,
  }));
  await refused('an outsider adding a member', F.setDoc(F.doc(F.collection(u3.db, `hubGroups/${gid}/members`)), {
    name: 'Me', addedBy: 'u3', addedAt: at,
  }));
  await allowed('u1 adds a friend by name', store.addPeople(u1.db, 'u1', gid, ['Kabir']));

  // ── Reading ────────────────────────────────────────────────────────────────
  const mine = await allowed('u1 lists their groups', F.getDocs(F.query(F.collection(u1.db, 'hubGroups'), F.where('memberUids', 'array-contains', 'u1'))));
  eq('…and finds this one', mine?.docs.map(d => d.id), [gid]);
  const theirs = await allowed('u3 lists their own groups', F.getDocs(F.query(F.collection(u3.db, 'hubGroups'), F.where('memberUids', 'array-contains', 'u3'))));
  eq('…and finds none', theirs?.size, 0);
  await refused('listing every group', F.getDocs(F.collection(u3.db, 'hubGroups')));
  await refused('an outsider reading a group', F.getDoc(F.doc(u3.db, `hubGroups/${gid}`)));
  await refused('an outsider reading its members', F.getDocs(F.collection(u3.db, `hubGroups/${gid}/members`)));
  await refused('an outsider reading its items', F.getDocs(F.collection(u3.db, `hubGroups/${gid}/items`)));

  // u2 opens an invite for Ravi: the server ties Ravi to u2 and adds u2.
  await serverSets(`hubGroups/${gid}/members/${ravi}`, { uid: 'u2' });
  await serverSets(`hubGroups/${gid}`, { memberUids: ['u1', 'u2'] });
  await allowed('u2 reads the group they joined', F.getDoc(F.doc(u2.db, `hubGroups/${gid}`)));
  await allowed('…its members', F.getDocs(F.collection(u2.db, `hubGroups/${gid}/members`)));
  await allowed('…and its items', F.getDocs(F.collection(u2.db, `hubGroups/${gid}/items`)));

  // ── Members ────────────────────────────────────────────────────────────────
  await allowed('u1 renames a placeholder', store.renameMember(u1.db, gid, meera, 'Meera S'));
  await refused('u1 renaming u2', store.renameMember(u1.db, gid, ravi, 'Ravi K'));
  await allowed('u2 renames themselves', store.renameMember(u2.db, gid, ravi, 'Ravi K'));
  await refused('u1 setting u2\'s UPI ID', F.updateDoc(F.doc(u1.db, `hubGroups/${gid}/members/${ravi}`), { upi: 'thief@upi' }));
  await refused('u1 setting a placeholder\'s UPI ID', F.updateDoc(F.doc(u1.db, `hubGroups/${gid}/members/${meera}`), { upi: 'thief@upi' }));
  const groupNow = async (db) => {
    const [g, mem] = await Promise.all([F.getDoc(F.doc(db, `hubGroups/${gid}`)), membersOf(db, gid)]);
    return { id: gid, ...g.data(), members: mem };
  };
  await allowed('u2 sets their own UPI ID', store.setYourUpi(u2.db, 'u2', [await groupNow(u2.db)], 'ravi@okbank'));
  await refused('claiming a placeholder from the app', F.updateDoc(F.doc(u1.db, `hubGroups/${gid}/members/${meera}`), { uid: 'u1' }));
  await refused('untying u2 from their member', F.updateDoc(F.doc(u1.db, `hubGroups/${gid}/members/${ravi}`), { uid: F.deleteField() }));
  await refused('deleting a member while others are in the group', F.deleteDoc(F.doc(u1.db, `hubGroups/${gid}/members/${meera}`)));
  const kabir = Object.entries(await membersOf(u1.db, gid)).find(([, x]) => x.name === 'Kabir')?.[0];
  await refused('u1 taking u2 out of the group', F.updateDoc(F.doc(u1.db, `hubGroups/${gid}/members/${ravi}`), { left: true }));
  await allowed('u1 takes out a friend who hasn\'t joined', store.setMemberLeft(u1.db, gid, kabir, true));
  await allowed('…and puts them back', store.setMemberLeft(u1.db, gid, kabir, false));

  // ── The group ──────────────────────────────────────────────────────────────
  await allowed('u1 renames the group', store.renameGroup(u1.db, gid, 'Goa, December'));
  await allowed('u2 turns Simplify off', store.setSimplify(u2.db, gid, false));
  await refused('adding an account to the group', F.updateDoc(g1, { memberUids: ['u1', 'u2', 'u3'] }));
  await refused('taking someone else off it', F.updateDoc(g1, { memberUids: ['u1'] }));
  await refused('changing what kind of group it is', F.updateDoc(g1, { kind: 'pair' }));
  await refused('changing who made it', F.updateDoc(g1, { createdBy: 'u2' }));
  await refused('deleting it while others are in it', F.deleteDoc(g1));

  // ── Expenses ───────────────────────────────────────────────────────────────
  const split = { how: 'equal', parts: { [asha]: 1, [ravi]: 1, [meera]: 1 } };
  const dinner = { title: 'Dinner', amount: 150000, date: today, paidBy: asha, split, owed: { [asha]: 50000, [ravi]: 50000, [meera]: 50000 }, category: 'Dining' };
  const dinnerId = await allowed('u1 adds an expense', store.saveExpense(u1.db, 'u1', gid, dinner));
  const itemRef = (db, id) => F.doc(db, `hubGroups/${gid}/items/${id}`);
  const raw = { kind: 'expense', title: 'Taxi', amount: 60000, date: today, paidBy: asha, owed: { [asha]: 30000, [ravi]: 30000 }, createdBy: 'u1', createdAt: at };
  await refused('an expense in someone else\'s name', F.setDoc(F.doc(F.collection(u1.db, `hubGroups/${gid}/items`)), { ...raw, createdBy: 'u2' }));
  await refused('an amount in rupees with paise as a fraction', F.setDoc(F.doc(F.collection(u1.db, `hubGroups/${gid}/items`)), { ...raw, amount: 600.5 }));
  await refused('an amount of nothing', F.setDoc(F.doc(F.collection(u1.db, `hubGroups/${gid}/items`)), { ...raw, amount: 0 }));
  await refused('a date that isn\'t a day', F.setDoc(F.doc(F.collection(u1.db, `hubGroups/${gid}/items`)), { ...raw, date: '28/11/2026' }));
  await refused('an expense with no shares', F.setDoc(F.doc(F.collection(u1.db, `hubGroups/${gid}/items`)), { ...raw, owed: {} }));
  await refused('a field the app doesn\'t use', F.setDoc(F.doc(F.collection(u1.db, `hubGroups/${gid}/items`)), { ...raw, interest: 12 }));
  await refused('an outsider adding an expense', F.setDoc(F.doc(F.collection(u3.db, `hubGroups/${gid}/items`)), { ...raw, createdBy: 'u3' }));
  const items1 = (await F.getDocs(F.collection(u1.db, `hubGroups/${gid}/items`))).docs.map(d => ({ id: d.id, ...d.data() }));
  const dinnerItem = items1.find(i => i.id === dinnerId);
  await allowed('u2 edits u1\'s expense', store.saveExpense(u2.db, 'u2', gid, { ...dinner, title: 'Dinner at Thalassa' }, dinnerItem));
  await refused('u2 taking the expense over', F.updateDoc(itemRef(u2.db, dinnerId), { createdBy: 'u2' }));
  await refused('removing an expense outright while others are in the group', F.deleteDoc(itemRef(u1.db, dinnerId)));
  const taxiId = await allowed('u2 adds an expense', store.saveExpense(u2.db, 'u2', gid, { ...dinner, title: 'Taxi', amount: 60000, paidBy: ravi, owed: { [asha]: 20000, [ravi]: 20000, [meera]: 20000 } }));
  const taxi = (await F.getDoc(itemRef(u1.db, taxiId))).data();
  await allowed('u1 deletes it (it stays, struck out)', store.deleteItem(u1.db, 'u1', gid, { id: taxiId, ...taxi }));
  eq('…marked deleted', (await F.getDoc(itemRef(u1.db, taxiId))).data()?.deleted, true);
  await allowed('…and brings it back', store.deleteItem(u1.db, 'u1', gid, { id: taxiId, ...taxi }, false));

  // ── Settling up ────────────────────────────────────────────────────────────
  const upi = await allowed('u2 records paying u1 by UPI (pending)', store.recordSettlement(u2.db, 'u2', gid, {
    amount: 50000, date: today, paidBy: ravi, to: asha, method: 'upi', status: 'pending',
  }));
  const upiItem = { id: upi, ...(await F.getDoc(itemRef(u1.db, upi))).data() };
  await refused('u2 confirming their own payment', store.confirmSettlement(u2.db, 'u2', gid, upiItem));
  await allowed('u1, who was paid, confirms it', store.confirmSettlement(u1.db, 'u1', gid, upiItem));
  await refused('paying yourself', F.setDoc(F.doc(F.collection(u1.db, `hubGroups/${gid}/items`)), {
    kind: 'settle', title: 'Settled up', amount: 100, date: today, paidBy: asha, to: asha, status: 'confirmed', createdBy: 'u1', createdAt: at,
  }));
  const cash = await allowed('u1 records Meera paying them in cash', store.recordSettlement(u1.db, 'u1', gid, {
    amount: 20000, date: today, paidBy: meera, to: asha, method: 'cash', status: 'confirmed',
  }));
  eq('…which counts at once', (await F.getDoc(itemRef(u1.db, cash))).data()?.status, 'confirmed');
  const toMeera = await allowed('u1 records paying a placeholder, pending', store.recordSettlement(u1.db, 'u1', gid, {
    amount: 10000, date: today, paidBy: asha, to: meera, method: 'other', status: 'pending',
  }));
  const toMeeraItem = { id: toMeera, ...(await F.getDoc(itemRef(u1.db, toMeera))).data() };
  await refused('u2 confirming a payment to someone else', store.confirmSettlement(u2.db, 'u2', gid, toMeeraItem));
  await allowed('u1 confirms it (a placeholder can\'t)', store.confirmSettlement(u1.db, 'u1', gid, toMeeraItem));

  // ── Live ───────────────────────────────────────────────────────────────────
  // u1's cache already holds all of it (read above): the server's answer must
  // still count as arrived, with nothing new in it.
  const state = await new Promise((done, fail) => {
    let last = null;
    const timer = setTimeout(() => fail(new Error(`listenHub never settled; last: ${JSON.stringify(last)}`)), 8000);
    const stop = store.listenHub(u1.db, 'u1', (s) => {
      const g = s.groups[0];
      last = { loading: s.loading, error: s.error, groups: s.groups.length, ready: g?.ready, items: g?.items.length, members: g && Object.keys(g.group.members).length };
      if (!s.loading && g?.ready && g.items.length >= 5) { clearTimeout(timer); stop(); done(s); }
    });
  });
  const gs = state.groups[0];
  eq('listenHub: one group, named as renamed', [state.groups.length, gs.group.name], [1, 'Goa, December']);
  eq('…members in the order they were added', gs.group.order.map(id => gs.group.members[id].name), ['Asha', 'Ravi K', 'Meera S', 'Kabir']);
  eq('…Simplify as u2 left it', gs.group.simplify, false);
  eq('…items newest first, ties by when added', gs.items.slice(0, 2).map(i => i.title), ['Settled up', 'Settled up']);
  eq('…u2\'s UPI ID visible inside the group', gs.group.members[ravi].upi, 'ravi@okbank');
  eq('…your UPI ID: none yet', store.yourUpi(state.groups.map(x => x.group), 'u1'), null);

  // A device that has never had the group (an empty cache) waits for the
  // server rather than showing it empty.
  const fresh = client('u1', 'u1-fresh');
  try {
    const cold = await new Promise((done, fail) => {
      const timer = setTimeout(() => fail(new Error('listenHub never settled on a new device')), 8000);
      const stop = store.listenHub(fresh.db, 'u1', (s) => {
        const g = s.groups[0];
        if (g?.ready) { clearTimeout(timer); stop(); done(s); }
      });
    });
    const cg = cold.groups[0];
    eq('…a new device gets the whole group before calling it ready',
      [cold.groups.length, Object.keys(cg.group.members).length, cg.items.length],
      [1, Object.keys(gs.group.members).length, gs.items.length]);
  } finally {
    await deleteApp(fresh.app);
  }

  // A group made with Splitz open on a device that has saved nothing for a
  // while: its listeners reach the server before the group does, and the
  // server refuses them. It must come live all the same (24 Dec 2026: such a
  // group showed ₹0 and no expenses until the app was opened again).
  const quiet = client('u1', 'u1-quiet');
  try {
    let latest = { groups: [], loading: true, error: null };
    let changed = () => {};
    const stop = store.listenHub(quiet.db, 'u1', (s) => { latest = s; changed(); });
    const shows = (label, test) => new Promise((done) => {
      const timer = setTimeout(() => { changed = () => {}; done(`never: ${label}`); }, 8000);
      changed = () => { if (test(latest)) { clearTimeout(timer); changed = () => {}; done('shown'); } };
      changed();
    });
    eq('a quiet device: its groups are in', await shows('groups', s => !s.loading && s.groups.every(g => g.ready)), 'shown');
    const flat = store.createGroup(quiet.db, 'u1', { name: 'Flat 4B', kind: 'group', yourName: 'Asha', friends: ['Ravi'] });
    const itsState = s => s.groups.find(g => g.group.id === flat.id);
    eq('…a group made on it shows at once, with its friend', await shows('the new group', s => Object.keys(itsState(s)?.group.members ?? {}).length === 2), 'shown');
    await allowed('…and is saved', flat.saved);
    eq('…it is ready', await shows('ready', s => itsState(s)?.ready === true), 'shown');
    const [you, friend] = itsState(latest).group.order;
    await allowed('…an expense is added to it', store.saveExpense(quiet.db, 'u1', flat.id, {
      title: 'Dinner', amount: 90000, date: today, paidBy: you, split: { how: 'equal', parts: { [you]: 1, [friend]: 1 } }, owed: { [you]: 45000, [friend]: 45000 },
    }));
    eq('…which shows without opening the app again', await shows('your expense', s => itsState(s)?.items.some(i => i.title === 'Dinner')), 'shown');
    await serverSets(`hubGroups/${flat.id}/items/fromFriend`, {
      kind: 'expense', title: 'Wi-Fi', amount: 100000, date: today, paidBy: friend, owed: { [you]: 50000, [friend]: 50000 }, createdBy: 'u2', createdAt: at, updatedAt: at,
    });
    eq('…as does one a friend adds', await shows('a friend\'s expense', s => itsState(s)?.items.some(i => i.title === 'Wi-Fi')), 'shown');
    eq('…with no error to show', latest.error, null);
    stop();
  } finally {
    await deleteApp(quiet.app);
  }

  // The person who made the group adds friends one after another, later, and
  // their own UPI ID, while Hub is open: the open listener shows all of it.
  const later = await new Promise((done, fail) => {
    const timer = setTimeout(() => fail(new Error('listenHub never showed the friends added later and the UPI ID')), 8000);
    let sent = false;
    const stop = store.listenHub(u1.db, 'u1', (s) => {
      const g = s.groups.find(x => x.group.id === gid);
      if (!g?.ready) return;
      if (!sent) {
        sent = true;
        (async () => {
          await store.addPeople(u1.db, 'u1', gid, ['Dev']);
          await store.addPeople(u1.db, 'u1', gid, ['Isha']);
          await store.setYourUpi(u1.db, 'u1', s.groups.map(x => x.group), 'asha@okaxis');
        })().catch(e => { clearTimeout(timer); stop(); fail(e); });
        return;
      }
      const names = Object.values(g.group.members).map(x => x.name);
      if (names.includes('Dev') && names.includes('Isha') && store.yourUpi(s.groups.map(x => x.group), 'u1') === 'asha@okaxis') {
        clearTimeout(timer); stop(); done(s);
      }
    });
  }).catch(e => e);
  eq('u1 adds two more friends later, then their own UPI ID, and Hub shows them',
    later instanceof Error ? later.message : 'shown', 'shown');

  // ── Every month (3 Dec 2026 review) ────────────────────────────────────────
  const rent = { title: 'Rent', amount: 4500000, paidBy: asha, split: { how: 'equal', parts: { [asha]: 1, [ravi]: 1 } }, owed: { [asha]: 2250000, [ravi]: 2250000 }, category: 'Rent', day: 1, next: '2026-10' };
  const rentId = await allowed('u1 adds a monthly cost', store.saveRepeat(u1.db, 'u1', gid, rent));
  const repeatRef = (db, id) => F.doc(db, `hubGroups/${gid}/repeats/${id}`);
  const rawRepeat = { ...rent, createdBy: 'u1', createdAt: at, updatedAt: at };
  const newRepeat = db => F.doc(F.collection(db, `hubGroups/${gid}/repeats`));
  await refused('a monthly cost on the 29th', F.setDoc(newRepeat(u1.db), { ...rawRepeat, day: 29 }));
  await refused('a month that isn\'t one', F.setDoc(newRepeat(u1.db), { ...rawRepeat, next: '2026-13' }));
  await refused('a monthly cost in someone else\'s name', F.setDoc(newRepeat(u1.db), { ...rawRepeat, createdBy: 'u2' }));
  await refused('a monthly cost with no shares', F.setDoc(newRepeat(u1.db), { ...rawRepeat, owed: {} }));
  await refused('a field monthly costs don\'t use', F.setDoc(newRepeat(u1.db), { ...rawRepeat, interest: 1 }));
  await refused('an outsider adding a monthly cost', F.setDoc(newRepeat(u3.db), { ...rawRepeat, createdBy: 'u3' }));
  await refused('an outsider reading them', F.getDocs(F.collection(u3.db, `hubGroups/${gid}/repeats`)));
  const rentNow = async () => ({ id: rentId, ...(await F.getDoc(repeatRef(u1.db, rentId))).data() });
  await allowed('u2 changes it', store.saveRepeat(u2.db, 'u2', gid, { ...rent, amount: 4600000, owed: { [asha]: 2300000, [ravi]: 2300000 } }, await rentNow()));
  await refused('u2 taking it over', F.updateDoc(repeatRef(u2.db, rentId), { createdBy: 'u2' }));
  eq('a month adds a copy', await allowed('u2\'s app adds October', store.addRepeatMonth(u2.db, 'u2', gid, rentId, '2026-10')), true);
  const copy = (await F.getDoc(itemRef(u1.db, `${rentId}-2026-10`))).data();
  eq('…on the cost\'s day, carrying its id, at the changed amount', [copy?.date, copy?.repeat, copy?.amount, copy?.createdBy], ['2026-10-01', rentId, 4600000, 'u2']);
  eq('…and the cost moves on a month', (await rentNow()).next, '2026-11');
  eq('the same month again adds nothing', await allowed('u1\'s app tries October too', store.addRepeatMonth(u1.db, 'u1', gid, rentId, '2026-10')), false);
  // Two phones adding November at the same moment: it's added once.
  const both = await Promise.all([
    store.addRepeatMonth(u1.db, 'u1', gid, rentId, '2026-11').catch(e => e?.code ?? String(e)),
    store.addRepeatMonth(u2.db, 'u2', gid, rentId, '2026-11').catch(e => e?.code ?? String(e)),
  ]);
  eq('two phones at once: one adds it', both.filter(x => x === true).length, 1);
  const copies = (await F.getDocs(F.collection(u1.db, `hubGroups/${gid}/items`))).docs.filter(d => d.data().repeat === rentId);
  eq('…two months, no copy twice', copies.map(d => d.id).sort(), [`${rentId}-2026-10`, `${rentId}-2026-11`]);
  await allowed('u1 adds an expense that repeats every month', store.saveExpenseRepeating(u1.db, 'u1', gid,
    { title: 'Wi-Fi', amount: 118000, date: today, paidBy: asha, split: { how: 'equal', parts: { [asha]: 1, [ravi]: 1 } }, owed: { [asha]: 59000, [ravi]: 59000 } },
    { title: 'Wi-Fi', amount: 118000, paidBy: asha, split: { how: 'equal', parts: { [asha]: 1, [ravi]: 1 } }, owed: { [asha]: 59000, [ravi]: 59000 }, day: 28, next: '2026-12' },
    store.newItemId(u1.db, gid), store.newRepeatId(u1.db, gid)));
  await refused('an item\'s monthly cost id too long', F.setDoc(F.doc(F.collection(u1.db, `hubGroups/${gid}/items`)), { ...raw, repeat: 'x'.repeat(41) }));
  // An itemised bill keeps its lines inside the split, 40 at most.
  const lines = n => Array.from({ length: n }, (_, i) => ({ title: `Item ${i + 1}`, amount: 100, members: [asha] }));
  await allowed('u1 adds an itemised bill', store.saveExpense(u1.db, 'u1', gid, {
    title: 'Dinner', amount: 300, date: today, paidBy: asha, split: { how: 'amounts', parts: { [asha]: 300 }, lines: lines(3) }, owed: { [asha]: 300 },
  }));
  await refused('a bill with 41 lines', F.setDoc(F.doc(F.collection(u1.db, `hubGroups/${gid}/items`)), { ...raw, split: { how: 'amounts', parts: { [asha]: 30000, [ravi]: 30000 }, lines: lines(41) } }));
  await allowed('u2 stops the rent repeating', store.stopRepeat(u2.db, gid, await rentNow()));
  eq('…the months added stay', (await F.getDocs(F.collection(u1.db, `hubGroups/${gid}/items`))).docs.filter(d => d.data().repeat === rentId).length, 2);

  // ── Reminders (3 Dec 2026 review) ──────────────────────────────────────────
  await allowed('u1 reminds Ravi (u2)', store.sendNudge(u1.db, gid, asha, ravi, 30000));
  const nudges = await allowed('u2 sees it', F.getDocs(F.collection(u2.db, `hubGroups/${gid}/nudges`)));
  eq('…one, from Asha to Ravi', nudges?.docs.map(d => [d.id, d.data().from, d.data().to, d.data().amount]), [[`${asha}_${ravi}`, asha, ravi, 30000]]);
  await allowed('u1 reminds Ravi again (it replaces the first)', store.sendNudge(u1.db, gid, asha, ravi, 25000));
  const nudgeRef = (db, id) => F.doc(db, `hubGroups/${gid}/nudges/${id}`);
  const nudgeRaw = { from: asha, to: ravi, amount: 100, at };
  await refused('a reminder sent as someone else', F.setDoc(nudgeRef(u1.db, `${ravi}_${asha}`), { ...nudgeRaw, from: ravi, to: asha }));
  await refused('a reminder sent as a friend who hasn\'t joined', F.setDoc(nudgeRef(u1.db, `${meera}_${ravi}`), { ...nudgeRaw, from: meera }));
  await refused('a reminder under the wrong id', F.setDoc(nudgeRef(u1.db, 'sneaky'), nudgeRaw));
  await refused('a reminder for nothing', F.setDoc(nudgeRef(u1.db, `${asha}_${meera}`), { ...nudgeRaw, to: meera, amount: 0 }));
  await refused('a reminder to yourself', F.setDoc(nudgeRef(u1.db, `${asha}_${asha}`), { ...nudgeRaw, to: asha }));
  await refused('a field reminders don\'t use', F.setDoc(nudgeRef(u1.db, `${asha}_${meera}`), { ...nudgeRaw, to: meera, note: 'pay up' }));
  await refused('an outsider reading reminders', F.getDocs(F.collection(u3.db, `hubGroups/${gid}/nudges`)));
  await refused('an outsider sending one', F.setDoc(nudgeRef(u3.db, `${asha}_${ravi}`), nudgeRaw));
  // listenHub carries the monthly costs and reminders.
  const withBoth = await new Promise((done, fail) => {
    const timer = setTimeout(() => fail(new Error('listenHub never showed the monthly cost and the reminder')), 8000);
    const stop = store.listenHub(u2.db, 'u2', (s) => {
      const g = s.groups.find(x => x.group.id === gid);
      if (g?.ready && g.repeats.length === 1 && g.nudges.length === 1 && g.nudges[0].amount === 25000) { clearTimeout(timer); stop(); done(g); }
    });
  }).catch(e => e);
  eq('listenHub: the Wi-Fi every month and the reminder', withBoth instanceof Error ? withBoth.message : [withBoth.repeats[0].title, withBoth.nudges[0].amount], ['Wi-Fi', 25000]);
  await allowed('u2 dismisses the reminder', store.clearNudge(u2.db, gid, { id: `${asha}_${ravi}` }));
  await allowed('u1 reminds again later', store.sendNudge(u1.db, gid, asha, ravi, 25000));

  // ── Leaving and deleting ───────────────────────────────────────────────────
  await allowed('u2 leaves', store.leaveGroup(u2.db, 'u2', await groupNow(u2.db)));
  await refused('…and can no longer read it', F.getDoc(F.doc(u2.db, `hubGroups/${gid}`)));
  await refused('…or put themselves back', F.updateDoc(F.doc(u2.db, `hubGroups/${gid}`), { memberUids: ['u1', 'u2'] }));
  eq('…their member stays, marked as left', (await F.getDoc(F.doc(u1.db, `hubGroups/${gid}/members/${ravi}`))).data()?.left, true);
  await allowed('u1, now its one account, deletes the group', store.deleteGroup(u1.db, 'u1', await groupNow(u1.db)));
  eq('…and it\'s gone, items and all', (await F.getDocs(F.collection(u1.db, `hubGroups/${gid}/items`)).catch(e => e.code))?.size ?? 'refused', 'refused');

  // ── Pairs and invites ──────────────────────────────────────────────────────
  const madePair = store.createGroup(u1.db, 'u1', { name: 'Ravi', kind: 'pair', yourName: 'Asha', yourUpi: 'asha@okbank', friends: ['Ravi'] });
  await allowed('u1 starts a pair with one friend, their UPI ID with it', madePair.saved);
  const pair = madePair.id;
  const pm = await membersOf(u1.db, pair);
  eq('…with u1\'s UPI ID on their own member', Object.values(pm).find(x => x.uid === 'u1')?.upi, 'asha@okbank');
  await refused('reading an invite', F.getDoc(F.doc(u1.db, 'hubInvites/ABCD2345')));
  await refused('making an invite from the app', F.setDoc(F.doc(u1.db, 'hubInvites/ABCD2345'), { groupId: pair, createdBy: 'u1' }));
} finally {
  await Promise.all([deleteApp(u1.app), deleteApp(u2.app), deleteApp(u3.app)]);
}
console.log(failures ? `\n${failures} of ${checks} Hub rules checks failed` : `\nAll ${checks} Hub rules checks passed`);
process.exit(failures ? 1 : 0);
