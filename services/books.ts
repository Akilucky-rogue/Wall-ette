/**
 * Books (from 1.13.0; docs: "Plan Shared, profiles and money terms" §4): a
 * business's or an HUF's year, April to March, from its own entries, as a
 * small business's accounts would put it, on a cash basis.
 *
 *   Profit and loss  receipts (sales, fees, other receipts), other income
 *                    (interest, dividends, rent), less expenses by category
 *                    net of refunds: profit or loss. GST, TDS and income tax
 *                    paid stay out (taxes below), as do the owner's money,
 *                    investments, loans and moves between its own accounts.
 *   Cash flow        operating (the profit less taxes paid), investing
 *                    (investments bought and sold), financing (capital
 *                    introduced, drawings, money borrowed and repaid), and
 *                    other money moved: what the accounts' balance changed by
 *   Taxes paid       GST, TDS and income tax
 *
 * An HUF's is the same year as income and outgoings (no "profit"), with its
 * tax pack (services/taxPack.ts) beside it.
 *
 * Amounts in paise. No React or Firebase imports: scripts/check-books.mjs
 * runs it in Node.
 */
import { TransactionType, type Transaction } from '../types';
import type { InsidePairs } from './cashflow';
import { natureIn } from './sharedCopy';
import { NATURE_NAMES, type Nature, type ShareEntry } from './shareTypes';
import type { FlowInfo } from './spend';

/** One entry as the books read it. */
export interface BookEntry {
  id: string;
  d: string;
  /** Payee as shown, for the CSV. */
  p: string;
  c: string;
  n: Nature;
  /** Paise. */
  a: number;
  t: 'i' | 'o';
  /** The other half of a move between two of the wallet's own accounts (or to Cash, or sent back), if it is one. */
  other?: string;
  /** In Cash (for presumptive income's cash receipts). */
  cash?: boolean;
}

/** The wallet's entries as the books read them (from its `ledger`). */
export function bookEntries(i: {
  entries: readonly Transaction[];
  flowOf: (t: Transaction) => FlowInfo;
  pairs: InsidePairs;
  business: boolean;
  payee: (t: Transaction) => string;
  /** Whether an entry is in Cash. */
  isCash?: (t: Transaction) => boolean;
}): BookEntry[] {
  return i.entries.map(t => {
    const e: BookEntry = {
      id: t.id,
      d: typeof t.date === 'string' ? t.date.slice(0, 10) : '',
      p: i.payee(t),
      c: (t.category || 'Uncategorized').trim() || 'Uncategorized',
      n: natureIn(t, i.flowOf(t), i.pairs, i.business),
      a: Math.round(t.amount * 100),
      t: t.type === TransactionType.INCOME ? 'i' : 'o',
    };
    const other = i.pairs.other.get(t.id);
    if (other !== undefined) e.other = other;
    if (i.isCash?.(t)) e.cash = true;
    return e;
  });
}

/**
 * A Shared copy's entries as the books read them (services/sharedCopy.ts):
 * the same day, payee, category, nature and amount, the other half of a move
 * between two of the accounts shared, and whether it's in Cash.
 */
export const sharedBookEntries = (entries: readonly ShareEntry[]): BookEntry[] =>
  entries.map(e => {
    const b: BookEntry = { id: e.id, d: e.d, p: e.p, c: e.c, n: e.n, a: e.a, t: e.t };
    if (e.o !== undefined) b.other = e.o;
    if (e.k === 'cash') b.cash = true;
    return b;
  });

// ── The year ────────────────────────────────────────────────────────────────

const monthIndex = (m: string): number => Number(m.slice(0, 4)) * 12 + Number(m.slice(5, 7)) - 1;
const monthOf = (i: number): string => `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`;
/** The financial year a month (YYYY-MM) falls in, by its first month: 2027-02 → 2026-04. */
export const fyOfMonth = (month: string): string => {
  const i = monthIndex(month);
  return `${Math.floor(i / 12) - (i % 12 < 3 ? 1 : 0)}-04`;
};
/** "FY 2026–27". */
export const fyName = (fy: string): string => `FY ${fy.slice(0, 4)}–${String(Number(fy.slice(0, 4)) + 1).slice(2)}`;

/** The years the entries fall in, newest first. */
export const bookYears = (entries: readonly Pick<BookEntry, 'd'>[]): string[] =>
  [...new Set(entries.filter(e => /^\d{4}-\d{2}/.test(e.d)).map(e => fyOfMonth(e.d.slice(0, 7))))].sort().reverse();

/**
 * Receipts that are other income, not the business's own: interest,
 * dividends, rent. By the names before 1.15 and as 1.15's fields.
 */
