#!/usr/bin/env node
/**
 * The tax pack (services/taxPack.ts): one financial year's entries that may
 * matter for a CA, from a share's own entries.
 *
 * Checks, on made-up entries, that:
 *   - each line finds what it should from the category, kind and payee:
 *     salary and bonus, interest, dividends, rent received, fees; investments
 *     bought and sold; life insurance, PPF, ELSS, tax savers, Sukanya and
 *     tuition (with why), NPS, health insurance, home loan EMIs, rent paid,
 *     donations, other insurance; tax paid and refunds
 *   - lookalikes stay out: LIC Housing isn't life insurance, a pharmacy
 *     called "Health" isn't health insurance, a mutual fund house isn't a
 *     life insurer, Home Credit isn't a home loan, GST and property tax aren't
 *     income tax, a shop's refund isn't a tax refund
 *   - an entry is on one possible deduction at most; an ELSS SIP is also an
 *     investment bought
 *   - the year's months only, newest first, totals to the paisa
 *   - section numbers by Act: the 1961 Act up to FY 2025-26, the 2025 Act
 *     (123 for 80C, 126 for 80D, 153 for 80TTA/80TTB, 22 for 24(b)) from tax
 *     year 2026-27; Form 16 then Form 130
 *   - the years some months fall in, what a year covers, the CSV
 *   - end to end: a made-up wallet's copy (services/sharedCopy.ts) gives the
 *     same lines as its entries
 *
 * Usage (after `npm ci`): node scripts/check-tax-pack.mjs
 * Exits with code 1 if any check fails.
 */
import { build } from 'esbuild'; // installed with Vite
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'wallette-tax-pack-'));
const entry = join(tmp, 'entry.ts');
writeFileSync(entry, [
  `export * from ${JSON.stringify(join(root, 'services', 'taxPack.ts'))};`,
  `export { buildCopy, monthEntries, copyMonths } from ${JSON.stringify(join(root, 'services', 'sharedCopy.ts'))};`,
  `export { insidePairs } from ${JSON.stringify(join(root, 'services', 'cashflow.ts'))};`,
  `export { accountKey } from ${JSON.stringify(join(root, 'services', 'accounts.ts'))};`,
].join('\n'));
const bundle = join(tmp, 'tax.mjs');
await build({ entryPoints: [entry], outfile: bundle, bundle: true, platform: 'node', format: 'esm', logLevel: 'error' });
const T = await import(pathToFileURL(bundle).href);
rmSync(tmp, { recursive: true, force: true });

let failures = 0, checks = 0;
const eq = (label, actual, expected) => {
  checks++;
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a !== e) { failures++; console.log(`  FAIL ${label}: got ${a}, expected ${e}`); }
};
const ok = (label, cond) => { checks++; if (!cond) { failures++; console.log(`  FAIL ${label}`); } };

let seq = 0;
/** A shared entry: day, payee, category, kind, amount in rupees, in or out. */
const s = (d, p, c, n, rupees, t = 'o', extra = {}) => ({ id: `x${++seq}`, d, p, c, n, a: Math.round(rupees * 100), t, ...extra });
const keys = e => T.taxLinesOf(e).map(x => x.why ? `${x.key}:${x.why}` : x.key);

