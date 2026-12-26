#!/usr/bin/env node
/**
 * The app's side of buying a plan (services/billing.ts), against stand-ins
 * for the billing plugin and the server:
 *   - which store: Google Play on Android, the App Store on iPhone, none on the web
 *   - the App Store's products become the four offers, with the free month
 *     only while StoreKit says this Apple account can still have it
 *   - the App Store account id is a UUID, the same as the server's
 *     (functions/src/apple.ts), and differs from Play's
 *   - buying on iPhone: the product, the account id, the server's check of
 *     the signed transaction, then StoreKit's transaction finished; cancelled,
 *     pending and refused purchases; a plan billed by Google Play isn't
 *     bought again on iPhone (nor an App Store plan on Android)
 *   - Restore purchases on iPhone syncs with the App Store first; the quiet
 *     check at start-up never does
 *   - Google Play keeps working as before
 *
 * Usage: node scripts/check-billing.mjs
 */
import { build } from 'esbuild'; // installed with Vite
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'wallette-billing-'));
const bundle = join(tmp, 'billing.mjs');
const stubs = {
  '@capacitor/core': 'export const Capacitor = { getPlatform: () => globalThis.__platform };',
  '@capgo/native-purchases': `export const PURCHASE_TYPE = { INAPP: 'inapp', SUBS: 'subs' };
    export const NativePurchases = new Proxy({}, { get: (_t, name) => (...args) => globalThis.__store(String(name), args[0], args[1]) });`,
  functions: 'export const callFunction = (name, data) => globalThis.__server(name, data);',
  log: 'export const log = { debug() {}, info() {}, warn() {}, error() {} };',
  externalFlow: 'export const holdLock = () => {}; export const releaseLock = () => {}; export const skipLockOnce = () => {};',
};
await build({
  entryPoints: [join(root, 'services', 'billing.ts')], outfile: bundle, bundle: true, platform: 'node', format: 'esm', logLevel: 'error',
  plugins: [{
    name: 'stand-ins',
    setup(b) {
      b.onResolve({ filter: /^@capacitor\/core$|^@capgo\/native-purchases$|\/functions$|\/log$|\/externalFlow$/ }, a => ({ path: a.path.split('/').pop() === 'core' ? '@capacitor/core' : a.path.includes('native-purchases') ? '@capgo/native-purchases' : a.path.split('/').pop(), namespace: 'stub' }));
      b.onLoad({ filter: /.*/, namespace: 'stub' }, a => ({ contents: stubs[a.path], loader: 'js' }));
    },
  }],
});
const B = await import(pathToFileURL(bundle).href);
rmSync(tmp, { recursive: true, force: true });

let failures = 0;
let checks = 0;
const eq = (label, actual, expected) => {
  checks++;
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a !== e) { failures++; console.log(`  FAIL ${label}: got ${a}, expected ${e}`); }
};

let calls = [];
let serverCalls = [];
const fakeJws = productId => `eyJhbGciOiJFUzI1NiJ9.${Buffer.from(JSON.stringify({ productId })).toString('base64url')}.c2ln`;
const appleProduct = (id, price, eligible = 2) => ({
  identifier: id, price, priceString: `₹${price}`, currencyCode: 'INR',
  introductoryPrice: { price: 0, numberOfPeriods: 1, subscriptionPeriod: { numberOfUnits: 1, unit: 2 } }, introEligibility: eligible,
});
const setup = ({ platform = 'ios', purchase = null, owned = [], server = null } = {}) => {
  calls = [];
  serverCalls = [];
  globalThis.__platform = platform;
  globalThis.__store = async (name, a) => {
    calls.push([name, a]);
    if (name === 'getProducts') {
      return { products: platform === 'ios'
        ? [appleProduct('plus_yearly', 999), appleProduct('essential_monthly', 69), appleProduct('plus_monthly', 89), appleProduct('essential_yearly', 699, 1), appleProduct('gold_monthly', 1)]
        : [] };
    }
    if (name === 'purchaseProduct') {
      if (purchase instanceof Error) throw purchase;
      return purchase ?? { transactionId: '2000000105', productIdentifier: a.productIdentifier, jwsRepresentation: fakeJws(a.productIdentifier) };
    }
    if (name === 'getPurchases') return { purchases: owned };
    if (name === 'addListener') return { remove: async () => {} };
    return undefined;
  };
  globalThis.__server = async (name, data) => {
    serverCalls.push([name, data]);
    if (server) return server(name, data);
    return { plan: 'plus', cycle: 'monthly', source: 'apple', state: 'active', expiresAt: null, trial: false, autoRenewing: true, memberSince: null, pendingChange: null, test: true };
  };
};

// ── Which store ──
for (const [platform, store] of [['android', 'play'], ['ios', 'apple'], ['web', null]]) {
  setup({ platform });
  eq(`${platform}: ${store ?? 'no store'}`, [B.billingStore(), B.billingSupported()], [store, store !== null]);
}

