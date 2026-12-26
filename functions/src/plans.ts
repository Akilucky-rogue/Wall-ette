/**
 * The plan constants the server needs: the same as services/planRules.ts in
 * the app (scripts/check-plans.mjs keeps the two equal) and wall-ette.com
 * (site/src/lib/plans.ts, programs.ts).
 */

export type PlanId = 'essential' | 'plus';
export type Cycle = 'monthly' | 'yearly';

/** One Google Play subscription per plan, with base plans `<plan>-monthly` and `<plan>-yearly`. */
export const PLAY_PRODUCTS = { essential: 'essential', plus: 'plus' } as const;
/** The 30-day ₹0 offer on every base plan, for people who never had a subscription. */
export const FREE_MONTH_OFFER = 'free-month';

export const REFERRAL_REWARD_MONTHS = 1;
/** A friend's code counts for this long after they join. */
export const REFERRAL_WINDOW_DAYS = 30;
/** The friend's first paid month must have run this long before both are rewarded. */
export const FIRST_PAID_MONTH_DAYS = 30;
export const GIFT_MONTHS = 12;
/** A gift code works for this long after it's made, to the end of its last day in India. */
export const GIFT_CODE_MONTHS = 12;
export const STUDENT_RECHECK_MONTHS = 12;
/**
 * People who joined before paid plans started have this plan at ₹0 for this
 * many months from that day (the owner, 25 Dec 2026).
 */
export const EARLY_PLAN: PlanId = 'plus';
export const EARLY_MONTHS = 3;

/** Letters and digits that can't be misread for each other (no 0/O, 1/I/L). */
export const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

export const isPlanId = (v: unknown): v is PlanId => v === 'essential' || v === 'plus';
export const isPlayProduct = (v: unknown): v is PlanId => v === PLAY_PRODUCTS.essential || v === PLAY_PRODUCTS.plus;

/** The plan and period of a Play base plan id; null for anything else. */
export function planOfBasePlan(id: string | null | undefined): { plan: PlanId; cycle: Cycle } | null {
  const m = /^(essential|plus)-(monthly|yearly)$/.exec(id ?? '');
  return m ? { plan: m[1] as PlanId, cycle: m[2] as Cycle } : null;
}

/** The app's bundle id (App Store) and package name (Google Play). */
export const BUNDLE_ID = 'com.wallette.app';

/**
 * App Store: one auto-renewable subscription per plan and period, all four in
 * one subscription group, so a change is Apple moving the subscription, never
 * a second one. Apple never reuses a product id.
 */
export const APPLE_PRODUCTS: Readonly<Record<PlanId, Readonly<Record<Cycle, string>>>> = {
  essential: { monthly: 'essential_monthly', yearly: 'essential_yearly' },
  plus: { monthly: 'plus_monthly', yearly: 'plus_yearly' },
};

/** The plan and period of an App Store product id; null for anything else. */
export function planOfAppleProduct(id: string | null | undefined): { plan: PlanId; cycle: Cycle } | null {
  const m = /^(essential|plus)_(monthly|yearly)$/.exec(id ?? '');
  return m ? { plan: m[1] as PlanId, cycle: m[2] as Cycle } : null;
}

/** Whole calendar months later, keeping the day where the month has it (UTC). */
export function addMonths(at: Date, months: number): Date {
  const d = new Date(at.getTime());
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return d;
}

export const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * People one account shares with, by plan (services/planRules.ts
 * PLAN_LIMITS.shares): three on Free and Essential, ten with Plus. Before
 * plans are on for a member, three (MAX_FREE_SHARES in shared.ts).
 */
export const SHARE_LIMITS: Readonly<Record<'free' | PlanId, number>> = { free: 3, essential: 3, plus: 10 };

/** A plan someone pays for keeps working this long past its end date (RENEWAL_SLACK_MS in the app). */
export const RENEWAL_SLACK_MS = 3 * DAY_MS;
/** Given, not bought: nothing renews it, so it ends on its day (isGiven in the app). */
const GIVEN: ReadonlySet<unknown> = new Set(['gift', 'student', 'reward', 'early']);

/**
 * The plan a member is on by the server's summary (entitlements/{uid}), as
 * the app's accessOf has it once plans are on: a paid plan until its end
 * (with the slack for a late renewal notice), one that was given until its
 * day; then what comes next (a gift, a friend's month), or what a store bills
 * meanwhile; otherwise Free.
 */
export function tierOf(summary: { plan?: unknown; source?: unknown; expiresAt?: unknown; next?: unknown; billed?: unknown } | undefined, now: number): 'free' | PlanId {
  if (!summary || !isPlanId(summary.plan)) return 'free';
  const day = (v: unknown): number => (typeof v === 'string' ? Date.parse(v) : NaN);
  const end = day(summary.expiresAt);
  if (!(now >= end)) return summary.plan;
  const next = (Array.isArray(summary.next) ? summary.next as Array<{ plan?: unknown; from?: unknown; until?: unknown }> : [])
    .find(n => now >= day(n.from) && now < day(n.until));
  if (next && isPlanId(next.plan)) return next.plan;
  if (!GIVEN.has(summary.source)) return now >= end + RENEWAL_SLACK_MS ? 'free' : summary.plan;
  const billed = summary.billed as { plan?: unknown; autoRenewing?: unknown; expiresAt?: unknown } | null | undefined;
  return billed && isPlanId(billed.plan) && !(now >= day(billed.expiresAt) + (billed.autoRenewing === true ? RENEWAL_SLACK_MS : 0)) ? billed.plan : 'free';
}
