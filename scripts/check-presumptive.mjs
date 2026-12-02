#!/usr/bin/env node
/**
 * Presumptive income (from 1.13.0, services/presumptive.ts): a business's
 * year as the presumptive schemes would take it, from its Books.
 *
 * Checks, on made-up years, that:
 *   - which schemes may fit: a practice is a profession, freelance work may
 *     be a profession or a business, an agency, a shop or anything else is a
 *     business, and an LLP has none
 *   - a business: 6% of receipts by bank and 8% of cash, up to ₹2 crore, or
 *     ₹3 crore when no more than 5% came in cash (from FY 2023-24 only), to
 *     the paisa at each edge
 *   - a profession: 50% of receipts, up to ₹50 lakh, or ₹75 lakh when no
 *     more than 5% came in cash (from FY 2023-24 only)
 *   - sections: 44AD and 44ADA up to FY 2025-26; section 58, Sl. No. 1 and
 *     3, with the old numbers, from tax year 2026-27; and the professions
 *     each Act lists
 *   - from Books: receipts are sales, fees and other receipts (not interest,
 *     dividends or rent), and the cash ones are those into Cash; the cash
 *     share reads to a tenth, rounded up, so 5.01% never reads 5%
 *   - its words, and its rows in Books' CSV, after the cash flow
 *
 * Usage (after `npm ci`): node scripts/check-presumptive.mjs
 * Exits with code 1 if any check fails.
 */
import { build } from 'esbuild'; // installed with Vite
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'wallette-presumptive-'));
const entry = join(tmp, 'entry.ts');
writeFileSync(entry, [
  `export * from ${JSON.stringify(join(root, 'services', 'presumptive.ts'))};`,
  `export { yearBooks, booksCsv, sharedBookEntries } from ${JSON.stringify(join(root, 'services', 'books.ts'))};`,
].join('\n'));
const bundle = join(tmp, 'presumptive.mjs');
await build({ entryPoints: [entry], outfile: bundle, bundle: true, platform: 'node', format: 'esm', logLevel: 'error' });
const P = await import(pathToFileURL(bundle).href);
rmSync(tmp, { recursive: true, force: true });

let failures = 0, checks = 0;
const eq = (label, actual, expected) => {
  checks++;
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a !== e) { failures++; console.log(`  FAIL ${label}: got ${a}, expected ${e}`); }
};
const ok = (label, cond) => { checks++; if (!cond) { failures++; console.log(`  FAIL ${label}`); } };

const LAKH = 1_00_000_00;
const CRORE = 100 * LAKH;

// ── Which schemes ──
eq('a practice is a profession', P.schemesFor('professional', 'proprietorship'), ['profession']);
eq('freelance work may be either, the profession first', P.schemesFor('freelance', 'partnership'), ['profession', 'business']);
eq('an agency, a shop and anything else are businesses', ['agency', 'shop', 'other'].map(d => P.schemesFor(d, 'proprietorship')), [['business'], ['business'], ['business']]);
eq('an LLP has none, whatever it does', ['freelance', 'professional', 'agency', 'shop', 'other'].map(d => P.schemesFor(d, 'llp').length), [0, 0, 0, 0, 0]);

// ── A business ──
{
  const r = P.schemeResult('business', '2026-04', 10 * LAKH, 0);
  eq('a business paid by bank: 6%, the ₹3 crore limit', [r.deemed, r.limit, r.raised, r.within], [60_000_00, 3 * CRORE, true, true]);
  const mixed = P.schemeResult('business', '2026-04', 10 * LAKH, 2 * LAKH);
  eq('a fifth in cash: 6% of the rest and 8% of it, the ₹2 crore limit', [mixed.deemed, mixed.limit, mixed.raised], [48_000_00 + 16_000_00, 2 * CRORE, false]);
  eq('exactly 5% in cash keeps the higher limit', P.schemeResult('business', '2026-04', 10 * LAKH, 50_000_00).raised, true);
  eq('a paisa over 5% loses it', P.schemeResult('business', '2026-04', 10 * LAKH, 50_000_01).raised, false);
  eq('at the limit is within it', P.schemeResult('business', '2026-04', 3 * CRORE, 0).within, true);
  eq('a paisa over is not', P.schemeResult('business', '2026-04', 3 * CRORE + 1, 0).within, false);
  eq('over ₹2 crore with more than 5% in cash is over', [P.schemeResult('business', '2026-04', 2 * CRORE + 1, 20 * LAKH).within, P.schemeResult('business', '2026-04', 2 * CRORE, 20 * LAKH).within], [false, true]);
  eq('before FY 2023-24, ₹2 crore even with no cash', [P.schemeResult('business', '2022-04', 2 * CRORE + 1, 0).within, P.schemeResult('business', '2022-04', 1, 0).limit], [false, 2 * CRORE]);
  eq('FY 2023-24 has the higher limit', P.schemeResult('business', '2023-04', 2.5 * CRORE, 0).within, true);
  eq('rounded to the paisa', P.schemeResult('business', '2026-04', 333, 0).deemed, 20);
  eq('cash only: 8%', P.schemeResult('business', '2026-04', 1_000_00, 1_000_00).deemed, 80_00);
}

