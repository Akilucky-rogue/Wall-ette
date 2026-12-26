/**
 * Wall-ette's paid plans on the server (docs/PLAN_1.6.0.md): Essential and
 * Plus, and Spread (referrals, gifts, student access).
 *
 * A member's plan can come from several places, each a grant in
 * entitlements/{uid}/grants/{id}: Google Play, each gift, student access,
 * each referral reward, an early-member grant. entitlements/{uid} is their
 * summary (grants.ts, which also gives gifts and rewards their turn), the
 * one document the app reads. Only these functions
 * and scripts/plans-admin.mjs write them; the Firestore rules let a member
 * read their own and nothing else.
 *
 * - verifyPlayPurchase, refreshPlan, playNotifications: Google Play
 *   subscriptions, checked with Play, acknowledged, recorded.
 * - verifyApplePurchase, appleNotifications (and refreshPlan): App Store
 *   subscriptions, from 1.15.1. The app sends the transactions StoreKit
 *   signed; App Store Server Notifications (version 2) bring renewals,
 *   changes, lapses and refunds. Every signature is checked back to Apple's
 *   root certificate (functions/certs). config/apple (server only;
 *   scripts/plans-admin.mjs apple) holds the app's Apple ID and the
 *   In-App Purchase key's ids; the key itself is the secret APPLE_IAP_KEY,
 *   used to read a subscription again and to add a referral month.
 * - myInviteCode, redeemCode: a member's invite code; redeeming a friend's
 *   invite code, a gift code or an institution's student code.
 * - studentEmailStart, studentEmailConfirm, studentReview: student access
 *   by an institution email address (sent through the Trigger Email
 *   extension's `mail` collection once config/students.emailChecks is on),
 *   or by asking for a review.
 * - referralRewards (daily): a month for both people once the friend's
 *   first paid month is done.
 * - forgetPlan: deleting the account (users/{uid}) removes all of it.
 * - Hub (from 1.7.0, docs/PLAN_1.7.0_HUB.md): hubInvite, hubInvitePeek,
 *   hubJoin, hubRevokeInvite, and forgetHub when the account is deleted.
 *   Hub is open to everyone, plans live or not.
 * - Family (from 1.9.0, docs/PLAN_1.9.0.md): familyInvite, familyInvitePeek,
 *   familyJoin, familyRevokeInvite, familyLeave, familyRemove, and
 *   forgetFamily when the account is deleted; forgetProfiles deletes the
 *   profiles it manages, and forgetProfileInFamily takes a deleted profile
 *   out of its family. Open to everyone while plans are off.
 * - Shared (letting someone see part of your money; functions/src/shared.ts):
 *   shareCreate, shareChange, shareRelink, shareInvitePeek, shareAccept,
 *   shareStop; tidyShares (daily) ends shares past their day and lets a
 *   rolling share's oldest month go; forgetShares when the account is
 *   deleted. Up to three people free.
 * - Handing a family member's profile over to their own account (from
 *   1.13.0; functions/src/handover.ts): handoverCreate, handoverCancel,
 *   handoverPeek, handoverAccept; tidyShares also lets spent hand-over
 *   links go, and forgetShares takes the links an account made.
 * - Closing everything while a possible data leak is looked into:
 *   closed.ts, docs/DATA_LEAK.md.
 *
 * Nothing about plans runs for members until config/app.plansLive is true,
 * except for plan testers listed in planTesters/{uid} (scripts/plans-admin.mjs).
 * Play is reached as the functions' service account, which needs access in
 * Play Console (Users and permissions). Apple's App Store Server API is
 * reached with the In-App Purchase key; without it, App Store purchases are
 * still checked and recorded, and a referral month comes as a grant.
 */
import { createHash, randomInt } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue, getFirestore, type DocumentReference, type QuerySnapshot, type Transaction } from 'firebase-admin/firestore';
import { onDocumentDeleted } from 'firebase-functions/firestore';
import { HttpsError, onRequest } from 'firebase-functions/https';
import * as logger from 'firebase-functions/logger';
import { setGlobalOptions } from 'firebase-functions/options';
import { defineSecret } from 'firebase-functions/params';
import { onMessagePublished } from 'firebase-functions/pubsub';
import { onSchedule } from 'firebase-functions/scheduler';
import { androidpublisher, auth as googleAuth } from '@googleapis/androidpublisher';
import { AppStoreServerAPIClient, Environment, ExtendReasonCode } from '@apple/app-store-server-library';
import {
  needsAcknowledging, ownership, playGrantOf, productOf, tokenKey,
  type Grant, type PlaySubscription,
} from './entitlement.js';
import {
  earlyGrant, everPaid, firstPaidMonthDone, givenGrant, rewardRoute, savedWith, studentGrant, summarize, type EarlyGrant, type Held, type Summary,
} from './grants.js';
import {
  appleGrantOf, appleMembershipOf, appleOwnership, extensionDays, isOurSubscription, keptRenewal, keptTransaction,
  newerRenewal, newerTransaction, uuidOf, type AppleRenewal, type AppleTransaction,
} from './apple.js';
import {
  AppleCheckError, makeVerifiers, verifiedNotification, verifiedRenewal, verifiedTransaction,
  type AppleNotice, type AppleVerifiers,
} from './appleVerify.js';
import {
  checkRedeem, courseEndsAt, institutionEmail, newCode, normalizeCode, refusal, REFUSALS, validCourseEnd,
  REFERRAL_CODE_LENGTH, type CodeDoc,
} from './codes.js';
import {
  addMonths, BUNDLE_ID, DAY_MS, FIRST_PAID_MONTH_DAYS, isPlayProduct, REFERRAL_REWARD_MONTHS, SHARE_LIMITS, tierOf,
} from './plans.js';
import { DATABASE, REGION } from './place.js';
import { closable } from './closed.js';
import {
  cleanName, cleanUpi, forgetPlanFor, FORMER_ACCOUNT, formerName, inviteExpiry, inviteState, invitedTo, INVITE_REFUSALS, looksLikeInviteCode, newInviteCode,
  normalizeInviteCode, openPlaceholders, planJoin, reusableInvite, SAYS_WHOSE, spentInvites,
  type GroupDoc, type InviteDoc, type MemberDoc,
} from './hub.js';
import {
  canRemove, familyPeek, FAMILY_REFUSALS, planFamilyJoin, planLeave, profilesOf, reusableFamilyInvite,
  type FamilyDoc, type FamilyInviteDoc, type FamilyMemberDoc, type LeavePlan,
} from './family.js';
import {
  applyChange, canMakeShare, cleanShareChoice, shareLimitMessage, MAX_FREE_SHARES, docAllowedNow, logEntry, newShareDoc, planAccept, reusableShareInvite,
  shareInviteState, SHARE_REFUSALS, sharePeek, stopper, type LogEvent, type ShareChoice, type ShareDoc, type ShareInviteDoc,
} from './shared.js';
import {
  handoverState, handsOver, HANDOVER_REFUSALS, keptAfterMakerLeaves, linkKind, peekOf, rekeyedMonths, reusableHandover,
  spentHandovers, takenLedger, takenPreferences, walletEmpty,
  type HandoverDoc,
} from './handover.js';

const PACKAGE = BUNDLE_ID;

setGlobalOptions({ region: REGION, maxInstances: 5 });
initializeApp();
const db = getFirestore(DATABASE);
/** Every function the app calls goes through this onCall: it refuses while Wall·ette is closed (closed.ts). */
const { onCall, isClosed } = closable(db);

const play = androidpublisher({
  version: 'v3',
  auth: new googleAuth.GoogleAuth({ scopes: ['https://www.googleapis.com/auth/androidpublisher'] }),
});

/** The In-App Purchase key's .p8 text (App Store Connect → Users and Access → Integrations → In-App Purchase). */
const APPLE_IAP_KEY = defineSecret('APPLE_IAP_KEY');
const now = (): Date => new Date();
const sha256 = (s: string): string => createHash('sha256').update(s, 'utf8').digest('hex');
const summaryRef = (uid: string): DocumentReference => db.doc(`entitlements/${uid}`);
const grantRef = (uid: string, id: string): DocumentReference => db.doc(`entitlements/${uid}/grants/${id}`);
const grantsCol = (uid: string) => db.collection(`entitlements/${uid}/grants`);
const heldIn = (grants: QuerySnapshot): Held[] => grants.docs.map(d => ({ ...(d.data() as Grant), id: d.id }));

function signedIn(request: { auth?: { uid: string } }): string {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'Sign in first.');
  return uid;
}

/** config/app.plansLive: paid plans and Spread are switched on. */
async function plansLive(): Promise<boolean> {
  return (await db.doc('config/app').get()).get('plansLive') === true;
}
/** planTesters/{uid} (scripts/plans-admin.mjs tester): on for this member before everyone. */
async function isTester(uid: string): Promise<boolean> {
  return (await db.doc(`planTesters/${uid}`).get()).exists;
}
/**
 * How many people this member can share with, and what to say at the limit:
 * three until plans are on for them, then by their plan (Plus: ten), with
 * the summary's end of a plan.
 */
async function shareLimitFor(uid: string): Promise<{ limit: number; message: string }> {
  if (!(await plansLive()) && !(await isTester(uid))) return { limit: MAX_FREE_SHARES, message: SHARE_REFUSALS.limit };
  const limit = SHARE_LIMITS[tierOf((await summaryRef(uid).get()).data(), now().getTime())];
  return { limit, message: shareLimitMessage(limit) };
}
async function requireLive(uid: string): Promise<void> {
  if (!(await plansLive()) && !(await isTester(uid))) {
    throw new HttpsError('failed-precondition', 'Paid plans open soon. Everything stays free until then.');
  }
}

/**
 * Saves a member's plan, in a transaction that has read all of `held`:
 * `changed` (new, or read again from its store; none when only time has
 * passed), every gift and friend's month whose turn moves with it, and the
 * summary the app reads.
 */
function saveGrants(tx: Transaction, uid: string, held: Held[], changed: Held | null, at = now()): { held: Held[]; summary: Summary } {
  const saved = savedWith(held, changed, at);
  for (const { id, ...grant } of saved.write) tx.set(grantRef(uid, id), { ...grant, updatedAt: FieldValue.serverTimestamp() });
  tx.set(summaryRef(uid), { ...saved.summary, updatedAt: FieldValue.serverTimestamp() });
  return saved;
}

// ── Google Play ──────────────────────────────────────────────────────────────

async function readSubscription(token: string): Promise<PlaySubscription & { etag?: string | null }> {
  const res = await play.purchases.subscriptionsv2.get({ packageName: PACKAGE, token });
  return res.data as PlaySubscription;
}

async function acknowledge(token: string, sub: PlaySubscription): Promise<void> {
  const product = productOf(sub);
  if (!product) return;
  await play.purchases.subscriptions.acknowledge({ packageName: PACKAGE, subscriptionId: product, token, requestBody: {} });
}

type Source = 'claim' | 'refresh' | 'notification';

/**
 * Records what Play says about `token` as its owner's `play` grant, in one
 * transaction with the ownership check. A notification about an older
 * subscription never takes the plan away from a newer one.
 */
