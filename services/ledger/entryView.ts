// ═══════════════════════════════════════════════════════════════
// ENTRY VIEW — what Vault's entries show of the ledger (1.15.0)
// ═══════════════════════════════════════════════════════════════
//
// The owner's design for Vault › Entries: each entry with its account, how
// the money moved and its field ("HDFC Savings · UPI · Groceries"), a mark
// for where it stands (To review, Moved, Awaiting letter, Reconciled), and
// for one a clearing explained, its parts ("12,000 principal + 3,000
// interest"). The month's money in, spending and money moved above them.
//
// No React or Firebase imports: the check scripts run it in Node.

import { TransactionType, type Transaction } from '../../types';
import type { FlowInfo } from '../spend';
import type { Clearing } from './clearings';
import { isUnsorted, type EntryBooking } from './wallet';

export type StatusTone = 'review' | 'moved' | 'waiting' | 'done' | 'estimate';

export interface EntryStatus {
  label: string;
  tone: StatusTone;
}

/** What an entry waiting in Clearing waits for, by its field. */
const WAITS_FOR: Readonly<Record<string, string>> = {
  'IN-032': 'Awaiting letter',
  'OUT-071': 'Awaiting split', 'OUT-072': 'Awaiting split',
  'IN-028': 'Awaiting advice', 'IN-029': 'Awaiting advice',
  'IN-030': 'Awaiting advice', 'IN-031': 'Awaiting contract note',
  'TR-010': 'Awaiting card statement',
};

/** The mark an entry shows, or null for one that's simply spending or income. */
export function entryStatus(b: EntryBooking | undefined, info: FlowInfo): EntryStatus | null {
  if (!b) return null;
  if (isUnsorted(b.field)) return { label: 'To review', tone: 'review' };
  if (b.status === 'reconciled') return { label: 'Reconciled', tone: 'done' };
  if (b.status === 'estimated') return { label: 'Estimated', tone: 'estimate' };
  if (b.status === 'pending') return { label: WAITS_FOR[b.field] ?? 'Awaiting evidence', tone: 'waiting' };
  if (info.moved === 'reversal') return { label: 'Reversed', tone: 'moved' };
  if (info.flow === 'moved') return { label: 'Moved', tone: 'moved' };
  if (b.status === 'suggested') return { label: 'Estimated', tone: 'estimate' };
  return null;
}

/** How a clearing's part reads beside the others: principal, interest, TDS, a gain or loss, charges. */
function partWord(key: string, amount: number): string {
  const [cls, code] = key.split(':');
  if (key === 'asset:tax-credit') return 'TDS';
  if (key === 'asset:owned:policy' || key.startsWith('asset:owned:policy:')) return 'policy value';
  if (cls === 'liability' || cls === 'asset') return 'principal';
  if (cls === 'gain') return amount < 0 ? 'loss' : 'gain';
  if (cls === 'income') return code === 'IN-012' || code === 'IN-011' ? 'distribution' : code === 'IN-004' ? 'annuity' : 'interest';
  if (cls === 'expense') {
    if (/^OUT-08[0-5]$/.test(code)) return 'interest';
    if (code === 'OUT-050' || code === 'OUT-048' || code === 'OUT-049' || code === 'OUT-051') return 'charges';
    return 'spending';
  }
  return 'other';
}

/**
 * "₹12,000 principal + ₹3,000 interest": a clearing's parts, largest first,
 * amounts as `money` writes them; a part the other way (TDS held back, fees
 * kept, a loss) is taken away ("− ₹500 TDS").
 */
export function clearingDetail(c: Clearing, money: (rupees: number) => string): string {
  return [...c.parts]
    .sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount))
    .map((p, i) => `${i === 0 ? (p.amount < 0 ? '−' : '') : p.amount < 0 ? ' − ' : ' + '}${money(Math.abs(p.amount))} ${partWord(p.key, p.amount)}`)
    .join('');
}

export interface PeriodTotals {
  entries: number;
  moneyIn: number;
  spending: number;
  moved: number;
  toReview: number;
}

/**
 * A period's totals, as Entries shows them above the list: money in and
 * spending from `counted` (the ledger's income and spending, a refund taking
 * spending down), money moved from the entries themselves (a transfer between
 * your accounts once), and what's still to review.
 */
export function periodTotals(
  entries: readonly Transaction[],
  counted: readonly Transaction[],
  bookingOf: (t: Transaction) => EntryBooking | undefined,
  flowOf: (t: Transaction) => FlowInfo,
  inPeriod: (day: string) => boolean,
): PeriodTotals {
  const out: PeriodTotals = { entries: 0, moneyIn: 0, spending: 0, moved: 0, toReview: 0 };
  let inP = 0, spentP = 0, movedP = 0, reviewP = 0;
  for (const t of entries) {
    if (!inPeriod(t.date.slice(0, 10))) continue;
    out.entries++;
    const b = bookingOf(t);
    const paise = Math.round(t.amount * 100);
    if (b && isUnsorted(b.field)) { reviewP += paise; continue; }
    const info = flowOf(t);
    if (info.flow === 'moved' && b?.posts !== false) movedP += paise;
  }
  for (const t of counted) {
    if (!inPeriod(t.date.slice(0, 10))) continue;
    const paise = Math.round(t.amount * 100);
    if (t.type === TransactionType.INCOME) inP += paise; else spentP += paise;
  }
  out.moneyIn = inP / 100;
  out.spending = spentP / 100;
  out.moved = movedP / 100;
  out.toReview = reviewP / 100;
  return out;
}