// ── The App Store's offers ──
setup();
const offers = await B.loadOffers();
eq('the App Store is asked for its four products', calls[0], ['getProducts', { productIdentifiers: ['essential_monthly', 'essential_yearly', 'plus_monthly', 'plus_yearly'], productType: 'subs' }]);
eq('four offers in order, others ignored', offers.map(o => `${o.plan}-${o.cycle}:${o.productId}:${o.priceString}`),
  ['essential-monthly:essential_monthly:₹69', 'essential-yearly:essential_yearly:₹699', 'plus-monthly:plus_monthly:₹89', 'plus-yearly:plus_yearly:₹999']);
eq('the free month only where StoreKit says this account can have it', offers.map(o => o.trialDays), [30, 0, 30, 30]);
// Apple's free month is a calendar month (28 to 31 days), so it isn't called 30 days.
eq('…said as the App Store counts it', offers.map(o => o.trial), ['1 month', '', '1 month', '1 month']);
const playOffer = (days, offerId) => ({
  identifier: 'essential-monthly', planIdentifier: 'essential', offerId, price: 69, priceString: '₹69.00', currencyCode: 'INR', offerToken: `t${days}`,
  introductoryPrice: days ? { price: 0, numberOfPeriods: 1, subscriptionPeriod: { numberOfUnits: days, unit: 0 } } : null,
});
eq("Google Play's is 30 days, whichever offer it lists first", [[playOffer(0), playOffer(30, 'free-month')], [playOffer(30, 'free-month'), playOffer(0)], [playOffer(0)]].map(list => B.offersOf(list).map(o => [o.trialDays, o.trial])),
  [[[30, '30 days']], [[30, '30 days']], [[0, '']]]);

// ── The account id ──
const uid = 'member-1';
const sha = createHash('sha256').update(uid).digest('hex');
const v = ((parseInt(sha[16], 16) & 3) | 8).toString(16);
const serverToken = `${sha.slice(0, 8)}-${sha.slice(8, 12)}-8${sha.slice(13, 16)}-${v}${sha.slice(17, 20)}-${sha.slice(20, 32)}`;
eq('the App Store account id is the server\'s UUID', await B.appleAccountTokenOf(uid), serverToken);
eq('Play\'s is the 64-character hash, as before', await B.accountIdOf(uid), sha);

// ── Buying on iPhone ──
{
  setup();
  const plus = offers.find(o => o.plan === 'plus' && o.cycle === 'monthly');
  const r = await B.buy(plus, uid, null);
  eq('a purchase: done, with the server\'s plan', [r.kind, r.entitlement?.source], ['done', 'apple']);
  eq('…bought as the product, for this account, finished by the app', calls.find(c => c[0] === 'purchaseProduct')?.[1],
    { productIdentifier: 'plus_monthly', productType: 'subs', appAccountToken: serverToken, autoAcknowledgePurchases: false });
  eq('…the signed transaction checked by the server', serverCalls, [['verifyApplePurchase', { signedTransactions: [fakeJws('plus_monthly')] }]]);
  eq('…then StoreKit\'s transaction finished', calls.filter(c => c[0] === 'finishTransaction'), [['finishTransaction', { transactionId: '2000000105' }]]);
}
{
  setup({ purchase: new Error('User cancelled') });
  eq('closing Apple\'s sheet: cancelled, nothing checked', [(await B.buy(offers[0], uid, null)).kind, serverCalls.length], ['cancelled', 0]);
  setup({ purchase: new Error('Transaction pending') });
  eq('Ask to Buy or a slow payment: pending', (await B.buy(offers[0], uid, null)).kind, 'pending');
  setup({ purchase: new Error('Unknown error') });
  eq('Apple failing: nothing was charged', (await B.buy(offers[0], uid, null)).kind, 'failed');
  setup({ server: () => { throw Object.assign(new Error('belongs to another'), { code: 'functions/permission-denied' }); } });
  const other = await B.buy(offers[0], uid, null);
  eq('bought for another Wall·ette account', [other.kind, calls.some(c => c[0] === 'finishTransaction')], ['other-account', false]);
  setup({ server: () => { throw Object.assign(new Error('unavailable'), { code: 'functions/unavailable' }); } });
  const later = await B.buy(offers[0], uid, null);
  eq('the server unreachable: kept unfinished for Restore', [later.kind, calls.some(c => c[0] === 'finishTransaction')], ['unverified', false]);
}
{
  const playPlan = { plan: 'plus', cycle: 'monthly', source: 'play', state: 'active', expiresAt: null, trial: false, autoRenewing: true, memberSince: '2026-01-10', pendingChange: null, test: false };
  setup();
  const r = await B.buy(offers[0], uid, playPlan);
  eq('a Google Play plan isn\'t bought again on iPhone', [r.kind, r.store, calls.length], ['other-store', 'play', 0]);
  setup({ platform: 'android' });
  const r2 = await B.buy({ ...offers[0], productId: 'essential', basePlanId: 'essential-monthly' }, uid, { ...playPlan, source: 'apple' });
  eq('…nor an App Store plan on Android', [r2.kind, r2.store], ['other-store', 'apple']);
  setup();
  const gift = await B.buy(offers[0], uid, { ...playPlan, source: 'gift', cycle: null });
  eq('a gift doesn\'t stop buying a plan', gift.kind, 'done');
  // Plus for joining early, over an Essential plan that Google Play goes on billing.
  const over = { ...playPlan, source: 'early', cycle: null, autoRenewing: false, next: [], billed: { ...playPlan, plan: 'essential' } };
  setup();
  const r3 = await B.buy(offers[0], uid, over);
  eq('nor is one under a plan they were given: not a second subscription', [r3.kind, r3.store, calls.length], ['other-store', 'play', 0]);
  setup({ platform: 'android', owned: [{ purchaseToken: 'token-of-essential', productIdentifier: 'essential' }], purchase: { purchaseToken: 'token-of-plus', productIdentifier: 'plus' } });
  const r4 = await B.buy({ plan: 'plus', cycle: 'monthly', productId: 'plus', basePlanId: 'plus-monthly', offerToken: 'free-month', baseOfferToken: 'base' }, uid, over);
  const sheet = calls.find(c => c[0] === 'purchaseProduct')?.[1];
  eq('…on Android it\'s that subscription that changes', [r4.kind, sheet?.oldPurchaseToken, sheet?.replacementMode, sheet?.offerToken], ['done', 'token-of-essential', 'CHARGE_PRORATED_PRICE', 'base']);
}

