#!/usr/bin/env node
/**
 * Profiles you manage (1.9.0): services/profileStore.ts and a profile's
 * wallet (services/monthStore.ts with a profile's path) against
 * firestore.rules (PROFILES), on the emulator, with two accounts.
 *
 * Checks that the store's own writes are allowed (add, rename, a month of
 * entries, delete with its wallet), and that the rules refuse: anyone
 * else's profiles, their settings or months; a profile with other fields or
 * a name too long; months out of shape.
 *
 * Needs the Firestore emulator:
 *   npx firebase emulators:exec --only firestore --project demo-wallette "node scripts/check-profile-rules.mjs"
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
const outDir = join(root, 'node_modules', '.cache', 'check-profile-rules');
mkdirSync(outDir, { recursive: true });
const outfile = join(outDir, 'profiles.mjs');
await build({
  stdin: {
    contents: "export * from './services/profileStore.ts'; export { saveToMonths, deleteMonths, monthsCollection } from './services/monthStore.ts'; export { emptyLayout } from './services/months.ts';",
    resolveDir: root, loader: 'ts',
  },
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
await fetch(`http://${host}/emulator/v1/projects/${projectId}/databases/(default)/documents`, { method: 'DELETE' });

let apps = 0;
const as = uid => {
  const app = initializeApp({ projectId, apiKey: 'demo' }, `profiles-${uid}-${apps++}`);
  const db = F.getFirestore(app);
  F.connectFirestoreEmulator(db, hostname, Number(port), { mockUserToken: { sub: uid, user_id: uid } });
  return db;
};
const first = (listen, ...args) => new Promise((ok, fail) => {
  const stop = listen(...args, v => { stop(); ok(v); }, e => { stop(); fail(e); });
});

const asha = 'ashaUid', meera = 'meeraUid';
const A = as(asha), M = as(meera);

// ── Adding and reading ──
const pid = await allowed('Asha adds a profile', S.addProfile(A, asha, '  Amma  ', 'INR'));
eq('her profiles', (await allowed('Asha lists them', first(S.listenProfiles, A, asha)))?.map(p => p.name), ['Amma']);
const prefs = await allowed('its settings', F.getDoc(F.doc(A, 'users', asha, 'profiles', pid, 'settings', 'preferences')));
eq('a wallet by month, set up, in her currency', [prefs?.get('entriesIn'), prefs?.get('onboarding')?.done, prefs?.get('currency'), prefs?.get('profileName')], ['months', true, 'INR', 'Amma']);
await allowed('Asha renames it', S.renameProfile(A, asha, pid, 'Amma Rao'));
await refused('Meera lists Asha\'s profiles', first(S.listenProfiles, M, asha));
await refused('Meera reads one', F.getDoc(F.doc(M, 'users', asha, 'profiles', pid)));
await refused('Meera adds one to Asha', S.addProfile(M, asha, 'X', 'INR'));
await refused('Meera reads its settings', F.getDoc(F.doc(M, 'users', asha, 'profiles', pid, 'settings', 'preferences')));
await refused('a profile with other fields', F.setDoc(F.doc(A, 'users', asha, 'profiles', 'p2'), { name: 'X', plan: 'plus' }));
await refused('a name too long', F.setDoc(F.doc(A, 'users', asha, 'profiles', 'p3'), { name: 'x'.repeat(41) }));

// ── Its entries, by month ──
const wallet = `users/${asha}/profiles/${pid}`;
const layout = S.emptyLayout();
await allowed('a month of entries', S.saveToMonths(A, wallet, layout, [{ id: 'e1', amount: 1200, type: 'EXPENSE', category: 'Medicine', date: '2026-11-04', merchant: 'Apollo Pharmacy' }]));
const months = await allowed('Asha reads its months', F.getDocs(S.monthsCollection(A, wallet)));
eq('in its own month document', months?.docs.map(d => d.id), ['2026-11']);
await refused('Meera reads its months', F.getDocs(S.monthsCollection(M, wallet)));
await refused('Meera writes a month', S.saveToMonths(M, wallet, S.emptyLayout(), [{ id: 'x', amount: 1, type: 'EXPENSE', category: 'x', date: '2026-11-04' }]));
await refused('a month that isn\'t one', F.setDoc(F.doc(A, wallet, 'months', 'november'), { entries: {} }));
await refused('a month with other fields', F.setDoc(F.doc(A, wallet, 'months', '2026-10'), { entries: {}, total: 5 }));
eq('her own wallet is untouched', (await allowed('Asha reads her own months', F.getDocs(S.monthsCollection(A, asha))))?.size, 0);

// ── Deleting ──
await refused('Meera deletes it', S.deleteProfile(M, asha, pid));
await allowed('Asha deletes it', S.deleteProfile(A, asha, pid));
eq('gone, wallet and all', [
  (await F.getDoc(F.doc(A, 'users', asha, 'profiles', pid))).exists(),
  (await F.getDocs(S.monthsCollection(A, wallet))).size,
  (await F.getDoc(F.doc(A, 'users', asha, 'profiles', pid, 'settings', 'preferences'))).exists(),
], [false, 0, false]);

console.log(failures ? `\n${failures} of ${checks} profile rules checks failed` : `\nAll ${checks} profile rules checks passed`);
process.exit(failures ? 1 : 0);
