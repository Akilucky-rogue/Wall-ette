// ═══════════════════════════════════════════════════════════════
// LEFT — what's left of a period's money, from the ledger (1.15.2)
// ═══════════════════════════════════════════════════════════════
//
// One sum behind every place that says what's left: Home's Left to spend and
// its page (services/leftToSpend.ts adds the period and the bills still to
// come), Vault › Budget and the printed Budget Report. Until 26 Dec 2026 Home
// added up entries and Budget took a month's spending from its income, so one
// wallet had two answers.
//
//   left = money in + what else came in − spent − moved
//          − bills still to come − the savings goal still to set aside
//
//   money in, spent   Cash Flow's lines 1 and 2: pay before tax is deducted, a
//                     card purchase on the day you swipe, your share of what a
//                     friend paid, refunds taken off
//   moved             what left without being spent: invested (less what was
//                     sold), repaid on loans, lent (less what came back), taken
//                     out by a business's owner, tax deducted before the money
//                     reached you, and payments awaiting a split or a sort
//   what else came in the same, the other way: more sold than invested, a loan
//                     to a friend paid back, a tax refund, money not sorted yet
//   left out          moves between your own accounts and Cash; money borrowed
//                     (it isn't pay), and repaying the same loan up to that;
//                     opening balances; what an employer pays back, both ways;
//                     a card's bill, whose purchases counted on their days; and
//                     paying a friend back for a share that counted already
//
// Added up over a period, that's the change in cash and bank, less what was
// borrowed and what's newly owed on cards and to friends:
// scripts/check-left-to-spend.mjs holds it to that on random wallets.
//
// No React or Firebase imports: the check scripts run it in Node.

import { monthRange, spendingLine, type ReportBook } from './reports';
import { FIELD_BY_CODE } from './fields';
import type { LedgerAccount } from './accounts';
import type { Posting } from './engine';

/** What money was that came or went without being income or spending. */
export type LeftKind = 'investment' | 'loan' | 'lent' | 'owner' | 'tax' | 'reversal' | 'pending' | 'unsorted';
type ByKind = Partial<Record<LeftKind, number>>;

/** A period's money, in rupees; every amount but `left` is as its line shows it (positive). */
export interface LeftSum {
  /** Cash Flow's Money in: income, before any tax was deducted. */
  moneyIn: number;
  /** What came in without being income, and what it was. */
  otherIn: number;
  otherInBy: ByKind;
  /** Cash Flow's Spending. */
  spent: number;
  /** What left without being spent, and what it was. */
  moved: number;
  movedBy: ByKind;
  billsTotal: number;
  toSetAside: number;
  left: number;
}

/** What came and went from the day `from` to the day `to`, both included. */
export type MoneyOf = Pick<LeftSum, 'moneyIn' | 'otherIn' | 'otherInBy' | 'spent' | 'moved' | 'movedBy'>;

const rupees = (paise: number): number => paise / 100;
const round2 = (n: number): number => Math.round(n * 100) / 100;

const isCard = (a: LedgerAccount): boolean => a.type === 'L-014';
const SHARED = 'asset:receivable:sharedExpense';
/** Friends: what they owe you, or (below zero) what you owe them. */
const isShared = (a: LedgerAccount): boolean => a.key === SHARED || a.key.startsWith(`${SHARED}:`);

/** What a balance-sheet account's movement is, or null when it's left out (or worked out apart: loans, friends). */
function kindOf(a: LedgerAccount): LeftKind | null {
  switch (a.cls) {
    case 'gain':
      return a.key === 'gain:realised' ? 'investment' : null;
    case 'asset':
      if (a.key === 'asset:tax-credit') return 'tax';
      if (a.key.startsWith('asset:holding:') || a.key.startsWith('asset:owned:') || a.key.startsWith('asset:receivable:accruedInterest')) return 'investment';
      // What an employer pays back passes through you (a payee marked "Not counted").
      if (a.key.startsWith('asset:receivable:reimbursement')) return null;
      return 'lent';
    case 'equity':
      return a.key === 'equity:opening' ? null : 'owner';
    case 'clearing':
      // An EMI waiting for its split, a card's bill waiting for the card's statement: repaid.
      if (a.type === 'CL-LOAN' || a.type === 'CL-CARD') return 'loan';
      if (a.type === 'CL-UIN' || a.type === 'CL-UOUT') return 'unsorted';
      return a.type === 'CL-REV' ? 'reversal' : 'pending';
    default:
      return null;
  }
}

/**
 * The days' postings, without the events that only say what something was
 * worth or owed: an opening, a value set, a lender's correction. (A card's
 * purchase of gold moves no cash yet either, but it's money gone.)
 */
