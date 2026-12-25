/**
 * Essential and Plus through the phone's store, checked by Wall-ette's
 * server (functions/src/index.ts, docs/PLAN_1.6.0.md): Google Play on
 * Android, and from 1.15.1 the App Store on iPhone (StoreKit 2).
 *
 * The app never decides on its own that someone has a plan: every purchase
 * goes to the server (verifyPlayPurchase, verifyApplePurchase), which checks
 * it with the store or its signature and writes entitlements/{uid}.
 * services/plan.ts reads that.
 *
 * Moving between plans: on Play the subscription is replaced in place, with
 * the replacement mode planRules.ts changeOf gives (up now, down at
 * renewal). On the App Store the four products are one subscription group,
 * ranked so Apple does the same when the new product is bought.
 *
 * A plan is changed or cancelled where it's billed: a Play plan in Google
 * Play, an App Store plan in the iPhone's Settings. A member whose plan is
 * billed by the other store can't start a second one here.
 */
import { Capacitor } from '@capacitor/core';
import { NativePurchases, PURCHASE_TYPE } from '@capgo/native-purchases';
import { callFunction } from './functions';
import { log } from '../utils/log';
import { holdLock, releaseLock, skipLockOnce } from '../utils/externalFlow';
import {
  APPLE_PRODUCTS, changeOf, FIRST_YEAR_OFFER, FREE_MONTH_FIRST_YEAR_OFFER, FREE_MONTH_OFFER, PLAY_PRODUCTS, planOfAppleProduct, planOfBasePlan, storeOf,
  type Cycle, type Entitlement, type PlanId, type Store,
} from './planRules';

/** The store this build buys through: Google Play on Android, the App Store on iPhone; none on the web. */
export function billingStore(): Store | null {
  const p = Capacitor.getPlatform();
  return p === 'android' ? 'play' : p === 'ios' ? 'apple' : null;
}
/** Plans can be bought here. The web app says where to choose one instead. */
export const billingSupported = (): boolean => billingStore() !== null;

const hex = (bytes: ArrayBuffer): string => [...new Uint8Array(bytes)].map(b => b.toString(16).padStart(2, '0')).join('');
const sha256 = async (text: string): Promise<string> => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));

/**
 * SHA-256 of the uid, in hex: the account id given to Play with a purchase
 * (`appAccountToken`). The server computes the same to check that a
 * purchase was made for this member (functions/src/entitlement.ts accountIdOf).
 */
export const accountIdOf = (uid: string): Promise<string> => sha256(uid);

/**
 * The account id given to the App Store, which must be a UUID: the first 128
 * bits of the uid's SHA-256 as a version 8 UUID (functions/src/apple.ts
 * appleAccountTokenOf computes the same).
 */