// ── Restoring on iPhone ──
{
  setup({ owned: [
    { productIdentifier: 'plus_yearly', transactionId: '2000000099', jwsRepresentation: fakeJws('plus_yearly') },
    { productIdentifier: 'some_other_app_thing', transactionId: '1', jwsRepresentation: fakeJws('x') },
  ] });
  const e = await B.restore({ ask: true });
  eq('Restore purchases: syncs with the App Store first, then sends ours', [calls[0][0], calls[1][0], serverCalls], ['restorePurchases', 'getPurchases', [['verifyApplePurchase', { signedTransactions: [fakeJws('plus_yearly')] }]]]);
  eq('…and finishes them once checked', [e.plan, calls.filter(c => c[0] === 'finishTransaction').map(c => c[1].transactionId)], ['plus', ['2000000099']]);
  setup({ owned: [{ productIdentifier: 'plus_yearly', transactionId: '2000000099', jwsRepresentation: fakeJws('plus_yearly') }] });
  await B.restore();
  eq('the quiet check never asks Apple to sign in', calls.some(c => c[0] === 'restorePurchases'), false);
  setup();
  eq('nothing on this Apple account: no plan, no call', [await B.restore(), serverCalls.length], [null, 0]);
}

// ── StoreKit updates (renewals, purchases outside the app) ──
{
  setup();
  let listener = null;
  globalThis.__store = async (name, a, b) => { calls.push([name, a]); if (name === 'addListener') { listener = b; return { remove: async () => {} }; } return undefined; };
  let signedIn = false;
  const stop = await B.followStoreUpdates(() => signedIn);
  listener({ productIdentifier: 'plus_monthly', transactionId: '2000000200', jwsRepresentation: fakeJws('plus_monthly') });
  eq('an update before sign-in waits, unfinished', [serverCalls.length, calls.some(c => c[0] === 'finishTransaction')], [0, false]);
  signedIn = true;
  listener({ productIdentifier: 'plus_monthly', transactionId: '2000000201', jwsRepresentation: fakeJws('plus_monthly') });
  await new Promise(r => setTimeout(r, 20));
  eq('…after it, checked by the server and finished', [serverCalls.length, calls.filter(c => c[0] === 'finishTransaction').map(c => c[1].transactionId)], [1, ['2000000201']]);
  stop();
  setup({ platform: 'android' });
  await B.followStoreUpdates(() => true);
  eq('Android doesn\'t listen (Play\'s updates reach the server)', calls.length, 0);
}

// ── Google Play, as before ──
{
  setup({ platform: 'android', owned: [{ productIdentifier: 'plus', purchaseToken: 'tok-1' }] });
  globalThis.__server = async (name, data) => { serverCalls.push([name, data]); return { plan: 'plus', source: 'play' }; };
  const e = await B.restore({ ask: true });
  eq('Play restore: tokens to verifyPlayPurchase, no App Store sync', [serverCalls, calls.some(c => c[0] === 'restorePurchases'), e.plan], [[['verifyPlayPurchase', { purchaseToken: 'tok-1', productId: 'plus' }]], false, 'plus']);
}

console.log(failures ? `\n${failures} of ${checks} billing checks failed` : `\nAll ${checks} billing checks passed`);
process.exit(failures ? 1 : 0);
