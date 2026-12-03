// ═══════════════════════════════════════════════════════════════
// REVIEW — what's still to sort, and what's waiting for evidence (1.15.0)
// ═══════════════════════════════════════════════════════════════
//
// The owner's design for Vault › Review (3 Dec 2026):
//   - Still to sort: money unsorted, and money waiting in Clearing for a
//     lender's, insurer's or bank's word, with how much of the month is
//     sorted, since reports stay Provisional until it's all sorted.
//   - Awaiting evidence: each entry waiting in Clearing, with its question.
//   - One question each for payees 1.14 left half-sorted: a "Loan or card"
//     payee (which?) and an insurer (what kind of policy?).
//   - Where each payee's unsorted payments went through: the accounts and
//     channels its card names.
//
// No React or Firebase imports: the check scripts run it in Node.

import { TransactionType, type PayeeRule, type Transaction } from '../../types';
import { matchText, payeeName } from '../spend';
import { looksLikeCard } from '../review';
import { channelOf, type ChannelCode } from './channels';
import { isUnsorted, type EntryBooking } from './wallet';

export type WaitingKind = 'insurance' | 'emi' | 'fd' | 'bond' | 'card';

/** The evidence each waiting field needs: an insurer's letter, a lender's split, a bank's advice, a card statement. */
export const WAITING_KIND: Readonly<Record<string, WaitingKind>> = {
  'IN-032': 'insurance', 'OUT-071': 'emi', 'OUT-072': 'emi', 'IN-028': 'fd', 'IN-029': 'fd', 'IN-030': 'bond', 'IN-031': 'bond', 'TR-010': 'card',
};

export interface WaitingItem {
  entry: Transaction;
  booking: EntryBooking;
  kind: WaitingKind;
}

export interface PayeeQuestion {
  /** The payee as statements show it (or the rule's words), and the rule's match. */
  name: string;
  match: string;
  /** The answer to pre-pick: 'card' or 'loan'; for an insurer, a premium field. */
  guess: string;
  count: number;
  amount: number;
  rule?: PayeeRule;
}

export interface ReviewQueue {
  /** Money unsorted or waiting in Clearing, every month's, in rupees. */
  stillToSort: number;
  outCount: number;
  outAmount: number;
  inCount: number;
  inAmount: number;
  /** Unsorted entries with no payee to answer for (no name in the narration): sorted one by one in Entries. */
  nameless: { count: number; amount: number };
  /** The month the share is of (YYYY-MM). */
  month: string;
  /** The share of the month's money (in and out) that's sorted, 0 to 1; 1 when nothing moved. */
  sortedShare: number;
  /** Entries waiting for evidence, oldest first. */
  waiting: WaitingItem[];
  /** 1.14's "Loan or card" payees: a loan, or a card? */
  loanOrCard: PayeeQuestion[];
  /** Insurers whose premiums book to Other Insurance Premium as a guess: what kind of policy? */
  insurers: PayeeQuestion[];
  /** Payees with unsorted money: a card each in Review. */
  payees: number;
}

/** The key Review groups a payee's payments by, or '' when the narration names nobody it can. */
export const payeeKey = (t: Pick<Transaction, 'merchant'>): string => {
  const name = payeeName(t.merchant);
  const key = name ? matchText(name) : '';
  return key.length >= 3 ? key : '';
};

/** The month of the newest entry (YYYY-MM), or `fallback` (this month) when there are none. */
export function latestMonth(entries: readonly Pick<Transaction, 'date'>[], fallback: string): string {
  let last = '';
  for (const t of entries) if (t.date > last) last = t.date;
  return last ? last.slice(0, 7) : fallback;
}

/**
 * Review's lists. The still-to-sort totals and the questions cover every
 * month; the share sorted is `month`'s. Waiting entries are oldest first,
 * questions largest first.
 */
export function reviewQueue(
  entries: readonly Transaction[],
  bookingOf: (t: Transaction) => EntryBooking | undefined,
  rules: readonly PayeeRule[],
  month: string,
): ReviewQueue {
  const q: ReviewQueue = {
    stillToSort: 0, outCount: 0, outAmount: 0, inCount: 0, inAmount: 0, nameless: { count: 0, amount: 0 },
    month, sortedShare: 1, waiting: [], loanOrCard: [], insurers: [], payees: 0,
  };
  let total = 0, open = 0, outP = 0, inP = 0, namelessP = 0;
  const payees = new Set<string>();
  const insurers = new Map<string, PayeeQuestion>();
  // 1.14's "Loan or card" rules name no field: Review asks which once (owner, 3 Dec 2026).
  const loanRules = new Map<string, PayeeQuestion>();
  for (const r of rules) {
    if (r.kind !== 'loan' || r.out || r.in) continue;
    loanRules.set(r.id, { name: r.match, match: r.match, guess: looksLikeCard(r.match) ? 'card' : 'loan', count: 0, amount: 0, rule: r });
  }
  for (const t of entries) {
    const b = bookingOf(t);
    if (!b || !b.posts) continue;
    const paise = Math.round(t.amount * 100);
    const waits = b.status === 'pending';
    if (waits) {
      if (t.type === TransactionType.EXPENSE) { q.outCount++; outP += paise; } else { q.inCount++; inP += paise; }
    }
    if (t.date.slice(0, 7) === month) {
      total += paise;
      if (waits) open += paise;
    }
    if (isUnsorted(b.field)) {
      const key = payeeKey(t);
      if (key) payees.add(key);
      else { q.nameless.count++; namelessP += paise; }
    } else if (waits && WAITING_KIND[b.field]) {
      q.waiting.push({ entry: t, booking: b, kind: WAITING_KIND[b.field] });
    }
    // An insurer's premiums booked to Other Insurance Premium as a guess: one question covers them all.
    if (b.field === 'OUT-029' && b.status === 'suggested') {
      const name = b.rule ? b.rule.match : payeeName(t.merchant) ?? '';
      const key = matchText(name);
      if (key.length >= 3) {
        const p = insurers.get(key) ?? { name, match: name, guess: 'OUT-029', count: 0, amount: 0, ...(b.rule ? { rule: b.rule } : {}) };
        p.count++;
        p.amount += t.amount;
        insurers.set(key, p);
      }
    }
    const asked = b.rule ? loanRules.get(b.rule.id) : undefined;
    if (asked) {
      // Named as its first payment's statement names it ("Sample Finance Ltd", where the rule says "sample finance").
      if (asked.count === 0) asked.name = payeeName(t.merchant) ?? asked.name;
      asked.count++;
      asked.amount += t.amount;
    }
  }
  q.outAmount = outP / 100;
  q.inAmount = inP / 100;
  q.stillToSort = (outP + inP) / 100;
  q.nameless.amount = namelessP / 100;
  q.sortedShare = total > 0 ? (total - open) / total : 1;
  q.payees = payees.size;
  q.waiting.sort((a, b) => (a.entry.date < b.entry.date ? -1 : a.entry.date > b.entry.date ? 1 : 0));
  q.loanOrCard = [...loanRules.values()].filter(p => p.count > 0).sort((a, b) => b.amount - a.amount);
  q.insurers = [...insurers.values()].sort((a, b) => b.amount - a.amount);
  return q;
}

