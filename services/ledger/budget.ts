// ═══════════════════════════════════════════════════════════════
// BUDGET — limits by group, against what the ledger says was spent (1.15.0)
// ═══════════════════════════════════════════════════════════════
//
// The owner's decisions (3 Dec 2026): budgets by group (the framework's
// Outflow groups, Family Support on its own line) with optional limits for
// one category; you mark the fixed ones (rent, staff, family support), which
// show Paid or Due; Wall·ette suggests limits (the 3-month median) and which
// groups repeat. Actual is the ledger's spending (budget actuals in
// reports.ts): card spending on the swipe, refunds reducing their group, taxes
// tracked but never budgeted, unsorted money in no budget.
//
// During a month a group's spending is held against where it should be by
// today (limit × days gone ÷ days in the month): On track under 90% of that,
// Watch 90–110%, Over above 110% or past the limit. A month that's over is
// Within or Over. Left at month end: money in − spending − bills due −
// savings goal ("an estimate from entries, not a bank balance").
//
// A month closes when every account's statements reach its last day;
// reopening is logged; a closed month whose numbers change later says
// Revised.
//
// No React or Firebase imports: the check scripts run it in Node.

import { FIELD_BY_CODE, FIELDS, fieldLabel, type Field } from './fields';
import { legacyField } from './legacy';
import { cashFlow, monthRange, netWorth, spendingLine, type BudgetActuals, type ReportBook } from './reports';

export interface BudgetLimit {
  /** Rupees a month. */
  limit: number;
  /** Paid once a month (rent, staff, family support): shows Paid or Due. */
  fixed?: boolean;
}

export interface BudgetPlan {
  /** By Spending line: 'group:Food & Everyday Living', 'line:OUT-043' (Family Support). */
  lines: Record<string, BudgetLimit>;
  /** Optional limits for one category, by field code. */
  fields: Record<string, number>;
  /** 1.14's budgets by category were carried over (once). */
  carried?: boolean;
  /**
   * How Left to spend counts (the owner, 3 Dec 2026: a setting, the calendar
   * month by default): the calendar month, or from pay day to pay day (the
   * pay Wall·ette sees, or the pay day given). Unset: from pay day when one
   * was given, otherwise the calendar month.
   */
  leftFrom?: 'month' | 'payday';
}

export const EMPTY_PLAN: BudgetPlan = { lines: {}, fields: {} };

const MAX = 1e10;
const limitOk = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= MAX;
const round2 = (v: number) => Math.round(v * 100) / 100;

/** The Spending lines a budget can have: each spending group of the chart, and the lines of their own. */
export function budgetLines(chart: Iterable<Field> = FIELDS, business = false): { key: string; label: string; group: string }[] {
  const out = new Map<string, { key: string; label: string; group: string }>();
  for (const f of chart) {
    if (f.kind !== 'out' || f.nature !== 'expense' || (f.business && !business)) continue;
    if (f.budget !== 'yes' && f.budget !== 'own-line') continue;
    const line = spendingLine(f);
    if (!out.has(line.key)) out.set(line.key, { key: line.key, label: line.label, group: f.group });
  }
  return [...out.values()];
}

