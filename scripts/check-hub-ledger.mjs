#!/usr/bin/env node
/**
 * Hub and the wallet (1.7.0, services/hubLedger.ts, services/spend.ts):
 * made-up entries and groups, checking that
 *   - a payment split in Hub counts your share as spending and the rest as
 *     money moved, the two adding up to the payment (the balance stays)
 *   - the share follows Hub when the group has loaded, the saved one when it
 *     hasn't, and a link to a deleted expense no longer splits anything
 *   - money paid back between friends is money moved; with your shares of
 *     friends' payments turned off, what you pay back counts as spending
 *   - your shares of what friends paid count as spending, never in the balance
 *   - payments in the wallet that could be a Hub item are found by amount,
 *     direction and day
 *   - a backup keeps the links, and nothing derived
 *
 * Usage: node scripts/check-hub-ledger.mjs
 */
import { build } from 'esbuild'; // installed with Vite
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'wallette-hub-ledger-'));
const entry = join(tmp, 'entry.ts');
const src = f => JSON.stringify(join(root, 'services', f));
writeFileSync(entry, [
  `export * from ${src('hubLedger.ts')};`,
  `export { flowClassifier } from ${src('spend.ts')};`,
  `export { asEntry } from ${src('backup.ts')};`,
  `export { leftToSpend } from ${src('leftToSpend.ts')};`,
  `export { bookWallet } from ${src('ledger/wallet.ts')};`,
  `export { countWallet } from ${src('ledger/counting.ts')};`,
].join('\n'));
const bundle = join(tmp, 'ledger.mjs');
await build({ entryPoints: [entry], outfile: bundle, bundle: true, platform: 'node', format: 'esm', logLevel: 'error',
  // The backup module reaches the app's Firebase setup through imports it doesn't use here.
  external: ['firebase', 'firebase/*', '@capacitor/*'] });
const L = await import(pathToFileURL(bundle).href);
rmSync(tmp, { recursive: true, force: true });

let failures = 0;
let checks = 0;
const eq = (label, actual, expected) => {
  checks++;
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a !== e) { failures++; console.log(`  FAIL ${label}: got ${a}, expected ${e}`); }
};

const EXPENSE = 'EXPENSE', INCOME = 'INCOME';
const flowOf = L.flowClassifier([]);
const sum = list => Math.round(list.reduce((s, t) => s + (t.type === INCOME ? t.amount : -t.amount), 0) * 100) / 100;
const spent = list => Math.round(list.filter(t => t.type === EXPENSE && flowOf(t).flow === 'spend').reduce((s, t) => s + t.amount, 0) * 100) / 100;

// ── A group: Asha (u1, you), Ravi (u2), Meera (placeholder) ─────────────────
const group = {
  id: 'G1', name: 'Goa trip', kind: 'group', createdBy: 'u1', memberUids: ['u1', 'u2'], simplify: true,
  members: { a: { name: 'Asha', uid: 'u1' }, r: { name: 'Ravi', uid: 'u2' }, m: { name: 'Meera' } }, order: ['a', 'r', 'm'],
};
const items = [
  // You paid ₹4,800 for dinner, now three ways (₹1,600 each); the wallet
  // entry saved ₹1,200, from when it was four ways.
  { id: 'dinner', kind: 'expense', title: 'Dinner', amount: 480000, date: '2026-11-21', paidBy: 'a', owed: { a: 160000, r: 160000, m: 160000 }, category: 'Dining', createdBy: 'u1' },
  // Ravi paid ₹2,400 for scooters: ₹800 each.
  { id: 'scooter', kind: 'expense', title: 'Scooter rental', amount: 240000, date: '2026-11-22', paidBy: 'r', owed: { a: 80000, r: 80000, m: 80000 }, category: 'Transport', createdBy: 'u2' },
  // Meera paid ₹900 for snacks, not split with you.
  { id: 'snacks', kind: 'expense', title: 'Snacks', amount: 90000, date: '2026-11-23', paidBy: 'm', owed: { r: 45000, m: 45000 }, createdBy: 'u1' },
  // Ravi's taxi, deleted.
  { id: 'taxi', kind: 'expense', title: 'Taxi', amount: 30000, date: '2026-11-24', paidBy: 'r', owed: { a: 10000, r: 10000, m: 10000 }, deleted: true, createdBy: 'u2' },
  // Ravi paid you back ₹1,600 (confirmed).
  { id: 'back', kind: 'settle', title: 'Settled up', amount: 160000, date: '2026-11-25', paidBy: 'r', to: 'a', method: 'upi', status: 'confirmed', createdBy: 'u2' },
];
const ready = L.hubById([{ group, items, ready: true }]);
const notLoaded = L.hubById([{ group, items: [], ready: false }]);

