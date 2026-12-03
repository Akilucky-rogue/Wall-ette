/**
 * What a document read at Import adds to the ledger's settings (from
 * 1.15.0): the lender's split of EMIs, values read from statements, a
 * loan's year, investments as a CAS listed them, the year's TDS from the AIS. Saved together, so a document is applied whole or not at
 * all; reading the same document again replaces what it gave before.
 *
 * Pure, so scripts/check-documents.mjs runs it in Node.
 */
import type { Clearing } from '../ledger/clearings';
import type { LedgerSettings, Valuation } from '../ledger/ledgerSettings';
import { interestFieldOf } from '../ledger/evidence';
import type { LoanYear } from '../ledger/terms';
import { LENDER_ID, type LenderPlan } from './applyLender';
import type { LenderDocument } from './lenderStatement';
import type { CasDocument } from './casStatement';
import type { CasPlan } from './applyCas';
import type { AisDocument } from './aisStatement';
import type { AisPlan } from './applyAis';
import type { TdsYear } from '../ledger/tds';
import { withHoldings, type HoldingSnapshot } from '../ledger/holdings';

/** A document Import read that isn't a statement of entries. */
export type OtherDocument = { kind: 'lender'; doc: LenderDocument } | { kind: 'cas'; doc: CasDocument } | { kind: 'ais'; doc: AisDocument };

export interface DocumentChanges {
  clearings: Clearing[];
  valuations: Valuation[];
  loanYears: LoanYear[];
  /** A loan known only by its payee becomes the kind the lender's paper says (applyLender.ts LenderPlan.move). */
  moveLoan?: LenderPlan['move'];
  /** Investments as a CAS listed them (services/ledger/holdings.ts). */
  holdings?: HoldingSnapshot[];
  /** The year's TDS by kind, from the AIS (services/ledger/tds.ts). */
  tds?: TdsYear[];
}

export const lenderChanges = (plan: LenderPlan): DocumentChanges => ({
  clearings: plan.clearings,
  valuations: [plan.earlier, plan.owed].filter((v): v is Valuation => !!v),
  loanYears: plan.year ? [plan.year] : [],
  ...(plan.move ? { moveLoan: plan.move } : {}),
});

export const casChanges = (plan: CasPlan): DocumentChanges => ({
  clearings: [], valuations: plan.valuations, loanYears: [], holdings: plan.holdings,
});

export const aisChanges = (plan: AisPlan): DocumentChanges => ({ clearings: [], valuations: [], loanYears: [], tds: plan.tds });

/** What was kept for one loan, moved to another: its splits (interest to the new loan's kind), values, terms and years. */
function movedLoan(s: LedgerSettings, from: string, to: string, label: string): LedgerSettings {
  const oldInterest = `expense:${interestFieldOf(from)}`, newInterest = `expense:${interestFieldOf(to)}`;
  return {
    ...s,
    clearings: s.clearings.map(c => (c.parts.some(p => p.key === from)
      ? { ...c, parts: c.parts.map(p => (p.key === from ? { ...p, key: to, label } : p.key === oldInterest ? { ...p, key: newInterest } : p)) }
      : c)),
    valuations: s.valuations.map(v => (v.account === from ? { ...v, account: to, label } : v)),
    loans: s.loans.map(l => (l.account === from ? { ...l, account: to, label } : l)),
    loanYears: s.loanYears.map(y => (y.account === from ? { ...y, account: to, label } : y)),
  };
}

/** The ledger's settings with a document's changes: each replaces what an earlier reading gave the same entry, day or year. */
export function withDocument(before: LedgerSettings, c: DocumentChanges): LedgerSettings {
  const s = c.moveLoan ? movedLoan(before, c.moveLoan.from, c.moveLoan.to, c.moveLoan.label) : before;
  const ids = new Set(c.clearings.map(x => x.id));
  const entries = new Set(c.clearings.flatMap(x => x.entries));
  return {
    ...s,
    clearings: [...s.clearings.filter(x => !ids.has(x.id) && !(x.id.startsWith(LENDER_ID) && x.entries.some(e => entries.has(e)))), ...c.clearings],
    valuations: [...s.valuations.filter(v => !c.valuations.some(n => n.id === v.id || (n.account === v.account && n.date === v.date))), ...c.valuations],
    loanYears: [...s.loanYears.filter(y => !c.loanYears.some(n => n.account === y.account && n.year === y.year)), ...c.loanYears],
    holdings: c.holdings?.length ? withHoldings(s.holdings, c.holdings) : s.holdings,
    // An AIS read again replaces the year's: every kind it gave before, so a kind it no longer lists goes.
    tds: c.tds?.length
      ? [...s.tds.filter(t => !(t.source === 'ais' && c.tds!.some(n => n.year === t.year))), ...c.tds]
      : s.tds,
  };
}
