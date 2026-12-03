// ═══════════════════════════════════════════════════════════════
// EVIDENCE — the lines a document splits waiting money into (1.15.0)
// ═══════════════════════════════════════════════════════════════
//
// What Review's "Add evidence" asks for each kind of entry waiting in
// Clearing, as a clearing's parts (services/ledger/clearings.ts): an EMI's
// principal and interest (the lender's statement), an FD's principal,
// interest and TDS (the bank's advice), a bond's principal, interest and
// gain (the issuer's advice or contract note), an insurer's payout (its
// letter). People type what the document prints; the first line is the
// rest, so the parts always add up to what moved (I-6). Numbers only: the
// document itself isn't kept (owner, 3 Dec 2026).
//
// An insurer's credit can also be answered with a word (survival benefit,
// bonus, maturity or annuity), cleared as an estimate: a payout returns the
// policy's value first, at what its premiums put in the books, and what's
// over that is a gain (the framework's IN-052: the sale of a policy asset).
//
// No React or Firebase imports: the check scripts run it in Node.

import type { Transaction } from '../../types';
import { payeeName } from '../spend';
import type { ClearingPart } from './clearings';
import type { WaitingKind } from './reviewQueue';
import type { EntryBooking } from './wallet';

export interface EvidenceLine {
  id: string;
  label: string;
  /** The clearing part's account key. */
  key: string;
  /** The account's own name, when the key's type isn't enough ("Bajaj Finance"). */
  accountLabel?: string;
  /** +1 the clearing's usual way; -1 the other way (TDS held back, fees kept). */
  sign: 1 | -1;
  /** It can be typed negative: a loss. */
  signed?: boolean;
}

export interface EvidenceForm {
  /** What to read the numbers from. */
  document: string;
  /** The same, as a clearing's note says it ("Lender's statement"). */
  note: string;
  /** The first line is the rest: what moved, less the others. */
  lines: EvidenceLine[];
}

/** A savings-linked policy's account (A-022), as OUT-027's premiums book it. */
const POLICY = 'asset:owned:policy';

const slug = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'x';
const titleOf = (s: string): string => s.replace(/\s+/g, ' ').trim().replace(/\w\S*/g, w => w[0].toUpperCase() + w.slice(1).toLowerCase());

/** The interest field for a loan of each kind (the Liability sheet's types). */
const INTEREST_OF: Readonly<Record<string, string>> = {
  homeLoan: 'OUT-080', propertyLoan: 'OUT-080', vehicleLoan: 'OUT-081',
  personalLoan: 'OUT-082', consumerLoan: 'OUT-082', educationLoan: 'OUT-082', goldLoan: 'OUT-082', investmentLoan: 'OUT-082', otherLoan: 'OUT-082', bnpl: 'OUT-082',
  familyLoan: 'OUT-083', friendLoan: 'OUT-083', companyLoan: 'OUT-083', privateLoan: 'OUT-083',
  card: 'OUT-084', cardEmi: 'OUT-084', overdraft: 'OUT-085', creditLine: 'OUT-085',
};

/**
 * The loan an EMI pays: the account its payee rule names, the entry's own,
 * or the lender's as Review's "Loan or card" saves it
 * (`liability:otherLoan:<lender>`, the account a 1.14 loan rule books the
 * loan's money in to).
 */
export function loanOf(t: Pick<Transaction, 'merchant' | 'counter'>, b?: Pick<EntryBooking, 'rule'>): { key: string; label?: string } {
  const r = b?.rule;
  if (r?.account?.startsWith('liability:')) return { key: r.account, ...(r.accountLabel ? { label: r.accountLabel } : {}) };
  if (t.counter?.startsWith('liability:')) return { key: t.counter };
  const who = r?.match ?? payeeName(t.merchant) ?? '';
  return who ? { key: `liability:otherLoan:${slug(who)}`, label: titleOf(who) } : { key: 'liability:otherLoan' };
}

/** The interest field for a loan account's key ("liability:homeLoan:…" → Home Loan Interest). */
export const interestFieldOf = (loanKey: string): string => INTEREST_OF[loanKey.split(':')[1] ?? ''] ?? 'OUT-082';

/**
 * What "Add evidence" asks for an entry waiting in Clearing; null for a card
 * bill (its statement splits it). `policy`: the savings-linked policy an
 * insurer's payout comes from (policyHeld's key).
 */
