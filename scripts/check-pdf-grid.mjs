#!/usr/bin/env node
/**
 * Your own bank from a PDF statement (services/pdfGrid.ts, from 1.11.0;
 * docs/PLAN_1.11.0.md).
 *
 * Builds made-up PDF statements as pdf.js gives them, each piece of text with
 * where it sits on the page (no real names, accounts or amounts), in three
 * layouts:
 *   A. separate money-out and money-in columns; descriptions wrapping under
 *      their row; the bank's address, the customer's name and "Page n of m"
 *      at the top of every page; the heading row repeated on each page; a
 *      footer note on each page; totals and a closing balance at the end
 *   B. one amount with a Dr/Cr column; a heading on two lines ("Post" over
 *      "Date", "Amount" over "(INR)"); an opening balance row
 *   C. one signed amount; each row's figures in the middle of its
 *      description (a line above them and one below); more space between
 *      rows than between lines
 * and checks that:
 *   - the heading row is found, and only it (and the heading line under it)
 *     makes the signature: nothing above it, no digits
 *   - the columns are guessed right, and the right mapping proves to the
 *     paisa, row for row: dates, amounts, directions, and descriptions
 *     joined from their lines (above or below the figures), including one
 *     that runs on to the next page
 *   - page furniture never joins a description: the address, the name,
 *     page numbers, the footer note, a last page with only a disclaimer
 *   - amounts right-aligned under a short heading that start left of it, a
 *     piece of text running across columns, and letters placed one by one
 *     are read right
 *   - wrong mappings don't prove (money out and in swapped; the balance as
 *     the amount)
 *   - a saved set-up finds the heading row in the bank's next statement,
 *     longer and on more pages, and reads it; another bank's isn't taken
 *   - the bank and the account's last four digits come from the lines above
 *     the heading
 *   - 200 random statements in each layout always prove with the guessed
 *     columns
 *
 * Usage (after `npm ci`):
 *   node scripts/check-pdf-grid.mjs
 *
 * Exits with code 1 if any check fails.
 */
import { build } from 'esbuild'; // installed with Vite
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

process.env.TZ = 'Asia/Kolkata';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'wallette-pdf-grid-'));
const entry = join(tmp, 'entry.ts');
writeFileSync(entry, [
  `export * from ${JSON.stringify(join(root, 'services/pdfGrid.ts'))};`,
  `export { guessLayout, completeLayout, readStatement, headingSignature, headingFits, statementFacts, cellText } from ${JSON.stringify(join(root, 'services/bankProfile.ts'))};`,
].join('\n'));
const bundle = join(tmp, 'pdf-grid.mjs');
await build({
  entryPoints: [entry], outfile: bundle, bundle: true, platform: 'node', format: 'esm', logLevel: 'error',
  define: { 'import.meta.env.PROD': 'true' },
});
const m = await import(pathToFileURL(bundle).href);
rmSync(tmp, { recursive: true, force: true });

let passed = 0;
let failed = 0;
const check = (name, ok, detail = '') => {
  if (ok) passed++;
  else { failed++; console.log(`✗ ${name}${detail ? `: ${detail}` : ''}`); }
};

// ── Made-up statements ──────────────────────────────────────────────────────

