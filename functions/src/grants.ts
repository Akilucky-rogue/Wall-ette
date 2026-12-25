/**
 * A member's plan from all its sources. Pure, so scripts/check-plan-server.mjs
 * can test it in Node.
 *
 * entitlements/{uid}/grants/{source} holds each source: Google Play, the App
 * Store, a gift, student access, a referral reward, an early-member grant, a
 * web subscription. entitlements/{uid} is their summary, the one document the app
 * reads (services/planRules.ts Entitlement): the best plan open now.
 */
import { addMonths, EARLY_MONTHS, EARLY_PLAN, type Cycle, type PlanId } from './plans.js';
import { isPaidSource, type Grant, type GrantState } from './entitlement.js';

/** services/planRules.ts Entitlement. */
export interface Summary {
  plan: PlanId | null;
  cycle: Cycle | null;
  source: Grant['source'] | null;
  state: GrantState;
  expiresAt: string | null;
  trial: boolean;
  autoRenewing: boolean;
  memberSince: string | null;
  pendingChange: { plan: PlanId; cycle: Cycle | null } | null;
  test: boolean;
}

const time = (iso: string | null): number => (iso ? Date.parse(iso) : Number.POSITIVE_INFINITY);

/** A grant gives its plan now: a store's by its state when last read, the rest until they end. */
export function isOpen(g: Grant, now: Date): boolean {
  if (isPaidSource(g.source)) return g.open;
  return g.open && time(g.expiresAt) > now.getTime();
}

const rank = (g: { plan: PlanId }): number => (g.plan === 'plus' ? 2 : 1);

/**
 * The best open grant: Plus over Essential, then the one that runs longest.
 * The membership's start comes from what's paid for (Play, the App Store,
 * the web), so it's the day they joined, not the day of a gift.
 */
export function summarize(grants: readonly Grant[], now: Date): Summary {
  const open = grants.filter(g => isOpen(g, now));
  const best = open.reduce<Grant | null>((b, g) => (!b || rank(g) > rank(b) || (rank(g) === rank(b) && time(g.expiresAt) > time(b.expiresAt)) ? g : b), null);
  const paid = open.find(g => g.source === 'play') ?? open.find(g => g.source === 'apple') ?? open.find(g => g.source === 'web') ?? null;
  if (!best) {
    const last = grants.reduce<Grant | null>((b, g) => (!b || time(g.expiresAt) > time(b.expiresAt) ? g : b), null);
    return {
      plan: null, cycle: null, source: null, state: last?.state === 'pending' ? 'pending' : last ? 'expired' : 'unknown',
      expiresAt: last?.expiresAt ?? null, trial: false, autoRenewing: false, memberSince: null, pendingChange: null, test: false,
    };
  }
  return {
    plan: best.plan,
    cycle: best.cycle,
    source: best.source,
    state: best.state,
    expiresAt: best.expiresAt,
    trial: best.trial,
    autoRenewing: best.autoRenewing,
    memberSince: (paid ?? best).startedAt,
    pendingChange: best.pendingChange,
    test: best.test,
  };
}

/**
 * A grant that isn't from a store: open from now, for `months`. They count
 * from when the plans the member already has for nothing run out (`have`:
 * another gift, a friend's month, the three months for joining before paid
 * plans), when those are no smaller, so neither is lost.
 */
export function extendedGrant(
  source: Exclude<Grant['source'], 'play' | 'apple' | 'web'>,
  plan: PlanId,
  months: number,
  have: readonly Grant[],
  now: Date,
  endsBy: Date | null = null,
): Grant {
  const free = have.filter(g => !isPaidSource(g.source) && isOpen(g, now) && g.expiresAt && rank(g) >= rank({ plan }));
  let end = addMonths(new Date(Math.max(now.getTime(), ...free.map(g => Date.parse(g.expiresAt!)))), months);
  if (endsBy && end > endsBy) end = endsBy;
  const existing = have.find(g => g.source === source);
  return {
    source,
    plan,
    cycle: null,
    open: true,
    state: 'active',
    expiresAt: end.toISOString(),
    trial: false,
    autoRenewing: false,
    startedAt: existing && isOpen(existing, now) ? existing.startedAt : now.toISOString(),
    pendingChange: null,
    test: false,
  };
}

/** An early member's grant, with the day (config/app.plansStartOn) it was worked out from. */
export type EarlyGrant = Grant & { startsOn?: string };

/**
 * For someone who joined before the day paid plans start, by India's
 * calendar: EARLY_PLAN from that day until the end of the day EARLY_MONTHS
 * later, with nothing to pay and no renewal. Null when there's nothing to
 * write: they joined later, or have it already. If the day has moved since,
 * it's worked out again; one without a day in it was given by hand
 * (scripts/plans-admin.mjs early) and stays as it is.
 */
export function earlyGrant(joinedAt: Date, startsOn: string, existing: EarlyGrant | null): EarlyGrant | null {
  const start = new Date(`${startsOn}T00:00:00+05:30`);
  if (!Number.isFinite(start.getTime()) || !(joinedAt.getTime() < start.getTime())) return null;
  if (existing && (existing.startsOn === undefined || existing.startsOn === startsOn)) return null;
  const last = addMonths(new Date(`${startsOn}T00:00:00Z`), EARLY_MONTHS).toISOString().slice(0, 10);
  return {
    source: 'early',
    plan: EARLY_PLAN,
    cycle: null,
    open: true,
    state: 'active',
    expiresAt: new Date(`${last}T23:59:59+05:30`).toISOString(),
    trial: false,
    autoRenewing: false,
    startedAt: start.toISOString(),
    pendingChange: null,
    test: false,
    startsOn,
  };
}

/** Whether a member has ever paid: a store or web membership past its free month. */
export const everPaid = (grants: readonly Grant[]): boolean =>
  grants.some(g => isPaidSource(g.source) && Boolean(g.firstPaidAt));

/**
 * The friend's first paid month is done: they've paid for at least
 * `days` days and their membership is still open (not refunded or ended).
 */
export function firstPaidMonthDone(grants: readonly Grant[], now: Date, days: number): boolean {
  return grants.some(g => isPaidSource(g.source) && isOpen(g, now) && Boolean(g.firstPaidAt)
    && now.getTime() - Date.parse(g.firstPaidAt as string) >= days * 24 * 60 * 60 * 1000);
}

/**
 * How a referral month reaches a member: added to their Google Play or App
 * Store subscription (the store moves the next charge a month later), or as
 * a `reward` grant of their current plan (Essential if they have none).
 */
export type RewardRoute = { kind: 'play' } | { kind: 'apple' } | { kind: 'grant'; plan: PlanId };
export function rewardRoute(grants: readonly Grant[], now: Date): RewardRoute {
  const play = grants.find(g => g.source === 'play' && isOpen(g, now) && g.autoRenewing);
  if (play) return { kind: 'play' };
  const apple = grants.find(g => g.source === 'apple' && isOpen(g, now) && g.autoRenewing);
  if (apple) return { kind: 'apple' };
  const s = summarize(grants, now);
  return { kind: 'grant', plan: s.plan ?? 'essential' };
}