export interface PeriodWaits {
  /** Money unsorted (neither income nor spending until Review says what it was), out and in. */
  unsorted: { count: number; amount: number; outCount: number; inCount: number };
  /** Money waiting in Clearing for a document, by what it waits for. */
  waiting: Partial<Record<WaitingKind, { count: number; amount: number; inCount: number }>>;
  /** Everything that keeps the period's reports Provisional. */
  count: number;
  amount: number;
}

/**
 * What among the entries dated `from` to `to` (both included) is still to
 * sort or waiting for evidence: why a report of those days is Provisional,
 * in the words its banner uses.
 */
export function periodWaits(
  entries: readonly Transaction[],
  bookingOf: (t: Transaction) => EntryBooking | undefined,
  from: string,
  to: string,
): PeriodWaits {
  const w: PeriodWaits = { unsorted: { count: 0, amount: 0, outCount: 0, inCount: 0 }, waiting: {}, count: 0, amount: 0 };
  let unsortedP = 0, allP = 0;
  const waitP = new Map<WaitingKind, number>();
  for (const t of entries) {
    const day = t.date.slice(0, 10);
    if (day < from || day > to) continue;
    const b = bookingOf(t);
    if (!b || !b.posts || b.status !== 'pending') continue;
    const paise = Math.round(t.amount * 100);
    const incoming = t.type === TransactionType.INCOME;
    if (isUnsorted(b.field)) {
      w.unsorted.count++;
      if (incoming) w.unsorted.inCount++; else w.unsorted.outCount++;
      unsortedP += paise;
    } else {
      const kind = WAITING_KIND[b.field];
      if (!kind) continue;
      const k = w.waiting[kind] ?? { count: 0, amount: 0, inCount: 0 };
      k.count++;
      if (incoming) k.inCount++;
      w.waiting[kind] = k;
      waitP.set(kind, (waitP.get(kind) ?? 0) + paise);
    }
    w.count++;
    allP += paise;
  }
  w.unsorted.amount = unsortedP / 100;
  for (const [kind, p] of waitP) w.waiting[kind]!.amount = p / 100;
  w.amount = allP / 100;
  return w;
}

/** The share sorted as Review says it: whole percent, never 100 while anything is left. */
export const sortedPercent = (share: number): number => (share >= 1 ? 100 : Math.min(99, Math.floor(share * 100)));

/** Questions waiting in Review, for its tab's badge: a card for each payee, and the one-time questions. */
export const reviewQuestions = (q: Pick<ReviewQueue, 'payees' | 'loanOrCard' | 'insurers'>): number =>
  q.payees + q.loanOrCard.length + q.insurers.length;

export interface PayeeTrail {
  /** Account keys its unsorted payments went through, most used first. */
  accounts: string[];
  /** Their channels, most used first. */
  channels: ChannelCode[];
}

/** For each payee with unsorted money (by payeeKey): the accounts and channels its payments went through. */
export function payeeTrails(
  entries: readonly Transaction[],
  bookingOf: (t: Transaction) => EntryBooking | undefined,
  isCard: (account: string | undefined) => boolean = () => false,
): Map<string, PayeeTrail> {
  const tally = new Map<string, { accounts: Map<string, number>; channels: Map<ChannelCode, number> }>();
  for (const t of entries) {
    const b = bookingOf(t);
    if (!b || !isUnsorted(b.field)) continue;
    const key = payeeKey(t);
    if (!key) continue;
    let e = tally.get(key);
    if (!e) tally.set(key, (e = { accounts: new Map(), channels: new Map() }));
    if (t.account) e.accounts.set(t.account, (e.accounts.get(t.account) ?? 0) + 1);
    const c = channelOf(t, isCard(t.account));
    if (c !== 'UNKNOWN') e.channels.set(c, (e.channels.get(c) ?? 0) + 1);
  }
  const byUse = <K>(m: Map<K, number>): K[] => [...m.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k);
  const out = new Map<string, PayeeTrail>();
  for (const [key, e] of tally) out.set(key, { accounts: byUse(e.accounts), channels: byUse(e.channels) });
  return out;
}
