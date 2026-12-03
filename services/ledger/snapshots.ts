// ═══════════════════════════════════════════════════════════════
// MONTH STATEMENTS — a month's reports as a copy carries them (1.15.0)
// ═══════════════════════════════════════════════════════════════
//
// The owner (3 Dec 2026): Vault's "Shared" is "the statements of someone
// who shares with you", and "Family" the household's. Neither viewer has
// the other person's ledger, so the person's own device works out each
// month's statements (reports.ts, budget.ts) and writes them with the
// copy: the share's (services/sharedCopy.ts) or the family's
// (services/familyShare.ts). Vault shows them as it shows your own.
//
// What a level carries (the owner's Shared levels):
//   Balances      net worth (its lines, how each is known, the bridge)
//   Summary       and cash flow and budget
//   Every entry   all three (the entries and the tax pack go apart)
//
// Never an account's number: net worth's lines lose their accounts, and a
// statement's tie to the bank names the account as the copy names it.
//
// Pure, no React or Firebase: the check scripts run it in Node.

import type { Level } from '../shareTypes';
import {
  assetMix, budgetActuals, cashFlow, monthRange, netWorth, statementTies, worthBridge,
  type BudgetActuals, type CashFlowReport, type MixSlice, type NetWorthReport, type ReportBook, type WorthBridge,
} from './reports';
import { budgetAlerts, budgetReport, daysGone, type BudgetAlert, type BudgetPlan, type BudgetReport, type MonthState } from './budget';
import type { PeriodWaits } from './reviewQueue';

/** A month's tie of the books to a bank statement, with the account as the copy names it. */
export interface CopyTie {
  account: string;
  day: string;
  bank: number;
  books: number;
  ties: boolean;
}

export interface MonthStatements {
  month: string;
  /** The last day reported: the month's last, or the day of the copy in a month still running. */
  asOf: string;
  running: boolean;
  /** Closed, reopened or revised, as the person's own Vault says. */
  status: MonthState;
  /** Net worth at `asOf`, its lines without their accounts. */
  nw: NetWorthReport;
  bridge: WorthBridge;
  /** What keeps the month Provisional: counts and amounts, never which entries. */
  waits: PeriodWaits;
  /** From Summary up. */
  cf?: CashFlowReport;
  ties?: CopyTie[];
  budget?: { report: BudgetReport; alerts: BudgetAlert[]; over: boolean };
}

export interface StatementsInput {
  book: ReportBook;
  plan: BudgetPlan;
  month: string;
  today: string;
  level: Level;
  status: MonthState;
  /** What keeps the days Provisional (reviewQueue.ts periodWaits). */
  waitsOf: (from: string, to: string) => PeriodWaits;
  /** Each bank account's statements with a closing balance, as the ledger names it. */
  statements: readonly { account: string; to: string; closing: number }[];
  /** An account's name as the copy shows it (no number); null leaves its tie out. */
  nameOf: (ledgerKey: string) => string | null;
}

/** Net worth without the ledger keys of its lines' accounts. */
export const withoutAccounts = (nw: NetWorthReport): NetWorthReport => ({
  ...nw,
  assets: { ...nw.assets, lines: nw.assets.lines.map(l => ({ ...l, accounts: [] })) },
  liabilities: { ...nw.liabilities, lines: nw.liabilities.lines.map(l => ({ ...l, accounts: [] })) },
});

/** A month's statements at a level, from the person's own ledger. */
export function monthStatements(i: StatementsInput): MonthStatements {
  const { from, to } = monthRange(i.month);
  const running = to >= i.today && from <= i.today;
  const asOf = to > i.today ? i.today : to;
  const out: MonthStatements = {
    month: i.month,
    asOf,
    running,
    status: i.status,
    nw: withoutAccounts(netWorth(i.book, asOf)),
    bridge: worthBridge(i.book, from, asOf),
    waits: i.waitsOf(from, to),
  };
  if (i.level === 'balances') return out;
  out.cf = cashFlow(i.book, from, to);
  out.ties = statementTies(i.book, i.statements, to)
    .filter(t => t.day >= from)
    .flatMap(t => {
      const account = i.nameOf(t.account);
      return account ? [{ account, day: t.day, bank: t.bank, books: t.books, ties: t.ties }] : [];
    });
  const gone = daysGone(i.month, i.today);
  out.budget = {
    report: budgetReport(i.plan, budgetActuals(i.book, from, to), i.month, i.today, i.book.chart),
    alerts: budgetAlerts(i.book, i.plan, i.month),
    over: gone.gone >= gone.days,
  };
  return out;
}

