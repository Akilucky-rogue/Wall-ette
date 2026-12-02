#!/usr/bin/env node
/**
 * Books (from 1.13.0, services/books.ts): a business's or an HUF's year from
 * its own entries, and the owner's money in a business (services/spend.ts,
 * services/sharedCopy.ts natureIn).
 *
 * Checks, on made-up entries, that:
 *   - money filed as Capital introduced or Drawings is the owner's (money
 *     moved, neither income nor spending), whatever a payee rule says
 *   - in a business, money to or from "My own account" is the owner's unless
 *     it's a move between two of the business's own accounts; elsewhere it
 *     stays own accounts
 *   - profit and loss: receipts by category, other income, expenses by
 *     category less refunds; GST, TDS and income tax paid kept out as taxes;
 *     the owner's money, investments, loans and own moves kept out
 *   - cash flow: operating, investing, financing and other money moved add
 *     up to every rupee in less every rupee out, a move between two of its
 *     accounts left out only when both halves are in the year
 *   - the years, which months a year has, and the CSV (sections, then every
 *     entry, formulas written as text)
 *   - a Shared copy of a business shows its owner's money as capital and
 *     drawings
 *   - an entry in Cash says so, and receipts into Cash are the year's cash
 *     receipts (for presumptive income, scripts/check-presumptive.mjs)
 *
 * Usage (after `npm ci`): node scripts/check-books.mjs
 * Exits with code 1 if any check fails.
 */
import { build } from 'esbuild'; // installed with Vite
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'wallette-books-'));
const entry = join(tmp, 'entry.ts');
writeFileSync(entry, [
  `export * from ${JSON.stringify(join(root, 'services', 'books.ts'))};`,
  `export { flowClassifier } from ${JSON.stringify(join(root, 'services', 'spend.ts'))};`,
  `export { insidePairs } from ${JSON.stringify(join(root, 'services', 'cashflow.ts'))};`,
  `export { buildCopy, natureIn } from ${JSON.stringify(join(root, 'services', 'sharedCopy.ts'))};`,
  `export { CATEGORIES, BUSINESS_CATEGORIES, categoryList, categoryOptions } from ${JSON.stringify(join(root, 'types.ts'))};`,
].join('\n'));
const bundle = join(tmp, 'books.mjs');
await build({ entryPoints: [entry], outfile: bundle, bundle: true, platform: 'node', format: 'esm', logLevel: 'error' });
const B = await import(pathToFileURL(bundle).href);
rmSync(tmp, { recursive: true, force: true });

let failures = 0, checks = 0;
const eq = (label, actual, expected) => {
  checks++;
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a !== e) { failures++; console.log(`  FAIL ${label}: got ${a}, expected ${e}`); }
};

// ── Categories ──
{
  const list = B.categoryList(true);
  eq('a business sees its own categories first', list.slice(0, B.BUSINESS_CATEGORIES.length), [...B.BUSINESS_CATEGORIES]);
  eq('and every other one after, once', [list.length, new Set(list).size], [B.CATEGORIES.length, B.CATEGORIES.length]);
  eq('a personal wallet keeps the one list', B.categoryList(false), B.CATEGORIES);
  eq('editing keeps an unknown category on top', B.categoryOptions('Tuition fees', true).slice(0, 2), ['Tuition fees', 'Sales']);
}

