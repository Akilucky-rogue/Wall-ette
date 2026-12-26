/**
 * A member's plan from all its sources. Pure, so scripts/check-plan-server.mjs
 * and check-gifts.mjs can test it in Node.
 *
 * entitlements/{uid}/grants/{id} holds each source: Google Play, the App
 * Store, each gift, each friend's month, student access, an early-member
 * grant, a web subscription. entitlements/{uid} is their summary, the one
 * document the app reads (services/planRules.ts Entitlement): the best plan
 * open now, what was given that comes after it, and what a store bills
 * meanwhile.
 *
 * Gifts and friend's months take turns (settle), so none of one is lost:
 *   - one after another, Plus first, then the one that was given first
 *   - never beside a plan they pay for: while the store goes on renewing it
 *     they wait, with no day yet; once it's cancelled they start on its last
 *     day; when it ends, at once
 *   - after what has a last day of its own and is no smaller: the three
 *     months for joining before paid plans, student access
 *   - one that has to stop goes on later with exactly what it had left
 */
import {
  addMonths, DAY_MS, EARLY_MONTHS, EARLY_PLAN, RENEWAL_SLACK_MS, STUDENT_RECHECK_MONTHS, type Cycle, type PlanId,
} from './plans.js';
import { isPaidSource, type Grant, type GrantState } from './entitlement.js';

/** A grant with its document's id. */
export type Held = Grant & { id: string };

/** Time they were given that comes after the plan open now. */
export interface Coming {
  plan: PlanId;
  source: Grant['source'];
  /** The whole of it, in months; null once some of it has run, and then `days` are left. */
  months: number | null;
  days: number | null;
  /** When it runs; null while it waits for a plan they pay for that goes on renewing. */
  from: string | null;
  until: string | null;
}

interface PlanFields {
  plan: PlanId | null;
  cycle: Cycle | null;
  source: Grant['source'] | null;
  state: GrantState;
  expiresAt: string | null;
  trial: boolean;
  autoRenewing: boolean;
  pendingChange: { plan: PlanId; cycle: Cycle | null } | null;
  test: boolean;
}

/** services/planRules.ts Entitlement. */
export interface Summary extends PlanFields {
  memberSince: string | null;
  next: Coming[];
  /** A store's plan that's open besides the one shown, and so goes on being billed: under one that was given, say. */
  billed: PlanFields | null;
}

const time = (iso: string | null | undefined): number => (iso ? Date.parse(iso) : Number.POSITIVE_INFINITY);
const rank = (g: { plan: PlanId }): number => (g.plan === 'plus' ? 2 : 1);

/** A gift or a friend's month. One recorded before they took turns has no startsAt: it ran from the day it was given. */
const takesTurns = (g: Grant): boolean => (g.source === 'gift' || g.source === 'reward') && (g.startsAt !== undefined || g.expiresAt !== null);
/** When it runs from: Infinity while it waits with no day. */
const startOf = (g: Grant): number => (g.startsAt === undefined ? Number.NEGATIVE_INFINITY : time(g.startsAt));
/** Whose turn is first: Plus, then the one given first. */
const inTurn = (a: Grant & { id?: string }, b: Grant & { id?: string }): number =>
  rank(b) - rank(a) || Date.parse(a.startedAt ?? '') - Date.parse(b.startedAt ?? '') || (a.id ?? '').localeCompare(b.id ?? '');

/** A grant gives its plan now: a store's by its state when last read, the rest from when they start until they end. */
export function isOpen(g: Grant, now: Date): boolean {
  if (isPaidSource(g.source)) return g.open;
  return g.open && startOf(g) <= now.getTime() && time(g.expiresAt) > now.getTime();
}

/**
 * A store's plan that's over by its own dates, with no word from the store
 * yet: on its last day once it's cancelled, and otherwise when the days
 * everyone allows a late renewal notice have passed too.
 */
const lapsed = (g: Grant, now: Date): boolean =>
  isPaidSource(g.source) && now.getTime() >= time(g.expiresAt) + (g.autoRenewing ? RENEWAL_SLACK_MS : 0);

/**
 * The best open grant: Plus over Essential, then the one that runs longest.
 * A store's plan that has lapsed is shown only when nothing else is open.
 * The membership's start comes from what's paid for (Play, the App Store,
 * the web), so it's the day they joined, not the day of a gift.
 */