const wallet = [
  { id: 'w-dinner', amount: 4800, type: EXPENSE, category: 'Dining', date: '2026-11-21', merchant: 'BEACH SHACK', typedAmount: 55, typedCurrency: 'USD',
    hub: { group: 'G1', item: 'dinner', kind: 'expense', share: 1200 } },
  { id: 'w-back', amount: 1600, type: INCOME, category: 'Transfer In', date: '2026-11-25', merchant: 'RAVI', hub: { group: 'G1', item: 'back', kind: 'settle' } },
  { id: 'w-coffee', amount: 250, type: EXPENSE, category: 'Coffee', date: '2026-11-25', merchant: 'CAFE' },
];

// ── Splitting a payment ──────────────────────────────────────────────────────
const led = L.withHub(wallet, ready, 'u1');
const mine = led.find(t => t.id === 'w-dinner'), lent = led.find(t => t.id === 'w-dinner~lent');
eq('the share follows Hub (₹1,600, three ways), not the saved ₹1,200', mine?.amount, 1600);
eq('the rest is lent: ₹3,200, money moved', [lent?.amount, lent?.hubPart, flowOf(lent).flow, flowOf(lent).moved], [3200, 'lent', 'moved', 'hub']);
eq('your share is spending, under its category', [flowOf(mine).flow, mine.category], ['spend', 'Dining']);
eq('the parts are in rupees, not the amount as typed', [mine.typedAmount, lent.typedAmount], [undefined, undefined]);
eq('the balance is the same', sum(led), sum(wallet));
eq('spending: your share and the coffee', spent(led), 1850);
eq('entries with no link come through as they are', led.find(t => t.id === 'w-coffee') === wallet[2], true);
const plain = [wallet[2]];
eq('a wallet with nothing linked comes back as the same list (nothing to recount)', L.withHub(plain, ready, 'u1') === plain, true);
eq('money paid back to you is money moved, not income', [flowOf(led.find(t => t.id === 'w-back')).flow, flowOf(led.find(t => t.id === 'w-back')).moved], ['moved', 'hub']);

eq('before the group loads, the saved share', L.withHub(wallet, notLoaded, 'u1').find(t => t.id === 'w-dinner').amount, 1200);
const gone = L.hubById([{ group, items: items.map(i => (i.id === 'dinner' ? { ...i, deleted: true } : i)), ready: true }]);
const afterDelete = L.withHub(wallet, gone, 'u1');
eq('a link to a deleted expense splits nothing: the payment counts in full', [afterDelete.find(t => t.id === 'w-dinner').amount, afterDelete.some(t => t.id === 'w-dinner~lent'), afterDelete.find(t => t.id === 'w-dinner').hub], [4800, false, undefined]);
const forOthers = L.withHub([{ ...wallet[0], hub: { ...wallet[0].hub, share: 0 } }], notLoaded, 'u1');
eq('paid for the others entirely: all of it lent, nothing spent', forOthers.map(t => [t.id, t.amount]), [['w-dinner~lent', 4800]]);
const whole = L.withHub([{ ...wallet[0], hub: { ...wallet[0].hub, share: 4800 } }], notLoaded, 'u1');
eq('a share of all of it: nothing lent', whole.map(t => [t.id, t.amount]), [['w-dinner', 4800]]);

// Paying a friend back: money moved with your shares counting, spending without.
const payBack = [{ id: 'w-pay', amount: 800, type: EXPENSE, category: 'Transfer Out', date: '2026-11-26', merchant: 'RAVI', hub: { group: 'G1', item: 'pay', kind: 'settle' } }];
eq('paying a friend back is money moved while your shares count', flowOf(L.withHub(payBack, notLoaded, 'u1', true)[0]).flow, 'moved');
eq('…and spending when they don\'t', flowOf(L.withHub(payBack, notLoaded, 'u1', false)[0]).flow, 'spend');
eq('money paid back to you stays money moved either way', flowOf(L.withHub([wallet[1]], notLoaded, 'u1', false)[0]).flow, 'moved');