// ── A profession ──
{
  const r = P.schemeResult('profession', '2026-04', 60 * LAKH, 0);
  eq('a profession: half its receipts, the ₹75 lakh limit', [r.deemed, r.limit, r.raised, r.within], [30 * LAKH, 75 * LAKH, true, true]);
  const cashy = P.schemeResult('profession', '2026-04', 60 * LAKH, 6 * LAKH);
  eq('a tenth in cash: the ₹50 lakh limit, so over', [cashy.limit, cashy.within, cashy.deemed], [50 * LAKH, false, 30 * LAKH]);
  eq('half of an odd paisa rounds', P.schemeResult('profession', '2026-04', 3, 0).deemed, 2);
  eq('before FY 2023-24, ₹50 lakh', [P.schemeResult('profession', '2021-04', 50 * LAKH + 1, 0).within, P.schemeResult('profession', '2021-04', 50 * LAKH, 0).within], [false, true]);
  eq('at ₹75 lakh with no cash', [P.schemeResult('profession', '2026-04', 75 * LAKH, 0).within, P.schemeResult('profession', '2026-04', 75 * LAKH + 1, 0).within], [true, false]);
}

// ── Sections and words ──
{
  eq('the 1961 Act\'s sections, to FY 2025-26', [P.schemeResult('business', '2025-04', 1, 0).section, P.schemeResult('profession', '2025-04', 1, 0).section], ['Section 44AD', 'Section 44ADA']);
  eq('the 2025 Act\'s, from tax year 2026-27', [P.schemeResult('business', '2026-04', 1, 0).section, P.schemeResult('profession', '2026-04', 1, 0).section],
    ['Section 58, Sl. No. 1 (was 44AD)', 'Section 58, Sl. No. 3 (was 44ADA)']);
  ok('the 1961 Act lists film artists and authorised representatives', /film artist/.test(P.professionsText('1961')) && /authorised representative/.test(P.professionsText('1961')));
  ok('the 2025 Act lists information technology and company secretaries, and what the Board notifies', /information technology/.test(P.professionsText('2025')) && /company secretary/.test(P.professionsText('2025')) && /Board notifies/.test(P.professionsText('2025')) && !/film/.test(P.professionsText('2025')));
  eq('limits in words', [P.limitText(2 * CRORE), P.limitText(3 * CRORE), P.limitText(50 * LAKH), P.limitText(75 * LAKH)], ['₹2 crore', '₹3 crore', '₹50 lakh', '₹75 lakh']);
  eq('rates in words', [P.rateText('business'), P.rateText('profession')], ['6% of receipts by bank, 8% of cash', '50% of receipts']);
  eq('within, so far, with the higher limit', P.limitNote(P.schemeResult('profession', '2026-04', 10 * LAKH, 0), '2026-04', false), 'Within the limit so far: ₹75 lakh, as no more than 5% came in cash.');
  eq('within, the year over, the lower limit', P.limitNote(P.schemeResult('business', '2026-04', 10 * LAKH, 2 * LAKH), '2026-04', true), 'Within the limit: ₹2 crore, or ₹3 crore with no more than 5% in cash.');
  eq('over', P.limitNote(P.schemeResult('profession', '2026-04', 80 * LAKH, 0), '2026-04', true), 'Over the limit: ₹75 lakh, as no more than 5% came in cash. The scheme isn\'t open this year.');
  eq('a year before the higher limits', P.limitNote(P.schemeResult('business', '2022-04', 10 * LAKH, 0), '2022-04', true), 'Within the limit: ₹2 crore.');
  ok('a business can\'t come back for five years; a profession has no such word', /five years/.test(P.schemeNote('business', '2026')) && !/five years/.test(P.schemeNote('profession', '2026')));
  ok('a business isn\'t for commission, brokerage or agency', /commission or brokerage/.test(P.schemeNote('business', '2025')) && /agent/.test(P.schemeNote('business', '2025')));
}