async function recordPlay(uid: string, token: string, sub: PlaySubscription, source: Source): Promise<Summary> {
  const key = tokenKey(token);
  const tokenRef = db.doc(`playTokens/${key}`);
  return db.runTransaction(async tx => {
    const [claimed, grantsSnap] = await Promise.all([tx.get(tokenRef), tx.get(grantsCol(uid))]);
    if (ownership(sub, uid, (claimed.get('uid') as string | undefined) ?? null) !== 'ok') {
      throw new HttpsError('permission-denied', 'This purchase belongs to another Wall-ette account.');
    }
    const grants = heldIn(grantsSnap) as Array<Held & { tokenKey?: string }>;
    const before = grants.find(g => g.source === 'play') ?? null;
    const linked = sub.linkedPurchaseToken ? tokenKey(sub.linkedPurchaseToken) : null;
    const sameMembership = before && (before.tokenKey === key || (linked !== null && before.tokenKey === linked)) ? before : null;
    const grant = playGrantOf(sub, now(), sameMembership);
    if (source === 'notification' && before && !sameMembership && before.open && !grant?.open) {
      return summarize(grants, now());
    }
    tx.set(tokenRef, { uid, token, productId: productOf(sub), updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    if (linked) tx.set(db.doc(`playTokens/${linked}`), { supersededBy: key }, { merge: true });
    if (!grant) return saveGrants(tx, uid, grants.filter(g => g.source !== 'play'), null).summary;
    const read: Held & { tokenKey: string } = { ...grant, id: 'play', tokenKey: key };
    return saveGrants(tx, uid, grants, read).summary;
  });
}

export const verifyPlayPurchase = onCall(async request => {
  const uid = signedIn(request);
  const { purchaseToken, productId } = (request.data ?? {}) as { purchaseToken?: unknown; productId?: unknown };
  if (typeof purchaseToken !== 'string' || purchaseToken.length < 10 || purchaseToken.length > 4096) {
    throw new HttpsError('invalid-argument', 'There is no purchase to check.');
  }
  if (!isPlayProduct(productId)) throw new HttpsError('invalid-argument', 'That is not a Wall-ette subscription.');

  let sub: PlaySubscription;
  try {
    sub = await readSubscription(purchaseToken);
  } catch (e) {
    logger.warn('Play could not find a purchase token', { uid, error: String(e) });
    throw new HttpsError('not-found', "Google Play doesn't know this purchase.");
  }
  // Fail before acknowledging: a purchase that isn't this user's is never kept.
  const claimed = await db.doc(`playTokens/${tokenKey(purchaseToken)}`).get();
  if (ownership(sub, uid, (claimed.get('uid') as string | undefined) ?? null) !== 'ok') {
    throw new HttpsError('permission-denied', 'This purchase belongs to another Wall-ette account.');
  }
  if (needsAcknowledging(sub)) await acknowledge(purchaseToken, sub);
  return recordPlay(uid, purchaseToken, sub, 'claim');
});

/** Asks Play again about the member's Play subscription. */
async function refreshPlay(uid: string): Promise<Summary | null> {
  const grant = await grantRef(uid, 'play').get();
  const key = grant.get('tokenKey') as string | undefined;
  if (!key) return null;
  const saved = await db.doc(`playTokens/${key}`).get();
  const token = saved.get('token') as string | undefined;
  if (!token || saved.get('uid') !== uid) return null;
  const sub = await readSubscription(token);
  if (needsAcknowledging(sub)) await acknowledge(token, sub);
  return recordPlay(uid, token, sub, 'refresh');
}

/**
 * Adds up a member's plans again. One that was given (a gift, a friend's
 * invite, joining before paid plans) ends by the clock, with no store to say
 * so: what comes next takes its place, or Free.
 */
async function addUpAgain(uid: string): Promise<Summary | null> {
  return db.runTransaction(async tx => {
    const grants = await tx.get(grantsCol(uid));
    return grants.empty ? null : saveGrants(tx, uid, heldIn(grants), null).summary;
  });
}

/**
 * The app found the plan's end date passed: asks the stores again about the
 * member's subscriptions (Play, and the App Store when its key is set up),
 * or, with none that answers, adds up what's known. Google forgets a
 * subscription some time after it ends, and a gift that waited for it still
 * has to start.
 */
export const refreshPlan = onCall({ secrets: [APPLE_IAP_KEY] }, async request => {
  const uid = signedIn(request);
  const play = await refreshPlay(uid).catch(e => {
    logger.warn('Play subscription not read again', { uid, error: String(e) });
    return null;
  });
  const apple = await refreshApple(uid).catch(e => {
    logger.warn('App Store subscription not read again', { uid, error: String(e) });
    return null;
  });
  return apple ?? play ?? addUpAgain(uid);
});

interface PlayNotification {
  packageName?: string;
  subscriptionNotification?: { purchaseToken?: string; subscriptionId?: string; notificationType?: number };
  voidedPurchaseNotification?: { purchaseToken?: string };
  testNotification?: unknown;
}

export const playNotifications = onMessagePublished('play-billing', async event => {
  let msg: PlayNotification;
  try {
    msg = event.data.message.json as PlayNotification;
  } catch {
    logger.warn('A Play notification that is not JSON');
    return;
  }
  if (msg.testNotification) {
    logger.info('Play test notification received');
    return;
  }
  if (msg.packageName !== PACKAGE) return;
  const token = msg.subscriptionNotification?.purchaseToken ?? msg.voidedPurchaseNotification?.purchaseToken;
  if (!token) return;
  const owner = await db.doc(`playTokens/${tokenKey(token)}`).get();
  const uid = owner.get('uid') as string | undefined;
  // Not claimed yet: the app sends it to verifyPlayPurchase right after buying.
  if (!uid) return;
  const sub = await readSubscription(token);
  if (needsAcknowledging(sub)) await acknowledge(token, sub);
  await recordPlay(uid, token, sub, 'notification');
});

// ── App Store (from 1.15.1) ──────────────────────────────────────────────────

/** Apple Root CA - G3, where every App Store signature leads (https://www.apple.com/certificateauthority/). */
const APPLE_ROOTS = [readFileSync(new URL('../certs/AppleRootCA-G3.cer', import.meta.url))];

interface AppleSetup {
  /** The app's Apple ID in App Store Connect (App Information): Production signatures name it. */
  appAppleId: number | null;
  /** The In-App Purchase key's id and the team's issuer id. */
  keyId: string | null;
  issuerId: string | null;
}
const textOf = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);
let appleCache: { at: number; setup: AppleSetup; verifiers: AppleVerifiers } | null = null;

/** config/apple, read at most every five minutes, and the verifiers for it. */
async function apple(): Promise<{ setup: AppleSetup; verifiers: AppleVerifiers }> {
  if (appleCache && Date.now() - appleCache.at < 5 * 60_000) return appleCache;
  const snap = await db.doc('config/apple').get();
  const id = Number(snap.get('appAppleId'));
  const setup: AppleSetup = {
    appAppleId: Number.isInteger(id) && id > 0 ? id : null,
    keyId: textOf(snap.get('keyId')),
    issuerId: textOf(snap.get('issuerId')),
  };
  appleCache = { at: Date.now(), setup, verifiers: makeVerifiers(APPLE_ROOTS, BUNDLE_ID, setup.appAppleId, true) };
  return appleCache;
}

/** The App Store Server API, when the key is set up; only in functions that declare APPLE_IAP_KEY. */
function appleApi(setup: AppleSetup, test: boolean): AppStoreServerAPIClient | null {
  let key = '';
  try {
    key = APPLE_IAP_KEY.value();
  } catch {
    return null;
  }
  if (!key.includes('PRIVATE KEY') || !setup.keyId || !setup.issuerId) return null;
  return new AppStoreServerAPIClient(key, setup.keyId, setup.issuerId, BUNDLE_ID, test ? Environment.SANDBOX : Environment.PRODUCTION);
}

const appleRef = (originalTransactionId: string): DocumentReference => db.doc(`appleTransactions/${originalTransactionId}`);
type AppleGrant = Held & { originalTransactionId?: string };

/**
 * Records an App Store subscription as its owner's `apple` grant, in one
 * transaction with the ownership check, from the newest transaction and
 * renewal info known for it (appleTransactions/{originalTransactionId}).
 * A notification about another subscription never takes the plan away from
 * the one in force.
 */
async function recordApple(uid: string, tx: AppleTransaction, renewal: AppleRenewal | null, source: Source): Promise<Summary> {
  const otid = tx.originalTransactionId as string;
  const ref = appleRef(otid);
  return db.runTransaction(async t => {
    const [kept, grantsSnap] = await Promise.all([t.get(ref), t.get(grantsCol(uid))]);
    if (appleOwnership(tx, uid, (kept.get('uid') as string | undefined) ?? null) !== 'ok') {
      throw new HttpsError('permission-denied', 'This purchase belongs to another Wall-ette account.');
    }
    const keptTx = (kept.get('transaction') as AppleTransaction | undefined) ?? null;
    const keptRen = (kept.get('renewal') as AppleRenewal | undefined) ?? null;
    const latest = newerTransaction(keptTx, tx) ? tx : (keptTx ?? tx);
    const ren = renewal && newerRenewal(keptRen, renewal) ? renewal : keptRen;
    const grants: AppleGrant[] = heldIn(grantsSnap);
    const before = grants.find(g => g.source === 'apple') ?? null;
    const grant = appleGrantOf(latest, ren, now(), appleMembershipOf(before, latest));
    t.set(ref, {
      uid, transaction: keptTransaction(latest), renewal: ren ? keptRenewal(ren) : null,
      environment: latest.environment ?? null, updatedAt: FieldValue.serverTimestamp(),
    }, { merge: true });
    if (source === 'notification' && before && before.originalTransactionId !== otid && before.open && !grant?.open) {
      return summarize(grants, now());
    }
    if (!grant) return saveGrants(t, uid, grants.filter(g => g.source !== 'apple'), null).summary;
    const read: AppleGrant = { ...grant, id: 'apple', originalTransactionId: otid };
    return saveGrants(t, uid, grants, read).summary;
  });
}

/** Keeps what a notification says about a subscription no account has claimed yet; the claim reads it. */
async function keepUnclaimed(tx: AppleTransaction, renewal: AppleRenewal | null): Promise<void> {
  const ref = appleRef(tx.originalTransactionId as string);
  await db.runTransaction(async t => {
    const kept = await t.get(ref);
    if (kept.get('uid')) return;
    const keptTx = (kept.get('transaction') as AppleTransaction | undefined) ?? null;
    const keptRen = (kept.get('renewal') as AppleRenewal | undefined) ?? null;
    t.set(ref, {
      transaction: keptTransaction(newerTransaction(keptTx, tx) ? tx : (keptTx ?? tx)),
      renewal: renewal && newerRenewal(keptRen, renewal) ? keptRenewal(renewal) : keptRen,
      environment: tx.environment ?? null,
      updatedAt: FieldValue.serverTimestamp(),
    }, { merge: true });
  });
}

const appleRefusal = (e: AppleCheckError): HttpsError =>
  e.kind === 'retry' ? new HttpsError('unavailable', "Apple couldn't be reached to check the purchase. Try again in a moment.")
    : e.kind === 'setup' ? new HttpsError('failed-precondition', 'App Store purchases open soon. Nothing was lost: Restore purchases checks it again later.')
      : new HttpsError('invalid-argument', "That isn't a Wall-ette purchase from the App Store.");

/**
 * The transactions StoreKit signed for this iPhone's Apple account, sent
 * after a purchase, a restore or a renewal the app saw: each checked, the
 * newest of each subscription recorded for this member.
 */
export const verifyApplePurchase = onCall(async request => {
  const uid = signedIn(request);
  const { signedTransactions } = (request.data ?? {}) as { signedTransactions?: unknown };
  const list = (Array.isArray(signedTransactions) ? signedTransactions : [])
    .filter((v): v is string => typeof v === 'string' && v.length > 100 && v.length < 20_000)
    .slice(0, 10);
  if (!list.length) throw new HttpsError('invalid-argument', 'There is no purchase to check.');

  const { verifiers } = await apple();
  const newest = new Map<string, AppleTransaction>();
  let problem: AppleCheckError | null = null;
  for (const jws of list) {
    try {
      const tx = await verifiedTransaction(verifiers, jws);
      if (!isOurSubscription(tx)) continue;
      const id = tx.originalTransactionId as string;
      const have = newest.get(id) ?? null;
      if (!have || newerTransaction(have, tx)) newest.set(id, tx);
    } catch (e) {
      problem = e instanceof AppleCheckError ? e : new AppleCheckError('invalid', String(e));
      logger.warn('An App Store transaction was not accepted', { uid, kind: problem.kind, error: problem.message });
    }
  }
  if (!newest.size) {
    if (problem) throw appleRefusal(problem);
    throw new HttpsError('not-found', "The App Store doesn't show a Wall-ette plan for this Apple account.");
  }
  let summary: Summary | null = null;
  let othersOnly = true;
  for (const tx of newest.values()) {
    try {
      summary = await recordApple(uid, tx, null, 'claim');
      othersOnly = false;
    } catch (e) {
      if (!(e instanceof HttpsError && e.code === 'permission-denied')) throw e;
    }
  }
  if (othersOnly) throw new HttpsError('permission-denied', 'This purchase belongs to another Wall-ette account.');
  return summary;
});

/**
 * App Store Server Notifications, version 2 (App Store Connect → App
 * Information → App Store Server Notifications, Production and Sandbox, both
 * this function's URL). Apple sends again, for days, on anything but 200, so
 * a notification that can never pass the check gets 400 and one that might
 * later (Apple unreachable, the server not set up) gets 503.
 */
export const appleNotifications = onRequest({ invoker: 'public' }, async (req, res) => {
  if (req.method !== 'POST') {
    res.status(405).send('');
    return;
  }
  const signedPayload = (req.body as { signedPayload?: unknown } | undefined)?.signedPayload;
  if (typeof signedPayload !== 'string' || signedPayload.length < 100 || signedPayload.length > 100_000) {
    res.status(400).send('');
    return;
  }
  let notice: AppleNotice;
  try {
    notice = await verifiedNotification((await apple()).verifiers, signedPayload);
  } catch (e) {
    const kind = e instanceof AppleCheckError ? e.kind : 'invalid';
    logger.warn('An App Store notification was not accepted', { kind, error: String(e) });
    res.status(kind === 'invalid' ? 400 : 503).send('');
    return;
  }
  if (notice.type === 'TEST') {
    logger.info('App Store test notification received', { environment: notice.environment });
    res.status(200).send('');
    return;
  }
  const tx = notice.transaction;
  if (!tx || !isOurSubscription(tx)) {
    res.status(200).send('');
    return;
  }
  try {
    const uid = (await appleRef(tx.originalTransactionId as string).get()).get('uid') as string | undefined;
    // Not claimed yet: the app sends it to verifyApplePurchase right after buying.
    if (uid) await recordApple(uid, tx, notice.renewal, 'notification');
    else await keepUnclaimed(tx, notice.renewal);
    res.status(200).send('');
  } catch (e) {
    if (e instanceof HttpsError && e.code === 'permission-denied') {
      logger.warn('An App Store notification for a subscription bought for another account', { type: notice.type });
      res.status(200).send('');
      return;
    }
    logger.error('App Store notification not recorded; Apple sends it again', { type: notice.type, subtype: notice.subtype, error: String(e) });
    res.status(500).send('');
  }
});

/** The App Store's latest word on one subscription, read with the In-App Purchase key; null without it. */
async function readAppleSubscription(originalTransactionId: string, test: boolean): Promise<{ tx: AppleTransaction; renewal: AppleRenewal | null } | null> {
  const { setup, verifiers } = await apple();
  const api = appleApi(setup, test);
  if (!api) return null;
  const res = await api.getAllSubscriptionStatuses(originalTransactionId);
  for (const group of res.data ?? []) {
    for (const item of group.lastTransactions ?? []) {
      if (item.originalTransactionId !== originalTransactionId || !item.signedTransactionInfo) continue;
      const tx = await verifiedTransaction(verifiers, item.signedTransactionInfo);
      const renewal = item.signedRenewalInfo ? await verifiedRenewal(verifiers, item.signedRenewalInfo) : null;
      return { tx, renewal };
    }
  }
  return null;
}

/** Reads the member's App Store subscription again, when the key is set up. */
async function refreshApple(uid: string): Promise<Summary | null> {
  const grant = (await grantRef(uid, 'apple').get()).data() as AppleGrant | undefined;
  if (!grant?.originalTransactionId) return null;
  const read = await readAppleSubscription(grant.originalTransactionId, grant.test);
  return read ? recordApple(uid, read.tx, read.renewal, 'refresh') : null;
}

// ── Invite codes and redeeming codes ─────────────────────────────────────────

/** The member's own invite code, made the first time they ask. */
export const myInviteCode = onCall(async request => {
  const uid = signedIn(request);
  await requireLive(uid);
  const ref = db.doc(`referrals/${uid}`);
  const existing = (await ref.get()).get('code') as string | undefined;
  if (existing) return { code: existing };
  for (let attempt = 0; attempt < 6; attempt++) {
    const code = newCode(REFERRAL_CODE_LENGTH, n => randomInt(n));
    const made = await db.runTransaction(async tx => {
      const [taken, mine] = await Promise.all([tx.get(db.doc(`codes/${code}`)), tx.get(ref)]);
      const already = mine.get('code') as string | undefined;
      if (already) return already;
      if (taken.exists) return null;
      tx.set(db.doc(`codes/${code}`), { kind: 'referral', owner: uid, createdAt: FieldValue.serverTimestamp() });
      tx.set(ref, { code }, { merge: true });
      return code;
    });
    if (made) return { code: made };
  }
  throw new HttpsError('unavailable', "Couldn't make your code just now. Try again.");
});

export const redeemCode = onCall(async request => {
  const uid = signedIn(request);
  await requireLive(uid);
  const { code: raw, adult } = (request.data ?? {}) as { code?: unknown; adult?: unknown };
  const code = typeof raw === 'string' ? normalizeCode(raw) : '';
  if (code.length < 6 || code.length > 16) return { ok: false, message: REFUSALS['not-found'] };
  const user = await getAuth().getUser(uid);
  const joinedAt = new Date(user.metadata.creationTime);

  return db.runTransaction(async tx => {
    const codeRef = db.doc(`codes/${code}`);
    const referralRef = db.doc(`referrals/${uid}`);
    const [codeSnap, referralSnap, grantsSnap] = await Promise.all([tx.get(codeRef), tx.get(referralRef), tx.get(grantsCol(uid))]);
    const doc = codeSnap.exists ? (codeSnap.data() as CodeDoc) : null;
    const grants = heldIn(grantsSnap);
    const at = now();
    const check = checkRedeem(doc, {
      uid, now: at, joinedAt, referred: referralSnap.get('joinedWith') !== undefined, everPaid: everPaid(grants), adult: adult === true,
    });
    if (!check.ok || !doc) return { ok: false, message: refusal(check.ok ? 'not-found' : check.reason, doc) };

    if (doc.kind === 'referral') {
      tx.set(referralRef, { joinedWith: { by: doc.owner, code, at: at.toISOString(), state: 'waiting' } }, { merge: true });
      return {
        ok: true, kind: 'referral',
        message: "Invite code saved. You and your friend each get a month of your plan once your first paid month is done.",
      };
    }
    // Each gift is kept on its own, and waits its turn: a second one never replaces the first.
    const grant: Held & { code: string; institution?: string } = doc.kind === 'gift'
      ? { ...givenGrant('gift', doc.plan!, doc.months!, at), id: `gift-${code}`, code }
      : { ...studentGrant(at, courseEndsAt(doc.courseEnd!)), id: 'student', code, ...(doc.institution ? { institution: doc.institution } : {}) };
    tx.update(codeRef, { usedBy: uid, usedAt: at.toISOString() });
    const { held, summary } = saveGrants(tx, uid, grants, grant, at);
    const saved = held.find(g => g.id === grant.id)!;
    return {
      ok: true, kind: doc.kind, plan: saved.plan, months: saved.months ?? null,
      // Null while it waits for the end of a plan they pay for. Student access doesn't wait.
      from: saved.startsAt === undefined ? at.toISOString() : saved.startsAt, until: saved.expiresAt, summary,
    };
  });
});

// ── Student access by email or review ────────────────────────────────────────

const STUDENT_CODE_MINUTES = 15;
const STUDENT_CODE_TRIES = 5;

export const studentEmailStart = onCall(async request => {
  const uid = signedIn(request);
  await requireLive(uid);
  const { email, courseEnd, adult } = (request.data ?? {}) as { email?: unknown; courseEnd?: unknown; adult?: unknown };
  const settings = (await db.doc('config/students').get()).data() ?? {};
  if (settings.emailChecks !== true) {
    throw new HttpsError('failed-precondition', 'Checking by institution email opens soon. Use a code from your institution, or ask for a review.');
  }
  if (adult !== true) throw new HttpsError('invalid-argument', 'Student access is for people aged 18 or older.');
  const domains = Array.isArray(settings.domains) ? settings.domains.filter((d: unknown): d is string => typeof d === 'string') : [];
  if (!institutionEmail(email, domains)) throw new HttpsError('invalid-argument', "Use the email address your institution gave you (ending .ac.in, .edu.in or .edu).");
  const at = now();
  if (!validCourseEnd(courseEnd, at)) throw new HttpsError('invalid-argument', "Enter your course's last day, in the future.");

  const ref = db.doc(`studentChecks/${uid}`);
  const last = await ref.get();
  const sentAt = Date.parse((last.get('sentAt') as string | undefined) ?? '');
  if (Number.isFinite(sentAt) && at.getTime() - sentAt < 60_000) throw new HttpsError('resource-exhausted', 'A code was sent a moment ago. Wait a minute before asking again.');
  const sentToday = last.get('day') === at.toISOString().slice(0, 10) ? Number(last.get('sentToday') ?? 0) : 0;
  if (sentToday >= 5) throw new HttpsError('resource-exhausted', 'That is enough codes for today. Try again tomorrow.');

  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  const address = (email as string).trim().toLowerCase();
  await ref.set({
    emailHash: sha256(address), codeHash: sha256(`${uid}:${code}`), courseEnd,
    expiresAt: new Date(at.getTime() + STUDENT_CODE_MINUTES * 60_000).toISOString(),
    tries: 0, sentAt: at.toISOString(), day: at.toISOString().slice(0, 10), sentToday: sentToday + 1,
  });
  // The Trigger Email extension sends what lands in `mail`; tidyStudentChecks
  // removes it a day later, forgetPlan with the account.
  await db.collection('mail').add({
    uid,
    createdAt: at.toISOString(),
    to: address,
    message: {
      subject: 'Your Wall·ette student code',
      text: `Your code is ${code}. It works for ${STUDENT_CODE_MINUTES} minutes.\n\nIf you didn't ask for it, ignore this email.\n\nWall·ette`,
    },
  });
  return { sent: true, minutes: STUDENT_CODE_MINUTES };
});

export const studentEmailConfirm = onCall(async request => {
  const uid = signedIn(request);
  await requireLive(uid);
  const { code } = (request.data ?? {}) as { code?: unknown };
  if (typeof code !== 'string' || !/^\d{6}$/.test(code.trim())) throw new HttpsError('invalid-argument', 'Enter the 6-digit code from the email.');
  const ref = db.doc(`studentChecks/${uid}`);
  return db.runTransaction(async tx => {
    const check = await tx.get(ref);
    if (!check.exists) throw new HttpsError('not-found', 'Ask for a new code first.');
    const at = now();
    const tries = Number(check.get('tries') ?? 0);
    if (tries >= STUDENT_CODE_TRIES || Date.parse(check.get('expiresAt') as string) <= at.getTime()) {
      tx.delete(ref);
      throw new HttpsError('deadline-exceeded', 'That code has expired. Ask for a new one.');
    }
    if (check.get('codeHash') !== sha256(`${uid}:${code.trim()}`)) {
      tx.update(ref, { tries: tries + 1 });
      return { ok: false, message: "That code doesn't match. Check the email and try again." };
    }
    const emailRef = db.doc(`studentEmails/${check.get('emailHash') as string}`);
    const [usedBy, grantsSnap] = await Promise.all([tx.get(emailRef), tx.get(grantsCol(uid))]);
    if (usedBy.exists && usedBy.get('uid') !== uid) {
      tx.delete(ref);
      return { ok: false, message: 'That institution email is already used by another Wall-ette account.' };
    }
    const courseEnd = check.get('courseEnd') as string;
    const grant: Held & { via: string; courseEnd: string } = { ...studentGrant(at, courseEndsAt(courseEnd)), id: 'student', via: 'email', courseEnd };
    tx.set(emailRef, { uid, at: at.toISOString() });
    tx.delete(ref);
    const { summary } = saveGrants(tx, uid, heldIn(grantsSnap), grant, at);
    return { ok: true, plan: grant.plan, until: grant.expiresAt, summary };
  });
});

/** Asks for student access to be checked by a person (scripts/plans-admin.mjs approves). */
export const studentReview = onCall(async request => {
  const uid = signedIn(request);
  await requireLive(uid);
  const { institution, course, courseEnd, adult } = (request.data ?? {}) as Record<string, unknown>;
  const text = (v: unknown, max: number) => (typeof v === 'string' && v.trim().length >= 2 && v.trim().length <= max ? v.trim() : null);
  const inst = text(institution, 120);
  const name = text(course, 120);
  if (!inst || !name) throw new HttpsError('invalid-argument', 'Name your institution and your course.');
  if (adult !== true) throw new HttpsError('invalid-argument', 'Student access is for people aged 18 or older.');
  if (!validCourseEnd(courseEnd, now())) throw new HttpsError('invalid-argument', "Enter your course's last day, in the future.");
  await db.doc(`studentRequests/${uid}`).set({ institution: inst, course: name, courseEnd, state: 'waiting', at: now().toISOString() });
  return { ok: true };
});

// ── Referral rewards ─────────────────────────────────────────────────────────

/**
 * Adds a month to the member's plan: to their Play or App Store subscription
 * (the store moves the next charge a month later), or as a reward grant.
 * `forWhat` names the reward, so a retry asks Apple for the same extension.
 */
async function rewardMember(uid: string, forWhat: string): Promise<void> {
  const grants = (await grantsCol(uid).get()).docs.map(d => d.data() as Grant & { tokenKey?: string; originalTransactionId?: string });
  const route = rewardRoute(grants, now());
  if (route.kind === 'apple') {
    const g = grants.find(x => x.source === 'apple');
    try {
      const api = g?.originalTransactionId && g.expiresAt ? appleApi((await apple()).setup, g.test) : null;
      if (g?.originalTransactionId && g.expiresAt && api) {
        await api.extendSubscriptionRenewalDate(g.originalTransactionId, {
          extendByDays: extensionDays(g.expiresAt, REFERRAL_REWARD_MONTHS, addMonths),
          extendReasonCode: ExtendReasonCode.CUSTOMER_SATISFACTION,
          requestIdentifier: uuidOf(`referral:${forWhat}:${uid}`),
        });
        const read = await readAppleSubscription(g.originalTransactionId, g.test);
        if (read) await recordApple(uid, read.tx, read.renewal, 'refresh');
        return;
      }
    } catch (e) {
      logger.warn('App Store extension failed; rewarding with a grant instead', { uid, error: String(e) });
    }
  }
  if (route.kind === 'play') {
    const key = grants.find(g => g.source === 'play')?.tokenKey;
    const token = key ? ((await db.doc(`playTokens/${key}`).get()).get('token') as string | undefined) : undefined;
    if (token) {
      try {
        const sub = await readSubscription(token);
        const product = productOf(sub);
        const expiry = Date.parse((sub.lineItems ?? []).find(i => i.productId === product)?.expiryTime ?? '');
        if (product && Number.isFinite(expiry)) {
          // Play moves the next charge a month later.
          await play.purchases.subscriptions.defer({
            packageName: PACKAGE, subscriptionId: product, token,
            requestBody: { deferralInfo: {
              expectedExpiryTimeMillis: String(expiry),
              desiredExpiryTimeMillis: String(addMonths(new Date(expiry), REFERRAL_REWARD_MONTHS).getTime()),
            } },
          });
          await recordPlay(uid, token, await readSubscription(token), 'refresh');
          return;
        }
      } catch (e) {
        logger.warn('Play deferral failed; rewarding with a grant instead', { uid, error: String(e) });
      }
    }
  }
  const plan = route.kind === 'grant' ? route.plan : (grants.find(g => g.source === route.kind)?.plan ?? 'essential');
  const id = `reward-${uuidOf(`referral:${forWhat}:${uid}`)}`;
  await db.runTransaction(async tx => {
    const fresh = heldIn(await tx.get(grantsCol(uid)));
    // The night tries both people again when one of them failed: a month they have already isn't given twice.
    if (fresh.some(g => g.id === id)) return;
    const at = now();
    saveGrants(tx, uid, fresh, { ...givenGrant('reward', plan, REFERRAL_REWARD_MONTHS, at), id }, at);
  });
}

/** Nights the job goes on looking after paid plans start, in case one failed. */
const EARLY_NIGHTS_AFTER = 7;

/**
 * Plus at ₹0 for three months for everyone who joined before paid plans
 * start (grants.ts earlyGrant). It's written ahead, each night from the one
 * config/app.plansStartOn is set, and shows once config/app.plansLive is on,
 * so on launch day nobody meets a limit first. If the day moves, the next
 * night works it out again.
 *
 * Plan testers buy before launch, so theirs waits until plans are on. An
 * account marked `review` (scripts/plans-admin.mjs tester --review) never
 * gets it: the stores' reviewers sign in with it to buy a plan.
 */
async function giveEarlyMembers(): Promise<void> {
  const app = await db.doc('config/app').get();
  const startsOn = app.get('plansStartOn') as unknown;
  if (typeof startsOn !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(startsOn)) return;
  const start = Date.parse(`${startsOn}T00:00:00+05:30`);
  if (!(now().getTime() < start + EARLY_NIGHTS_AFTER * DAY_MS)) return;
  const live = app.get('plansLive') === true;
  const testers = new Map((await db.collection('planTesters').get()).docs.map(d => [d.id, d.get('review') === true]));
  let given = 0;
  let failed = 0;
  let page: string | undefined;
  do {
    const listed = await getAuth().listUsers(100, page);
    page = listed.pageToken;
    const people = listed.users.filter(u => !testers.has(u.uid) || (live && !testers.get(u.uid)));
    if (people.length === 0) continue;
    const [records, had] = await Promise.all([
      // Only whether the member record is there: a deleted account's plan goes with it (forgetPlan).
      db.getAll(...people.map(u => db.doc(`users/${u.uid}`)), { fieldMask: [] }),
      db.getAll(...people.map(u => grantRef(u.uid, 'early'))),
    ]);
    // One at a time: it runs at night, and one member's failure is only theirs, until the next night.
    for (const [i, u] of people.entries()) {
      const grant = records[i].exists
        ? earlyGrant(new Date(u.metadata.creationTime), startsOn, (had[i].data() as EarlyGrant | undefined) ?? null)
        : null;
      if (!grant) continue;
      try {
        await db.runTransaction(async tx => {
          saveGrants(tx, u.uid, heldIn(await tx.get(grantsCol(u.uid))), { ...grant, id: 'early' });
        });
        given++;
      } catch (e) {
        failed++;
        logger.warn('An early member was not given Plus; tried again tomorrow', { uid: u.uid, error: String(e) });
      }
    }
  } while (page);
  if (given + failed > 0) logger.info('Plus given to people who joined before paid plans', { given, failed, startsOn });
}

/**
 * Daily: plans that are given, not bought. First the early members'
 * three months; then a month to both people once an invited friend's first
 * paid month is done.
 */
export const referralRewards = onSchedule({ schedule: 'every day 06:30', timeZone: 'Asia/Kolkata', secrets: [APPLE_IAP_KEY], timeoutSeconds: 540 }, async () => {
  if (await isClosed()) { logger.info('Closed for now: no rewards or plans given tonight'); return; }
  await giveEarlyMembers().catch(e => logger.error('Early members were not given Plus; tried again tomorrow', { error: String(e) }));
  // Before plans are on for everyone, only invites between plan testers count.
  const testers = (await plansLive()) ? null : new Set((await db.collection('planTesters').get()).docs.map(d => d.id));
  if (testers && testers.size === 0) return;
  const waiting = await db.collection('referrals').where('joinedWith.state', '==', 'waiting').limit(200).get();
  for (const doc of waiting.docs) {
    const friend = doc.id;
    if (testers && !(testers.has(friend) && testers.has((doc.get('joinedWith.by') as string | undefined) ?? ''))) continue;
    const by = doc.get('joinedWith.by') as string | undefined;
    const joined = Date.parse((doc.get('joinedWith.at') as string | undefined) ?? '');
    const grants = (await grantsCol(friend).get()).docs.map(d => d.data() as Grant);
    if (!by || !firstPaidMonthDone(grants, now(), FIRST_PAID_MONTH_DAYS)) {
      // Never became a paying member: the invite lapses after a year and a bit.
      if (!by || (Number.isFinite(joined) && now().getTime() - joined > 400 * DAY_MS)) await doc.ref.update({ 'joinedWith.state': 'lapsed' });
      continue;
    }
    try {
      await rewardMember(friend, friend);
      await rewardMember(by, friend);
      await doc.ref.update({ 'joinedWith.state': 'rewarded', 'joinedWith.rewardedAt': now().toISOString() });
      await db.doc(`referrals/${by}`).set({ rewarded: FieldValue.increment(1) }, { merge: true });
    } catch (e) {
      logger.error('Referral reward failed; tried again tomorrow', { friend, error: String(e) });
    }
  }
});

/**
 * Daily: a student code nobody used, and the email that carried it, are
 * removed a day after they're sent, so an institution address isn't kept
 * for longer than the check needs.
 */
export const tidyStudentChecks = onSchedule({ schedule: 'every day 04:30', timeZone: 'Asia/Kolkata' }, async () => {
  if (await isClosed()) { logger.info('Closed for now: nothing tidied'); return; }
  const cutoff = new Date(now().getTime() - DAY_MS).toISOString();
  const [mail, checks] = await Promise.all([
    db.collection('mail').where('createdAt', '<', cutoff).limit(400).get(),
    db.collection('studentChecks').where('expiresAt', '<', cutoff).limit(400).get(),
  ]);
  if (mail.empty && checks.empty) return;
  const batch = db.batch();
  for (const d of [...mail.docs, ...checks.docs]) batch.delete(d.ref);
  await batch.commit();
  logger.info('tidied student checks', { mail: mail.size, checks: checks.size });
});

// ── Deleting the account ─────────────────────────────────────────────────────

export const forgetPlan = onDocumentDeleted({ document: 'users/{uid}', database: DATABASE }, async event => {
  const uid = event.params.uid;
  const [tokens, appleSubs, grants, ownCodes, studentEmails, usedCodes, mail] = await Promise.all([
    db.collection('playTokens').where('uid', '==', uid).get(),
    db.collection('appleTransactions').where('uid', '==', uid).get(),
    grantsCol(uid).get(),
    db.collection('codes').where('owner', '==', uid).get(),
    db.collection('studentEmails').where('uid', '==', uid).get(),
    db.collection('codes').where('usedBy', '==', uid).get(),
    db.collection('mail').where('uid', '==', uid).get(),
  ]);
  const batch = db.batch();
  for (const d of [...tokens.docs, ...appleSubs.docs, ...grants.docs, ...ownCodes.docs, ...studentEmails.docs, ...mail.docs]) batch.delete(d.ref);
  // A used gift or student code stays used, without saying by whom.
  for (const d of usedCodes.docs) batch.update(d.ref, { usedBy: 'deleted-account' });
  for (const path of [`entitlements/${uid}`, `referrals/${uid}`, `studentChecks/${uid}`, `studentRequests/${uid}`, `planTesters/${uid}`]) batch.delete(db.doc(path));
  await batch.commit();
});


// ── Hub: invites and joining (1.7.0) ────────────────────────────────────────

/** Firestore's own document ids: what a group or member id from the app must look like. */
const isDocId = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9]{1,40}$/.test(v);
const hubGroupRef = (groupId: string): DocumentReference => db.doc(`hubGroups/${groupId}`);
const inviteLink = (code: string): string => `https://wall-ette.com/app/join/${code}`;

