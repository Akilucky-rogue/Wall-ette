/**
 * Free, Essential and Plus, as wall-ette.com sells them (site/src/lib/plans.ts
 * and programs.ts; the owner's decisions of 21 Dec 2026, "Plan Free,
 * Essential and Plus"): the products in Google Play and the App Store, each
 * plan's limits, what each plan opens, and how a member moves between plans.
 * Free needs no purchase and never ends; Essential and Plus are the paid
 * plans. Paid plans stay switched off (config/app.plansLive) until the
 * production release, and until then everything is open, as before.
 *
 * Pure, with no imports, so the check scripts can test it in Node;
 * functions/src/plans.ts repeats the few constants the server needs, and
 * scripts/check-plans.mjs keeps the copies equal.
 */

/** The paid plans, one store product each. */
export type PlanId = 'essential' | 'plus';
/** What a member is on: Free, or a paid plan. */
export type Tier = 'free' | PlanId;
export type Cycle = 'monthly' | 'yearly';

// ── Google Play ──────────────────────────────────────────────────────────────

/** One subscription per plan in Play Console. Play never reuses an id. */
export const PLAY_PRODUCTS: Readonly<Record<PlanId, string>> = { essential: 'essential', plus: 'plus' };
/** Each subscription's base plans: essential-monthly, essential-yearly, plus-monthly, plus-yearly. */
export const basePlanId = (plan: PlanId, cycle: Cycle): string => `${plan}-${cycle}`;
/** The 30-day ₹0 offer on every base plan, for people who never had a subscription in the app. */
export const FREE_MONTH_OFFER = 'free-month';

/** The plan and period of a Play base plan id; null for anything else. */
export function planOfBasePlan(id: string | null | undefined): { plan: PlanId; cycle: Cycle } | null {
  const m = /^(essential|plus)-(monthly|yearly)$/.exec(id ?? '');
  return m ? { plan: m[1] as PlanId, cycle: m[2] as Cycle } : null;
}

// ── The App Store ────────────────────────────────────────────────────────────

/**
 * One auto-renewable subscription per plan and period, all four in one
 * subscription group ranked Plus yearly, Plus monthly, Essential yearly,
 * Essential monthly, so Apple moves a member between them as changeOf says:
 * up (or to yearly) now, down at the renewal. Apple never reuses an id.
 */
export const APPLE_PRODUCTS: Readonly<Record<PlanId, Readonly<Record<Cycle, string>>>> = {
  essential: { monthly: 'essential_monthly', yearly: 'essential_yearly' },
  plus: { monthly: 'plus_monthly', yearly: 'plus_yearly' },
};
export const appleProductId = (plan: PlanId, cycle: Cycle): string => APPLE_PRODUCTS[plan][cycle];

/** The plan and period of an App Store product id; null for anything else. */
export function planOfAppleProduct(id: string | null | undefined): { plan: PlanId; cycle: Cycle } | null {
  const m = /^(essential|plus)_(monthly|yearly)$/.exec(id ?? '');
  return m ? { plan: m[1] as PlanId, cycle: m[2] as Cycle } : null;
}

/** Where a paid plan is billed, and so where it's changed or cancelled. */
export type Store = 'play' | 'apple';
export const STORE_NAME: Readonly<Record<Store, string>> = { play: 'Google Play', apple: 'the App Store' };

const isStore = (s: GrantSource | null | undefined): s is Store => s === 'play' || s === 'apple';
export type Bill = StorePlan & { plan: PlanId; source: Store };
/**
 * What the stores bill this member for: the plan they're on, and one that
 * goes on being billed besides it (under a plan they were given, or in the
 * other store). None for gifts, student access and the like.
 */
export const billsOf = (e: Entitlement | null): Bill[] =>
  [e, e?.billed].flatMap(p => (p?.plan && isStore(p.source) ? [{ ...p, plan: p.plan, source: p.source }] : []));
/** The first of them: the plan that's changed or cancelled when they choose another. */
export const billedOf = (e: Entitlement | null): Bill | null => billsOf(e)[0] ?? null;
/** The store that bills them; null when none does. */
export const storeOf = (e: Entitlement | null): Store | null => billedOf(e)?.source ?? null;