// ── What each entry may be ──────────────────────────────────────────────────
{
  const cases = [
    ['salary', s('2025-06-01', 'Northwind Labs', 'Salary', 'income', 90000, 'i'), ['salary']],
    ['bonus', s('2025-06-01', 'Northwind Labs', 'Bonus', 'income', 20000, 'i'), ['salary']],
    ['interest by category', s('2025-06-30', 'Int.pd', 'Interest Income', 'income', 812.4, 'i'), ['interest']],
    ['interest by payee', s('2025-06-30', 'SB Int Credit', 'Other', 'income', 90, 'i'), ['interest']],
    ['FD interest', s('2025-06-30', 'FD INT on deposit', 'Other', 'income', 4200, 'i'), ['interest']],
    ['dividend', s('2025-08-12', 'Northwind Ltd Dividend', 'Dividend', 'income', 640, 'i'), ['dividends']],
    ['rent received', s('2025-06-05', 'Ravi Tenant', 'Rental Income', 'income', 18000, 'i'), ['rentIn']],
    ['fees', s('2025-06-09', 'Acme Studio', 'Freelance', 'income', 25000, 'i'), ['fees']],
    ['a business\'s fees received', s('2025-06-09', 'Contoso Ltd', 'Fees received', 'income', 90000, 'i'), ['fees']],
    ['a business\'s sales', s('2025-06-09', 'Counter sales', 'Sales', 'income', 14000, 'i'), ['fees']],
    ['income tax by its category', s('2025-12-15', 'Bank challan', 'Income tax', 'spending', 30000), ['taxPaid']],
    ['TDS a business paid over is not its own tax', s('2025-12-07', 'Income Tax TDS challan 281', 'TDS paid', 'spending', 12000), []],
    ['GST paid by its category is not income tax', s('2025-12-20', 'Income Tax portal GST', 'GST paid', 'spending', 18000), []],
    ['drawings are no line', s('2025-12-20', 'To owner', 'Drawings', 'owner', 50000), []],
    ['a fund sold', s('2025-09-01', 'Bluechip Fund', 'Redemption proceeds', 'investment', 40000, 'i'), ['redeemed']],
    ['a fund bought', s('2025-06-05', 'Bluechip Fund', 'Investment', 'investment', 5000), ['invested']],
    ['an ELSS SIP: bought, and possibly a deduction', s('2025-06-05', 'Axis ELSS Tax Saver Fund', 'Investment', 'investment', 5000), ['invested', 'savings:ELSS']],
    ['long term equity fund', s('2025-06-05', 'Mirae Long Term Equity', 'Investment', 'investment', 3000), ['invested', 'savings:ELSS']],
    ['tax saver FD', s('2025-06-05', 'Tax Saver Deposit', 'Investment', 'investment', 50000), ['invested', 'savings:Tax saver']],
    ['PPF', s('2025-04-05', 'PPF Account Deposit', 'Investment', 'investment', 150000), ['invested', 'savings:PPF']],
    ['Sukanya Samriddhi', s('2025-04-05', 'Sukanya Samriddhi', 'Transfer Out', 'other', 10000), ['savings:Sukanya Samriddhi']],
    ['LIC premium', s('2025-07-15', 'Lic Of India', 'Insurance', 'spending', 24000), ['savings:Life insurance']],
    ['LICI', s('2025-07-15', 'LICI Premium', 'Insurance', 'spending', 12000), ['savings:Life insurance']],
    ['HDFC Life', s('2025-07-15', 'HDFC Life Insurance', 'Insurance', 'spending', 30000), ['savings:Life insurance']],
    ['ICICI Prudential Life', s('2025-07-15', 'ICICI Pru Life', 'Insurance', 'spending', 30000), ['savings:Life insurance']],
    ['tuition', s('2025-06-10', 'Sunrise Public School', 'Education', 'spending', 45000), ['savings:Tuition']],
    ['NPS', s('2025-12-20', 'NPS Trust', 'Investment', 'investment', 50000), ['invested', 'nps']],
    ['health insurer', s('2025-05-02', 'Star Health', 'Insurance', 'spending', 18500), ['health']],
    ['health in the name, insurance by category', s('2025-05-02', 'Acme General Health Plan', 'Insurance', 'spending', 9000), ['health']],
    ['mediclaim', s('2025-05-02', 'Mediclaim Premium', 'Bills', 'spending', 12000), ['health']],
    ['home loan EMI', s('2025-06-05', 'LIC Housing Finance EMI', 'Loan & EMI', 'loan', 32000), ['homeLoan']],
    ['home loan EMI, by kind', s('2025-06-05', 'Sample Home Finance', 'Transfer Out', 'loan', 32000), ['homeLoan']],
    ['rent paid', s('2025-06-03', 'Sunrise Homes', 'Rent', 'spending', 22000), ['rentPaid']],
    ['donation by category', s('2025-10-20', 'Akshaya Patra', 'Charity', 'spending', 5000), ['donations']],
    ['donation by payee', s('2025-10-20', 'PM Cares Fund', 'Other', 'spending', 2000), ['donations']],
    ['other insurance', s('2025-08-01', 'Acme General Insurance', 'Insurance', 'spending', 7400), ['insurance']],
    ['income tax paid', s('2025-12-15', 'CBDT Advance Tax', 'Bills', 'spending', 30000), ['taxPaid']],
    ['self-assessment tax', s('2026-07-20', 'Income Tax e-Pay', 'Other', 'spending', 8000), ['taxPaid']],
    ['tax refund', s('2025-11-02', 'ITD Refund', 'Refunds', 'refund', 6400, 'i'), ['taxRefund']],
    ['tax refund, worded the other way', s('2025-11-02', 'Refund Income Tax', 'Refunds', 'refund', 6400, 'i'), ['taxRefund']],
  ];
  for (const [label, e, want] of cases) eq(`finds: ${label}`, keys(e), want);

  const lookalikes = [
    ['LIC Housing is a home loan, not life insurance', s('2025-06-05', 'LIC Housing Finance', 'Loan & EMI', 'loan', 32000), ['homeLoan']],
    ['LIC Housing without a loan kind is nothing', s('2025-06-05', 'LIC Housing Finance', 'Transfer Out', 'other', 32000), []],
    ['a pharmacy called Health', s('2025-06-05', 'Apollo Health and Lifestyle', 'Pharmacy', 'spending', 640), []],
    ['a fund house is not a life insurer', s('2025-06-05', 'Aditya Birla Sun Life Mutual Fund', 'Investment', 'investment', 5000), ['invested']],
    ['ICICI Prudential MF is not life insurance', s('2025-06-05', 'ICICI Pru MF', 'Investment', 'investment', 5000), ['invested']],
    ['Home Credit is not a home loan', s('2025-06-05', 'Home Credit India', 'Loan & EMI', 'loan', 2100), []],
    ['a housing society is not a home loan', s('2025-06-05', 'Sunrise Housing Society', 'Bills', 'spending', 3500), []],
    ['GST is not income tax', s('2025-06-20', 'GST Payment Income Tax Portal', 'Bills', 'spending', 9000), []],
    ['property tax is not income tax', s('2025-06-20', 'BMC Property Tax', 'Bills', 'spending', 9000), []],
    ['a shop\'s refund is not a tax refund', s('2025-06-20', 'Amazon Refund', 'Refunds', 'refund', 900, 'i'), []],
    ['coaching is not tuition', s('2025-06-10', 'Bright Coaching Academy', 'Education', 'spending', 15000), []],
    ['internet is not interest', s('2025-06-10', 'Jio Internet', 'Phone & Internet', 'spending', 799), []],
    ['international is not interest', s('2025-06-10', 'International Travel Co', 'Travel', 'spending', 50000), []],
    ['a transfer from family is nothing', s('2025-06-10', 'Sample Mother', 'Transfer In', 'family', 5000, 'i'), []],
  ];
  for (const [label, e, want] of lookalikes) eq(`stays out: ${label}`, keys(e), want);
}

