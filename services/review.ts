// ═══════════════════════════════════════════════════════════════
// TO REVIEW — transfers the importer couldn't name, until someone says
// what they were
// ═══════════════════════════════════════════════════════════════
//
// The importer files a UPI, IMPS, NEFT or IFT payment it can't name as
// "Transfer Out", and those count as spending (services/spend.ts). In one
// tester's wallet that was 89% of all payments, under a label that sounded
// settled. So a payment like that shows as "To review" on every screen until
// its payee is sorted, and the review after each import (and in Money moved)
// suggests what each payee was.
//
// Nothing here changes a stored entry: the label is worked out from the
// payee rules each time (WalletContext.transactions), so sorting a payee, or
// deleting its rule, relabels every payment to it at once.
//
// No React or Firebase imports, so the check scripts run it in Node.

import { Transaction, TransactionType, categoryHead, type PayeeKind } from '../types';
import { INVESTMENT_PLATFORM } from './categorize';
import { matchText, payeeName, suggestPayees, type FlowInfo, type PayeeSuggestion } from './spend';
import { categoryFromName, paysAShop } from './merchantHints';

export const TO_REVIEW = 'To review';

/** Categories that only say money was transferred, not what it was for. */
const TRANSFER_CATEGORIES = new Set(['Transfer Out', 'Transfer In', TO_REVIEW]);

/**
 * The category an entry shows under:
 *   - a transfer out to a payee no rule covers: "To review"
 *   - a transfer out to a payee sorted as counting, with a category: that
 *     category (a landlord's payments as Rent)
 *   - otherwise its own category ("To review" kept in storage reads as
 *     Transfer Out or Transfer In once its payee is sorted)
 * Only statement payments with a payee name can be sorted, so only those
 * read "To review"; a transfer typed by hand keeps its category.
 */
export function shownCategory(t: Transaction, info: FlowInfo): string {
  if (!TRANSFER_CATEGORIES.has(t.category)) return t.category;
  const out = t.type === TransactionType.EXPENSE;
  // A payee sorted as counting, with a category: money out shows under it
  // (a landlord's payments as Rent); money in shows under it when it's an
  // income category, so money back from a restaurant never reads as Dining
  // income (from the 3 Dec 2026 review, when Review got the picker).
  if (info.rule?.kind === 'counts' && info.rule.category) {
    const income = categoryHead(info.rule.category) === 'income';
    if (out ? !income : income) return info.rule.category;
  }
  // Money in from a payee marked as your pay reads as Salary.
  if (!out && info.rule?.kind === 'salary') return 'Salary';
  if (out && !info.rule && info.flow === 'spend') {
    const payee = payeeName(t.merchant);
    if (payee) {
      // A shop (its name says what it sells, or its UPI ID is a shop's QR or
      // a gateway's merchant): spending under what it sells, or Other, and
      // nothing to review (services/merchantHints.ts).
      const sells = categoryFromName(payee);
      if (sells) return sells;
      if (paysAShop(t.merchant)) return 'Other';
      return TO_REVIEW;
    }
  }
  return t.category === TO_REVIEW ? (out ? 'Transfer Out' : 'Transfer In') : t.category;
}

/** The list with each entry under the category it shows; unchanged entries keep their object. */
export function withShownCategories(list: readonly Transaction[], flowOf: (t: Transaction) => FlowInfo): Transaction[] {
  return list.map(t => {
    const category = shownCategory(t, flowOf(t));
    return category === t.category ? t : { ...t, category };
  });
}

/**
 * The category to store when an entry shown as `shown` is saved from the
 * Edit dialog with `category`: unchanged from what was shown means the
 * stored one stays, so a relabel never becomes data.
 */
export const categoryToStore = (stored: Transaction, shown: string, category: string): string =>
  category === shown ? stored.category : category;

// ── The review: what each payee was ─────────────────────────────────────────

export type ReviewChoiceId = 'groceries' | 'household' | 'family' | 'mine' | 'investment' | 'loan' | 'rent' | 'software' | 'spend' | 'purchases' | 'staff';

export interface ReviewChoice {
  id: ReviewChoiceId;
  label: string;
  icon: string;
  /** The payee type a tap saves, for versions before 1.15 too. */
  kind: PayeeKind;
  /** For a payee that counts: the old name its payments show under in versions before 1.15. */
  category?: string;
  /** From 1.15.0: the fields its money out and in book to (services/ledger/fields.ts). */
  out?: string;
  in?: string;
}

/**
 * The answers the review offers, in the order shown (the owner's design, 3
 * Dec 2026): the everyday ones a small payment mostly is, then what a payee
 * can be rather than a category. "Other category…" opens the picker.
 * Family is Family Support (the owner's decision 1; a loan to them is a
 * change away), and Loan or card becomes one or the other by the payee's name.
 */
