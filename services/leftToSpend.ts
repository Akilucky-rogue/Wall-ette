/**
 * Left to spend: what you can still spend before your next pay, once the
 * bills still to come and your savings goal are set aside. The same figure on
 * Home, on its own page (components/home/LeftToSpend.tsx) and in Vault ›
 * Budget, on screen and printed (from 26 Dec 2026).
 *
 * The period runs from your last pay to the next one when Wall-ette knows
 * your pay (a confirmed salary stream, services/analyticsService.ts); until
 * then from the pay day you gave (from 1.8.0) to the next; or through the
 * calendar month otherwise. What came and went in it is the ledger's
 * (services/ledger/left.ts says what counts); this adds what's still to come:
 *
 *   bills        payments that repeat, expected after today and before the
 *                period ends, and what's still due on the lines you marked
 *                fixed in your budget. A line with a repeating payment on it
 *                counts once: whichever is more.
 *   to set aside the savings goal, less what's invested already and the
 *                investments among those bills, so paying one doesn't move
 *                the figure
 *
 * No React, no Firebase: scripts/check-left-to-spend.mjs runs it in Node.
 */
import { Transaction, TransactionType } from '../types';
import { analyzeIncome, detectRecurringCharges } from './analyticsService';
import type { FlowInfo } from './spend';
import { budgetReport, type BudgetPlan } from './ledger/budget';
import { emisNotSplit, leftOf, moneyOf, outgoingsOf, type LeftSum } from './ledger/left';
import { budgetActuals, monthRange, type ReportBook } from './ledger/reports';
import { addDays, isDay, localDay, parseDay } from '../utils/dates';

export interface UpcomingBill {
  name: string;
  amount: number;
  /** 'YYYY-MM-DD'; today for a bill that's a few days late; null for a fixed budget line, whose day isn't known. */
  due: string | null;
  /** The day a late bill was expected, 'YYYY-MM-DD'; null when it isn't late. */
  wasDue: string | null;
}