const OTHER_INCOME: ReadonlySet<string> = new Set([
  'Interest Income', 'Dividend', 'Investment Returns', 'Rental Income',
  'Savings Bank Interest', 'FD Interest', 'Bond Interest', 'Loan Interest Received', 'Interest on Refund', 'Dividends',
  'Fund Distributions (IDCW)', 'Residential Rent Received', 'Commercial Rent Received', 'Other Rent Received',
]);
/** Taxes paid: not expenses of the year's work. */
export const TAX_CATEGORIES: ReadonlySet<string> = new Set(['GST paid', 'TDS paid', 'Income tax', 'GST Paid', 'TDS Deposited', 'Income Tax Paid', 'Property Tax Paid']);
/** Entries no one has sorted (1.15's "To review", and the names before it). */
const UNSORTED: ReadonlySet<string> = new Set(['To review', 'Transfer In', 'Transfer Out', 'Uncategorized', 'Other']);

export interface BookLine {
  /** The category, or a line's own name. */
  label: string;
  amount: number;
  count: number;
}

export interface YearBooks {
  fy: string;
  /** The months of the year with entries, first and last; null with none. */
  span: { from: string; to: string } | null;
  /** Whether the year is over (today is past its March). */
  closed: boolean;
  receipts: BookLine[];
  otherIncome: BookLine[];
  expenses: BookLine[];
  /** Refunds received, taken off the expenses. */
  refunds: number;
  taxes: BookLine[];
  totals: { receipts: number; otherIncome: number; expenses: number; taxes: number };
  /** Receipts that came into Cash (for presumptive income, services/presumptive.ts). */
  cashReceipts: number;
  /** Receipts and other income less expenses (net of refunds). */
  profit: number;
  cash: {
    operating: number;
    investing: { bought: number; sold: number };
    financing: { capital: number; drawings: number; borrowed: number; repaid: number };
    /** Family, friends, adjustments and other money moved. */
    other: { in: number; out: number };
    /** What the accounts' balance changed by over the year: every rupee in less every rupee out. */
    net: number;
  };
}

const add = (m: Map<string, BookLine>, label: string, a: number) => {
  const l = m.get(label);
  if (l) { l.amount += a; l.count++; } else m.set(label, { label, amount: a, count: 1 });
};
const lines = (m: Map<string, BookLine>): BookLine[] =>
  [...m.values()].filter(l => l.amount !== 0).sort((x, y) => y.amount - x.amount || x.label.localeCompare(y.label));
const sum = (ls: readonly BookLine[]): number => ls.reduce((s, l) => s + l.amount, 0);

/** One financial year's books (`fy`: its first month, YYYY-04), as of `today` (YYYY-MM-DD). */
export function yearBooks(entries: readonly BookEntry[], fy: string, today: string): YearBooks {
  const first = monthIndex(fy);
  const inYear = (d: string) => { const i = monthIndex(d.slice(0, 7)); return i >= first && i < first + 12; };
  const list = entries.filter(e => inYear(e.d));
  const ids = new Set(list.map(e => e.id));
  const receipts = new Map<string, BookLine>();
  const otherIncome = new Map<string, BookLine>();
  const expenses = new Map<string, BookLine>();
  const taxes = new Map<string, BookLine>();
  let refunds = 0;
  let cashReceipts = 0;
  const cash = {
    investing: { bought: 0, sold: 0 },
    financing: { capital: 0, drawings: 0, borrowed: 0, repaid: 0 },
    other: { in: 0, out: 0 },
  };
  let net = 0;
  let from = '', to = '';
  for (const e of list) {
    const m = e.d.slice(0, 7);
    if (!from || m < from) from = m;
    if (!to || m > to) to = m;
    const isIn = e.t === 'i';
    // A move between two of its own accounts, both in the year, changes nothing.
    if (e.other !== undefined && ids.has(e.other)) continue;
    net += isIn ? e.a : -e.a;
    switch (e.n) {
      case 'income':
        if (!isIn) break;
        if (OTHER_INCOME.has(e.c)) { add(otherIncome, e.c, e.a); break; }
        add(receipts, UNSORTED.has(e.c) ? 'Other receipts' : e.c, e.a);
        if (e.cash) cashReceipts += e.a;
        break;
      case 'refund':
        refunds += isIn ? e.a : -e.a;
        break;
      case 'spending':
        if (isIn) { refunds += e.a; break; }
        add(TAX_CATEGORIES.has(e.c) ? taxes : expenses, UNSORTED.has(e.c) ? 'Other expenses' : e.c, e.a);
        break;
      case 'owner':
        if (isIn) cash.financing.capital += e.a; else cash.financing.drawings += e.a;
        break;
      case 'investment':
        if (isIn) cash.investing.sold += e.a; else cash.investing.bought += e.a;
        break;
      case 'loan':
        if (isIn) cash.financing.borrowed += e.a; else cash.financing.repaid += e.a;
        break;
      default:
        if (isIn) cash.other.in += e.a; else cash.other.out += e.a;
    }
  }
  const r = lines(receipts), oi = lines(otherIncome), ex = lines(expenses), tx = lines(taxes);
  const totals = { receipts: sum(r), otherIncome: sum(oi), expenses: sum(ex) - refunds, taxes: sum(tx) };
  const profit = totals.receipts + totals.otherIncome - totals.expenses;
  return {
    fy,
    span: from ? { from, to } : null,
    closed: monthIndex(today.slice(0, 7)) >= first + 12,
    receipts: r,
    otherIncome: oi,
    expenses: ex,
    refunds,
    taxes: tx,
    totals,
    cashReceipts,
    profit,
    cash: { operating: profit - totals.taxes, ...cash, net },
  };
}

