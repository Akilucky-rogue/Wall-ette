/**
 * What a lender's document does to the wallet (from 1.15.0): the owner's
 * "Both" for loans: the lender's statement splits the EMIs found in the bank
 * statement, and the loan's details split the rest.
 *
 *   - Each row of a statement (an EMI with its principal and interest)
 *     finds the EMI the wallet holds within ten days and a rupee: evidence
 *     for the money waiting in Clearing: Loan Payments (Reconciled). An EMI
 *     someone already typed the lender's numbers for is left alone; one an
 *     estimate split, or an earlier statement, takes the newer numbers.
 *   - What's owed on the statement's last day is the loan's value then
 *     (Read from a statement), and what was owed after its first row, so
 *     the loan is in net worth from then; the ledger books any difference
 *     as the lender's correction.
 *   - A year's interest certificate is the loan's year (terms.ts LoanYear):
 *     the ledger makes the year's interest the lender's.
 *
 * Which loan: the one the matched EMIs pay; else the wallet's loan with the
 * lender's name, when only one has it; else a new one, named for the lender
 * and the account's last four digits. Numbers only: the document isn't kept.
 *
 * Pure, so scripts/check-documents.mjs runs it in Node.
 */
import type { Transaction } from '../../types';
import type { Clearing } from '../ledger/clearings';
import { interestFieldOf, loanOf } from '../ledger/evidence';
import { payeeName } from '../spend';
import type { Valuation } from '../ledger/ledgerSettings';
import { yearDays, type LoanYear } from '../ledger/terms';
import type { EntryBooking } from '../ledger/wallet';
import type { LenderDocument, LoanRow } from './lenderStatement';

export interface LenderWallet {
  entries: readonly Transaction[];
  /** How each entry is booked (the wallet book's entries). */
  booked: ReadonlyMap<string, Pick<EntryBooking, 'field' | 'status' | 'posts' | 'cleared' | 'rule'>>;
  /** The loans the wallet knows: their ledger accounts and names. */
  loans: readonly { key: string; label?: string }[];
}

export interface LenderPlan {
  /** The loan it's for, and whether the wallet already had it. */
  loan: { key: string; label: string; known: boolean };
  /**
   * The loan the EMIs were booked to, named from their payee alone
   * ('liability:otherLoan:<payee>'), when the lender's paper says what kind
   * it is: it becomes this one, and the payee's rule names it (a rule made
   * for the payee when there's none).
   */
  move?: { from: string; to: string; label: string; rule: { id?: string; match: string } };
  /** The lender's split of each EMI a row matched. */
  clearings: Clearing[];
  /** The rows read, and those that matched no EMI here (paid from elsewhere, or not imported yet). */
  rows: number;
  unmatched: LoanRow[];
  /** What's owed, on the document's day. */
  owed: Valuation | null;
  /** What was owed after its first row, when printed: the loan from then on, not only from its last day. */
  earlier: Valuation | null;
  /** A certificate's year. */
  year: LoanYear | null;
}

/** Loans' kinds: a ledger key 'liability:<kind>…' with one of these is a loan a lender's document can be for. */
const LOAN_KINDS = new Set([
  'homeLoan', 'propertyLoan', 'vehicleLoan', 'goldLoan', 'investmentLoan', 'personalLoan', 'consumerLoan', 'educationLoan', 'otherLoan',
  'familyLoan', 'friendLoan', 'companyLoan', 'privateLoan', 'cardEmi', 'overdraft', 'creditLine', 'bnpl',
]);
export const isLoanKey = (key: string): boolean => {
  const [cls, kind] = key.split(':');
  return cls === 'liability' && LOAN_KINDS.has(kind ?? '');
};

/** The words a lender's EMIs and loans go by, in a bank's narration or a payee's name. */
const LENDER_WORDS: Readonly<Record<string, readonly string[]>> = {
  'State Bank of India': ['sbi', 'state bank'],
  'LIC Housing Finance': ['lic hfl', 'lichfl', 'lic-hfl', 'lic housing', 'lic-housing'],
  'HDFC Bank': ['hdfc'],
  'ICICI Bank': ['icici'],
};
const lenderWords = (lender: string): readonly string[] => LENDER_WORDS[lender] ?? [lender.split(/\s+/)[0].toLowerCase()];

/** Days apart. */
const apart = (a: string, b: string) => Math.abs(Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86_400_000));
const P = (rupees: number) => Math.round(rupees * 100);
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'lender';

/** A short, steady id from any text (FNV-1a): the same document gives the same ids, so reading it again replaces. */
export function steadyId(prefix: string, text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0;
  return `${prefix}${h.toString(36)}`;
}

/** Clearings a document reading made (their ids start so): a newer reading may replace them. */
export const LENDER_ID = 'lnd-';
const replaceable = (cleared: string | undefined) =>
  !cleared || cleared.startsWith('sched-') || cleared.startsWith('cert-') || cleared.startsWith(LENDER_ID);

/** EMIs and extra payments that are the lender's to split. */
function candidates(w: LenderWallet): Transaction[] {
  return w.entries.filter(t => {
    const b = w.booked.get(t.id);
    return !!b && b.posts && (b.field === 'OUT-071' || b.field === 'OUT-072') && replaceable(b.cleared);
  });
}

/** The loan's kind, from the lender's own words. */
export const loanKindOf = (doc: Pick<LenderDocument, 'loanType'>): string => doc.loanType ?? 'otherLoan';

