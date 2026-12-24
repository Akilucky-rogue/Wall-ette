#!/usr/bin/env node
/**
 * Shared in Firestore: services/shareStore.ts and the copy services/sharedCopy.ts
 * builds, against firestore.rules (SHARED), on the emulator. Asha shares with
 * Ravi; Meera is outside it. The shares themselves are made as the server
 * makes them (functions/src/index.ts: shareCreate, shareAccept).
 *
 * Checks that the store's own reads and writes are allowed, and that the
 * rules refuse:
 *   - reading a share that's neither yours nor opened by you, or asking for
 *     someone else's; making, changing or deleting a share from the app; any
 *     use of share links (server only)
 *   - the copy: written by anyone but the owner; a document above the
 *     share's level or outside its months; one out of shape (other fields,
 *     amounts that aren't whole paise, a month that isn't its own, too many
 *     entries, categories, parts or accounts; a wallet that isn't a
 *     business's or an HUF's, or with a GSTIN); read by anyone but the owner
 *     and, until the share ends, the person it's for
 *   - questions: asked by anyone but that person while it lasts, or with an
 *     answer, or too long; answered by anyone but the owner, or with the
 *     question changed
 *   - the owner's record and the share's account keys: read by the owner
 *     only, written by the server only
 *
 * Needs the Firestore emulator:
 *   npx firebase emulators:exec --only firestore --project demo-wallette "node scripts/check-shared-rules.mjs"
 */
