// ═══════════════════════════════════════════════════════════════
// YOUR OWN BANK — statements from banks Wall·ette can't read yet
// ═══════════════════════════════════════════════════════════════
//
// docs/PLAN_YOUR_BANK.md. When the built-in readers find no transactions
// table in an Excel or CSV statement, the person sets the file up once: the
// heading row, then which column is which. Every row is read with that
// mapping and proved against the statement's own running balance (or, with
// none, the balances it prints, or the totals for the person to confirm)
// before anything is added. Only the layout is kept, in
// users/{uid}/bankProfiles (services/bankProfileStore.ts): the heading row's
// signature, the column choices, the date order and how amounts are written.
// Never a row, an amount or a name.
//
// No React, Firebase or xlsx imports, so scripts/check-bank-profile.mjs runs
// it in Node.

import { categorizeNarration, cleanNarration } from './categorize';
import { accountLast4 } from './accounts';
import type { StatementRow } from './statementImport';

/** A cell as the spreadsheet reader gives it (IDFCBankParser.readGrid). */
export type Cell = string | number | boolean | Date | null | undefined;
export type Grid = readonly (readonly Cell[])[];

/** How numeric dates are written: day first (as Indian banks do) or month first. */
export type DateOrder = 'dmy' | 'mdy';

/**
 * How money is written: 'split', a money-out and a money-in column; 'drcr',
 * one amount with Dr or Cr beside it (or in the cell itself); 'signed', one
 * amount with a minus for money out.
 */
export type AmountMode = 'split' | 'drcr' | 'signed';

/** Columns by position: 0 is A. */
export interface ColumnMap {
  date: number;
  narration: number;
  /** A second description column, joined after the first. */
  narration2?: number;
  /** 'split' */
  out?: number;
  in?: number;
  /** 'drcr' and 'signed' */
  amount?: number;
  /** 'drcr': without it, the mark is read from the amount cell ("500.00 Dr"). */
  drcr?: number;
  balance?: number;
  ref?: number;
}

export interface BankLayout {
  columns: ColumnMap;
  dates: DateOrder;
  amounts: AmountMode;
}

/** A saved set-up: the layout, the heading row it goes with, and names. */
export interface BankProfile extends BankLayout {
  id: string;
  /** What the person calls it; the bank's name unless they rename it. */
  name: string;
  /** The bank its statements are from. Accounts are named after it, so renaming the set-up never moves statements to another account. */
  bank: string;
  /** The heading row (headingSignature). */
  signature: string;
  createdAt: string;
  updatedAt: string;
}

export const BANK_PROFILE_LIMITS = {
  /** Set-ups an account keeps. */
  profiles: 20,
  /** Characters in a name or a bank. */
  name: 40,
  /** Heading cells a signature keeps, and characters from each. */
  cells: 30,
  cell: 32,
  /** Characters in a signature (30 cells of 32, and the bars between). */
  signature: 1000,
  /** Columns a layout can point at: A to CV. */
  columns: 100,
} as const;

export const COLUMN_KEYS = ['date', 'narration', 'narration2', 'out', 'in', 'amount', 'drcr', 'balance', 'ref'] as const;
export type ColumnKey = (typeof COLUMN_KEYS)[number];

