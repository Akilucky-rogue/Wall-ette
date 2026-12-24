#!/usr/bin/env node
/**
 * Your own bank (1.10.0): services/bankProfileStore.ts against
 * firestore.rules (YOUR OWN BANK), on the emulator, with two accounts.
 *
 * Checks that the store's own writes are allowed (save in each of the three
 * ways money is written, change, rename, list, forget, forget them all), and
 * that the rules refuse: anyone else's set-ups; a set-up with other fields,
 * rows or amounts in it; one missing a field; a name, bank or signature too
 * long; a date order or money mode that doesn't exist; columns the mode
 * doesn't use, or missing ones it needs; a column that isn't a place from A
 * to CV.
 *
 * Needs the Firestore emulator:
 *   npx firebase emulators:exec --only firestore --project demo-wallette "node scripts/check-bank-profile-rules.mjs"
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
const outDir = join(root, 'node_modules', '.cache', 'check-bank-profile-rules');
mkdirSync(outDir, { recursive: true });
const outfile = join(outDir, 'bank-profiles.mjs');
await build({
  stdin: {
    contents: "export * from './services/bankProfileStore.ts'; export { profileDoc } from './services/bankProfile.ts';",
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
await fetch(`http://${host}/emulator/v1/projects/${projectId}/databases/mumbai/documents`, { method: 'DELETE' });

let apps = 0;
const as = uid => {
  const app = initializeApp({ projectId, apiKey: 'demo' }, `bank-profiles-${uid}-${apps++}`);
  const db = F.getFirestore(app, 'mumbai');
  F.connectFirestoreEmulator(db, hostname, Number(port), { mockUserToken: { sub: uid, user_id: uid } });
  return db;
};
const first = (listen, ...args) => new Promise((ok, fail) => {
  const stop = listen(...args, v => { stop(); ok(v); }, e => { stop(); fail(e); });
});

const asha = 'ashaUid', meera = 'meeraUid';
const A = as(asha), M = as(meera);

const split = { name: 'Axis Bank', bank: 'Axis Bank', signature: 'txn date|description|chq no|money out|money in|balance', columns: { date: 0, narration: 1, ref: 2, out: 3, in: 4, balance: 5 }, dates: 'dmy', amounts: 'split' };
const drcr = { name: 'Bank of Baroda', bank: 'Bank of Baroda', signature: 'value date|transaction remarks|amount inr|dr cr|balance inr', columns: { date: 0, narration: 1, amount: 2, drcr: 3, balance: 4 }, dates: 'dmy', amounts: 'drcr' };
const signed = { name: 'Federal Bank', bank: 'Federal Bank', signature: 'date|particulars|ref no|amount|running balance', columns: { date: 0, narration: 1, ref: 2, amount: 3 }, dates: 'mdy', amounts: 'signed' };

// ── Saving, in each way money is written ──
const one = S.saveBankProfile(A, asha, split);
await allowed('Asha saves a set-up (out and in)', one.done);
await allowed('… one with Dr/Cr', S.saveBankProfile(A, asha, drcr).done);
await allowed('… one with a signed amount, no balance', S.saveBankProfile(A, asha, signed).done);
eq('her set-ups', (await allowed('Asha lists them', S.listBankProfiles(A, asha)))?.map(p => p.name).sort(), ['Axis Bank', 'Bank of Baroda', 'Federal Bank']);
eq('and they keep coming', (await allowed('Asha listens to them', first(S.listenBankProfiles, A, asha)))?.length, 3);
await allowed('Asha changes one (Change set-up)', S.saveBankProfile(A, asha, { ...split, id: one.profile.id, createdAt: one.profile.createdAt, columns: { date: 0, narration: 1, out: 3, in: 4, balance: 5 } }).done);
eq('changed in place', (await S.listBankProfiles(A, asha)).filter(p => p.bank === 'Axis Bank').map(p => [p.id, p.columns.ref ?? null, p.createdAt]), [[one.profile.id, null, one.profile.createdAt]]);
await allowed('Asha renames it', S.renameBankProfile(A, asha, one.profile.id, '  Axis   salary '));
eq('renamed, its bank kept', (await S.listBankProfiles(A, asha)).filter(p => p.id === one.profile.id).map(p => [p.name, p.bank]), [['Axis salary', 'Axis Bank']]);

// ── Someone else's ──
await refused("Meera lists Asha's set-ups", S.listBankProfiles(M, asha));
await refused('Meera reads one', F.getDoc(F.doc(M, 'users', asha, 'bankProfiles', one.profile.id)));
await refused('Meera saves one to Asha', S.saveBankProfile(M, asha, split).done);
await refused('Meera renames one', S.renameBankProfile(M, asha, one.profile.id, 'Mine'));
await refused('Meera forgets one', S.deleteBankProfile(M, asha, one.profile.id));

// ── Shapes the rules refuse ──
const at = new Date().toISOString();
const good = S.profileDoc({ ...split, createdAt: at, updatedAt: at });
const put = (id, data) => F.setDoc(F.doc(A, 'users', asha, 'bankProfiles', id), data);
await allowed('the shape the store writes', put('shape0', good));
await refused('with rows in it', put('shape1', { ...good, rows: [{ date: '2026-10-01', amount: 100 }] }));
await refused('with an amount in it', put('shape2', { ...good, closing: 59634.65 }));
const { bank: _b, ...noBank } = good;
await refused('without its bank', put('shape3', noBank));
await refused('a name too long', put('shape4', { ...good, name: 'x'.repeat(41) }));
await refused('an empty name', put('shape5', { ...good, name: '' }));
await refused('a signature too long', put('shape6', { ...good, signature: 'x'.repeat(1001) }));
await refused('a date order that does not exist', put('shape7', { ...good, dates: 'ymd' }));
await refused('a money mode that does not exist', put('shape8', { ...good, amounts: 'both' }));
await refused('another version', put('shape9', { ...good, v: 2 }));
await refused('out and in, with an amount too', put('shape10', { ...good, columns: { ...good.columns, amount: 6 } }));
await refused('out and in, missing in', put('shape11', { ...good, columns: { date: 0, narration: 1, out: 3 } }));
await refused('Dr/Cr without an amount', put('shape12', { ...good, amounts: 'drcr', columns: { date: 0, narration: 1, drcr: 3 } }));
await refused('signed, with a Dr/Cr column', put('shape13', { ...good, amounts: 'signed', columns: { date: 0, narration: 1, amount: 2, drcr: 3 } }));
await refused('no date column', put('shape14', { ...good, columns: { narration: 1, out: 3, in: 4 } }));
await refused('an unknown column', put('shape15', { ...good, columns: { ...good.columns, payee: 7 } }));
await refused('a column past CV', put('shape16', { ...good, columns: { ...good.columns, balance: 100 } }));
await refused('a column below A', put('shape17', { ...good, columns: { ...good.columns, balance: -1 } }));
await refused('a column that is not a number', put('shape18', { ...good, columns: { ...good.columns, balance: 'F' } }));
await refused('a column with a fraction', put('shape19', { ...good, columns: { ...good.columns, balance: 5.5 } }));
await refused('an id that is not one', put('bad_id', good));

// ── Forgetting ──
await allowed('Asha forgets one', S.deleteBankProfile(A, asha, one.profile.id));
eq('gone', (await F.getDoc(F.doc(A, 'users', asha, 'bankProfiles', one.profile.id))).exists(), false);
await allowed('deleting the account forgets them all', S.deleteBankProfiles(A, asha));
eq('none left', (await S.listBankProfiles(A, asha)).length, 0);

console.log(failures ? `\n${failures} of ${checks} bank set-up rules checks failed` : `\nAll ${checks} bank set-up rules checks passed`);
process.exit(failures ? 1 : 0);