export function evidenceForm(
  kind: WaitingKind, t: Pick<Transaction, 'merchant' | 'counter'>, b?: Pick<EntryBooking, 'rule' | 'field'>, policy = POLICY,
): EvidenceForm | null {
  switch (kind) {
    case 'emi': {
      const loan = loanOf(t, b);
      return {
        document: "the lender's statement or interest certificate",
        note: "Lender's statement",
        lines: [
          { id: 'principal', label: 'Principal', key: loan.key, ...(loan.label ? { accountLabel: loan.label } : {}), sign: 1 },
          { id: 'interest', label: 'Interest', key: `expense:${interestFieldOf(loan.key)}`, sign: 1 },
          { id: 'charges', label: 'Charges or penalty', key: 'expense:OUT-048', sign: 1 },
        ],
      };
    }
    case 'fd':
      return {
        document: "the bank's maturity advice",
        note: "Bank's advice",
        lines: [
          { id: 'principal', label: 'Principal', key: b?.field === 'IN-029' ? 'asset:holding:corporateFd' : 'asset:holding:bankFd', sign: 1 },
          { id: 'interest', label: 'Interest', key: 'income:IN-008', sign: 1 },
          { id: 'tds', label: 'TDS held back', key: 'asset:tax-credit', sign: -1 },
        ],
      };
    case 'bond':
      return {
        document: "the issuer's advice or the contract note",
        note: 'Advice or contract note',
        lines: [
          { id: 'principal', label: 'Principal', key: 'asset:holding:bond', sign: 1 },
          { id: 'interest', label: 'Interest', key: 'income:IN-009', sign: 1 },
          { id: 'gain', label: 'Gain (a loss below zero)', key: 'gain:realised', sign: 1, signed: true },
          { id: 'fees', label: 'Fees and charges', key: 'expense:OUT-050', sign: -1 },
          { id: 'tds', label: 'TDS held back', key: 'asset:tax-credit', sign: -1 },
        ],
      };
    case 'insurance':
      return {
        document: "the insurer's letter",
        note: "Insurer's letter",
        lines: [
          { id: 'policy', label: "The policy's value paid out", key: policy, sign: 1 },
          { id: 'gain', label: 'Over the premiums paid (a gain)', key: 'gain:realised', sign: 1, signed: true },
          { id: 'annuity', label: 'Annuity or pension', key: 'income:IN-004', sign: 1 },
        ],
      };
    default:
      return null;
  }
}

export type EvidenceResult = { parts: ClearingPart[] } | { error: 'negative' | 'over' | 'empty'; rest: number };

/**
 * The clearing's parts from what was typed (rupees by line id; blank is
 * zero): the first line takes the rest. Parts of zero are left out.
 */
export function evidenceParts(form: EvidenceForm, amount: number, typed: Readonly<Record<string, number | undefined>>): EvidenceResult {
  const [first, ...others] = form.lines;
  let rest = Math.round(amount * 100);
  const parts: ClearingPart[] = [];
  for (const l of others) {
    const v = typed[l.id] ?? 0;
    if (!Number.isFinite(v) || (v < 0 && !l.signed)) return { error: 'negative', rest: rest / 100 };
    const paise = Math.round(v * 100) * l.sign;
    rest -= paise;
    if (paise) parts.push({ key: l.key, amount: paise / 100, ...(l.accountLabel ? { label: l.accountLabel } : {}) });
  }
  if (rest < 0) return { error: 'over', rest: rest / 100 };
  if (rest) parts.unshift({ key: first.key, amount: rest / 100, ...(first.accountLabel ? { label: first.accountLabel } : {}) });
  return parts.length ? { parts } : { error: 'empty', rest: 0 };
}

export type InsurancePick = 'survival' | 'bonus' | 'maturity' | 'annuity';

export const INSURANCE_PICKS: readonly { id: InsurancePick; label: string; note: string }[] = [
  { id: 'survival', label: 'Survival benefit', note: 'You said a survival benefit' },
  { id: 'bonus', label: 'Bonus', note: 'You said a bonus' },
  { id: 'maturity', label: 'Maturity', note: 'You said the policy matured' },
  { id: 'annuity', label: 'Annuity', note: 'You said an annuity' },
];

/**
 * The savings-linked policy a payout most likely comes from: of the policy
 * accounts the books hold (balances in paise, by key), the one with the
 * most in it, and what its premiums put there, in rupees.
 */
export function policyHeld(balances: ReadonlyMap<string, number>): { key: string; carrying: number } {
  let key = POLICY, held = 0;
  for (const [k, v] of balances) {
    if ((k === POLICY || k.startsWith(`${POLICY}:`)) && v > held) { key = k; held = v; }
  }
  return { key, carrying: held / 100 };
}

/**
 * An insurer's credit answered with a word: a survival benefit or maturity
 * returns the policy's value first, up to `held.carrying` (rupees its
 * premiums put in the books), the rest a gain; a bonus is a gain; an annuity
 * is pension income.
 */
export function insuranceParts(pick: InsurancePick, amount: number, held: { key: string; carrying: number }): ClearingPart[] {
  const all = Math.round(amount * 100);
  if (pick === 'annuity') return [{ key: 'income:IN-004', amount: all / 100 }];
  if (pick === 'bonus') return [{ key: 'gain:realised', amount: all / 100 }];
  const value = Math.min(all, Math.max(0, Math.round(held.carrying * 100)));
  const parts: ClearingPart[] = [];
  if (value) parts.push({ key: held.key, amount: value / 100 });
  if (all - value) parts.push({ key: 'gain:realised', amount: (all - value) / 100 });
  return parts;
}

/** A new clearing's id: letters and digits, unique enough for one wallet. */
export const newClearingId = (now = Date.now(), rand = Math.random): string =>
  `c${now.toString(36)}${Math.floor(rand() * 36 ** 4).toString(36).padStart(4, '0')}`;