// ── How entries count ──
const e = (id, amount, type, date, extra = {}) => ({ id, amount, type, date, category: 'Other', merchant: id, ...extra });
const rules = [
  { id: 'r1', match: 'akshat vora', kind: 'mine' },
  { id: 'r2', match: 'counter sales', kind: 'counts' },
];
{
  const own = new Map([['t-out', 't-in'], ['t-in', 't-out']]);
  const flowOf = B.flowClassifier(rules, new Set(), { ownPairs: own });
  const pairs = B.insidePairs([], own, new Map());
  const kinds = list => list.map(t => { const f = flowOf(t); return `${f.flow}:${f.moved ?? ''}`; });
  eq('capital and drawings are the owner\'s, even against a payee rule', kinds([
    e('c1', 50000, 'INCOME', '2026-05-01', { category: 'Capital introduced', merchant: 'Akshat Vora' }),
    e('d1', 20000, 'EXPENSE', '2026-06-01', { category: 'Drawings', merchant: 'COUNTER SALES' }),
  ]), ['moved:owner', 'moved:owner']);
  const toOwner = e('o1', 15000, 'EXPENSE', '2026-07-01', { category: 'Transfer Out', merchant: 'UPI/AKSHAT VORA/HDFC' });
  const between = e('t-out', 9000, 'EXPENSE', '2026-07-02', { category: 'Transfer Out', merchant: 'UPI/AKSHAT VORA/SBI' });
  eq('in a business, "my own account" is the owner unless it\'s a move between its accounts',
    [B.natureIn(toOwner, flowOf(toOwner), pairs, true), B.natureIn(between, flowOf(between), pairs, true)], ['owner', 'own']);
  eq('in a personal wallet it stays own accounts', B.natureIn(toOwner, flowOf(toOwner), pairs, false), 'own');
}