/** An empty cash flow for a month a copy doesn't have (the month before the first shared). */
export function noCashFlow(month: string): CashFlowReport {
  const { from, to } = monthRange(month);
  const none = { total: 0, lines: [] };
  return {
    from, to, moneyIn: none, spending: none, surplus: 0, savingsRate: null,
    investing: { ...none, bought: 0, sold: 0 }, lending: { ...none, given: 0, recovered: 0 },
    financing: { ...none, borrowed: 0, repaid: 0, swipes: 0, billsPaid: 0 },
    awaiting: { total: 0, status: 'confirmed' }, added: 0, netCash: 0, opening: 0, closing: 0, ties: true, provisional: false,
  };
}

/** No waits: a month a copy doesn't say anything about. */
export const NO_WAITS: PeriodWaits = { unsorted: { count: 0, amount: 0, outCount: 0, inCount: 0 }, waiting: {}, count: 0, amount: 0 };

/** Net worth's 12 months from the months a copy holds, oldest first; months it doesn't hold are left out. */
export function trendOf(byMonth: ReadonlyMap<string, MonthStatements>, months: readonly string[]): { month: string; total: number }[] {
  return months.flatMap(m => {
    const s = byMonth.get(m);
    return s ? [{ month: m, total: s.nw.total }] : [];
  });
}

export const mixOf = (s: MonthStatements): MixSlice[] => assetMix(s.nw);

// ── The household (Vault › Family) ──────────────────────────────────────────
//
// The owner (3 Dec 2026): "Family: the household (members who share with
// it; moves between them cancel out)", and "Family net worth: its own
// switch per member, off by default". Each member's device writes its
// month (services/familyShare.ts) with these; Vault adds them up.

/** What a member's month carries for the household, rupees throughout. */
export interface MemberStatements {
  month: string;
  asOf: string;
  status: MonthState;
  cf: CashFlowReport;
  /** Spending by budget line, its fields as a plain object. */
  actuals: { lines: { key: string; label: string; actual: number; tracked: number; fields: Record<string, number> }[]; total: number };
  /** Paid to the household's other members (Family Support Given to one of them), and received from them. */
  toHousehold: number;
  fromHousehold: number;
  waits: PeriodWaits;
  /** Only with the member's family net worth switch on. */
  nw?: NetWorthReport;
  bridge?: WorthBridge;
}

/** Family Support Given's own budget line, and the money-in line support received is on. */
export const FAMILY_SUPPORT_LINE = 'line:OUT-043';

export interface MemberInput {
  book: ReportBook;
  month: string;
  today: string;
  status: MonthState;
  waitsOf: (from: string, to: string) => PeriodWaits;
  /** Paid to and received from the household's other members in the month, rupees (worked out from the entries). */
  toHousehold: number;
  fromHousehold: number;
  /** The member's family net worth switch. */
  worth: boolean;
}

export function memberStatements(i: MemberInput): MemberStatements {
  const { from, to } = monthRange(i.month);
  const asOf = to > i.today ? i.today : to;
  const a = budgetActuals(i.book, from, to);
  const out: MemberStatements = {
    month: i.month, asOf, status: i.status,
    cf: cashFlow(i.book, from, to),
    actuals: { lines: a.lines.map(l => ({ key: l.key, label: l.label, actual: l.actual, tracked: l.tracked, fields: Object.fromEntries(l.fields) })), total: a.total },
    toHousehold: i.toHousehold, fromHousehold: i.fromHousehold,
    waits: i.waitsOf(from, to),
  };
  if (i.worth) {
    out.nw = withoutAccounts(netWorth(i.book, asOf));
    out.bridge = worthBridge(i.book, from, asOf);
  }
  return out;
}

const r2 = (v: number) => Math.round(v * 100) / 100;
const RANK: Readonly<Record<string, number>> = { reconciled: 0, confirmed: 1, estimated: 2, provisional: 3, stale: 4 };
const weakest = <T extends string>(a: T, b: T): T => ((RANK[b] ?? 0) > (RANK[a] ?? 0) ? b : a);

/** Lines added up by key, each with the weakest status. */
function sumLines<L extends { key: string; amount: number; status: string }>(lists: readonly (readonly L[])[]): L[] {
  const by = new Map<string, L>();
  for (const list of lists) {
    for (const l of list) {
      const have = by.get(l.key);
      by.set(l.key, have ? { ...have, amount: r2(have.amount + l.amount), status: weakest(have.status, l.status) } : { ...l });
    }
  }
  return [...by.values()].filter(l => l.amount !== 0);
}