const LINE_KEY = /^(group:[A-Za-z &,'-]{1,60}|line:(OUT|X|B|U)-[A-Za-z0-9]{1,8})$/;
const FIELD_CODE = /^(OUT|X|B|U)-[A-Za-z0-9]{1,8}$/;

/** A plan read back from settings or a backup; anything malformed is left out. */
export function asBudgetPlan(raw: unknown): BudgetPlan {
  if (!raw || typeof raw !== 'object') return EMPTY_PLAN;
  const r = raw as Record<string, unknown>;
  const lines: Record<string, BudgetLimit> = {};
  if (r.lines && typeof r.lines === 'object') {
    for (const [k, v] of Object.entries(r.lines as Record<string, unknown>).slice(0, 200)) {
      if (!LINE_KEY.test(k) || !v || typeof v !== 'object') continue;
      const x = v as Record<string, unknown>;
      if (!limitOk(x.limit)) continue;
      lines[k] = { limit: round2(x.limit), ...(x.fixed === true ? { fixed: true } : {}) };
    }
  }
  const fields: Record<string, number> = {};
  if (r.fields && typeof r.fields === 'object') {
    for (const [k, v] of Object.entries(r.fields as Record<string, unknown>).slice(0, 400)) {
      if (FIELD_CODE.test(k) && limitOk(v)) fields[k] = round2(v);
    }
  }
  return {
    lines, fields,
    ...(r.carried === true ? { carried: true } : {}),
    ...(r.leftFrom === 'month' || r.leftFrom === 'payday' ? { leftFrom: r.leftFrom } : {}),
  };
}

/**
 * 1.14's budgets by category name, as a plan: each name's limit on its
 * field, and its group's limit the sum of the names in it. Names with no
 * spending field (Other, transfers) are left out.
 */
export function planFromBudgets(budgets: Readonly<Record<string, number>>): BudgetPlan {
  const plan: BudgetPlan = { lines: {}, fields: {}, carried: true };
  for (const [name, amount] of Object.entries(budgets)) {
    if (!limitOk(amount)) continue;
    const d = legacyField(name, true, '');
    const f = d ? FIELD_BY_CODE.get(d.field) : undefined;
    if (!f || f.kind !== 'out' || f.nature !== 'expense' || (f.budget !== 'yes' && f.budget !== 'own-line')) continue;
    plan.fields[f.code] = round2((plan.fields[f.code] ?? 0) + amount);
    const key = spendingLine(f).key;
    plan.lines[key] = { limit: round2((plan.lines[key]?.limit ?? 0) + amount) };
  }
  return plan;
}

// ── A month against the plan ────────────────────────────────────────────────

export type BudgetState = 'on-track' | 'watch' | 'over' | 'within' | 'paid' | 'due';

export interface BudgetFieldRow {
  code: string;
  label: string;
  limit: number | null;
  actual: number;
  over: number;
}

export interface BudgetRow {
  key: string;
  label: string;
  limit: number;
  actual: number;
  fixed: boolean;
  /** actual ÷ limit. */
  used: number;
  /** Where spending should be by today: limit × days gone ÷ days in the month; null once the month is over. */
  expected: number | null;
  state: BudgetState;
  /** Rupees past the limit; 0 when not past it. */
  over: number;
  fields: BudgetFieldRow[];
}

export interface BudgetReport {
  month: string;
  /** Rows with a limit that aren't fixed: over first (by how much), then by how much is used. */
  rows: BudgetRow[];
  /** Fixed rows, largest first. */
  fixed: BudgetRow[];
  /** Every limit added up, fixed included. */
  budgeted: number;
  /** What those rows spent. */
  spent: number;
  /** Rows not over their limit, of `count`. */
  within: number;
  count: number;
  /** Spending outside any limit: groups with none, and spending tracked but not budgeted (taxes). */
  notBudgeted: { key: string; label: string; amount: number }[];
  notBudgetedTotal: number;
  /** All spending: Cash Flow's line 2. */
  total: number;
  /** Days of the month gone (today included) and its length. */
  daysGone: number;
  days: number;
}

const ON_TRACK = 0.9, WATCH = 1.1, PAID = 0.9;

/** Days of `month` gone by the end of `today` (0 before it starts, all of them once it's over). */
export function daysGone(month: string, today: string): { gone: number; days: number } {
  const { from, to } = monthRange(month);
  const days = Number(to.slice(8, 10));
  if (today < from) return { gone: 0, days };
  if (today > to) return { gone: days, days };
  return { gone: Number(today.slice(8, 10)), days };
}

/** `month`'s spending against the plan, as of `today`. */
export function budgetReport(plan: BudgetPlan, actuals: BudgetActuals, month: string, today: string, chart?: ReadonlyMap<string, Field>): BudgetReport {
  const { gone, days } = daysGone(month, today);
  const running = gone < days && gone > 0;
  const byKey = new Map(actuals.lines.map(l => [l.key, l]));
  const allLines = new Map(budgetLines(chart?.values() ?? FIELDS, true).map(l => [l.key, l]));
  const rows: BudgetRow[] = [];
  for (const [key, set] of Object.entries(plan.lines)) {
    const a = byKey.get(key);
    const actual = a?.actual ?? 0;
    const expected = running ? set.limit * gone / days : gone === 0 ? 0 : null;
    const over = Math.max(0, round2(actual - set.limit));
    let state: BudgetState;
    if (set.fixed) state = actual > set.limit * 1.01 ? 'over' : actual >= set.limit * PAID ? 'paid' : 'due';
    else if (actual > set.limit) state = 'over';
    else if (expected === null) state = 'within';
    else if (expected <= 0) state = 'on-track';
    else state = actual < expected * ON_TRACK ? 'on-track' : actual <= expected * WATCH ? 'watch' : 'over';
    // The categories in it: those with a limit of their own, and those it spent on.
    const fields = new Map<string, BudgetFieldRow>();
    for (const [code, limit] of Object.entries(plan.fields)) {
      const f = chart?.get(code) ?? FIELD_BY_CODE.get(code);
      if (!f || spendingLine(f).key !== key) continue;
      fields.set(code, { code, label: fieldLabel(f), limit, actual: 0, over: 0 });
    }
    for (const [code, spent] of a?.fields ?? []) {
      const f = chart?.get(code) ?? FIELD_BY_CODE.get(code);
      const row = fields.get(code) ?? { code, label: f ? fieldLabel(f) : code, limit: null, actual: 0, over: 0 };
      row.actual = round2(row.actual + spent);
      fields.set(code, row);
    }
    for (const r of fields.values()) r.over = r.limit !== null ? Math.max(0, round2(r.actual - r.limit)) : 0;
    rows.push({
      key, label: a?.label ?? allLines.get(key)?.label ?? key.replace(/^(group|line):/, ''),
      limit: set.limit, actual: round2(actual), fixed: !!set.fixed, used: set.limit > 0 ? actual / set.limit : 0,
      expected: expected === null ? null : round2(expected), state, over,
      fields: [...fields.values()].sort((x, y) => y.actual - x.actual),
    });
  }
  const notBudgeted: { key: string; label: string; amount: number }[] = [];
  for (const l of actuals.lines) {
    if (!plan.lines[l.key]) {
      const amount = round2(l.actual + l.tracked);
      if (amount !== 0) notBudgeted.push({ key: l.key, label: l.label, amount });
    } else if (l.tracked !== 0) {
      notBudgeted.push({ key: `${l.key}:tracked`, label: `${l.label} (tracked)`, amount: l.tracked });
    }
  }
  notBudgeted.sort((x, y) => y.amount - x.amount);
  const fixed = rows.filter(r => r.fixed).sort((x, y) => y.limit - x.limit);
  const open = rows.filter(r => !r.fixed).sort((x, y) => (y.over > 0 ? 1 : 0) - (x.over > 0 ? 1 : 0) || y.over - x.over || y.used - x.used);
  const all = [...open, ...fixed];
  return {
    month, rows: open, fixed,
    budgeted: round2(all.reduce((s, r) => s + r.limit, 0)),
    spent: round2(all.reduce((s, r) => s + r.actual, 0)),
    within: all.filter(r => r.state !== 'over').length,
    count: all.length,
    notBudgeted,
    notBudgetedTotal: round2(notBudgeted.reduce((s, n) => s + n.amount, 0)),
    total: actuals.total,
    daysGone: gone, days,
  };
}

/** Fixed items still to go out this month: what's left of each limit marked Due. */
export const billsDue = (r: Pick<BudgetReport, 'fixed'>): number =>
  round2(r.fixed.filter(x => x.state === 'due').reduce((s, x) => s + Math.max(0, x.limit - x.actual), 0));

/** Left at month end: money in − spending − bills due − savings goal (an estimate from entries, not a bank balance). */
export const leftAtMonthEnd = (moneyIn: number, spending: number, bills: number, savingsGoal: number): number =>
  round2(moneyIn - spending - bills - savingsGoal);

// ── Alerts ──────────────────────────────────────────────────────────────────

export interface BudgetAlert {
  date: string;
  key: string;
  label: string;
  /** Reached 90% of its limit, or went past it. */
  kind: 'near' | 'over';
  limit: number;
  /** Days of the month left after `date`. */
  daysLeft: number;
}

/** When each group with a limit reached 90% of it, and when it went past it, in `month`. */
export function budgetAlerts(b: ReportBook, plan: BudgetPlan, month: string): BudgetAlert[] {
  const { from, to } = monthRange(month);
  const days = Number(to.slice(8, 10));
  const spent = new Map<string, number>();
  const seen = new Map<string, Set<'near' | 'over'>>();
  const out: BudgetAlert[] = [];
  const labels = new Map(budgetLines(b.chart?.values() ?? FIELDS, true).map(l => [l.key, l.label]));
  const byDay = new Map<string, Map<string, number>>();
  for (const p of b.postings) {
    if (p.date < from || p.date > to || p.account.cls !== 'expense') continue;
    const code = p.account.type ?? p.account.key.split(':')[1];
    const f = b.chart?.get(code) ?? FIELD_BY_CODE.get(code);
    if (!f || f.budget === 'track' || f.budget === 'no') continue;
    const key = spendingLine(f).key;
    if (!plan.lines[key] || plan.lines[key].fixed) continue;
    const day = byDay.get(p.date) ?? new Map<string, number>();
    day.set(key, (day.get(key) ?? 0) + p.dr - p.cr);
    byDay.set(p.date, day);
  }
  for (const date of [...byDay.keys()].sort()) {
    for (const [key, paise] of byDay.get(date)!) {
      const total = (spent.get(key) ?? 0) + paise;
      spent.set(key, total);
      const limit = plan.lines[key].limit * 100;
      const marks = seen.get(key) ?? new Set();
      const label = labels.get(key) ?? key.replace(/^(group|line):/, '');
      const daysLeft = days - Number(date.slice(8, 10));
      if (total > limit && !marks.has('over')) { marks.add('over'); marks.add('near'); out.push({ date, key, label, kind: 'over', limit: limit / 100, daysLeft }); }
      else if (total >= limit * ON_TRACK && !marks.has('near')) { marks.add('near'); out.push({ date, key, label, kind: 'near', limit: limit / 100, daysLeft }); }
      seen.set(key, marks);
    }
  }
  return out;
}

// ── Suggestions ─────────────────────────────────────────────────────────────

export interface BudgetSuggestion {
  key: string;
  label: string;
  /** A new limit for a group that has one, a first limit for one spent on every month, or a group to mark fixed. */
  kind: 'change' | 'new' | 'fixed';
  /** The limit now, for a change. */
  from?: number;
  /** The suggested limit: the median of the months given, rounded. */
  to: number;
}

const median = (xs: number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
/** A limit people would set: to ₹100 under ₹2,000, ₹500 under ₹20,000, ₹1,000 above. */
export const roundLimit = (v: number): number => {
  const step = v < 2000 ? 100 : v < 20000 ? 500 : 1000;
  return Math.max(step, Math.round(v / step) * step);
};

/**
 * Suggestions from the last complete months (oldest first, usually three):
 * a group's limit off its median by more than a quarter below or a tenth
 * above; a first limit for a group spent on every month; and a group whose
 * spending is the same every month (within 5%) to mark fixed.
 */
export function budgetSuggestions(plan: BudgetPlan, history: readonly BudgetActuals[]): BudgetSuggestion[] {
  if (history.length < 2) return [];
  const keys = new Set<string>();
  for (const h of history) for (const l of h.lines) keys.add(l.key);
  const out: BudgetSuggestion[] = [];
  for (const key of keys) {
    const months = history.map(h => h.lines.find(l => l.key === key));
    const amounts = months.map(l => l?.actual ?? 0);
    const label = months.find(Boolean)?.label ?? key;
    if (amounts.every(a => a <= 0)) continue;
    const m = median(amounts);
    const set = plan.lines[key];
    const repeats = amounts.every(a => a > 0 && Math.abs(a - m) <= m * 0.05);
    if (set) {
      if (repeats && !set.fixed) out.push({ key, label, kind: 'fixed', to: roundLimit(m) });
      else if (!set.fixed && (m > set.limit * 1.1 || m < set.limit * 0.75)) {
        const to = roundLimit(m);
        if (to !== set.limit) out.push({ key, label, kind: 'change', from: set.limit, to });
      }
    } else if (amounts.every(a => a > 0)) {
      out.push({ key, label, kind: repeats ? 'fixed' : 'new', to: roundLimit(m) });
    }
  }
  const order = { change: 0, fixed: 1, new: 2 } as const;
  return out.sort((x, y) => order[x.kind] - order[y.kind] || y.to - x.to);
}

/** A suggestion taken into the plan: the new limit, or the group marked fixed at its limit. */
export function applySuggestion(plan: BudgetPlan, s: BudgetSuggestion): BudgetPlan {
  const had = plan.lines[s.key];
  const line: BudgetLimit = s.kind === 'fixed' ? { limit: had?.limit ?? s.to, fixed: true } : { ...(had ?? {}), limit: s.to };
  return { ...plan, lines: { ...plan.lines, [s.key]: line } };
}

// ── Closing a month ─────────────────────────────────────────────────────────

/** A month's numbers when it first closed, to tell when it's Revised. */
export interface MonthSnapshot {
  at: string;
  moneyIn: number;
  spending: number;
  netWorth: number;
}

export interface MonthMark {
  month: string;
  /** When it was closed (by the statements, or again after reopening), ISO. */
  closedAt?: string;
  /** When someone reopened it, ISO: open until closed again. */
  reopenedAt?: string;
  snapshot?: MonthSnapshot;
}

/**
 * How far each account's statements reach: the latest statement's last day
 * for an account with statements, otherwise its newest entry. Cash, accounts
 * added by hand and archived ones have no statements to wait for.
 */
export function statementReach(
  accounts: readonly { key: string; archived?: boolean; added?: boolean }[],
  statements: readonly { account: string; to: string }[],
  newestEntry: ReadonlyMap<string, string>,
): Map<string, string> {
  const out = new Map<string, string>();
  for (const a of accounts) {
    if (a.archived || a.added || a.key === 'cash') continue;
    // Entries after an account's latest statement (typed in, or from your apps) don't close a month: its statement does.
    let reach = '';
    for (const s of statements) if (s.account === a.key && s.to > reach) reach = s.to;
    if (!reach) reach = newestEntry.get(a.key) ?? '';
    if (reach) out.set(a.key, reach);
  }
  return out;
}

export interface MonthState {
  /** Every account's statements reach its last day. */
  covered: boolean;
  /** Closed: covered and not reopened since. */
  closed: boolean;
  reopened: boolean;
  /** Closed, and its numbers have changed since it first closed. */
  revised: boolean;
}

const sameNumbers = (a: Omit<MonthSnapshot, 'at'>, b: Omit<MonthSnapshot, 'at'>): boolean =>
  Math.round(a.moneyIn * 100) === Math.round(b.moneyIn * 100) &&
  Math.round(a.spending * 100) === Math.round(b.spending * 100) &&
  Math.round(a.netWorth * 100) === Math.round(b.netWorth * 100);

/** Whether `month` is closed, reopened or revised, from how far the statements reach and the month's log. */
export function monthState(month: string, reach: ReadonlyMap<string, string>, marks: readonly MonthMark[], now?: Omit<MonthSnapshot, 'at'>): MonthState {
  const end = monthRange(month).to;
  const covered = reach.size > 0 && [...reach.values()].every(d => d >= end);
  const mark = marks.find(m => m.month === month);
  const reopened = !!mark?.reopenedAt && (!mark.closedAt || mark.reopenedAt > mark.closedAt);
  const closed = covered && !reopened;
  const revised = closed && !!mark?.snapshot && !!now && !sameNumbers(mark.snapshot, now);
  return { covered, closed, reopened, revised };
}

/** A month's numbers as its snapshot keeps them: money in and spending (Cash Flow), net worth at its end. */
export function monthNumbers(b: ReportBook, month: string): Omit<MonthSnapshot, 'at'> {
  const { from, to } = monthRange(month);
  const cf = cashFlow(b, from, to);
  return { moneyIn: cf.moneyIn.total, spending: cf.spending.total, netWorth: netWorth(b, to).total };
}

/**
 * Months that closed and have no numbers kept yet, with their numbers now:
 * kept the first time a month closes, so a change after it shows as Revised.
 */
export function marksToKeep(b: ReportBook, months: readonly string[], reach: ReadonlyMap<string, string>, marks: readonly MonthMark[], at: string): MonthMark[] {
  const out: MonthMark[] = [];
  for (const month of months) {
    const mark = marks.find(m => m.month === month);
    if (mark?.snapshot) continue;
    if (!monthState(month, reach, marks).closed) continue;
    out.push({ ...mark, month, closedAt: mark?.closedAt ?? at, snapshot: { at, ...monthNumbers(b, month) } });
  }
  return out;
}

const MONTH = /^\d{4}-\d{2}$/;
const ISO = (v: unknown): v is string => typeof v === 'string' && v.length <= 40 && !Number.isNaN(Date.parse(v));
const money = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= 1e13;

/** The months' log read back; anything malformed is left out, one per month. */
export function asMonthMarks(raw: unknown): MonthMark[] {
  if (!Array.isArray(raw)) return [];
  const by = new Map<string, MonthMark>();
  for (const v of raw.slice(-600)) {
    if (!v || typeof v !== 'object') continue;
    const r = v as Record<string, unknown>;
    if (typeof r.month !== 'string' || !MONTH.test(r.month)) continue;
    const m: MonthMark = { month: r.month };
    if (ISO(r.closedAt)) m.closedAt = r.closedAt;
    if (ISO(r.reopenedAt)) m.reopenedAt = r.reopenedAt;
    const s = r.snapshot as Record<string, unknown> | undefined;
    if (s && typeof s === 'object' && ISO(s.at) && money(s.moneyIn) && money(s.spending) && money(s.netWorth)) {
      m.snapshot = { at: s.at, moneyIn: s.moneyIn, spending: s.spending, netWorth: s.netWorth };
    }
    by.set(m.month, m);
  }
  return [...by.values()].sort((a, b) => (a.month < b.month ? -1 : 1));
}
