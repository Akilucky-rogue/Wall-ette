import { IS_IOS } from '../../utils/platform';
import { indiaDay } from '../../services/noticeRules';
import { FIRST_PRICE_MONTHS, isGiven, LATER_MONTHLY, PLAN_LIMITS, PRICES, type Entitlement, type PlanId } from '../../services/planRules';

/** What the plans sheet and the notice before paid plans start both say, as wall-ette.com/pricing does. */

/** An amount as the stores write it, without ".00" on whole ones. */
export const money = (n: number, currency = 'INR'): string => {
  const digits = Number.isInteger(n) ? 0 : 2;
  return n.toLocaleString('en-IN', { style: 'currency', currency, minimumFractionDigits: digits, maximumFractionDigits: digits });
};

/**
 * What Free holds ("Plan Free, Essential and Plus", the Features tab).
 * iPhones keep other apps' notifications private, so there Free has no
 * payments from them.
 */
export const FREE_HOLDS: readonly string[] = [
  IS_IOS ? 'Typed entries and Cash' : 'Typed entries, Cash and payments from your apps',
  'One bank account, with the balance check',
  `Left to spend, a monthly budget and ${PLAN_LIMITS.free.categoryLimits} category limits`,
  `Pulse for the last ${PLAN_LIMITS.free.months} months`,
  'Splitz groups, splits and settling up',
];

/** A plan by the month as the store sells it: what the step up in its price needs to know. */
interface Sold {
  price: number;
  priceString: string;
  currencyCode: string;
  /** Google Play sells both prices as one offer; the App Store has only the first (services/billing.ts). */
  later: { price: number; priceString: string; months: number } | null;
}

/**
 * The step up in a plan's monthly price, after a member's first months at
 * the lower one: `price` as the store writes prices, and after how many
 * months. Null when it doesn't go up. Ours is in rupees, so it's left out
 * where a store sells in another currency.
 */
export function stepUp(plan: PlanId, sold?: Sold): { amount: number; price: string; months: number } | null {
  if (sold?.later) return { amount: sold.later.price, price: sold.later.priceString, months: sold.later.months };
  const now = sold?.price ?? PRICES[plan].monthly;
  const amount = LATER_MONTHLY[plan];
  if (amount <= now || (sold && sold.currencyCode !== 'INR')) return null;
  return { amount, price: sold && /\.\d\d$/.test(sold.priceString) ? `${money(amount)}.00` : money(amount), months: FIRST_PRICE_MONTHS };
}

/** "₹49 a month is for your first 12 paid months; after that it's ₹69."; null for a plan whose price doesn't go up. */
export function laterPrice(plan: PlanId, sold?: Sold): string | null {
  const step = stepUp(plan, sold);
  return step && `${money(sold?.price ?? PRICES[plan].monthly, sold?.currencyCode)} a month is for your first ${step.months} paid months; after that it's ${money(step.amount, sold?.currencyCode)}.`;
}

/** The last day of Plus for someone it was given to (a gift, a friend's month, joining before paid plans), 'YYYY-MM-DD'; null for anyone else. */
export const freePlusUntil = (e: Entitlement | null): string | null => (e?.plan === 'plus' && isGiven(e) ? indiaDay(e.expiresAt) : null);
/** The same, only for someone who has it because they joined before paid plans started. */
export const earlyEnd = (e: Entitlement | null): string | null => (e?.source === 'early' ? freePlusUntil(e) : null);