/** The group, if this account is in it; otherwise the call is refused. */
async function groupOfMember(uid: string, groupId: unknown): Promise<{ id: string; group: GroupDoc }> {
  if (!isDocId(groupId)) throw new HttpsError('invalid-argument', 'Which group?');
  const snap = await hubGroupRef(groupId).get();
  const group = snap.data() as GroupDoc | undefined;
  if (!group || !group.memberUids?.includes(uid)) throw new HttpsError('permission-denied', "You're not in that group.");
  return { id: groupId, group };
}

/**
 * A link to the group, for anyone or for one friend who hasn't joined yet.
 * The same link comes back while it has a week or more left, so asking
 * again doesn't turn up a new one each time.
 */
export const hubInvite = onCall(async request => {
  const uid = signedIn(request);
  const { groupId, memberId: rawMember } = (request.data ?? {}) as { groupId?: unknown; memberId?: unknown };
  const { id } = await groupOfMember(uid, groupId);
  let memberId: string | null = null;
  if (rawMember !== undefined && rawMember !== null) {
    if (!isDocId(rawMember)) throw new HttpsError('invalid-argument', 'Which friend?');
    const m = (await hubGroupRef(id).collection('members').doc(rawMember).get()).data() as MemberDoc | undefined;
    if (!m || m.left) throw new HttpsError('failed-precondition', "That friend isn't in the group.");
    if (m.uid) throw new HttpsError('failed-precondition', `${m.name} has already joined.`);
    memberId = rawMember;
  }
  const at = now();
  const existing = await db.collection('hubInvites').where('groupId', '==', id).get();
  const invites = existing.docs.map(d => ({ ...(d.data() as InviteDoc), code: d.id }));
  const again = reusableInvite(invites, memberId, at);
  if (again) return { code: again, link: inviteLink(again), expiresAt: invites.find(i => i.code === again)!.expiresAt };

  // Tidy the group's spent invites while here.
  const spent = spentInvites(invites, at);
  if (spent.length) {
    const batch = db.batch();
    spent.forEach(i => batch.delete(db.doc(`hubInvites/${i.code}`)));
    await batch.commit();
  }
  const invite: InviteDoc = { groupId: id, memberId, createdBy: uid, createdAt: at.toISOString(), expiresAt: inviteExpiry(at) };
  for (let attempt = 0; attempt < 6; attempt++) {
    const code = newInviteCode(n => randomInt(n));
    const made = await db.runTransaction(async tx => {
      const ref = db.doc(`hubInvites/${code}`);
      if ((await tx.get(ref)).exists) return false;
      tx.set(ref, invite);
      return true;
    });
    if (made) return { code, link: inviteLink(code), expiresAt: invite.expiresAt };
  }
  throw new HttpsError('unavailable', "Couldn't make the link just now. Try again.");
});