// Left to spend: the same money left either way; your share is what was spent.
const month = [
  { id: 'pay', amount: 50000, type: INCOME, category: 'Salary', date: '2026-11-01', merchant: 'EMPLOYER' },
  { id: 'rent', amount: 30000, type: EXPENSE, category: 'Rent', date: '2026-11-05', merchant: 'LANDLORD', hub: { group: 'G9', item: 'rent', kind: 'expense', share: 15000 } },
];
const now = new Date('2026-11-28T12:00:00');
const leftOver = entries => {
  const linked = L.liveLinks(entries, notLoaded, 'u1');
  const book = L.bookWallet({ entries: linked.entries, splitz: { shares: linked.shares } });
  const c = L.countWallet(book, linked.entries);
  return L.leftToSpend({ book, transactions: c.shown, flowOf: c.flowOf, savingsGoal: 0, now });
};
const flat = leftOver(month.map(({ hub: _hub, ...t }) => t)), split = leftOver(month);
eq('left to spend: the same money left, split or not', [split?.left, flat?.left], [20000, 20000]);
eq('…spent is your share, the rest lent (money moved)', [split?.spent, split?.movedBy], [15000, { lent: 15000 }]);

// ── Your shares of what friends paid ─────────────────────────────────────────
const shares = L.hubShares([{ group, items, ready: true }], 'u1');
eq('only expenses others paid that you share in, still counting', shares.map(t => [t.id, t.amount, t.category, t.date]), [['hub:G1:scooter', 800, 'Transport', '2026-11-22']]);
eq('…as spending, said whose', [flowOf(shares[0]).flow, shares[0].hubPart, shares[0].note], ['spend', 'owed', 'Your share in Goa trip: Ravi paid']);
eq('…for nobody outside the group', L.hubShares([{ group, items, ready: true }], 'u9').length, 0);
const pair = { ...group, id: 'P1', kind: 'pair', members: { a: { name: 'Asha', uid: 'u1' }, d: { name: 'Dev' } }, order: ['a', 'd'], memberUids: ['u1'] };
const pairShares = L.hubShares([{ group: pair, items: [{ id: 'cab', kind: 'expense', title: 'Cab', amount: 50050, date: '2026-11-20', paidBy: 'd', owed: { a: 25025, d: 25025 }, createdBy: 'u1' }], ready: true }], 'u1');
eq('a pair\'s share: in rupees to the paisa, "Other" without a category', pairShares.map(t => [t.amount, t.category, t.note]), [[250.25, 'Other', 'Your share: Dev paid']]);

// ── Finding the payment ──────────────────────────────────────────────────────
const entries = [
  { id: 'e1', amount: 1600, type: INCOME, category: 'Transfer In', date: '2026-11-24' },
  { id: 'e2', amount: 1600, type: INCOME, category: 'Transfer In', date: '2026-11-29' },
  { id: 'e3', amount: 1600, type: EXPENSE, category: 'Transfer Out', date: '2026-11-25' },
  { id: 'e4', amount: 1600.5, type: INCOME, category: 'Transfer In', date: '2026-11-25' },
  { id: 'e5', amount: 1600, type: INCOME, category: 'Transfer In', date: '2026-11-25', hub: { group: 'G1', item: 'x', kind: 'settle' } },
  { id: 'e6', amount: 1600, type: INCOME, category: 'Transfer In', date: '2026-12-09' },
];
eq('candidates: same amount and way, within days, unlinked, closest first', L.linkCandidates(entries, { amount: 1600, date: '2026-11-25', type: INCOME }).map(t => t.id), ['e1', 'e2']);

// ── Backups ──────────────────────────────────────────────────────────────────
const restored = L.asEntry({ ...wallet[0], hubPart: 'lent' });
eq('a backup keeps the link and the share, and nothing derived', [restored.hub, restored.hubPart], [{ group: 'G1', item: 'dinner', kind: 'expense', share: 1200 }, undefined]);
eq('…and drops a link that isn\'t one', L.asEntry({ ...wallet[0], hub: { group: '../x', item: 'dinner', kind: 'expense' } }).hub, undefined);
eq('…or of a kind it doesn\'t know', L.asEntry({ ...wallet[0], hub: { group: 'G1', item: 'dinner', kind: 'loan' } }).hub, undefined);

console.log(failures ? `\n${failures} of ${checks} Hub ledger checks failed` : `\nAll ${checks} Hub ledger checks passed`);
process.exit(failures ? 1 : 0);