/** The store's name at the start of a sentence. */
export const storeTitle = (s: Store): string => (s === 'apple' ? 'The App Store' : 'Google Play');
/**
 * Where, and by when, a plan billed by this store is cancelled, followed by
 * the moment ("then", "a renewal"). Apple stops a renewal only if it's
 * cancelled at least 24 hours before the period ends.
 */
export const CANCEL_IN: Readonly<Record<Store, string>> = {
  play: 'in Google Play before',
  apple: 'in Settings → your name → Subscriptions, at least 24 hours before',
};
/** Where the payment method for this store's plan is updated. */
export const PAYMENT_IN: Readonly<Record<Store, string>> = {
  play: 'in Google Play',
  apple: 'on your Apple Account (Settings → your name → Payment and Shipping)',
};

// ── The terms (wall-ette.com/pricing) ────────────────────────────────────────

/**
 * Rupees with GST, as on wall-ette.com (the owner, 21 Dec 2026, and 25 Dec:
 * Essential is ₹69 a month from the start, and Plus ₹89 a month or ₹999 a
 * year). The stores show their own price string at checkout.
 */
export const PRICES: Readonly<Record<PlanId, Readonly<Record<Cycle, number>>>> = {
  essential: { monthly: 69, yearly: 699 },
  plus: { monthly: 89, yearly: 999 },
};
export const TRIAL_DAYS = 30;

/**
 * Each plan's limits ("Plan Free, Essential and Plus", the Features tab).
 * Infinity: no limit.
 * - bankAccounts, cards: whose statements are taken; past the limit an
 *   account's entries stay, read-only;
 * - wallets: digital wallets listed among your accounts;
 * - months: how far back Pulse, reports and new entries reach (this month
 *   and the ones before it); every entry stays in Vault whatever its date;
 * - categoryLimits, goals: in Vault › Budget;
 * - shares: people your money is shared with (Shared), checked by the
 *   server too;
 * - profiles: profiles you manage (a family member, a business, an HUF).
 */
export interface PlanLimits {
  bankAccounts: number;
  cards: number;
  wallets: number;
  months: number;
  categoryLimits: number;
  goals: number;
  shares: number;
  profiles: number;
}
export const PLAN_LIMITS: Readonly<Record<Tier, Readonly<PlanLimits>>> = {
  free: { bankAccounts: 1, cards: 0, wallets: 0, months: 3, categoryLimits: 3, goals: 1, shares: 3, profiles: 0 },
  essential: { bankAccounts: 2, cards: 2, wallets: 2, months: 12, categoryLimits: Infinity, goals: Infinity, shares: 3, profiles: 0 },
  plus: { bankAccounts: Infinity, cards: Infinity, wallets: Infinity, months: Infinity, categoryLimits: Infinity, goals: Infinity, shares: 10, profiles: 5 },
};
/** While paid plans are switched off: everything as before (three shares, five profiles). */
export const OPEN_LIMITS: Readonly<PlanLimits> = { ...PLAN_LIMITS.plus, shares: 3 };

/** Spread (wall-ette.com/spread). */
export const REFERRAL_REWARD_MONTHS = 1;
/** A friend's code counts for this long after they join. */
export const REFERRAL_WINDOW_DAYS = 30;
export const GIFT_MONTHS = 12;
/**
 * People who joined before paid plans started have this plan at ₹0 for this
 * many months from that day, with no payment details and no renewal (the
 * owner, 25 Dec 2026). The server gives it: functions/src/grants.ts earlyGrant.
 */
export const EARLY_PLAN: PlanId = 'plus';
export const EARLY_MONTHS = 3;
export const STUDENT_MIN_AGE = 18;
/** Student access is checked again this often, and never runs past the course's end. */
export const STUDENT_RECHECK_MONTHS = 12;

// ── Who can do what ──────────────────────────────────────────────────────────

/**
 * What a member can do now:
 * - 'open': paid plans aren't switched on (config/app.plansLive), so
 *   everything is open, as before.
 * - 'plus', 'essential': their paid plan.
 * - 'free': no paid plan, never chosen or ended. Free never ends: entries,
 *   imports and payments from apps go on within Free's limits, and nothing is
 *   ever deleted.
 */
