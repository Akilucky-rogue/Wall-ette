// ═══════════════════════════════════════════════════════════════
// THE WALLET, BOOKED — entries as ledger events (1.15.0)
// ═══════════════════════════════════════════════════════════════
//
// Every entry becomes one event: the field it books to, the account the
// money moved through, the account on the other side, and its status. The
// field is decided in this order (the first that says anything):
//
//   1. a payment and its reversal (same bank reference): each half books to
//      Failed Payment Reversal, so the pair nets to zero in Clearing
//   2. a transfer between two of your accounts found in both statements: one
//      event from the debit's side (Matched); the credit books nothing
//   3. the field the person chose for the entry (saved on it)
//   4. Splitz: a payment split with friends books your share as spending and
//      the rest as owed to you (Recoverable Shared Expense); money paid back
//      between friends settles that
//   5. the payee's rule (Review): its field, or its type as 1.14 saved it
//   6. the entry's category: its field's name, one of the person's own, or
//      a name from before 1.15 (services/ledger/legacy.ts)
//   7. a payment to a shop the importer couldn't name: what the shop's name
//      says it sells, or Shopping
//   8. otherwise Unsorted, in Clearing, for Review
//
// Accounts: an entry's own account (its statement's), Cash, or Other entries
// (typed in, read from your apps, or from statements with no account number).
// Each has an opening balance against Equity: Opening Balances.
//
// No React or Firebase imports: scripts/check-ledger-wallet.mjs runs it.

import { TransactionType, type PayeeRule, type Transaction } from '../../types';
import { CASH_KEY, OTHER_ENTRIES, accountShortLabel, entryAccount, isCardKey, legacyAccount, type AccountAnchors } from '../accounts';
import type { HoldingKind } from './accounts';
import { INVESTMENT_PLATFORM, brandCategory } from '../categorize';
import { categoryFromName, paysAShop } from '../merchantHints';
import { MIN_MATCH, matchText, payeeName } from '../spend';
import {
  CASH_ON_HAND, EQUITY_OPENING, TAX_CREDIT, accountOfKey, card, clearing, expense, holding, income, liability, receivable, wallet,
  type ClearingCode, type LedgerAccount,
} from './accounts';
import { book, type Book, type Problem } from './engine';
import { FIELDS, type Field } from './fields';
import { legacyField } from './legacy';
import { chartWith, type OwnField } from './ownFields';
import { CLEARING_OF_FIELD, partsTotal, type Clearing } from './clearings';
import type { Valuation } from './ledgerSettings';
import { certificateClearings, depositAccruals, scheduleClearings, yearDays, yearEnded, type DepositTerms, type LoanTerms, type LoanYear } from './terms';
import { interestFieldOf, loanOf } from './evidence';
import { TDS_FIELDS, yearTds, type TdsKind, type TdsYear } from './tds';
import { CLEARING_SIDE, clearLines, post, type LedgerEvent, type Line, type Split, type Status } from './templates';

/** How an entry's field was decided. */
export type Why =
  | 'reversal' | 'pair' | 'chosen' | 'split' | 'payee' | 'category' | 'shop' | 'unsorted' | 'opening' | 'owed';

export interface EntryBooking {
  id: string;
  /** The field it books to (for the credit half of a transfer, the transfer's). */
  field: string;
  status: Status;
  why: Why;
  /** The payee rule that decided it. */
  rule?: PayeeRule;
  /** The other half of a reversal or of a transfer between your accounts. */
  pair?: string;
  /** False for the credit half of a transfer between your accounts: the debit's event books it. */
  posts: boolean;
  /** The clearing that explained it (services/ledger/clearings.ts), when one has. */
  cleared?: string;
}

/** Splitz, for the wallet: shares of split payments, and shares of what friends paid. */
export interface SplitzInput {
  /** Your share (rupees) of each payment split with friends, by entry id; links to deleted items are left out. */
  shares?: ReadonlyMap<string, number>;
  /** Your shares of what friends paid (services/hubLedger.ts hubShares), when they count. */
  owed?: readonly Transaction[];
}

/** Cash (or a wallet) counted on a day: what's gone since is spending, not itemised. */
export interface CashCount {
  /** The account counted: 'cash', or a wallet's key. */
  account: string;
  date: string;
  /** What was there, in rupees. */
  amount: number;
}

export interface WalletInput {
  /** Every entry as saved. */
  entries: readonly Transaction[];
  /**
   * Counts of Cash and wallets (from 1.15.0, "Cash for everyone, counted").
   * Cash's account, from 1.8.0, holds its first count (what was in hand on
   * its day): it's read as a count too, not an opening balance, since the
   * withdrawals before it went to Cash.
   */
  counts?: readonly CashCount[];
  rules?: readonly PayeeRule[];
  anchors?: AccountAnchors;
  /** The opening balance from before 1.5.9 that no account took over (rupees). */
  unassignedOpening?: number;
  unassignedAsOf?: string | null;
  /** Transfers between your accounts (services/ownTransfers.ts): each id to its other half's. */
  ownPairs?: ReadonlyMap<string, string>;
  /** Payments and their reversals (services/reversals.ts): each id to its other half's. */
  reversedPairs?: ReadonlyMap<string, string>;
  splitz?: SplitzInput;
  business?: boolean;
  own?: readonly OwnField[];
  /** What money awaiting evidence turned out to be (services/ledger/clearings.ts). */
  clearings?: readonly Clearing[];
  /** Values set for what's owned and owed (Update values, services/ledger/ledgerSettings.ts). */
  valuations?: readonly Valuation[];
  /** Loans' and deposits' terms (services/ledger/terms.ts): EMIs and maturities split by them after 45 days; deposits' interest. */
  loans?: readonly LoanTerms[];
  deposits?: readonly DepositTerms[];
  /** Loans' years from their interest certificates: the year's EMIs split and its interest made the lender's. */
  loanYears?: readonly LoanYear[];
  /** TDS by year and kind of income, typed for the year or read from the AIS (tds.ts). */
  tds?: readonly TdsYear[];
  /** What a CAS's units gained or lost as prices moved since its day, from this phone's prices (services/prices). */
  priceMoves?: readonly { id: string; kind: HoldingKind; date: string; delta: number }[];
  /** Today (YYYY-MM-DD), for what has waited 45 days and the interest earned so far; no estimates without it. */
  today?: string;
  /**
   * A card bill paid from a bank: 'clearing' (unset), waiting in Card Bills
   * for the card's statement; 'spending', card spending not itemised (X-CARD),
   * on a plan that takes no card statements (Free) while no card's statement
   * is in the wallet, so it isn't waiting for ever ("Plan Free, Essential and
   * Plus").
   */
  cardBills?: 'clearing' | 'spending';
}