export function summarize(grants: ReadonlyArray<Grant & { id?: string }>, now: Date): Summary {
  const open = grants.filter(g => isOpen(g, now));
  const running = open.filter(g => !lapsed(g, now));
  const best = (running.length ? running : open)
    .reduce<Grant | null>((b, g) => (!b || rank(g) > rank(b) || (rank(g) === rank(b) && time(g.expiresAt) > time(b.expiresAt)) ? g : b), null);
  const paid = open.find(g => g.source === 'play') ?? open.find(g => g.source === 'apple') ?? open.find(g => g.source === 'web') ?? null;
  const next = grants.filter(g => takesTurns(g) && g.open && startOf(g) > now.getTime()).sort(inTurn).map((g): Coming => ({
    plan: g.plan,
    source: g.source,
    months: typeof g.leftMs === 'number' ? null : g.months ?? null,
    days: typeof g.leftMs === 'number' ? Math.max(1, Math.round(g.leftMs / DAY_MS)) : null,
    from: g.startsAt ?? null,
    until: g.startsAt ? g.expiresAt : null,
  }));
  if (!best) {
    const last = grants.reduce<Grant | null>((b, g) => (!b || time(g.expiresAt) > time(b.expiresAt) ? g : b), null);
    return {
      plan: null, cycle: null, source: null, state: last?.state === 'pending' ? 'pending' : last ? 'expired' : 'unknown',
      expiresAt: last?.expiresAt ?? null, trial: false, autoRenewing: false, memberSince: null, pendingChange: null, test: false,
      next, billed: null,
    };
  }
  const fields = (g: Grant): PlanFields => ({
    plan: g.plan, cycle: g.cycle, source: g.source, state: g.state, expiresAt: g.expiresAt, trial: g.trial, autoRenewing: g.autoRenewing,
    pendingChange: g.pendingChange, test: g.test,
  });
  const also = running.find(g => isPaidSource(g.source) && g !== best);
  return { ...fields(best), memberSince: (paid ?? best).startedAt, next, billed: also ? fields(also) : null };
}

/**
 * Gives every gift and friend's month its turn (the rules are at the top of
 * this file), and sums the plan up. `moved` are the ones whose days changed,
 * to be written with the summary. Asked again with nothing new, it moves
 * nothing.
 */
export function settle<T extends Held>(held: readonly T[], at: Date): { held: T[]; moved: T[]; summary: Summary } {
  const now = at.getTime();
  // Nothing given runs before this.
  let free = Math.max(now, ...held.filter(g => isPaidSource(g.source) && g.open && !lapsed(g, at))
    .map(g => (g.autoRenewing ? Number.POSITIVE_INFINITY : time(g.expiresAt))));
  const ownDay = held.filter(g => !isPaidSource(g.source) && !takesTurns(g) && isOpen(g, at));
  const turns = new Map<string, Required<Pick<Grant, 'startsAt' | 'expiresAt' | 'leftMs'>>>();
  for (const g of held.filter(x => takesTurns(x) && x.open && time(x.expiresAt) > now).sort(inTurn)) {
    const from = Math.max(free, ...ownDay.filter(o => rank(o) >= rank(g)).map(o => time(o.expiresAt)));
    const running = startOf(g) <= now;
    if (running && from === now) {
      free = time(g.expiresAt);
      continue;
    }
    const leftMs = running ? time(g.expiresAt) - now : g.leftMs ?? null;
    if (from === Number.POSITIVE_INFINITY) {
      turns.set(g.id, { startsAt: null, expiresAt: null, leftMs });
      free = from;
      continue;
    }
    free = leftMs === null ? addMonths(new Date(from), g.months!).getTime() : from + leftMs;
    turns.set(g.id, { startsAt: new Date(from).toISOString(), expiresAt: new Date(free).toISOString(), leftMs });
  }
  const moved: T[] = [];
  const after = held.map(g => {
    const t = turns.get(g.id);
    if (!t || (t.startsAt === (g.startsAt ?? null) && t.expiresAt === g.expiresAt && t.leftMs === (g.leftMs ?? null))) return g;
    const turned = { ...g, ...t };
    moved.push(turned);
    return turned;
  });
  return { held: after, moved, summary: summarize(after, at) };
}

/**
 * What to write when one grant changes (new, or read again from its store),
 * or, with none, when time has passed: that one, the others whose turn moves
 * with it, and the summary.
 */
export function savedWith<T extends Held>(held: readonly T[], changed: T | null, at: Date): { held: T[]; write: T[]; summary: Summary } {
  const { held: after, moved, summary } = settle(changed ? [...held.filter(g => g.id !== changed.id), changed] : held, at);
  const ids = new Set([...moved.map(g => g.id), ...(changed ? [changed.id] : [])]);
  return { held: after, write: after.filter(g => ids.has(g.id)), summary };
}

/** Student access, or joining before paid plans: nothing to pay or renew, until a day of its own. */
export const fixedGrant = (source: 'student' | 'early', plan: PlanId, from: Date, until: Date): Grant => ({
  source, plan, cycle: null, open: true, state: 'active', expiresAt: until.toISOString(), trial: false, autoRenewing: false,
  startedAt: from.toISOString(), pendingChange: null, test: false,
});

/** Essential while someone studies: until it's checked again, and never past the course's last day. */
export const studentGrant = (now: Date, courseEnds: Date): Grant =>
  fixedGrant('student', 'essential', now, new Date(Math.min(addMonths(now, STUDENT_RECHECK_MONTHS).getTime(), courseEnds.getTime())));

/** A gift or a friend's month, given now; settle says when it runs. */
export const givenGrant = (source: 'gift' | 'reward', plan: PlanId, months: number, now: Date): Grant => ({
  source, plan, cycle: null, open: true, state: 'active', expiresAt: null, trial: false, autoRenewing: false,
  startedAt: now.toISOString(), pendingChange: null, test: false, months, startsAt: null, leftMs: null,
});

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
  return { ...fixedGrant('early', EARLY_PLAN, start, new Date(`${last}T23:59:59+05:30`)), startsOn };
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