/** Reads an invite and its group, or says why it can't be used. */
async function readInvite(raw: unknown): Promise<
  | { ok: true; code: string; invite: InviteDoc; group: GroupDoc; members: Record<string, MemberDoc> }
  | { ok: false; message: string }
> {
  const code = normalizeInviteCode(raw);
  if (!looksLikeInviteCode(code)) return { ok: false, message: INVITE_REFUSALS.malformed };
  const snap = await db.doc(`hubInvites/${code}`).get();
  const invite = snap.exists ? (snap.data() as InviteDoc) : null;
  const state = inviteState(invite, now());
  if (!state.ok || !invite) return { ok: false, message: INVITE_REFUSALS[state.ok ? 'not-found' : state.reason] };
  const [g, m] = await Promise.all([hubGroupRef(invite.groupId).get(), hubGroupRef(invite.groupId).collection('members').get()]);
  if (!g.exists) return { ok: false, message: INVITE_REFUSALS.gone };
  const members: Record<string, MemberDoc> = {};
  m.forEach(d => { members[d.id] = d.data() as MemberDoc; });
  return { ok: true, code, invite, group: g.data() as GroupDoc, members };
}

/**
 * What an invite is for, so the person who opened it can say who they are:
 * the group's name, who invited them, and the friends in it who haven't
 * joined yet. Only for someone signed in who has the link.
 */