// ── A year ──────────────────────────────────────────────────────────────────
{
  const entries = [
    s('2025-04-01', 'Northwind Labs', 'Salary', 'income', 90000, 'i'),
    s('2026-03-01', 'Northwind Labs', 'Salary', 'income', 90000.5, 'i'),
    s('2026-04-01', 'Northwind Labs', 'Salary', 'income', 95000, 'i'),
    s('2025-03-31', 'Northwind Labs', 'Salary', 'income', 85000, 'i'),
    s('2025-07-15', 'Lic Of India', 'Insurance', 'spending', 24000),
    s('2025-04-05', 'PPF Account Deposit', 'Investment', 'investment', 150000),
    s('2025-05-02', 'Star Health', 'Insurance', 'spending', 18500),
    s('2025-06-03', 'Sunrise Homes', 'Rent', 'spending', 22000),
    s('2025-07-03', 'Sunrise Homes', 'Rent', 'spending', 22000),
  ];
  const months = [];
  for (let m = 1; m <= 12; m++) months.push(`2025-${String(m).padStart(2, '0')}`);
  months.push('2026-01', '2026-02', '2026-03', '2026-04');
  eq('years: the ones the months fall in, newest first', T.taxYears(months), ['2026-04', '2025-04', '2024-04']);
  const p = T.taxPack(entries, '2025-04', months);
  const line = k => p.lines.find(l => l.key === k);
  eq('year: its name, the Act and what the share covers', [p.year, p.act, p.full, p.covered], ['FY 2025–26 (AY 2026–27)', '1961', true, { from: '2025-04', to: '2026-03' }]);
  eq('year: its months only, newest first', line('salary').entries.map(x => x.e.d), ['2026-03-01', '2025-04-01']);
  eq('year: totals to the paisa', [line('salary').total, line('savings').total, line('rentPaid').total], [18000050, 17400000, 4400000]);
  eq('year: why each saving counts', line('savings').entries.map(x => x.why), ['Life insurance', 'PPF']);
  eq('year: every line, in its group, empty ones too', p.lines.map(l => `${l.group}:${l.key}`), [
    'income:salary', 'income:interest', 'income:dividends', 'income:rentIn', 'income:fees',
    'investments:invested', 'investments:redeemed',
    'deductions:savings', 'deductions:nps', 'deductions:health', 'deductions:homeLoan', 'deductions:rentPaid', 'deductions:donations', 'deductions:insurance',
    'tax:taxPaid', 'tax:taxRefund',
  ]);
  eq('1961 Act: its sections', ['savings', 'health', 'interest', 'homeLoan', 'rentPaid', 'donations', 'nps'].map(k => line(k).section),
    ['Section 80C', 'Section 80D', 'Section 80TTA or 80TTB', 'Sections 80C and 24(b)', 'HRA, or section 80GG', 'Section 80G', 'Section 80CCD(1B)']);
  ok('1961 Act: Form 16', line('salary').note.includes('Form 16') && !line('salary').note.includes('130'));
  eq('1961 Act: no section where none applies', [line('salary').section, line('invested').section, line('taxPaid').section], [null, null, null]);

  const next = T.taxPack(entries, '2026-04', months);
  const nl = k => next.lines.find(l => l.key === k);
  eq('2025 Act: from tax year 2026-27, with no assessment year', [next.year, next.act], ['Tax year 2026–27', '2025']);
  eq('2025 Act: the new numbers, with the old', ['savings', 'health', 'interest', 'homeLoan', 'rentPaid', 'donations', 'nps'].map(k => nl(k).section),
    ['Section 123 (was 80C)', 'Section 126 (was 80D)', 'Section 153 (was 80TTA, 80TTB)', 'Sections 123 and 22 (were 80C and 24(b))', 'HRA, or section 134 (was 80GG)', 'Section 133 (was 80G)', 'Section 124 (was 80CCD(1B))']);
  ok('2025 Act: Form 130', nl('salary').note.includes('Form 130'));
  eq('2025 Act: a year in progress', [next.full, next.covered, T.coverText(next)], [false, { from: '2026-04', to: '2026-04' }, 'Only Apr 2026 of this year is shared.']);
  eq('cover: all of a year', T.coverText(p), 'The whole year is shared.');
  eq('cover: some months', T.coverText({ fy: '2026-04', covered: { from: '2026-10', to: '2026-12' }, full: false }), 'Only Oct 2026 to Dec 2026 of this year is shared.');
  eq('cover: none', T.coverText(T.taxPack(entries, '2023-04', months)), 'No months of this year are shared.');
  const running = { fy: '2026-04', covered: { from: '2026-04', to: '2026-12' }, full: false };
  eq('cover: a year still running, shared up to now', T.coverText(running, '2026-12-02'), 'The year so far is shared.');
  eq('cover: a year still running, shared from a later month', T.coverText({ ...running, covered: { from: '2026-06', to: '2026-12' } }, '2026-12-02'), 'Shared from Jun 2026 so far; the year\'s months before it aren\'t.');
  eq('cover: a year still running, its last months not shared', T.coverText({ ...running, covered: { from: '2026-04', to: '2026-09' } }, '2026-12-02'), 'Only Apr 2026 to Sep 2026 of this year is shared.');
  eq('cover: a year over, some months', T.coverText(running, '2027-05-01'), 'Only Apr 2026 to Dec 2026 of this year is shared.');
  eq('cover: yearCover finds the months of the year', T.yearCover('2026-04', ['2026-02', '2026-05', '2026-04', '2027-04']), { fy: '2026-04', covered: { from: '2026-04', to: '2026-05' }, full: false });
  eq('the Act by year', ['2024-04', '2025-04', '2026-04', '2027-04'].map(T.actOf), ['1961', '1961', '2025', '2025']);

  const csv = T.taxPackCsv(p);
  const rows = csv.csv.split('\n');
  ok('csv: a header', rows[0].startsWith('"Year","Group","Item","Section","Date"'));
  // Salary 2 + total, PPF bought 1 + total, savings 2 + total, health 1 + total, rent 2 + total.
  eq('csv: each entry and a total for each line found', csv.rows, 3 + 2 + 3 + 2 + 3);
  ok('csv: a line\'s total in its own row', rows.some(r => r.includes('"Salary credited"') && r.includes('"Total"') && r.includes('180000.50')));
  ok('csv: why a saving counts', rows.some(r => r.includes('"PPF"') && r.includes('150000.00')));
  ok('csv: the year and the section', rows.some(r => r.startsWith('"FY 2025–26 (AY 2026–27)"') && r.includes('"Section 80D"')));
}