// ── From Books ──
const be = (id, d, c, n, a, t, extra = {}) => ({ id, d, p: id, c, n, a, t, ...extra });
{
  const year = [
    be('f1', '2026-04-10', 'Fees received', 'income', 4 * LAKH, 'i'),
    be('f2', '2026-06-10', 'Fees received', 'income', 5 * LAKH, 'i'),
    be('f3', '2026-07-01', 'Freelance', 'income', 50_000_00, 'i', { cash: true }),
    be('s1', '2026-08-01', 'Sales', 'income', 50_000_00, 'i'),
    be('int', '2026-09-30', 'Interest Income', 'income', 12_000_00, 'i'),
    be('cashint', '2026-09-30', 'Dividend', 'income', 2_000_00, 'i', { cash: true }),
    be('rent', '2026-05-05', 'Rent', 'spending', 1_20_000_00, 'o'),
    be('refund', '2026-05-09', 'Refunds', 'refund', 5_000_00, 'i', { cash: true }),
    be('gst', '2026-07-20', 'GST paid', 'spending', 18_000_00, 'o'),
    be('cap', '2026-04-02', 'Capital introduced', 'owner', 2 * LAKH, 'i', { cash: true }),
    be('next', '2027-04-02', 'Fees received', 'income', 9 * LAKH, 'i'),
  ];
  const b = P.yearBooks(year, '2026-04', '2026-12-02');
  eq('books: receipts are fees, freelance work and sales; the cash ones those into Cash', [b.totals.receipts, b.cashReceipts], [10 * LAKH, 50_000_00]);
  const p = P.presumptive(b, { does: 'freelance', form: 'proprietorship', gst: true });
  eq('a freelancer\'s year so far', [p.fy, p.act, p.closed, p.receipts, p.cash, p.digital, p.cashPercent, p.gst],
    ['2026-04', '2025', false, 10 * LAKH, 50_000_00, 9_50_000_00, 5, true]);
  eq('both schemes, the profession first', p.options.map(o => [o.scheme, o.deemed, o.limit, o.within]),
    [['profession', 5 * LAKH, 75 * LAKH, true], ['business', 57_000_00 + 4_000_00, 3 * CRORE, true]]);
  eq('the books\' profit beside them', p.profit, b.profit);
  eq('an LLP\'s year has no scheme', P.presumptive(b, { does: 'freelance', form: 'llp' }).options, []);
  const cashy = P.yearBooks([...year, be('f4', '2026-10-01', 'Fees received', 'income', 1_000_01, 'i', { cash: true })], '2026-04', '2026-12-02');
  const pc = P.presumptive(cashy, { does: 'professional', form: 'partnership' });
  eq('just over 5% in cash reads 5.1%, and the lower limit', [pc.cashPercent, pc.options[0].raised, pc.options[0].limit], [5.1, false, 50 * LAKH]);
  eq('a share in cash to a tenth, rounded up', [P.presumptive({ ...b, totals: { ...b.totals, receipts: 13_25_000_00 }, cashReceipts: 45_000_00 }, { does: 'shop', form: 'proprietorship' }).cashPercent], [3.4]);
  const none = P.presumptive(P.yearBooks([], '2026-04', '2026-12-02'), { does: 'shop', form: 'proprietorship' });
  eq('a year with no receipts', [none.receipts, none.cash, none.cashPercent, none.options[0].deemed, none.options[0].within], [0, 0, 0, 0, true]);
  eq('a closed year', P.presumptive(P.yearBooks(year, '2025-04', '2026-12-02'), { does: 'shop', form: 'proprietorship' }).closed, true);

  // From a Shared copy: Cash's entries say so.
  const shared = P.sharedBookEntries([
    { id: 'a', d: '2026-05-01', p: 'Client', c: 'Fees received', n: 'income', a: 1_000_00, t: 'i', k: 'cash' },
    { id: 'b', d: '2026-05-02', p: 'Client', c: 'Fees received', n: 'income', a: 3_000_00, t: 'i', ac: 'Current' },
    { id: 'c', d: '2026-05-03', p: 'To Cash', c: 'Transfer', n: 'cash', a: 500_00, t: 'o', o: 'd' },
    { id: 'd', d: '2026-05-03', p: 'From bank', c: 'Transfer', n: 'cash', a: 500_00, t: 'i', o: 'c', k: 'cash' },
  ]);
  eq('a copy\'s entries as the books read them', shared.map(x => [x.id, x.cash ?? false, x.other ?? null]), [['a', true, null], ['b', false, null], ['c', false, 'd'], ['d', true, 'c']]);
  const sb = P.yearBooks(shared, '2026-04', '2026-12-02');
  eq('and their books: the move inside left out', [sb.totals.receipts, sb.cashReceipts, sb.cash.other, sb.cash.net], [4_000_00, 1_000_00, { in: 0, out: 0 }, 4_000_00]);

  // Books' CSV, with presumptive income after the cash flow.
  const rows = P.presumptiveRows(p);
  eq('its rows', rows, [
    ['Presumptive income', 'Receipts', 10 * LAKH],
    ['Presumptive income', 'Received in cash', 50_000_00],
    ['Presumptive income', 'Section 58, Sl. No. 3 (was 44ADA): 50% of receipts (within the ₹75 lakh limit)', 5 * LAKH],
    ['Presumptive income', 'Section 58, Sl. No. 1 (was 44AD): 6% of receipts by bank, 8% of cash (within the ₹3 crore limit)', 61_000_00],
  ]);
  const { csv } = P.booksCsv(b, year, 'business', rows);
  const lines = csv.split('\n');
  const net = lines.findIndex(l => l.startsWith('"Cash flow","Net change"'));
  eq('in the CSV right after the cash flow', lines.slice(net + 1, net + 5).map(l => l.split(',')[0]), Array(4).fill('"Presumptive income"'));
  ok('in rupees', lines[net + 3].endsWith(',500000.00'));
  eq('and without them, as before', P.booksCsv(b, year, 'business').csv.split('\n').filter(l => l.includes('Presumptive')).length, 0);
}

console.log(failures ? `\n${failures} of ${checks} presumptive income checks failed` : `\n${checks}/${checks} presumptive income checks passed`);
process.exit(failures ? 1 : 0);