export interface WalletBook extends Book {
  events: readonly LedgerEvent[];
  entries: ReadonlyMap<string, EntryBooking>;
  /** Every field the wallet books to: the chart's and the person's own. */
  chart: ReadonlyMap<string, Field>;
}

const P = (rupees: number): number => Math.round(rupees * 100);
const EARLIEST = '0000-01-01';

/** Unsorted money: neither income nor spending until Review says what it was. */
export const UNSORTED_OUT = 'OUT-090';
export const UNSORTED_IN = 'IN-053';
export const isUnsorted = (code: string): boolean => code === UNSORTED_OUT || code === UNSORTED_IN;

const CLEARING_FIELDS = new Set(FIELDS.filter(f => f.nature === 'clearing').map(f => f.code));

/** One of your accounts a transfer went to or came from, when nothing names it. */
const UNKNOWN_OWN: LedgerAccount = { key: 'liquid:own:unknown', cls: 'liquid', name: 'Your other account (no statement yet)' };

/**
 * What 1.8.0 to 1.14's Count your cash added for cash gone (an entry in Cash):
 * from 1.15.0 a count is kept with the ledger instead, and these book as the
 * framework's unitemised cash spending, as a count would.
 */
export const OLD_COUNT_PAYEE = 'Cash spent, not logged';

/** The digital wallet a top-up went to (or a payment came back from): named by the payee, Paytm or Amazon Pay. */
export const walletOfPayee = (merchant: string | undefined): LedgerAccount => {
  const payee = payeeName(merchant);
  return payee ? wallet(payee, titleOf(payee)) : wallet('', 'Wallet');
};

// ── Payee rules ─────────────────────────────────────────────────────────────

/** The most specific rule whose words are in the payee, or null. */
export function payeeMatcher(rules: readonly PayeeRule[]): (merchant: string | undefined) => PayeeRule | null {
  const compiled = rules
    .map(rule => ({ rule, needle: ` ${matchText(rule.match)} ` }))
    .filter(r => r.needle.trim().length >= MIN_MATCH)
    .sort((a, b) => b.needle.length - a.needle.length);
  return merchant => {
    if (!compiled.length) return null;
    const hay = ` ${matchText(merchant || '')} `;
    return compiled.find(c => hay.includes(c.needle))?.rule ?? null;
  };
}

interface Decided {
  field: string;
  sure: boolean;
  /** The account on the other side, when the field leaves it open. */
  counter?: LedgerAccount;
}

const slugOf = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'x';
const titleOf = (s: string): string => s.replace(/\s+/g, ' ').trim().replace(/\w\S*/g, w => w[0].toUpperCase() + w.slice(1).toLowerCase());

/**
 * What a payee rule says an entry was. A rule saved in 1.15 names its fields
 * (`out`, `in`) and maybe the account; one saved before says its type, read
 * here as the owner decided (3 Dec 2026): money to family is Family Support,
 * a lender's is a loan (Review asks once whether it's a card), "Not counted"
 * is money that passes through you (a reimbursement), and a payee that
 * counts books to its category's field.
 */
function ruleDecides(
  rule: PayeeRule, out: boolean, text: string, chart: ReadonlyMap<string, Field>,
  resolve: (key: string, label?: string) => LedgerAccount | null = accountOfKey,
): Decided | null {
  const chosen = out ? rule.out : rule.in;
  const named = rule.account ? resolve(rule.account, rule.accountLabel) ?? undefined : undefined;
  if (chosen && chart.has(chosen)) return { field: chosen, sure: true, counter: named };
  const who = titleOf(rule.match);
  switch (rule.kind) {
    case 'mine':
      return { field: 'TR-001', sure: true, counter: named ?? { key: `liquid:own:${slugOf(rule.match)}`, cls: 'liquid', name: `${who} (no statement yet)`, label: who } };
    case 'family':
      return { field: out ? 'OUT-043' : 'IN-017', sure: true };
    case 'investment': {
      // Money to it buys (a fund, shares, an FD); money from it is a redemption or a sale.
      const lf = legacyField(out ? 'Investment' : 'Redemption proceeds', out, text);
      return lf ? { field: lf.field, sure: lf.sure, counter: named } : null;
    }
    case 'loan':
      return { field: out ? 'OUT-071' : 'IN-036', sure: true, counter: named ?? (out ? undefined : liability('otherLoan', rule.match, who)) };
    case 'ignore':
      return { field: out ? 'OUT-069' : 'IN-043', sure: true, counter: receivable('reimbursement', rule.match, who) };
    case 'salary':
      return out ? null : { field: 'IN-001', sure: true };
    case 'counts':
      return rule.category ? categoryDecides(rule.category, out, text, chart) : null;
    default:
      return null;
  }
}

