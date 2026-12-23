/**
 * Left to spend: what you can still spend before your next pay, once the
 * bills still to come and your savings goal are set aside (Home and its own
 * page, components/home/LeftToSpend.tsx).
 *
 * The period runs from your last pay to the next one when Wall-ette knows
 * your pay (a confirmed salary stream, services/analyticsService.ts); until
 * then from the pay day you gave (from 1.8.0) to the next; or through the
 * calendar month otherwise. Within it:
 *
 *   came in      every credit except money from your own accounts and,
 *                from 1.13.0, money borrowed (a loan paid out isn't pay)
 *   spent        your spending
 *   moved        money that left without being spent: sent to family,
 *                invested, repaid on loans and cards, lent, or not sorted
 *                yet (movedWords names what it holds)
 *   bills        recurring charges expected after today and before the period ends
 *   to set aside the savings goal, less what you already invested this period
 *   left         came in − spent − moved − bills − to set aside
 *
 * Money between your own accounts (and, from 1.8.0, between a bank and Cash),
 * and entries you marked not to count, are left out both ways. No React, no Firebase: scripts/check-left-to-spend.mjs
 * runs it in Node.
 */
import { Transaction, TransactionType } from '../types';
import { analyzeIncome, detectRecurringCharges } from './analyticsService';
import type { FlowInfo, MovedKind } from './spend';
import { addDays, isDay, localDay, parseDay } from '../utils/dates';

export interface UpcomingBill {
  name: string;
  amount: number;
  /** 'YYYY-MM-DD'; today for a bill that's a few days late. */
  due: string;
  /** The day a late bill was expected, 'YYYY-MM-DD'; null when it isn't late. */
  wasDue: string | null;
}

export interface LeftToSpend {
  /**
   * 'pay': last pay to next pay, as the pay shows in the entries; 'payday':
   * from the pay day you gave to the next (from 1.8.0, until Wall-ette sees
   * your pay); 'month': the calendar month.
   */
  basis: 'pay' | 'payday' | 'month';
  /** First day of the period, 'YYYY-MM-DD'. */
  from: string;
  /** The day the period ends (next pay, or the 1st of next month), 'YYYY-MM-DD'. */
  until: string;
  /** Days from today up to `until`, today included; at least 1. */
  daysLeft: number;
  /** The pay that started the period, when the basis is pay. */
  pay: number | null;
  cameIn: number;
  spent: number;
  /** What left without being spent. */
  moved: number;
  /** `moved` by what it was. */
  movedBy: Partial<Record<MovedKind, number>>;
  /** The invested part of `moved`. */
  invested: number;
  /** The part of `moved` repaid on loans and cards (from 1.13.0). */
  repaid: number;
  bills: UpcomingBill[];
  billsTotal: number;
  toSetAside: number;
  left: number;
  perDay: number;
  /** How much of what came in is spent, moved or set aside for bills (0..1+). */
  used: number;
  /** The newest entry, 'YYYY-MM-DD'. */
  newest: string;
  /** The newest entry is more than a few days old, so the figure may be behind. */
  behind: boolean;
  /** The next pay was expected by now and hasn't shown up. */
  payLate: boolean;
}

export interface LeftToSpendInput {
  transactions: Transaction[];
  /**
   * The same entries as they count (the wallet's ledger: a payment split in
   * Hub as your share and the part lent), for what was spent and moved.
   * Bills still come from `transactions`: what leaves your account.
   */
  ledger?: Transaction[];
  flowOf: (t: Transaction) => FlowInfo;
  savingsGoal: number;
  /** The day of the month your pay comes (1–31), used until a confirmed pay shows. */
  payDay?: number | null;
  /**
   * The calendar month, or from pay day to pay day (from 1.15.0, a setting
   * in Vault › Budget; until then always from pay day when known).
   */
  from?: 'month' | 'payday';
  now?: Date;
}

/** What left without being spent, in the order it's said. */
const MOVED_WORDS: readonly (readonly [kinds: readonly MovedKind[], words: string])[] = [
  [['family'], 'sent to family'],
  [['investment'], 'invested'],
  [['loan'], 'repaid'],
  [['lent', 'hub'], 'lent'],
  [['owner'], 'taken out by the owner'],
  [['reversal'], 'reversed'],
  [['pending'], 'awaiting evidence'],
  [['unsorted'], 'still to sort'],
];