function moving(book: Pick<ReportBook, 'postings'>, from: string, to: string): Posting[] {
  const period = book.postings.filter(p => p.date >= from && p.date <= to);
  const moves = new Set<string>(), says = new Set<string>();
  for (const { event, account: { cls, key } } of period) {
    if (cls === 'liquid' || cls === 'income' || cls === 'expense' || cls === 'clearing') moves.add(event);
    else if (key === 'equity:opening' || key === 'gain:unrealised') says.add(event);
  }
  return period.filter(p => moves.has(p.event) || !says.has(p.event));
}

/** The period's money, read from the ledger's postings. */
export function moneyOf(book: ReportBook, from: string, to: string): MoneyOf {
  const period = moving(book, from, to);
  const cashEvents = new Set<string>();
  for (const p of period) if (p.account.cls === 'liquid') cashEvents.add(p.event);

  let moneyIn = 0, spent = 0, unsortedIn = 0, unsortedOut = 0;
  const net = new Map<LeftKind, number>();
  const add = (kind: LeftKind, paise: number) => net.set(kind, (net.get(kind) ?? 0) + paise);
  // Each loan by itself: what was borrowed and repaid in money, and what moved without any (a split, interest added).
  const loans = new Map<string, { borrowed: number; repaid: number }>();
  for (const p of period) {
    const a = p.account;
    // The cash side of the movement: a credit brought money in.
    const cash = p.cr - p.dr;
    if (a.cls === 'income') moneyIn += cash;
    else if (a.cls === 'expense') spent -= cash;
    else if (a.cls === 'liability') {
      if (isCard(a)) continue;
      if (!cashEvents.has(p.event)) { add('loan', cash); continue; }
      const loan = loans.get(a.key) ?? { borrowed: 0, repaid: 0 };
      if (cash > 0) loan.borrowed += cash; else loan.repaid -= cash;
      loans.set(a.key, loan);
    } else if (a.key === 'equity:opening') {
      // An opening is money you had. Without cash, it's the other side of a loan's yearly certificate.
      if (!cashEvents.has(p.event)) add('loan', cash);
    } else if (!isShared(a)) {
      const kind = kindOf(a);
      if (kind === 'unsorted') { if (a.type === 'CL-UIN') unsortedIn += cash; else unsortedOut -= cash; }
      else if (kind) add(kind, cash);
    }
  }
  for (const l of loans.values()) add('loan', -Math.max(0, l.repaid - l.borrowed));

  // Friends: only what they owe you is lent. What you owe them is spending that counted when they paid,
  // like a card's, so owing it, and paying it back, change nothing here.
  let before = 0, after = 0;
  for (const p of book.postings) {
    if (!isShared(p.account) || p.date > to) continue;
    if (p.date < from) before += p.dr - p.cr;
    after += p.dr - p.cr;
  }
  add('lent', Math.max(0, before) - Math.max(0, after));

  const otherInBy: ByKind = {}, movedBy: ByKind = {};
  let otherIn = 0, moved = 0;
  const put = (kind: LeftKind, paise: number) => {
    if (paise > 0) { otherInBy[kind] = round2((otherInBy[kind] ?? 0) + rupees(paise)); otherIn += paise; }
    else if (paise < 0) { movedBy[kind] = round2((movedBy[kind] ?? 0) + rupees(-paise)); moved -= paise; }
  };
  for (const [kind, paise] of net) put(kind, paise);
  // Money not sorted yet, each way by itself: two questions for Review, not one.
  put('unsorted', unsortedIn);
  put('unsorted', -unsortedOut);
  return { moneyIn: rupees(moneyIn), otherIn: rupees(otherIn), otherInBy, spent: rupees(spent), moved: rupees(moved), movedBy };
}

/**
 * What's left of `m`: `bills` still to come, and what `goal` still needs
 * after what's been invested and the investments among those bills.
 */
export function leftOf(m: MoneyOf, goal: number, bills = 0, investing = 0): LeftSum {
  const toSetAside = round2(Math.max(0, goal - (m.movedBy.investment ?? 0) - investing));
  const billsTotal = round2(bills);
  return { ...m, billsTotal, toSetAside, left: round2(m.moneyIn + m.otherIn - m.spent - m.moved - billsTotal - toSetAside) };
}

/** What was left of a month that's over: nothing is still to come. */
export function leftInMonth(book: ReportBook, month: string, goal: number): LeftSum {
  const { from, to } = monthRange(month);
  return leftOf(moneyOf(book, from, to), goal);
}

// ── In words ────────────────────────────────────────────────────────────────