export type Access = 'open' | Tier;

const RANK: Readonly<Record<Access, number>> = { free: 0, essential: 1, plus: 2, open: 3 };
/** This access has at least what `tier` opens. */
export const atLeast = (access: Access, tier: Tier): boolean => RANK[access] >= RANK[tier];

/** The limits that apply now. */
export const limitsOf = (access: Access): Readonly<PlanLimits> => (access === 'open' ? OPEN_LIMITS : PLAN_LIMITS[access]);

/**
 * What a paid plan opens ("Plan Free, Essential and Plus", the Features tab):
 * the cheapest plan that has it. Counted things (accounts, cards, wallets,
 * months, category limits, goals, shares, profiles) are in PLAN_LIMITS.
 */
export type Feature =
  // Essential
  | 'trends' | 'flow' | 'balance-trend' | 'recurring' | 'bill-reminders' | 'budget-plan'
  | 'split-extras' | 'display-currency' | 'accent'
  // Plus
  | 'story' | 'rewind' | 'statements' | 'net-worth' | 'documents' | 'household' | 'tax-pack'
  | 'ask' | 'priority-support';

export const FEATURE_PLAN: Readonly<Record<Feature, PlanId>> = {
  trends: 'essential',
  flow: 'essential',
  'balance-trend': 'essential',
  recurring: 'essential',
  'bill-reminders': 'essential',
  'budget-plan': 'essential',
  'split-extras': 'essential',
  'display-currency': 'essential',
  accent: 'essential',
  story: 'plus',
  rewind: 'plus',
  statements: 'plus',
  'net-worth': 'plus',
  documents: 'plus',
  household: 'plus',
  'tax-pack': 'plus',
  ask: 'plus',
  'priority-support': 'plus',
};

export type GrantSource = 'play' | 'apple' | 'web' | 'gift' | 'student' | 'reward' | 'early';

export type EntitlementState =
  | 'active' | 'grace' | 'on-hold' | 'paused' | 'canceled' | 'expired' | 'pending' | 'unknown';

/** entitlements/{uid}, written only by the server (functions/src/index.ts). */
export interface Entitlement {
  /** The plan open now; null when none is. */
  plan: PlanId | null;
  cycle: Cycle | null;
  /** Where the open plan comes from. */
  source: GrantSource | null;
  state: EntitlementState;
  /** End of the period paid or granted for, ISO 8601; null if open-ended. */
  expiresAt: string | null;
  /** In the free month. */
  trial: boolean;
  /** The store renews it at expiresAt unless cancelled. */
  autoRenewing: boolean;
  /** When this membership started; a restart starts it again. */
  memberSince: string | null;
  /** A move down or to monthly that starts at the next renewal; cycle is null when the store doesn't say. */
  pendingChange: { plan: PlanId; cycle: Cycle | null } | null;
  /** A licence tester's or sandbox (TestFlight, App Review) purchase: nothing was charged. */
  test: boolean;
  /** Gifts and friends' months that come after the plan open now, in their order (from 1.15.2). */
  next?: Coming[];
  /** A store's plan that's open besides the one above, and so goes on being billed: under one that was given, say (from 1.15.2). */
  billed?: StorePlan | null;
}
export type StorePlan = Pick<Entitlement, 'plan' | 'cycle' | 'source' | 'state' | 'expiresAt' | 'trial' | 'autoRenewing' | 'pendingChange' | 'test'>;

/** Time someone was given that waits its turn (functions/src/grants.ts settle). */
export interface Coming {
  plan: PlanId;
  source: GrantSource;
  /** The whole of it, in months; null once some of it has run, and then `days` are left. */
  months: number | null;
  days: number | null;
  /** When it runs; null while it waits for a plan they pay for that goes on renewing. */
  from: string | null;
  until: string | null;
}

/** A plan someone pays for keeps working this long past its end date in case the store's renewal notice is late. */
export const RENEWAL_SLACK_MS = 3 * 24 * 60 * 60 * 1000;

/** A gift, a code, a friend's invite, or joining before paid plans: nothing renews it, so it ends on its day. */
export const isGiven = (e: { source: GrantSource | null }): boolean => e.source === 'gift' || e.source === 'student' || e.source === 'reward' || e.source === 'early';

