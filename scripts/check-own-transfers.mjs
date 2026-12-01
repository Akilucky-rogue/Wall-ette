#!/usr/bin/env node
/**
 * Transfers between your own accounts (from 1.8.0).
 *
 * Runs services/ownTransfers.ts on made-up entries and checks that:
 *   - a debit and a credit pair when a narration names the other account's
 *     last four digits (XX1234, ****1234, A/C 1234), both say SELF, or both
 *     name you; digits that run on, or a bare number, don't count
 *   - Transfer Out and Transfer In pair without such words only when it's
 *     ₹1,000 or more, the same day or the next, no narration names a third
 *     account of yours, and nothing else could be the match: two credits
 *     for one debit, or two debits for one credit, pair nothing
 *   - the credit can be a day before or two days after the debit (a sure
 *     pair), never further; the amount must match to the paisa
 *   - never in the same account, never Cash, never with one bank account,
 *     never an entry the person said isn't one, never a withdrawal, salary
 *     or refund, never a Hub or Cash side entry
 *   - each entry pairs once, with the nearest day; the map holds both ways
 *   - on 300 random wallets every pair keeps those rules, and 20,000 entries
 *     take well under a second
 *
 * Usage (after `npm ci`):
 *   node scripts/check-own-transfers.mjs
 *
 * Exits with code 1 if any check fails. Names and digits are made up.
 */
import { build } from 'esbuild'; // installed with Vite
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'wallette-own-'));
const entry = join(tmp, 'entry.ts');
writeFileSync(entry, [
  `export * from ${JSON.stringify(join(root, 'services', 'ownTransfers.ts'))};`,
  `export { accountKey, cashAnchor } from ${JSON.stringify(join(root, 'services', 'accounts.ts'))};`,
].join('\n'));
const bundle = join(tmp, 'own.mjs');
await build({ entryPoints: [entry], outfile: bundle, bundle: true, platform: 'node', format: 'esm', logLevel: 'error' });
const O = await import(pathToFileURL(bundle).href);
rmSync(tmp, { recursive: true, force: true });

let failures = 0, checks = 0;
const eq = (label, actual, expected) => {
  checks++;
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a !== e) { failures++; if (failures <= 30) console.log(`  FAIL ${label}: got ${a}, expected ${e}`); }
};
const ok = (label, cond) => { checks++; if (!cond) { failures++; if (failures <= 30) console.log(`  FAIL ${label}`); } };

const hdfc = O.accountKey('HDFC Bank', '1234');
const equitas = O.accountKey('Equitas Small Finance Bank', '5678');
const kotak = O.accountKey('Kotak Mahindra Bank', '9012');
const anchors = {
  [hdfc]: { bank: 'HDFC Bank', last4: '1234', opening: 0, asOf: null },
  [equitas]: { bank: 'Equitas Small Finance Bank', last4: '5678', opening: 0, asOf: null },
  [kotak]: { bank: 'Kotak Mahindra Bank', last4: '9012', opening: 0, asOf: null },
  cash: O.cashAnchor(0, '2026-01-01'),
};
const out = (id, account, amount, merchant, date = '2026-11-10', category = 'Transfer Out', extra = {}) =>
  ({ id, account, amount, merchant, date, category, type: 'EXPENSE', ...extra });
const into = (id, account, amount, merchant, date = '2026-11-10', category = 'Transfer In', extra = {}) =>
  ({ id, account, amount, merchant, date, category, type: 'INCOME', ...extra });
const pairsOf = (list, opts = {}) => {
  const m = O.ownTransferPairs(list, opts.anchors ?? anchors, opts.refused ?? new Set(), opts.name);
  return [...m].filter(([a, b]) => a < b).map(([a, b]) => `${a}=${b}`).sort();
};

