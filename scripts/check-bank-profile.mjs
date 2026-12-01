#!/usr/bin/env node
/**
 * Your own bank (services/bankProfile.ts, docs/PLAN_YOUR_BANK.md).
 *
 * Runs the set-up's reader on made-up statements (no real names, accounts
 * or amounts) in three layouts: separate money-out and money-in columns; one
 * amount with Dr/Cr beside it; one signed amount. Checks that:
 *   - the built-in reader says it has no table for them (NoTableError), as
 *     Excel and as CSV, so Import offers the set-up
 *   - the sheet comes back from A1 as cells: dates as dates, numbers as
 *     numbers, a CSV's text as written (01/10/2026 stays 1 October)
 *   - the heading row, the columns, how money is written and the date order
 *     are guessed right, so most people only confirm
 *   - the right mapping passes the balance proof, row for row, oldest or
 *     newest first, with balances on only some rows, with "Opening balance"
 *     and "Closing balance" rows, totals, repeated headings, descriptions
 *     carried to the next line and days printed once
 *   - wrong mappings are caught: money out and in swapped, the wrong Dr/Cr
 *     column, a signed reading of Dr/Cr amounts, the balance taken for the
 *     amount, the wrong date order, the wrong heading row; a closing balance
 *     the rows don't reach
 *   - without a balance column, printed opening and closing balances prove
 *     it, or the totals are left for the person to confirm
 *   - signatures match across statements of different lengths and differ
 *     between layouts; a saved set-up survives being saved and read back,
 *     malformed ones don't, and the biggest one is under 4 KB
 *   - banks are named by IFSC or name, the longest name first; a standard
 *     table from another bank is no longer taken for IDFC FIRST
 *   - on 300 random statements, the right mapping always proves and the
 *     rows become the right transactions; swapping out and in never does
 *
 * Usage (after `npm ci`):
 *   node scripts/check-bank-profile.mjs
 *
 * Exits with code 1 if any check fails.
 */
import { build } from 'esbuild'; // installed with Vite
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

process.env.TZ = 'Asia/Kolkata';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(join(root, 'package.json'));
const XLSX = require('xlsx');

const tmp = mkdtempSync(join(tmpdir(), 'wallette-bank-profile-'));
const entry = join(tmp, 'entry.ts');
writeFileSync(entry, [
  `export * from ${JSON.stringify(join(root, 'services/bankProfile.ts'))};`,
  `export { default as ExcelParser, NoTableError, isCsvFile } from ${JSON.stringify(join(root, 'services/IDFCBankParser.ts'))};`,
  `export { toTransactions } from ${JSON.stringify(join(root, 'services/statementImport.ts'))};`,
  `export { BANKS } from ${JSON.stringify(join(root, 'services/accounts.ts'))};`,
].join('\n'));
const bundle = join(tmp, 'bank-profile.mjs');
await build({
  entryPoints: [entry], outfile: bundle, bundle: true, platform: 'node', format: 'esm', logLevel: 'error',
  define: { 'import.meta.env.PROD': 'true' },
  banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
});
const m = await import(pathToFileURL(bundle).href);
rmSync(tmp, { recursive: true, force: true });

let failures = 0;
let checks = 0;
/** JSON with keys in order, so objects compare by what they hold. */
const stable = (v) => JSON.stringify(v, (_, x) => (x && typeof x === 'object' && !Array.isArray(x) && !(x instanceof Date)
  ? Object.fromEntries(Object.keys(x).sort().map(k => [k, x[k]])) : x));
const eq = (label, actual, expected) => {
  checks++;
  const a = stable(actual), e = stable(expected);
  if (a !== e) {
    failures++;
    console.log(`  FAIL ${label}: got ${a}, expected ${e}`);
  }
};
const ok = (label, cond) => eq(label, !!cond, true);

// ── Made-up statements ──────────────────────────────────────────────────────

