import { useMemo } from 'react';
import { useWallet } from '../../context/WalletContext';
import {
  assetMix, budgetActuals, cashFlow, lastMonths, monthRange, netWorth, prevMonth, statementTies, worthBridge, worthTrend,
} from '../../services/ledger/reports';
import {
  budgetAlerts, budgetReport, budgetSuggestions, daysGone, monthNumbers, monthState, type MonthMark,
} from '../../services/ledger/budget';
import { periodWaits } from '../../services/ledger/reviewQueue';
import { balances } from '../../services/ledger/engine';
import { liquidKeyOf } from '../../services/ledger/wallet';
import { accountKey, accountShortLabel } from '../../services/accounts';
import { localDay } from '../../utils/dates';
import { thisMonth } from './vaultMonth';
import { EMPTY_PLAN } from '../../services/ledger/budget';
import { mixOf, noCashFlow, NO_WAITS, trendOf } from '../../services/ledger/snapshots';
import { useScopeStatements } from './vaultScope';

/**
 * Vault's reports for one month, read from the ledger (services/ledger/
 * reports.ts and budget.ts): each screen asks only for what it shows. When
 * Vault shows the family or someone who shares with you (vaultScope.ts),
 * the same reports come from their copy instead, as they were worked out on
 * their devices; `shown` says whether the month has any.
 */

/** The month's first and last day, and the last day reported: today for a month still running. */
export function useMonthDays(month: string) {
  return useMemo(() => {
    const { from, to } = monthRange(month);
    const today = localDay();
    return { from, to, asOf: to > today ? today : to, today, running: month === thisMonth() };
  }, [month]);
}

/** Each account's statements with a closing balance, as the ledger names the account. */
function useStatements() {
  const { importReceipts } = useWallet();
  // A card's statement says what's owed, not money in an account: Cash flow ties to the banks'.
  return useMemo(() => importReceipts
    .filter(r => r.bank && r.last4 && typeof r.closing === 'number' && r.kind !== 'card')
    .map(r => ({ account: liquidKeyOf(accountKey(r.bank!, r.last4!)), to: r.to, closing: r.closing })), [importReceipts]);
}

/** Cash flow for the month, the month before's for comparison, what keeps it Provisional, and the tie to the statements. */
export function useCashFlow(month: string) {
  const { book, transactions, bookingOf } = useWallet();
  const days = useMonthDays(month);
  const statements = useStatements();
  const other = useScopeStatements();
  return useMemo(() => {
    if (other) {
      const st = other.months.get(month);
      const before = other.months.get(prevMonth(month));
      return {
        ...days, asOf: st?.asOf ?? days.asOf, cf: st?.cf ?? noCashFlow(month), prev: before?.cf ?? noCashFlow(prevMonth(month)),
        waits: st?.waits ?? NO_WAITS, ties: st?.ties ?? [], shown: !!st?.cf,
      };
    }
    const cf = cashFlow(book, days.from, days.to);
    const before = monthRange(prevMonth(month));
    const prev = cashFlow(book, before.from, before.to);
    const waits = periodWaits(transactions, bookingOf, days.from, days.to);
    const ties = statementTies(book, statements, days.to).filter(t => t.day >= days.from);
    return { ...days, cf, prev, waits, ties, shown: true };
  }, [book, transactions, bookingOf, statements, days, month, other]);
}

/** The month against the budget plan, its alerts, and suggestions for the month after. */
export function useBudget(month: string) {
  const { book, transactions, bookingOf, budgetPlan } = useWallet();
  const days = useMonthDays(month);
  const other = useScopeStatements();
  return useMemo(() => {
    if (other) {
      const st = other.months.get(month);
      const none = { lines: [], total: 0 };
      return {
        ...days, asOf: st?.asOf ?? days.asOf, actuals: none,
        report: st?.budget?.report ?? budgetReport(EMPTY_PLAN, none, month, days.today),
        alerts: st?.budget?.alerts ?? [], suggestions: [], cf: st?.cf ?? noCashFlow(month), waits: st?.waits ?? NO_WAITS,
        over: st?.budget?.over ?? days.asOf >= days.to, shown: !!st?.budget,
      };
    }
    const actuals = budgetActuals(book, days.from, days.to);
    const report = budgetReport(budgetPlan, actuals, month, days.today, book.chart);
    const alerts = budgetAlerts(book, budgetPlan, month);
    // Suggestions from the last three complete months: this one and the two before once it's over.
    const done = daysGone(month, days.today);
    const last = done.gone >= done.days ? month : prevMonth(month);
    const history = lastMonths(last, 3).map(m => { const r = monthRange(m); return budgetActuals(book, r.from, r.to); });
    const suggestions = budgetSuggestions(budgetPlan, history);
    const cf = cashFlow(book, days.from, days.to);
    const waits = periodWaits(transactions, bookingOf, days.from, days.to);
    return { ...days, actuals, report, alerts, suggestions, cf, waits, over: done.gone >= done.days, shown: true };
  }, [book, transactions, bookingOf, budgetPlan, days, month, other]);
}

