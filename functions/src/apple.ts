/**
 * What an App Store subscription to Essential or Plus gives its owner.
 * Pure, so scripts/check-apple-server.mjs can test it in Node without Apple.
 *
 * Input is the part of a verified signed transaction
 * (JWSTransactionDecodedPayload) and renewal info (JWSRenewalInfoDecodedPayload)
 * this needs, as appleVerify.ts decodes them; output is the `apple` grant
 * (entitlements/{uid}/grants/apple).
 *
 * The four products are one subscription group, so a member's App Store
 * subscription is one chain of transactions under one original transaction
 * id: renewals, moves up and down, and a restart after a lapse all keep it.
 */
import { createHash } from 'node:crypto';
import { planOfAppleProduct } from './plans.js';
import type { Grant, GrantState, Ownership } from './entitlement.js';

/** The fields of a verified App Store transaction this uses. Times are milliseconds. */
export interface AppleTransaction {
  originalTransactionId?: string;
  transactionId?: string;
  bundleId?: string;
  productId?: string;
  purchaseDate?: number;
  originalPurchaseDate?: number;
  expiresDate?: number;
  appAccountToken?: string;
  /** 'Auto-Renewable Subscription' for ours. */
  type?: string;
  /** 'PURCHASED', or 'FAMILY_SHARED' when someone else's purchase is shared. */
  inAppOwnershipType?: string;
  revocationDate?: number;
  isUpgraded?: boolean;
  /** 1 introductory (the free month), 2 promotional, 3 offer code, 4 win-back. */
  offerType?: number;
  offerDiscountType?: string;
  environment?: string;
  transactionReason?: string;
  signedDate?: number;
}

/** The fields of a verified renewal info this uses: what happens at the next renewal. */
export interface AppleRenewal {
  originalTransactionId?: string;
  productId?: string;
  autoRenewProductId?: string;
  /** 1 renews, 0 the member turned renewal off. */
  autoRenewStatus?: number;
  isInBillingRetryPeriod?: boolean;
  gracePeriodExpiresDate?: number;
  expirationIntent?: number;
  recentSubscriptionStartDate?: number;
  signedDate?: number;
  environment?: string;
}

const sha256 = (s: string): string => createHash('sha256').update(s, 'utf8').digest('hex');