const CHAR = 4.0; // points per character at 7.5 pt
const piece = (text, x, y) => ({ text, x, y, w: text.length * CHAR });
const right = (text, edge, y) => piece(text, edge - text.length * CHAR, y);
const money = (p) => (p / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

let seed = 7;
const rand = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const pick = (xs) => xs[Math.floor(rand() * xs.length)];

const SUFFIX_A = ['MONTHLY', 'ORDER', 'BILL', 'PAYMENT', 'TRANSFER', 'REFUND', 'FEE', 'CHARGES', 'RENEWAL', 'DELIVERY', 'TICKET', 'SUBSCRIPTION'];
const SUFFIX_B = ['FOR', 'TOWARDS', 'AGAINST', 'VIA', 'FROM', 'TO'];
const SUFFIX_C = ['NOVEMBER', 'OCTOBER', 'HOME', 'OFFICE', 'FAMILY', 'TRIP', 'GROCERY', 'SCHOOL', 'CLINIC', 'GARAGE', 'TAILOR', 'GYM', 'LIBRARY', 'SALON'];
const PAYEES = ['SWIGGY BANGALORE', 'ZOMATO ORDER', 'BIGBASKET GROCERIES', 'ELECTRICITY BOARD BILL', 'RENT TRANSFER FLAT', 'SALARY ACME WIDGETS LTD',
  'AMAZON PAY SHOPPING', 'METRO CARD RECHARGE', 'MOBILE PREPAID RECHARGE', 'INTEREST CREDIT', 'ATM CASH WITHDRAWAL', 'PHARMACY HEALTHPLUS'];

/** Transactions with running balances, oldest first. */
function makeRows(n, opening) {
  const rows = [];
  let bal = opening;
  let day = new Date(Date.UTC(2026, 9, 1));
  for (let i = 0; i < n; i++) {
    if (rand() < 0.6) day = new Date(day.getTime() + 86_400_000);
    const income = rand() < 0.25;
    const amount = Math.round((income ? 2000 + rand() * 40000 : 50 + rand() * 8000) * 100);
    if (!income && bal - amount < 0) { i--; continue; }
    bal += income ? amount : -amount;
    const words = `UPI/${String(400000000000 + Math.floor(rand() * 99999999999)).slice(0, 12)}/${pick(PAYEES)}/${pick(['okaxis', 'ybl', 'oksbi', 'paytm'])}`;
    // Long enough to wrap now and then, in words as varied as real ones.
    const narration = rand() < 0.4 ? `${words} ${pick(SUFFIX_A)} ${pick(SUFFIX_B)} ${pick(SUFFIX_C)}` : words;
    rows.push({ day: day.toISOString().slice(0, 10), income, amount, balance: bal, narration, ref: String(100000 + Math.floor(rand() * 899999)) });
  }
  return rows;
}

const ddmmyy = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(2, 4)}`;
const dMonY = (iso) => `${iso.slice(8, 10)} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][+iso.slice(5, 7) - 1]} ${iso.slice(0, 4)}`;

/** Text cut into lines of at most `width` characters, at spaces or slashes. */
function wrap(text, width) {
  const out = [];
  let rest = text;
  while (rest.length > width) {
    let at = Math.max(rest.lastIndexOf(' ', width), rest.lastIndexOf('/', width) + 1);
    if (at <= 0) at = width;
    out.push(rest.slice(0, at).trim());
    rest = rest.slice(at).trim();
  }
  if (rest) out.push(rest);
  return out;
}

const NAME = 'Asha Example';
const ADDRESS = '12 Example Street, Example Branch';
const FOOTER = 'This is a computer generated statement and needs no signature.';

/**
 * Layout A: Date | Narration | Chq./Ref.No. | Value Dt | Withdrawal Amt. |
 * Deposit Amt. | Closing Balance. Descriptions wrap under their row.
 */
function layoutA(rows, { perPage = 18, carryOver = false, disclaimerPage = false } = {}) {
  const pages = [];
  const opening = rows[0].balance + (rows[0].income ? -rows[0].amount : rows[0].amount);
  const pageCount = Math.ceil(rows.length / perPage) + (disclaimerPage ? 1 : 0);
  const narrations = [];
  for (let p = 0; p * perPage < rows.length; p++) {
    const items = [];
    let y = 800;
    items.push(piece('Example Bank Ltd', 40, y), right(`Page ${p + 1} of ${pageCount}`, 570, y));
    y -= 12; items.push(piece(ADDRESS, 40, y));
    y -= 12; items.push(piece(NAME, 40, y));
    if (p === 0) {
      y -= 12; items.push(piece('Account No :', 40, y), piece('XXXXXXXX4821', 110, y), piece('IFSC :', 300, y), piece('HDFC0001234', 340, y));
      y -= 12; items.push(piece('Opening Balance :', 40, y), piece(money(opening), 140, y));
      y -= 12; items.push(piece('Statement From : 01/10/2026 To : 30/11/2026', 40, y));
    }
    y -= 20;
    items.push(piece('Date', 30, y), piece('Narration', 80, y), piece('Chq./Ref.No.', 255, y), piece('Value Dt', 315, y),
      right('Withdrawal Amt.', 425, y), right('Deposit Amt.', 490, y), right('Closing Balance', 565, y));
    y -= 14;
    const slice = rows.slice(p * perPage, (p + 1) * perPage);
    slice.forEach((r, k) => {
      const lines = wrap(r.narration, 40);
      const last = carryOver && k === slice.length - 1 && p === 0 && rows.length > perPage;
      items.push(piece(ddmmyy(r.day), 30, y), piece(lines[0], 80, y), piece(r.ref, 255, y), piece(ddmmyy(r.day), 315, y));
      items.push(r.income ? right(money(r.amount), 490, y) : right(money(r.amount), 425, y));
      items.push(right(money(r.balance), 565, y));
      const rest = lines.slice(1);
      // The last row of page 1 runs on to the top of page 2.
      if (last) r.carry = rest.length ? rest : ['PAYMENT FOR SERVICES'];
      else for (const l of rest) { y -= 9; items.push(piece(l, 80, y)); }
      narrations.push(last ? [lines[0], ...r.carry].join(' ') : lines.join(' '));
      y -= 12;
    });
    if ((p + 1) * perPage >= rows.length) {
      const out = rows.filter(r => !r.income).reduce((s, r) => s + r.amount, 0);
      const inn = rows.filter(r => r.income).reduce((s, r) => s + r.amount, 0);
      y -= 6; items.push(piece('Total', 80, y), right(money(out), 425, y), right(money(inn), 490, y));
      y -= 12; items.push(piece('Closing Balance', 80, y), right(money(rows[rows.length - 1].balance), 565, y));
    }
    items.push(piece(FOOTER, 40, 40));
    pages.push(items);
  }
  // Page 2 starts with the description page 1's last row didn't finish.
  if (carryOver && pages.length > 1) {
    const r = rows[perPage - 1];
    const page2 = pages[1];
    const top = Math.max(...page2.filter(it => /Closing Balance|Withdrawal/.test(it.text)).map(it => it.y));
    let y = top - 14;
    // Rows on page 2 move down to make room.
    const shift = 9 * r.carry.length;
    for (const it of page2) if (it.y < top && it.y > 50) it.y -= shift;
    for (const l of r.carry) { page2.push(piece(l, 80, y)); y -= 9; }
  }
  if (disclaimerPage) pages.push([piece('Example Bank Ltd', 40, 800), piece('Important information', 40, 760), piece('Please tell us within 30 days if anything here is wrong.', 40, 740), piece(FOOTER, 40, 40)]);
  return { pages, narrations, opening };
}

/** Layout B: a heading on two lines; one amount with Dr/Cr; an opening balance row. */
function layoutB(rows, { perPage = 22 } = {}) {
  const pages = [];
  const opening = rows[0].balance + (rows[0].income ? -rows[0].amount : rows[0].amount);
  const narrations = [];
  for (let p = 0; p * perPage < rows.length; p++) {
    const items = [];
    let y = 800;
    items.push(piece('Example Co-operative Bank', 40, y));
    if (p === 0) {
      y -= 12; items.push(piece('Customer :', 40, y), piece(NAME, 100, y));
      y -= 12; items.push(piece('A/c No. 000123459876', 40, y));
    }
    y -= 20;
    items.push(piece('Post', 40, y), piece('Description', 100, y), piece('Cheque', 300, y), right('Amount', 440, y), piece('Type', 455, y), right('Balance', 560, y));
    y -= 9;
    items.push(piece('Date', 40, y), piece('No.', 300, y), right('(INR)', 440, y), right('(INR)', 560, y));
    y -= 14;
    if (p === 0) { items.push(piece('Opening Balance', 100, y), right(money(opening), 560, y)); y -= 12; }
    for (const r of rows.slice(p * perPage, (p + 1) * perPage)) {
      const lines = wrap(r.narration, 44);
      items.push(piece(dMonY(r.day), 40, y), piece(lines[0], 100, y), piece(r.ref, 300, y), right(money(r.amount), 440, y),
        piece(r.income ? 'CR' : 'DR', 455, y), right(money(r.balance), 560, y));
      for (const l of lines.slice(1)) { y -= 9; items.push(piece(l, 100, y)); }
      narrations.push(lines.join(' '));
      y -= 12;
    }
    pages.push(items);
  }
  return { pages, narrations, opening };
}

/** Layout C: a signed amount; each row's figures in the middle of its description. */
function layoutC(rows, { perPage = 16 } = {}) {
  const pages = [];
  const narrations = [];
  for (let p = 0; p * perPage < rows.length; p++) {
    const items = [];
    let y = 800;
    items.push(piece('Example Small Finance Bank', 40, y), right(`Page ${p + 1}`, 570, y));
    y -= 30;
    items.push(piece('Date', 40, y), piece('Particulars', 110, y), right('Amount', 470, y), right('Balance', 560, y));
    y -= 16;
    for (const r of rows.slice(p * perPage, (p + 1) * perPage)) {
      const lines = wrap(r.narration, 30);
      // Figures on the middle line: lines above it, then it, then below.
      const mid = Math.floor((lines.length - 1) / 2);
      let ly = y;
      lines.forEach((l, k) => {
        items.push(piece(l, 110, ly));
        if (k === mid) {
          items.push(piece(ddmmyy(r.day).replace(/\/(\d\d)$/, '/20$1'), 40, ly), right(`${r.income ? '' : '-'}${money(r.amount)}`, 470, ly), right(money(r.balance), 560, ly));
        }
        ly -= 9;
      });
      narrations.push(lines.join(' '));
      y = ly - 8; // more space between rows than between lines
    }
    pages.push(items);
  }
  return { pages, narrations };
}

// ── Reading them ────────────────────────────────────────────────────────────

const lineWith = (lines, word) => lines.findIndex(l => l.items.some(it => it.text === word));

function readAll(pages) {
  const lines = m.pdfLines(pages);
  const h = m.guessPdfHeading(lines);
  const grid = m.pdfGrid(lines, h);
  const draft = m.guessLayout(grid, h);
  const layout = m.completeLayout(draft);
  const read = layout ? m.readStatement(grid, h, layout) : null;
  return { lines, h, grid, draft, layout, read };
}

const FURNITURE_WORDS = [/page/i, /computer generated/i, /asha/i, /example street/i, /example bank/i, /important information/i, /within 30 days/i];

function checkStatement(name, made, rows, expectHeading, expectColumns) {
  const r = readAll(made.pages);
  check(`${name}: heading row found`, r.h === lineWith(r.lines, expectHeading), `line ${r.h}`);
  for (const [k, v] of Object.entries(expectColumns)) check(`${name}: ${k} column guessed`, r.draft.columns[k] === v, `got ${r.draft.columns[k]}`);
  check(`${name}: a layout`, !!r.layout);
  if (!r.read) return r;
  check(`${name}: proves`, r.read.proof.status === 'proved', `${r.read.proof.status} ${JSON.stringify(r.read.proof.break ?? r.read.proof.breaks ?? '')}`);
  check(`${name}: every row read`, r.read.rows.length === rows.length, `${r.read.rows.length} of ${rows.length}`);
  check(`${name}: nothing unreadable`, r.read.unreadable.length === 0, JSON.stringify(r.read.unreadable.slice(0, 3)));
  let wrongDay = 0, wrongMoney = 0, wrongText = 0, furniture = 0;
  r.read.rows.forEach((row, i) => {
    const want = rows[i];
    if (!want) return;
    if (row.date !== want.day) wrongDay++;
    if (Math.round(row.amount * 100) !== want.amount || row.type !== (want.income ? 'INCOME' : 'EXPENSE')) wrongMoney++;
    if (row.narration !== made.narrations[i]) { wrongText++; if (wrongText <= 2) console.log(`    ${name} row ${i}: "${row.narration}" ≠ "${made.narrations[i]}"`); }
    if (FURNITURE_WORDS.some(re => re.test(row.narration))) furniture++;
  });
  check(`${name}: days`, wrongDay === 0, `${wrongDay} wrong`);
  check(`${name}: amounts and directions`, wrongMoney === 0, `${wrongMoney} wrong`);
  check(`${name}: descriptions joined from their lines`, wrongText === 0, `${wrongText} wrong`);
  check(`${name}: no page furniture in a description`, furniture === 0, `${furniture} rows`);
  check(`${name}: the heading row fits (the table starts under it)`, m.headingFits(r.grid, r.h, r.read.rows));
  const sig = m.headingSignature(r.grid[r.h]);
  check(`${name}: signature has no digits and no name`, sig !== '' && !/\d/.test(sig) && !/asha|example/i.test(sig), sig);
  return r;
}

// A: separate columns, furniture on every page, a row running on to page 2.
seed = 11;
const rowsA = makeRows(40, 0);
const a = checkStatement('A', layoutA(rowsA, { carryOver: true, disclaimerPage: true }), rowsA, 'Date',
  { date: 0, narration: 1, out: 4, in: 5, balance: 6, ref: 2 });
check('A: signature is the heading row', m.headingSignature(a.grid[a.h]) === 'date|narration|chq ref no|value dt|withdrawal amt|deposit amt|closing balance', m.headingSignature(a.grid[a.h]));
const factsA = m.statementFacts(a.grid, a.h);
check('A: bank from the IFSC above the heading', factsA.bank === 'HDFC Bank', factsA.bank);
check('A: last four digits from above the heading', factsA.last4 === '4821', factsA.last4);
check('A: closing balance printed after the table agrees', a.read?.proof.closing === rowsA[rowsA.length - 1].balance / 100 || a.read?.proof.status === 'proved');
// Wrong mappings.
if (a.layout) {
  const swapped = { ...a.layout, columns: { ...a.layout.columns, out: a.layout.columns.in, in: a.layout.columns.out } };
  check('A: money out and in swapped doesn\'t prove', m.readStatement(a.grid, a.h, swapped).proof.status !== 'proved');
  const balanceAsAmount = { ...a.layout, amounts: 'signed', columns: { date: 0, narration: 1, amount: 6, balance: 6 } };
  check('A: the balance as the amount doesn\'t prove', m.readStatement(a.grid, a.h, balanceAsAmount).proof.status !== 'proved');
}

// B: two-line heading, Dr/Cr, an opening balance row.
seed = 23;
const rowsB = makeRows(50, 0);
const b = checkStatement('B', layoutB(rowsB), rowsB, 'Post', { date: 0, narration: 1, amount: 3, drcr: 4, balance: 5, ref: 2 });
check('B: the heading\'s second line is part of it', m.headingSignature(b.grid[b.h]) === 'post date|description|cheque no|amount inr|type|balance inr', m.headingSignature(b.grid[b.h]));
check('B: the heading\'s second line is left blank', (b.grid[b.h + 1] ?? []).every(c => m.cellText(c) === ''));
check('B: opening balance from its row', b.read?.proof.opening === (rowsB[0].balance + (rowsB[0].income ? -rowsB[0].amount : rowsB[0].amount)) / 100, String(b.read?.proof.opening));
const factsB = m.statementFacts(b.grid, b.h);
check('B: last four digits from "A/c No."', factsB.last4 === '9876', factsB.last4);

// C: signed amounts, figures in the middle of each description.
seed = 37;
const rowsC = makeRows(30, 500000);
const madeC = layoutC(rowsC);
const c = checkStatement('C', madeC, rowsC, 'Date', { date: 0, narration: 1, amount: 2, balance: 3 });
check('C: signed amounts', c.draft.amounts === 'signed', c.draft.amounts);

// A saved set-up finds the next statement: longer, on more pages.
if (a.layout) {
  seed = 99;
  const rowsA2 = makeRows(75, 0);
  const next = layoutA(rowsA2);
  const lines2 = m.pdfLines(next.pages);
  const profile = { signature: m.headingSignature(a.grid[a.h]), updatedAt: '2026-12-01T00:00:00Z', ...a.layout };
  const other = { signature: 'post date|description|cheque no|amount inr|type|balance inr', updatedAt: '2026-12-02T00:00:00Z', ...a.layout };
  const found = m.matchPdfProfile(lines2, [other, profile]);
  check('saved set-up: found in the next statement', found?.profile === profile && found?.header === lineWith(lines2, 'Date'), JSON.stringify(found?.header));
  if (found) {
    const read = m.readStatement(m.pdfGrid(lines2, found.header), found.header, profile);
    check('saved set-up: the next statement proves', read.proof.status === 'proved' && read.rows.length === rowsA2.length, `${read.proof.status} ${read.rows.length}/${rowsA2.length}`);
  }
  check('saved set-up: another bank\'s isn\'t taken', m.matchPdfProfile(m.pdfLines(layoutB(rowsB).pages), [profile]) === null);
}

// Pieces across columns, and letters placed one by one.
{
  seed = 5;
  const rows = makeRows(12, 100000);
  const made = layoutA(rows);
  for (const page of made.pages) {
    // The date and the first description line as one piece.
    const dates = page.filter(it => it.x === 30 && /^\d\d\/\d\d\/\d\d$/.test(it.text));
    for (const d of dates) {
      const desc = page.find(it => it.x === 80 && Math.abs(it.y - d.y) < 0.1);
      if (!desc) continue;
      const gap = 80 - (30 + d.text.length * CHAR);
      const spaces = Math.max(1, Math.round(gap / CHAR));
      const joined = `${d.text}${' '.repeat(spaces)}${desc.text}`;
      page.splice(page.indexOf(desc), 1);
      Object.assign(d, { text: joined, w: joined.length * CHAR });
    }
    // The heading's words letter by letter.
    for (const it of page.filter(it => ['Narration', 'Date'].includes(it.text) && it.y > 600)) {
      page.splice(page.indexOf(it), 1);
      [...it.text].forEach((ch, k) => page.push({ text: ch, x: it.x + k * CHAR, y: it.y, w: CHAR }));
    }
  }
  const r = readAll(made.pages);
  check('pieces across columns: proves', r.read?.proof.status === 'proved' && r.read.rows.length === rows.length, `${r.read?.proof.status} ${r.read?.rows.length}/${rows.length}`);
  check('pieces across columns: descriptions', r.read?.rows.every((row, i) => row.narration === made.narrations[i]), r.read?.rows.find((row, i) => row.narration !== made.narrations[i])?.narration);
  check('letters one by one: heading words', /date\|narration/.test(m.headingSignature(r.grid[r.h])), m.headingSignature(r.grid[r.h]));
}

// No table: a letter, not a statement.
{
  const letter = [[piece('Dear Customer,', 40, 800), piece('Your card has been dispatched.', 40, 780), piece('Regards, Example Bank', 40, 760)]];
  check('a page with no table has no heading row', m.guessPdfHeading(m.pdfLines(letter)) === -1);
}

// Many random statements in each layout.
{
  let ok = 0;
  let total = 0;
  for (let i = 0; i < 200; i++) {
    seed = 1000 + i;
    const n = 5 + Math.floor(rand() * 60);
    for (const [make, opts] of [[layoutA, { perPage: 10 + Math.floor(rand() * 15), carryOver: rand() < 0.3 }], [layoutB, { perPage: 12 + Math.floor(rand() * 15) }], [layoutC, { perPage: 8 + Math.floor(rand() * 10) }]]) {
      const rows = makeRows(n, make === layoutC ? 500000 : 0);
      const made = make(rows, opts);
      const r = readAll(made.pages);
      total++;
      if (r.read && r.read.proof.status === 'proved' && r.read.rows.length === rows.length
        && r.read.rows.every((row, k) => row.narration === made.narrations[k] && Math.round(row.amount * 100) === rows[k].amount)) ok++;
      else if (total - ok <= 3) console.log(`    random ${make.name} #${i} (${n} rows): ${r.read?.proof.status} ${r.read?.rows.length}/${rows.length}`);
    }
  }
  check(`600 random statements prove with the guessed columns`, ok === total, `${ok} of ${total}`);
}

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