/** Which months a year's books cover, in words. */
export function spanText(b: Pick<YearBooks, 'fy' | 'span' | 'closed'>): string {
  const name = (m: string) => `${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;
  if (!b.span) return 'No entries in this year yet.';
  const last = monthOf(monthIndex(b.fy) + 11);
  if (b.span.from === b.fy && b.span.to === last) return `Entries from ${name(b.fy)} to ${name(last)}.`;
  return `Entries from ${name(b.span.from)} to ${name(b.span.to)}${b.closed ? '' : ', so far'}.`;
}

// ── As CSV ──────────────────────────────────────────────────────────────────

const csvCell = (s: string): string => `"${s.replace(/"/g, '""')}"`;
const csvSafe = (s: string): string => csvCell(/^[=+\-@\t\r]/.test(s) ? `'${s}` : s);
const rupees = (p: number): string => (p / 100).toFixed(2);
const NATURE_WORD: Partial<Record<Nature, string>> = NATURE_NAMES;

/**
 * The year's books as rows (section, line, amount), then every entry in it
 * with where it went. `extra`: more rows after the cash flow (a business's
 * presumptive income, services/presumptive.ts).
 */
export function booksCsv(b: YearBooks, entries: readonly BookEntry[], kind: 'business' | 'huf', extra: readonly (readonly [string, string, number])[] = []): { csv: string; rows: number } {
  const words = kind === 'business'
    ? { receipts: 'Receipts', expenses: 'Expenses', profit: b.profit >= 0 ? 'Profit' : 'Loss' }
    : { receipts: 'Income', expenses: 'Outgoings', profit: 'Left over' };
  const rows: string[][] = [];
  const line = (section: string, label: string, amount: number) => rows.push([section, label, rupees(amount)]);
  for (const l of b.receipts) line(words.receipts, l.label, l.amount);
  for (const l of b.otherIncome) line('Other income', l.label, l.amount);
  for (const l of b.expenses) line(words.expenses, l.label, l.amount);
  if (b.refunds) line(words.expenses, 'Less refunds', -b.refunds);
  if (kind === 'business') line(words.profit, words.profit, Math.abs(b.profit)); else line(words.profit, words.profit, b.profit);
  for (const l of b.taxes) line('Taxes paid', l.label, l.amount);
  line('Cash flow', 'Operating', b.cash.operating);
  line('Cash flow', 'Investments bought', -b.cash.investing.bought);
  line('Cash flow', 'Investments sold', b.cash.investing.sold);
  line('Cash flow', 'Capital introduced', b.cash.financing.capital);
  line('Cash flow', 'Drawings', -b.cash.financing.drawings);
  line('Cash flow', 'Borrowed', b.cash.financing.borrowed);
  line('Cash flow', 'Repaid', -b.cash.financing.repaid);
  line('Cash flow', 'Other money in', b.cash.other.in);
  line('Cash flow', 'Other money out', -b.cash.other.out);
  line('Cash flow', 'Net change', b.cash.net);
  for (const [section, label, amount] of extra) line(section, label, amount);
  const head = ['Section', 'Line', 'Amount (INR)'];
  const first = monthIndex(b.fy);
  const inYear = (d: string) => { const i = monthIndex(d.slice(0, 7)); return i >= first && i < first + 12; };
  const entryHead = ['Date', 'Payee', 'Category', 'Kind', 'Inflow (INR)', 'Outflow (INR)', 'Between own accounts'];
  const inIt = entries.filter(e => inYear(e.d));
  const ids = new Set(inIt.map(e => e.id));
  const entryRows = inIt.sort((x, y) => x.d.localeCompare(y.d) || x.id.localeCompare(y.id))
    .map(e => [e.d, csvSafe(e.p), csvSafe(e.c), NATURE_WORD[e.n] ?? e.n, e.t === 'i' ? rupees(e.a) : '', e.t === 'o' ? rupees(e.a) : '', e.other !== undefined && ids.has(e.other) ? 'yes' : ''].join(','));
  const csv = [
    head.map(csvCell).join(','),
    ...rows.map(r => [csvCell(r[0]), csvSafe(r[1]), r[2]].join(',')),
    '',
    entryHead.map(csvCell).join(','),
    ...entryRows,
  ].join('\n');
  return { csv, rows: rows.length + entryRows.length };
}