const pad = (n: number) => String(n).padStart(2, '0');
const paise = (rupees: number) => Math.round(rupees * 100);
const localDay = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** A column's letter, as the spreadsheet shows it: 0 is A, 26 is AA. */
export function columnLetter(i: number): string {
  let s = '';
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

/** A cell's text: trimmed, single spaces; a date as YYYY-MM-DD. */
export function cellText(c: Cell): string {
  if (c === null || c === undefined) return '';
  if (c instanceof Date) return isNaN(c.getTime()) ? '' : localDay(c);
  return String(c).replace(/\s+/g, ' ').trim();
}

// ── The heading row ─────────────────────────────────────────────────────────

/**
 * A heading cell as signatures compare it: lower case, letters, single
 * spaces, and # for any run of digits, so a date or a number in a heading
 * ("Balance as on 30-11-2026") never stops a match and is never saved.
 */
export const headingKey = (c: Cell): string =>
  cellText(c).normalize('NFKC').toLowerCase().replace(/\p{N}+/gu, '#').replace(/[^\p{L}#]+/gu, ' ').trim()
    .slice(0, BANK_PROFILE_LIMITS.cell).trim();

/**
 * A heading row's signature: its cells (headingKey) joined with "|", empty
 * ones kept where they sit so every column keeps its place, trailing ones
 * dropped. A row with fewer than two headings has none (''). The same bank's
 * statements share it however long they are, so it finds their set-up.
 */
export function headingSignature(row: readonly Cell[] | undefined): string {
  if (!row) return '';
  const keys = Array.from({ length: Math.min(row.length, BANK_PROFILE_LIMITS.cells) }, (_, i) => headingKey(row[i]));
  while (keys.length && !keys[keys.length - 1]) keys.pop();
  if (keys.filter(Boolean).length < 2) return '';
  return keys.join('|').slice(0, BANK_PROFILE_LIMITS.signature);
}

/** How far down a statement its heading row is looked for. */
const SEARCH_ROWS = 100;

/** Where the heading row with this signature is, or -1. */
export function findHeading(grid: Grid, signature: string): number {
  if (!signature) return -1;
  for (let i = 0; i < Math.min(SEARCH_ROWS, grid.length); i++) {
    if (headingSignature(grid[i]) === signature) return i;
  }
  return -1;
}

/** Rows a table can start below its heading row: a sub-heading or an opening balance in between. */
const HEADING_GAP = 4;

/**
 * Whether a heading row can be kept: it names two columns or more, and the
 * table starts right under it. A row above the table, which can carry a
 * name or an account number, is never saved as one.
 */
export function headingFits(grid: Grid, header: number, rows: readonly Pick<ReadRow, 'line'>[]): boolean {
  return headingSignature(grid[header]) !== '' && rows.length > 0 && rows[0].line - header <= HEADING_GAP;
}

/** The saved set-up whose heading row this statement has (the latest changed, if two do), and where. */
export function matchProfile<P extends Pick<BankProfile, 'signature' | 'updatedAt'>>(
  grid: Grid,
  profiles: readonly P[],
): { profile: P; header: number } | null {
  const latest = [...profiles].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  for (const profile of latest) {
    const header = findHeading(grid, profile.signature);
    if (header !== -1) return { profile, header };
  }
  return null;
}

// ── Dates ───────────────────────────────────────────────────────────────────

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
};
const monthOf = (word: string): number | undefined => {
  const w = word.toLowerCase();
  const m = MONTHS[w.slice(0, 3)];
  // A month's name or its start ("Sept", "October"), not any word starting so.
  const full = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
  return m !== undefined && full[m - 1].startsWith(w) ? m : undefined;
};

/** Excel's day numbers for 2000 to 2099. */
const SERIAL_FIRST = 36526;
const SERIAL_LAST = 73050;

function dayOf(y: number, m: number, d: number): string | null {
  const year = y < 100 ? 2000 + y : y;
  if (year < 1990 || year > 2099 || m < 1 || m > 12 || d < 1) return null;
  const probe = new Date(year, m - 1, d);
  if (probe.getFullYear() !== year || probe.getMonth() !== m - 1 || probe.getDate() !== d) return null;
  return `${year}-${pad(m)}-${pad(d)}`;
}

const END = '(?:$|[\\sT,])';
const YEAR_FIRST = new RegExp(`^(\\d{4})[-/.](\\d{1,2})[-/.](\\d{1,2})${END}`);
const DAY_NAMED = new RegExp(`^(\\d{1,2})[\\s\\-/.,]*([A-Za-z]{3,9})\\.?[\\s\\-/.,]*(\\d{4}|\\d{2})${END}`);
const NAMED_DAY = new RegExp(`^([A-Za-z]{3,9})\\.?[\\s\\-/.]*(\\d{1,2})(?:st|nd|rd|th)?,?[\\s\\-/.]*(\\d{4}|\\d{2})${END}`);
const NUMERIC = new RegExp(`^(\\d{1,2})[-/.](\\d{1,2})[-/.](\\d{4}|\\d{2})${END}`);

/**
 * A day from a date cell, as YYYY-MM-DD: a spreadsheet date, Excel's day
 * number, or text. Text with a month's name reads either way round ("01 Oct
 * 2026", "Oct 1, 2026"), year-first text too; other numeric text in the
 * order given. A time after the date is ignored. Null for anything else.
 */
export function readDay(c: Cell, order: DateOrder): string | null {
  if (c instanceof Date) return isNaN(c.getTime()) ? null : localDay(c);
  if (typeof c === 'number') {
    if (!Number.isFinite(c) || c < SERIAL_FIRST || c >= SERIAL_LAST + 1) return null;
    const d = new Date(Date.UTC(1899, 11, 30) + Math.floor(c) * 86_400_000);
    return dayOf(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
  }
  const s = cellText(c);
  if (!s) return null;
  let m = YEAR_FIRST.exec(s);
  if (m) return dayOf(+m[1], +m[2], +m[3]);
  m = DAY_NAMED.exec(s);
  if (m) { const mon = monthOf(m[2]); return mon ? dayOf(+m[3], mon, +m[1]) : null; }
  m = NAMED_DAY.exec(s);
  if (m) { const mon = monthOf(m[1]); return mon ? dayOf(+m[3], mon, +m[2]) : null; }
  m = NUMERIC.exec(s);
  if (m) return order === 'mdy' ? dayOf(+m[3], +m[1], +m[2]) : dayOf(+m[3], +m[2], +m[1]);
  return null;
}

/**
 * Which way round a column's numeric dates are: day first unless a cell can
 * only be month first. Sure when some cell settles it (a 13th or later);
 * `numeric` when there are numeric dates to ask about at all.
 */
export function guessDateOrder(cells: readonly Cell[]): { order: DateOrder; sure: boolean; numeric: boolean } {
  let dayFirst = false;
  let monthFirst = false;
  let numeric = false;
  for (const c of cells) {
    if (typeof c !== 'string') continue;
    const m = NUMERIC.exec(cellText(c));
    if (!m) continue;
    numeric = true;
    if (+m[1] > 12 && +m[2] <= 12) dayFirst = true;
    if (+m[2] > 12 && +m[1] <= 12) monthFirst = true;
  }
  if (monthFirst && !dayFirst) return { order: 'mdy', sure: true, numeric };
  return { order: 'dmy', sure: dayFirst && !monthFirst, numeric };
}

// ── Money ───────────────────────────────────────────────────────────────────

export interface Money {
  /** Rupees; below zero for a minus. */
  value: number;
  mark: 'CR' | 'DR' | null;
}

const NUMBER = /^(?:\d{1,3}(?:,\d{2,3})+|\d+)(?:\.\d+)?$|^\.\d+$/;
const CURRENCY = /^(?:₹|rs\.?|inr)\s*/i;

/**
 * An amount as a cell holds it: a number, or text such as "1,23,456.78",
 * "₹ 500", "INR 500.00", "(500.00)" or "500.00-" for a minus, "500.00 Dr",
 * "500.00(Cr)", "Cr 500". Null for an empty cell, a dash, or anything else.
 */
export function readAmount(c: Cell): Money | null {
  if (typeof c === 'number') return Number.isFinite(c) ? { value: c, mark: null } : null;
  if (typeof c !== 'string') return null;
  let s = cellText(c);
  if (!s) return null;
  let mark: Money['mark'] = null;
  const after = /\s*\(?\s*(cr|dr)\.?\s*\)?$/i.exec(s);
  const before = /^(cr|dr)\.?\s+/i.exec(s);
  if (after && after.index > 0) { mark = after[1].toUpperCase() as 'CR' | 'DR'; s = s.slice(0, after.index).trim(); }
  else if (before) { mark = before[1].toUpperCase() as 'CR' | 'DR'; s = s.slice(before[0].length).trim(); }
  let negative = false;
  s = s.replace(CURRENCY, '');
  if (/^\(.*\)$/.test(s)) { negative = true; s = s.slice(1, -1).trim(); }
  if (s.startsWith('-')) { negative = !negative; s = s.slice(1).trim(); }
  else if (s.startsWith('+')) s = s.slice(1).trim();
  if (s.endsWith('-')) { negative = !negative; s = s.slice(0, -1).trim(); }
  s = s.replace(CURRENCY, '');
  if (!NUMBER.test(s)) return null;
  const value = Number(s.replace(/,/g, ''));
  if (!Number.isFinite(value)) return null;
  return { value: negative ? -value : value, mark };
}

/** A balance with its mark: Dr means overdrawn. */
const balanceOf = (m: Money): number => (m.mark === 'DR' ? -Math.abs(m.value) : m.mark === 'CR' ? Math.abs(m.value) : m.value);

/** The first amount in a row after a column, as a balance. */
const amountAfter = (row: readonly Cell[], from: number): number | undefined => {
  for (let k = from + 1; k < row.length; k++) {
    const m = readAmount(row[k]);
    if (m) return balanceOf(m);
  }
  return undefined;
};

/** A Dr/Cr cell's direction: out for Dr, Debit, D, Withdrawal; in for Cr, Credit, C, Deposit. */
export function readDirection(c: Cell): 'out' | 'in' | null {
  const s = cellText(c).toLowerCase().replace(/[^a-z]/g, '');
  if (/^(dr|d|debit|debited|withdrawal|withdrawn|wdl)$/.test(s)) return 'out';
  if (/^(cr|c|credit|credited|deposit|deposited|dep)$/.test(s)) return 'in';
  return null;
}

/** A cell that says "nothing here": empty, a dash, nil. */
const blankish = (c: Cell): boolean => /^(|[-–—]+|nil|n[./]?a\.?|null)$/i.test(cellText(c));

// ── Reading a statement with a layout ───────────────────────────────────────

/** A statement row read with a layout. */
export interface ReadRow {
  /** The row's place in the sheet: 0 is row 1. */
  line: number;
  date: string;
  narration: string;
  ref?: string;
  /** Rupees, above zero. */
  amount: number;
  type: 'INCOME' | 'EXPENSE';
  /** The balance after the row, when the statement gives one. */
  balance?: number;
}

/** A row with money on it that couldn't be read: no date, no direction, both sides filled, or an amount that isn't one. */
export interface UnreadableRow {
  line: number;
  why: 'date' | 'direction' | 'both' | 'amount';
}

export type ProofStatus = 'proved' | 'confirm' | 'broken' | 'empty';

/** The first row whose balance doesn't follow from the one before, in rupees. */
export interface ProofBreak {
  line: number;
  date: string;
  narration: string;
  /** The balance before the row. */
  before: number;
  /** The row's amount, minus for money out. */
  change: number;
  /** What the row's balance should be. */
  expected: number;
  /** What the statement says it is. */
  printed: number;
}

export interface Proof {
  /**
   * 'proved': every balance follows from the one before (and the closing
   * printed apart from the rows agrees), or, with no balance column, the
   * printed opening and closing balances agree with the rows; either way
   * with every row with money on it read; 'confirm': no balances to check,
   * so the totals are for the person to confirm; 'broken': they don't
   * agree, or rows couldn't be read; 'empty': no rows read.
   */
  status: ProofStatus;
  /** What it was checked against: each row's balance, balances printed apart from the rows, or nothing. */
  basis: 'balances' | 'printed' | 'none';
  count: number;
  /** Rows with money on them that couldn't be read (StatementRead.unreadable). */
  unread: number;
  inCount: number;
  outCount: number;
  moneyIn: number;
  moneyOut: number;
  from: string | null;
  to: string | null;
  /** Oldest row first in the file, or newest first. */
  order: 'oldest' | 'newest';
  /** The statement's opening and closing balances, as far as they're known. */
  opening: number | null;
  closing: number | null;
  /** Balances printed apart from the rows: "Opening balance" and "Closing balance" rows, or a summary. */
  printed: { opening: number | null; closing: number | null };
  breaks: ProofBreak | null;
  /** The rows' closing minus the printed closing (0 when they agree); null when there's nothing to compare. */
  closingOff: number | null;
}

export interface StatementRead {
  rows: ReadRow[];
  unreadable: UnreadableRow[];
  proof: Proof;
}

/** Text compared as words: lower case, letters and digits, single spaces. */
const words = (s: string): string => s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** Rows that say a balance, not a transaction: "Opening balance", "B/F", "Closing balance as on …". */
const OPENING_ROW = /^(opening bal(ance)?|op bal|balance b ?f|balance brought forward|brought forward)\b|^b ?f$/;
const CLOSING_ROW = /^(closing bal(ance)?|cl bal|clg bal(ance)?|balance c ?f|balance carried forward|carried forward)\b|^c ?f$/;
/** Rows without a date that are totals, not transactions printed once a day. */
const TOTAL_ROW = /^((grand|page|sub) ?)?totals?\b|^summary\b/;

type RowMoney =
  | { kind: 'none' }
  | { kind: 'bad'; why: UnreadableRow['why'] }
  | { kind: 'ok'; paise: number; type: 'INCOME' | 'EXPENSE' };

function moneyOf(row: readonly Cell[], layout: BankLayout): RowMoney {
  const c = layout.columns;
  const junk = (k: number | undefined) => k !== undefined && !readAmount(row[k]) && !blankish(row[k]);
  if (layout.amounts === 'split') {
    const out = c.out === undefined ? null : readAmount(row[c.out]);
    const inn = c.in === undefined ? null : readAmount(row[c.in]);
    const o = out ? Math.abs(paise(out.value)) : 0;
    const n = inn ? Math.abs(paise(inn.value)) : 0;
    if (o > 0 && n > 0) return { kind: 'bad', why: 'both' };
    if (o > 0) return { kind: 'ok', paise: o, type: 'EXPENSE' };
    if (n > 0) return { kind: 'ok', paise: n, type: 'INCOME' };
    return junk(c.out) || junk(c.in) ? { kind: 'bad', why: 'amount' } : { kind: 'none' };
  }
  const a = c.amount === undefined ? null : readAmount(row[c.amount]);
  if (!a) return junk(c.amount) ? { kind: 'bad', why: 'amount' } : { kind: 'none' };
  const p = paise(a.value);
  if (p === 0) return { kind: 'none' };
  if (layout.amounts === 'signed') {
    const out = a.mark ? a.mark === 'DR' : p < 0;
    return { kind: 'ok', paise: Math.abs(p), type: out ? 'EXPENSE' : 'INCOME' };
  }
  const dir = (c.drcr !== undefined ? readDirection(row[c.drcr]) : null)
    ?? (a.mark === 'DR' ? 'out' : a.mark === 'CR' ? 'in' : null);
  if (!dir) return { kind: 'bad', why: 'direction' };
  return { kind: 'ok', paise: Math.abs(p), type: dir === 'out' ? 'EXPENSE' : 'INCOME' };
}

interface Chain { ok: boolean; breaks: ProofBreak | null; opening: number | null; closing: number | null }

/**
 * Walks rows in date order: every printed balance must equal the last one
 * plus the rows since, to the paisa. Rows without a balance are carried to
 * the next one that has it. `lead` is a balance printed before the rows.
 * Opening and closing in paise.
 */
function chainOf(list: readonly ReadRow[], lead: number | null): Chain {
  let known = lead;
  let since = 0;
  let opening = lead;
  for (const r of list) {
    const change = r.type === 'INCOME' ? paise(r.amount) : -paise(r.amount);
    if (r.balance === undefined) { since += change; continue; }
    const printed = paise(r.balance);
    if (known === null) {
      opening = printed - since - change;
    } else if (known + since + change !== printed) {
      return {
        ok: false, opening, closing: null,
        breaks: {
          line: r.line, date: r.date, narration: r.narration.slice(0, 80),
          before: (known + since) / 100, change: change / 100, expected: (known + since + change) / 100, printed: printed / 100,
        },
      };
    }
    known = printed;
    since = 0;
  }
  return { ok: true, breaks: null, opening, closing: known === null ? null : known + since };
}

const OPENING_LABEL = /^(opening bal(ance)?|op bal|balance b ?f|b ?f balance|brought forward|balance brought forward)\b/;
const CLOSING_LABEL = /^(closing bal(ance)?|clg bal(ance)?|cl bal|balance c ?f|c ?f balance|carried forward|balance carried forward)\b/;

/**
 * Balances printed apart from the table: a label ("Opening Balance",
 * "Closing Bal") with the amount to its right or just below it, in the rows
 * above the table or after it.
 */
export function printedBalances(grid: Grid, header: number, lastLine: number): { opening: number | null; closing: number | null } {
  const found: { opening: number | null; closing: number | null } = { opening: null, closing: null };
  const lines = [
    ...Array.from({ length: Math.max(0, header) }, (_, i) => i),
    ...Array.from({ length: Math.max(0, Math.min(grid.length, lastLine + 61) - (lastLine + 1)) }, (_, i) => lastLine + 1 + i),
  ];
  const amountNear = (i: number, j: number): number | null => {
    const row = grid[i] ?? [];
    for (let k = j + 1; k < row.length; k++) {
      const m = readAmount(row[k]);
      if (m) return balanceOf(m);
      if (headingKey(row[k])) break; // another label first
    }
    for (let d = 1; d <= 2; d++) {
      const m = readAmount(grid[i + d]?.[j]);
      if (m) return balanceOf(m);
    }
    return null;
  };
  for (const i of lines) {
    const row = grid[i] ?? [];
    for (let j = 0; j < row.length; j++) {
      const key = headingKey(row[j]);
      if (!key) continue;
      if (found.opening === null && OPENING_LABEL.test(key)) found.opening = amountNear(i, j);
      else if (found.closing === null && CLOSING_LABEL.test(key)) found.closing = amountNear(i, j);
    }
  }
  return found;
}

/**
 * Every row below the heading row, read with a layout, and the proof. Rows
 * the layout can't use are skipped: blank rows, the heading row repeated at
 * page breaks, totals. A row with a description and nothing else carries
 * the row above's description on; a row with money and an empty date is on
 * the row above's day, as statements that print each day once write them.
 */
export function readStatement(grid: Grid, header: number, layout: BankLayout): StatementRead {
  const c = layout.columns;
  const signature = headingSignature(grid[header]);
  const rows: ReadRow[] = [];
  const unreadable: UnreadableRow[] = [];
  // Balances printed on rows of their own: labelled ones ("Opening balance",
  // "Closing balance"), and unlabelled ones before every transaction or after
  // the last, in file order.
  const marks: BalanceMarks = { opening: null, closing: null, before: null, after: null };
  let lastLine = header;
  let previous: ReadRow | null = null; // the row just above, for carried descriptions and days

  for (let i = header + 1; i < grid.length; i++) {
    const row = grid[i] ?? [];
    if (row.every(x => cellText(x) === '')) { previous = null; continue; }
    if (signature && headingSignature(row) === signature) { previous = null; continue; }
    const narration = [c.narration, c.narration2]
      .filter((k): k is number => k !== undefined)
      .map(k => cellText(row[k]))
      .filter(Boolean)
      .join(' ');
    const label = words(narration);
    const dateCell = row[c.date];
    let date = readDay(dateCell, layout.dates);
    const money = moneyOf(row, layout);
    const bal = c.balance === undefined ? null : readAmount(row[c.balance]);
    const balance = bal ? balanceOf(bal) : undefined;
    const signedMoney = money.kind === 'ok' ? (money.type === 'INCOME' ? money.paise : -money.paise) / 100 : undefined;

    // "Opening balance" and "Closing balance" rows say a balance; no money
    // moves. Without a balance column, the figure is the first one after the label.
    if (OPENING_ROW.test(label) || CLOSING_ROW.test(label)) {
      const value = balance ?? signedMoney ?? amountAfter(row, Math.max(c.narration, c.narration2 ?? -1));
      if (value !== undefined) {
        if (OPENING_ROW.test(label)) { if (marks.opening === null) marks.opening = value; }
        else marks.closing = value;
      }
      previous = null;
      continue;
    }

    if (!date) {
      const emptyDate = blankish(dateCell);
      if (money.kind === 'none') {
        if (balance !== undefined && !narration) {
          if (rows.length === 0) marks.before = balance; else marks.after = balance;
        } else if (narration && emptyDate && balance === undefined && previous) {
          // The description carried on to the next line.
          previous.narration = `${previous.narration} ${narration}`.trim();
        }
        continue;
      }
      if (TOTAL_ROW.test(label) || TOTAL_ROW.test(words(cellText(dateCell)))) { previous = null; continue; }
      if (emptyDate && previous) date = previous.date;
      else {
        if (rows.length > 0 || money.kind === 'ok') unreadable.push({ line: i, why: 'date' });
        previous = null;
        continue;
      }
    }

    if (money.kind === 'none') {
      // A dated row that only says a balance (some banks print one a day).
      if (balance !== undefined && !narration) { if (rows.length === 0) marks.before = balance; else marks.after = balance; }
      previous = null;
      continue;
    }
    if (money.kind === 'bad') { unreadable.push({ line: i, why: money.why }); previous = null; continue; }

    const ref = c.ref === undefined ? '' : cellText(row[c.ref]);
    const read: ReadRow = {
      line: i, date, narration, amount: money.paise / 100, type: money.type,
      ...(ref && !blankish(ref) ? { ref } : {}),
      ...(balance !== undefined ? { balance } : {}),
    };
    rows.push(read);
    previous = read;
    lastLine = i;
    marks.after = null; // a balance between transactions is neither end's
  }

  return { rows, unreadable, proof: prove(rows, unreadable.length, marks, printedBalances(grid, header, lastLine)) };
}

/** Balances on rows of their own (readStatement). */
interface BalanceMarks {
  opening: number | null;
  closing: number | null;
  /** Unlabelled, before every transaction in the file; after the last one. */
  before: number | null;
  after: number | null;
}

function prove(
  rows: readonly ReadRow[],
  unread: number,
  marks: BalanceMarks,
  labels: { opening: number | null; closing: number | null },
): Proof {
  let inCount = 0, outCount = 0, inPaise = 0, outPaise = 0;
  let from: string | null = null, to: string | null = null;
  for (const r of rows) {
    if (r.type === 'INCOME') { inCount++; inPaise += paise(r.amount); } else { outCount++; outPaise += paise(r.amount); }
    if (from === null || r.date < from) from = r.date;
    if (to === null || r.date > to) to = r.date;
  }
  const base = {
    count: rows.length, unread, inCount, outCount, moneyIn: inPaise / 100, moneyOut: outPaise / 100, from, to,
  };
  const ascending = rows.length < 2 || rows[0].date <= rows[rows.length - 1].date;
  const toPaise = (n: number | null) => (n === null ? null : paise(n));
  // The balances at either end, read oldest first or newest first.
  const ends = (newest: boolean) => ({
    opening: marks.opening ?? (newest ? marks.after : marks.before),
    closing: marks.closing ?? (newest ? marks.before : marks.after),
  });

  if (rows.length === 0) {
    return {
      ...base, status: 'empty', basis: 'none', order: 'oldest', opening: null, closing: null,
      printed: { opening: ends(false).opening ?? labels.opening, closing: ends(false).closing ?? labels.closing }, breaks: null, closingOff: null,
    };
  }

  if (rows.some(r => r.balance !== undefined)) {
    // Oldest first or newest first: whichever way the balances follow; the dates decide when both or neither do.
    const forward = chainOf(rows, toPaise(ends(false).opening));
    const backward = chainOf([...rows].reverse(), toPaise(ends(true).opening));
    const newest = forward.ok !== backward.ok ? backward.ok : !ascending;
    const chain = newest ? backward : forward;
    const printed = {
      opening: ends(newest).opening ?? labels.opening,
      closing: ends(newest).closing ?? labels.closing,
    };
    const closingOff = chain.ok && chain.closing !== null && printed.closing !== null
      ? (chain.closing - paise(printed.closing)) / 100
      : null;
    return {
      ...base,
      status: chain.ok && (closingOff === null || closingOff === 0) && unread === 0 ? 'proved' : 'broken',
      basis: 'balances',
      order: newest ? 'newest' : 'oldest',
      opening: chain.opening === null ? null : chain.opening / 100,
      closing: chain.closing === null ? null : chain.closing / 100,
      printed,
      breaks: chain.breaks,
      closingOff,
    };
  }

  const printed = {
    opening: ends(!ascending).opening ?? labels.opening,
    closing: ends(!ascending).closing ?? labels.closing,
  };
  if (printed.opening !== null && printed.closing !== null) {
    const off = (paise(printed.opening) + inPaise - outPaise - paise(printed.closing)) / 100;
    return {
      ...base, status: off === 0 && unread === 0 ? 'proved' : 'broken', basis: 'printed', order: ascending ? 'oldest' : 'newest',
      opening: printed.opening, closing: printed.closing, printed, breaks: null, closingOff: off,
    };
  }
  return {
    ...base, status: 'confirm', basis: 'none', order: ascending ? 'oldest' : 'newest',
    opening: printed.opening, closing: printed.closing, printed, breaks: null, closingOff: null,
  };
}

/** The rows as the import takes them (statementImport.toTransactions), named and filed like the built-in readers' rows. */
export function toStatementRows(rows: readonly ReadRow[]): StatementRow[] {
  return rows.map(r => {
    const clean = cleanNarration(r.narration);
    return {
      date: r.date,
      merchant: (clean || 'Unknown').substring(0, 100),
      amount: r.amount,
      type: r.type,
      category: categorizeNarration(clean, r.type === 'INCOME' ? 'income' : 'expense'),
      note: r.ref ? `${clean} (Ref ${cleanNarration(r.ref)})` : clean,
    };
  });
}

// ── Guessing, so most people only confirm ───────────────────────────────────

const isWords = (c: Cell): boolean =>
  typeof c === 'string' && /\p{L}/u.test(c) && readDay(c, 'dmy') === null && readAmount(c) === null;

/**
 * The likely heading row: the first with three or more words that has a
 * row of dates and money right under it, a date under one of its words.
 * Failing that, the wordiest row near the top.
 */
export function guessHeader(grid: Grid): number {
  let fallback = 0;
  let most = 0;
  for (let i = 0; i < Math.min(SEARCH_ROWS, grid.length); i++) {
    const row = grid[i] ?? [];
    const words = row.filter(isWords).length;
    if (words < 3) continue;
    let j = i + 1;
    while (j < grid.length && (grid[j] ?? []).every(x => cellText(x) === '')) j++;
    const below = grid[j] ?? [];
    const dated = below.some((x, k) => readDay(x, 'dmy') !== null && isWords(row[k]));
    const money = below.some(x => (readAmount(x)?.value ?? 0) !== 0);
    if (dated && money) return i;
    if (words > most) { most = words; fallback = i; }
  }
  return fallback;
}

/** A layout being chosen: columns not picked yet are missing. */
export interface LayoutDraft {
  columns: Partial<ColumnMap>;
  dates: DateOrder;
  amounts: AmountMode;
}

/** The cells under the heading row in one column (for guessing and samples). */
export const columnCells = (grid: Grid, header: number, col: number, max = 400): Cell[] =>
  grid.slice(header + 1, header + 1 + max).map(r => r?.[col]);

/** Columns guessed from the heading row's words, how money's written, and the date order. */
export function guessLayout(grid: Grid, header: number): LayoutDraft & { datesSure: boolean } {
  const keys = (grid[header] ?? []).map(headingKey);
  const taken = new Set<number>();
  const find = (test: RegExp, not?: RegExp): number | undefined => {
    const at = keys.findIndex((k, i) => k && !taken.has(i) && test.test(k) && !(not && not.test(k)));
    if (at === -1) return undefined;
    taken.add(at);
    return at;
  };
  const columns: Partial<ColumnMap> = {};
  columns.drcr = find(/^(dr cr|cr dr|d c|c d|debit credit|credit debit|type|txn type|transaction type|tran type|dr cr indicator|cr dr indicator)$/);
  columns.date = find(/^((txn|transaction|tran|trans|posting|post|book|booking) )?(date|dt)$/)
    ?? find(/\bdate\b|\bdt\b/, /value/) ?? find(/value (date|dt)/);
  columns.balance = find(/balance|\bbal\b/);
  columns.narration = find(/narration|particulars|description|details|remarks|\bdesc\b|transaction info/);
  columns.out = find(/withdrawal|withdrawals|\bdebits?\b|^dr( amount| amt)?$|money out|paid out|^out$/);
  columns.in = find(/deposits?|\bcredits?\b|^cr( amount| amt)?$|money in|paid in|^in$/);
  columns.amount = find(/amount|\bamt\b/);
  columns.ref = find(/chq|cheque|\bref\b|reference|utr|instrument/);
  for (const k of COLUMN_KEYS) if (columns[k] === undefined) delete columns[k];

  let amounts: AmountMode;
  if (columns.out !== undefined && columns.in !== undefined) {
    amounts = 'split';
    delete columns.amount;
    delete columns.drcr;
  } else {
    // One money column: what's left of out/in is the amount.
    if (columns.amount === undefined) columns.amount = columns.out ?? columns.in;
    delete columns.out;
    delete columns.in;
    const cells = columns.amount === undefined ? [] : columnCells(grid, header, columns.amount);
    const marked = cells.some(x => readAmount(x)?.mark);
    const negative = cells.some(x => (readAmount(x)?.value ?? 0) < 0);
    amounts = columns.drcr !== undefined || (marked && !negative) ? 'drcr' : 'signed';
    if (amounts === 'signed') delete columns.drcr;
  }
  const order = columns.date === undefined ? { order: 'dmy' as const, sure: false } : guessDateOrder(columnCells(grid, header, columns.date));
  return { columns, amounts, dates: order.order, datesSure: order.sure };
}

/**
 * A draft as a usable layout: Date and a description, the money columns the
 * mode needs, and no column used twice. Null until then.
 */
export function completeLayout(d: LayoutDraft): BankLayout | null {
  const c = d.columns;
  if (c.date === undefined || c.narration === undefined) return null;
  const columns: ColumnMap = { date: c.date, narration: c.narration };
  if (c.narration2 !== undefined) columns.narration2 = c.narration2;
  if (d.amounts === 'split') {
    if (c.out === undefined || c.in === undefined) return null;
    columns.out = c.out;
    columns.in = c.in;
  } else {
    if (c.amount === undefined) return null;
    columns.amount = c.amount;
    if (d.amounts === 'drcr' && c.drcr !== undefined) columns.drcr = c.drcr;
  }
  if (c.balance !== undefined) columns.balance = c.balance;
  if (c.ref !== undefined) columns.ref = c.ref;
  const used = Object.values(columns);
  if (new Set(used).size !== used.length) return null;
  if (used.some(v => !Number.isInteger(v) || v < 0 || v >= BANK_PROFILE_LIMITS.columns)) return null;
  return { columns, dates: d.dates, amounts: d.amounts };
}

/** Which roles share a column, for saying so. */
export function sharedColumns(d: LayoutDraft): ColumnKey[] {
  const c = d.columns;
  const live: ColumnKey[] = ['date', 'narration', 'narration2', ...(d.amounts === 'split' ? ['out', 'in'] as const : d.amounts === 'drcr' ? ['amount', 'drcr'] as const : ['amount'] as const), 'balance', 'ref'];
  const seen = new Map<number, ColumnKey>();
  const out = new Set<ColumnKey>();
  for (const k of live) {
    const v = c[k];
    if (v === undefined) continue;
    const first = seen.get(v);
    if (first) { out.add(first); out.add(k); } else seen.set(v, k);
  }
  return [...out];
}

// ── Which bank, which account ───────────────────────────────────────────────

/**
 * Banks by the first four letters of their IFSC. Names on accounts.ts BANKS
 * are written the same way, so a statement and an account added by hand
 * are one account.
 */
export const IFSC_BANKS: Readonly<Record<string, string>> = {
  HDFC: 'HDFC Bank', SBIN: 'State Bank of India', IDFB: 'IDFC FIRST Bank', KKBK: 'Kotak Mahindra Bank',
  UBIN: 'Union Bank of India', SRCB: 'Saraswat Co-operative Bank', ESFB: 'Equitas Small Finance Bank',
  ICIC: 'ICICI Bank', UTIB: 'Axis Bank', BARB: 'Bank of Baroda', PUNB: 'Punjab National Bank', CNRB: 'Canara Bank',
  BKID: 'Bank of India', INDB: 'IndusInd Bank', YESB: 'Yes Bank', FDRL: 'Federal Bank', AUBL: 'AU Small Finance Bank',
  IBKL: 'IDBI Bank', IDIB: 'Indian Bank', CBIN: 'Central Bank of India', MAHB: 'Bank of Maharashtra', RATN: 'RBL Bank',
  AIRP: 'Airtel Payments Bank', IPOS: 'India Post Payments Bank',
  UCBA: 'UCO Bank', IOBA: 'Indian Overseas Bank', PSIB: 'Punjab & Sind Bank', KARB: 'Karnataka Bank',
  SIBL: 'South Indian Bank', KVBL: 'Karur Vysya Bank', CIUB: 'City Union Bank', TMBL: 'Tamilnad Mercantile Bank',
  JAKA: 'J&K Bank', CSBK: 'CSB Bank', DLXB: 'Dhanlaxmi Bank', DBSS: 'DBS Bank India', SCBL: 'Standard Chartered',
  HSBC: 'HSBC', CITI: 'Citibank', BDBL: 'Bandhan Bank', UJVN: 'Ujjivan Small Finance Bank', JSFB: 'Jana Small Finance Bank',
  ESMF: 'ESAF Small Finance Bank', SURY: 'Suryoday Small Finance Bank', UTKS: 'Utkarsh Small Finance Bank',
  FINO: 'Fino Payments Bank', PYTM: 'Paytm Payments Bank', TJSB: 'TJSB Sahakari Bank', SVCB: 'SVC Co-operative Bank',
  COSB: 'Cosmos Co-operative Bank', NKGS: 'NKGSB Co-operative Bank', DEUT: 'Deutsche Bank',
};

/** Banks by name, longest first, so "State Bank of India" wins over "Bank of India". */
const BANK_NAMES = [...new Set(Object.values(IFSC_BANKS))]
  .sort((a, b) => b.length - a.length)
  .map(name => ({ name, re: new RegExp(`\\b${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+')}\\b`, 'i') }));

/** The bank a statement's text names: its IFSC first, then its name. */
export function bankFromText(text: string): string | null {
  for (const m of text.toUpperCase().matchAll(/\b([A-Z]{4})0[A-Z0-9]{6}\b/g)) {
    const bank = IFSC_BANKS[m[1]];
    if (bank) return bank;
  }
  for (const { name, re } of BANK_NAMES) if (re.test(text)) return name;
  return null;
}

/** What the rows above the heading say about the statement: its bank and its account's last four digits. */
export function statementFacts(grid: Grid, header: number): { bank: string | null; last4: string | null } {
  const text = grid.slice(0, Math.max(0, header)).map(r => (r ?? []).map(cellText).filter(Boolean).join(' ')).join(' \n ');
  return { bank: bankFromText(text), last4: accountLast4(text) };
}

// ── Saved set-ups ───────────────────────────────────────────────────────────

/** A name as saved: single spaces, trimmed, at most 40 characters; '' for none. */
export const cleanProfileName = (s: unknown): string =>
  typeof s === 'string' ? s.replace(/\s+/g, ' ').trim().slice(0, BANK_PROFILE_LIMITS.name).trim() : '';

const isColumn = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < BANK_PROFILE_LIMITS.columns;

/** A saved set-up read back; anything malformed is null. */
export function asBankProfile(id: string, raw: unknown): BankProfile | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const x = raw as Record<string, unknown>;
  const name = cleanProfileName(x.name);
  const bank = cleanProfileName(x.bank);
  if (!id || !name || !bank) return null;
  if (typeof x.signature !== 'string' || !x.signature || x.signature.length > BANK_PROFILE_LIMITS.signature) return null;
  if (x.dates !== 'dmy' && x.dates !== 'mdy') return null;
  if (x.amounts !== 'split' && x.amounts !== 'drcr' && x.amounts !== 'signed') return null;
  if (typeof x.createdAt !== 'string' || typeof x.updatedAt !== 'string') return null;
  const raws = x.columns;
  if (!raws || typeof raws !== 'object' || Array.isArray(raws)) return null;
  const draft: Partial<ColumnMap> = {};
  for (const [k, v] of Object.entries(raws as Record<string, unknown>)) {
    if (!(COLUMN_KEYS as readonly string[]).includes(k) || !isColumn(v)) return null;
    draft[k as ColumnKey] = v;
  }
  const layout = completeLayout({ columns: draft, dates: x.dates, amounts: x.amounts });
  if (!layout) return null;
  // Columns the mode doesn't use mean it was written by something else.
  if (Object.keys(layout.columns).length !== Object.keys(draft).length) return null;
  return { id, name, bank, signature: x.signature, ...layout, createdAt: x.createdAt, updatedAt: x.updatedAt };
}

/** A set-up as it's saved (firestore.rules checks this shape). */
export function profileDoc(p: Omit<BankProfile, 'id'>): Record<string, unknown> {
  const columns: Record<string, number> = {};
  for (const k of COLUMN_KEYS) if (p.columns[k] !== undefined) columns[k] = p.columns[k]!;
  return {
    v: 1,
    name: cleanProfileName(p.name),
    bank: cleanProfileName(p.bank),
    signature: p.signature,
    columns,
    dates: p.dates,
    amounts: p.amounts,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
  };
}
