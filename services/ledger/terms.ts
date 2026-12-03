// ═══════════════════════════════════════════════════════════════
// TERMS — a loan's schedule and a deposit's interest (1.15.0)
// ═══════════════════════════════════════════════════════════════
//
// The framework's Clearing sheet: an EMI waits in Clearing: Loan Payments
// until the lender's split; "after 45 days: split from schedule, labelled
// Estimated; reconcile yearly". An FD's maturity waits in FD Maturity;
// "after 45 days: split from FD terms, labelled Estimated". The owner (3 Dec
// 2026): loans "Both" (lender statements and EMIs split from the loan's
// details); FDs "ask the rate and maturity once, optional; skipped, an FD
// stays at the amount placed".
//
// So a loan's terms (amount, yearly rate, months, first EMI) give a
// schedule, and each EMI still waiting after 45 days is split by it:
// interest on what was owed, the rest principal (an Estimated clearing that
// the lender's numbers replace). A deposit's terms (amount, rate, start,
// maturity) give the interest earned to any day: added to the deposit each
// month end as interest income (Indian FD interest is taxed as it accrues,
// and the AIS reports it so), Estimated; its maturity credit, after 45
// days, returns the deposit with what it earned: any more is interest; less
// is the bank's rounding, or beyond a few rupees TDS held back.
//
// Pure, in paise inside and rupees outside: the check scripts run it in Node.

import type { Clearing } from './clearings';
import { interestFieldOf } from './evidence';

/** What waiting money gets an estimate after (the framework's 45 days). */
export const ESTIMATE_AFTER_DAYS = 45;

export interface LoanTerms {
  id: string;
  /** The loan's ledger account: 'liability:homeLoan:sample-bank' (what Review's split names). */
  account: string;
  /** Its own name ("Home loan, Sample Bank"). */
  label?: string;
  /** Rupees lent. */
  principal: number;
  /** The yearly rate, in %. */
  rate: number;
  /** Months to repay. */
  months: number;
  /** The first EMI's day, YYYY-MM-DD. */
  firstEmi: string;
  /** The EMI, when the lender's differs from the formula's (rupees). */
  emi?: number;
}

export interface DepositTerms {
  id: string;
  /** The deposit's holding: 'asset:holding:bankFd:…' (or corporateFd). */
  account: string;
  label?: string;
  /** Rupees placed. */
  principal: number;
  /** The yearly rate, in %. */
  rate: number;
  /** Placed and due, YYYY-MM-DD. */
  start: string;
  maturity: string;
  /** Compounded each quarter (most bank FDs) or simple interest. */
  compounding?: 'quarterly' | 'simple';
}

const DAY_MS = 86_400_000;
const days = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY_MS);
const P = (rupees: number) => Math.round(rupees * 100);
const addMonths = (day: string, n: number): string => {
  const y = Number(day.slice(0, 4)), m = Number(day.slice(5, 7)) - 1, d = Number(day.slice(8, 10));
  const last = new Date(Date.UTC(y, m + n + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m + n, Math.min(d, last))).toISOString().slice(0, 10);
};

/** The EMI for an amount, a yearly rate and months, in rupees to the paisa (the reducing-balance formula). */
export function emiOf(principal: number, ratePct: number, months: number): number {
  if (months <= 0) return 0;
  const r = ratePct / 1200;
  if (r === 0) return Math.round((principal / months) * 100) / 100;
  const f = Math.pow(1 + r, months);
  return Math.round(((principal * r * f) / (f - 1)) * 100) / 100;
}

export interface ScheduleRow {
  /** The installment's number, from 1. */
  n: number;
  due: string;
  /** Rupees. */
  emi: number;
  interest: number;
  principal: number;
  /** Still owed after it. */
  balance: number;
}

/** A loan's schedule: each EMI's interest (on what was owed) and principal, to the last. */
export function loanSchedule(t: LoanTerms): ScheduleRow[] {
  const emi = P(t.emi && t.emi > 0 ? t.emi : emiOf(t.principal, t.rate, t.months));
  const r = t.rate / 1200;
  let owed = P(t.principal);
  const rows: ScheduleRow[] = [];
  for (let n = 1; n <= Math.min(t.months, 600) && owed > 0; n++) {
    const interest = Math.round(owed * r);
    const last = n === t.months || emi - interest >= owed;
    const principal = last ? owed : Math.max(0, emi - interest);
    owed -= principal;
    rows.push({ n, due: addMonths(t.firstEmi, n - 1), emi: (principal + interest) / 100, interest: interest / 100, principal: principal / 100, balance: owed / 100 });
  }
  return rows;
}