export async function appleAccountTokenOf(uid: string): Promise<string> {
  const h = await sha256(uid);
  const variant = ((parseInt(h[16], 16) & 0x3) | 0x8).toString(16);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-8${h.slice(13, 16)}-${variant}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/** A product as the billing plugin reports it (@capgo/native-purchases Product). */
export interface StoreOffer {
  /** Play: the base plan id. App Store: the product id. */
  identifier: string;
  /** Play: the subscription's product id. */
  planIdentifier?: string;
  offerToken?: string;
  offerId?: string | null;
  price: number;
  priceString: string;
  currencyCode: string;
  /** How an offer begins: its first step only, even when it has more. */
  introductoryPrice: {
    price: number;
    priceString?: string;
    numberOfPeriods: number;
    subscriptionPeriod: { numberOfUnits: number; unit: number };
  } | null;
  /** App Store: 2 when this Apple account can still have the free month, 1 when not, 0 unknown. */
  introEligibility?: number;
}

/** One plan and period as the store offers it to this person. */
export interface Offer {
  plan: PlanId;
  cycle: Cycle;
  /** What to buy: Play's subscription ('plus') or the App Store's product ('plus_monthly'). */
  productId: string;
  /** Play: the base plan. */
  basePlanId?: string;
  /** Play: the offer to buy, the free month when Play still offers it to this person. */
  offerToken?: string;
  /** Play: the same without the free month, for changing an existing subscription. */
  baseOfferToken?: string;
  price: number;
  priceString: string;
  currencyCode: string;
  /** What it costs after so many months at `price`, when the store sells it in two steps; null for one price. */
  later: { price: number; priceString: string; months: number } | null;
  /** Free days this buyer can still get; 0 when the store offers none. */
  trialDays: number;
  /** The same, as the store counts it: "30 days" on Google Play, "1 month" on the App Store, whose month follows the calendar; '' for none. */
  trial: string;
}

const DAYS_PER_UNIT = [1, 7, 30, 365];

/** Free days in an offer's first phase; 0 if it isn't free. */
export function trialDaysOf(o: StoreOffer): number {
  const intro = o.introductoryPrice;
  if (!intro || intro.price !== 0) return 0;
  const { numberOfUnits, unit } = intro.subscriptionPeriod;
  return numberOfUnits * (DAYS_PER_UNIT[unit] ?? 0) * Math.max(1, intro.numberOfPeriods || 1);
}

const UNITS = ['day', 'week', 'month', 'year'];

/** An offer's free time in the store's own units; '' if it isn't free. */
function trialOf(o: StoreOffer): string {
  const intro = o.introductoryPrice;
  if (!intro || trialDaysOf(o) === 0) return '';
  const n = intro.subscriptionPeriod.numberOfUnits * Math.max(1, intro.numberOfPeriods || 1);
  return `${n} ${UNITS[intro.subscriptionPeriod.unit]}${n === 1 ? '' : 's'}`;
}

const ORDER = (x: Offer) => (x.plan === 'essential' ? 0 : 2) + (x.cycle === 'monthly' ? 0 : 1);

/** A lower price for some months, at the start of an offer; null when it begins free or at the full price. */
const stepOf = (o: StoreOffer | undefined) => (o?.offerId && o.introductoryPrice && o.introductoryPrice.price > 0 ? o.introductoryPrice : null);

/**
 * Google Play: one offer per plan and period. Play lists the free-month
 * offers only to people who can still have them, so one wins when present:
 * the one with the first-year price after it, when that's on sale.
 *
 * Play's plugin says only how an offer begins. For the free month with the
 * first-year price after it, the price and its months are read from the
 * first-year offer beside it; without that one, the full price is said.
 */
export function offersOf(store: StoreOffer[]): Offer[] {
  const plans = new Map<string, { plan: PlanId; cycle: Cycle; sold: StoreOffer[] }>();
  for (const o of store) {
    const pp = planOfBasePlan(o.identifier);
    if (!pp || (o.planIdentifier !== undefined && o.planIdentifier !== PLAY_PRODUCTS[pp.plan])) continue;
    const have = plans.get(o.identifier);
    if (have) have.sold.push(o);
    else plans.set(o.identifier, { ...pp, sold: [o] });
  }
  const out = [...plans.values()].map(({ plan, cycle, sold }): Offer => {
    const base = sold.find(o => !o.offerId) ?? sold.find(o => trialDaysOf(o) === 0 && !stepOf(o));
    const firstYear = sold.find(o => o.offerId === FIRST_YEAR_OFFER && stepOf(o));
    const free = sold.filter(o => trialDaysOf(o) > 0);
    const chosen = (firstYear && free.find(o => o.offerId === FREE_MONTH_FIRST_YEAR_OFFER))
      ?? free.find(o => o.offerId === FREE_MONTH_OFFER) ?? free[0] ?? firstYear ?? base ?? sold[0];
    const full = base ?? chosen;
    const step = chosen === firstYear || chosen.offerId === FREE_MONTH_FIRST_YEAR_OFFER ? stepOf(firstYear) : null;
    return {
      plan, cycle, productId: PLAY_PRODUCTS[plan], basePlanId: chosen.identifier, currencyCode: full.currencyCode,
      price: step ? step.price : full.price,
      priceString: step?.priceString ?? full.priceString,
      later: step ? { price: full.price, priceString: full.priceString, months: step.numberOfPeriods } : null,
      offerToken: chosen.offerToken,
      baseOfferToken: (firstYear ?? base)?.offerToken,
      trialDays: trialDaysOf(chosen),
      trial: trialOf(chosen),
    };
  });
  return out.sort((a, b) => ORDER(a) - ORDER(b));
}

/**
 * The App Store: one product per plan and period. The free month shows only
 * when StoreKit says this Apple account can still have it (Apple allows one
 * introductory offer per subscription group).
 */
export function appleOffersOf(store: StoreOffer[]): Offer[] {
  const out: Offer[] = [];
  for (const o of store) {
    const pp = planOfAppleProduct(o.identifier);
    if (!pp || out.some(x => x.plan === pp.plan && x.cycle === pp.cycle)) continue;
    out.push({
      ...pp, productId: o.identifier, price: o.price, priceString: o.priceString, currencyCode: o.currencyCode, later: null,
      ...(o.introEligibility === 2 ? { trialDays: trialDaysOf(o), trial: trialOf(o) } : { trialDays: 0, trial: '' }),
    });
  }
  return out.sort((a, b) => ORDER(a) - ORDER(b));
}

const APPLE_IDS = (['essential', 'plus'] as const).flatMap(p => [APPLE_PRODUCTS[p].monthly, APPLE_PRODUCTS[p].yearly]);
const isApplePurchase = (id: string | undefined): boolean => planOfAppleProduct(id) !== null;
const isPlayPurchase = (id: string | undefined): boolean => id === PLAY_PRODUCTS.essential || id === PLAY_PRODUCTS.plus;

/** The plans and periods this phone's store offers this person. */
export async function loadOffers(): Promise<Offer[]> {
  if (billingStore() === 'apple') {
    const { products } = await NativePurchases.getProducts({ productIdentifiers: APPLE_IDS, productType: PURCHASE_TYPE.SUBS });
    return appleOffersOf(products as unknown as StoreOffer[]);
  }
  const { products } = await NativePurchases.getProducts({
    productIdentifiers: [PLAY_PRODUCTS.essential, PLAY_PRODUCTS.plus],
    productType: PURCHASE_TYPE.SUBS,
  });
  return offersOf(products as unknown as StoreOffer[]);
}

export type BuyResult =
  | { kind: 'done'; entitlement: Entitlement }
  /** Closed the store's sheet. */
  | { kind: 'cancelled' }
  /** The store is waiting for the payment (some payment methods, or a parent's approval). */
  | { kind: 'pending' }
  /** The store took the purchase but the server couldn't check it yet; Restore purchases retries. */
  | { kind: 'unverified'; message: string }
  /** The Play subscription isn't on this phone's Google account: change it in Google Play. */
  | { kind: 'elsewhere' }
  /** The plan is billed by the other store: change it there. */
  | { kind: 'other-store'; store: Store }
  /** The store's subscription was bought for another Wall-ette account. */
  | { kind: 'other-account' }
  /** The store didn't complete a purchase: nothing was charged. */
  | { kind: 'failed'; message: string };

const codeOf = (e: unknown): string => (typeof e === 'object' && e && 'code' in e ? String((e as { code: unknown }).code) : '');
const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));
const refusedAsOthers = (e: unknown): boolean => /permission-denied/.test(codeOf(e));