import { build } from 'esbuild'; // installed with Vite
import { mkdirSync, writeFileSync } from 'node:fs';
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
// The store and the copy, built where Node finds the same firebase package as this script.
const outDir = join(root, 'node_modules', '.cache', 'check-shared-rules');
mkdirSync(outDir, { recursive: true });
const entry = join(outDir, 'entry.ts');
writeFileSync(entry, [
  `export * from ${JSON.stringify(join(root, 'services', 'shareStore.ts'))};`,
  `export { buildCopy } from ${JSON.stringify(join(root, 'services', 'sharedCopy.ts'))};`,
  `export { insidePairs } from ${JSON.stringify(join(root, 'services', 'cashflow.ts'))};`,
  `export { accountKey, cashMoves } from ${JSON.stringify(join(root, 'services', 'accounts.ts'))};`,
].join('\n'));
const outfile = join(outDir, 'shareStore.mjs');
await build({
  entryPoints: [entry],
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
  if (v instanceof Date) return { timestampValue: v.toISOString() };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(value) } };
  if (typeof v === 'object') return { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, value(x)])) } };
  return { stringValue: String(v) };
};
const server = async (path, data) => {
  const r = await fetch(`${base}/${path}`, { method: 'PATCH', headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' }, body: JSON.stringify({ fields: value(data).mapValue.fields }) });
  if (!r.ok) throw new Error(`server ${path}: ${r.status} ${await r.text()}`);
};
await fetch(`http://${host}/emulator/v1/projects/${projectId}/databases/mumbai/documents`, { method: 'DELETE' });

let apps = 0;
const as = uid => {
  const app = initializeApp({ projectId, apiKey: 'demo' }, `shared-${uid}-${apps++}`);
  const db = F.getFirestore(app, 'mumbai');
  F.connectFirestoreEmulator(db, hostname, Number(port), { mockUserToken: { sub: uid, user_id: uid } });
  return db;
};
const first = (listen, ...args) => new Promise((ok, fail) => {
  const stop = listen(...args, v => { stop(); ok(v); }, e => { stop(); fail(e); });
});

const asha = 'ashaUid', ravi = 'raviUid', meera = 'meeraUid';
const A = as(asha), R = as(ravi), M = as(meera);
const DAY = 86_400_000;
const at = n => new Date(Date.UTC(2026, 11, 1, 10, n)).toISOString();

// ── Shares, as the server makes and opens them ──────────────────────────────
const share = (owner, extra) => ({
  ownerUid: owner, ownerName: owner === asha ? 'Asha' : 'Meera', label: 'My CA', level: 'entries', allAccounts: true, accountNames: [],
  period: 'from', from: '2026-01', notes: false, createdAt: at(0), updatedAt: at(0), ...extra,
});
// Every entry from January, opened by Ravi, for a month more.
await server('shares/s1', share(asha, { viewerUid: ravi, viewerName: 'Ravi', acceptedAt: at(5), until: new Date(Date.now() + 30 * DAY), untilDay: '2027-01-01', createdAt: at(1) }));
// A summary of the last financial year, opened by Ravi, ended yesterday.
await server('shares/s2', share(asha, { level: 'summary', period: 'fy', from: '2025-04', to: '2026-03', viewerUid: ravi, viewerName: 'Ravi', until: new Date(Date.now() - DAY), untilDay: '2026-11-30', createdAt: at(2) }));
// Balances of one account, its link not opened yet.
await server('shares/s3', share(asha, { level: 'balances', allAccounts: false, accountNames: ['Salary'], period: 'last12', from: '2026-01', createdAt: at(3) }));
// Meera's, for Ravi.
await server('shares/s4', share(meera, { level: 'summary', viewerUid: ravi, viewerName: 'Ravi', createdAt: at(4) }));
await server('shareInvites/ABCDE23456', { shareId: 's3', createdBy: asha, createdAt: at(3), expiresAt: new Date(Date.now() + 14 * DAY).toISOString() });
await server(`users/${asha}/shareLog/l1`, { at: at(1), event: 'created', shareId: 's1', label: 'My CA', level: 'entries', period: 'From Jan 2026', accounts: 'All accounts', until: '1 Jan 2027', notes: false });
const hdfc = S.accountKey('HDFC Bank', '1234');
await server(`users/${asha}/shareKeys/accounts`, { s3: [hdfc] });

// ── Reading shares ──────────────────────────────────────────────────────────
eq('Asha lists the shares she made', (await allowed('Asha lists her shares', first(S.listenSharesIOwn, A, asha)))?.map(s => s.id), ['s1', 's2', 's3']);
const seen = await allowed('Ravi lists the shares he sees', first(S.listenSharesISee, R, ravi));
eq('Ravi sees the ones opened for him, from both', seen?.map(s => [s.id, s.ownerName]), [['s1', 'Asha'], ['s2', 'Asha'], ['s4', 'Meera']]);
eq('a share\'s end reads as a date', seen?.[0].until instanceof Date, true);
eq('Meera sees none', (await allowed('Meera lists hers', first(S.listenSharesISee, M, meera)))?.length, 0);
await refused('Meera asks for Asha\'s shares', F.getDocs(F.query(F.collection(M, 'shares'), F.where('ownerUid', '==', asha))));
await refused('Meera reads a share of Asha\'s', F.getDoc(F.doc(M, 'shares', 's1')));
await refused('Ravi reads one not opened by him', F.getDoc(F.doc(R, 'shares', 's3')));
await refused('anyone asks for every share', F.getDocs(F.collection(A, 'shares')));
await refused('Asha reads Meera\'s share for Ravi', F.getDoc(F.doc(A, 'shares', 's4')));

// ── Shares change on the server only ────────────────────────────────────────
await refused('Asha makes a share from the app', F.setDoc(F.doc(A, 'shares', 'mine'), share(asha, {})));
await refused('Asha widens a share from the app', F.updateDoc(F.doc(A, 'shares', 's3'), { level: 'entries' }));
await refused('Asha moves its end from the app', F.updateDoc(F.doc(A, 'shares', 's2'), { until: F.Timestamp.fromMillis(Date.now() + 365 * DAY) }));
await refused('Asha deletes a share from the app', F.deleteDoc(F.doc(A, 'shares', 's1')));
await refused('Ravi opens a share from the app', F.updateDoc(F.doc(R, 'shares', 's3'), { viewerUid: ravi }));
await refused('Meera opens one for herself', F.updateDoc(F.doc(M, 'shares', 's3'), { viewerUid: meera, viewerName: 'Meera' }));
await refused('Asha reads a share link', F.getDoc(F.doc(A, 'shareInvites', 'ABCDE23456')));
await refused('Ravi reads a share link', F.getDoc(F.doc(R, 'shareInvites', 'ABCDE23456')));
await refused('Asha makes a share link', F.setDoc(F.doc(A, 'shareInvites', 'ZZZZZ23456'), { shareId: 's1', createdBy: asha }));

// ── The copy, as the owner's device builds it ───────────────────────────────
const e = (id, amount, type, date, extra = {}) => ({ id, amount, type, date, category: 'Other', merchant: id, account: hdfc, ...extra });
const anchors = { [hdfc]: { bank: 'HDFC Bank', last4: '1234', opening: 25000, asOf: '2026-01-01', name: 'Salary' } };
const ledger = [
  e('pay', 90000, 'INCOME', '2026-11-01', { category: 'Salary' }),
  e('rent', 22000, 'EXPENSE', '2026-11-05', { category: 'Rent' }),
  e('sip', 5000, 'EXPENSE', '2026-11-10', { category: 'Investment' }),
  e('old', 1200, 'EXPENSE', '2025-06-14', { category: 'Shopping' }),
];
const flowOf = t => (t.category === 'Investment' ? { flow: 'moved', moved: 'investment', rule: null } : { flow: t.type === 'INCOME' ? 'income' : 'spend', moved: null, rule: null });
const today = new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
const build1 = (s, keys = null) => S.buildCopy({
  share: s, keys, entries: ledger, counted: ledger.filter(t => flowOf(t).flow !== 'moved'), flowOf, anchors,
  unassignedOpening: 0, pairs: S.insidePairs([], new Map(), new Map()), today, updatedAt: new Date().toISOString(),
});
const s1 = share(asha, {});
const copy1 = build1(s1);
let written = 0;
for (const [id, d] of copy1) { await allowed(`Asha writes ${id} of the copy`, S.writeCopyDoc(A, 's1', id, d)); written++; }
eq('the copy for Every entry from January', [written, copy1.has('e_2026-11_1'), copy1.has('m_2025-06')], [written, true, false]);
const s2copy = build1(share(asha, { level: 'summary', period: 'fy', from: '2025-04', to: '2026-03' }));
for (const [id, d] of s2copy) await allowed(`Asha writes ${id} of a year's summary`, S.writeCopyDoc(A, 's2', id, d));
for (const [id, d] of build1(share(asha, { level: 'balances', period: 'last12', from: '2026-01' }), [hdfc])) await allowed(`Asha writes ${id} of the balances`, S.writeCopyDoc(A, 's3', id, d));

const balances = copy1.get('balances');
const nov = copy1.get('m_2026-11');
const novEntries = copy1.get('e_2026-11_1');
const monthDoc = m => ({ ...nov, month: m, updatedAt: new Date().toISOString() });
const entriesDoc = (m, part = 1, extra = {}) => ({ ...novEntries, month: m, part, ...extra });

// Above the share's level, or outside its months.
await refused('a month before the share\'s first', S.writeCopyDoc(A, 's1', 'm_2025-12', monthDoc('2025-12')));
await refused('entries before the share\'s first month', S.writeCopyDoc(A, 's1', 'e_2025-12_1', entriesDoc('2025-12')));
await refused('a month on a Balances share', S.writeCopyDoc(A, 's3', 'm_2026-11', monthDoc('2026-11')));
await refused('entries on a Summary share', S.writeCopyDoc(A, 's2', 'e_2025-06_1', entriesDoc('2025-06')));
await refused('a month after a financial year\'s end', S.writeCopyDoc(A, 's2', 'm_2026-04', monthDoc('2026-04')));
await refused('a month before a financial year\'s start', S.writeCopyDoc(A, 's2', 'm_2025-03', monthDoc('2025-03')));
await allowed('the last month of the financial year', S.writeCopyDoc(A, 's2', 'm_2026-03', monthDoc('2026-03')));
await refused('a document that isn\'t one of the copy\'s', S.writeCopyDoc(A, 's1', 'notes', monthDoc('2026-11')));
await refused('a month that doesn\'t exist', S.writeCopyDoc(A, 's1', 'm_2026-13', monthDoc('2026-13')));
await refused('a part beyond 99', S.writeCopyDoc(A, 's1', 'e_2026-11_100', entriesDoc('2026-11', 100)));

// From 1.15.0: a month's statements and a year's tax pack, for a share of every account.
const st = { month: '2026-11', asOf: '2026-11-30', running: false, status: { covered: true, closed: true, reopened: false, revised: false },
  nw: { asOf: '2026-11-30', assets: { total: 25000, lines: [] }, liabilities: { total: 0, lines: [] }, awaiting: 0, total: 25000, provisional: false },
  bridge: { from: '2026-11-01', to: '2026-11-30', opening: 0, surplus: 0, realised: 0, unrealised: 0, added: 0, closing: 25000, holds: true },
  waits: { unsorted: { count: 0, amount: 0, outCount: 0, inCount: 0 }, waiting: {}, count: 0, amount: 0 } };
const stDoc = (m, extra = {}) => ({ kind: 'statements', month: m, st: { ...st, month: m, ...extra }, updatedAt: new Date().toISOString() });
const txDoc = fy => ({ kind: 'tax', fy, pack: { fy, act: '2025', year: 'Tax year 2026–27', covered: null, full: false, lines: [] }, updatedAt: new Date().toISOString() });
await allowed('a month\'s statements on a share of every account', S.writeCopyDoc(A, 's1', 's_2026-11', stDoc('2026-11')));
await allowed('statements on a Summary share of every account', S.writeCopyDoc(A, 's2', 's_2026-03', stDoc('2026-03')));
await refused('statements on a share of some accounts', S.writeCopyDoc(A, 's3', 's_2026-11', stDoc('2026-11')));
await refused('statements before the share\'s first month', S.writeCopyDoc(A, 's1', 's_2025-12', stDoc('2025-12')));
await refused('statements with another part', S.writeCopyDoc(A, 's1', 's_2026-11', stDoc('2026-11', { accounts: ['liquid:hdfc-1234'] })));
await refused('statements naming another month', S.writeCopyDoc(A, 's1', 's_2026-10', stDoc('2026-11')));
await allowed('a year\'s tax pack at Every entry', S.writeCopyDoc(A, 's1', 'tx_2026', txDoc('2026-04')));
await allowed('the year its first months fall in', S.writeCopyDoc(A, 's1', 'tx_2025', txDoc('2025-04')));
await refused('a year before the share\'s months', S.writeCopyDoc(A, 's1', 'tx_2024', txDoc('2024-04')));
await refused('a tax pack on a Summary share', S.writeCopyDoc(A, 's2', 'tx_2025', txDoc('2025-04')));
await refused('a tax pack for another year', S.writeCopyDoc(A, 's1', 'tx_2026', txDoc('2025-04')));
// (Three more documents in s1's copy than copy1 holds: s_2026-11, tx_2026 and tx_2025.)
const added = 3;

// Out of shape.
await refused('balances with another field', S.writeCopyDoc(A, 's1', 'balances', { ...balances, accountNumbers: ['50100123456789'] }));
await refused('balances in rupees, not whole paise', S.writeCopyDoc(A, 's1', 'balances', { ...balances, total: 1234.5 }));
await refused('balances with 22 accounts', S.writeCopyDoc(A, 's1', 'balances', { ...balances, accounts: Array.from({ length: 22 }, (_, i) => ({ n: `A${i}`, k: 'bank', b: 0 })) }));
await refused('balances on a day that isn\'t one', S.writeCopyDoc(A, 's1', 'balances', { ...balances, asOf: 'yesterday' }));
await refused('investing with another field', S.writeCopyDoc(A, 's1', 'balances', { ...balances, investing: { in: 0, out: 0, gain: 5 } }));
// A business's or an HUF's wallet (from 1.13.0): its kind for Books, never its GSTIN.
const businessCopy = S.buildCopy({
  share: s1, keys: null, entries: ledger, counted: ledger.filter(t => flowOf(t).flow !== 'moved'), flowOf, anchors,
  unassignedOpening: 0, pairs: S.insidePairs([], new Map(), new Map()), today, updatedAt: new Date().toISOString(),
  wallet: { type: 'business', does: 'freelance', form: 'proprietorship', gst: true },
});
eq('a business\'s copy says what it is', businessCopy.get('balances').wallet, { type: 'business', does: 'freelance', form: 'proprietorship', gst: true });
await allowed('balances of a business', S.writeCopyDoc(A, 's1', 'balances', businessCopy.get('balances')));
await allowed('balances of an HUF', S.writeCopyDoc(A, 's1', 'balances', { ...balances, wallet: { type: 'huf' } }));
await refused('a business\'s GSTIN', S.writeCopyDoc(A, 's1', 'balances', { ...balances, wallet: { type: 'business', does: 'shop', form: 'llp', gstin: '27AAPFU0939F1ZV' } }));
await refused('a wallet that isn\'t a business\'s or an HUF\'s', S.writeCopyDoc(A, 's1', 'balances', { ...balances, wallet: { type: 'family' } }));
await refused('a business that does something unknown', S.writeCopyDoc(A, 's1', 'balances', { ...balances, wallet: { type: 'business', does: 'mining', form: 'llp' } }));
await refused('a business set up some other way', S.writeCopyDoc(A, 's1', 'balances', { ...balances, wallet: { type: 'business', does: 'shop', form: 'company' } }));
await refused('an HUF with a business\'s details', S.writeCopyDoc(A, 's1', 'balances', { ...balances, wallet: { type: 'huf', does: 'shop' } }));
await refused('GST as a word', S.writeCopyDoc(A, 's1', 'balances', { ...balances, wallet: { type: 'business', does: 'shop', form: 'llp', gst: 'yes' } }));
// From the release with paid plans: a plan without the tax pack says so on the balances.
await allowed('balances saying the tax pack is off', S.writeCopyDoc(A, 's1', 'balances', { ...balances, taxPack: false }));
await refused('balances saying the tax pack is on', S.writeCopyDoc(A, 's1', 'balances', { ...balances, taxPack: true }));
await refused('the tax pack as a word', S.writeCopyDoc(A, 's1', 'balances', { ...balances, taxPack: 'no' }));
await allowed('and back to the personal copy', S.writeCopyDoc(A, 's1', 'balances', balances));
await refused('a month under another month\'s name', S.writeCopyDoc(A, 's1', 'm_2026-10', monthDoc('2026-11')));
await refused('a month with an amount in rupees', S.writeCopyDoc(A, 's1', 'm_2026-11', { ...nov, inflow: 900.5 }));
await refused('a month with an amount past ₹1,000 crore', S.writeCopyDoc(A, 's1', 'm_2026-11', { ...nov, outflow: 100_000_000_001 }));
await refused('a month with another field', S.writeCopyDoc(A, 's1', 'm_2026-11', { ...nov, entries: [] }));
await refused('a month with 61 categories', S.writeCopyDoc(A, 's1', 'm_2026-11', { ...nov, byCategory: Object.fromEntries(Array.from({ length: 61 }, (_, i) => [`C${i}`, 100])) }));
await refused('a month in 21 parts', S.writeCopyDoc(A, 's1', 'm_2026-11', { ...nov, parts: 21 }));
await refused('a month with no time', S.writeCopyDoc(A, 's1', 'm_2026-11', { ...nov, updatedAt: 5 }));
await refused('entries under another part\'s name', S.writeCopyDoc(A, 's1', 'e_2026-11_2', entriesDoc('2026-11', 1)));
await refused('entries under another month\'s name', S.writeCopyDoc(A, 's1', 'e_2026-10_1', entriesDoc('2026-11', 1)));
await refused('2,001 entries in a part', S.writeCopyDoc(A, 's1', 'e_2026-11_1', entriesDoc('2026-11', 1, { entries: Array.from({ length: 2001 }, (_, i) => ({ ...novEntries.entries[0], id: `x${i}` })) })));
await allowed('a second part', S.writeCopyDoc(A, 's1', 'e_2026-11_2', entriesDoc('2026-11', 2)));
await allowed('Asha takes it out again', S.deleteCopyDoc(A, 's1', 'e_2026-11_2'));

// Nobody else writes it.
await refused('Ravi writes the copy', S.writeCopyDoc(R, 's1', 'm_2026-11', monthDoc('2026-11')));
await refused('Ravi deletes from the copy', S.deleteCopyDoc(R, 's1', 'balances'));
await refused('Meera writes the copy', S.writeCopyDoc(M, 's1', 'balances', balances));
await refused('Asha writes Meera\'s share\'s copy', S.writeCopyDoc(A, 's4', 'balances', balances));
await refused('the copy of a share that doesn\'t exist', S.writeCopyDoc(A, 'nope', 'balances', balances));

// Reading it.
const got = await allowed('Ravi reads the copy he was given', first(S.listenCopy, R, 's1'));
eq('Ravi sees what Asha wrote', [got?.size, got?.get('m_2026-11')?.income, got?.get('balances')?.accounts?.[0]?.n, got?.get('s_2026-11')?.kind], [copy1.size + added, nov.income, 'Salary', 'statements']);
await refused('Ravi reads a copy after its end', first(S.listenCopy, R, 's2'));
await allowed('Asha reads it after its end', first(S.listenCopy, A, 's2'));
await refused('Meera reads the copy', first(S.listenCopy, M, 's1'));
await refused('Ravi reads a copy not opened by him', F.getDoc(F.doc(R, 'shares', 's3', 'data', 'balances')));
eq('the owner\'s device reads its copy', (await allowed('Asha reads her copy', S.copyDocs(A, 's1')))?.size, copy1.size + added);

// ── Questions ───────────────────────────────────────────────────────────────
const q = { entryId: 'rent', month: '2026-11', entry: { d: '2026-11-05', p: 'Rent', a: 2200000 }, text: 'Is this the flat in Pune?', askedAt: new Date().toISOString() };
const qid = await allowed('Ravi asks about an entry', S.askQuestion(R, 's1', q));
const qs = F.collection(R, 'shares', 's1', 'questions');
await refused('asking with an answer', F.addDoc(qs, { ...q, answer: 'Yes' }));
await refused('asking at length', F.addDoc(qs, { ...q, text: 'x'.repeat(501) }));
await refused('asking nothing', F.addDoc(qs, { ...q, text: '' }));
await refused('asking about an entry in rupees', F.addDoc(qs, { ...q, entry: { ...q.entry, a: 22000.5 } }));
await refused('asking with another field', F.addDoc(qs, { ...q, urgent: true }));
await refused('asking after the share ended', S.askQuestion(R, 's2', q));
await refused('Meera asks', S.askQuestion(M, 's1', q));
await refused('Asha asks herself', S.askQuestion(A, 's1', q));
await refused('Ravi answers his own question', S.answerQuestion(R, 's1', qid, 'Yes', new Date().toISOString()));
await refused('Asha changes the question while answering', F.updateDoc(F.doc(A, 'shares', 's1', 'questions', qid), { text: 'Something else', answer: 'Yes', answeredAt: new Date().toISOString() }));
await refused('Asha answers at length', F.updateDoc(F.doc(A, 'shares', 's1', 'questions', qid), { answer: 'x'.repeat(1001), answeredAt: new Date().toISOString() }));
await allowed('Asha answers', S.answerQuestion(A, 's1', qid, 'Yes, the rent for the Pune flat.', new Date().toISOString()));
await allowed('Ravi listens to the questions', first(S.listenQuestions, R, 's1'));
// From the server: Ravi's own copy of his question (no answer yet) may come first.
const asked = await allowed('Ravi reads the questions', F.getDocsFromServer(F.query(qs, F.orderBy('askedAt', 'desc'))));
eq('Ravi sees the answer', asked?.docs.map(x => [x.get('entryId'), x.get('answer')]), [['rent', 'Yes, the rent for the Pune flat.']]);
await refused('Meera reads the questions', first(S.listenQuestions, M, 's1'));
await allowed('Ravi takes his question back', S.deleteQuestion(R, 's1', qid));
const qid2 = await allowed('Ravi asks again', S.askQuestion(R, 's1', { ...q, text: 'And this?' }));
await refused('Meera deletes a question', S.deleteQuestion(M, 's1', qid2));
await allowed('Asha deletes a question', S.deleteQuestion(A, 's1', qid2));

// ── The owner's record and the share's account keys ─────────────────────────
eq('Asha reads her record', (await allowed('Asha reads her sharing history', first(S.listenShareLog, A, asha)))?.map(x => [x.event, x.shareId]), [['created', 's1']]);
await refused('Asha writes her record', F.setDoc(F.doc(A, 'users', asha, 'shareLog', 'l2'), { at: at(9), event: 'stopped', shareId: 's1' }));
await refused('Asha changes her record', F.updateDoc(F.doc(A, 'users', asha, 'shareLog', 'l1'), { level: 'balances' }));
await refused('Asha deletes her record', F.deleteDoc(F.doc(A, 'users', asha, 'shareLog', 'l1')));
await refused('Ravi reads Asha\'s record', first(S.listenShareLog, R, asha));
eq('Asha\'s device reads which accounts a share covers', await allowed('Asha reads the account keys', first(S.listenShareAccounts, A, asha)), { s3: [hdfc] });
await refused('Asha changes them from the app', F.setDoc(F.doc(A, 'users', asha, 'shareKeys', 'accounts'), { s3: [hdfc, 'cash'] }));
await refused('Asha deletes them from the app', F.deleteDoc(F.doc(A, 'users', asha, 'shareKeys', 'accounts')));
await refused('Ravi reads them', F.getDoc(F.doc(R, 'users', asha, 'shareKeys', 'accounts')));
await allowed('Asha still writes her settings', F.setDoc(F.doc(A, 'users', asha, 'settings', 'preferences'), { currency: 'INR' }, { merge: true }));

console.log(failures ? `\n${failures} of ${checks} shared rules checks failed` : `\nAll ${checks} shared rules checks passed`);
process.exit(failures ? 1 : 0);