// ── The words ────────────────────────────────────────────────────────────────
eq('last4: masked and after A/C', ['NEFT DR XX5678 SELF', 'IMPS/****5678/Transfer', 'TRF TO A/C 5678', 'to a/c no. xx5678', 'ac:x5678'.replace('x5678', 'xx5678')].map(t => O.namesLast4(t, '5678')), [true, true, true, true, true]);
eq('last4: a bare number, digits that run on, other digits', ['REF 15678', 'XX56789', '5678', 'XX5679'].map(t => O.namesLast4(t, '5678')), [false, false, false, false]);
eq('last4: not four digits', O.namesLast4('XX567', '567'), false);
eq('names you: first and last', [O.namesYou('IMPS-SAMPLE K PERSON-HDFC', 'Sample Person'), O.namesYou('IMPS-SAMPLE-HDFC', 'Sample Person')], [true, false]);
eq('names you: one name, four letters or more', [O.namesYou('NEFT AARAV', 'Aarav'), O.namesYou('NEFT ANU', 'Anu')], [true, false]);
eq('names you: no name', O.namesYou('NEFT SAMPLE PERSON', undefined), false);

// ── Sure pairs ───────────────────────────────────────────────────────────────
eq('sure: the debit names the other account', pairsOf([out('d1', hdfc, 5000, 'NEFT DR XX5678 MONTHLY'), into('c1', equitas, 5000, 'NEFT CR FROM HDFC')]), ['c1=d1']);
eq('sure: the credit names the other account', pairsOf([out('d1', hdfc, 250, 'UPI/DR/123/SOMEONE'), into('c1', equitas, 250, 'IMPS FROM A/C XX1234')]), ['c1=d1']);
eq('sure: both say SELF, any amount', pairsOf([out('d1', hdfc, 75.5, 'IMPS SELF TRANSFER', '2026-11-10', 'Other'), into('c1', kotak, 75.5, 'BY SELF', '2026-11-10', 'Other')]), ['c1=d1']);
eq('sure: only one says SELF', pairsOf([out('d1', hdfc, 75.5, 'IMPS SELF TRANSFER', '2026-11-10', 'Other'), into('c1', kotak, 75.5, 'BY CLEARING', '2026-11-10', 'Other')]), []);
eq('sure: both name you', pairsOf([out('d1', hdfc, 900, 'IMPS-SAMPLE PERSON-KKBK'), into('c1', kotak, 900, 'NEFT CR SAMPLE PERSON')], { name: 'Sample Person' }), ['c1=d1']);
eq('sure: both name you, but no name saved', pairsOf([out('d1', hdfc, 900, 'IMPS-SAMPLE PERSON-KKBK'), into('c1', kotak, 900, 'NEFT CR SAMPLE PERSON')]), []);
eq('sure: the credit a day early', pairsOf([out('d1', hdfc, 5000, 'XX5678', '2026-11-10'), into('c1', equitas, 5000, 'CR', '2026-11-09')]), ['c1=d1']);
eq('sure: two days later', pairsOf([out('d1', hdfc, 5000, 'XX5678', '2026-11-10'), into('c1', equitas, 5000, 'CR', '2026-11-12')]), ['c1=d1']);
eq('sure: three days later, two days early: no', [
  pairsOf([out('d1', hdfc, 5000, 'XX5678', '2026-11-10'), into('c1', equitas, 5000, 'CR', '2026-11-13')]),
  pairsOf([out('d1', hdfc, 5000, 'XX5678', '2026-11-10'), into('c1', equitas, 5000, 'CR', '2026-11-08')]),
], [[], []]);
eq('sure: a paisa out is not a pair', pairsOf([out('d1', hdfc, 5000, 'XX5678'), into('c1', equitas, 5000.01, 'CR')]), []);
eq('sure: the named account must be the other one', pairsOf([out('d1', hdfc, 5000, 'XX9012', '2026-11-10', 'Other'), into('c1', equitas, 5000, 'CR', '2026-11-10', 'Other')]), []);
eq('likely: not when a narration names a third account of yours', pairsOf([out('d1', hdfc, 5000, 'NEFT DR XX9012'), into('c1', equitas, 5000, 'NEFT CR')]), []);
eq('likely: its own account named is fine', pairsOf([out('d1', hdfc, 5000, 'NEFT DR FROM XX1234'), into('c1', equitas, 5000, 'NEFT CR')]), ['c1=d1']);