function sumSection<S extends { total: number; lines: { key: string; label: string; amount: number; status: LineStatusLike }[] }>(list: readonly S[], pick: (s: S) => Record<string, number>): S {
  const first = list[0];
  const out = { ...first, total: r2(list.reduce((t, s) => t + s.total, 0)), lines: sumLines(list.map(s => s.lines)) } as S;
  const extra = pick(first);
  for (const k of Object.keys(extra)) (out as Record<string, unknown>)[k] = r2(list.reduce((t, s) => t + (pick(s)[k] ?? 0), 0));
  return out;
}
type LineStatusLike = CashFlowReport['moneyIn']['lines'][number]['status'];

/** The household's cash flow: everyone's added up, money between them taken out of both money in and spending. */
export function householdCashFlow(members: readonly MemberStatements[]): CashFlowReport {
  const cfs = members.map(m => m.cf);
  const first = cfs[0];
  const toHousehold = r2(members.reduce((t, m) => t + m.toHousehold, 0));
  const fromHousehold = r2(members.reduce((t, m) => t + m.fromHousehold, 0));
  const moneyIn = sumSection(cfs.map(c => c.moneyIn), () => ({}));
  const spending = sumSection(cfs.map(c => c.spending), () => ({}));
  // Moves between members: neither the household's income nor its spending.
  const less = (s: typeof spending, key: string | null, by: number) => {
    if (by <= 0) return s;
    const lines = s.lines.map(l => (key === null ? l : l.key === key ? { ...l, amount: r2(l.amount - by) } : l)).filter(l => l.amount !== 0);
    return { ...s, total: r2(s.total - by), lines };
  };
  const inn = less(moneyIn, moneyIn.lines.find(l => /other money in/i.test(l.label))?.key ?? null, fromHousehold);
  const out = less(spending, FAMILY_SUPPORT_LINE, toHousehold);
  const surplus = r2(inn.total - out.total);
  const sum = (f: (c: CashFlowReport) => number) => r2(cfs.reduce((t, c) => t + f(c), 0));
  const awaitingStatus = cfs.reduce((s, c) => weakest(s, c.awaiting.status), first.awaiting.status);
  // What the moves took out of both sides goes on the money moved: the net change in cash is everyone's.
  const internal = r2((fromHousehold - toHousehold));
  return {
    from: first.from, to: first.to,
    moneyIn: inn, spending: out, surplus,
    savingsRate: inn.total > 0 ? surplus / inn.total : null,
    investing: sumSection(cfs.map(c => c.investing), s => ({ bought: s.bought, sold: s.sold })),
    lending: sumSection(cfs.map(c => c.lending), s => ({ given: s.given, recovered: s.recovered })),
    financing: sumSection(cfs.map(c => c.financing), s => ({ borrowed: s.borrowed, repaid: s.repaid, swipes: s.swipes, billsPaid: s.billsPaid })),
    awaiting: { total: sum(c => c.awaiting.total), status: awaitingStatus },
    added: r2(sum(c => c.added) + internal),
    netCash: sum(c => c.netCash),
    opening: sum(c => c.opening),
    closing: sum(c => c.closing),
    ties: cfs.every(c => c.ties),
    provisional: cfs.some(c => c.provisional),
  };
}

/** The household's net worth from the members who share theirs; null when nobody does. */
export function householdNetWorth(members: readonly MemberStatements[], asOf: string): { nw: NetWorthReport; bridge: WorthBridge } | null {
  const sharing = members.filter(m => m.nw && m.bridge);
  if (!sharing.length) return null;
  const nws = sharing.map(m => m.nw!);
  const lines = (pick: (n: NetWorthReport) => NetWorthReport['assets']['lines']) => {
    const by = new Map<string, NetWorthReport['assets']['lines'][number]>();
    for (const n of nws) for (const l of pick(n)) {
      const have = by.get(l.key);
      by.set(l.key, have ? {
        ...have, amount: r2(have.amount + l.amount),
        asOf: have.asOf && l.asOf ? (have.asOf > l.asOf ? have.asOf : l.asOf) : have.asOf ?? l.asOf,
        basis: [...new Set([...have.basis.split(', '), ...l.basis.split(', ')])].join(', '),
        status: weakest(have.status, l.status),
      } : { ...l });
    }
    return [...by.values()];
  };
  const assets = lines(n => n.assets.lines);
  const liabilities = lines(n => n.liabilities.lines);
  const sum = (f: (n: NetWorthReport) => number) => r2(nws.reduce((t, n) => t + f(n), 0));
  const bridges = sharing.map(m => m.bridge!);
  const b = (f: (x: WorthBridge) => number) => r2(bridges.reduce((t, x) => t + f(x), 0));
  return {
    nw: {
      asOf, assets: { total: sum(n => n.assets.total), lines: assets }, liabilities: { total: sum(n => n.liabilities.total), lines: liabilities },
      awaiting: sum(n => n.awaiting), total: sum(n => n.total), provisional: nws.some(n => n.provisional),
    },
    bridge: {
      from: bridges[0].from, to: bridges[0].to, opening: b(x => x.opening), surplus: b(x => x.surplus), realised: b(x => x.realised),
      unrealised: b(x => x.unrealised), added: b(x => x.added), closing: b(x => x.closing), holds: bridges.every(x => x.holds),
    },
  };
}

