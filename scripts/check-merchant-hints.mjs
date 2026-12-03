#!/usr/bin/env node
/**
 * Shops in UPI payments (services/merchantHints.ts), from the 3 Dec 2026
 * review, and how Review and the categories use them (services/review.ts).
 *
 * Checks, on made-up narrations in each bank's style, that:
 *   - a shop's UPI ID (PhonePe, Paytm and Google Pay QR codes, BharatPe,
 *     HDFC SmartHub, ICICI's eazypay and POS, Yes Bank, Vyapar, the
 *     gateways) is found whole ("paytmqr…@paytm") or cut short as IDFC FIRST
 *     prints it ("q12345678"), and a person's UPI ID (a phone number, a
 *     name) is not
 *   - a shop's name says what it sells only by whole words, and not from
 *     words people's names or other places use ("hotel", "stores")
 *   - a payment out that the importer called a transfer, to a payee no rule
 *     covers, shows under what the shop sells, or Other for a shop that says
 *     nothing more, and To review for a person; a rule always wins; money in
 *     is never relabelled by a shop's words
 *   - money in from a payee sorted with an income category shows under it,
 *     from your pay as Salary; money in is never shown under an expense
 *     category a payee was sorted with
 *   - a person paid small sums is guessed as spending, a person paid more
 *     as family
 *   - small payees: up to ₹1,000 in all, in three payments or fewer, money
 *     out only
 *   - the categories offered by group: Income, Expense and Transfer, each A
 *     to Z, every category in exactly one, Uncategorized in none, capital and
 *     drawings only for a business, an older name kept in its group
 *
 * Usage (after `npm ci`):
 *   node scripts/check-merchant-hints.mjs
 *
 * Exits with code 1 if any check fails.
 */
import { build } from 'esbuild'; // installed with Vite
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'wallette-merchants-'));
const bundle = join(tmp, 'merchants.mjs');
await build({
  stdin: {
    contents: [
      `export * from ${JSON.stringify(join(root, 'services', 'merchantHints.ts'))};`,
      `export { shownCategory, suggestChoice, TO_REVIEW } from ${JSON.stringify(join(root, 'services', 'review.ts'))};`,
      `export { flowClassifier } from ${JSON.stringify(join(root, 'services', 'spend.ts'))};`,
      `export { CATEGORIES, categoriesByHead, categoryHead } from ${JSON.stringify(join(root, 'types.ts'))};`,
    ].join('\n'),
    resolveDir: root,
    loader: 'ts',
  },
  outfile: bundle, bundle: true, platform: 'node', format: 'esm', logLevel: 'error',
});
const M = await import(pathToFileURL(bundle).href);
rmSync(tmp, { recursive: true, force: true });

let failures = 0, checks = 0;
const eq = (label, actual, expected) => {
  checks++;
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a !== e) { failures++; console.log(`  FAIL ${label}: got ${a}, expected ${e}`); }
};

// ── Shops' UPI IDs ──────────────────────────────────────────────────────────
const shops = [
  'UPI/DR/612345678901/GROCERY M/YESB/q12345678/UPI',             // IDFC FIRST, PhonePe QR cut short
  'UPI/DR/612345678902/BHARAT P/YESB/bharatp/UPI',                // IDFC FIRST, BharatPe
  'UPI/DR/612345678903/SAI SNAC/PYTM/paytmqr/UPI',                // IDFC FIRST, Paytm QR
  'UPI-SAI SNACKS-paytmqr281005050101abcd@paytm-PYTM0123456-612345678904-UPI', // HDFC, whole ID
  'UPI-GREEN LEAF-gpay-11223344556@okbizaxis-UTIB0000000-612345678905-PAY',    // HDFC, Google Pay for business
  'UPI/MOB/612345678906/mab.037322000123456@axisbank/Payment',    // HDFC SmartHub
  'UPI/DR/612345678907/RAJU TEA/ICIC/eazypay/UPI',                // ICICI eazypay
  'UPI/DR/612345678908/MEDPLUS/RATN/razorp/UPI',                   // a gateway
  'UPI-TEA POINT-paytm.s1abcdx@pty-PYTM0123456-612345678909-UPI',  // Paytm's newer merchant IDs
];
for (const s of shops) eq(`shop's UPI ID: ${s.slice(0, 40)}`, M.paysAShop(s), true);
const people = [
  'UPI/DR/612345678911/RAVI KUM/SBIN/9876543/UPI',                 // IDFC FIRST, a phone number
  'UPI-RAVI KUMAR-ravikumar.88@okhdfcbank-HDFC0000001-612345678912-UPI',
  'UPI/Ravi Kumar/SBIN/612345678913/UPI',
  'NEFT/N123456789/ACME LANDLORD/HDFC',
  'UPI/DR/612345678914/QUEEN SA/UTIB/queensa/UPI',                 // "queensa" is not a PhonePe QR (no digits)
  undefined,
];
for (const s of people) eq(`not a shop: ${String(s).slice(0, 40)}`, M.paysAShop(s), false);

