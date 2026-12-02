// ═══════════════════════════════════════════════════════════════
// CHECKING PAYMENTS — Money moved as a reconciliation (from 1.13.0)
// ═══════════════════════════════════════════════════════════════
//
// Money moved (a view of Vault from 1.13.0) works the way an accountant
// checks a bank statement against the books:
//   - Progress, in rupees: of the payments that need a decision (transfers to
//     and from named payees), how much has one: a rule, or a pair found.
//   - To review, oldest first: payees nobody has sorted, aged by their oldest
//     payment still waiting (this month, 1–2 months, older).
//   - Matched: moves found on both sides, a transfer between two of your
//     accounts or a payment and the reversal that sent it back, with the
//     bank reference that ties them.
//   - Unmatched: money sent to or from a payee sorted as your own account
//     whose other side isn't in Wall·ette. Between your own accounts, money
//     out and money in should net to zero; these are why they don't.
//
// No React or Firebase imports: scripts/check-reconcile.mjs runs it in Node.

import { Transaction, TransactionType } from '../types';
import type { FlowInfo } from './spend';
import { matchText, payeeName } from './spend';
import { reviewPayees, TO_REVIEW, type ReviewPayee } from './review';
import { pairReference } from './reversals';
import { bankReference } from './statementImport';

// ── Ages ────────────────────────────────────────────────────────────────────

export type Age = 'older' | 'recent' | 'month';

/** Oldest first, as they're shown. */
export const AGES: readonly Age[] = ['older', 'recent', 'month'];

export const AGE_LABELS: Record<Age, string> = {
  older: 'Older',
  recent: '1–2 months',
  month: 'This month',
};

/** How long a payment has waited, by calendar month: this month, 1–2 months back, or older. */
export function ageOf(day: string, today: string): Age {
  const months = (d: string) => Number(d.slice(0, 4)) * 12 + Number(d.slice(5, 7)) - 1;
  const behind = months(today) - months(day);
  return behind <= 0 ? 'month' : behind <= 2 ? 'recent' : 'older';
}

export interface AgedPayee extends ReviewPayee {
  age: Age;
}

export interface AgedGroup {
  age: Age;
  payees: AgedPayee[];
  /** Money out still to review in it. */
  amount: number;
  /** Its payments. */
  count: number;
}

/**
 * The review (services/review.ts) by age: payees grouped by their oldest
 * payment still waiting, the oldest group first, the largest payee first in
 * each. Groups with nothing in them are left out.
 */
export function agedReview(
  transactions: readonly Transaction[],
  flowOf: (t: Transaction) => FlowInfo,
  today: string,
): AgedGroup[] {
  const groups = new Map<Age, AgedGroup>(AGES.map(age => [age, { age, payees: [], amount: 0, count: 0 }]));
  for (const p of reviewPayees(transactions, flowOf)) {
    const age = ageOf(p.first, today);
    const g = groups.get(age)!;
    g.payees.push({ ...p, age });
    g.amount += p.out;
    g.count += p.count;
  }
  return AGES.map(age => groups.get(age)!).filter(g => g.payees.length > 0);
}

// ── Progress ────────────────────────────────────────────────────────────────

const TRANSFERS = new Set(['Transfer Out', 'Transfer In', TO_REVIEW]);
/** Money in from a payee nothing goes out to is listed from this much (suggestPayees' least). */
const LISTED_INCOMING = 5000;

export interface CheckProgress {
  /** Rupees with a decision: a rule covers them, or they're half of a pair found. */
  checked: number;
  /** Rupees still waiting: transfers to and from payees nobody has sorted. */
  toReview: number;
  /** checked ÷ both, 0 to 1; 1 when there's nothing to check. */
  share: number;
}

/**
 * How much of what needs a decision has one. What needs one: payments the
 * importer could only call a transfer, and any payment a rule covers. Checked:
 * a rule covers it, or it was found in a pair (a transfer between your
 * accounts, a reversal). To review: one to a named payee with neither, since
 * a payee is what a decision is made for. `transactions` under their shown
 * categories (the wallet's).
 */
export function checkProgress(transactions: readonly Transaction[], flowOf: (t: Transaction) => FlowInfo): CheckProgress {
  let checked = 0, toReview = 0;
  // Waiting, by payee: counted only for payees Money moved lists, so every
  // rupee to review has a card to answer it on.
  const waiting = new Map<string, { out: number; in: number }>();
  for (const t of transactions) {
    const info = flowOf(t);
    if (!info.rule && !TRANSFERS.has(t.category)) continue;
    const paise = Math.round(t.amount * 100);
    if (info.rule || info.flow === 'moved') { checked += paise; continue; }
    const name = payeeName(t.merchant);
    const key = name ? matchText(name) : '';
    if (key.length < 3) continue;
    const w = waiting.get(key) ?? { out: 0, in: 0 };
    if (t.type === TransactionType.INCOME) w.in += paise; else w.out += paise;
    waiting.set(key, w);
  }
  for (const w of waiting.values()) {
    if (w.out > 0 || w.in >= LISTED_INCOMING * 100) toReview += w.out + w.in;
  }
  const total = checked + toReview;
  return { checked: checked / 100, toReview: toReview / 100, share: total > 0 ? checked / total : 1 };
}