export const hubInvitePeek = onCall(async request => {
  const uid = signedIn(request);
  const read = await readInvite((request.data as { code?: unknown } | undefined)?.code);
  if (!read.ok) return read;
  const { invite, group, members } = read;
  const open = openPlaceholders(members);
  const own = Object.values(members).find(m => m.uid === uid);
  return {
    ok: true,
    groupId: invite.groupId,
    kind: group.kind,
    name: invitedTo(group, members, invite.createdBy),
    invitedBy: Object.values(members).find(m => m.uid === invite.createdBy)?.name ?? null,
    placeholders: open,
    suggested: invite.memberId && open.some(p => p.id === invite.memberId) ? invite.memberId : null,
    already: group.memberUids.includes(uid),
    returning: !!own && !group.memberUids.includes(uid) ? own.name : null,
    people: Object.values(members).filter(m => !m.left).length,
  };
});

/**
 * Joins the group an invite is for: claiming a friend who hasn't joined
 * (memberId), coming back to the member you left, or as a new member with
 * your name. Your UPI ID, if you give one, goes on your member.
 */
export const hubJoin = onCall(async request => {
  const uid = signedIn(request);
  const data = (request.data ?? {}) as { code?: unknown; memberId?: unknown; name?: unknown; upi?: unknown };
  const code = normalizeInviteCode(data.code);
  if (!looksLikeInviteCode(code)) return { ok: false, message: INVITE_REFUSALS.malformed };
  const upi = data.upi === undefined || data.upi === null || data.upi === '' ? null : cleanUpi(data.upi);
  if (data.upi && !upi) return { ok: false, message: "That doesn't look like a UPI ID (name@bank)." };

  return db.runTransaction(async tx => {
    const inviteSnap = await tx.get(db.doc(`hubInvites/${code}`));
    const invite = inviteSnap.exists ? (inviteSnap.data() as InviteDoc) : null;
    const at = now();
    const state = inviteState(invite, at);
    if (!state.ok || !invite) return { ok: false, message: INVITE_REFUSALS[state.ok ? 'not-found' : state.reason] };
    const groupRef = hubGroupRef(invite.groupId);
    const [g, m] = await Promise.all([tx.get(groupRef), tx.get(groupRef.collection('members'))]);
    if (!g.exists) return { ok: false, message: INVITE_REFUSALS.gone };
    const group = g.data() as GroupDoc;
    const members: Record<string, MemberDoc> = {};
    m.forEach(d => { members[d.id] = d.data() as MemberDoc; });
    const decided = planJoin(group, members, uid, { memberId: data.memberId, name: data.name });
    if (!decided.ok) return { ok: false, message: INVITE_REFUSALS[decided.reason] };
    const plan = decided.plan;
    if (plan.kind === 'already') return { ok: true, groupId: invite.groupId, already: true };

    const stamp = at.toISOString();
    const withUpi = upi ? { upi } : {};
    if (plan.kind === 'claim') tx.update(groupRef.collection('members').doc(plan.memberId), { uid, ...withUpi });
    else if (plan.kind === 'return') tx.update(groupRef.collection('members').doc(plan.memberId), { left: FieldValue.delete(), ...withUpi });
    else tx.set(groupRef.collection('members').doc(), { name: plan.name, uid, ...withUpi, addedBy: invite.createdBy, addedAt: stamp });
    tx.update(groupRef, { memberUids: FieldValue.arrayUnion(uid), updatedAt: stamp });
    logger.info('hub join', { kind: plan.kind });
    return { ok: true, groupId: invite.groupId };
  });
});

/** Turns off one of the group's invite links, or all of them. */
export const hubRevokeInvite = onCall(async request => {
  const uid = signedIn(request);
  const { groupId, code: rawCode } = (request.data ?? {}) as { groupId?: unknown; code?: unknown };
  const { id } = await groupOfMember(uid, groupId);
  const invites = await db.collection('hubInvites').where('groupId', '==', id).get();
  const code = rawCode === undefined ? null : normalizeInviteCode(rawCode);
  const batch = db.batch();
  let revoked = 0;
  for (const d of invites.docs) {
    if (code !== null && d.id !== code) continue;
    if (d.get('revoked') === true) continue;
    batch.update(d.ref, { revoked: true });
    revoked++;
  }
  if (revoked) await batch.commit();
  return { ok: true, revoked };
});

/**
 * Takes a deleted account out of a group it's in, or had left before: its
 * member becomes "Former member", marked as left (no name, account or UPI ID
 * of theirs), and what it added or changed no longer says whose account that
 * was. The others keep their history. A pair is called by the friend's name,
 * so that goes too.
 */
async function forgetInGroup(ref: DocumentReference, uid: string): Promise<void> {
  const [group, members] = await Promise.all([ref.get(), ref.collection('members').get()]);
  if (!group.exists) return;
  const name = formerName(Object.fromEntries(members.docs.map(m => [m.id, m.data() as MemberDoc])));
  const batch = db.batch();
  for (const m of members.docs) {
    if (m.get('uid') === uid) batch.update(m.ref, { name, uid: FieldValue.delete(), upi: FieldValue.delete(), left: true });
  }
  const change = {
    ...(group.get('kind') === 'pair' ? { name } : {}),
    ...(group.get('createdBy') === uid ? { createdBy: FORMER_ACCOUNT } : {}),
    // One they had left already keeps its place in the others' lists.
    ...((group.data() as GroupDoc).memberUids.includes(uid) ? { memberUids: FieldValue.arrayRemove(uid), updatedAt: now().toISOString() } : {}),
  };
  if (Object.keys(change).length) batch.update(ref, change);
  await batch.commit();
  for (const [part, field] of SAYS_WHOSE) {
    await toEach(ref.collection(part).where(field, '==', uid), (b, doc) => b.update(doc, { [field]: FORMER_ACCOUNT }));
  }
}

/**
 * Deleting the account: a group nobody else has joined goes, items and all;
 * the others forget it (forgetInGroup), the ones it had left before too:
 * leaving keeps the account on its member, so an invite can bring it back.
 * Invites it made are deleted.
 */
export const forgetHub = onDocumentDeleted({ document: 'users/{uid}', database: DATABASE }, async event => {
  const uid = event.params.uid;
  const [groups, invites] = await Promise.all([
    db.collection('hubGroups').where('memberUids', 'array-contains', uid).get(),
    db.collection('hubInvites').where('createdBy', '==', uid).get(),
  ]);
  for (const g of groups.docs) {
    const what = forgetPlanFor(g.data() as GroupDoc, uid);
    if (what === 'delete') {
      await db.recursiveDelete(g.ref);
    } else if (what === 'leave') {
      await forgetInGroup(g.ref, uid);
    }
  }
  if (!invites.empty) {
    const batch = db.batch();
    invites.forEach(d => batch.delete(d.ref));
    await batch.commit();
  }
  // Last, because it's the one query that needs an index (firestore.indexes.json): without it, the rest is done.
  const left = await db.collectionGroup('members').where('uid', '==', uid).get();
  for (const m of left.docs) {
    const group = m.ref.parent.parent;
    if (group?.parent.id === 'hubGroups') await forgetInGroup(group, uid);
  }
});

// ── Family (from 1.9.0, docs/PLAN_1.9.0.md) ─────────────────────────────────
// The decisions are in functions/src/family.ts; checked against the Firestore
// emulator by scripts/check-family-server.mjs.

const familyRef = (familyId: string): DocumentReference => db.doc(`families/${familyId}`);
const familyLink = (code: string): string => `https://wall-ette.com/app/family/${code}`;

/** The family, if this account is in it; otherwise the call is refused. */
async function familyOfMember(uid: string, familyId: unknown): Promise<{ id: string; family: FamilyDoc }> {
  if (!isDocId(familyId)) throw new HttpsError('invalid-argument', 'Which family?');
  const family = (await familyRef(familyId).get()).data() as FamilyDoc | undefined;
  if (!family || !family.memberUids?.includes(uid)) throw new HttpsError('permission-denied', "You're not in that family.");
  return { id: familyId, family };
}

/** The family, if this account is its owner. */
async function familyOfOwner(uid: string, familyId: unknown): Promise<{ id: string; family: FamilyDoc }> {
  const found = await familyOfMember(uid, familyId);
  if (found.family.ownerUid !== uid) throw new HttpsError('permission-denied', "Only the family's owner can do that.");
  return found;
}

/**
 * Whether this is a child's account and none of these accounts is the parent
 * or guardian who handed it its wallet. From the link it took, which only the
 * server writes and which stays as the record of their consent (handover.ts),
 * so the app can't change the answer.
 */
async function childWithoutGuardian(uid: string, accounts: readonly string[] = []): Promise<boolean> {
  const taken = await db.collection('handovers').where('usedBy', '==', uid).get();
  const link = taken.docs.map(d => d.data() as HandoverDoc).find(l => l.child);
  return !!link && !accounts.includes(link.from);
}

async function familyMembers(id: string, tx?: Transaction): Promise<Record<string, FamilyMemberDoc>> {
  const query = familyRef(id).collection('members');
  const snap = tx ? await tx.get(query) : await query.get();
  const out: Record<string, FamilyMemberDoc> = {};
  snap.forEach(d => { out[d.id] = d.data() as FamilyMemberDoc; });
  return out;
}

/** How many families this account is in, besides `except`. */
async function otherFamilies(uid: string, except: string, tx?: Transaction): Promise<number> {
  const query = db.collection('families').where('memberUids', 'array-contains', uid);
  const snap = tx ? await tx.get(query) : await query.get();
  return snap.docs.filter(d => d.id !== except).length;
}

/** One write to each document a query finds, 400 at a time. */
async function toEach(query: FirebaseFirestore.Query, write: (batch: FirebaseFirestore.WriteBatch, doc: DocumentReference) => void): Promise<number> {
  const snap = await query.get();
  for (let i = 0; i < snap.docs.length; i += 400) {
    const batch = db.batch();
    snap.docs.slice(i, i + 400).forEach(d => write(batch, d.ref));
    await batch.commit();
  }
  return snap.size;
}

const deleteAll = (query: FirebaseFirestore.Query): Promise<number> => toEach(query, (batch, doc) => batch.delete(doc));

/**
 * A link to the family, for its owner to share. The same link comes back
 * while it has a week or more left, as Hub's do. A child's account can ask
 * people in only to a family its parent or guardian is in.
 */
export const familyInvite = onCall(async request => {
  const uid = signedIn(request);
  const { id, family } = await familyOfOwner(uid, (request.data as { familyId?: unknown } | undefined)?.familyId);
  if (await childWithoutGuardian(uid, family.memberUids)) return { ok: false, message: FAMILY_REFUSALS.child };
  const at = now();
  const existing = await db.collection('familyInvites').where('familyId', '==', id).get();
  const invites = existing.docs.map(d => ({ ...(d.data() as FamilyInviteDoc), code: d.id }));
  const again = reusableFamilyInvite(invites, at);
  if (again) return { code: again, link: familyLink(again), expiresAt: invites.find(i => i.code === again)!.expiresAt };

  const spent = spentInvites(invites, at);
  if (spent.length) {
    const batch = db.batch();
    spent.forEach(i => batch.delete(db.doc(`familyInvites/${i.code}`)));
    await batch.commit();
  }
  const invite: FamilyInviteDoc = { familyId: id, createdBy: uid, createdAt: at.toISOString(), expiresAt: inviteExpiry(at) };
  for (let attempt = 0; attempt < 6; attempt++) {
    const code = newInviteCode(n => randomInt(n));
    const made = await db.runTransaction(async tx => {
      const ref = db.doc(`familyInvites/${code}`);
      if ((await tx.get(ref)).exists) return false;
      tx.set(ref, invite);
      return true;
    });
    if (made) return { code, link: familyLink(code), expiresAt: invite.expiresAt };
  }
  throw new HttpsError('unavailable', "Couldn't make the link just now. Try again.");
});