/**
 * How an EMI paid on `day` splits by the schedule: the installment due
 * nearest that day gives the interest (on what was owed then); the rest of
 * what was paid is principal (never below zero, nor above what was owed).
 */
export function splitFromSchedule(t: LoanTerms, day: string, paid: number): { principal: number; interest: number } | null {
  const rows = loanSchedule(t);
  if (rows.length === 0) return null;
  let best = rows[0];
  for (const row of rows) if (Math.abs(days(row.due, day)) < Math.abs(days(best.due, day))) best = row;
  if (Math.abs(days(best.due, day)) > 45) return null;
  const interest = Math.min(P(paid), P(best.interest));
  return { interest: interest / 100, principal: (P(paid) - interest) / 100 };
}

/** What a deposit has earned by the end of `day` (rupees, to the paisa): from its start, to its maturity at most. */
export function depositInterest(t: DepositTerms, day: string): number {
  const end = day < t.maturity ? day : t.maturity;
  const d = days(t.start, end);
  if (d <= 0) return 0;
  const r = t.rate / 100;
  const p = P(t.principal);
  if (t.compounding === 'simple') return Math.round((p * r * d) / 365) / 100;
  // Quarterly compounding, as banks pay it: whole quarters compounded, then simple interest for the days left.
  const quarters = Math.floor(d / 91.25);
  const grown = p * Math.pow(1 + r / 4, quarters);
  const rest = d - quarters * 91.25;
  return Math.round(grown * (1 + (r * rest) / 365) - p) / 100;
}

/** The deposit's interest month by month, to `today`: what each month end adds (Estimated, booked as interest income). */
export function depositAccruals(t: DepositTerms, today: string): { date: string; amount: number }[] {
  const out: { date: string; amount: number }[] = [];
  let had = 0;
  let month = `${t.start.slice(0, 7)}-01`;
  const stop = today < t.maturity ? today : t.maturity;
  for (let i = 0; i < 600; i++) {
    const end = addMonths(month, 1);
    const last = new Date(Date.parse(`${end}T00:00:00Z`) - DAY_MS).toISOString().slice(0, 10);
    const day = last < stop ? last : stop;
    const total = P(depositInterest(t, day));
    if (total > had) out.push({ date: day, amount: (total - had) / 100 });
    had = total;
    if (day >= stop) break;
    month = end;
  }
  return out;
}

/** A waiting entry an estimate may explain: its id, day, amount, field and the loan or deposit it's for. */
export interface WaitingEntry {
  id: string;
  date: string;
  amount: number;
  field: string;
  /** The loan account an EMI pays (evidence.ts loanOf). */
  loan?: string;
}

/**
 * Estimates for money that has waited 45 days or more: an EMI split by its
 * loan's schedule; an FD maturity split into the deposit (with what it
 * earned, as already booked) and any rest as interest. Entries something
 * already explains are left alone; so is anything without terms.
 */
export function scheduleClearings(
  waiting: readonly WaitingEntry[],
  loans: readonly LoanTerms[],
  deposits: readonly DepositTerms[],
  today: string,
  explained: ReadonlySet<string> = new Set(),
): Clearing[] {
  const out: Clearing[] = [];
  const loanBy = new Map(loans.map(l => [l.account, l]));
  for (const w of waiting) {
    if (explained.has(w.id) || days(w.date, today) < ESTIMATE_AFTER_DAYS) continue;
    if ((w.field === 'OUT-071' || w.field === 'OUT-072') && w.loan) {
      const t = loanBy.get(w.loan);
      if (!t) continue;
      // An extra payment (OUT-072) is all principal; an EMI splits by the schedule.
      const split = w.field === 'OUT-072' ? { principal: w.amount, interest: 0 } : splitFromSchedule(t, w.date, w.amount);
      if (!split) continue;
      const parts = [
        { key: t.account, amount: split.principal, ...(t.label ? { label: t.label } : {}) },
        ...(split.interest > 0 ? [{ key: `expense:${interestFieldOf(t.account)}`, amount: split.interest }] : []),
      ].filter(p => p.amount !== 0);
      if (parts.length === 0) continue;
      out.push({ id: `sched-${w.id}`.slice(0, 64), entries: [w.id], by: 'estimate', parts, date: w.date, note: "From the loan's schedule" });
    } else if (w.field === 'IN-028' || w.field === 'IN-029') {
      // The deposit maturing nearest this credit, within a fortnight, whose amount it can hold.
      let best: DepositTerms | null = null;
      for (const d of deposits) {
        if (Math.abs(days(d.maturity, w.date)) > 15) continue;
        if (!best || Math.abs(days(d.maturity, w.date)) < Math.abs(days(best.maturity, w.date))) best = d;
      }
      if (!best) continue;
      const carried = P(best.principal) + P(depositInterest(best, best.maturity));
      const paid = P(w.amount);
      if (paid < P(best.principal)) continue;
      // What it earned is already in the deposit (booked month by month), so the deposit comes back whole.
      // Paid more: the rest is interest. Paid less: a few rupees is the bank's rounding (less interest);
      // more is most likely TDS held back (a tax credit to claim), until the bank's advice says.
      const diff = paid - carried;
      const parts = [
        { key: best.account, amount: carried / 100, ...(best.label ? { label: best.label } : {}) },
        ...(diff > 0 || (diff < 0 && -diff <= 1000) ? [{ key: 'income:IN-008', amount: diff / 100 }] : []),
        ...(diff < 0 && -diff > 1000 ? [{ key: 'asset:tax-credit', amount: diff / 100 }] : []),
      ];
      out.push({ id: `sched-${w.id}`.slice(0, 64), entries: [w.id], by: 'estimate', parts, date: w.date, note: "From the deposit's terms" });
    }
  }
  return out;
}