const ENDED: Entitlement = {
  plan: null, cycle: null, source: null, state: 'expired', expiresAt: null, trial: false, autoRenewing: false, memberSince: null, pendingChange: null, test: false,
};
/** What planNow last made of a plan: the same plan stays the same object, so screens and reminders don't start over. */
const made = new WeakMap<Entitlement, Entitlement>();
function same(of: Entitlement, now: Entitlement): Entitlement {
  const had = made.get(of);
  if (had && had.source === now.source && had.expiresAt === now.expiresAt && had.next?.length === now.next?.length) return had;
  made.set(of, now);
  return now;
}

/**
 * The member's plan as it stands now. When the day of the one the server
 * last spoke of has passed, the next one they were given takes its place, or
 * the plan a store bills for meanwhile; one that was given has ended by
 * then, before the server has said so too.
 */
export function planNow(e: Entitlement | null, now: number): Entitlement | null {
  if (!e?.plan || !e.expiresAt || !(now >= Date.parse(e.expiresAt))) return e;
  const to = (iso: string | null): number => (iso ? Date.parse(iso) : Infinity);
  const next = (e.next ?? []).filter(n => now < to(n.until));
  const on = next.find(n => now >= to(n.from));
  if (on) {
    return same(e, {
      ...ENDED, plan: on.plan, source: on.source, state: 'active', expiresAt: on.until, memberSince: e.memberSince,
      next: next.filter(n => n !== on), billed: null,
    });
  }
  if (!isGiven(e)) return e;
  const b = e.billed;
  return b?.plan && (b.autoRenewing || now < to(b.expiresAt)) ? same(e, { ...b, memberSince: e.memberSince, next, billed: null }) : ENDED;
}

export interface PlanFacts {
  /** config/app.plansLive. */
  live: boolean;
  entitlement: Entitlement | null;
  now: number;
}

export function accessOf(f: PlanFacts): Access {
  if (!f.live) return 'open';
  const e = planNow(f.entitlement, f.now);
  if (!e?.plan) return 'free';
  if (e.expiresAt) {
    const end = Date.parse(e.expiresAt);
    if (Number.isFinite(end) && f.now >= end + RENEWAL_SLACK_MS) return 'free';
  }
  return e.plan;
}

/** Past its end date by the server's last word: time to ask again. */
export function needsRefresh(f: PlanFacts): boolean {
  const end = f.entitlement?.plan && f.entitlement.expiresAt ? Date.parse(f.entitlement.expiresAt) : NaN;
  return f.live && Number.isFinite(end) && f.now >= end;
}

export const opens = (access: Access, feature: Feature): boolean => atLeast(access, FEATURE_PLAN[feature]);

// ── Each plan's limits on a wallet ───────────────────────────────────────────

/** First day (YYYY-MM-DD) of a plan's months: this month and the ones before it. */
export function historyStart(today: string, months: number): string {
  const y = Number(today.slice(0, 4));
  const m = Number(today.slice(5, 7)) - 1 - (months - 1);
  const year = y + Math.floor(m / 12);
  const month = ((m % 12) + 12) % 12;
  return `${year}-${String(month + 1).padStart(2, '0')}-01`;
}

/** Cash (services/accounts.ts CASH_KEY): not a bank account, so on every plan. */
const CASH = 'cash';
const isCard = (key: string): boolean => key.startsWith('card:');

/**
 * The accounts a plan keeps, of one kind (bank accounts, or cards: keys
 * "card:…"): the ones with the earliest statements in the wallet (accounts
 * as services/accounts.ts keeps them), those with no known day last, up to
 * the plan's limit. Cash is neither and is on every plan.
 */
export function keptAccounts(
  accounts: Readonly<Record<string, { asOf: string | null }>>,
  kind: 'bank' | 'card',
  limit: number,
): string[] {
  const keys = Object.keys(accounts).filter(k => k !== CASH && (kind === 'card') === isCard(k));
  keys.sort((a, b) => {
    const da = accounts[a].asOf ?? '9999-12-31';
    const db = accounts[b].asOf ?? '9999-12-31';
    return da < db ? -1 : da > db ? 1 : a < b ? -1 : a > b ? 1 : 0;
  });
  return keys.slice(0, Math.max(0, limit));
}