const MOVED_WORDS: readonly (readonly [LeftKind, string])[] = [
  ['investment', 'invested'], ['loan', 'repaid'], ['lent', 'lent'], ['owner', 'taken out by the owner'], ['tax', 'deducted as tax'],
  ['reversal', 'reversed'], ['pending', 'awaiting evidence'], ['unsorted', 'still to sort'],
];
const OTHER_IN_WORDS: readonly (readonly [LeftKind, string])[] = [
  ['investment', 'taken out of investments'], ['lent', 'paid back to you'], ['owner', 'put in by the owner'], ['tax', 'tax given back'],
  ['loan', 'loan interest not paid from here'], ['reversal', 'reversed'], ['pending', 'awaiting evidence'], ['unsorted', 'still to sort'],
];

function listed(words: readonly (readonly [LeftKind, string])[], by: ByKind): string {
  const parts = words.filter(([kind]) => (by[kind] ?? 0) > 0).map(([, w]) => w);
  return parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}` : parts[0] ?? '';
}
const sentence = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/** "Invested and still to sort": what `moved` holds, and nothing it doesn't. */
export const movedWords = ({ movedBy }: Pick<LeftSum, 'movedBy'>): string => sentence(listed(MOVED_WORDS, movedBy));
/** "Paid back to you and still to sort": what came in besides income. */
export const otherInWords = ({ otherInBy }: Pick<LeftSum, 'otherInBy'>): string => sentence(listed(OTHER_IN_WORDS, otherInBy));

/**
 * The sum on one line: "Money in ₹85,000 − spent ₹45,000 − invested ₹10,000 −
 * bills to come ₹2,740 − savings goal ₹5,000"; `since`, its first day, when
 * that isn't the month's.
 */
export function leftInWords(s: LeftSum, money: (rupees: number) => string, since?: string): string {
  return [
    `Money in${since ? ` since ${since}` : ''} ${money(s.moneyIn)}`,
    s.otherIn > 0 && `+ ${listed(OTHER_IN_WORDS, s.otherInBy)} ${money(s.otherIn)}`,
    `− spent ${money(s.spent)}`,
    s.moved > 0 && `− ${listed(MOVED_WORDS, s.movedBy)} ${money(s.moved)}`,
    s.billsTotal > 0 && `− bills to come ${money(s.billsTotal)}`,
    s.toSetAside > 0 && `− savings goal ${money(s.toSetAside)}`,
  ].filter(Boolean).join(' ');
}

// ── What an entry takes off ─────────────────────────────────────────────────

/** What a payment takes off what's left on the day it's made, which is what its next one will. In rupees. */
export interface Outgoing {
  /** 0 for moves between your accounts, a card's bill, an employer's expense. */
  takes: number;
  /** The budget line it's on, and how much of that line it pays: its spending, or all of an EMI not split yet. */
  line: string | null;
  covers: number;
  /** The part that's invested: it goes toward the savings goal. */
  invested: number;
  /** The part that went to friends: lent to them, or paid back. */
  friends: number;
}

/** The budget line a loan's interest is on. */
const LOAN_COSTS = 'group:Interest & Financing Costs';

/** Each entry's `Outgoing`, by its id. */
export function outgoingsOf(book: ReportBook): Map<string, Outgoing> {
  const out = new Map<string, Outgoing>();
  const of = (p: Posting): Outgoing => {
    let o = out.get(p.event);
    if (!o) { o = { takes: 0, line: null, covers: 0, invested: 0, friends: 0 }; out.set(p.event, o); }
    return o;
  };
  for (const p of book.postings) {
    const a = p.account;
    if (a.cls === 'liquid' || a.cls === 'income') continue;
    const o = of(p);
    const went = rupees(p.dr - p.cr);
    if (a.cls === 'expense') {
      o.takes += went;
      o.covers += went;
      o.line ??= spendingLine(book.chart?.get(a.type ?? '') ?? FIELD_BY_CODE.get(a.type ?? '')).key;
    } else if (a.cls === 'liability') {
      if (!isCard(a)) o.takes += Math.max(0, went);
    } else if (isShared(a)) {
      o.takes += went;
      o.friends += went;
    } else {
      const kind = kindOf(a);
      if (!kind || kind === 'reversal') continue;
      o.takes += went;
      if (kind === 'investment') o.invested += went;
      if (a.type === 'CL-LOAN') { o.covers += went; o.line ??= LOAN_COSTS; }
    }
  }
  return out;
}

/** What EMIs paid from `from` to `to` hold that isn't split into interest and principal yet, on the line a loan's interest is on. */
export function emisNotSplit(book: Pick<ReportBook, 'postings'>, from: string, to: string): { line: string; amount: number } {
  let paise = 0;
  for (const p of book.postings) if (p.account.type === 'CL-LOAN' && p.date >= from && p.date <= to) paise += p.dr - p.cr;
  return { line: LOAN_COSTS, amount: rupees(Math.max(0, paise)) };
}