const ID = /^[A-Za-z0-9_-]{1,64}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const LOAN_KEY = /^liability:[A-Za-z]+(:[a-z0-9-]{1,60})?$/;
const DEPOSIT_KEY = /^asset:holding:(bankFd|corporateFd)(:[a-z0-9-]{1,60})?$/;
const num = (v: unknown, max: number): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= max;
const label = (v: unknown) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, 40) : '');

/** Loans' terms read back; anything malformed is left out, one per loan. */
export function asLoanTerms(raw: unknown): LoanTerms[] {
  if (!Array.isArray(raw)) return [];
  const by = new Map<string, LoanTerms>();
  for (const v of raw.slice(0, 200)) {
    if (!v || typeof v !== 'object') continue;
    const r = v as Record<string, unknown>;
    if (typeof r.id !== 'string' || !ID.test(r.id) || typeof r.account !== 'string' || !LOAN_KEY.test(r.account)) continue;
    if (!num(r.principal, 1e11) || r.principal <= 0 || !num(r.rate, 60) || !num(r.months, 600) || r.months < 1) continue;
    if (typeof r.firstEmi !== 'string' || !DAY.test(r.firstEmi)) continue;
    const l = label(r.label);
    by.set(r.account, {
      id: r.id, account: r.account, principal: Math.round(r.principal * 100) / 100, rate: r.rate, months: Math.round(r.months), firstEmi: r.firstEmi,
      ...(num(r.emi, 1e10) && r.emi > 0 ? { emi: Math.round(r.emi * 100) / 100 } : {}), ...(l ? { label: l } : {}),
    });
  }
  return [...by.values()];
}

/** Deposits' terms read back; anything malformed is left out, one per deposit. */
export function asDepositTerms(raw: unknown): DepositTerms[] {
  if (!Array.isArray(raw)) return [];
  const by = new Map<string, DepositTerms>();
  for (const v of raw.slice(0, 500)) {
    if (!v || typeof v !== 'object') continue;
    const r = v as Record<string, unknown>;
    if (typeof r.id !== 'string' || !ID.test(r.id) || typeof r.account !== 'string' || !DEPOSIT_KEY.test(r.account)) continue;
    if (!num(r.principal, 1e11) || r.principal <= 0 || !num(r.rate, 30)) continue;
    if (typeof r.start !== 'string' || !DAY.test(r.start) || typeof r.maturity !== 'string' || !DAY.test(r.maturity) || r.maturity <= r.start) continue;
    const l = label(r.label);
    by.set(r.account, {
      id: r.id, account: r.account, principal: Math.round(r.principal * 100) / 100, rate: r.rate, start: r.start, maturity: r.maturity,
      ...(r.compounding === 'simple' ? { compounding: 'simple' as const } : {}), ...(l ? { label: l } : {}),
    });
  }
  return [...by.values()];
}

/**
 * A loan's year from its interest certificate (from 1.15.0): the interest
 * and principal the lender says were paid in an April-to-March year. The
 * framework: EMIs split from the schedule are Estimated, "reconcile
 * yearly"; the ledger books the difference between the certificate's
 * interest and the year's as a Lender Balance Correction (ADJ-009) on the
 * year's last day.
 */
export interface LoanYear {
  id: string;
  /** The loan's ledger account ('liability:homeLoan:hdfc-bank-4455'). */
  account: string;
  label?: string;
  /** The financial year, '2025-26'. */
  year: string;
  /** Rupees the certificate says were paid as interest, and as principal. */
  interest: number;
  principal: number;
}