// ── Matched ─────────────────────────────────────────────────────────────────

export interface MatchedPair {
  kind: 'own' | 'reversal';
  /** The side that went out: the transfer's debit, or the payment. */
  out: Transaction;
  /** The side that came in: the other account's credit, or the reversal. */
  in: Transaction;
  /** The bank reference both sides name, as the statement prints it (a UPI RRN, a NEFT UTR), when they do. */
  reference: string | null;
}

/** "rrn:612345678901" → "612345678901": a reference key as the statement shows it. */
const shownReference = (key: string | null): string | null => (key ? key.replace(/^[a-z]+:/, '') : null);

/**
 * Pairs found on both sides, newest first: transfers between two of your
 * accounts (that a rule hasn't taken out of pairing) and payments with the
 * reversals that sent them back.
 */
export function matchedPairs(
  transactions: readonly Transaction[],
  ownPairs: ReadonlyMap<string, string>,
  reversedPairs: ReadonlyMap<string, string>,
  flowOf: (t: Transaction) => FlowInfo,
): MatchedPair[] {
  const byId = new Map(transactions.map(t => [t.id, t]));
  const out: MatchedPair[] = [];
  for (const [a, b] of reversedPairs) {
    const pay = byId.get(a), back = byId.get(b);
    if (!pay || !back || pay.type !== TransactionType.EXPENSE || back.type !== TransactionType.INCOME) continue;
    out.push({ kind: 'reversal', out: pay, in: back, reference: shownReference(pairReference(pay) ?? pairReference(back)) });
  }
  for (const [a, b] of ownPairs) {
    const sent = byId.get(a), got = byId.get(b);
    if (!sent || !got || sent.type !== TransactionType.EXPENSE || got.type !== TransactionType.INCOME) continue;
    // A reversal, or a rule saying otherwise, wins over the pairing (services/spend.ts).
    if (flowOf(sent).moved !== 'mine' || flowOf(got).moved !== 'mine') continue;
    out.push({ kind: 'own', out: sent, in: got, reference: shownReference(bankReference(sent.merchant) ?? bankReference(got.merchant)) });
  }
  return out.sort((x, y) => (x.out.date < y.out.date ? 1 : x.out.date > y.out.date ? -1 : 0));
}

// ── Between your own accounts ───────────────────────────────────────────────

export interface UnmatchedPayee {
  /** The payee as the statement shows it, or the rule's words. */
  name: string;
  out: number;
  in: number;
  count: number;
  /** Latest payment, YYYY-MM-DD. */
  last: string;
}

export interface OwnCheck {
  /** Money out and in between your own accounts, every payment sorted or paired as yours. */
  out: number;
  in: number;
  /** The part found on both sides, once per pair. */
  matched: number;
  /** Payments sorted as your own account with no other side in Wall·ette, by payee, largest first. */
  unmatched: UnmatchedPayee[];
  unmatchedOut: number;
  unmatchedIn: number;
}

/**
 * Money between your own accounts: what nets to zero (pairs found on both
 * sides) and what doesn't (a payee sorted as your own account whose other
 * side, in an account Wall·ette doesn't have, is missing).
 */
export function ownAccountsCheck(
  transactions: readonly Transaction[],
  ownPairs: ReadonlyMap<string, string>,
  flowOf: (t: Transaction) => FlowInfo,
): OwnCheck {
  let out = 0, inn = 0, matched = 0, unmatchedOut = 0, unmatchedIn = 0;
  const groups = new Map<string, UnmatchedPayee>();
  for (const t of transactions) {
    if (flowOf(t).moved !== 'mine') continue;
    const paise = Math.round(t.amount * 100);
    const isIn = t.type === TransactionType.INCOME;
    if (isIn) inn += paise; else out += paise;
    if (ownPairs.has(t.id)) {
      if (!isIn) matched += paise;
      continue;
    }
    if (isIn) unmatchedIn += paise; else unmatchedOut += paise;
    const name = payeeName(t.merchant) ?? flowOf(t).rule?.match ?? 'Your own account';
    const key = name.toLowerCase();
    let g = groups.get(key);
    if (!g) groups.set(key, (g = { name, out: 0, in: 0, count: 0, last: t.date }));
    if (isIn) g.in += paise; else g.out += paise;
    g.count++;
    if (t.date > g.last) g.last = t.date;
  }
  const unmatched = [...groups.values()]
    .map(g => ({ ...g, out: g.out / 100, in: g.in / 100 }))
    .sort((a, b) => b.out + b.in - (a.out + a.in));
  return {
    out: out / 100, in: inn / 100, matched: matched / 100, unmatched,
    unmatchedOut: unmatchedOut / 100, unmatchedIn: unmatchedIn / 100,
  };
}