/** The server's word on a Play purchase token. */
const verifyPlay = (purchaseToken: string, productId: string): Promise<Entitlement> =>
  callFunction<Entitlement>('verifyPlayPurchase', { purchaseToken, productId });

/** The server's word on transactions StoreKit signed. */
const verifyApple = (signedTransactions: string[]): Promise<Entitlement> =>
  callFunction<Entitlement>('verifyApplePurchase', { signedTransactions });

/** Tells StoreKit the purchase is delivered, so it stops offering it again. */
async function finishApple(transactionId: string | undefined): Promise<void> {
  if (!transactionId) return;
  try {
    await NativePurchases.finishTransaction({ transactionId });
  } catch (e) {
    log.debug('An App Store transaction was not finished', e);
  }
}

/** This phone's current Play subscription to a plan, if any. */
async function currentPlayPurchase(): Promise<{ token: string; product: string } | null> {
  const { purchases } = await NativePurchases.getPurchases({ productType: PURCHASE_TYPE.SUBS, onlyCurrentEntitlements: true });
  const ours = purchases.find(p => p.purchaseToken && isPlayPurchase(p.productIdentifier));
  return ours?.purchaseToken ? { token: ours.purchaseToken, product: ours.productIdentifier } : null;
}

/**
 * The store's purchase sheet, then the server's check. With a plan billed by
 * this store, the subscription changes in place; with one billed by the
 * other store, nothing is bought here.
 */
