// ═══════════════════════════════════════════════════════════════
// CHANNELS — how money moved, read from an entry (1.15.0)
// ═══════════════════════════════════════════════════════════════
//
// The booking framework's Channels sheet (services/ledger/fields.ts
// CHANNELS): UPI, NEFT, NACH, a cheque, a card… Entries show it between
// their account and their field ("HDFC Savings · UPI · Groceries"), and it
// says which reference pairs two halves of a payment (I-7). Read from the
// narration a statement printed; a payment read from an app is App, Cash's
// entries are Cash, a card's are Credit card.
//
// No React or Firebase imports: the check scripts run it in Node.

import type { Transaction } from '../../types';

export type ChannelCode =
  | 'BNK_UPI' | 'BNK_NEFT' | 'BNK_RTGS' | 'BNK_IMPS' | 'BNK_IFT' | 'BNK_OT' | 'BNK_CHQ' | 'BNK_CARD' | 'CRD' | 'BNK_AUTO'
  | 'BNK_NACH' | 'BNK_ATM' | 'BNK_BRANCH' | 'BNK_DEP' | 'BNK_INT' | 'WAL' | 'BRK' | 'CAS' | 'APP' | 'CASH' | 'SYS' | 'UNKNOWN';

/** What an entry shows for each channel: short, as statements and people say it. */
export const CHANNEL_SHORT: Readonly<Record<ChannelCode, string>> = {
  BNK_UPI: 'UPI', BNK_NEFT: 'NEFT', BNK_RTGS: 'RTGS', BNK_IMPS: 'IMPS', BNK_IFT: 'Transfer', BNK_OT: 'Online transfer',
  BNK_CHQ: 'Cheque', BNK_CARD: 'Debit card', CRD: 'Card', BNK_AUTO: 'Auto-debit', BNK_NACH: 'NACH', BNK_ATM: 'ATM',
  BNK_BRANCH: 'Cash withdrawal', BNK_DEP: 'Cash deposit', BNK_INT: 'Interest', WAL: 'Wallet', BRK: 'Broker', CAS: 'CAS',
  APP: 'From your app', CASH: 'Cash', SYS: 'Adjustment', UNKNOWN: '',
};

// In the order they're tried: the specific before the general (a UPI reversal says UPI; NACH before ACH words).
const RULES: readonly [RegExp, ChannelCode][] = [
  [/\bupi(ar|ab)?\b|\bupi[-/]/i, 'BNK_UPI'],
  [/\bimps\b|\bimp p2[ap]\b|\bmmt\b/i, 'BNK_IMPS'],
  [/\bneft\b/i, 'BNK_NEFT'],
  [/\brtgs\b/i, 'BNK_RTGS'],
  [/\bn?ach\b|\becs\b|\bnach\b/i, 'BNK_NACH'],
  [/\bauto[ -]?debit\b|\bmandate\b|\bstanding instruction\b|\bsi[-/ ]/i, 'BNK_AUTO'],
  [/\bnfs\b|\batm\b|\bcwl\b|\b(atw|atl|nwd|eaw)\b/i, 'BNK_ATM'],
  [/\b(cash|csh) ?(wdl|withdrawal)\b|\bself\b.*\bwdl\b/i, 'BNK_BRANCH'],
  [/\bcash ?dep(osit)?\b|\bcdm\b|\bbna\b|\bby cash\b|\bcsh ?dep\b/i, 'BNK_DEP'],
  [/\b(chq|cheque|clg)\b|\bclearing\s+chq\b/i, 'BNK_CHQ'],
  [/\bpos\b|\bdebit card\b|\becom\b|\bvisa\b|\brupay\b|\bmastercard\b/i, 'BNK_CARD'],
  [/\b(sb|fd|td|rd)? ?int\.?\s?(cr|pd|paid|credit)\b|\binterest (credit|paid|cr)\b|\bmonthly interest\b/i, 'BNK_INT'],
  [/\bift\b|\binft\b|\btpt\b|\bfund ?tr(f|ansfer)\b|\btrf\b|\btfr\b/i, 'BNK_IFT'],
  [/\bonline transfer\b|\bnet ?banking\b|\binet\b|\bmb\//i, 'BNK_OT'],
];

/**
 * How an entry's money moved. `card`: the entry's account is a credit
 * card's. Typed entries with nothing to read are UNKNOWN (shown as nothing).
 */
export function channelOf(t: Pick<Transaction, 'merchant' | 'account' | 'via' | 'createdAt'>, card = false): ChannelCode {
  if (t.via) return 'APP';
  if (card) return 'CRD';
  if (t.account === 'cash') return 'CASH';
  const text = t.merchant ?? '';
  for (const [re, code] of RULES) if (re.test(text)) return code;
  return 'UNKNOWN';
}