/** The field a category name books to: a code, a field's name, one of the person's own, or a name from before 1.15. */
function categoryDecides(category: string, out: boolean, text: string, chart: ReadonlyMap<string, Field>): Decided | null {
  if (chart.has(category)) return { field: category, sure: true };
  const lf = legacyField(category, out, text);
  if (lf) return lf;
  const lower = category.toLowerCase();
  for (const f of chart.values()) if (f.name.toLowerCase() === lower) return { field: f.code, sure: true };
  return null;
}

// ── Accounts ────────────────────────────────────────────────────────────────

/**
 * The ledger key of a wallet account ('hdfc-bank:1234' → 'liquid:hdfc-bank-1234'; Cash → 'liquid:cash');
 * a credit card's is its payable ('card:hdfc-bank:1234' → 'liability:card:hdfc-bank-1234').
 */
export const liquidKeyOf = (key: string): string =>
  key === CASH_KEY ? CASH_ON_HAND.key : key === OTHER_ENTRIES ? 'liquid:other'
    : isCardKey(key) ? `liability:card:${slugOf(key.slice(5))}` : `liquid:${slugOf(key)}`;

/** The wallet's liquid accounts by account key, named as Accounts names them; a card is what's owed on it (1.15.0). */
function liquidAccounts(anchors: AccountAnchors) {
  const made = new Map<string, LedgerAccount>();
  return (key: string): LedgerAccount => {
    let a = made.get(key);
    if (a) return a;
    if (key === CASH_KEY) a = CASH_ON_HAND;
    else if (key === OTHER_ENTRIES) a = { key: 'liquid:other', cls: 'liquid', name: 'Other entries' };
    else if (isCardKey(key)) {
      const anchor = anchors[key];
      const [issuer = 'card', last4 = ''] = key.slice(5).split(':');
      a = card(key.slice(5), anchor ? accountShortLabel(anchor) : `${titleOf(issuer.replace(/-/g, ' '))} card ••${last4}`);
    } else {
      const anchor = anchors[key];
      a = { key: `liquid:${slugOf(key)}`, cls: 'liquid', name: anchor ? accountShortLabel(anchor) : key, type: 'A-001' };
    }
    made.set(key, a);
    return a;
  };
}

/** The transfer field for money from one liquid account to another; to or from a card, the bill paid (1.15.0). */
function transferField(from: LedgerAccount, to: LedgerAccount): string {
  if (to.type === 'L-014' || from.type === 'L-014') return 'TR-010';
  if (to.key === CASH_ON_HAND.key) return 'TR-002';
  if (from.key === CASH_ON_HAND.key) return 'TR-003';
  if (to.type === 'A-004') return 'TR-004';
  if (from.type === 'A-004') return 'TR-005';
  if (to.type === 'A-005') return 'TR-006';
  if (from.type === 'A-005') return 'TR-007';
  return 'TR-001';
}

// ── Booking ─────────────────────────────────────────────────────────────────

/** Rupees to paise, for an entry's parts (EntryParts). */
const splitOf = (t: Transaction): Split | undefined => {
  const p = t.parts;
  if (!p) return undefined;
  const s: Split = {};
  for (const k of ['own', 'tds', 'gain', 'carrying', 'fees', 'income', 'accrued', 'duty'] as const) {
    const v = p[k];
    if (typeof v === 'number' && Number.isFinite(v)) s[k] = P(v);
  }
  return Object.keys(s).length ? s : undefined;
};

