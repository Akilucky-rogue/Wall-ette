import { IS_IOS } from '../../utils/platform';
import { indiaDay } from '../../services/noticeRules';
import { isGiven, PLAN_LIMITS, type Entitlement } from '../../services/planRules';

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

/** The last day of Plus for someone it was given to (a gift, a friend's month, joining before paid plans), 'YYYY-MM-DD'; null for anyone else. */
export const freePlusUntil = (e: Entitlement | null): string | null => (e?.plan === 'plus' && isGiven(e) ? indiaDay(e.expiresAt) : null);
/** The same, only for someone who has it because they joined before paid plans started. */
export const earlyEnd = (e: Entitlement | null): string | null => (e?.source === 'early' ? freePlusUntil(e) : null);
