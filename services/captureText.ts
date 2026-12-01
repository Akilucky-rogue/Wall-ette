/**
 * The words for payments from your apps, shared by the open app
 * (components/PaymentIntake.tsx) and the phone's notifications while it's
 * closed (background/capture.ts, from 1.10.0): why a payment is asked
 * about, and the notification for payments added or to check.
 */
import { TransactionType, type Transaction } from '../types';
import type { ToCheck } from './captured';
import { viaName } from './paymentAlerts';
import { prettyMerchant } from './analyticsService';

export const REASON: Record<ToCheck['reason'], string> = {
  unsure: "The notification's wording wasn't clear enough to add it by itself.",
  'ask-first': 'Ask me first is on.',
  'maybe-twice': 'The same app sent the same amount moments before. Maybe you paid twice?',
  'in-wallet': 'Something like it is already in your wallet. Check it isn\'t the same payment.',
  shared: 'You shared this. Add it if it\'s a payment you want in your wallet.',
  learning: "From your bank's app, which Wall-ette is still learning. Once you've added three, its clear ones are added by themselves.",
};

/** "−₹486", "+₹5,000.50": money out and in, as Vault shows them. */
export function signedRupees(t: Pick<Transaction, 'type' | 'amount'>): string {
  const paise = Math.round(Math.abs(t.amount) * 100) % 100 !== 0;
  const amount = Math.abs(t.amount).toLocaleString('en-IN', { minimumFractionDigits: paise ? 2 : 0, maximumFractionDigits: 2 });
  return `${t.type === TransactionType.EXPENSE ? '−' : '+'}₹${amount}`;
}

/** Who a payment was with: "Swiggy", else its category. */
export const payeeOf = (t: Pick<Transaction, 'merchant' | 'category'>): string =>
  (t.merchant ? prettyMerchant(t.merchant) : '') || t.category;

export interface PhoneNote {
  title: string;
  text: string;
}

const listText = (parts: string[]): string =>
  parts.length <= 1 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;

/** Payments added while the app was closed: one notification for the lot, with Undo. */
export function addedNote(list: readonly Transaction[]): PhoneNote {
  if (list.length === 1) {
    const [t] = list;
    return { title: `${signedRupees(t)} · ${payeeOf(t)}`, text: `Added to Wall-ette from ${viaName(t.via) ?? 'your apps'}.` };
  }
  const shown = list.slice(0, 3).map(t => `${signedRupees(t)} ${payeeOf(t)}`);
  const more = list.length - shown.length;
  return {
    title: `Added ${list.length} payments`,
    text: more > 0 ? `${shown.join(', ')} and ${more} more.` : `${listText(shown)}.`,
  };
}

/** A payment to check: its own notification, with Add and Not a payment. */
export const checkNote = (w: ToCheck): PhoneNote => ({
  title: `Add this? ${signedRupees(w.entry)} · ${payeeOf(w.entry)}`,
  text: REASON[w.reason],
});
