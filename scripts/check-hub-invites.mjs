#!/usr/bin/env node
/**
 * Hub invites end to end (1.7.0): the functions in functions/src/index.ts
 * (hubInvite, hubInvitePeek, hubJoin, hubRevokeInvite, forgetHub) with the
 * store (services/hubStore.ts) and firestore.rules, on the emulators, with
 * made-up accounts signed in anonymously.
 *
 * Checks that a friend can claim the placeholder an invite is for and then
 * read the group; that the same link comes back; that others can join with
 * their name, but not as someone already taken; that a pair takes its one
 * friend only; that turned-off and expired links stop working; that leaving
 * drops your UPI ID and an invite brings you back to your own member; and
 * that deleting an account takes it out of its groups (and deletes the
 * groups only it was in), the ones it had left before too, with nothing
 * there saying which account it was.
 *
 * Needs the functions built (npm --prefix functions run build) and the
 * emulators:
 *   npx firebase emulators:exec --only auth,firestore,functions --project demo-wallette "node scripts/check-hub-invites.mjs"
 */
import { build } from 'esbuild'; // installed with Vite
import { mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const firestoreHost = process.env.FIRESTORE_EMULATOR_HOST;
const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST;
const functionsHost = process.env.FUNCTIONS_EMULATOR_HOST ?? '127.0.0.1:5001';
if (!firestoreHost || !authHost) {
  console.log('Emulators not running: start this with firebase emulators:exec (see the top of the file).');
  process.exit(1);
}
const projectId = process.env.GCLOUD_PROJECT || 'demo-wallette';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const outDir = join(root, 'node_modules', '.cache', 'check-hub-invites');
mkdirSync(outDir, { recursive: true });
const outfile = join(outDir, 'hubStore.mjs');
await build({
  entryPoints: [join(root, 'services', 'hubStore.ts')],
  bundle: true, format: 'esm', platform: 'node', outfile, logLevel: 'error',
  external: ['firebase', 'firebase/*'],
});
const store = await import(pathToFileURL(outfile).href);
const { initializeApp, deleteApp } = await import('firebase/app');
const A = await import('firebase/auth');
const F = await import('firebase/firestore');
const Fn = await import('firebase/functions');
F.setLogLevel('silent');

let failures = 0;
let checks = 0;
const eq = (label, actual, expected) => {
  checks++;
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a !== e) { failures++; console.log(`  FAIL ${label}: got ${a}, expected ${e}`); }
};
const refusedWith = async (label, p, code) => {
  try { await p; eq(`${label} (should be refused)`, 'allowed', code); } catch (e) { eq(label, e?.code, code); }
};

const base = `http://${firestoreHost}/v1/projects/${projectId}/databases/mumbai/documents`;
const owner = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' };
const serverSet = async (path, fields) => {
  const body = { fields: Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, typeof v === 'boolean' ? { booleanValue: v } : v === null ? { nullValue: null } : { stringValue: String(v) }])) };
  const res = await fetch(`${base}/${path}`, { method: 'PATCH', headers: owner, body: JSON.stringify(body) });
  if (!res.ok) throw new Error(`server write ${path}: ${res.status}`);
};
const serverDelete = async (path) => {
  const res = await fetch(`${base}/${path}`, { method: 'DELETE', headers: owner });
  if (!res.ok) throw new Error(`server delete ${path}: ${res.status}`);
};
const serverGet = async (path) => {
  const res = await fetch(`${base}/${path}`, { headers: owner });
  if (res.status === 404) return null;
  const doc = await res.json();
  const out = {};
  for (const [k, v] of Object.entries(doc.fields ?? {})) {
    out[k] = v.stringValue ?? v.booleanValue ?? (v.arrayValue ? (v.arrayValue.values ?? []).map(x => x.stringValue) : v.integerValue ?? null);
  }
  return out;
};
const serverList = async (path) => {
  const res = await fetch(`${base}/${path}?pageSize=300`, { headers: owner });
  const body = await res.json();
  return (body.documents ?? []).map(d => ({ id: d.name.split('/').pop(), name: d.fields?.name?.stringValue, uid: d.fields?.uid?.stringValue ?? null, upi: d.fields?.upi?.stringValue ?? null, left: d.fields?.left?.booleanValue ?? false }));
};
/** Everything the database holds about a group, as text: whose account is still named in it? */
const everythingIn = async (gid) => {
  const parts = await Promise.all(['', '/members', '/items', '/repeats', '/nudges'].map(async sub => (await fetch(`${base}/hubGroups/${gid}${sub}${sub ? '?pageSize=300' : ''}`, { headers: owner })).text()));
  return parts.join('\n');
};
await fetch(`http://${firestoreHost}/emulator/v1/projects/${projectId}/databases/mumbai/documents`, { method: 'DELETE' });