/** Plan what a lender's document changes; null when it gives nothing to use. */
export function planLenderDocument(doc: LenderDocument, w: LenderWallet): LenderPlan | null {
  // Each row to the nearest unused EMI within ten days and a rupee, nearest first.
  const pool = candidates(w);
  const pairs: { row: number; t: Transaction; gap: number }[] = [];
  doc.rows.forEach((r, i) => {
    for (const t of pool) {
      const gap = apart(r.date, t.date.slice(0, 10));
      if (gap <= 10 && Math.abs(P(r.emi) - P(t.amount)) <= 100) pairs.push({ row: i, t, gap });
    }
  });
  pairs.sort((a, b) => a.gap - b.gap || a.row - b.row);
  const usedRow = new Set<number>(), usedEntry = new Set<string>();
  const matched: { row: LoanRow; t: Transaction }[] = [];
  for (const p of pairs) {
    if (usedRow.has(p.row) || usedEntry.has(p.t.id)) continue;
    usedRow.add(p.row);
    usedEntry.add(p.t.id);
    matched.push({ row: doc.rows[p.row], t: p.t });
  }

  // A certificate has no rows: the wallet's EMIs to the lender in its year say which loan it is.
  const words = lenderWords(doc.lender);
  const keyOf = (t: Transaction) => loanOf(t, w.booked.get(t.id)).key;
  const named = (text: string) => { const x = text.toLowerCase(); return words.some(word => x.includes(word)); };
  const days = doc.kind === 'certificate' && doc.year ? yearDays(doc.year) : null;
  const yearly = days
    ? pool.filter(t => t.date.slice(0, 10) >= days.from && t.date.slice(0, 10) <= days.to && named(`${keyOf(t)} ${t.merchant}`))
    : [];
  const paying = [...matched.map(m => m.t), ...yearly];

  // The loan: what those EMIs pay, the one loan named for the lender, or a new one.
  const tally = new Map<string, { n: number; label?: string }>();
  for (const t of paying) {
    const l = loanOf(t, w.booked.get(t.id));
    const c = tally.get(l.key) ?? { n: 0, ...(l.label ? { label: l.label } : {}) };
    c.n++;
    tally.set(l.key, c);
  }
  const byName = w.loans.filter(l => isLoanKey(l.key) && (
    (doc.last4 && (l.key.endsWith(doc.last4) || l.label?.includes(doc.last4))) || named(`${l.key} ${l.label ?? ''}`)));
  const top = [...tally.entries()].sort((a, b) => b[1].n - a[1].n)[0];
  const known = (key: string) => w.loans.find(l => l.key === key);
  const fresh = `liability:${loanKindOf(doc)}:${slug(doc.lender)}${doc.last4 ? `-${doc.last4}` : ''}`;
  const name = `${doc.lender}${doc.last4 ? ` ·${doc.last4}` : ''}`.slice(0, 40);
  let loan = top
    ? { key: top[0], label: known(top[0])?.label ?? top[1].label ?? name, known: true }
    : byName.length === 1
      ? { key: byName[0].key, label: byName[0].label ?? name, known: true }
      : { key: fresh, label: name, known: !!known(fresh) };

  // Rows on another loan's EMIs aren't this one's.
  const mine = matched.filter(m => keyOf(m.t) === loan.key);
  const payers = paying.filter(t => keyOf(t) === loan.key);
  // EMIs whose loan is only their payee's name: the lender's paper says what kind of loan it is.
  let move: LenderPlan['move'];
  const implicit = payers.length > 0 && payers.every(t => !w.booked.get(t.id)?.rule?.account && !t.counter?.startsWith('liability:'));
  if (implicit && doc.loanType && doc.loanType !== 'otherLoan' && loan.key !== fresh) {
    const rule = w.booked.get(payers[0].id)?.rule;
    const match = rule?.match ?? payeeName(payers[0].merchant) ?? '';
    if (match) {
      move = { from: loan.key, to: fresh, label: name, rule: { ...(rule ? { id: rule.id } : {}), match } };
      loan = { key: fresh, label: name, known: !!known(fresh) };
    }
  }
  const interestKey = `expense:${interestFieldOf(loan.key)}`;
  const clearings: Clearing[] = mine.flatMap(({ row, t }) => {
    // The lender's split of what the bank says moved: any rupee between them is interest's.
    const paid = P(t.amount);
    const principal = Math.min(paid, P(row.principal));
    const parts = [
      { key: loan.key, amount: principal / 100, label: loan.label },
      { key: interestKey, amount: (paid - principal) / 100 },
    ].filter(p => p.amount !== 0);
    return parts.length ? [{ id: steadyId(LENDER_ID, t.id), entries: [t.id], by: 'evidence' as const, parts, date: t.date.slice(0, 10), note: "Lender's statement" }] : [];
  });

  const owed: Valuation | null = doc.outstanding !== null && doc.outstandingOn
    ? { id: steadyId(LENDER_ID, `${loan.key}|${doc.outstandingOn}`), account: loan.key, label: loan.label, value: doc.outstanding, date: doc.outstandingOn, basis: 'statement' }
    : null;
  const head = doc.rows[0];
  const earlier: Valuation | null = owed && head?.balance !== undefined && head.date < owed.date
    ? { id: steadyId(LENDER_ID, `${loan.key}|${head.date}`), account: loan.key, label: loan.label, value: Math.abs(head.balance), date: head.date, basis: 'statement' }
    : null;
  const year: LoanYear | null = doc.kind === 'certificate' && doc.year && doc.interest !== null && doc.principal !== null
    ? { id: steadyId(LENDER_ID, `${loan.key}|${doc.year}`), account: loan.key, label: loan.label, year: doc.year, interest: doc.interest, principal: doc.principal }
    : null;
  if (!clearings.length && !owed && !year) return null;
  return {
    loan, ...(move ? { move } : {}), clearings, rows: doc.rows.length,
    unmatched: doc.rows.filter((_, i) => !usedRow.has(i) || !mine.some(m => m.row === doc.rows[i])),
    owed, earlier, year,
  };
}