export async function buy(offer: Offer, uid: string, current: Entitlement | null): Promise<BuyResult> {
  const store = billingStore();
  if (!store) return { kind: 'failed', message: 'Plans are chosen in the Wall·ette app.' };
  const billedBy = storeOf(current);
  if (billedBy && billedBy !== store) return { kind: 'other-store', store: billedBy };
  return store === 'apple' ? buyApple(offer, uid) : buyPlay(offer, uid, current);
}

/**
 * The App Store. Buying another product of the group while subscribed is a
 * change: Apple moves the subscription up (or to yearly) now, refunding the
 * unused part, and down at the next renewal.
 */
async function buyApple(offer: Offer, uid: string): Promise<BuyResult> {
  let transaction: Awaited<ReturnType<typeof NativePurchases.purchaseProduct>>;
  holdLock();
  try {
    transaction = await NativePurchases.purchaseProduct({
      productIdentifier: offer.productId,
      productType: PURCHASE_TYPE.SUBS,
      appAccountToken: await appleAccountTokenOf(uid),
      // Finished once the server has checked it.
      autoAcknowledgePurchases: false,
    });
  } catch (e) {
    const m = messageOf(e);
    if (/cancel/i.test(m)) return { kind: 'cancelled' };
    if (/pending/i.test(m)) return { kind: 'pending' };
    log.warn('Plan purchase failed', e);
    return { kind: 'failed', message: m };
  } finally {
    releaseLock();
  }
  if (!transaction.jwsRepresentation) return { kind: 'failed', message: 'The App Store returned no purchase.' };
  try {
    const entitlement = await verifyApple([transaction.jwsRepresentation]);
    await finishApple(transaction.transactionId);
    return { kind: 'done', entitlement };
  } catch (e) {
    if (refusedAsOthers(e)) return { kind: 'other-account' };
    // Bought but not yet checked: Restore purchases (or the next start) checks
    // it again; the transaction stays unfinished until then.
    log.warn('Plan purchase not verified yet', e);
    return { kind: 'unverified', message: messageOf(e) };
  }
}

/**
 * Google's purchase sheet, then the server's check. With a Play plan
 * already, the subscription is replaced in place: Plus now with the
 * difference charged, yearly now, or a move down at the next renewal.
 */
async function buyPlay(offer: Offer, uid: string, current: Entitlement | null): Promise<BuyResult> {
  const product = PLAY_PRODUCTS[offer.plan];
  const changing = current?.plan && current.source === 'play' && current.cycle;
  let replace: { oldPurchaseToken: string; oldProductIdentifier: string; replacementMode: NonNullable<ReturnType<typeof changeOf>['replacement']> } | null = null;
  if (changing) {
    const change = changeOf({ plan: current.plan!, cycle: current.cycle! }, offer);
    if (!change.replacement) return { kind: 'failed', message: 'That\'s the plan you have.' };
    const old = await currentPlayPurchase().catch(() => null);
    if (!old) return { kind: 'elsewhere' };
    replace = { oldPurchaseToken: old.token, oldProductIdentifier: old.product, replacementMode: change.replacement };
  }
  let token: string | undefined;
  let bought = product;
  holdLock();
  try {
    const transaction = await NativePurchases.purchaseProduct({
      productIdentifier: product,
      planIdentifier: offer.basePlanId,
      // A change never gets the free month: it's for new members.
      offerToken: replace ? offer.baseOfferToken : offer.offerToken,
      productType: PURCHASE_TYPE.SUBS,
      appAccountToken: await accountIdOf(uid),
      // The server acknowledges once it has checked the purchase.
      autoAcknowledgePurchases: false,
      ...(replace ?? {}),
    });
    token = transaction.purchaseToken;
    bought = transaction.productIdentifier || product;
  } catch (e) {
    const code = codeOf(e);
    if (code === 'USER_CANCELED') return { kind: 'cancelled' };
    if (code === 'ITEM_ALREADY_OWNED') {
      const restored = await restore();
      return restored ? { kind: 'done', entitlement: restored } : { kind: 'failed', message: messageOf(e) };
    }
    if (/pending/i.test(messageOf(e))) return { kind: 'pending' };
    log.warn('Plan purchase failed', e);
    return { kind: 'failed', message: messageOf(e) };
  } finally {
    releaseLock();
  }
  if (!token) return { kind: 'failed', message: 'Google Play returned no purchase.' };
  try {
    return { kind: 'done', entitlement: await verifyPlay(token, bought) };
  } catch (e) {
    if (refusedAsOthers(e)) return { kind: 'other-account' };
    // Bought but not yet checked: Restore purchases (or the next start) checks
    // it again. Play refunds it if it's still unacknowledged after 3 days.
    log.warn('Plan purchase not verified yet', e);
    return { kind: 'unverified', message: messageOf(e) };
  }
}