const apps = [];
const person = async (name) => {
  const app = initializeApp({ projectId, apiKey: 'demo-key', authDomain: `${projectId}.firebaseapp.com` }, name);
  apps.push(app);
  const auth = A.getAuth(app);
  A.connectAuthEmulator(auth, `http://${authHost}`, { disableWarnings: true });
  const { user } = await A.signInAnonymously(auth);
  const db = F.initializeFirestore(app, {}, 'mumbai');
  const [h, p] = firestoreHost.split(':');
  F.connectFirestoreEmulator(db, h, Number(p));
  const fns = Fn.getFunctions(app, 'asia-south1');
  const [fh, fp] = functionsHost.split(':');
  Fn.connectFunctionsEmulator(fns, fh, Number(fp));
  const call = async (fn, data) => (await Fn.httpsCallable(fns, fn)(data)).data;
  return { app, db, uid: user.uid, call };
};
const membersOf = async (db, gid) => {
  const snap = await F.getDocs(F.collection(db, `hubGroups/${gid}/members`));
  return Object.fromEntries(snap.docs.map(d => [d.id, d.data()]));
};
const idOf = (members, name) => Object.keys(members).find(id => members[id].name === name);
const groupNow = async (db, gid) => {
  const [g, m] = await Promise.all([F.getDoc(F.doc(db, `hubGroups/${gid}`)), membersOf(db, gid)]);
  return { id: gid, ...g.data(), members: m };
};
const until = async (what, test, ms = 15000) => {
  const end = Date.now() + ms;
  for (;;) {
    if (await test()) return true;
    if (Date.now() > end) { eq(`${what} (timed out)`, false, true); return false; }
    await new Promise(r => setTimeout(r, 300));
  }
};