/** The household's actual spending by budget line, money to members out of Family Support. */
export function householdActuals(members: readonly MemberStatements[]): BudgetActuals {
  const by = new Map<string, { key: string; label: string; actual: number; tracked: number; fields: Map<string, number> }>();
  for (const m of members) for (const l of m.actuals.lines) {
    const have = by.get(l.key) ?? { key: l.key, label: l.label, actual: 0, tracked: 0, fields: new Map<string, number>() };
    have.actual = r2(have.actual + l.actual);
    have.tracked = r2(have.tracked + l.tracked);
    for (const [k, v] of Object.entries(l.fields)) have.fields.set(k, r2((have.fields.get(k) ?? 0) + v));
    by.set(l.key, have);
  }
  const support = by.get(FAMILY_SUPPORT_LINE);
  const toHousehold = r2(members.reduce((t, m) => t + m.toHousehold, 0));
  if (support && toHousehold > 0) {
    support.actual = r2(Math.max(0, support.actual - toHousehold));
    const given = support.fields.get('OUT-043');
    if (given !== undefined) support.fields.set('OUT-043', r2(Math.max(0, given - toHousehold)));
  }
  const lines = [...by.values()].filter(l => l.actual !== 0 || l.tracked !== 0).sort((x, y) => y.actual + y.tracked - (x.actual + x.tracked));
  return { lines, total: r2(lines.reduce((t, l) => t + l.actual + l.tracked, 0)) };
}

/** A month of the household as Vault shows it: cash flow, the household's budget, and net worth if anyone shares theirs. */
export function householdMonth(members: readonly MemberStatements[], plan: BudgetPlan, month: string, today: string): MonthStatements | null {
  if (!members.length) return null;
  const { from, to } = monthRange(month);
  const asOf = to > today ? today : to;
  const cf = householdCashFlow(members);
  const worth = householdNetWorth(members, asOf);
  const waits = members.map(m => m.waits).reduce((a, w) => {
    const waiting = { ...a.waiting };
    for (const [k, v] of Object.entries(w.waiting) as [keyof PeriodWaits['waiting'], NonNullable<PeriodWaits['waiting'][keyof PeriodWaits['waiting']]>][]) {
      const have = waiting[k];
      waiting[k] = have ? { count: have.count + v.count, amount: r2(have.amount + v.amount), inCount: have.inCount + v.inCount } : { ...v };
    }
    return {
      unsorted: {
        count: a.unsorted.count + w.unsorted.count, amount: r2(a.unsorted.amount + w.unsorted.amount),
        outCount: a.unsorted.outCount + w.unsorted.outCount, inCount: a.unsorted.inCount + w.unsorted.inCount,
      },
      waiting, count: a.count + w.count, amount: r2(a.amount + w.amount),
    };
  }, NO_WAITS);
  const gone = daysGone(month, today);
  const status: MonthState = {
    covered: members.every(m => m.status.covered), closed: members.every(m => m.status.closed),
    reopened: members.some(m => m.status.reopened), revised: members.some(m => m.status.revised),
  };
  return {
    month, asOf, running: from <= today && today <= to, status,
    nw: worth?.nw ?? { asOf, assets: { total: 0, lines: [] }, liabilities: { total: 0, lines: [] }, awaiting: 0, total: 0, provisional: false },
    bridge: worth?.bridge ?? { from, to: asOf, opening: 0, surplus: 0, realised: 0, unrealised: 0, added: 0, closing: 0, holds: true },
    waits, cf,
    budget: { report: budgetReport(plan, householdActuals(members), month, today), alerts: [], over: gone.gone >= gone.days },
  };
}
