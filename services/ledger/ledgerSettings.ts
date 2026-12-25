// ═══════════════════════════════════════════════════════════════
// LEDGER SETTINGS — what the ledger keeps beside the entries (1.15.0)
// ═══════════════════════════════════════════════════════════════
//
// One document per wallet, `settings/ledger` (the preferences document stays
// small): clearings (what money awaiting evidence turned out to be), counts
// of Cash and wallets, values set for what's owned and owed (Net worth's
// Update values), the budget plan (services/ledger/budget.ts) and the months'
// log (closed, reopened, and their numbers when they closed); from the
// documents read, loans' years (interest certificates), investments as a
// CAS listed them and TDS by year (typed, or read from the AIS).
//
// No React or Firebase imports: the check scripts run it in Node.

import { asClearings, type Clearing } from './clearings';
import { asBudgetPlan, asMonthMarks, EMPTY_PLAN, type BudgetPlan, type MonthMark } from './budget';
import type { CashCount } from './wallet';
import { asHoldings, type HoldingSnapshot } from './holdings';
import { asTdsYears, type TdsYear } from './tds';
import { asDepositTerms, asLoanTerms, asLoanYears, type DepositTerms, type LoanTerms, type LoanYear } from './terms';

/**
 * What something owned was worth, or what's owed on a loan, at a day's end
 * (Update values). The first value of something the books hold nothing of,
 * and a kind's first CAS, is an opening balance; later ones are changes in
 * value (an asset) or the lender's correction (a loan).
 */
export interface Valuation {
  id: string;
  /** A ledger account's key: 'asset:owned:property:flat', 'asset:holding:mutualFund', 'liability:homeLoan:hdfc'. */
  account: string;
  /** Its own name ("Flat in Andheri"), for one with no entries yet. */
  label?: string;
  /** Rupees: what it was worth, or what's owed. */
  value: number;
  date: string;
  /** Read from a statement (Reconciled) or your estimate (Estimated). */
  basis: 'statement' | 'estimate';
  /**
   * The kind's holdings together ('asset:holding:mutualFund' and every
   * 'asset:holding:mutualFund:…'): a CAS values what a kind is worth in all,
   * whatever accounts its purchases went to (services/ledger/holdings.ts).
   */
  group?: true;
}

export interface LedgerSettings {
  clearings: Clearing[];
  counts: CashCount[];
  valuations: Valuation[];
  budget: BudgetPlan;
  months: MonthMark[];
  /** Loans' and deposits' terms (services/ledger/terms.ts), each given once. */
  loans: LoanTerms[];
  deposits: DepositTerms[];
  /** A year's interest on a loan, from its interest certificate: the ledger's year is made to match (terms.ts LoanYear). */
  loanYears: LoanYear[];
  /** Investments as a CAS listed them, by kind (holdings.ts). */
  holdings: HoldingSnapshot[];
  /** TDS by year and kind of income, typed for the year or read from the AIS (tds.ts). */
  tds: TdsYear[];
}

export const EMPTY_LEDGER: LedgerSettings = { clearings: [], counts: [], valuations: [], budget: EMPTY_PLAN, months: [], loans: [], deposits: [], loanYears: [], holdings: [], tds: [] };

const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** Cash, a bank account's key, or a wallet's ledger key ('liquid:wallet:paytm'). */
const ACCOUNT = /^(cash|[a-z0-9-]+(:[A-Za-z0-9-]{1,60}){1,3})$/;

/** Counts read back; anything malformed is left out, one per account and day (the last wins). */
export function asCounts(raw: unknown): CashCount[] {
  if (!Array.isArray(raw)) return [];
  const byKey = new Map<string, CashCount>();
  for (const v of raw.slice(-2000)) {
    if (!v || typeof v !== 'object') continue;
    const r = v as Record<string, unknown>;
    if (typeof r.account !== 'string' || !ACCOUNT.test(r.account)) continue;
    if (typeof r.date !== 'string' || !DAY.test(r.date)) continue;
    if (typeof r.amount !== 'number' || !Number.isFinite(r.amount) || r.amount < 0 || r.amount > 1e12) continue;
    byKey.set(`${r.account}|${r.date}`, { account: r.account, date: r.date, amount: Math.round(r.amount * 100) / 100 });
  }
  return [...byKey.values()].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

const VALUED = /^(asset:(holding|owned):[A-Za-z]+(:[a-z0-9-]{1,60})?|liability:[A-Za-z]+(:[a-z0-9-]{1,60})?)$/;
const ID = /^[A-Za-z0-9_-]{1,64}$/;

/** Values read back; anything malformed is left out, one per account and day (the last wins). */
export function asValuations(raw: unknown): Valuation[] {
  if (!Array.isArray(raw)) return [];
  const byKey = new Map<string, Valuation>();
  for (const v of raw.slice(-2000)) {
    if (!v || typeof v !== 'object') continue;
    const r = v as Record<string, unknown>;
    if (typeof r.id !== 'string' || !ID.test(r.id)) continue;
    if (typeof r.account !== 'string' || !VALUED.test(r.account)) continue;
    if (typeof r.date !== 'string' || !DAY.test(r.date)) continue;
    if (typeof r.value !== 'number' || !Number.isFinite(r.value) || r.value < 0 || r.value > 1e12) continue;
    const label = typeof r.label === 'string' ? r.label.replace(/\s+/g, ' ').trim().slice(0, 40) : '';
    byKey.set(`${r.account}|${r.date}`, {
      id: r.id, account: r.account, value: Math.round(r.value * 100) / 100, date: r.date,
      basis: r.basis === 'statement' ? 'statement' : 'estimate', ...(label ? { label } : {}),
      ...(r.group === true && /^asset:holding:[A-Za-z]+$/.test(r.account) ? { group: true as const } : {}),
    });
  }
  return [...byKey.values()].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

/** The ledger's settings read back from the document, this device's copy or a backup. */
export function asLedgerSettings(raw: unknown): LedgerSettings {
  if (!raw || typeof raw !== 'object') return EMPTY_LEDGER;
  const r = raw as Record<string, unknown>;
  return {
    clearings: asClearings(r.clearings), counts: asCounts(r.counts), valuations: asValuations(r.valuations),
    budget: asBudgetPlan(r.budget), months: asMonthMarks(r.months), loans: asLoanTerms(r.loans), deposits: asDepositTerms(r.deposits),
    loanYears: asLoanYears(r.loanYears), holdings: asHoldings(r.holdings), tds: asTdsYears(r.tds),
  };
}