/**
 * Sends this phone's current subscriptions to the server and returns the
 * best plan found, or null when there's none. `ask` (the Restore purchases
 * button) first has the App Store sync with Apple, which may ask for the
 * Apple Account's password; the quiet check at start-up never does.
 */
export async function restore(options: { ask?: boolean } = {}): Promise<Entitlement | null> {
  const store = billingStore();
  if (store === 'apple') return restoreApple(options.ask === true);
  if (store !== 'play') return null;
  const { purchases } = await NativePurchases.getPurchases({ productType: PURCHASE_TYPE.SUBS, onlyCurrentEntitlements: true });
  let best: Entitlement | null = null;
  for (const p of purchases) {
    if (!p.purchaseToken || !isPlayPurchase(p.productIdentifier)) continue;
    try {
      const e = await verifyPlay(p.purchaseToken, p.productIdentifier);
      if (!best || (e.plan === 'plus' && best.plan !== 'plus') || (e.plan && !best.plan)) best = e;
    } catch (e) {
      log.warn('A Play purchase could not be checked', e);
    }
  }
  return best;
}

async function restoreApple(ask: boolean): Promise<Entitlement | null> {
  if (ask) await NativePurchases.restorePurchases();
  const { purchases } = await NativePurchases.getPurchases({ productType: PURCHASE_TYPE.SUBS, onlyCurrentEntitlements: true });
  const ours = purchases.filter(p => p.jwsRepresentation && isApplePurchase(p.productIdentifier));
  if (!ours.length) return null;
  const entitlement = await verifyApple(ours.map(p => p.jwsRepresentation as string));
  for (const p of ours) await finishApple(p.transactionId);
  return entitlement;
}

/**
 * iPhone: a renewal, a change or a purchase made outside the app (Settings,
 * an offer code, a parent's approval) reaches the app as a StoreKit update:
 * sent to the server, then finished. Before anyone is signed in it stays
 * unfinished, and StoreKit offers it again at the next start.
 */
export async function followStoreUpdates(signedIn: () => boolean): Promise<() => void> {
  if (billingStore() !== 'apple') return () => {};
  const handle = await NativePurchases.addListener('transactionUpdated', t => {
    if (!signedIn() || !t.jwsRepresentation || !isApplePurchase(t.productIdentifier)) return;
    verifyApple([t.jwsRepresentation])
      .then(() => finishApple(t.transactionId))
      .catch(e => log.debug('An App Store update was not checked yet', e));
  });
  return () => { void handle.remove(); };
}

/** Asks the server to read the subscription from its store again (its end date has passed). */
export const refresh = (): Promise<Entitlement | null> => callFunction<Entitlement | null>('refreshPlan');

/** The store's own page for changing or cancelling: Google Play's, or the iPhone's Subscriptions. */
export async function manageSubscription(): Promise<void> {
  skipLockOnce();
  try {
    await NativePurchases.manageSubscriptions();
  } catch (e) {
    log.warn('Could not open the store\'s subscriptions', e);
  }
}