export interface Limits {
  access: Access;
  /** The plan's limits (limitsOf). */
  plan: Readonly<PlanLimits>;
  /** historyStart(today) for the plan's months; null with no limit. */
  from: string | null;
  /** Bank accounts the plan keeps (keptAccounts); null with no limit. */
  banks: readonly string[] | null;
  /** Cards the plan keeps; null with no limit. */
  cards: readonly string[] | null;
}

/** A wallet's limits now: what's kept of its accounts and cards, and from when. */
export function limitsFor(
  access: Access,
  accounts: Readonly<Record<string, { asOf: string | null }>>,
  today: string,
): Limits {
  const plan = limitsOf(access);
  return {
    access,
    plan,
    from: Number.isFinite(plan.months) ? historyStart(today, plan.months) : null,
    banks: Number.isFinite(plan.bankAccounts) ? keptAccounts(accounts, 'bank', plan.bankAccounts) : null,
    cards: Number.isFinite(plan.cards) ? keptAccounts(accounts, 'card', plan.cards) : null,
  };
}

/**
 * The cheapest paid plan with more of a limit than this access has ("Essential
 * holds 2 bank accounts" after Free's one); null when nothing holds more.
 */
export function nextPlanFor(access: Access, limit: keyof PlanLimits): PlanId | null {
  const have = limitsOf(access)[limit];
  for (const p of ['essential', 'plus'] as const) if (PLAN_LIMITS[p][limit] > have) return p;
  return null;
}

/**
 * Whether an entry can be changed. An entry in a bank account or a card past
 * the plan's limit stays, read-only, until a plan that holds it; one that
 * belongs to no account (typed in, read from an app) or to Cash can always
 * be changed, and so can an entry of any date. Deleting is always possible.
 */
export function editable(l: Limits, entry: { date: string; account: string }, other: string): boolean {
  const a = entry.account;
  if (a === other || a === CASH) return true;
  if (isCard(a)) return l.cards === null || l.cards.includes(a);
  return l.banks === null || l.banks.includes(a);
}

/**
 * Whether the plan takes a statement of this account (key null: not known
 * yet): one it keeps, or a new one while there's room under its limit.
 */
export function takesAccount(l: Limits, key: string | null): boolean {
  if (key === null || key === CASH) return true;
  const kept = isCard(key) ? l.cards : l.banks;
  if (kept === null || kept.includes(key)) return true;
  return kept.length < (isCard(key) ? l.plan.cards : l.plan.bankAccounts);
}

// ── Moving between plans ─────────────────────────────────────────────────────

export type ChangeKind =
  /** No plan yet: a new subscription, with the free month if Play offers it. */
  | 'start'
  /** Already this plan and period. */
  | 'same'
  /** Essential to Plus, same period: Plus now, the difference charged for the rest of the period. */
  | 'upgrade-now'
  /** Monthly to yearly, or Plus on another period: starts now at the full price; the unused time is added. */
  | 'switch-now'
  /** Plus to Essential, or yearly to monthly: starts at the next renewal. */
  | 'at-renewal';

/** Google Play's subscription replacement mode for the change (@capgo/native-purchases). */
export type Replacement = 'CHARGE_PRORATED_PRICE' | 'CHARGE_FULL_PRICE' | 'DEFERRED';

export interface PlanChange {
  kind: ChangeKind;
  replacement?: Replacement;
}