/**
 * What a family link is for, before joining: the family's name, who sent
 * it, how many are in it, and whether this account can join (it's full, or
 * the account is in another family). Only for someone signed in with the link.
 */
export const familyInvitePeek = onCall(async request => {
  const uid = signedIn(request);
  const code = normalizeInviteCode((request.data as { code?: unknown } | undefined)?.code);
  if (!looksLikeInviteCode(code)) return { ok: false, message: FAMILY_REFUSALS.malformed };
  const snap = await db.doc(`familyInvites/${code}`).get();
  const invite = snap.exists ? (snap.data() as FamilyInviteDoc) : null;
  const state = inviteState(invite, now());
  if (!state.ok || !invite) return { ok: false, message: FAMILY_REFUSALS[state.ok ? 'not-found' : state.reason] };
  const family = (await familyRef(invite.familyId).get()).data() as FamilyDoc | undefined;
  if (!family) return { ok: false, message: FAMILY_REFUSALS.gone };
  if (await childWithoutGuardian(uid, family.memberUids)) return { ok: false, message: FAMILY_REFUSALS.child };
  const [members, others] = await Promise.all([familyMembers(invite.familyId), otherFamilies(uid, invite.familyId)]);
  return { ok: true, familyId: invite.familyId, ...familyPeek(family, members, invite, uid, others) };
});

/**
 * Joins the family a link is for, with a name and what to share from which
 * month. A child's account joins only the family its parent or guardian is
 * in, since a member can show the others every entry.
 */
export const familyJoin = onCall(async request => {
  const uid = signedIn(request);
  const data = (request.data ?? {}) as { code?: unknown; name?: unknown; share?: unknown; shareFrom?: unknown };
  const code = normalizeInviteCode(data.code);
  if (!looksLikeInviteCode(code)) return { ok: false, message: FAMILY_REFUSALS.malformed };

  return db.runTransaction(async tx => {
    const inviteSnap = await tx.get(db.doc(`familyInvites/${code}`));
    const invite = inviteSnap.exists ? (inviteSnap.data() as FamilyInviteDoc) : null;
    const at = now();
    const state = inviteState(invite, at);
    if (!state.ok || !invite) return { ok: false, message: FAMILY_REFUSALS[state.ok ? 'not-found' : state.reason] };
    const ref = familyRef(invite.familyId);
    const [snap, others] = await Promise.all([tx.get(ref), otherFamilies(uid, invite.familyId, tx)]);
    if (!snap.exists) return { ok: false, message: FAMILY_REFUSALS.gone };
    if (await childWithoutGuardian(uid, (snap.data() as FamilyDoc).memberUids)) return { ok: false, message: FAMILY_REFUSALS.child };
    const decided = planFamilyJoin(snap.data() as FamilyDoc, uid, others, data, at);
    if (!decided.ok) return { ok: false, message: FAMILY_REFUSALS[decided.reason] };
    if (decided.plan.kind === 'already') return { ok: true, familyId: invite.familyId, already: true };

    const stamp = at.toISOString();
    const { name, share, shareFrom } = decided.plan;
    tx.set(ref.collection('members').doc(uid), { name, role: 'member', share, shareFrom, joinedAt: stamp, updatedAt: stamp });
    tx.update(ref, { memberUids: FieldValue.arrayUnion(uid), updatedAt: stamp });
    logger.info('family join');
    return { ok: true, familyId: invite.familyId };
  });
});

/** Turns off one of the family's links, or all of them (owner). */
export const familyRevokeInvite = onCall(async request => {
  const uid = signedIn(request);
  const { familyId, code: rawCode } = (request.data ?? {}) as { familyId?: unknown; code?: unknown };
  const { id } = await familyOfOwner(uid, familyId);
  const invites = await db.collection('familyInvites').where('familyId', '==', id).get();
  const code = rawCode === undefined ? null : normalizeInviteCode(rawCode);
  const batch = db.batch();
  let revoked = 0;
  for (const d of invites.docs) {
    if (code !== null && d.id !== code) continue;
    if (d.get('revoked') === true) continue;
    batch.update(d.ref, { revoked: true });
    revoked++;
  }
  if (revoked) await batch.commit();
  return { ok: true, revoked };
});

/**
 * Takes an account out of a family: its member, the months it shared and
 * the links it made go. An owner hands the family to the member who has
 * been in it longest; the last one out deletes it, months and links too.
 */
async function leaveFamily(id: string, uid: string): Promise<LeavePlan['kind']> {
  const ref = familyRef(id);
  const plan = await db.runTransaction(async (tx): Promise<LeavePlan> => {
    const snap = await tx.get(ref);
    if (!snap.exists) return { kind: 'none' };
    const members = await familyMembers(id, tx);
    // Its own months and those of the profiles it manages, which leave with it.
    const going = [uid, ...profilesOf(members, uid)];
    const months = await tx.get(ref.collection('months').where('member', 'in', going));
    const decided = planLeave(snap.data() as FamilyDoc, members, uid);
    if (decided.kind !== 'leave') return decided;
    const stamp = now().toISOString();
    going.forEach(m => tx.delete(ref.collection('members').doc(m)));
    months.forEach(d => tx.delete(d.ref));
    tx.update(ref, {
      memberUids: FieldValue.arrayRemove(uid),
      ...(decided.newOwner ? { ownerUid: decided.newOwner } : {}),
      updatedAt: stamp,
    });
    if (decided.newOwner) tx.update(ref.collection('members').doc(decided.newOwner), { role: 'owner', updatedAt: stamp });
    return decided;
  });
  if (plan.kind === 'delete') {
    await db.recursiveDelete(ref);
    await deleteAll(db.collection('familyInvites').where('familyId', '==', id));
  } else if (plan.kind === 'leave') {
    await deleteAll(db.collection('familyInvites').where('familyId', '==', id).where('createdBy', '==', uid));
  }
  return plan.kind;
}

export const familyLeave = onCall(async request => {
  const uid = signedIn(request);
  const { id } = await familyOfMember(uid, (request.data as { familyId?: unknown } | undefined)?.familyId);
  const kind = await leaveFamily(id, uid);
  logger.info('family leave', { kind });
  return { ok: true, deleted: kind === 'delete' };
});

/**
 * The owner takes someone out of the family: their member, months and links
 * go, and the profiles they manage. A profile can be taken out by the owner
 * or by the account that manages it.
 */
export const familyRemove = onCall(async request => {
  const uid = signedIn(request);
  const { familyId, uid: target } = (request.data ?? {}) as { familyId?: unknown; uid?: unknown };
  if (typeof target !== 'string' || !/^[A-Za-z0-9]{1,40}(~[A-Za-z0-9]{1,40})?$/.test(target)) throw new HttpsError('invalid-argument', 'Who?');
  const { id } = await familyOfMember(uid, familyId);
  const ref = familyRef(id);
  await db.runTransaction(async tx => {
    const snap = await tx.get(ref);
    const family = snap.data() as FamilyDoc | undefined;
    if (!family) throw new HttpsError('not-found', 'That family no longer exists.');
    const members = await familyMembers(id, tx);
    const allowed = canRemove(family, uid, target, members);
    if (!allowed.ok) {
      throw allowed.reason === 'not-owner'
        ? new HttpsError('permission-denied', "Only the family's owner can do that.")
        : new HttpsError('failed-precondition', allowed.reason === 'self' ? 'To go, leave the family.' : "They're not in the family.");
    }
    const going = target.includes('~') ? [target] : [target, ...profilesOf(members, target)];
    const months = await tx.get(ref.collection('months').where('member', 'in', going));
    going.forEach(m => tx.delete(ref.collection('members').doc(m)));
    months.forEach(d => tx.delete(d.ref));
    if (!target.includes('~')) tx.update(ref, { memberUids: FieldValue.arrayRemove(target), updatedAt: now().toISOString() });
  });
  await deleteAll(db.collection('familyInvites').where('familyId', '==', id).where('createdBy', '==', target));
  logger.info('family remove');
  return { ok: true };
});

/**
 * Deleting the account deletes the profiles it manages, wallets and all (from
 * 1.9.0), its bank set-ups (from 1.10.0) and its wallet's settings (from
 * 1.15.0: the preferences and the ledger's). The app deletes them first; this
 * catches any left.
 */
export const forgetProfiles = onDocumentDeleted({ document: 'users/{uid}', database: DATABASE }, async event => {
  await db.recursiveDelete(db.collection(`users/${event.params.uid}/profiles`));
  await db.recursiveDelete(db.collection(`users/${event.params.uid}/bankProfiles`));
  await db.recursiveDelete(db.collection(`users/${event.params.uid}/settings`));
});

/**
 * A deleted profile leaves its family, with what it shared. The app takes it
 * out first; this catches a profile deleted any other way.
 */
export const forgetProfileInFamily = onDocumentDeleted({ document: 'users/{uid}/profiles/{pid}', database: DATABASE }, async event => {
  const { uid, pid } = event.params;
  const key = `${uid}~${pid}`;
  const families = await db.collection('families').where('memberUids', 'array-contains', uid).get();
  for (const f of families.docs) {
    await f.ref.collection('members').doc(key).delete();
    await deleteAll(f.ref.collection('months').where('member', '==', key));
  }
});

/** Deleting the account is leaving its family (its profiles with it); links it made anywhere go too. */
export const forgetFamily = onDocumentDeleted({ document: 'users/{uid}', database: DATABASE }, async event => {
  const uid = event.params.uid;
  const families = await db.collection('families').where('memberUids', 'array-contains', uid).get();
  for (const f of families.docs) await leaveFamily(f.id, uid);
  await deleteAll(db.collection('familyInvites').where('createdBy', '==', uid));
});

// ── Shared: letting someone see part of your money ───────────────────────────
// Every change to a share goes through here, so the three-person limit, the
// owner's record and the deletions can't be skipped; the owner's device
// writes only the copy (services/sharedCopy.ts), and firestore.rules (SHARED)
// let only the owner and the person they chose read it.

const shareRef = (id: string): DocumentReference => db.doc(`shares/${id}`);
const shareLink = (code: string): string => `https://wall-ette.com/app/shared/${code}`;
/** Which accounts each share covers, by key: the owner's device reads it; viewers never do. */
const shareAccountsRef = (uid: string): DocumentReference => db.doc(`users/${uid}/shareKeys/accounts`);
const shareLogCol = (uid: string) => db.collection(`users/${uid}/shareLog`);

/** A share as functions/src/shared.ts has it: its end as a Date. */
function readShare(data: FirebaseFirestore.DocumentData | undefined): ShareDoc | null {
  if (!data) return null;
  const until = data.until && typeof data.until.toDate === 'function' ? (data.until.toDate() as Date) : undefined;
  const share = { ...data } as ShareDoc;
  if (until) share.until = until; else delete share.until;
  return share;
}

/** The share, if this account owns it (or, with `either`, is its viewer). */
async function shareOf(uid: string, shareId: unknown, as: 'owner' | 'either'): Promise<{ id: string; share: ShareDoc }> {
  if (!isDocId(shareId)) throw new HttpsError('invalid-argument', 'Which share?');
  const share = readShare((await shareRef(shareId).get()).data());
  if (!share) throw new HttpsError('not-found', SHARE_REFUSALS.gone);
  const who = stopper(share, uid);
  if (!who || (as === 'owner' && who !== 'owner')) throw new HttpsError('permission-denied', "That share isn't yours.");
  return { id: shareId, share };
}

