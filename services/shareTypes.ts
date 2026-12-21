/**
 * Shared (docs: "Plan Shared, profiles and money terms" §3): what a share is
 * and what its copy holds, as the server (functions/src/shared.ts) and
 * firestore.rules (SHARED) have them. No React or Firebase imports, so the
 * copy's builder (services/sharedCopy.ts) runs in Node for its checks;
 * services/shareStore.ts reads and writes these in Firestore.
 */

import type { BusinessDoes, BusinessForm } from './profileTypes';
import type { MonthStatements } from './ledger/snapshots';
import type { TaxPack } from './taxPack';

/** As the server and the rules have them (functions/src/shared.ts, firestore.rules). */
export const LIMITS = {
  free: 3, accounts: 20, monthsBack: 36, entriesPerPart: 2000, parts: 20, categories: 60,
  question: 500, answer: 1000, payee: 80, note: 200,
} as const;

export type Level = 'balances' | 'summary' | 'entries';
export const LEVELS: readonly Level[] = ['balances', 'summary', 'entries'];
export const LEVEL_NAMES: Record<Level, string> = { balances: 'Balances', summary: 'Summary', entries: 'Every entry' };

export type Period = 'last12' | 'from' | 'fy';

export interface Share {
  id: string;
  ownerUid: string;
  /** How the viewer sees the owner. */
  ownerName: string;
  /** Who it's for, as the owner calls them ("My CA"). */
  label: string;
  /** A wallet the owner manages (a profile); none for their own. */
  profile?: string;
  viewerUid?: string;
  viewerName?: string;
  level: Level;
  allAccounts: boolean;
  /** The accounts' names, with no account numbers (empty for all). */
  accountNames: string[];
  period: Period;
  from: string;
  to?: string;
  notes: boolean;
  /** When sharing ends: the end of untilDay in India. */
  until?: Date;
  untilDay?: string;
  createdAt: string;
  acceptedAt?: string;
  updatedAt: string;
}

/** What an entry was, as a cash-flow statement would put it (docs: Plan, §1). */
export type Nature =
  | 'income' | 'spending' | 'refund' | 'investment' | 'loan' | 'family' | 'friends' | 'own' | 'cash' | 'reversal' | 'owner' | 'other';

export const NATURE_NAMES: Record<Nature, string> = {
  income: 'Income',
  spending: 'Spending',
  refund: 'Refunds',
  investment: 'Investments',
  loan: 'Loans and cards',
  family: 'Family',
  friends: 'Friends',
  own: 'Own accounts',
  cash: 'Cash',
  reversal: 'Reversed',
  owner: 'Capital and drawings',
  other: 'Other',
};

/**
 * A business's or an HUF's wallet (from 1.13.0), so the person it's shared
 * with sees its Books: what a business does and how it's set up decide which
 * presumptive scheme may fit (services/presumptive.ts). Never its GSTIN.
 */
export interface ShareWallet {
  type: 'business' | 'huf';
  does?: BusinessDoes;
  form?: BusinessForm;
  /** Registered for GST. */
  gst?: boolean;
}

/** Amounts in paise throughout. */
export interface ShareBalances {
  kind: 'balances';
  /** The newest entry's day, or today: how far the balances reach. */
  asOf: string;
  /** n: name (no account number), k: kind, b: balance. */
  accounts: { n: string; k: 'bank' | 'cash' | 'other'; b: number }[];
  total: number;
  /** Over the share's months. */
  investing: { in: number; out: number };
  borrowing: { in: number; out: number };
  /** A business's or an HUF's wallet (from 1.13.0). */
  wallet?: ShareWallet;
  /**
   * false: the owner's plan has no tax pack (Plus's, services/planRules.ts),
   * so none is shown. Missing (an app before plans): shown at Every entry.
   */
  taxPack?: false;
  updatedAt: string;
}

export interface ShareMonth {
  kind: 'month';
  month: string;
  inflow: number;
  outflow: number;
  income: number;
  spending: number;
  inBy: Partial<Record<Nature, number>>;
  outBy: Partial<Record<Nature, number>>;
  /** Spending by category. */
  byCategory: Record<string, number>;
  /** How many parts of entries the month has (Every entry). */
  parts?: number;
  updatedAt: string;
}

/**
 * One entry: id, day, payee, category, nature, amount, in or out, account
 * name, note; from 1.13.0 also o, the other half of a move between two of
 * the accounts shared (or to and from Cash, or sent back) when that half is
 * shared too, and k 'cash' for an entry in Cash, for Books.
 */
export interface ShareEntry {
  id: string;
  d: string;
  p: string;
  c: string;
  n: Nature;
  a: number;
  t: 'i' | 'o';
  ac?: string;
  no?: string;
  o?: string;
  k?: 'cash';
}

export interface ShareEntriesPart {
  kind: 'entries';
  month: string;
  part: number;
  entries: ShareEntry[];
  updatedAt: string;
}

/**
 * From 1.15.0, for a share of every account: a month's statements from the
 * owner's ledger (net worth; from Summary up, cash flow and budget), as
 * Vault shows them (services/ledger/snapshots.ts). Doc s_YYYY-MM.
 */
export interface ShareStatements {
  kind: 'statements';
  month: string;
  st: MonthStatements;
  updatedAt: string;
}

/**
 * From 1.15.0, at Every entry for a share of every account: a financial
 * year's tax pack from the owner's ledger (services/ledger/taxYear.ts):
 * fields, TDS and the lender's certificates. Doc tx_YYYY (April's year).
 */
export interface ShareTaxPack {
  kind: 'tax';
  fy: string;
  pack: TaxPack;
  updatedAt: string;
}

export type CopyDoc = ShareBalances | ShareMonth | ShareEntriesPart | ShareStatements | ShareTaxPack;

export interface ShareQuestion {
  id: string;
  entryId: string;
  month: string;
  /** The entry as the viewer saw it: day, payee, amount. */
  entry: { d: string; p: string; a: number };
  text: string;
  askedAt: string;
  answer?: string;
  answeredAt?: string;
}

export interface ShareLogEntry {
  id: string;
  at: string;
  event: 'created' | 'changed' | 'opened' | 'stopped' | 'left' | 'ended';
  shareId: string;
  label: string;
  viewerName?: string;
  level: Level;
  period: string;
  accounts: string;
  until: string;
  notes: boolean;
  changes?: string[];
}