// ── Likely pairs ─────────────────────────────────────────────────────────────
eq('likely: Transfer Out and In, ₹1,000 or more, the only match', pairsOf([out('d1', hdfc, 1000, 'NEFT DR'), into('c1', equitas, 1000, 'NEFT CR', '2026-11-11')]), ['c1=d1']);
eq('likely: under ₹1,000', pairsOf([out('d1', hdfc, 999.99, 'NEFT DR'), into('c1', equitas, 999.99, 'NEFT CR')]), []);
eq('likely: two days later', pairsOf([out('d1', hdfc, 5000, 'NEFT DR'), into('c1', equitas, 5000, 'NEFT CR', '2026-11-12')]), []);
eq('likely: the credit a day early', pairsOf([out('d1', hdfc, 5000, 'NEFT DR', '2026-11-10'), into('c1', equitas, 5000, 'NEFT CR', '2026-11-09')]), []);
eq('likely: not when it reads as spending', pairsOf([out('d1', hdfc, 5000, 'NEFT DR', '2026-11-10', 'Shopping'), into('c1', equitas, 5000, 'NEFT CR')]), []);
eq('likely: two credits it could be', pairsOf([out('d1', hdfc, 5000, 'NEFT DR'), into('c1', equitas, 5000, 'NEFT CR'), into('c2', kotak, 5000, 'NEFT CR')]), []);
eq('likely: two debits for one credit', pairsOf([out('d1', hdfc, 5000, 'NEFT DR'), out('d2', kotak, 5000, 'NEFT DR'), into('c1', equitas, 5000, 'NEFT CR')]), []);
eq('likely: a sure pair takes the other credit, leaving one', pairsOf([
  out('d1', hdfc, 5000, 'NEFT DR'), out('d2', kotak, 5000, 'NEFT DR XX5678'),
  into('c1', equitas, 5000, 'NEFT CR'), into('c2', kotak, 5000, 'NEFT CR', '2026-11-11'),
]), ['c1=d2', 'c2=d1']);

// ── Never ────────────────────────────────────────────────────────────────────
eq('never: the same account', pairsOf([out('d1', hdfc, 5000, 'XX1234 SELF'), into('c1', hdfc, 5000, 'SELF')]), []);
eq('never: Cash', pairsOf([out('d1', hdfc, 5000, 'SELF'), into('c1', 'cash', 5000, 'SELF')]), []);
eq('never: no account on the entry', pairsOf([out('d1', hdfc, 5000, 'SELF'), into('c1', undefined, 5000, 'SELF')]), []);
eq('never: one bank account', pairsOf([out('d1', hdfc, 5000, 'SELF'), into('c1', equitas, 5000, 'SELF')], { anchors: { [hdfc]: anchors[hdfc], cash: anchors.cash } }), []);
eq('never: an account the wallet doesn\'t have', pairsOf([out('d1', hdfc, 5000, 'SELF'), into('c1', 'sbi:4444', 5000, 'SELF')]), []);
eq('never: one the person refused', pairsOf([out('d1', hdfc, 5000, 'XX5678'), into('c1', equitas, 5000, 'CR')], { refused: new Set(['c1']) }), []);
eq('never: withdrawals, salary, refunds', [
  pairsOf([out('d1', hdfc, 5000, 'ATM XX5678', '2026-11-10', 'Cash Withdrawal'), into('c1', equitas, 5000, 'CR')]),
  pairsOf([out('d1', hdfc, 5000, 'XX5678'), into('c1', equitas, 5000, 'SALARY', '2026-11-10', 'Salary')]),
  pairsOf([out('d1', hdfc, 5000, 'XX5678'), into('c1', equitas, 5000, 'REFUND', '2026-11-10', 'Refunds')]),
], [[], [], []]);
eq('never: Hub or Cash side entries', [
  pairsOf([out('d1', hdfc, 5000, 'XX5678', '2026-11-10', 'Transfer Out', { hubPart: 'lent' }), into('c1', equitas, 5000, 'CR')]),
  pairsOf([out('d1', hdfc, 5000, 'XX5678'), into('c1', equitas, 5000, 'CR', '2026-11-10', 'Transfer In', { cashOf: 'w1' })]),
  pairsOf([out('d1', hdfc, 5000, 'XX5678', '2026-11-10', 'Transfer Out', { hub: { kind: 'settle' } }), into('c1', equitas, 5000, 'CR')]),
], [[], [], []]);

