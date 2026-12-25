import { IS_IOS } from '../../utils/platform';
import { LATER_MONTHLY, PLAN_LIMITS, PRICES, type PlanId } from '../../services/planRules';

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

/** What a plan costs a month after paid plans' first year, when that's more than `now`; null once it's the price, or if it never changes. */
export const laterPrice = (plan: PlanId, now: number = PRICES[plan].monthly): string | null =>
  LATER_MONTHLY[plan] > now
    ? `${money(now)} a month is its price for the first year of paid plans; after that it's ${money(LATER_MONTHLY[plan])}.`
    : null;