export interface LeftToSpend extends LeftSum {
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
  bills: UpcomingBill[];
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
  /** The wallet's ledger: what came and went. */
  book: ReportBook;
  /** The entries as the screens show them: for the pay, what repeats, and how far they reach. */
  transactions: readonly Transaction[];
  /** Your shares of what friends paid, when they count (`counted`'s, hubPart 'owed'): a flatmate's rent repeats too. */
  owed?: readonly Transaction[];
  flowOf: (t: Transaction) => FlowInfo;
  savingsGoal: number;
  /** The budget plan: its fixed lines not paid yet are bills. */
  plan?: BudgetPlan;
  /** The day of the month your pay comes (1–31), used until a confirmed pay shows. */
  payDay?: number | null;
  /**
   * The calendar month, or from pay day to pay day (from 1.15.0, a setting
   * in Vault › Budget; until then always from pay day when known).
   */
  from?: 'month' | 'payday';
  now?: Date;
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

type Period = Pick<LeftToSpend, 'basis' | 'from' | 'until' | 'pay' | 'payLate'>;

/** The period the figure is for. */
function periodOf({ transactions, flowOf, payDay = null, from: counting = 'payday', now = new Date() }: LeftToSpendInput, today: string): Period {
  const y = now.getFullYear(), m = now.getMonth();
  const month: Period = { basis: 'month', from: `${today.slice(0, 7)}-01`, until: localDay(new Date(y, m + 1, 1)), pay: null, payLate: false };
  if (counting !== 'payday') return month;
  const on = (monthIndex: number, day: number) => localDay(new Date(y, monthIndex, Math.min(day, new Date(y, monthIndex + 1, 0).getDate())));

  // Your pay, when Wall-ette knows it and it's recent.
  const salary = analyzeIncome(transactions.filter(t => flowOf(t).flow !== 'moved'), now, t => {
    const rule = flowOf(t).rule;
    if (rule?.kind === 'salary' || t.category === 'Salary & Wages' || t.category === 'Salary') return true;
    return rule ? false : null;
  }).salary;
  if (salary?.confirmed) {
    const last = localDay(salary.lastDate);
    if (daysBetween(last, today) <= PAY_FRESH_DAYS) {
      // This month's pay day, and whether it has come (a pay up to a few days
      // early, before a weekend or holiday, counts as this month's).
      const dueThisMonth = on(m, salary.typicalDay);
      const payLate = today >= dueThisMonth && daysBetween(last, dueThisMonth) > EARLY_PAY_DAYS;
      return { basis: 'pay', from: last, until: payLate ? addDays(today, 1) : localDay(salary.nextExpected), pay: salary.typicalAmount, payLate };
    }
  }
  // Not seen yet: the pay day you gave, this month's or last (the 31st is a
  // short month's last day).
  if (payDay && payDay >= 1 && payDay <= 31) {
    const thisMonth = on(m, payDay);
    return today >= thisMonth
      ? { ...month, basis: 'payday', from: thisMonth, until: on(m + 1, payDay) }
      : { ...month, basis: 'payday', from: on(m - 1, payDay), until: thisMonth };
  }
  return month;
}

/** The bills still to come from today to before `until`, and how much of them is money invested. */
function billsToCome({ book, transactions, owed = [], plan, now = new Date() }: LeftToSpendInput, today: string, until: string, payLate: boolean): { bills: UpcomingBill[]; investing: number } {
  // What repeats: payments that would take something off again (not moves between your accounts or a card's bill),
  // as they leave the account, and friends' bills you share. Paying a friend back isn't one: the share counted when
  // the friend paid.
  const outgoings = outgoingsOf(book);
  const repeats = transactions.filter(t => {
    const o = t.type === TransactionType.EXPENSE ? outgoings.get(t.id) : undefined;
    return !!o && o.takes > 0 && !(t.hub?.kind === 'settle' && o.friends >= o.takes);
  });
  const month = monthRange(today.slice(0, 7));
  const bills: UpcomingBill[] = [];
  let investing = 0;
  // What each budget line gets besides its spending so far: EMIs waiting for their split, and what's still
  // to come this month, whether or not the period reaches it.
  const emis = emisNotSplit(book, month.from, month.to);
  const onLine = new Map<string, number>([[emis.line, emis.amount]]);
  for (const r of detectRecurringCharges(owed.length ? [...repeats, ...owed] : repeats, now, Infinity)) {
    const o = outgoings.get(r.lastId);
    const share = o && o.takes > 0 ? Math.min(1, o.invested / o.takes) : 0;
    const step = STEP_DAYS[r.cadence];
    let due = localDay(r.nextExpected);
    // A few days late is still expected; much later, it has probably stopped.
    if (due < addDays(today, -LATE_BILL_DAYS)) continue;
    let wasDue: string | null = null;
    if (due < today) { wasDue = due; due = today; }
    while (due < until || due <= month.to) {
      if (o?.line && due <= month.to) onLine.set(o.line, (onLine.get(o.line) ?? 0) + Math.min(r.amount, o.covers));
      if (due < until) {
        bills.push({ name: r.name, amount: r.amount, due, wasDue });
        investing += r.amount * share;
      }
      wasDue = null;
      if (!step) break;
      due = addDays(due, step);
    }
  }
  bills.sort((a, b) => (a.due! < b.due! ? -1 : a.due! > b.due! ? 1 : b.amount - a.amount));

  // Lines marked fixed (rent, staff, family support) and not paid yet this month: what they still need beyond
  // the payments already found on them. With the pay late, only today counts, and nothing says it's today.
  if (plan && !payLate) {
    const report = budgetReport(plan, budgetActuals(book, month.from, month.to), today.slice(0, 7), today, book.chart);
    for (const row of report.fixed) {
      if (row.state !== 'due') continue;
      const rest = Math.round((row.limit - row.actual - (onLine.get(row.key) ?? 0)) * 100) / 100;
      if (rest >= 1) bills.push({ name: row.label, amount: rest, due: null, wasDue: null });
    }
  }
  return { bills, investing };
}

/** Null when nothing came in during the period yet: there's nothing to divide. */
export function leftToSpend(input: LeftToSpendInput): LeftToSpend | null {
  const { book, transactions, savingsGoal, now = new Date() } = input;
  if (transactions.length === 0) return null;
  const today = localDay(now);
  const period = periodOf(input, today);
  const money = moneyOf(book, period.from, today);
  const cameIn = money.moneyIn + money.otherIn;
  if (cameIn <= 0) return null;

  const { bills, investing } = billsToCome(input, today, period.until, period.payLate);
  const sum = leftOf(money, savingsGoal, bills.reduce((s, b) => s + b.amount, 0), investing);
  const daysLeft = Math.max(1, daysBetween(today, period.until));
  let newest = '';
  for (const t of transactions) { const day = dayOf(t); if (day > newest) newest = day; }
  return {
    ...sum, ...period, daysLeft, bills,
    perDay: sum.left > 0 ? sum.left / daysLeft : 0,
    used: (sum.spent + sum.moved + sum.billsTotal + sum.toSetAside) / cameIn,
    newest,
    behind: daysBetween(newest, today) > BEHIND_DAYS,
  };
}