// ── Each entry once ──────────────────────────────────────────────────────────
eq('once: the nearest day wins', pairsOf([out('d1', hdfc, 5000, 'XX5678', '2026-11-10'), into('far', equitas, 5000, 'CR', '2026-11-12'), into('near', equitas, 5000, 'CR', '2026-11-10')]), ['d1=near']);
eq('once: two monthly transfers stay apart', pairsOf([
  out('oct', hdfc, 5000, 'XX5678', '2026-10-01'), into('oct-c', equitas, 5000, 'CR', '2026-10-01'),
  out('nov', hdfc, 5000, 'XX5678', '2026-11-01'), into('nov-c', equitas, 5000, 'CR', '2026-11-02'),
]), ['nov-c=nov', 'oct-c=oct'].map(s => s.split('=').sort().join('=')).sort());
{
  const m = O.ownTransferPairs([out('d1', hdfc, 5000, 'XX5678'), into('c1', equitas, 5000, 'CR')], anchors);
  eq('both ways', [m.get('d1'), m.get('c1'), m.size], ['c1', 'd1', 2]);
}

// ── 300 random wallets ───────────────────────────────────────────────────────
{
  let seed = 41;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  const pick = (xs) => xs[Math.floor(rnd() * xs.length)];
  const keys = [hdfc, equitas, kotak, 'cash'];
  const words = ['NEFT DR', 'NEFT CR', 'XX1234', 'XX5678', 'A/C 9012', 'SELF', 'UPI/DR/1/SHOP', 'SAMPLE PERSON', 'IMPS'];
  const cats = ['Transfer Out', 'Transfer In', 'Other', 'Salary', 'Cash Withdrawal', 'Dining'];
  const amounts = [500, 1000, 2500, 5000, 5000.5, 12000];
  const dayOf = (d) => Math.round(Date.parse(`${d}T00:00:00Z`) / 86_400_000);
  let bad = 0;
  for (let n = 0; n < 300; n++) {
    const list = Array.from({ length: 10 + Math.floor(rnd() * 60) }, (_, k) => ({
      id: `w${n}-${k}`, account: pick(keys), amount: pick(amounts), merchant: `${pick(words)} ${pick(words)}`,
      date: `2026-11-${String(1 + Math.floor(rnd() * 12)).padStart(2, '0')}`, category: pick(cats), type: rnd() < 0.5 ? 'EXPENSE' : 'INCOME',
    }));
    const refused = new Set(list.filter(() => rnd() < 0.05).map(t => t.id));
    const m = O.ownTransferPairs(list, anchors, refused, 'Sample Person');
    const byId = new Map(list.map(t => [t.id, t]));
    for (const [a, b] of m) {
      const x = byId.get(a), y = byId.get(b);
      const [d, c] = x.type === 'EXPENSE' ? [x, y] : [y, x];
      const gap = dayOf(c.date) - dayOf(d.date);
      if (m.get(b) !== a || d.type !== 'EXPENSE' || c.type !== 'INCOME' || d.account === c.account
        || d.account === 'cash' || c.account === 'cash' || Math.round(d.amount * 100) !== Math.round(c.amount * 100)
        || gap < -1 || gap > 2 || refused.has(a) || refused.has(b)
        || d.category === 'Cash Withdrawal' || c.category === 'Salary') bad++;
    }
    ok(`random wallet ${n}: an even map`, m.size % 2 === 0);
  }
  eq('random wallets: every pair keeps the rules', bad, 0);
}

// ── Speed ────────────────────────────────────────────────────────────────────
{
  const list = [];
  for (let k = 0; k < 10_000; k++) {
    const day = `2026-${String(1 + (k % 12)).padStart(2, '0')}-${String(1 + (k % 28)).padStart(2, '0')}`;
    list.push(out(`s${k}`, k % 2 ? hdfc : kotak, 1000 + (k % 400), k % 5 ? 'NEFT DR' : 'NEFT DR XX5678', day));
    list.push(into(`r${k}`, equitas, 1000 + (k % 400), 'NEFT CR', day));
  }
  const t0 = performance.now();
  const m = O.ownTransferPairs(list, anchors);
  const ms = performance.now() - t0;
  ok(`speed: 20,000 entries in ${ms.toFixed(0)} ms (under 1,000)`, ms < 1000);
  ok('speed: and it paired some', m.size > 0);
}

console.log(`own transfers: ${checks - failures}/${checks} checks passed`);
process.exit(failures ? 1 : 0);