// ── A business's year ──
const be = (id, d, c, n, a, t, extra = {}) => ({ id, d, p: extra.p ?? id, c, n, a, t, ...(extra.other ? { other: extra.other } : {}) });
const year = [
  be('s1', '2026-04-10', 'Sales', 'income', 1_20_000_00, 'i'),
  be('s2', '2026-05-12', 'Sales', 'income', 80_000_00, 'i'),
  be('f1', '2026-06-01', 'Fees received', 'income', 45_000_00, 'i'),
  be('x1', '2026-06-03', 'Transfer In', 'income', 5_000_00, 'i'),
  be('i1', '2026-06-30', 'Interest Income', 'income', 1_250_00, 'i'),
  be('p1', '2026-04-15', 'Purchases', 'spending', 60_000_00, 'o'),
  be('p2', '2026-05-15', 'Purchases', 'spending', 30_000_00, 'o'),
  be('w1', '2026-04-30', 'Salaries & wages', 'spending', 25_000_00, 'o'),
  be('r1', '2026-04-05', 'Rent', 'spending', 18_000_00, 'o'),
  be('o1', '2026-05-20', 'Transfer Out', 'spending', 2_000_00, 'o'),
  be('rf', '2026-05-25', 'Refunds', 'refund', 1_500_00, 'i'),
  be('g1', '2026-07-20', 'GST paid', 'spending', 14_400_00, 'o'),
  be('td', '2026-07-07', 'TDS paid', 'spending', 2_500_00, 'o'),
  be('it', '2026-09-15', 'Income tax', 'spending', 10_000_00, 'o'),
  be('cap', '2026-04-01', 'Capital introduced', 'owner', 1_00_000_00, 'i'),
  be('dr', '2026-08-01', 'Drawings', 'owner', 40_000_00, 'o'),
  be('inv', '2026-08-05', 'Investment', 'investment', 25_000_00, 'o'),
  be('red', '2026-11-05', 'Redemption proceeds', 'investment', 10_000_00, 'i'),
  be('ln', '2026-06-10', 'Loan & EMI', 'loan', 2_00_000_00, 'i'),
  be('emi', '2026-07-10', 'Loan & EMI', 'loan', 12_000_00, 'o'),
  be('fam', '2026-07-11', 'Transfer Out', 'family', 3_000_00, 'o'),
  be('mv-out', '2026-09-01', 'Transfer Out', 'own', 50_000_00, 'o', { other: 'mv-in' }),
  be('mv-in', '2026-09-01', 'Transfer In', 'own', 50_000_00, 'i', { other: 'mv-out' }),
  // A move that straddles the year: only its April half is here.
  be('edge-in', '2026-04-01', 'Transfer In', 'own', 7_000_00, 'i', { other: 'edge-out' }),
  be('edge-out', '2026-03-31', 'Transfer Out', 'own', 7_000_00, 'o', { other: 'edge-in' }),
  be('last', '2025-12-31', 'Sales', 'income', 99_00, 'i'),
];
{
  const b = B.yearBooks(year, '2026-04', '2026-12-02');
  eq('receipts by category, transfers in as other receipts', b.receipts.map(l => [l.label, l.amount, l.count]),
    [['Sales', 2_00_000_00, 2], ['Fees received', 45_000_00, 1], ['Other receipts', 5_000_00, 1]]);
  eq('other income apart', b.otherIncome.map(l => [l.label, l.amount]), [['Interest Income', 1_250_00]]);
  eq('expenses by category, biggest first', b.expenses.map(l => [l.label, l.amount]),
    [['Purchases', 90_000_00], ['Salaries & wages', 25_000_00], ['Rent', 18_000_00], ['Other expenses', 2_000_00]]);
  eq('refunds taken off', [b.refunds, b.totals.expenses], [1_500_00, 1_35_000_00 - 1_500_00]);
  eq('taxes kept out of profit', b.taxes.map(l => [l.label, l.amount]), [['GST paid', 14_400_00], ['Income tax', 10_000_00], ['TDS paid', 2_500_00]]);
  const profit = 2_50_000_00 + 1_250_00 - (1_35_000_00 - 1_500_00);
  eq('profit', [b.totals.receipts, b.totals.otherIncome, b.profit], [2_50_000_00, 1_250_00, profit]);
  eq('operating cash: profit less taxes', b.cash.operating, profit - 26_900_00);
  eq('investing and financing', [b.cash.investing, b.cash.financing],
    [{ bought: 25_000_00, sold: 10_000_00 }, { capital: 1_00_000_00, drawings: 40_000_00, borrowed: 2_00_000_00, repaid: 12_000_00 }]);
  eq('other money moved: family, and the half of a move from last year', b.cash.other, { in: 7_000_00, out: 3_000_00 });
  const inYear = year.filter(x => x.d >= '2026-04-01' && x.d <= '2027-03-31' && !['mv-out', 'mv-in'].includes(x.id));
  const everyRupee = inYear.reduce((s, x) => s + (x.t === 'i' ? x.a : -x.a), 0);
  eq('net change: every rupee in less every rupee out, the move inside left out', b.cash.net, everyRupee);
  const parts = b.cash.operating - b.cash.investing.bought + b.cash.investing.sold + b.cash.financing.capital - b.cash.financing.drawings
    + b.cash.financing.borrowed - b.cash.financing.repaid + b.cash.other.in - b.cash.other.out;
  eq('and the cash flow adds up to it', parts, b.cash.net);
  eq('the months it has, and that it isn\'t over', [b.span, b.closed], [{ from: '2026-04', to: '2026-11' }, false]);
  eq('in words', B.spanText(b), 'Entries from Apr 2026 to Nov 2026, so far.');
  eq('a year that is over', [B.yearBooks(year, '2025-04', '2026-12-02').closed, B.spanText(B.yearBooks(year, '2025-04', '2026-12-02'))], [true, 'Entries from Dec 2025 to Mar 2026.']);
  eq('a year with nothing', B.spanText(B.yearBooks(year, '2027-04', '2026-12-02')), 'No entries in this year yet.');
  eq('years, newest first', B.bookYears(year), ['2026-04', '2025-04']);
  eq('names', [B.fyName('2026-04'), B.fyOfMonth('2027-03'), B.fyOfMonth('2027-04')], ['FY 2026–27', '2026-04', '2027-04']);

  const loss = B.yearBooks([be('a', '2026-05-01', 'Sales', 'income', 10_00, 'i'), be('b', '2026-05-02', 'Purchases', 'spending', 30_00, 'o')], '2026-04', '2026-12-02');
  eq('a loss is a negative profit', loss.profit, -20_00);

  const { csv, rows } = B.booksCsv(b, [...year, be('evil', '2026-10-01', '=cmd', 'spending', 1_00, 'o', { p: '@SUM(A1)' })], 'business');
  const lines = csv.split('\n');
  eq('csv: the heading, then the sections', lines[0], '"Section","Line","Amount (INR)"');
  eq('csv: a receipt', lines[1], '"Receipts","Sales",200000.00');
  ok('csv: profit stated', lines.some(l => l === `"Profit","Profit",${(profit / 100).toFixed(2)}`));
  ok('csv: drawings as money out', lines.some(l => l === '"Cash flow","Drawings",-40000.00'));
  const entryStart = lines.indexOf('"Date","Payee","Category","Kind","Inflow (INR)","Outflow (INR)","Between own accounts"');
  eq('csv: every entry in the year after a blank line', [lines[entryStart - 1], lines.length - entryStart - 1], ['', 26 - 2 + 1]);
  ok('csv: a move inside marked', lines.some(l => l.startsWith('2026-09-01,"mv-in"') && l.endsWith(',yes')));
  ok('csv: formulas written as text', lines.some(l => l.includes(`"'@SUM(A1)"`) && l.includes(`"'=cmd"`)));
  eq('csv: rows counted', rows, lines.length - 3);
  const huf = B.booksCsv(loss, [], 'huf').csv.split('\n');
  ok('csv: an HUF\'s is left over, signed', huf.some(l => l === '"Left over","Left over",-20.00'));
}