/** Net worth at the month's end (today, for this month), how it changed, the 12 months before and the mix. */
export function useNetWorth(month: string) {
  const { book, transactions, bookingOf } = useWallet();
  const days = useMonthDays(month);
  const other = useScopeStatements();
  return useMemo(() => {
    if (other) {
      const st = other.months.get(month);
      if (st) {
        return {
          ...days, asOf: st.asOf, nw: st.nw, bridge: st.bridge, trend: trendOf(other.months, lastMonths(month, 12)), mix: mixOf(st),
          cf: st.cf ?? noCashFlow(month), waits: st.waits, held: new Map<string, number>(),
          // The household's: only when someone shares theirs.
          shown: other.kind === 'shared' || st.nw.assets.lines.length + st.nw.liabilities.lines.length > 0,
        };
      }
    }
    const nw = netWorth(book, days.asOf);
    const bridge = worthBridge(book, days.from, days.asOf);
    const trend = worthTrend(book, lastMonths(month, 12));
    const mix = assetMix(nw);
    const cf = cashFlow(book, days.from, days.to);
    const waits = periodWaits(transactions, bookingOf, '0000-01-01', days.asOf);
    // Each account's balance on the day, for a line's accounts (paise, Dr − Cr).
    const held = balances(book.postings, days.asOf);
    return { ...days, nw, bridge, trend, mix, cf, waits, held, shown: !other };
  }, [book, transactions, bookingOf, days, month, other]);
}

/**
 * Whether the month is closed (every account's statements reach its last
 * day), reopened or revised since it closed; the accounts it waits for; and
 * the log's ways to reopen and close it again.
 */
export function useMonthStatus(month: string) {
  const { book, statementsReach, monthMarks, saveMonthMark, accounts } = useWallet();
  const other = useScopeStatements();
  // Its numbers now, against those kept when it first closed.
  const now = useMemo(() => monthNumbers(book, month), [book, month]);
  const state = useMemo(() => monthState(month, statementsReach, monthMarks, now), [month, statementsReach, monthMarks, now]);
  const mark: MonthMark | undefined = monthMarks.find(m => m.month === month);
  const end = monthRange(month).to;
  const waitingFor = useMemo(() => [...statementsReach.entries()]
    .filter(([, reach]) => reach < end)
    .map(([key, reach]) => ({ key, reach, label: accounts[key] ? accountShortLabel(accounts[key]) : key }))
    .sort((a, b) => (a.reach < b.reach ? -1 : 1)), [statementsReach, end, accounts]);
  const reopen = () => saveMonthMark({ ...(mark ?? { month }), month, reopenedAt: new Date().toISOString() });
  const close = () => saveMonthMark({ ...(mark ?? { month }), month, closedAt: new Date().toISOString() });
  // Someone else's month: as their Vault says it, without the ways to change it.
  if (other) {
    const st = other.months.get(month)?.status ?? { covered: false, closed: false, reopened: false, revised: false };
    return { ...st, mark: undefined, waitingFor: [], reopen: () => {}, close: () => {}, readOnly: true as const };
  }
  return { ...state, mark, waitingFor, reopen, close, readOnly: false as const };
}

/**
 * This month's budget lines with a limit, as the bell and the phone's
 * alerts, Home and Pulse read them (Vault › Budget's plan against the
 * ledger's spending).
 */
export function useBudgetLines(month: string = thisMonth()) {
  const { book, budgetPlan } = useWallet();
  return useMemo(() => {
    const r = monthRange(month);
    const report = budgetReport(budgetPlan, budgetActuals(book, r.from, r.to), month, localDay(), book.chart);
    return [...report.rows, ...report.fixed].map(x => ({ key: x.key, label: x.label, limit: x.limit, actual: x.actual, fixed: x.fixed, state: x.state, over: x.over }));
  }, [book, budgetPlan, month]);
}