export const REVIEW_CHOICES: readonly ReviewChoice[] = [
  { id: 'groceries', label: 'Groceries', icon: 'local_grocery_store', kind: 'counts', category: 'Groceries', out: 'OUT-001' },
  { id: 'household', label: 'Household', icon: 'cleaning_services', kind: 'counts', category: 'Groceries', out: 'OUT-004' },
  { id: 'family', label: 'Family', icon: 'diversity_3', kind: 'family', out: 'OUT-043', in: 'IN-017' },
  { id: 'mine', label: 'My account', icon: 'account_balance', kind: 'mine', out: 'TR-001', in: 'TR-001' },
  { id: 'investment', label: 'Investment', icon: 'trending_up', kind: 'investment' },
  { id: 'loan', label: 'Loan or card', icon: 'credit_card', kind: 'loan' },
];

/** Answers offered first when they're the guess from the name (and not among the others). */
export const GUESS_CHOICES: readonly ReviewChoice[] = [
  { id: 'rent', label: 'Rent or maintenance', icon: 'home', kind: 'counts', category: 'Rent', out: 'OUT-005' },
  { id: 'software', label: 'Software', icon: 'terminal', kind: 'counts', category: 'Software', out: 'OUT-086' },
];

/**
 * A business's answers (from 1.13.0): what it buys, its staff, and its
 * owner where the others have "My account" (capital and drawings); no
 * family.
 */
export const BUSINESS_REVIEW_CHOICES: readonly ReviewChoice[] = [
  { id: 'purchases', label: 'Purchases', icon: 'inventory_2', kind: 'counts', category: 'Purchases', out: 'B-PUR' },
  { id: 'staff', label: 'Salaries & wages', icon: 'badge', kind: 'counts', category: 'Salaries & wages', out: 'B-WAG' },
  { id: 'rent', label: 'Rent', icon: 'home', kind: 'counts', category: 'Rent', out: 'OUT-005' },
  { id: 'software', label: 'Software', icon: 'terminal', kind: 'counts', category: 'Software', out: 'OUT-086' },
  { id: 'investment', label: 'Investment', icon: 'trending_up', kind: 'investment' },
  { id: 'mine', label: 'The owner', icon: 'person', kind: 'mine', out: 'B-DRW', in: 'B-CAP' },
  { id: 'loan', label: 'Loan or card', icon: 'credit_card', kind: 'loan' },
];

// A card issuer rather than a lender: a card bill, not an EMI.
const CARD_WORDS = /\bcards?\b|\bcc\b|credit ?card|\bcred\b|cred club|amex|american express|onecard|\buni card|\bslice\b|sbi ?card|hdfc ?cc|card ?(bill|dues?|payment)/;

/** Is a lender's or card issuer's payee a card (its bills are transfers to the card) rather than a loan? */
export const looksLikeCard = (name: string): boolean => CARD_WORDS.test(name.toLowerCase());

/**
 * The rule a choice saves for a payee: its type and old name for earlier
 * versions, and from 1.15 its fields and account. Loan or card is a loan
 * (EMIs wait in Clearing for the lender's split; money from it is borrowing,
 * on a loan of its own) or a card (its bills move money to the card, or to
 * Card Bills until the card's statement is in), by `asCard` or the name.
 */
export function ruleOfChoice(choice: ReviewChoice, name: string, asCard?: boolean): RuleSave {
  const base: RuleSave = { match: name, kind: choice.kind, ...(choice.category ? { category: choice.category } : {}), ...(choice.out ? { out: choice.out } : {}), ...(choice.in ? { in: choice.in } : {}) };
  if (choice.id !== 'loan') return base;
  if (asCard ?? looksLikeCard(name)) return { match: name, kind: 'loan', out: 'TR-010', in: 'TR-010' };
  const who = name.replace(/\s+/g, ' ').trim();
  const slug = who.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'x';
  return { match: name, kind: 'loan', out: 'OUT-071', in: 'IN-036', account: `liability:otherLoan:${slug}`, accountLabel: who.slice(0, 40) };
}

/** A rule as the wallet saves it (WalletContext savePayeeRules). */
export interface RuleSave {
  match: string;
  kind: PayeeKind;
  category?: string;
  out?: string;
  in?: string;
  account?: string;
  accountLabel?: string;
}