const YEAR = /^20\d{2}-\d{2}$/;

/** Loans' years read back; anything malformed is left out, one per loan and year (the last wins). */
export function asLoanYears(raw: unknown): LoanYear[] {
  if (!Array.isArray(raw)) return [];
  const byKey = new Map<string, LoanYear>();
  for (const v of raw.slice(-200)) {
    if (!v || typeof v !== 'object') continue;
    const r = v as Record<string, unknown>;
    if (typeof r.id !== 'string' || !ID.test(r.id)) continue;
    if (typeof r.account !== 'string' || !LOAN_KEY.test(r.account) || r.account.startsWith('liability:card')) continue;
    if (typeof r.year !== 'string' || !YEAR.test(r.year)) continue;
    if (!num(r.interest, 1e11) || !num(r.principal, 1e11)) continue;
    byKey.set(`${r.account}|${r.year}`, {
      id: r.id, account: r.account, year: r.year,
      interest: Math.round(r.interest * 100) / 100, principal: Math.round(r.principal * 100) / 100,
      ...(label(r.label) ? { label: label(r.label) } : {}),
    });
  }
  return [...byKey.values()];
}

/** A financial year's first and last days: '2025-26' → 2025-04-01 to 2026-03-31. */
export const yearDays = (year: string): { from: string; to: string } => {
  const y = Number(year.slice(0, 4));
  return { from: `${y}-04-01`, to: `${y + 1}-03-31` };
};

/** A certificate's year is over by `today` (before then its figures are a projection, kept but not booked). */
export const yearEnded = (year: string, today?: string): boolean => !today || today > yearDays(year).to;

/**
 * The year's EMIs still waiting, split by the loan's interest certificate
 * (the framework's "reconcile yearly"): what it says went to interest and
 * principal, less what evidence already put there, shared across them by
 * amount; an extra payment (OUT-072) is all principal. Cleared with
 * evidence: the year's totals are the lender's.
 */
export function certificateClearings(
  waiting: readonly WaitingEntry[],
  clearings: readonly Clearing[],
  years: readonly LoanYear[],
  explained: ReadonlySet<string>,
  today?: string,
): Clearing[] {
  const out: Clearing[] = [];
  const byId = new Map(waiting.map(w => [w.id, w]));
  for (const y of years) {
    if (!yearEnded(y.year, today)) continue;
    const { from, to } = yearDays(y.year);
    const interestKey = `expense:${interestFieldOf(y.account)}`;
    const inYear = (w: WaitingEntry | undefined): w is WaitingEntry => !!w && w.loan === y.account && w.date >= from && w.date <= to;
    // What evidence already says of the year's EMIs.
    let hadI = 0, hadP = 0;
    for (const c of clearings) {
      if (!c.entries.some(id => inYear(byId.get(id)))) continue;
      for (const p of c.parts) {
        if (p.key === interestKey) hadI += P(p.amount);
        else if (p.key === y.account) hadP += P(p.amount);
      }
    }
    const open = waiting.filter(w => inYear(w) && !explained.has(w.id) && w.amount > 0)
      .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.id < b.id ? -1 : 1));
    if (!open.length) continue;
    const restI = Math.max(0, P(y.interest) - hadI);
    let restP = Math.max(0, P(y.principal) - hadP);
    for (const w of open) if (w.field === 'OUT-072') restP = Math.max(0, restP - P(w.amount));
    // What's left of the year's interest, shared by amount; the certificate's own share when nothing's left.
    const [shareI, shareAll] = restI + restP > 0 ? [restI, restI + restP] : [P(y.interest), P(y.interest) + P(y.principal)];
    const emis = open.filter(w => w.field !== 'OUT-072');
    const paid = emis.reduce((s, w) => s + P(w.amount), 0);
    let interestLeft = shareAll > 0 ? Math.min(paid, Math.round((paid * shareI) / shareAll)) : 0;
    let paidLeft = paid;
    for (const w of open) {
      const amount = P(w.amount);
      let interest = 0;
      if (w.field !== 'OUT-072') {
        interest = paidLeft === amount ? interestLeft : Math.min(amount, Math.round((amount * interestLeft) / paidLeft));
        interestLeft -= interest;
        paidLeft -= amount;
      }
      const parts = [
        { key: y.account, amount: (amount - interest) / 100, ...(y.label ? { label: y.label } : {}) },
        { key: interestKey, amount: interest / 100 },
      ].filter(p => p.amount !== 0);
      out.push({ id: `cert-${w.id}`.slice(0, 64), entries: [w.id], by: 'evidence', parts, date: w.date, note: 'Interest certificate' });
    }
  }
  return out;
}