// ── End to end: a wallet's copy ─────────────────────────────────────────────
{
  const hdfc = T.accountKey('HDFC Bank', '1234');
  const anchors = { [hdfc]: { bank: 'HDFC Bank', last4: '1234', opening: 10000, asOf: '2025-04-01' } };
  const e = (id, amount, type, date, category, merchant, extra = {}) => ({ id, amount, type, date, category, merchant, account: hdfc, ...extra });
  const ledger = [
    e('pay', 90000, 'INCOME', '2025-06-01', 'Salary', 'NEFT/N312000000/NORTHWIND LABS PVT LTD/HDFC0000123'),
    e('sip', 5000, 'EXPENSE', '2025-06-05', 'Investment', 'NACH/DR/AXIS ELSS TAX SAVER FUND', { _moved: 'investment' }),
    e('lic', 24000, 'EXPENSE', '2025-07-15', 'Insurance', 'UPI/DR/612300000001/LIC OF INDIA/SBIN/lic@sbi/UPI'),
    e('rent', 22000, 'EXPENSE', '2025-06-03', 'Rent', 'IMPS/P2A/512000000000/SUNRISE HOMES/ICIC0000456'),
    e('int', 812.4, 'INCOME', '2025-06-30', 'Interest Income', 'Int.Pd:01-04-2025 to 30-06-2025'),
  ];
  const flowOf = t => (t._moved ? { flow: 'moved', moved: t._moved, rule: null } : { flow: t.type === 'INCOME' ? 'income' : 'spend', moved: null, rule: null });
  const docs = T.buildCopy({
    share: { level: 'entries', period: 'fy', from: '2025-04', to: '2026-03', notes: false, allAccounts: true },
    keys: null, entries: ledger, counted: ledger.filter(t => !t._moved), flowOf, anchors, unassignedOpening: 0,
    pairs: T.insidePairs([], new Map(), new Map()), today: '2026-12-02', updatedAt: '2026-12-02T10:00:00.000Z',
  });
  const months = T.copyMonths(docs);
  const all = months.flatMap(m => T.monthEntries(docs, m));
  const p = T.taxPack(all, '2025-04', months);
  const found = Object.fromEntries(p.lines.filter(l => l.entries.length).map(l => [l.key, l.entries.map(x => x.e.id + (x.why ? `:${x.why}` : ''))]));
  eq('end to end: a copy\'s entries on their lines', found, {
    salary: ['pay'], interest: ['int'], invested: ['sip'], savings: ['lic:Life insurance', 'sip:ELSS'], rentPaid: ['rent'],
  });
  eq('end to end: a whole year shared', [p.full, p.year], [true, 'FY 2025–26 (AY 2026–27)']);
}

console.log(`${checks - failures}/${checks} tax pack checks passed`);
if (failures) process.exit(1);