try {
  const asha = await person('asha'), ravi = await person('ravi'), dev = await person('dev'), outsider = await person('outsider');

  // ── Making invites ─────────────────────────────────────────────────────────
  const made = store.createGroup(asha.db, asha.uid, { name: 'Goa trip', kind: 'group', yourName: 'Asha', friends: ['Ravi', 'Meera'] });
  await made.saved;
  const gid = made.id;
  const m0 = await membersOf(asha.db, gid);
  const raviId = idOf(m0, 'Ravi'), meeraId = idOf(m0, 'Meera'), ashaId = idOf(m0, 'Asha');

  const anyone = await asha.call('hubInvite', { groupId: gid });
  eq('a link for the group', [anyone.code.length, anyone.link.endsWith(`/app/join/${anyone.code}`)], [10, true]);
  const forRavi = await asha.call('hubInvite', { groupId: gid, memberId: raviId });
  eq('a link for Ravi is another link', forRavi.code !== anyone.code, true);
  eq('asking again gives the same link', (await asha.call('hubInvite', { groupId: gid })).code, anyone.code);
  await refusedWith('someone outside the group can\'t make one', outsider.call('hubInvite', { groupId: gid }), 'functions/permission-denied');
  await refusedWith('…nor for a friend who has an account', asha.call('hubInvite', { groupId: gid, memberId: ashaId }), 'functions/failed-precondition');
  await refusedWith('signed out, nothing', (async () => {
    const app = initializeApp({ projectId, apiKey: 'demo-key' }, 'signed-out');
    apps.push(app);
    const fns = Fn.getFunctions(app, 'asia-south1');
    const [fh, fp] = functionsHost.split(':');
    Fn.connectFunctionsEmulator(fns, fh, Number(fp));
    return Fn.httpsCallable(fns, 'hubInvite')({ groupId: gid });
  })(), 'functions/unauthenticated');
  await refusedWith('the app can\'t read invites', F.getDoc(F.doc(asha.db, `hubInvites/${anyone.code}`)), 'permission-denied');

  // ── Claiming a placeholder ─────────────────────────────────────────────────
  const peek = await ravi.call('hubInvitePeek', { code: forRavi.code.toLowerCase() });
  eq('Ravi sees what the invite is for', [peek.ok, peek.name, peek.invitedBy, peek.suggested, peek.already, peek.people], [true, 'Goa trip', 'Asha', raviId, false, 3]);
  eq('…and who hasn\'t joined yet', peek.placeholders.map(p => p.name), ['Ravi', 'Meera']);
  await refusedWith('before joining, Ravi can\'t read the group', F.getDoc(F.doc(ravi.db, `hubGroups/${gid}`)), 'permission-denied');
  const joined = await ravi.call('hubJoin', { code: forRavi.code, memberId: raviId, upi: 'Ravi@OkSBI' });
  eq('Ravi joins as Ravi', joined, { ok: true, groupId: gid });
  const g1 = await groupNow(ravi.db, gid);
  eq('…and now reads the group, with his account and UPI ID on his member', [g1.memberUids.includes(ravi.uid), g1.members[raviId].uid === ravi.uid, g1.members[raviId].upi], [true, true, 'ravi@oksbi']);
  eq('joining again changes nothing', await ravi.call('hubJoin', { code: forRavi.code, memberId: raviId }), { ok: true, groupId: gid, already: true });
  eq('a peek says so', (await ravi.call('hubInvitePeek', { code: anyone.code })).already, true);
  eq('Dev can\'t join as Ravi', (await dev.call('hubJoin', { code: forRavi.code, memberId: raviId })).ok, false);
  eq('a bad UPI ID is refused', (await dev.call('hubJoin', { code: anyone.code, name: 'Dev', upi: 'not a upi' })).ok, false);
  eq('Dev joins with his own name', (await dev.call('hubJoin', { code: anyone.code, name: 'Dev' })).ok, true);
  const m1 = await membersOf(dev.db, gid);
  const devId = idOf(m1, 'Dev');
  eq('…as a new member, added by Asha who invited him', [m1[devId]?.uid === dev.uid, m1[devId]?.addedBy === asha.uid, Object.keys(m1).length], [true, true, 4]);
  eq('Meera is still a placeholder', m1[meeraId].uid ?? null, null);
  eq('a made-up code is refused in words', (await outsider.call('hubInvitePeek', { code: 'ABCDEFGHJK' })).ok, false);
  eq('…so is a malformed one', (await outsider.call('hubInvitePeek', { code: 'hello' })).message.includes("doesn't look like"), true);

  // ── Turning links off, and expiry ──────────────────────────────────────────
  await refusedWith('an outsider can\'t turn the links off', outsider.call('hubRevokeInvite', { groupId: gid }), 'functions/permission-denied');
  eq('Ravi turns them all off', (await ravi.call('hubRevokeInvite', { groupId: gid })).revoked, 2);
  const after = await outsider.call('hubInvitePeek', { code: anyone.code });
  eq('…and the link stops working', [after.ok, after.message.includes('turned off')], [false, true]);
  const fresh = await asha.call('hubInvite', { groupId: gid });
  eq('a new link after that is a new code', fresh.code !== anyone.code, true);
  await serverSet('hubInvites/EXPRD23456', { groupId: gid, memberId: null, createdBy: asha.uid, createdAt: '2026-01-01T00:00:00.000Z', expiresAt: '2026-01-15T00:00:00.000Z' });
  const old = await outsider.call('hubInvitePeek', { code: 'EXPRD23456' });
  eq('an expired link says so', [old.ok, old.message.includes('expired')], [false, true]);
  eq('…and can\'t be joined', (await outsider.call('hubJoin', { code: 'EXPRD23456', name: 'Sam' })).ok, false);
  await asha.call('hubInvite', { groupId: gid, memberId: meeraId });
  eq('making a link tidies the spent ones', [await serverGet('hubInvites/EXPRD23456'), await serverGet(`hubInvites/${anyone.code}`)], [null, null]);

  // ── Leaving and coming back ────────────────────────────────────────────────
  await store.leaveGroup(ravi.db, ravi.uid, await groupNow(ravi.db, gid));
  const gone = (await serverList(`hubGroups/${gid}/members`)).find(m => m.id === raviId);
  eq('leaving keeps Ravi\'s member, marked as left, without his UPI ID', [gone.left, gone.upi], [true, null]);
  eq('back with any link, to his own member', (await ravi.call('hubJoin', { code: fresh.code, name: 'Someone else' })).ok, true);
  const back = (await serverList(`hubGroups/${gid}/members`)).find(m => m.id === raviId);
  eq('…no longer marked as left', [back.left, back.uid === ravi.uid], [false, true]);

  // ── A pair ─────────────────────────────────────────────────────────────────
  const kiran = await person('kiran'), sam = await person('sam');
  const pairMade = store.createGroup(asha.db, asha.uid, { name: 'Kiran', kind: 'pair', yourName: 'Asha', friends: ['Kiran'] });
  await pairMade.saved;
  const pairLink = await asha.call('hubInvite', { groupId: pairMade.id });
  const pairPeek = await kiran.call('hubInvitePeek', { code: pairLink.code });
  eq('a pair is named after who invites', [pairPeek.kind, pairPeek.name], ['pair', 'Asha']);
  eq('Kiran joins it, whatever name he types', (await kiran.call('hubJoin', { code: pairLink.code, name: 'K' })).ok, true);
  const pm = await membersOf(kiran.db, pairMade.id);
  eq('…as the placeholder', Object.values(pm).filter(m => m.uid === kiran.uid).map(m => m.name), ['Kiran']);
  const third = await sam.call('hubJoin', { code: pairLink.code, name: 'Sam' });
  eq('nobody else joins a pair', [third.ok, third.message.includes('already joined')], [false, true]);

  // ── Deleting an account ────────────────────────────────────────────────────
  const solo = store.createGroup(dev.db, dev.uid, { name: 'Dev alone', kind: 'group', yourName: 'Dev', friends: ['Nobody yet'] });
  await solo.saved;
  // What Dev put into Goa trip: a friend, an expense, a change to one of Asha's, a payment and a monthly cost.
  const half = { split: { how: 'equal', parts: { [ashaId]: 1, [devId]: 1 } }, owed: { [ashaId]: 5000, [devId]: 5000 } };
  const itemsOf = async () => Object.fromEntries((await F.getDocs(F.collection(asha.db, `hubGroups/${gid}/items`))).docs.map(d => [d.id, { id: d.id, ...d.data() }]));
  const cab = await store.saveExpense(dev.db, dev.uid, gid, { title: 'Cab', amount: 10000, date: '2026-12-20', paidBy: devId, ...half });
  const lunch = await store.saveExpense(asha.db, asha.uid, gid, { title: 'Lunch', amount: 8000, date: '2026-12-20', paidBy: ashaId, ...half });
  await store.saveExpense(dev.db, dev.uid, gid, { title: 'Lunch', amount: 10000, date: '2026-12-20', paidBy: ashaId, ...half }, (await itemsOf())[lunch]);
  await store.recordSettlement(dev.db, dev.uid, gid, { amount: 2500, date: '2026-12-21', paidBy: devId, to: ashaId, method: 'cash', status: 'confirmed' });
  await store.saveRepeat(dev.db, dev.uid, gid, { title: 'Wi-Fi', amount: 10000, paidBy: devId, ...half, day: 5, next: '2027-01' });
  await store.addPeople(dev.db, dev.uid, gid, ['Zoya']);
  const before = await itemsOf();
  eq('Dev\'s account is on what he added and changed', [before[cab].createdBy === dev.uid, before[lunch].createdBy === asha.uid, before[lunch].updatedBy === dev.uid], [true, true, true]);
  await serverSet(`users/${dev.uid}`, { name: 'made up' });
  await serverDelete(`users/${dev.uid}`);
  await until('deleting Dev\'s account takes him out of Goa trip', async () => !(await serverGet(`hubGroups/${gid}`)).memberUids.includes(dev.uid));
  const devGone = (await serverList(`hubGroups/${gid}/members`)).find(m => m.id === devId);
  eq('…his member stays, as left, without his name', [devGone.name, devGone.uid, devGone.upi, devGone.left], ['Former member', null, null, true]);
  await until('…and deletes the group only he was in, members and all', async () =>
    (await serverGet(`hubGroups/${solo.id}`)) === null && (await serverList(`hubGroups/${solo.id}/members`)).length === 0);
  eq('the others still read Goa trip', (await groupNow(asha.db, gid)).memberUids.includes(asha.uid), true);
  await until('nothing in Goa trip says which account was his', async () => !(await everythingIn(gid)).includes(dev.uid));
  const kept = await itemsOf();
  const same = i => [i.title, i.amount, i.paidBy, i.owed, i.updatedAt];
  eq('…while what he added and changed stays as it was', [same(kept[cab]), same(kept[lunch])], [same(before[cab]), same(before[lunch])]);
  eq('…and Asha\'s own stays hers', kept[lunch].createdBy === asha.uid, true);
  eq('Asha can still change what he added', await store.saveExpense(asha.db, asha.uid, gid, { title: 'Cab', amount: 12000, date: '2026-12-20', paidBy: devId, split: half.split, owed: { [ashaId]: 6000, [devId]: 6000 } }, kept[cab]).then(() => 'saved', e => e.code), 'saved');

  // ── Leaving first, and deleting the account later ──────────────────────────
  // Leaving keeps Ravi's member, and which account it was, so an invite brings him back to it. Deleting the account
  // must find it there too: he's no longer among the group's accounts.
  await store.saveExpense(ravi.db, ravi.uid, gid, { title: 'Ferry', amount: 10000, date: '2026-12-22', paidBy: raviId, ...half });
  await store.leaveGroup(ravi.db, ravi.uid, await groupNow(ravi.db, gid));
  const stamp = (await serverGet(`hubGroups/${gid}`)).updatedAt;
  await serverSet(`families/famRavi/members/${ravi.uid}`, { name: 'Ravi', uid: ravi.uid, role: 'member' });
  await serverSet(`users/${ravi.uid}`, { name: 'made up' });
  await serverDelete(`users/${ravi.uid}`);
  await until('deleting Ravi\'s account later takes his name off Goa trip', async () => (await serverList(`hubGroups/${gid}/members`)).find(m => m.id === raviId).name !== 'Ravi');
  const raviGone = (await serverList(`hubGroups/${gid}/members`)).find(m => m.id === raviId);
  eq('…his member stays, as left, without his name or account', [raviGone.name, raviGone.uid, raviGone.upi, raviGone.left], ['Former member 2', null, null, true]);
  await until('…and nothing there says which account was his', async () => !(await everythingIn(gid)).includes(ravi.uid));
  eq('…nor does the group move up the others\' list for it', (await serverGet(`hubGroups/${gid}`)).updatedAt, stamp);
  eq('a member of something else isn\'t touched', (await serverGet(`families/famRavi/members/${ravi.uid}`)).name, 'Ravi');
} finally {
  await Promise.all(apps.map(a => deleteApp(a)));
}
console.log(failures ? `\n${failures} of ${checks} Hub invite checks failed` : `\nAll ${checks} Hub invite checks passed`);
process.exit(failures ? 1 : 0);