/** Adds whole months to a YYYY-MM-DD day, keeping the day where the month has it. */
export function addMonths(day: string, months: number): string {
  const y = Number(day.slice(0, 4));
  const m0 = Number(day.slice(5, 7)) - 1 + months;
  const year = y + Math.floor(m0 / 12);
  const month = ((m0 % 12) + 12) % 12;
  const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const d = Math.min(Number(day.slice(8, 10)), last);
  return `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/**
 * How a member moves from their plan to another (wall-ette.com's rules):
 * moving up starts now, and moving down, whenever they ask, at the next
 * renewal. A change on both plan and period at once counts as its upward part.
 */
export function changeOf(current: { plan: PlanId; cycle: Cycle } | null, target: { plan: PlanId; cycle: Cycle }): PlanChange {
  if (!current) return { kind: 'start' };
  if (current.plan === target.plan && current.cycle === target.cycle) return { kind: 'same' };
  if (current.plan === 'plus' && target.plan === 'essential') return { kind: 'at-renewal', replacement: 'DEFERRED' };
  const tierUp = current.plan === 'essential' && target.plan === 'plus';
  if (!tierUp) {
    // Same plan, another period.
    return target.cycle === 'yearly'
      ? { kind: 'switch-now', replacement: 'CHARGE_FULL_PRICE' }
      : { kind: 'at-renewal', replacement: 'DEFERRED' };
  }
  return current.cycle === target.cycle
    ? { kind: 'upgrade-now', replacement: 'CHARGE_PRORATED_PRICE' }
    : { kind: 'switch-now', replacement: 'CHARGE_FULL_PRICE' };
}

// ── What it costs, and when ──────────────────────────────────────────────────

/** Whole percent a yearly plan saves against twelve monthly payments. */
export const yearlySaving = (plan: PlanId): number =>
  Math.max(0, Math.floor((1 - PRICES[plan].yearly / (PRICES[plan].monthly * 12)) * 100));

/** What a year of a plan costs, paid monthly and paid yearly, from its two prices. */
export const yearCosts = (price: Readonly<Record<Cycle, number>>): Record<Cycle, number> => ({
  monthly: Math.round(price.monthly * 12 * 100) / 100,
  yearly: price.yearly,
});

/**
 * The day of the first charge for someone who starts today, YYYY-MM-DD, from
 * the free time as the store counts it ("30 days" on Google Play, "1 month"
 * by the calendar on the App Store); null when there's none.
 */
export function firstChargeDay(trial: string, today: string): string | null {
  const m = /^(\d+) (day|week|month|year)s?$/.exec(trial);
  if (!m) return null;
  const n = Number(m[1]);
  if (m[2] === 'month' || m[2] === 'year') return addMonths(today, m[2] === 'year' ? n * 12 : n);
  const d = new Date(`${today}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + (m[2] === 'week' ? n * 7 : n));
  return d.toISOString().slice(0, 10);
}

/** "24 Jan 2027". */
const dayInWords = (day: string): string =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

/**
 * What starting a plan costs and when, under the button: the price, the day
 * of the first charge, and how to pay nothing. `trial` is the free time this
 * person can still have, in the store's own words; '' for none.
 */
export function startTerms(o: { store: Store; trial: string; price: string; cycle: Cycle; today: string }): string {
  const price = `${o.price} ${o.cycle === 'yearly' ? 'a year' : 'a month'}`;
  const charged = firstChargeDay(o.trial, o.today);
  if (o.store === 'apple') {
    return charged
      ? `₹0 for ${o.trial}, then ${price}, renewing automatically until you cancel. First charge on ${dayInWords(charged)}; cancel ${CANCEL_IN.apple} then, and you pay nothing.`
      : `${price}, charged now and renewing automatically until you cancel ${CANCEL_IN.apple} a renewal.`;
  }
  return charged
    ? `₹0 for ${o.trial}, then ${price}. First charge on ${dayInWords(charged)}; cancel ${CANCEL_IN.play} then and you pay nothing. Google Play asks for a payment method now.`
    : `${price}, charged now and renewing until you cancel in Google Play.`;
}

// ── Codes (redeemed in Self → Your plan) ─────────────────────────────────────

/** Letters and digits that can't be misread for each other (no 0/O, 1/I/L). */
export const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

/** "w-7kq2 m9px" → "W7KQ2M9PX": what a member typed, ready to look up. */
export const normalizeCode = (raw: string): string => raw.toUpperCase().replace(/[^A-Z0-9]/g, '');

/** A code as shown: groups of four, "W7KQ-2M9P". */
export const showCode = (code: string): string => normalizeCode(code).replace(/(.{4})(?=.)/g, '$1-');

/** Plausibly a code: 6 to 16 characters of the alphabet. */
export const looksLikeCode = (raw: string): boolean => {
  const c = normalizeCode(raw);
  return c.length >= 6 && c.length <= 16 && [...c].every(ch => CODE_ALPHABET.includes(ch));
};