/** A link for the share: the same one while it has a week or more left, as Hub's and families' are. */
async function shareInviteFor(id: string, uid: string): Promise<{ code: string; link: string; expiresAt: string }> {
  const at = now();
  const existing = await db.collection('shareInvites').where('shareId', '==', id).get();
  const invites = existing.docs.map(d => ({ ...(d.data() as ShareInviteDoc), code: d.id }));
  const again = reusableShareInvite(invites, at);
  if (again) return { code: again, link: shareLink(again), expiresAt: invites.find(i => i.code === again)!.expiresAt };
  const spent = spentInvites(invites, at);
  if (spent.length) {
    const batch = db.batch();
    spent.forEach(i => batch.delete(db.doc(`shareInvites/${i.code}`)));
    await batch.commit();
  }
  const invite: ShareInviteDoc = { shareId: id, createdBy: uid, createdAt: at.toISOString(), expiresAt: inviteExpiry(at) };
  for (let attempt = 0; attempt < 6; attempt++) {
    const code = newInviteCode(n => randomInt(n));
    const made = await db.runTransaction(async tx => {
      const ref = db.doc(`shareInvites/${code}`);
      if ((await tx.get(ref)).exists) return false;
      tx.set(ref, invite);
      return true;
    });
    if (made) return { code, link: shareLink(code), expiresAt: invite.expiresAt };
  }
  throw new HttpsError('unavailable', "Couldn't make the link just now. Try again.");
}

/**
 * Starts sharing: who it's for, how much they see (Balances, Summary or
 * Every entry), which accounts and months, until when; and a link to send
 * them. Up to three shares an account, waiting or opened; ten with Plus.
 */
export const shareCreate = onCall(async request => {
  const uid = signedIn(request);
  const at = now();
  const checked = cleanShareChoice((request.data ?? {}) as ShareChoice, at);
  if (!checked.ok) return { ok: false, message: SHARE_REFUSALS[checked.reason] };
  if (await childWithoutGuardian(uid)) return { ok: false, message: SHARE_REFUSALS.child };
  const s = checked.share;
  if (s.profile && !(await db.doc(`users/${uid}/profiles/${s.profile}`).get()).exists) {
    return { ok: false, message: SHARE_REFUSALS['bad-profile'] };
  }
  const ref = db.collection('shares').doc();
  const most = await shareLimitFor(uid);
  const made = await db.runTransaction(async tx => {
    const owned = await tx.get(db.collection('shares').where('ownerUid', '==', uid));
    if (!canMakeShare(owned.size, most.limit)) return false;
    const doc = newShareDoc(uid, s, at);
    tx.set(ref, doc);
    if (!s.allAccounts) tx.set(shareAccountsRef(uid), { [ref.id]: s.accountKeys }, { merge: true });
    tx.set(shareLogCol(uid).doc(), logEntry('created', ref.id, doc, at));
    return true;
  });
  if (!made) return { ok: false, message: most.message };
  const invite = await shareInviteFor(ref.id, uid);
  logger.info('share create', { level: s.level, period: s.period });
  return { ok: true, shareId: ref.id, ...invite };
});

/**
 * Changes what a share shows (its owner): only what's given changes. What it
 * no longer covers is deleted at once, before their next look.
 */
export const shareChange = onCall(async request => {
  const uid = signedIn(request);
  const { shareId, ...choice } = (request.data ?? {}) as ShareChoice & { shareId?: unknown };
  if (!isDocId(shareId)) throw new HttpsError('invalid-argument', 'Which share?');
  const at = now();
  const ref = shareRef(shareId);
  const result = await db.runTransaction(async tx => {
    const before = readShare((await tx.get(ref)).data());
    if (!before) return { ok: false as const, message: SHARE_REFUSALS.gone };
    if (before.ownerUid !== uid) throw new HttpsError('permission-denied', "That share isn't yours.");
    const changed = applyChange(before, choice, at);
    if (!changed.ok) return { ok: false as const, message: SHARE_REFUSALS[changed.reason] };
    tx.set(ref, changed.after);
    if (changed.accountKeys) {
      tx.set(shareAccountsRef(uid), { [shareId]: changed.accountKeys.length ? changed.accountKeys : FieldValue.delete() }, { merge: true });
    }
    if (changed.changes.length) tx.set(shareLogCol(uid).doc(), logEntry('changed', shareId, changed.after, at, changed.changes));
    return { ok: true as const, after: changed.after, changes: changed.changes };
  });
  if (!result.ok) return result;
  const copy = await ref.collection('data').get();
  const gone = copy.docs.filter(d => !docAllowedNow(result.after, d.id, at));
  for (let i = 0; i < gone.length; i += 400) {
    const batch = db.batch();
    gone.slice(i, i + 400).forEach(d => batch.delete(d.ref));
    await batch.commit();
  }
  logger.info('share change', { changes: result.changes.length, removed: gone.length });
  return { ok: true, removed: gone.length };
});

/** A new link for a share nobody has opened yet (its owner). */
export const shareRelink = onCall(async request => {
  const uid = signedIn(request);
  const { id, share } = await shareOf(uid, (request.data as { shareId?: unknown } | undefined)?.shareId, 'owner');
  if (share.viewerUid) return { ok: false, message: `${share.viewerName ?? 'They'} opened it already.` };
  return { ok: true, ...(await shareInviteFor(id, uid)) };
});

/**
 * What a sharing link is for, before opening it: whose money, how much,
 * which months and accounts, until when. Only for someone signed in.
 */
export const shareInvitePeek = onCall(async request => {
  const uid = signedIn(request);
  const code = normalizeInviteCode((request.data as { code?: unknown } | undefined)?.code);
  if (!looksLikeInviteCode(code)) return { ok: false, message: SHARE_REFUSALS.malformed };
  const snap = await db.doc(`shareInvites/${code}`).get();
  const invite = snap.exists ? (snap.data() as ShareInviteDoc) : null;
  const state = shareInviteState(invite, uid, now());
  if (!state.ok || !invite) return { ok: false, message: SHARE_REFUSALS[state.ok ? 'not-found' : state.reason] };
  const share = readShare((await shareRef(invite.shareId).get()).data());
  if (!share) return { ok: false, message: SHARE_REFUSALS.gone };
  return { ok: true, shareId: invite.shareId, ...sharePeek(share, uid) };
});

/**
 * Opens a share from its link: this account becomes the one person who sees
 * it, under the name they give. The link stops working for anyone else.
 */
export const shareAccept = onCall(async request => {
  const uid = signedIn(request);
  const data = (request.data ?? {}) as { code?: unknown; name?: unknown };
  const code = normalizeInviteCode(data.code);
  if (!looksLikeInviteCode(code)) return { ok: false, message: SHARE_REFUSALS.malformed };
  const name = cleanName(data.name);
  const inviteRef = db.doc(`shareInvites/${code}`);
  const result = await db.runTransaction(async tx => {
    const inviteSnap = await tx.get(inviteRef);
    const invite = inviteSnap.exists ? (inviteSnap.data() as ShareInviteDoc) : null;
    const at = now();
    const state = shareInviteState(invite, uid, at);
    if (!state.ok || !invite) return { ok: false as const, message: SHARE_REFUSALS[state.ok ? 'not-found' : state.reason] };
    const ref = shareRef(invite.shareId);
    const share = readShare((await tx.get(ref)).data());
    if (!share) return { ok: false as const, message: SHARE_REFUSALS.gone };
    const plan = planAccept(share, uid);
    if (plan.kind === 'refuse') return { ok: false as const, message: SHARE_REFUSALS[plan.reason] };
    if (plan.kind === 'already') return { ok: true as const, shareId: invite.shareId, already: true };
    if (!name) return { ok: false as const, message: SHARE_REFUSALS['no-name'] };
    const stamp = at.toISOString();
    tx.update(ref, { viewerUid: uid, viewerName: name, acceptedAt: stamp, updatedAt: stamp });
    // The link now only takes them back to it; it lasts its 14 days, then goes.
    tx.update(inviteRef, { usedBy: uid });
    tx.set(shareLogCol(share.ownerUid).doc(), logEntry('opened', invite.shareId, { ...share, viewerName: name }, at));
    return { ok: true as const, shareId: invite.shareId, already: false };
  });
  if (result.ok && !result.already) {
    // Any other link to it stops working.
    const others = await db.collection('shareInvites').where('shareId', '==', result.shareId).get();
    const batch = db.batch();
    others.docs.filter(d => d.id !== code).forEach(d => batch.delete(d.ref));
    await batch.commit();
    logger.info('share open');
  }
  return result;
});

/**
 * Ends a share: its copy and questions are deleted at once, its links stop
 * working, and the owner's record says who ended it and when.
 */
async function endShare(id: string, share: ShareDoc, event: LogEvent, at: Date): Promise<void> {
  await shareLogCol(share.ownerUid).add(logEntry(event, id, share, at));
  await db.recursiveDelete(shareRef(id));
  await deleteAll(db.collection('shareInvites').where('shareId', '==', id));
  await shareAccountsRef(share.ownerUid).set({ [id]: FieldValue.delete() }, { merge: true });
}

/** Stops a share: its owner stops sharing, or its viewer stops seeing it. */
export const shareStop = onCall(async request => {
  const uid = signedIn(request);
  const { id, share } = await shareOf(uid, (request.data as { shareId?: unknown } | undefined)?.shareId, 'either');
  const by = stopper(share, uid);
  await endShare(id, share, by === 'owner' ? 'stopped' : 'left', now());
  logger.info('share stop', { by });
  return { ok: true };
});

/**
 * Every day: shares whose last day has passed end (their copy goes; the
 * rules had already stopped the viewer reading it), a last-12-months share
 * lets go of the month that rolled out, and spent links go.
 */
export const tidyShares = onSchedule({ schedule: 'every day 05:30', timeZone: 'Asia/Kolkata' }, async () => {
  if (await isClosed()) { logger.info('Closed for now: nothing tidied'); return; }
  const at = now();
  const over = await db.collection('shares').where('until', '<=', at).get();
  for (const d of over.docs) {
    const share = readShare(d.data());
    if (share) await endShare(d.id, share, 'ended', at);
  }
  const rolling = await db.collection('shares').where('period', '==', 'last12').get();
  let rolled = 0;
  for (const d of rolling.docs) {
    const share = readShare(d.data());
    if (!share) continue;
    const copy = await d.ref.collection('data').get();
    const gone = copy.docs.filter(c => !docAllowedNow(share, c.id, at));
    for (const c of gone) await c.ref.delete();
    rolled += gone.length;
  }
  const spent = await deleteAll(db.collection('shareInvites').where('expiresAt', '<=', at.toISOString()));
  // Hand-over links nobody took (one being taken, or taken, is the record of it until its account goes).
  const handovers = await db.collection('handovers').where('expiresAt', '<=', at.toISOString()).get();
  const untaken = handovers.docs.filter(d => !d.get('usedBy'));
  for (const d of untaken) await d.ref.delete();
  logger.info('tidy shares', { ended: over.size, rolled, spent, handovers: untaken.length });
});

/**
 * Deleting an account ends every share it made (their copies go) and every
 * share it could see (the owner's record says so), and its record goes.
 */
export const forgetShares = onDocumentDeleted({ document: 'users/{uid}', database: DATABASE }, async event => {
  const uid = event.params.uid;
  const at = now();
  const [owned, seen] = await Promise.all([
    db.collection('shares').where('ownerUid', '==', uid).get(),
    db.collection('shares').where('viewerUid', '==', uid).get(),
  ]);
  for (const d of owned.docs) {
    await db.recursiveDelete(d.ref);
    await deleteAll(db.collection('shareInvites').where('shareId', '==', d.id));
  }
  for (const d of seen.docs) {
    const share = readShare(d.data());
    if (share && share.ownerUid !== uid) await endShare(d.id, share, 'left', at);
  }
  await deleteAll(db.collection('shareInvites').where('createdBy', '==', uid));
  await db.recursiveDelete(shareLogCol(uid));
  await shareAccountsRef(uid).delete();
  // Hand-over links it made, except a child's that was taken (the record of
  // this account's consent, kept while the child's account exists), and the
  // record of one it took.
  const made = await db.collection('handovers').where('from', '==', uid).get();
  for (const d of made.docs) if (!keptAfterMakerLeaves(d.data() as HandoverDoc)) await d.ref.delete();
  await deleteAll(db.collection('handovers').where('usedBy', '==', uid));
});

// ── Handing a profile over to its own account ───────────────────────────────
// docs: "Plan Shared, profiles and money terms" §4, decision 3. A family
// member's wallet moves, whole, to the account of the person it's for. The
// person who managed it then sees only what they choose to share.

const handoverLink = (code: string): string => `https://wall-ette.com/app/handover/${code}`;
const handoverRef = (code: string): DocumentReference => db.doc(`handovers/${code}`);

/** config/app.childAccounts: the terms that let under-18s have an account (a parent's hand-over) are live. */
async function childAccountsOn(): Promise<boolean> {
  return (await db.doc('config/app').get()).get('childAccounts') === true;
}