// ── What a shop's name says ─────────────────────────────────────────────────
const named = [
  ['SHREE KRISHNA RESTAURANT', 'Dining'], ['CULINARY', 'Dining'], ['BOMBAY SWEETS', 'Dining'], ['THE CAKE SHOP', 'Dining'],
  ['SAI MEDICAL', 'Pharmacy'], ['NEW CHEMIST', 'Pharmacy'], ['CITY DIAGNOSTICS', 'Doctor & Hospital'],
  ['RAMESH KIRANA', 'Groceries'], ['FRESH FRUITS', 'Groceries'], ['GOKUL DAIRY', 'Groceries'],
  ['SHIV PETROLEUM', 'Fuel'], ['STYLE SALON', 'Personal Care'], ['LOOKS UNISEX', 'Personal Care'],
  ['PRIYA GARMENTS', 'Clothing'], ['METRO SHOES', 'Clothing'], ['SHAH ELECTRICALS', 'Electronics'],
  ['VIJAY STATIONERY', 'Books'], ['IRON GYM', 'Gym'], ['TIMEZONE', 'Entertainment'],
  ['SAGAR TRAVELS', 'Travel'], ['CITY CABS', 'Taxi & Cab'], ['PERFECT DRY CLEANERS', 'Personal Care'],
];
for (const [name, cat] of named) eq(`name says: ${name}`, M.categoryFromName(name), cat);
const silent = ['RAVI KUMAR', 'HOTEL SAI SAGAR', 'ASHA STORES', 'GUPTA TRADERS', 'GRABIT', 'BHARAT P', 'CHAIRMAN', 'SPAIN HOLIDAY HOMES'.replace('HOLIDAY ', ''), 'HAIRAVATI', null, ''];
for (const name of silent) eq(`name says nothing: ${name}`, M.categoryFromName(name), null);

// ── Shown categories ────────────────────────────────────────────────────────
let n = 0;
const tx = (type, amount, category, merchant) => ({ id: `t${++n}`, date: '2026-11-20', type, amount, category, merchant, note: '' });
const noRules = M.flowClassifier([]);
const shown = (t, rules = []) => M.shownCategory(t, M.flowClassifier(rules)(t));
eq('a shop that says what it sells', shown(tx('EXPENSE', 240, 'Transfer Out', 'UPI/DR/612345678920/SAI MEDI/YESB/q12345678/UPI')), 'Other');
eq('…its name in full says more', shown(tx('EXPENSE', 240, 'Transfer Out', 'UPI-SAI MEDICAL-q123456789@ybl-YESB0YBLUPI-612345678921-UPI')), 'Pharmacy');
eq('a shop by its name, a person\'s UPI ID', shown(tx('EXPENSE', 180, 'Transfer Out', 'UPI-RAJU CHAAT CENTRE-rajuchaat@okaxis-UTIB0000000-612345678922-UPI')), 'Dining');
eq('a person: to review', shown(tx('EXPENSE', 180, 'Transfer Out', 'UPI/DR/612345678923/DINESH L/SBIN/9876543/UPI')), M.TO_REVIEW);
eq('a rule wins over the shop', shown(tx('EXPENSE', 900, 'Transfer Out', 'UPI/DR/612345678924/SAI MEDI/YESB/q12345678/UPI'), [{ id: 'r1', match: 'SAI MEDI', kind: 'counts', category: 'Healthcare' }]), 'Healthcare');
eq('a rule "my own account" keeps the transfer', shown(tx('EXPENSE', 900, 'Transfer Out', 'UPI/DR/612345678925/SAI MEDI/YESB/q12345678/UPI'), [{ id: 'r1', match: 'SAI MEDI', kind: 'mine' }]), 'Transfer Out');
eq('a category the importer gave stays', shown(tx('EXPENSE', 300, 'Dining', 'UPI/DR/612345678926/ZOMATO L/UTIB/zomato/UPI')), 'Dining');
eq('money in is never a shop\'s words', shown(tx('INCOME', 300, 'Transfer In', 'UPI-SAI MEDICAL-q123456789@ybl-YESB0YBLUPI-612345678927-UPI')), 'Transfer In');
eq('money in, a payee sorted with an income category', shown(tx('INCOME', 30000, 'Transfer In', 'NEFT/N1234/ACME SERVICES PVT LTD/HDFC'), [{ id: 'r1', match: 'ACME SERVICES', kind: 'counts', category: 'Freelance' }]), 'Freelance');
eq('money in from your pay reads Salary', shown(tx('INCOME', 30000, 'Transfer In', 'NEFT/N1235/ACME SERVICES PVT LTD/HDFC'), [{ id: 'r1', match: 'ACME SERVICES', kind: 'salary' }]), 'Salary');
eq('money in, a payee sorted with an expense category', shown(tx('INCOME', 300, 'Transfer In', 'UPI/DR/612345678928/CURRY LE/YESB/q12345678/UPI'), [{ id: 'r1', match: 'CURRY LE', kind: 'counts', category: 'Dining' }]), 'Transfer In');
eq('money out, a payee sorted with an income category', shown(tx('EXPENSE', 300, 'Transfer Out', 'UPI/DR/612345678929/ACME SER/YESB/acmeser/UPI'), [{ id: 'r1', match: 'ACME SER', kind: 'counts', category: 'Freelance' }]), 'Transfer Out');
void noRules;