export function bookWallet(input: WalletInput): WalletBook {
  const chart = chartWith(input.own ?? []);
  const anchors = input.anchors ?? {};
  const legacy = legacyAccount(anchors);
  const liquidOf = liquidAccounts(anchors);
  // An account a key names (an entry's counter, a rule's account, a clearing's part): the wallet's
  // own liquid accounts by their ledger keys, the person's own fields, and every other kind.
  const liquidByKey = new Map<string, LedgerAccount>();
  for (const key of [...Object.keys(anchors), CASH_KEY, OTHER_ENTRIES]) { const a = liquidOf(key); liquidByKey.set(a.key, a); }
  const resolve = (key: string, label?: string): LedgerAccount | null => {
    const [cls, code] = key.split(':');
    if ((cls === 'expense' || cls === 'income') && chart.has(code)) return cls === 'expense' ? expense(chart.get(code)!) : income(chart.get(code)!);
    return liquidByKey.get(key) ?? accountOfKey(key, label);
  };
  const ruleOf = payeeMatcher(input.rules ?? []);
  const reversed = input.reversedPairs ?? new Map<string, string>();
  const pairs = input.ownPairs ?? new Map<string, string>();
  const shares = input.splitz?.shares ?? new Map<string, number>();
  const byId = new Map(input.entries.map(t => [t.id, t]));

  const events: LedgerEvent[] = [];
  const entries = new Map<string, EntryBooking>();

  // Opening balances first, so each is in place before its account's first day.
  const firstDay = new Map<string, string>();
  for (const t of input.entries) {
    const key = entryAccount(t, legacy);
    const d = t.date.slice(0, 10);
    if (!firstDay.has(key) || d < firstDay.get(key)!) firstDay.set(key, d);
  }
  const opening = (key: string, rupees: number, asOf: string | null | undefined) => {
    const paise = P(rupees);
    if (!paise) return;
    const acct = liquidOf(key);
    const date = asOf ?? firstDay.get(key) ?? EARLIEST;
    events.push({
      id: `opening:${key}`, date, field: 'ADJ-001', amount: Math.abs(paise), status: 'confirmed',
      lines: paise > 0
        ? [{ account: acct, dr: paise, cr: 0 }, { account: EQUITY_OPENING, dr: 0, cr: paise }]
        : [{ account: EQUITY_OPENING, dr: -paise, cr: 0 }, { account: acct, dr: 0, cr: -paise }],
    });
  };
  for (const [key, a] of Object.entries(anchors)) if (key !== CASH_KEY) opening(key, a.opening, a.asOf);
  opening(OTHER_ENTRIES, input.unassignedOpening ?? 0, input.unassignedAsOf ?? null);

  // Cash, from when you first count it (1.15.0: Cash for everyone, counted). Until Cash's first count (or
  // the day Cash was added) a withdrawal is spent the day it's taken, as before, and cash paid in comes
  // off cash spending; from then on money moves into Cash and each count books what's gone.
  const cashAnchor = anchors[CASH_KEY];
  // Cash's account (from 1.8.0) is its first count; without one, the first count saved.
  const cashAdded = cashAnchor ? cashAnchor.asOf ?? firstDay.get(CASH_KEY) ?? EARLIEST : null;
  const cashStart = cashAdded ?? (input.counts ?? []).filter(c => c.account === CASH_KEY).map(c => c.date.slice(0, 10)).sort()[0] ?? null;

  for (const t of input.entries) {
    const out = t.type === TransactionType.EXPENSE;
    const amount = P(t.amount);
    const source = liquidOf(entryAccount(t, legacy));
    const date = t.date.slice(0, 10);
    const text = `${t.merchant ?? ''} ${t.note ?? ''}`.toLowerCase();
    const base = { id: t.id, date, amount, source } as const;
    const captured = !!t.via;
    const settle = (b: Omit<EntryBooking, 'id' | 'posts'> & { posts?: boolean }) =>
      entries.set(t.id, { id: t.id, posts: b.posts ?? true, ...b });
    if (amount <= 0) continue;

    // 1. A payment and its reversal: both halves to Payment Reversals.
    const reversal = reversed.get(t.id);
    if (reversal) {
      events.push({ ...base, field: 'IN-046', direction: out ? 'out' : 'in', status: 'matched' });
      settle({ field: 'IN-046', status: 'matched', why: 'reversal', pair: reversal });
      continue;
    }

    // 2. A transfer between your accounts, found in both statements: booked once, from the debit.
    const pairId = pairs.get(t.id);
    const other = pairId ? byId.get(pairId) : undefined;
    const chosenElsewhere = (x: Transaction | undefined) => !!x?.field && !x.field.startsWith('TR-');
    if (other && !chosenElsewhere(t) && !chosenElsewhere(other)) {
      const otherAcct = liquidOf(entryAccount(other, legacy));
      const from = out ? source : otherAcct;
      const to = out ? otherAcct : source;
      const code = transferField(from, to);
      if (out) events.push({ ...base, field: code, source: from, counter: to, status: 'matched' });
      settle({ field: code, status: 'matched', why: 'pair', pair: other.id, posts: out });
      continue;
    }

    // 3–8. The field.
    let decided: Decided | null = null;
    let why: Why = 'unsorted';
    let rule: PayeeRule | undefined;
    let split = splitOf(t);
    let category: string | Field | undefined;

    if (t.field && chart.has(t.field)) {
      decided = { field: t.field, sure: true, counter: t.counter ? resolve(t.counter) ?? undefined : undefined };
      why = 'chosen';
    }
    // Splitz: your share is spending, the rest is owed to you.
    const share = t.hub?.kind === 'expense' && out ? shares.get(t.id) : undefined;
    if (share !== undefined && share >= 0 && P(share) < amount) {
      const own = categoryDecides(t.category, true, text, chart);
      const ownField = decided && chart.get(decided.field)?.nature === 'expense' ? decided.field : own?.field;
      const sharedField = ownField && chart.get(ownField)?.nature === 'expense' ? ownField : 'X-SHOP';
      decided = { field: 'OUT-068', sure: true };
      split = { own: P(share) };
      category = chart.get(sharedField);
      why = 'split';
    } else if (t.hub?.kind === 'settle') {
      // Paid back between friends: what they owed you comes in; what you owed goes out.
      decided = { field: out ? 'OUT-068' : 'IN-042', sure: true };
      why = 'split';
    }
    // What an earlier Count your cash found gone: cash spending, not itemised.
    if (!decided && out && t.account === CASH_KEY && t.merchant === OLD_COUNT_PAYEE) {
      decided = { field: 'X-CASH', sure: true };
      why = 'category';
    }
    if (!decided) {
      const r = ruleOf(t.merchant);
      if (r) {
        const d = ruleDecides(r, out, text, chart, resolve);
        if (d) { decided = d; why = 'payee'; rule = r; }
      }
    }
    if (!decided) {
      const d = categoryDecides(t.category, out, text, chart);
      if (d) { decided = d; why = 'category'; }
    }
    // Money in from a broker or a fund's registrar is your own money back, not income.
    if (!out && (!decided || isUnsorted(decided.field)) && INVESTMENT_PLATFORM.test(text)) {
      const lf = legacyField('Redemption proceeds', false, text);
      if (lf) { decided = lf; why = 'category'; }
    }
    // A shop the importer couldn't name: what its name says it sells, or Shopping.
    if (out && (!decided || isUnsorted(decided.field)) && why !== 'payee') {
      const payee = payeeName(t.merchant);
      const sells = payee ? categoryFromName(payee) : null;
      const byName = sells ? categoryDecides(sells, true, text, chart) : null;
      if (byName) { decided = { field: byName.field, sure: false }; why = 'shop'; }
      else if (paysAShop(t.merchant)) { decided = { field: 'X-SHOP', sure: false }; why = 'shop'; }
    }
    if (!decided) decided = { field: out ? UNSORTED_OUT : UNSORTED_IN, sure: true };
    if (isUnsorted(decided.field)) why = why === 'chosen' ? 'chosen' : 'unsorted';
    // Before Cash is counted: a withdrawal is cash spent (not itemised); cash paid into the bank comes off it.
    if ((decided.field === 'TR-002' || decided.field === 'TR-003') && source.key !== CASH_ON_HAND.key && !(cashStart && date >= cashStart)) {
      decided = { field: 'X-CASH', sure: decided.sure };
    }
    // No card statement to come (a plan without them, none in the wallet): a card bill paid from a
    // bank is card spending, not itemised, rather than waiting in Card Bills for ever.
    if (decided.field === 'TR-010' && input.cardBills === 'spending' && source.type !== 'L-014') {
      decided = { field: 'X-CARD', sure: decided.sure };
    }
    // A business's or an HUF's wallet (3 Dec 2026: "on the ledger with business fields"): money to or
    // from an account of the owner's that isn't one of the wallet's own (no pair found, no statement
    // here) is the owner's money: drawings going out, capital coming in. Moves between the wallet's
    // own accounts pair up above, and an account chosen for the entry is kept.
    if (input.business && decided.field === 'TR-001' && why !== 'chosen' && (!decided.counter || decided.counter.key.startsWith('liquid:own:'))) {
      decided = { field: out ? 'B-DRW' : 'B-CAP', sure: decided.sure };
    }

    const f = chart.get(decided.field)!;
    const event: LedgerEvent = {
      ...base, field: f.code, status: 'confirmed',
      ...(f.code.startsWith('U-') ? { def: f } : {}),
      ...(split ? { split } : {}),
    };
    // The way the money moved, against the field's kind: a refund on a spending field, money back on an income one.
    if ((f.kind === 'in' || f.kind === 'out') && f.kind !== (out ? 'out' : 'in')) event.direction = out ? 'out' : 'in';

    if (f.kind === 'tr') {
      // The other side: the one the field names (Cash), the rule's account, or one of yours with no statement yet.
      // A card bill paid from a bank waits in Card Bills until the card's statement; a payment the card's own
      // statement shows came from an account of yours with no statement here yet.
      const named = decided.counter
        ?? (f.code === 'TR-002' || f.code === 'TR-003' ? CASH_ON_HAND
          : f.code === 'TR-004' || f.code === 'TR-005' ? walletOfPayee(t.merchant)
          : f.code === 'TR-010' ? (source.type === 'L-014' ? UNKNOWN_OWN : clearing('CL-CARD')) : undefined);
      // A transfer can't be to the account it's in (Cash Withdrawal typed in Cash): the other side is one of yours not named.
      const otherSide = named && named.key !== source.key ? named : UNKNOWN_OWN;
      // Dr where the money went, Cr where it came from: a card bill debits the card (or Card Bills until its statement).
      Object.assign(event, out ? { source, counter: otherSide } : { source: otherSide, counter: source });
    } else if (f.kind === 'adj') {
      // Balance adjustments a statement import made, and ADJ fields chosen for an entry: against opening balances.
      event.field = 'ADJ-001';
      event.lines = out
        ? [{ account: EQUITY_OPENING, dr: amount, cr: 0 }, { account: source, dr: 0, cr: amount }]
        : [{ account: source, dr: amount, cr: 0 }, { account: EQUITY_OPENING, dr: 0, cr: amount }];
    } else {
      if (decided.counter) event.counter = decided.counter;
      if (category) event.category = category;
      // What a template needs that the entry doesn't say.
      if (f.nature === 'contra' && !event.category) event.category = refundOf(t, text, chart);
      if (f.nature === 'asset-swap' && !event.counter) {
        const payee = payeeName(t.merchant) ?? '';
        if (f.code === 'OUT-066' || f.code === 'IN-041') event.counter = receivable(f.code === 'OUT-066' ? 'familyLoan' : 'otherLoan', payee || undefined, payee ? titleOf(payee) : undefined);
        else if (f.code === 'OUT-052' || f.code === 'IN-019') event.counter = holding('bankFd');
      }
      if (f.code === 'OUT-068' && !event.category) event.category = 'X-SHOP';
      if (f.nature === 'borrowing' && !event.counter && f.code === 'IN-036') {
        const payee = payeeName(t.merchant);
        if (payee) event.counter = liability('otherLoan', payee, titleOf(payee));
      }
    }

    // Waiting in Clearing: the split-pending fields, unsorted money, and a card bill paid before its statement.
    const waits = CLEARING_FIELDS.has(f.code) || (f.code === 'TR-010' && (event.counter?.key === 'clearing:CL-CARD' || event.source?.key === 'clearing:CL-CARD'));
    const status: Status = waits ? 'pending' : captured || !decided.sure ? 'suggested' : 'confirmed';
    event.status = status;
    events.push(event);
    settle({ field: event.field, status, why, ...(rule ? { rule } : {}) });
  }

  // Your shares of what friends paid: spending, against what they owe you (no money moved).
  for (const t of input.splitz?.owed ?? []) {
    const amount = P(t.amount);
    if (amount <= 0) continue;
    const d = categoryDecides(t.category, true, '', chart);
    const f = d && chart.get(d.field)?.nature === 'expense' ? chart.get(d.field)! : chart.get('X-SHOP')!;
    const expenseLine = { account: { key: `expense:${f.code}`, cls: 'expense' as const, name: `Expense: ${f.name}`, type: f.code }, dr: amount, cr: 0 };
    events.push({
      id: t.id, date: t.date.slice(0, 10), field: 'OUT-068', amount, status: 'confirmed',
      lines: [expenseLine, { account: receivable('sharedExpense'), dr: 0, cr: amount }] as Line[],
    });
    entries.set(t.id, { id: t.id, field: f.code, status: 'confirmed', why: 'owed', posts: true });
  }

  // A deposit's interest, month by month to today (Estimated): added to the deposit as interest income.
  if (input.today) {
    for (const d of input.deposits ?? []) {
      const acct = resolve(d.account, d.label);
      if (!acct || acct.cls !== 'asset') continue;
      for (const a of depositAccruals(d, input.today)) {
        const paise = Math.round(a.amount * 100);
        if (paise <= 0) continue;
        events.push({
          id: `accrue:${d.id}:${a.date}`, date: a.date, field: 'IN-008', amount: paise, status: 'estimated',
          lines: [{ account: acct, dr: paise, cr: 0 }, { account: income(chart.get('IN-008')!), dr: 0, cr: paise }],
        });
      }
    }
  }

  // Money waiting 45 days or more, with a loan's or a deposit's terms to go by, gets an Estimated split
  // (the framework's Clearing sheet); evidence typed later replaces it.
  // A loan's year with its interest certificate splits that year's EMIs by the lender's totals, before any schedule.
  const explained = new Set((input.clearings ?? []).flatMap(c => c.entries));
  const years = input.loanYears ?? [];
  const terms = input.today && ((input.loans?.length ?? 0) > 0 || (input.deposits?.length ?? 0) > 0);
  const waiting = terms || years.length
    ? input.entries.flatMap(t => {
      const b = entries.get(t.id);
      if (!b || !b.posts || b.status !== 'pending') return [];
      const loan = b.field === 'OUT-071' || b.field === 'OUT-072' ? loanOf(t, b).key : undefined;
      return [{ id: t.id, date: t.date.slice(0, 10), amount: t.amount, field: b.field, ...(loan ? { loan } : {}) }];
    })
    : [];
  const certified = years.length ? certificateClearings(waiting, input.clearings ?? [], years, explained, input.today) : [];
  for (const c of certified) for (const id of c.entries) explained.add(id);
  const scheduled = terms ? scheduleClearings(waiting, input.loans ?? [], input.deposits ?? [], input.today!, explained) : [];

  // Clearings: each explains entries waiting in one Clearing account; its parts add up to what they moved (I-6).
  const clearingProblems: Problem[] = [];
  const eventById = new Map(events.map(e => [e.id, e]));
  for (const c of [...(input.clearings ?? []), ...certified, ...scheduled]) {
    let code: ClearingCode | null = null;
    let net = 0;
    let ok = true;
    for (const id of c.entries) {
      const b = entries.get(id);
      const e = eventById.get(id);
      const c2 = b && e && b.posts && !b.cleared ? clearingOfEvent(e) : null;
      if (!c2 || (code && c2 !== code)) { ok = false; break; }
      code = c2;
      for (const l of postLines(e!)) if (l.account.key === `clearing:${c2}`) net += l.dr - l.cr;
    }
    if (!ok || !code || CLEARING_SIDE[code] === 'either') {
      clearingProblems.push({ rule: 'I-6', event: `clear:${c.id}`, date: c.date, detail: 'It explains entries that aren\'t waiting in one Clearing account' });
      continue;
    }
    const owed = Math.abs(net);
    const parts = c.parts.map(p => ({ account: resolve(p.key, p.label), paise: Math.round(p.amount * 100) }));
    if (parts.some(p => !p.account) || partsTotal(c.parts) !== owed || (CLEARING_SIDE[code] === 'in' ? net >= 0 : net <= 0)) {
      clearingProblems.push({ rule: 'I-6', event: `clear:${c.id}`, date: c.date, detail: `Its parts add up to ${partsTotal(c.parts)} paise, not the ${owed} waiting` });
      continue;
    }
    events.push({
      id: `clear:${c.id}`, date: c.date, field: c.by === 'evidence' ? 'ADJ-005' : 'ADJ-006', amount: owed,
      status: c.by === 'evidence' ? 'reconciled' : 'estimated',
      lines: clearLines(code, parts.map(p => ({ account: p.account!, paise: p.paise }))),
    });
    for (const id of c.entries) {
      const b = entries.get(id)!;
      entries.set(id, { ...b, cleared: c.id, status: c.by === 'evidence' ? 'reconciled' : 'estimated' });
    }
  }

  // A loan's year, from its interest certificate (the framework's "reconcile yearly"): the year's interest
  // made what the lender says, the difference moving between the interest and the loan (a Lender Balance
  // Correction, ADJ-009). What the certificate counts beyond the EMIs the wallet cleared was paid with money
  // the wallet doesn't hold, so it comes in as an opening balance does. A year not yet over waits.
  for (const y of years) {
    if (!yearEnded(y.year, input.today)) continue;
    const acct = resolve(y.account, y.label);
    const interestAcct = resolve(`expense:${interestFieldOf(y.account)}`);
    if (!acct || acct.cls !== 'liability' || !interestAcct) {
      clearingProblems.push({ rule: 'I-1', event: `year:${y.id}`, date: yearDays(y.year).to, detail: `${y.account} isn't a loan` });
      continue;
    }
    const { from, to } = yearDays(y.year);
    let interest = 0, principal = 0;
    for (const e of events) {
      if (e.date < from || e.date > to || !e.id.startsWith('clear:')) continue;
      const lines = postLines(e);
      if (!lines.some(l => l.account.key === acct.key)) continue;
      for (const l of lines) {
        if (l.account.key === interestAcct.key) interest += l.dr - l.cr;
        else if (l.account.key === acct.key) principal += l.dr - l.cr;
      }
    }
    const moreInterest = P(y.interest) - interest;
    const outside = P(y.interest) + P(y.principal) - interest - principal;
    const lines: Line[] = [];
    const add = (account: LedgerAccount, paise: number) => {
      if (paise > 0) lines.push({ account, dr: paise, cr: 0 });
      else if (paise < 0) lines.push({ account, dr: 0, cr: -paise });
    };
    if (outside > 0) {
      add(interestAcct, moreInterest);
      add(acct, outside - moreInterest);
      add(EQUITY_OPENING, -outside);
    } else {
      add(interestAcct, moreInterest);
      add(acct, -moreInterest);
    }
    if (!lines.length) continue;
    events.push({
      id: `year:${y.id}`, date: to, field: 'ADJ-009', amount: lines.reduce((s, l) => s + l.dr, 0), status: 'reconciled', lines,
    });
  }

  // TDS by year (tds.ts): the year's TDS of each kind of income (the AIS's, else what was typed for the year)
  // less what the books hold of it already (entries' TDS, an FD's TDS from its advice), booked as TDS Credit
  // from 26AS or AIS (ADJ-007) on the year's last day (today, in a year not over), grossing up the income.
  const tdsList = input.tds ?? [];
  for (const key of new Set(tdsList.map(t => `${t.year}|${t.kind}`))) {
    const [year, kind] = key.split('|') as [string, TdsKind];
    const want = kind === 'other' ? null : yearTds(tdsList, year, kind);
    if (want === null) continue;
    const { from, to } = yearDays(year);
    if (input.today && input.today < from) continue;
    const fields = new Set(TDS_FIELDS[kind].map(c => `income:${c}`));
    let held = 0;
    for (const e of events) {
      if (e.date < from || e.date > to) continue;
      const lines = postLines(e);
      const credit = lines.reduce((x, l) => x + (l.account.key === TAX_CREDIT.key ? l.dr - l.cr : 0), 0);
      if (credit <= 0) continue;
      const ofKind = lines.some(l => fields.has(l.account.key))
        || (kind === 'interest' && lines.some(l => l.account.key === 'clearing:CL-FDM' || l.account.key === 'clearing:CL-BND'));
      if (ofKind) held += credit;
    }
    const extra = want - held;
    if (extra <= 0) continue;
    events.push({
      id: `tds:${year}:${kind}`, date: input.today && input.today < to ? input.today : to, field: 'ADJ-007', amount: extra,
      category: TDS_FIELDS[kind][0], status: tdsList.some(t => t.year === year && t.kind === kind && t.source === 'ais') ? 'reconciled' : 'confirmed',
    });
  }

  // Prices (services/prices): what a CAS's units gained or lost since its day, as prices moved: a change in
  // value of the kind's holdings, Estimated, before any value set later finds what the books hold.
  for (const m of input.priceMoves ?? []) {
    const paise = Math.round(m.delta * 100);
    if (!paise) continue;
    events.push({ id: m.id, date: m.date, field: 'ADJ-002', amount: Math.abs(paise), counter: holding(m.kind), delta: paise, status: 'estimated' });
  }

  // Values set for what's owned and owed: the first value of something the books hold nothing of is its
  // opening balance; a later one books the difference, as a change in value (an asset) or the lender's
  // correction (a loan). Each finds what the books say by its day's end, earlier values included.
  if (input.valuations?.length) {
    const vals = [...input.valuations].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
    // What each value covers: its account, or for a kind's holdings together (a CAS), every account of the kind.
    const targets = new Set(vals.filter(v => !v.group).map(v => v.account));
    const groups = new Set(vals.filter(v => v.group).map(v => v.account));
    const covering = (key: string): string[] => {
      const out = targets.has(key) ? [key] : [];
      for (const g of groups) if (key === g || key.startsWith(`${g}:`)) out.push(`group:${g}`);
      return out;
    };
    // A deposit's interest (accrue:…) is in what's held, but doesn't make a first value a change in value.
    const moves = new Map<string, { date: string; paise: number; accrual?: boolean }[]>();
    const note = (key: string, m: { date: string; paise: number; accrual?: boolean }) => {
      for (const k of covering(key)) {
        const list = moves.get(k) ?? [];
        list.push(m);
        moves.set(k, list);
      }
    };
    for (const e of events) {
      for (const l of postLines(e)) note(l.account.key, { date: e.date, paise: l.dr - l.cr, ...(e.id.startsWith('accrue:') ? { accrual: true } : {}) });
    }
    for (const v of vals) {
      const acct = resolve(v.account, v.label);
      if (!acct || (acct.cls !== 'asset' && acct.cls !== 'liability')) {
        clearingProblems.push({ rule: 'I-1', event: `value:${v.id}`, date: v.date, detail: `${v.account} can't be valued` });
        continue;
      }
      const list = moves.get(v.group ? `group:${acct.key}` : acct.key) ?? [];
      let held = 0, seen = false;
      for (const m of list) if (m.date <= v.date) { held += m.paise; if (!m.accrual) seen = true; }
      const want = acct.cls === 'liability' ? -P(v.value) : P(v.value);
      const diff = want - held;
      const status: Status = v.basis === 'statement' ? 'reconciled' : 'estimated';
      let e: LedgerEvent | null = null;
      if (!seen && (diff > 0 || (diff < 0 && acct.cls === 'liability'))) {
        // The first value of something the books hold nothing of (but its interest so far): its opening.
        e = { id: `value:${v.id}`, date: v.date, field: 'ADJ-001', amount: Math.abs(diff), counter: acct, status };
      } else if (diff !== 0) {
        e = acct.cls === 'asset'
          ? { id: `value:${v.id}`, date: v.date, field: 'ADJ-002', amount: Math.abs(diff), counter: acct, delta: diff, status }
          : {
            id: `value:${v.id}`, date: v.date, field: 'ADJ-009', amount: Math.abs(diff), status,
            lines: diff > 0
              ? [{ account: acct, dr: diff, cr: 0 }, { account: EQUITY_OPENING, dr: 0, cr: diff }]
              : [{ account: EQUITY_OPENING, dr: -diff, cr: 0 }, { account: acct, dr: 0, cr: -diff }],
          };
      }
      if (!e) continue;
      events.push(e);
      // What it booked is in what every later value covering this account finds.
      note(acct.key, { date: v.date, paise: want - held });
    }
  }

  // Counts last: each finds what the ledger says is there by its day's end, and books the difference.
  // Cash's account (from 1.8.0) holds its first count; a count saved later on the same day comes after it.
  const cash = anchors[CASH_KEY];
  const lastOfDay = new Map<string, CashCount>();
  for (const c of [
    ...(cash && cashAdded ? [{ account: CASH_KEY, date: cashAdded, amount: cash.opening }] : []),
    // A count of Cash from before the day it was added isn't one (Cash starts with what was in hand that day).
    ...(input.counts ?? []).filter(c => c.account !== CASH_KEY || !cashAdded || c.date.slice(0, 10) >= cashAdded),
  ]) lastOfDay.set(`${c.account}|${c.date.slice(0, 10)}`, c);
  const counts = [...lastOfDay.values()];
  // Cash by its key; a wallet by its ledger key ('liquid:wallet:paytm'); a bank account by its key.
  const countedAccount = (key: string): LedgerAccount =>
    key === CASH_KEY ? CASH_ON_HAND : key.startsWith('liquid:') ? liquidByKey.get(key) ?? accountOfKey(key) ?? liquidOf(key) : liquidOf(key);
  if (counts.length) {
    counts.sort((a, b) => (a.date.slice(0, 10) < b.date.slice(0, 10) ? -1 : a.date.slice(0, 10) > b.date.slice(0, 10) ? 1 : 0));
    const held = new Map<string, number>();
    const byDay = [...events].map(e => ({ e, day: e.date })).sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0));
    let i = 0;
    for (const c of counts) {
      const acct = countedAccount(c.account);
      while (i < byDay.length && byDay[i].day <= c.date.slice(0, 10)) {
        for (const l of postLines(byDay[i].e)) if (l.account.cls === 'liquid') held.set(l.account.key, (held.get(l.account.key) ?? 0) + l.dr - l.cr);
        i++;
      }
      const gone = (held.get(acct.key) ?? 0) - P(c.amount);
      if (!gone) continue;
      const spend = c.account === CASH_KEY ? 'X-CASH' : 'X-WALT';
      const f = chart.get(spend)!;
      const lines: Line[] = gone > 0
        ? [{ account: { key: `expense:${spend}`, cls: 'expense', name: `Expense: ${f.name}`, type: spend }, dr: gone, cr: 0 }, { account: acct, dr: 0, cr: gone }]
        : [{ account: acct, dr: -gone, cr: 0 }, { account: EQUITY_OPENING, dr: 0, cr: -gone }];
      const e: LedgerEvent = { id: `count:${c.account}:${c.date.slice(0, 10)}`, date: c.date.slice(0, 10), field: gone > 0 ? spend : 'ADJ-001', amount: Math.abs(gone), status: 'confirmed', lines };
      events.push(e);
      held.set(acct.key, (held.get(acct.key) ?? 0) - gone);
    }
  }

  const b = book(events);
  return { ...b, problems: [...b.problems, ...clearingProblems], events, entries, chart };
}

/** The Clearing account an entry's event waits in, or null (a card bill paid before its statement waits in Card Bills). */
function clearingOfEvent(e: LedgerEvent): ClearingCode | null {
  if (e.field === 'TR-010') return e.counter?.key === 'clearing:CL-CARD' || e.source?.key === 'clearing:CL-CARD' ? 'CL-CARD' : null;
  return CLEARING_OF_FIELD[e.field] ?? null;
}

/** An event's lines, or none when it can't be booked (book() reports it). */
const postLines = (e: LedgerEvent): Line[] => {
  try { return post(e); } catch { return []; }
};

/** The spending a refund reduces: the shop or app's (by its brand, or what its name says it sells), or Shopping. */
function refundOf(t: Transaction, text: string, chart: ReadonlyMap<string, Field>): string {
  const payee = payeeName(t.merchant);
  const sells = brandCategory(t.merchant ?? '') ?? (payee ? categoryFromName(payee) : null);
  const d = sells ? categoryDecides(sells, true, text, chart) : null;
  return d && chart.get(d.field)?.nature === 'expense' ? d.field : 'X-SHOP';
}