/** "Invested and still to sort": what `moved` holds, and nothing it doesn't. */
export function movedWords({ movedBy }: Pick<LeftToSpend, 'movedBy'>): string {
  const parts = MOVED_WORDS.filter(([kinds]) => kinds.some(k => (movedBy[k] ?? 0) > 0)).map(([, words]) => words);
  const text = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}` : parts[0] ?? '';
  return text.charAt(0).toUpperCase() + text.slice(1);
}

const DAY_MS = 24 * 60 * 60 * 1000;
/** A pay older than this doesn't start the current period. */
const PAY_FRESH_DAYS = 45;
/** Entries older than this make the figure "up to" that day. */
const BEHIND_DAYS = 3;
/** A bill this many days late still counts as to come. */
const LATE_BILL_DAYS = 7;
/** A pay this many days before its usual day is still that month's. */
const EARLY_PAY_DAYS = 5;

const dayOf = (t: Transaction): string => (isDay(t.date) ? t.date : localDay(parseDay(t.date)));
const daysBetween = (from: string, to: string): number =>
  Math.round((parseDay(to).getTime() - parseDay(from).getTime()) / DAY_MS);

const STEP_DAYS: Record<string, number> = { WEEKLY: 7, BIWEEKLY: 14 };

/** Null when nothing came in during the period yet: there's nothing to divide. */
export function leftToSpend({ transactions, ledger, flowOf, savingsGoal, payDay = null, from: counting = 'payday', now = new Date() }: LeftToSpendInput): LeftToSpend | null {
  if (transactions.length === 0) return null;
  const today = localDay(now);

  // What counts: everything except your own accounts (Cash among them, from
  // 1.8.0: a withdrawal is still yours until it's spent from Cash), entries
  // set to not count and (from 1.13.0) money borrowed. Repayments stay in:
  // they leave the account, and EMIs come back as bills.
  const keep = (list: readonly Transaction[]) => {
    const out: { t: Transaction; info: FlowInfo }[] = [];
    for (const t of list) {
      const info = flowOf(t);
      if (info.moved === 'mine' || info.moved === 'cash' || info.moved === 'ignore' || info.moved === 'adjustment') continue;
      if (info.moved === 'loan' && t.type === TransactionType.INCOME) continue;
      out.push({ t, info });
    }
    return out;
  };
  const real = keep(transactions);
  const kept = ledger ? keep(ledger) : real;

  // The period: your pay, when Wall-ette knows it and it's recent.
  const counted = kept.filter(k => k.info.flow !== 'moved').map(k => k.t);
  const salary = analyzeIncome(counted, now, t => {
    const rule = flowOf(t).rule;
    if (rule?.kind === 'salary' || t.category === 'Salary & Wages' || t.category === 'Salary') return true;
    return rule ? false : null;
  }).salary;
  let basis: LeftToSpend['basis'] = 'month';
  let from = `${today.slice(0, 7)}-01`;
  let until = localDay(new Date(now.getFullYear(), now.getMonth() + 1, 1));
  let pay: number | null = null;
  let payLate = false;
  if (counting === 'payday' && salary?.confirmed) {
    const last = localDay(salary.lastDate);
    if (daysBetween(last, today) <= PAY_FRESH_DAYS) {
      basis = 'pay';
      from = last;
      pay = salary.typicalAmount;
      // This month's pay day, and whether it has come (a pay up to a few days
      // early, before a weekend or holiday, counts as this month's).
      const y = now.getFullYear(), m = now.getMonth();
      const dueThisMonth = localDay(new Date(y, m, Math.min(salary.typicalDay, new Date(y, m + 1, 0).getDate())));
      if (today >= dueThisMonth && daysBetween(last, dueThisMonth) > EARLY_PAY_DAYS) {
        payLate = true;
        until = addDays(today, 1);
      } else {
        until = localDay(salary.nextExpected);
      }
    }
  }
  // Not seen yet: the pay day you gave, this month's or last (the 31st is a
  // short month's last day).
  if (counting === 'payday' && basis === 'month' && payDay && payDay >= 1 && payDay <= 31) {
    const y = now.getFullYear(), m = now.getMonth();
    const payOn = (month: number) => localDay(new Date(y, month, Math.min(payDay, new Date(y, month + 1, 0).getDate())));
    const thisMonth = payOn(m);
    basis = 'payday';
    if (today >= thisMonth) { from = thisMonth; until = payOn(m + 1); }
    else { from = payOn(m - 1); until = thisMonth; }
  }

  let cameIn = 0, spent = 0, moved = 0, invested = 0, repaid = 0;
  const movedBy: LeftToSpend['movedBy'] = {};
  let newest = '';
  for (const { t, info } of kept) {
    const day = dayOf(t);
    if (day > newest) newest = day;
    if (day < from || day > today) continue;
    if (t.type === TransactionType.INCOME) { cameIn += t.amount; continue; }
    if (info.flow === 'moved') {
      moved += t.amount;
      if (info.moved) movedBy[info.moved] = (movedBy[info.moved] ?? 0) + t.amount;
      if (info.moved === 'investment') invested += t.amount;
      if (info.moved === 'loan') repaid += t.amount;
    } else {
      spent += t.amount;
    }
  }
  if (cameIn <= 0) return null;

  // Bills expected from today up to the end of the period: spending, family
  // and investments that repeat.
  const outgoing = real.filter(k => k.t.type === TransactionType.EXPENSE).map(k => k.t);
  const bills: UpcomingBill[] = [];
  for (const r of detectRecurringCharges(outgoing, now, Infinity)) {
    const step = STEP_DAYS[r.cadence];
    let due = localDay(r.nextExpected);
    // A few days late is still expected; much later, it has probably stopped.
    if (due < addDays(today, -LATE_BILL_DAYS)) continue;
    let wasDue: string | null = null;
    if (due < today) { wasDue = due; due = today; }
    while (due < until) {
      bills.push({ name: r.name, amount: r.amount, due, wasDue });
      wasDue = null;
      if (!step) break;
      due = addDays(due, step);
    }
  }
  bills.sort((a, b) => (a.due < b.due ? -1 : a.due > b.due ? 1 : b.amount - a.amount));
  const billsTotal = bills.reduce((s, b) => s + b.amount, 0);

  const toSetAside = Math.max(0, savingsGoal - invested);
  const left = cameIn - spent - moved - billsTotal - toSetAside;
  const daysLeft = Math.max(1, daysBetween(today, until));
  return {
    basis, from, until, daysLeft, pay,
    cameIn, spent, moved, movedBy, invested, repaid, bills, billsTotal, toSetAside, left,
    perDay: left > 0 ? left / daysLeft : 0,
    used: (spent + moved + billsTotal + toSetAside) / cameIn,
    newest,
    behind: daysBetween(newest, today) > BEHIND_DAYS,
    payLate,
  };
}