/**
 * A link to give a family member's profile to its own account: the same one
 * while it has a week or more left. `fromName`: how the person sees you.
 * `child`: they are under 18, with `consent`: the person making it is 18 or
 * over, their parent or lawful guardian, and agrees (needs childAccounts on).
 */
export const handoverCreate = onCall(async request => {
  const uid = signedIn(request);
  const data = (request.data ?? {}) as { profile?: unknown; fromName?: unknown; child?: unknown; consent?: unknown };
  const fromName = cleanName(data.fromName);
  if (!fromName) return { ok: false, message: HANDOVER_REFUSALS['no-name'] };
  if (!isDocId(data.profile)) return { ok: false, message: HANDOVER_REFUSALS['no-profile'] };
  const kind = linkKind(data, data.child === true && (await childAccountsOn()));
  if (!kind.ok) return { ok: false, message: HANDOVER_REFUSALS[kind.reason] };
  const pid = data.profile;
  const profile = await db.doc(`users/${uid}/profiles/${pid}`).get();
  if (!profile.exists) return { ok: false, message: HANDOVER_REFUSALS['no-profile'] };
  if (!handsOver(profile.data())) return { ok: false, message: HANDOVER_REFUSALS['not-family'] };
  const at = now();
  const existing = await db.collection('handovers').where('from', '==', uid).where('profile', '==', pid).get();
  const invites = existing.docs.map(d => ({ ...(d.data() as HandoverDoc), code: d.id }));
  const reuse = reusableHandover(invites, kind.child, at);
  if (reuse) {
    // Sending a child's link again confirms the consent again.
    const changes: Partial<HandoverDoc> = { ...(reuse.fromName !== fromName ? { fromName } : {}), ...(kind.child ? { consentAt: at.toISOString() } : {}) };
    if (Object.keys(changes).length) await handoverRef(reuse.code).update(changes);
    return { ok: true, code: reuse.code, link: handoverLink(reuse.code), expiresAt: reuse.expiresAt };
  }
  for (const i of spentHandovers(invites, kind.child, at)) await handoverRef(i.code).delete();
  const invite: HandoverDoc = {
    from: uid, fromName, profile: pid, name: String(profile.get('name') ?? 'Their wallet').slice(0, 40),
    createdAt: at.toISOString(), expiresAt: inviteExpiry(at),
    ...(kind.child ? { child: true, consentAt: at.toISOString() } : {}),
  };
  for (let attempt = 0; attempt < 6; attempt++) {
    const code = newInviteCode(n => randomInt(n));
    const made = await db.runTransaction(async tx => {
      const ref = handoverRef(code);
      if ((await tx.get(ref)).exists || (await tx.get(db.doc(`shareInvites/${code}`))).exists) return false;
      tx.set(ref, invite);
      return true;
    });
    if (made) {
      logger.info('handover link', { child: !!invite.child });
      return { ok: true, code, link: handoverLink(code), expiresAt: invite.expiresAt };
    }
  }
  throw new HttpsError('unavailable', 'Try again in a moment.');
});

/** Stops a profile's hand-over links that nobody has begun taking. */
export const handoverCancel = onCall(async request => {
  const uid = signedIn(request);
  const pid = (request.data as { profile?: unknown } | undefined)?.profile;
  if (!isDocId(pid)) return { ok: false, message: HANDOVER_REFUSALS['no-profile'] };
  const links = await db.collection('handovers').where('from', '==', uid).where('profile', '==', pid).get();
  const open = links.docs.filter(d => !d.get('usedBy'));
  for (const d of open) await d.ref.delete();
  return { ok: true, stopped: open.length };
});

/** Facts about the wallet a link gives: how many entries, since when, how many accounts. */
async function walletFacts(uid: string, pid: string): Promise<{ entries: number; first: string | null; accounts: number }> {
  const base = db.doc(`users/${uid}/profiles/${pid}`);
  const [months, prefs] = await Promise.all([base.collection('months').get(), base.collection('settings').doc('preferences').get()]);
  let entries = 0;
  let first: string | null = null;
  for (const m of months.docs) {
    const n = Object.keys((m.get('entries') as Record<string, unknown> | undefined) ?? {}).length;
    if (n === 0) continue;
    entries += n;
    const month = m.id.slice(0, 7);
    if (!first || month < first) first = month;
  }
  const accounts = Object.keys((prefs.get('accounts') as Record<string, unknown> | undefined) ?? {}).length;
  return { entries, first, accounts };
}

/** Whether this account's own wallet has no entries yet. */
async function ownWalletEmpty(uid: string): Promise<boolean> {
  const [months, old] = await Promise.all([
    db.collection(`users/${uid}/months`).get(),
    db.collection(`users/${uid}/transactions`).limit(1).get(),
  ]);
  return walletEmpty(months.docs.map(m => Object.keys((m.get('entries') as Record<string, unknown> | undefined) ?? {}).length), old.size);
}

/** What a hand-over link gives, before it's taken, and whether this account can take it. */
export const handoverPeek = onCall(async request => {
  const uid = signedIn(request);
  const code = normalizeInviteCode((request.data as { code?: unknown } | undefined)?.code);
  if (!looksLikeInviteCode(code)) return { ok: false, message: HANDOVER_REFUSALS.malformed };
  const snap = await handoverRef(code).get();
  const invite = snap.exists ? (snap.data() as HandoverDoc) : null;
  const state = handoverState(invite, uid, now());
  if (!state.ok || !invite) return { ok: false, message: HANDOVER_REFUSALS[state.ok ? 'not-found' : state.reason] };
  if (!(await db.doc(`users/${invite.from}/profiles/${invite.profile}`).get()).exists) return { ok: false, message: HANDOVER_REFUSALS['not-found'] };
  const empty = await ownWalletEmpty(uid);
  return { ok: true, ...peekOf(invite, await walletFacts(invite.from, invite.profile)), ready: empty || state.again, why: empty || state.again ? null : HANDOVER_REFUSALS['not-empty'] };
});

/** Copies every document of a collection to another, in batches, leaving any the other already has. */
async function copyCollection(from: FirebaseFirestore.CollectionReference, to: FirebaseFirestore.CollectionReference): Promise<number> {
  const [docs, there] = await Promise.all([from.get(), to.listDocuments()]);
  const have = new Set(there.map(d => d.id));
  let batch = db.batch();
  let inBatch = 0, bytes = 0, copied = 0;
  for (const d of docs.docs) {
    if (have.has(d.id)) continue;
    const size = JSON.stringify(d.data()).length;
    // A batch stays well inside Firestore's 500 writes and 10 MiB.
    if (inBatch > 0 && (inBatch >= 200 || bytes + size > 6_000_000)) { await batch.commit(); batch = db.batch(); inBatch = 0; bytes = 0; }
    batch.set(to.doc(d.id), d.data());
    inBatch++;
    bytes += size;
    copied++;
  }
  if (inBatch > 0) await batch.commit();
  return copied;
}

/**
 * Takes the wallet a link gives: its months and settings become this
 * account's own (whose own wallet must be empty), its place in the family
 * becomes this account's (if it isn't in another), shares of it end, and
 * the profile leaves the account that managed it. Safe to call again if a
 * step fails: it carries on from the step it was at. The account's age is
 * recorded with its terms (users/{uid}.ageConfirmed): 'child' for a child's
 * link (its parent's consent is on the link), or 'adult' when the person
 * taking an adult's link confirmed they're 18 or over (`over18`; apps
 * before this don't send it, so it isn't required).
 */
export const handoverAccept = onCall({ timeoutSeconds: 300, memory: '512MiB' }, async request => {
  const uid = signedIn(request);
  const over18 = (request.data as { over18?: unknown } | undefined)?.over18 === true;
  const code = normalizeInviteCode((request.data as { code?: unknown } | undefined)?.code);
  if (!looksLikeInviteCode(code)) return { ok: false, message: HANDOVER_REFUSALS.malformed };
  const ref = handoverRef(code);
  const empty = await ownWalletEmpty(uid);
  const begun = await db.runTransaction(async tx => {
    const snap = await tx.get(ref);
    const invite = snap.exists ? (snap.data() as HandoverDoc) : null;
    const state = handoverState(invite, uid, now());
    if (!state.ok || !invite) return { ok: false as const, message: HANDOVER_REFUSALS[state.ok ? 'not-found' : state.reason] };
    const profile = await tx.get(db.doc(`users/${invite.from}/profiles/${invite.profile}`));
    // Taken before, and the profile already gone: only the last step was left.
    if (!profile.exists) return state.again ? { ok: true as const, invite, finished: true } : { ok: false as const, message: HANDOVER_REFUSALS['not-found'] };
    if (!state.again && !empty) return { ok: false as const, message: HANDOVER_REFUSALS['not-empty'] };
    if (!handsOver(profile.data())) return { ok: false as const, message: HANDOVER_REFUSALS['not-family'] };
    if (!state.again) tx.update(ref, { usedBy: uid, state: 'moving' });
    return { ok: true as const, invite, finished: false };
  });
  if (!begun.ok) return begun;
  const { invite } = begun;
  const at = now();
  if (invite.child || over18) await db.doc(`users/${uid}`).set({ ageConfirmed: invite.child ? 'child' : 'adult' }, { merge: true });
  if (begun.finished) {
    await ref.update({ state: 'done', doneAt: at.toISOString() });
    return { ok: true, name: invite.name, months: 0 };
  }
  const from = db.doc(`users/${invite.from}/profiles/${invite.profile}`);
  const mine = db.doc(`users/${uid}`);

  // A child's account shows its entries to nobody through Shared: anything it shared while its wallet was empty ends first.
  if (invite.child) {
    for (const d of (await db.collection('shares').where('ownerUid', '==', uid).get()).docs) {
      const share = readShare(d.data());
      if (share) await endShare(d.id, share, 'ended', at);
    }
  }

  // 1. The entries, then the settings (once: a second try leaves what this account has since changed).
  let moved = 0;
  if (!invite.copied) {
    moved = await copyCollection(from.collection('months'), mine.collection('months'));
    const walletPrefs = (await from.collection('settings').doc('preferences').get()).data() ?? {};
    const myPrefs = (await mine.collection('settings').doc('preferences').get()).data() ?? {};
    await mine.collection('settings').doc('preferences').set(takenPreferences(walletPrefs, myPrefs, invite.name, at));
    // 1.15.0: the ledger's settings move with the wallet (functions/src/handover.ts takenLedger).
    const ledger = takenLedger((await from.collection('settings').doc('ledger').get()).data());
    if (ledger) await mine.collection('settings').doc('ledger').set(ledger);
    else await mine.collection('settings').doc('ledger').delete();
    await ref.update({ copied: true });
  }

  // 2. Its place in the family: this account's, unless it's in a family already.
  const key = `${invite.from}~${invite.profile}`;
  const families = await db.collection('families').where('memberUids', 'array-contains', invite.from).get();
  const mineAlready = await db.collection('families').where('memberUids', 'array-contains', uid).get();
  for (const f of families.docs) {
    const member = await f.ref.collection('members').doc(key).get();
    if (!member.exists) continue;
    const months = await f.ref.collection('months').where('member', '==', key).get();
    const batch = db.batch();
    if (mineAlready.empty) {
      const m = member.data() as FamilyMemberDoc;
      batch.set(f.ref.collection('members').doc(uid), { name: m.name, role: 'member', share: m.share, shareFrom: m.shareFrom, ...(m.worth ? { worth: true } : {}), joinedAt: at.toISOString(), updatedAt: at.toISOString() });
      batch.update(f.ref, { memberUids: FieldValue.arrayUnion(uid), updatedAt: at.toISOString() });
      for (const r of rekeyedMonths(months.docs.map(d => ({ id: d.id, data: d.data() })), uid)) batch.set(f.ref.collection('months').doc(r.id), r.data);
    }
    batch.delete(member.ref);
    months.docs.forEach(d => batch.delete(d.ref));
    await batch.commit();
  }

  // 3. Shares of it end: the person who managed it no longer has it.
  const shares = await db.collection('shares').where('ownerUid', '==', invite.from).where('profile', '==', invite.profile).get();
  for (const d of shares.docs) {
    const share = readShare(d.data());
    if (share) await endShare(d.id, share, 'ended', at);
  }

  // 4. The profile leaves the account that managed it, wallet and all, with its other links.
  await db.recursiveDelete(from);
  const others = await db.collection('handovers').where('from', '==', invite.from).where('profile', '==', invite.profile).get();
  for (const d of others.docs) if (d.id !== code && !d.get('usedBy')) await d.ref.delete();
  await ref.update({ state: 'done', doneAt: at.toISOString() });
  logger.info('handover done', { months: moved, child: !!invite.child });
  return { ok: true, name: invite.name, months: moved };
});