const INVESTMENT_WORDS = /mutual ?fund|\bmf\b|\bamc\b|\bsip\b|securities|broking|brokers?|capital market|invest|wealth|\bnps\b|\bppf\b|demat|clearing|stock ?exchange|\bnse\b|\bbse\b|asset management/;
// Lenders and card issuers (from 1.13.0): EMIs, loan accounts, card bills.
const LOAN_WORDS = /\bloans?\b|\bemi\b|\bnbfc\b|fin ?serv|fincorp|finance (ltd|limited|co)|housing finance|home finance|credit cards?|\bcards? (bill|dues?|payment)|\bcc (bill|payment)|\bbajaj fin|\bhdb\b|tata capital|aditya birla (finance|capital)|\bl ?& ?t finance|muthoot|manappuram|lendingkart|kreditbee|moneyview|money view|onecard|\buni card|\bcred\b|cred club|credila|avanse|home credit|lazypay|\bsimpl\b/;
const RENT_WORDS = /\brent\b|rental|landlord|society|\bchs\b|co ?op(erative)? (hsg|housing)|\bhsg\b|housing|maintenance|apartments?|residency|residences|towers?|heights|owners? association|\brwa\b|nobroker|nestaway|realty|estates?/;
const SOFTWARE_WORDS = /google|apple|microsoft|adobe|openai|chatgpt|anthropic|claude|github|atlassian|jetbrains|notion|figma|canva|zoom|slack|dropbox|digitalocean|hostinger|godaddy|namecheap|cloudflare|vercel|heroku|amazon web services|\baws\b|linode|replit|cursor|grammarly|1password/;
// Words that mark a business, not a person.
const BUSINESS_WORDS = /\b(ltd|limited|pvt|private|llp|inc|corp|corporation|co|company|enterprises?|traders?|trading|stores?|mart|services?|solutions?|technologies|technology|tech|india|bank|finance|financial|payments?|retail|foods?|hotels?|restaurants?|cafe|medical|medicals|pharma|pharmacy|hospital|clinic|motors?|agency|agencies|industries|international|global|digital|systems?|labs?|ventures|associates|group|trust|foundation|centre|center|shop|studio|works|electricals?|electronics|garments|textiles|jewell?ers|sweets|bakery|dairy|kirana|general|automobiles?)\b/;

/**
 * What a payee most likely was, from its name alone, or null when the name
 * says nothing. A guess to tap, never applied without the tap.
 */
export function suggestChoice(name: string, paid?: { out: number; count: number }): ReviewChoiceId | null {
  const text = name.toLowerCase();
  if (INVESTMENT_PLATFORM.test(text) || INVESTMENT_WORDS.test(text)) return 'investment';
  if (LOAN_WORDS.test(text)) return 'loan';
  if (RENT_WORDS.test(text)) return 'rent';
  if (SOFTWARE_WORDS.test(text)) return 'software';
  // A person: two to four words of letters, none a business word.
  const words = matchText(name).split(' ').filter(Boolean);
  if (words.length >= 2 && words.length <= 4 && words.every(w => /^[a-z]+$/.test(w)) && !BUSINESS_WORDS.test(words.join(' '))) {
    // A person paid small sums (under ₹2,000 a time) is more likely a
    // vendor, a driver or a shop's own UPI than family (3 Dec 2026 review).
    if (paid && paid.count > 0 && paid.out / paid.count < 2000) return 'spend';
    return 'family';
  }
  return null;
}

export interface ReviewPayee extends PayeeSuggestion {
  suggestion: ReviewChoiceId | null;
}

/**
 * Payees with payments still to review, money out first and largest first,
 * each with a suggestion. With `onlyIds`, only payees with a payment among
 * those (the rows an import just added).
 */
export function reviewPayees(
  transactions: readonly Transaction[],
  flowOf: (t: Transaction) => FlowInfo,
  onlyIds?: ReadonlySet<string>,
): ReviewPayee[] {
  const list = onlyIds ? transactionsOfPayeesIn(transactions, onlyIds) : transactions;
  return suggestPayees(list, flowOf, 0)
    .filter(p => p.out > 0)
    .map(p => ({ ...p, suggestion: suggestChoice(p.name, p) }));
}

/**
 * Every payment to a payee that has at least one payment among `ids`, so a
 * payee's totals cover all its payments, not only this import's.
 */
export function transactionsOfPayeesIn(transactions: readonly Transaction[], ids: ReadonlySet<string>): Transaction[] {
  const keys = new Set<string>();
  for (const t of transactions) {
    if (!ids.has(t.id)) continue;
    const name = payeeName(t.merchant);
    if (name) keys.add(matchText(name));
  }
  return transactions.filter(t => {
    const name = payeeName(t.merchant);
    return !!name && keys.has(matchText(name));
  });
}

/** Money out still to review in `list` (entries already under their shown category). */
export const toReviewTotal = (list: readonly Transaction[]): { amount: number; count: number } => {
  let amount = 0, count = 0;
  for (const t of list) {
    if (t.category !== TO_REVIEW || t.type !== TransactionType.EXPENSE) continue;
    amount += t.amount;
    count++;
  }
  return { amount, count };
};