/** A UUID (RFC 9562 version 8) made from the first 128 bits of a text's SHA-256. */
export function uuidOf(text: string): string {
  const h = sha256(text);
  const variant = ((parseInt(h[16], 16) & 0x3) | 0x8).toString(16);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-8${h.slice(13, 16)}-${variant}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/**
 * The account id given to the App Store with a purchase (`appAccountToken`,
 * which Apple requires to be a UUID): uuidOf(uid). No personal data. The app
 * computes the same (services/billing.ts appleAccountTokenOf).
 */
export const appleAccountTokenOf = (uid: string): string => uuidOf(uid);

/** One of ours: an auto-renewing Essential or Plus bought by this Apple account (not family-shared). */
export function isOurSubscription(tx: AppleTransaction): boolean {
  return planOfAppleProduct(tx.productId) !== null
    && (tx.type === undefined || tx.type === 'Auto-Renewable Subscription')
    && tx.inAppOwnershipType !== 'FAMILY_SHARED'
    && typeof tx.originalTransactionId === 'string' && tx.originalTransactionId.length > 0;
}

/**
 * Whether this user may claim this subscription. Bought with their account
 * id: theirs, even if another account claimed the subscription before (two
 * Wall-ette accounts on one Apple account: Apple keeps one subscription, and
 * whoever bought last pays for it). Bought with another account's id: not
 * theirs. Bought without one (from Settings or an offer code): theirs unless
 * another account claimed it first.
 */
export function appleOwnership(tx: AppleTransaction, uid: string, claimedBy: string | null): Ownership {
  const boughtFor = tx.appAccountToken?.toLowerCase() ?? null;
  if (boughtFor) return boughtFor === appleAccountTokenOf(uid) ? 'ok' : 'other-account';
  if (claimedBy && claimedBy !== uid) return 'other-user';
  return 'ok';
}

/** The fields of a transaction kept in appleTransactions/{originalTransactionId}; nothing else of Apple's is stored. */
export function keptTransaction(tx: AppleTransaction): AppleTransaction {
  const keys: (keyof AppleTransaction)[] = [
    'originalTransactionId', 'transactionId', 'productId', 'purchaseDate', 'originalPurchaseDate', 'expiresDate',
    'appAccountToken', 'revocationDate', 'isUpgraded', 'offerType', 'offerDiscountType', 'environment', 'transactionReason', 'signedDate',
  ];
  return Object.fromEntries(keys.filter(k => tx[k] !== undefined).map(k => [k, tx[k]])) as AppleTransaction;
}

/** The fields of renewal info kept beside it. */
export function keptRenewal(r: AppleRenewal): AppleRenewal {
  const keys: (keyof AppleRenewal)[] = [
    'originalTransactionId', 'productId', 'autoRenewProductId', 'autoRenewStatus', 'isInBillingRetryPeriod',
    'gracePeriodExpiresDate', 'expirationIntent', 'recentSubscriptionStartDate', 'signedDate', 'environment',
  ];
  return Object.fromEntries(keys.filter(k => r[k] !== undefined).map(k => [k, r[k]])) as AppleRenewal;
}

/**
 * Whether `incoming` should replace the transaction kept for its
 * subscription: the one bought last is the one in force (a renewal, a move
 * up or the start of a move down), and the same transaction read again may
 * have been refunded since. A transaction replaced by a move up isn't kept.
 * Notifications can arrive out of order; an older one never wins.
 */
export function newerTransaction(kept: AppleTransaction | null, incoming: AppleTransaction): boolean {
  if (!kept) return !incoming.isUpgraded;
  if (incoming.transactionId && incoming.transactionId === kept.transactionId) {
    return (incoming.signedDate ?? 0) >= (kept.signedDate ?? 0);
  }
  if (incoming.isUpgraded) return false;
  return (incoming.purchaseDate ?? 0) > (kept.purchaseDate ?? 0);
}

/** Whether `incoming` renewal info is at least as recent as the one kept. */
export const newerRenewal = (kept: AppleRenewal | null, incoming: AppleRenewal): boolean =>
  !kept || (incoming.signedDate ?? 0) >= (kept.signedDate ?? 0);

const isoOf = (ms: number | undefined): string | null => (typeof ms === 'number' && Number.isFinite(ms) ? new Date(ms).toISOString() : null);

/**
 * The membership a transaction continues: the grant kept for the same
 * subscription, unless it had ended before this transaction began. That is
 * a restart, which pays from month one, as on Play (wall-ette.com's restart
 * rule), even though Apple keeps the same original transaction id.
 */
export type AppleMembership = { kind: 'same'; grant: Grant } | { kind: 'restart' } | { kind: 'new' };
export function appleMembershipOf(before: (Grant & { originalTransactionId?: string }) | null, tx: AppleTransaction): AppleMembership {
  if (!before || before.source !== 'apple' || before.originalTransactionId !== tx.originalTransactionId) return { kind: 'new' };
  const ended = !before.open && before.expiresAt !== null && Date.parse(before.expiresAt) < (tx.purchaseDate ?? 0);
  return ended ? { kind: 'restart' } : { kind: 'same', grant: before };
}

/**
 * The `apple` grant. Paid up (before its expiry) gives the plan, renewing or
 * not; Apple's grace period, while it retries a failed payment, gives it too.
 * Billing retry without grace, a refund and the end don't. Renewal info older
 * than the transaction says nothing about it (a renewal since proves the
 * subscription was renewing), so it's only read when it's as recent.
 * Null when the transaction isn't Essential or Plus.
 */
export function appleGrantOf(tx: AppleTransaction, renewal: AppleRenewal | null, now: Date, membership: AppleMembership = { kind: 'new' }): Grant | null {
  const pp = planOfAppleProduct(tx.productId);
  if (!pp) return null;
  const nowMs = now.getTime();
  const expiry = typeof tx.expiresDate === 'number' ? tx.expiresDate : NaN;
  const r = renewal && renewal.originalTransactionId === tx.originalTransactionId && (renewal.signedDate ?? 0) >= (tx.purchaseDate ?? 0) ? renewal : null;
  const renewing = r ? r.autoRenewStatus === 1 : true;
  const graceUntil = r?.isInBillingRetryPeriod && typeof r.gracePeriodExpiresDate === 'number' ? r.gracePeriodExpiresDate : NaN;

  let state: GrantState;
  let open: boolean;
  let expiresAt = isoOf(expiry);
  if (typeof tx.revocationDate === 'number') {
    state = 'expired';
    open = false;
  } else if (Number.isFinite(expiry) && expiry > nowMs) {
    state = renewing ? 'active' : 'canceled';
    open = true;
  } else if (Number.isFinite(graceUntil) && graceUntil > nowMs) {
    state = 'grace';
    open = true;
    expiresAt = isoOf(graceUntil);
  } else if (r?.isInBillingRetryPeriod) {
    state = 'on-hold';
    open = false;
  } else {
    state = 'expired';
    open = false;
  }

  const trial = tx.offerType === 1 && (tx.offerDiscountType === undefined || tx.offerDiscountType === 'FREE_TRIAL');
  const next = r?.autoRenewProductId && r.autoRenewProductId !== tx.productId ? planOfAppleProduct(r.autoRenewProductId) : null;
  // First seen: Apple's start of the current run of paid service (it ignores
  // lapses under 60 days), else the purchase. A restart starts now.
  const firstPurchase = tx.transactionReason === 'PURCHASE' ? tx.purchaseDate : undefined;
  const startedAt = membership.kind === 'restart'
    ? isoOf(tx.purchaseDate)
    : isoOf(r?.recentSubscriptionStartDate ?? firstPurchase ?? tx.originalPurchaseDate ?? tx.purchaseDate);
  const same = membership.kind === 'same' ? membership.grant : null;
  return {
    source: 'apple',
    plan: pp.plan,
    cycle: pp.cycle,
    open,
    state,
    expiresAt,
    trial,
    autoRenewing: open && renewing && (state === 'active' || state === 'grace'),
    startedAt: same?.startedAt ?? startedAt,
    firstPaidAt: same?.firstPaidAt ?? (open && !trial ? now.toISOString() : null),
    pendingChange: next ? { plan: next.plan, cycle: next.cycle } : null,
    test: tx.environment !== undefined && tx.environment !== 'Production',
  };
}

/**
 * The environment a signed payload says it's from, read without checking the
 * signature: only to pick which verifier checks it (and the verifier refuses
 * a payload whose environment differs from its own).
 */
export function peekEnvironment(jws: string): string | null {
  try {
    const body = JSON.parse(Buffer.from(jws.split('.')[1] ?? '', 'base64url').toString('utf8')) as Record<string, unknown>;
    const data = body.data as Record<string, unknown> | undefined;
    const summary = body.summary as Record<string, unknown> | undefined;
    const env = body.environment ?? data?.environment ?? summary?.environment;
    return typeof env === 'string' ? env : null;
  } catch {
    return null;
  }
}

/** A month added to an App Store subscription: Apple takes whole days, up to 90. */
export function extensionDays(expiresAt: string, months: number, addMonthsFn: (d: Date, m: number) => Date): number {
  const end = new Date(expiresAt);
  const days = Math.round((addMonthsFn(end, months).getTime() - end.getTime()) / 86_400_000);
  return Math.max(1, Math.min(90, days));
}