let seed = 42;
const random = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const pick = (list) => list[Math.floor(random() * list.length)];
const pad = (n) => String(n).padStart(2, '0');
const money = (paise) => (paise / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const PAYEES = ['UPI/DR/612345678901/GROCERY MART/YESB/q123/UPI', 'NEFT CR-YESB0000001-ACME PVT LTD-PAY', 'ATM WDL MAIN ROAD', 'UPI/CR/612345678902/ASHA/UTIB/asha@axis/UPI', 'NACH DR MUTUAL FUND', 'INT CREDIT', 'POS 1234XXXX ELECTRIC CO'];

/**
 * A statement's rows, oldest first: day, direction, amount and the balance
 * after, from an opening balance. Days from 1 to 28 October 2026, some
 * more than once.
 */
function transactions(count, openingPaise = 1_000_000) {
  const out = [];
  let balance = openingPaise;
  let day = 1;
  for (let i = 0; i < count; i++) {
    day = Math.min(28, day + (random() < 0.6 ? 1 : 0));
    const income = random() < 0.35;
    const amount = Math.round(random() * 500_000) + 100;
    balance += income ? amount : -amount;
    out.push({ date: `2026-10-${pad(day)}`, type: income ? 'INCOME' : 'EXPENSE', paise: amount, balance, narration: pick(PAYEES) });
  }
  return { rows: out, opening: openingPaise, closing: balance };
}

const dmy = (d) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
const dMonY = (d) => `${d.slice(8, 10)}-${['', 'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][+d.slice(5, 7)]}-${d.slice(0, 4)}`;

/** Layout 1: separate money-out and money-in columns. */
const SPLIT_HEAD = ['Txn Date', 'Description', 'Chq No', 'Money Out', 'Money In', 'Balance'];
const splitRow = (t) => [dmy(t.date), t.narration, '', t.type === 'EXPENSE' ? money(t.paise) : '', t.type === 'INCOME' ? money(t.paise) : '', money(t.balance)];
/** Layout 2: one amount with Dr/Cr beside it. */
const DRCR_HEAD = ['Value Date', 'Transaction Remarks', 'Amount (INR)', 'Dr / Cr', 'Balance (INR)'];
const drcrRow = (t) => [dMonY(t.date), t.narration, money(t.paise), t.type === 'EXPENSE' ? 'DR' : 'CR', `${money(Math.abs(t.balance))} ${t.balance < 0 ? 'DR' : 'CR'}`];
/** Layout 3: one signed amount. */
const SIGNED_HEAD = ['Date', 'Particulars', 'Ref No', 'Amount', 'Running Balance'];
const signedRow = (t, i) => [t.date, t.narration, `R${1000 + i}`, (t.type === 'EXPENSE' ? -1 : 1) * t.paise / 100, t.balance / 100];

const preambleOf = (n, extra = []) => [
  ['Statement of account'],
  ['Account No :', 'XXXXXXXX4321'],
  ['IFSC :', 'UTIB0001234'],
  ...extra,
  ...Array.from({ length: Math.max(0, n - 3 - extra.length) }, (_, i) => [`Note ${i + 1}`]),
];

const sheet = (aoa) => {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), 'Sheet1');
  return wb;
};
const xlsxFile = (aoa, name = 'statement.xlsx') => new File([XLSX.write(sheet(aoa), { type: 'buffer', bookType: 'xlsx' })], name);
const csvFile = (aoa, name = 'statement.csv') =>
  new File([aoa.map(r => r.map(c => (c === null || c === undefined ? '' : /[",\n]/.test(String(c)) ? `"${String(c).replace(/"/g, '""')}"` : String(c))).join(',')).join('\n')], name, { type: 'text/csv' });

const expectRows = (list) => list.map(t => [t.date, t.type, t.paise / 100, t.balance / 100]);
const gotRows = (read) => read.rows.map(r => [r.date, r.type, r.amount, r.balance ?? null]);
const layoutOf = (columns, amounts, dates = 'dmy') => ({ columns, amounts, dates });

// ── Amounts, days, directions ───────────────────────────────────────────────

const amount = (c) => { const r = m.readAmount(c); return r && [r.value, r.mark]; };
eq('Indian grouping', amount('1,23,456.78'), [123456.78, null]);
eq('a number cell', amount(500), [500, null]);
eq('rupee sign', amount('₹ 500'), [500, null]);
eq('INR', amount('INR 1,000.00'), [1000, null]);
eq('Rs.', amount('Rs. 99'), [99, null]);
eq('brackets for a minus', amount('(500.00)'), [-500, null]);
eq('trailing minus', amount('500.00-'), [-500, null]);
eq('leading minus with ₹', amount('-₹1,000'), [-1000, null]);
eq('Dr after', amount('500.00 Dr'), [500, 'DR']);
eq('(Cr) after', amount('500.00(Cr)'), [500, 'CR']);
eq('CR before', amount('CR 25'), [25, 'CR']);
eq('Dr. with a dot', amount('1,000.00 DR.'), [1000, 'DR']);
eq('a dash is nothing', amount('-'), null);
eq('words are nothing', amount('Opening'), null);
eq('a date is not money', amount('01/10/2026'), null);
eq('Dr alone is not money', amount('Dr'), null);
eq('no amount in "Dr/Cr"', amount('Dr/Cr'), null);

eq('a spreadsheet date', m.readDay(new Date(2026, 9, 1), 'dmy'), '2026-10-01');
eq("Excel's day number", m.readDay(46296, 'dmy'), '2026-10-01');
eq('day first', m.readDay('01/10/2026', 'dmy'), '2026-10-01');
eq('month first', m.readDay('10/01/2026', 'mdy'), '2026-10-01');
eq('two-digit year', m.readDay('01-10-26', 'dmy'), '2026-10-01');
eq('named month', m.readDay('01-Oct-2026', 'mdy'), '2026-10-01');
eq('named month, spaces', m.readDay('1 October 2026', 'dmy'), '2026-10-01');
eq('month name first', m.readDay('Oct 1, 2026', 'dmy'), '2026-10-01');
eq('Sept', m.readDay('30 Sept 2026', 'dmy'), '2026-09-30');
eq('year first', m.readDay('2026-10-01', 'mdy'), '2026-10-01');
eq('with a time', m.readDay('01/10/2026 14:05:00', 'dmy'), '2026-10-01');
eq('ISO with a time', m.readDay('2026-10-01T09:00:00', 'dmy'), '2026-10-01');
eq('no 31 September', m.readDay('31/09/2026', 'dmy'), null);
eq('no 13th month', m.readDay('13/13/2026', 'dmy'), null);
eq('not a month', m.readDay('12 Months 2026', 'dmy'), null);
eq('a reference is not a day', m.readDay('612345678901', 'dmy'), null);
eq('a small number is not a day', m.readDay(1500, 'dmy'), null);

eq('Dr is out', m.readDirection('Dr'), 'out');
eq('DEBIT is out', m.readDirection('DEBIT'), 'out');
eq('D is out', m.readDirection('D'), 'out');
eq('Cr. is in', m.readDirection('Cr.'), 'in');
eq('Deposit is in', m.readDirection('Deposit'), 'in');
eq('a payee is neither', m.readDirection('Grocery'), null);

eq('day first when a 13th settles it', m.guessDateOrder(['01/10/2026', '13/10/2026']), { order: 'dmy', sure: true, numeric: true });
eq('month first when a 13th settles it', m.guessDateOrder(['10/01/2026', '10/13/2026']), { order: 'mdy', sure: true, numeric: true });
eq('day first when nothing settles it', m.guessDateOrder(['01/10/2026', '02/10/2026']), { order: 'dmy', sure: false, numeric: true });
eq('named months need no order', m.guessDateOrder(['01-Oct-2026']), { order: 'dmy', sure: false, numeric: false });

eq('column letters', [0, 1, 25, 26, 27, 51, 52, 99].map(m.columnLetter), ['A', 'B', 'Z', 'AA', 'AB', 'AZ', 'BA', 'CV']);

// ── The three layouts, through the file readers ─────────────────────────────

const layouts = [
  {
    name: 'separate out and in', head: SPLIT_HEAD, row: splitRow,
    layout: layoutOf({ date: 0, narration: 1, ref: 2, out: 3, in: 4, balance: 5 }, 'split'),
    wrong: { label: 'out and in swapped', layout: layoutOf({ date: 0, narration: 1, ref: 2, out: 4, in: 3, balance: 5 }, 'split') },
  },
  {
    name: 'amount with Dr/Cr', head: DRCR_HEAD, row: drcrRow,
    layout: layoutOf({ date: 0, narration: 1, amount: 2, drcr: 3, balance: 4 }, 'drcr'),
    wrong: { label: 'read as signed', layout: layoutOf({ date: 0, narration: 1, amount: 2, balance: 4 }, 'signed') },
  },
  {
    name: 'signed amount', head: SIGNED_HEAD, row: signedRow,
    layout: layoutOf({ date: 0, narration: 1, ref: 2, amount: 3, balance: 4 }, 'signed'),
    wrong: { label: 'balance taken for the amount', layout: layoutOf({ date: 0, narration: 1, amount: 4, balance: 3 }, 'signed') },
  },
];

for (const L of layouts) {
  const s = transactions(14);
  const aoa = [...preambleOf(5), L.head, ...s.rows.map(L.row), [], ['End of statement']];
  const header = 5;

  for (const [kind, file] of [['Excel', xlsxFile(aoa)], ['CSV', csvFile(aoa)]]) {
    const thrown = await m.ExcelParser.parseExcel(file).then(() => 'read', e => (e instanceof m.NoTableError ? 'no table' : e.message));
    eq(`${L.name} (${kind}): the built-in reader has no table for it`, thrown, 'no table');
    const grid = await m.ExcelParser.readGrid(file);
    eq(`${L.name} (${kind}): the heading row is found`, m.guessHeader(grid), header);
    const guess = m.guessLayout(grid, header);
    eq(`${L.name} (${kind}): the columns are guessed`, m.completeLayout(guess), L.layout);
    const read = m.readStatement(grid, header, L.layout);
    eq(`${L.name} (${kind}): rows`, gotRows(read), expectRows(s.rows));
    eq(`${L.name} (${kind}): proved by the balances`, [read.proof.status, read.proof.basis, read.proof.order], ['proved', 'balances', 'oldest']);
    eq(`${L.name} (${kind}): opening and closing`, [read.proof.opening, read.proof.closing], [s.opening / 100, s.closing / 100]);
    eq(`${L.name} (${kind}): totals`, [read.proof.count, read.proof.moneyIn, read.proof.moneyOut],
      [s.rows.length, s.rows.filter(t => t.type === 'INCOME').reduce((a, t) => a + t.paise, 0) / 100, s.rows.filter(t => t.type === 'EXPENSE').reduce((a, t) => a + t.paise, 0) / 100]);
    eq(`${L.name} (${kind}): nothing unreadable`, read.unreadable, []);
    const wrong = m.readStatement(grid, header, L.wrong.layout);
    eq(`${L.name} (${kind}): ${L.wrong.label} is caught`, wrong.proof.status, 'broken');
    eq(`${L.name} (${kind}): the heading row fits; the row above it doesn't`, [m.headingFits(grid, header, read.rows), m.headingFits(grid, header - 1, m.readStatement(grid, header - 1, L.layout).rows), m.headingFits(grid, 1, m.readStatement(grid, 1, L.layout).rows)], [true, false, false]);
    eq(`${L.name} (${kind}): the bank and account`, m.statementFacts(grid, header), { bank: 'Axis Bank', last4: '4321' });
  }
}

// CSV dates stay day-first, in the set-up and in the built-in reader.
{
  const aoa = [['Date', 'Narration', 'Withdrawal Amt.', 'Deposit Amt.', 'Closing Balance'], ['01/10/26', 'UPI-ASHA-asha@okaxis-UTIB0000123-612345678901-PAY', '100.00', '', '900.00'], ['12/10/26', 'NEFT CR-ACME', '', '1,250.50', '2,150.50']];
  const grid = await m.ExcelParser.readGrid(csvFile(aoa));
  eq('a CSV is read as written', grid[1].slice(0, 2), ['01/10/26', 'UPI-ASHA-asha@okaxis-UTIB0000123-612345678901-PAY']);
  const builtIn = await m.ExcelParser.parseExcel(csvFile(aoa));
  eq("the built-in reader keeps a CSV's day first", builtIn.transactions.map(t => t.date), ['2026-10-01', '2026-10-12']);
  eq('CSV files are told by name or type', [m.isCsvFile({ name: 'a.CSV', type: '' }), m.isCsvFile({ name: 'a', type: 'text/csv' }), m.isCsvFile({ name: 'a.xlsx', type: '' })], [true, true, false]);
}

// The sheet from A1, dates as dates, numbers as numbers.
{
  const ws = XLSX.utils.aoa_to_sheet([]);
  XLSX.utils.sheet_add_aoa(ws, [['Txn Date', 'Description', 'Money Out', 'Money In', 'Balance'], [new Date(2026, 9, 1), 'A', 100, null, 900]], { origin: 'B3', cellDates: true });
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Sheet1');
  const grid = await m.ExcelParser.readGrid(new File([XLSX.write(wb, { type: 'buffer', bookType: 'xlsx', cellDates: true })], 'x.xlsx'));
  eq('blank rows and columns above and left are kept', [grid.length, grid[2][1], grid[2][0]], [4, 'Txn Date', null]);
  eq('a date cell is a date', [grid[3][1] instanceof Date, m.readDay(grid[3][1], 'mdy')], [true, '2026-10-01']);
  eq('a number cell is a number', grid[3][3], 100);
}

// ── Statements as banks really write them ───────────────────────────────────

const SPLIT = layoutOf({ date: 0, narration: 1, ref: 2, out: 3, in: 4, balance: 5 }, 'split');
{
  // Newest first.
  const s = transactions(10);
  const grid = [SPLIT_HEAD, ...[...s.rows].reverse().map(splitRow)];
  const read = m.readStatement(grid, 0, SPLIT);
  eq('newest first is proved', [read.proof.status, read.proof.order, read.proof.opening, read.proof.closing], ['proved', 'newest', s.opening / 100, s.closing / 100]);
  eq('newest first, wrong way round is caught', m.readStatement(grid, 0, layoutOf({ ...SPLIT.columns, out: 4, in: 3 }, 'split')).proof.status, 'broken');
}
{
  // A balance on every third row only.
  const s = transactions(12);
  const grid = [SPLIT_HEAD, ...s.rows.map((t, i) => { const r = splitRow(t); if (i % 3 !== 2) r[5] = ''; return r; })];
  const read = m.readStatement(grid, 0, SPLIT);
  eq('balances on some rows prove at the next one', [read.proof.status, read.proof.closing], ['proved', s.rows[11].balance / 100]);
  // Row 5 sits between the balances on rows 3 and 6 (grid line 5).
  const tampered = grid.map(r => [...r]);
  const bump = (cell) => (cell ? money(Math.round(Number(cell.replace(/,/g, '')) * 100) + 1) : cell);
  tampered[5][3] = bump(tampered[5][3]);
  tampered[5][4] = bump(tampered[5][4]);
  const caughtAt = m.readStatement(tampered, 0, SPLIT).proof;
  eq('a paisa off between balances is caught at the next balance', [caughtAt.status, caughtAt.breaks?.line], ['broken', 6]);
  eq('before the first balance, the opening takes it', m.readStatement(grid.map((r, i) => (i === 1 ? r.map((c, k) => (k === 3 || k === 4 ? bump(c) : c)) : r)), 0, SPLIT).proof.status, 'proved');
}
{
  // Opening and closing rows, totals, a repeated heading, a description on two lines, a day printed once.
  const s = transactions(6);
  const rows = s.rows.map(splitRow);
  const grid = [
    ['Statement for October'],
    SPLIT_HEAD,
    ['', 'Opening Balance', '', '', '', money(s.opening)],
    rows[0],
    ['', 'CONTINUED NARRATION', '', '', '', ''],
    rows[1],
    [],
    ['Page 2'],
    SPLIT_HEAD,
    rows[2],
    ['', rows[3][1], '', rows[3][3], rows[3][4], rows[3][5]], // same day as the row above, date not printed
    rows[4],
    rows[5],
    ['Total', '', '', '1,00,000.00', '2,00,000.00', ''],
    ['', 'Closing Balance', '', '', '', money(s.closing)],
  ];
  // Row 4 is on row 3's day for the test.
  const expected = expectRows(s.rows).map((r, i) => (i === 3 ? [s.rows[2].date, ...r.slice(1)] : r));
  const read = m.readStatement(grid, 1, SPLIT);
  eq('rows past the clutter', gotRows(read), expected);
  eq('the description carried on', read.rows[0].narration, `${s.rows[0].narration} CONTINUED NARRATION`);
  eq('opening and closing rows', [read.proof.status, read.proof.printed, read.proof.closingOff], ['proved', { opening: s.opening / 100, closing: s.closing / 100 }, 0]);
  const off = grid.map(r => [...r]);
  off[14][5] = money(s.closing + 100);
  const offRead = m.readStatement(off, 1, SPLIT);
  eq('a closing balance the rows miss is caught', [offRead.proof.status, offRead.proof.closingOff], ['broken', -1]);
}
{
  // The summary above the table, the IDFC way: labels with the figures below.
  const s = transactions(5);
  const grid = [
    ['Opening Balance', 'Total Debit', 'Total Credit', 'Closing Balance'],
    [money(s.opening), '0', '0', money(s.closing)],
    [],
    SPLIT_HEAD,
    ...s.rows.map(splitRow),
  ];
  const read = m.readStatement(grid, 3, SPLIT);
  eq('a summary above the table is found', read.proof.printed, { opening: s.opening / 100, closing: s.closing / 100 });
  eq('and agrees', [read.proof.status, read.proof.closingOff], ['proved', 0]);
}
{
  // No balance column.
  const s = transactions(5);
  const noBalance = layoutOf({ date: 0, narration: 1, out: 3, in: 4 }, 'split');
  const bare = [SPLIT_HEAD, ...s.rows.map(splitRow)];
  eq('no balances: the totals are for the person to confirm', m.readStatement(bare, 0, noBalance).proof.status, 'confirm');
  const rowsSay = [SPLIT_HEAD, ['', 'Opening Balance', '', '', '', money(s.opening)], ...s.rows.map(splitRow), ['', 'Closing Balance', '', '', '', money(s.closing)]];
  const fromRows = m.readStatement(rowsSay, 0, noBalance).proof;
  eq('no balance column: opening and closing rows still give their figures', [fromRows.status, fromRows.basis, fromRows.opening, fromRows.closing], ['proved', 'printed', s.opening / 100, s.closing / 100]);
  eq('… and catch money out and in swapped', m.readStatement(rowsSay, 0, layoutOf({ date: 0, narration: 1, out: 4, in: 3 }, 'split')).proof.status, s.rows.some(t => t.type === 'INCOME') || s.rows.some(t => t.type === 'EXPENSE') ? 'broken' : 'proved');
  const printed = [['Opening Balance', money(s.opening)], ['Closing Balance', money(s.closing)], SPLIT_HEAD, ...s.rows.map(splitRow)];
  const proved = m.readStatement(printed, 2, noBalance).proof;
  eq('no balances: printed opening and closing prove it', [proved.status, proved.basis, proved.opening, proved.closing], ['proved', 'printed', s.opening / 100, s.closing / 100]);
  const wrongPrinted = [['Opening Balance', money(s.opening)], ['Closing Balance', money(s.closing + 500)], SPLIT_HEAD, ...s.rows.map(splitRow)];
  eq('no balances: printed balances that disagree are caught', m.readStatement(wrongPrinted, 2, noBalance).proof.status, 'broken');
}
{
  // The wrong date order: a 13th can't be read month first.
  const s = transactions(20);
  const grid = [SPLIT_HEAD, ...s.rows.map(splitRow)];
  const read = m.readStatement(grid, 0, layoutOf(SPLIT.columns, 'split', 'mdy'));
  eq('month first on a day-first statement is caught', [read.proof.status, read.proof.unread > 0, read.unreadable.every(u => u.why === 'date')], ['broken', true, true]);
  eq('the guess is day first, and sure', m.guessLayout(grid, 0).datesSure, true);
}
{
  // Dr/Cr: the wrong column, the mark in the amount itself.
  const s = transactions(6);
  const grid = [DRCR_HEAD, ...s.rows.map(drcrRow)];
  const wrongColumn = m.readStatement(grid, 0, layoutOf({ date: 0, narration: 1, amount: 2, drcr: 1, balance: 4 }, 'drcr'));
  eq('a Dr/Cr column without Dr or Cr reads nothing', [wrongColumn.proof.status, wrongColumn.unreadable.length], ['empty', 6]);
  const inCell = [['Date', 'Narration', 'Amount', 'Balance'], ...s.rows.map(t => [dMonY(t.date), t.narration, `${money(t.paise)} ${t.type === 'EXPENSE' ? 'Dr' : 'Cr'}`, money(t.balance)])];
  const guess = m.guessLayout(inCell, 0);
  eq('Dr/Cr in the amount cell is guessed', [guess.amounts, guess.columns.drcr], ['drcr', undefined]);
  eq('and proved', m.readStatement(inCell, 0, m.completeLayout(guess)).proof.status, 'proved');
}
{
  // Overdrawn balances, written with Dr.
  const s = transactions(6, -50_000);
  const grid = [DRCR_HEAD, ...s.rows.map(t => { const r = drcrRow(t); r[4] = `${money(Math.abs(t.balance))} ${t.balance < 0 ? 'DR' : 'CR'}`; return r; })];
  const read = m.readStatement(grid, 0, layouts[1].layout);
  eq('an overdrawn balance (Dr) is below zero', [read.proof.status, read.proof.opening], ['proved', -500]);
}
{
  // A row with money in both columns, a word where an amount should be.
  const grid = [SPLIT_HEAD, ['01/10/2026', 'A', '', '100.00', '', '900.00'], ['02/10/2026', 'B', '', '50.00', '20.00', '870.00'], ['03/10/2026', 'C', '', 'n.a.', '', '870.00'], ['04/10/2026', 'D', '', 'ten', '', '860.00']];
  eq('rows that can\'t be read say why', m.readStatement(grid, 0, SPLIT).unreadable, [{ line: 2, why: 'both' }, { line: 4, why: 'amount' }]);
}

// ── Guessing ────────────────────────────────────────────────────────────────

eq('drop the column used twice', m.completeLayout({ columns: { date: 0, narration: 1, out: 2, in: 2 }, amounts: 'split', dates: 'dmy' }), null);
eq('split needs out and in', m.completeLayout({ columns: { date: 0, narration: 1, out: 2 }, amounts: 'split', dates: 'dmy' }), null);
eq('a Dr/Cr column is kept only for Dr/Cr', m.completeLayout({ columns: { date: 0, narration: 1, amount: 2, drcr: 3 }, amounts: 'signed', dates: 'dmy' }).columns, { date: 0, narration: 1, amount: 2 });
eq('which roles share a column', m.sharedColumns({ columns: { date: 0, narration: 0, out: 2, in: 3, balance: 3 }, amounts: 'split', dates: 'dmy' }).sort(), ['balance', 'date', 'in', 'narration']);
{
  const head = ['Sl No', 'Tran Date', 'Value Date', 'Chq No', 'Narration', 'Withdrawal (Dr)', 'Deposit (Cr)', 'Balance'];
  const grid = [['ACCOUNT STATEMENT'], ['Name', 'Account No', 'Branch'], head, ['1', '01/10/2026', '01/10/2026', '', 'X', '10.00', '', '90.00']];
  eq('a heading row under a row of labels', m.guessHeader(grid), 2);
  eq('transaction date over value date', m.guessLayout(grid, 2).columns, { date: 1, balance: 7, narration: 4, out: 5, in: 6, ref: 3 });
}

// ── Signatures and saved set-ups ────────────────────────────────────────────

{
  const a = transactions(4), b = transactions(30);
  const short = [...preambleOf(4), SPLIT_HEAD, ...a.rows.map(splitRow)];
  const long = [...preambleOf(11), SPLIT_HEAD, ...b.rows.map(splitRow), ['Total']];
  const sig = m.headingSignature(short[4]);
  eq('the signature', sig, 'txn date|description|chq no|money out|money in|balance');
  eq('digits never go in a signature', m.headingSignature(['Account No', 'XXXXXXXX4321', 'Balance as on 30-11-2026']), 'account no|xxxxxxxx#|balance as on # # #');
  eq('a heading with a date matches next month', m.headingSignature(['Date', 'Balance as on 31-12-2026']), m.headingSignature(['Date', 'Balance as on 30-11-2026']));
  eq('found however long the statement', [m.findHeading(short, sig), m.findHeading(long, sig)], [4, 11]);
  eq('case, dots and spaces don\'t matter', m.headingSignature(['TXN. DATE', ' Description ', 'Chq-No', 'MONEY  OUT', 'Money In:', 'Balance']), sig);
  eq('empty cells keep their place', m.headingSignature(['', 'Date', '', 'Amount', '', '']), '|date||amount');
  eq('one heading is no signature', m.headingSignature(['Statement', '', '']), '');
  eq('another layout, another signature', m.headingSignature(DRCR_HEAD) === sig, false);
  const profiles = [
    { id: 'old', signature: sig, updatedAt: '2026-11-01T00:00:00.000Z' },
    { id: 'new', signature: sig, updatedAt: '2026-11-20T00:00:00.000Z' },
    { id: 'other', signature: m.headingSignature(DRCR_HEAD), updatedAt: '2026-11-25T00:00:00.000Z' },
  ];
  const found = m.matchProfile(long, profiles);
  eq('the latest set-up for that heading row', [found.profile.id, found.header], ['new', 11]);
  eq('no set-up for a statement without that row', m.matchProfile([['Date', 'Narration', 'Debit', 'Credit']], profiles), null);
}
{
  const p = { name: 'Axis Bank', bank: 'Axis Bank', signature: 'txn date|description|money out|money in|balance', ...layoutOf({ date: 0, narration: 1, out: 2, in: 3, balance: 4 }, 'split'), createdAt: '2026-12-01T10:00:00.000Z', updatedAt: '2026-12-01T10:00:00.000Z' };
  const doc = m.profileDoc(p);
  eq('saved and read back', m.asBankProfile('abc', doc), { id: 'abc', ...p });
  eq('the saved fields', Object.keys(doc).sort(), ['amounts', 'bank', 'columns', 'createdAt', 'dates', 'name', 'signature', 'updatedAt', 'v']);
  eq('no name, not read', m.asBankProfile('abc', { ...doc, name: '  ' }), null);
  eq('an unknown column, not read', m.asBankProfile('abc', { ...doc, columns: { ...doc.columns, extra: 5 } }), null);
  eq('a column the mode doesn\'t use, not read', m.asBankProfile('abc', { ...doc, columns: { ...doc.columns, amount: 6 } }), null);
  eq('a column past CV, not read', m.asBankProfile('abc', { ...doc, columns: { ...doc.columns, balance: 100 } }), null);
  eq('another date order, not read', m.asBankProfile('abc', { ...doc, dates: 'ymd' }), null);
  eq('names cut to 40', m.cleanProfileName(` ${'x'.repeat(50)} `).length, 40);
  // The biggest set-up: 30 headings of 32 characters, long names, every column.
  const big = m.profileDoc({ ...p, name: 'n'.repeat(40), bank: 'b'.repeat(40), signature: m.headingSignature(Array.from({ length: 40 }, (_, i) => `${'é'.repeat(30)}${pad(i)}`)), columns: { date: 0, narration: 1, narration2: 2, out: 3, in: 4, balance: 5, ref: 6 } });
  // Firestore's document size: names and values in UTF-8 (+1 each), 8 per number, 32 for the document, its path.
  const size = (v) => typeof v === 'string' ? Buffer.byteLength(v) + 1 : typeof v === 'number' ? 8 : Object.entries(v).reduce((s, [k, x]) => s + Buffer.byteLength(k) + 1 + size(x), 0);
  const bytes = size(big) + 32 + Buffer.byteLength('users/' + 'u'.repeat(28) + '/bankProfiles/' + 'i'.repeat(20)) + 16;
  ok(`the biggest set-up is under 4 KB (${bytes} bytes)`, bytes < 4096 && big.signature.length <= 1000);
}

// ── Banks ───────────────────────────────────────────────────────────────────

eq('by IFSC', m.bankFromText('IFSC Code: ICIC0001234 Branch: Main Road'), 'ICICI Bank');
eq('by name', m.bankFromText('Yes Bank Limited, account statement'), 'Yes Bank');
eq('the longest name first', m.bankFromText('STATE BANK OF INDIA'), 'State Bank of India');
eq('Bank of India on its own', m.bankFromText('Bank of India, Andheri branch'), 'Bank of India');
eq('an unknown IFSC, then a name', m.bankFromText('IFSC: ABCD0123456, Federal Bank'), 'Federal Bank');
eq('nothing to go on', m.bankFromText('Statement of account'), null);
{
  const built = new Set(m.BANKS);
  const named = Object.values(m.IFSC_BANKS).filter(n => built.has(n)).length;
  eq('every bank on the Add an account list is named the same', named, m.BANKS.length);
}
{
  // A table the built-in reader can read, from another bank: named by its IFSC now.
  const aoa = [['Account Statement'], ['IFSC', 'UTIB0001234'], ['Transaction Date', 'Particulars', 'Debit', 'Credit', 'Balance'], ['01-Oct-2026', 'X', '100.00', '', '900.00']];
  eq("another bank's standard table is named by its IFSC", (await m.ExcelParser.parseExcel(xlsxFile(aoa))).bank, 'Axis Bank');
  const plain = [['Account Statement'], ['Transaction Date', 'Particulars', 'Debit', 'Credit', 'Balance'], ['01-Oct-2026', 'X', '100.00', '', '900.00']];
  eq('with nothing to go on, IDFC FIRST as before', (await m.ExcelParser.parseExcel(xlsxFile(plain))).bank, 'IDFC FIRST Bank');
}

// ── Into the import ─────────────────────────────────────────────────────────

{
  const grid = [SPLIT_HEAD, ['01/10/2026', 'UPI/DR/612345678901/GROCERY MART/YESB/q123/UPI', 'CHQ 12', '450.00', '', '9,550.00']];
  const rows = m.toStatementRows(m.readStatement(grid, 0, SPLIT).rows);
  eq('a row as the import takes it', rows, [{
    date: '2026-10-01', merchant: 'UPI/DR/612345678901/GROCERY MART/YESB/q123/UPI', amount: 450, type: 'EXPENSE',
    category: rows[0].category, note: 'UPI/DR/612345678901/GROCERY MART/YESB/q123/UPI (Ref CHQ 12)',
  }]);
  ok('and is filed like the built-in readers file it', typeof rows[0].category === 'string' && rows[0].category.length > 0);
}

// ── Random statements ───────────────────────────────────────────────────────

let proved = 0;
let caught = 0;
const RUNS = 300;
for (let run = 0; run < RUNS; run++) {
  const L = pick(layouts);
  const s = transactions(1 + Math.floor(random() * 40), Math.round((random() - 0.2) * 5_000_000));
  const newest = random() < 0.3;
  const list = newest ? [...s.rows].reverse() : s.rows;
  const pre = Math.floor(random() * 8);
  const grid = [...Array.from({ length: pre }, (_, i) => [`Line ${i}`]), L.head, ...list.map(L.row), ...(random() < 0.5 ? [[], ['Total']] : [])];
  const read = m.readStatement(grid, pre, L.layout);
  const good = read.proof.status === 'proved' && read.rows.length === s.rows.length && read.proof.closing === s.closing / 100
    && read.proof.opening === s.opening / 100 && read.proof.order === (newest && s.rows.length > 1 && s.rows[0].date !== s.rows[s.rows.length - 1].date ? 'newest' : read.proof.order);
  if (good) proved++;
  else console.log(`  run ${run} (${L.name}${newest ? ', newest first' : ''}): ${read.proof.status}, ${read.rows.length}/${s.rows.length} rows`);
  const txns = await m.toTransactions(m.toStatementRows(read.rows));
  if (txns.length !== s.rows.length) { failures++; console.log(`  run ${run}: ${txns.length} transactions from ${s.rows.length} rows`); }
  // With one row, the opening absorbs either direction; from two rows on, the balances tell.
  if (L === layouts[0] && s.rows.length > 1) {
    const swapped = m.readStatement(grid, pre, L.wrong.layout);
    if (swapped.proof.status === 'broken') caught++; else console.log(`  run ${run}: swapped columns passed`);
  } else caught++;
}
eq(`the right mapping proves (${RUNS} random statements)`, proved, RUNS);
eq(`swapped out and in never proves with two rows or more (${RUNS})`, caught, RUNS);

console.log(`\n${checks - failures}/${checks} checks passed.`);
if (failures) process.exit(1);