// ── Guesses for a person ────────────────────────────────────────────────────
eq('a person paid small sums: spending', M.suggestChoice('DINESH LAL', { out: 450, count: 3 }), 'spend');
eq('a person paid more: family', M.suggestChoice('ASHA SHAH', { out: 25000, count: 2 }), 'family');
eq('a person, no amounts: family', M.suggestChoice('ASHA SHAH'), 'family');
eq('a lender stays a loan', M.suggestChoice('ACME FINANCE LTD', { out: 300, count: 1 }), 'loan');

// ── Small payees ────────────────────────────────────────────────────────────
eq('small: ₹1,000 in three payments', M.isSmallPayee({ out: 1000, in: 0, count: 3 }), true);
eq('not small: more than ₹1,000', M.isSmallPayee({ out: 1000.5, in: 0, count: 1 }), false);
eq('not small: four payments', M.isSmallPayee({ out: 400, in: 0, count: 4 }), false);
eq('not small: money came back', M.isSmallPayee({ out: 400, in: 50, count: 2 }), false);

// ── The categories by group ─────────────────────────────────────────────────
const by = M.categoriesByHead(false);
const biz = M.categoriesByHead(true);
const az = list => [...list].sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' }));
for (const head of ['income', 'expense', 'transfer']) {
  eq(`${head}: A to Z`, by[head], az(by[head]));
  eq(`${head} (business): A to Z`, biz[head], az(biz[head]));
}
const all = [...by.income, ...by.expense, ...by.transfer];
eq('every category in exactly one group (no Uncategorized, no capital or drawings)', az(all), az(M.CATEGORIES.filter(c => c !== 'Uncategorized' && c !== 'Capital introduced' && c !== 'Drawings')));
eq('a business has capital and drawings, under Transfer', ['Capital introduced', 'Drawings'].map(c => biz.transfer.includes(c)), [true, true]);
eq('income has salary and refunds', ['Salary', 'Refunds'].map(c => by.income.includes(c)), [true, true]);
eq('an EMI and a card bill are expenses', ['Loan & EMI', 'Credit Card'].map(M.categoryHead), ['expense', 'expense']);
eq('investments, cash and own accounts are transfers', ['Investment', 'Redemption proceeds', 'Cash Withdrawal', 'Transfer In', 'Adjustment'].map(M.categoryHead), ['transfer', 'transfer', 'transfer', 'transfer', 'transfer']);
eq('an older name kept, as an expense', M.categoriesByHead(false, 'Taxi').expense.includes('Taxi'), true);
eq('To review is never offered', M.categoriesByHead(false, 'To review').expense.includes('To review'), false);

console.log(`${checks - failures}/${checks} merchant hint checks passed`);
if (failures) process.exit(1);