function ok(label, cond) { checks++; if (!cond) { failures++; console.log(`  FAIL ${label}`); } }

// ── From a wallet, end to end ──
{
  const list = [
    e('a', 50000, 'INCOME', '2026-05-01', { category: 'Fees received', merchant: 'CONTOSO LTD' }),
    e('b', 8000, 'EXPENSE', '2026-05-02', { category: 'Software', merchant: 'CLOUD CO' }),
    e('c', 20000, 'EXPENSE', '2026-05-10', { category: 'Transfer Out', merchant: 'UPI/AKSHAT VORA/HDFC' }),
    e('d', 30000, 'INCOME', '2026-04-02', { category: 'Capital introduced', merchant: 'From owner' }),
  ];
  const flowOf = B.flowClassifier(rules, new Set(), {});
  const pairs = B.insidePairs([], new Map(), new Map());
  const entries = B.bookEntries({ entries: list, flowOf, pairs, business: true, payee: t => t.merchant });
  eq('the owner\'s money from a rule and from a category', entries.map(x => `${x.id}:${x.n}`), ['a:income', 'b:spending', 'c:owner', 'd:owner']);
  const marked = B.bookEntries({ entries: list, flowOf, pairs, business: true, payee: t => t.merchant, isCash: t => t.id === 'a' });
  eq('an entry in Cash says so, for presumptive income', [marked.filter(x => x.cash).map(x => x.id), B.yearBooks(marked, '2026-04', '2026-12-02').cashReceipts], [['a'], 50_000_00]);
  const b = B.yearBooks(entries, '2026-04', '2026-12-02');
  eq('its books', [b.profit, b.cash.financing.capital, b.cash.financing.drawings, b.cash.net], [42_000_00, 30_000_00, 20_000_00, 52_000_00]);

  const copy = B.buildCopy({
    share: { level: 'entries', period: 'from', from: '2026-04', notes: false, allAccounts: true }, keys: null,
    entries: list, counted: list.filter(t => flowOf(t).flow !== 'moved'), flowOf, anchors: {}, unassignedOpening: 0, pairs,
    today: '2026-12-02', updatedAt: '2026-12-02T00:00:00.000Z', business: true,
  });
  eq('a Shared copy of a business: capital and drawings', [copy.get('m_2026-05').outBy.owner, copy.get('m_2026-04').inBy.owner], [20_000_00, 30_000_00]);
  const personal = B.buildCopy({
    share: { level: 'summary', period: 'from', from: '2026-04', notes: false, allAccounts: true }, keys: null,
    entries: list, counted: list.filter(t => flowOf(t).flow !== 'moved'), flowOf, anchors: {}, unassignedOpening: 0, pairs,
    today: '2026-12-02', updatedAt: '2026-12-02T00:00:00.000Z',
  });
  eq('not a business: own accounts', [personal.get('m_2026-05').outBy.own, personal.get('m_2026-05').outBy.owner], [20_000_00, undefined]);
}

console.log(failures ? `\n${failures} of ${checks} books checks failed` : `\n${checks}/${checks} books checks passed`);
process.exit(failures ? 1 : 0);
