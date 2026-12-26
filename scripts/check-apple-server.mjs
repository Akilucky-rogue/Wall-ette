#!/usr/bin/env node
/**
 * App Store subscriptions on the server (functions/src/apple.ts,
 * appleVerify.ts, grants.ts), without Apple or Firestore:
 *   - a transaction and renewal info become an `apple` grant: which plan and
 *     period, open or not (paid up, cancelled, grace, billing retry,
 *     refunded, ended), the free month, a move down waiting for renewal, a
 *     test purchase, and the membership's start through renewals but not
 *     restarts
 *   - ownership: bought with this member's account id, with another's,
 *     without one; the account id is a UUID, as StoreKit requires
 *   - which transaction and renewal info win when they arrive out of order
 *   - grants: an App Store plan counts as paid for referrals and the
 *     membership's start, and a referral month goes to the App Store
 *   - signatures, with a made-up certificate chain shaped like Apple's
 *     (made here each run; trusted only by this check): a good one passes;
 *     another app's, a changed payload, an unknown root and a Production
 *     payload before config/apple names the app are refused; a notification's
 *     transaction and renewal info are checked too
 *
 * Usage: node scripts/check-apple-server.mjs (after npm --prefix functions install)
 */
import { build } from 'esbuild'; // installed with Vite
import { createRequire } from 'node:module';
import { createPrivateKey, sign as signWith } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const functionsDir = join(root, 'functions');
// Built inside functions/ so Apple's library resolves from functions/node_modules.
const tmp = mkdtempSync(join(functionsDir, '.check-apple-'));
const entry = join(tmp, 'entry.ts');
const src = f => JSON.stringify(join(functionsDir, 'src', f));
writeFileSync(entry, [
  `export * from ${src('apple.ts')};`,
  `export * from ${src('appleVerify.ts')};`,
  `export * from ${src('grants.ts')};`,
  `export { addMonths, APPLE_PRODUCTS, planOfAppleProduct } from ${src('plans.ts')};`,
].join('\n'));
const bundle = join(tmp, 'server.mjs');
let S;
try {
  await build({
    entryPoints: [entry], outfile: bundle, bundle: true, platform: 'node', format: 'esm', logLevel: 'error',
    external: ['@apple/app-store-server-library'], resolveExtensions: ['.ts', '.js'],
    plugins: [{ name: 'js-to-ts', setup(b) { b.onResolve({ filter: /^\.\/.*\.js$/ }, a => ({ path: join(a.resolveDir, a.path.replace(/\.js$/, '.ts')) })); } }],
  });
  S = await import(pathToFileURL(bundle).href);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
const requireFn = createRequire(join(functionsDir, 'package.json'));
const { KEYUTIL, KJUR } = requireFn('jsrsasign'); // comes with Apple's library

let failures = 0;
let checks = 0;
const eq = (label, actual, expected) => {
  checks++;
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a !== e) { failures++; console.log(`  FAIL ${label}: got ${a}, expected ${e}`); }
};
const ms = s => Date.parse(`${s}T12:00:00Z`);
const at = s => new Date(ms(s));
const iso = s => at(s).toISOString();

// ── Products and the account id ──
eq('four products, one per plan and period', S.APPLE_PRODUCTS, { essential: { monthly: 'essential_monthly', yearly: 'essential_yearly' }, plus: { monthly: 'plus_monthly', yearly: 'plus_yearly' } });
eq('product ids name their plan and period', ['plus_yearly', 'essential_monthly', 'plus-monthly', 'gold_monthly', null].map(S.planOfAppleProduct),
  [{ plan: 'plus', cycle: 'yearly' }, { plan: 'essential', cycle: 'monthly' }, null, null, null]);
const token = S.appleAccountTokenOf('member-1');
eq('the account id is a UUID (StoreKit refuses anything else)', /^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(token), true);
eq('…the same each time, different per member', [S.appleAccountTokenOf('member-1') === token, S.appleAccountTokenOf('member-2') === token], [true, false]);

// ── Transaction → grant ──
const tx = (over = {}) => ({
  originalTransactionId: '2000000100', transactionId: '2000000105', bundleId: 'com.wallette.app', productId: 'plus_monthly',
  purchaseDate: ms('2026-11-10'), originalPurchaseDate: ms('2026-01-10'), expiresDate: ms('2026-12-10'),
  appAccountToken: token, type: 'Auto-Renewable Subscription', inAppOwnershipType: 'PURCHASED',
  environment: 'Production', transactionReason: 'RENEWAL', signedDate: ms('2026-11-10'), ...over,
});
const renewal = (over = {}) => ({
  originalTransactionId: '2000000100', productId: 'plus_monthly', autoRenewProductId: 'plus_monthly', autoRenewStatus: 1,
  isInBillingRetryPeriod: false, recentSubscriptionStartDate: ms('2026-01-10'), signedDate: ms('2026-11-12'), environment: 'Production', ...over,
});
{
  const now = at('2026-11-28');
  const g = S.appleGrantOf(tx(), renewal(), now);
  eq('a paid-up renewing subscription', [g.source, g.plan, g.cycle, g.open, g.state, g.expiresAt, g.autoRenewing, g.trial, g.test], ['apple', 'plus', 'monthly', true, 'active', iso('2026-12-10'), true, false, false]);
  eq('…its membership starts with the run of paid service', g.startedAt, iso('2026-01-10'));
  eq('…and its first paid month is seen now', g.firstPaidAt, now.toISOString());
  eq('without renewal info yet (a fresh purchase): renewing', S.appleGrantOf(tx(), null, now).state, 'active');
  const cancelled = S.appleGrantOf(tx(), renewal({ autoRenewStatus: 0 }), now);
  eq('renewal turned off: open to the end of what was paid', [cancelled.open, cancelled.state, cancelled.autoRenewing], [true, 'canceled', false]);
  eq('renewal info older than the transaction says nothing about it', S.appleGrantOf(tx(), renewal({ autoRenewStatus: 0, signedDate: ms('2026-11-01') }), now).state, 'active');
  eq('renewal info for another subscription is ignored', S.appleGrantOf(tx(), renewal({ originalTransactionId: '9', autoRenewStatus: 0 }), now).state, 'active');
  const late = at('2026-12-12');
  const grace = S.appleGrantOf(tx(), renewal({ isInBillingRetryPeriod: true, gracePeriodExpiresDate: ms('2026-12-26'), signedDate: ms('2026-12-10') }), late);
  eq('a failed payment in the grace period: still open, to the grace end', [grace.open, grace.state, grace.expiresAt], [true, 'grace', iso('2026-12-26')]);
  const retry = S.appleGrantOf(tx(), renewal({ isInBillingRetryPeriod: true, signedDate: ms('2026-12-10') }), late);
  eq('billing retry without grace: closed, on hold', [retry.open, retry.state], [false, 'on-hold']);
  eq('past its end: expired', [S.appleGrantOf(tx(), renewal({ autoRenewStatus: 0 }), late).open, S.appleGrantOf(tx(), renewal({ autoRenewStatus: 0 }), late).state], [false, 'expired']);
  const refunded = S.appleGrantOf(tx({ revocationDate: ms('2026-11-20') }), renewal(), now);
  eq('refunded: closed at once', [refunded.open, refunded.state], [false, 'expired']);
  const trial = S.appleGrantOf(tx({ offerType: 1, offerDiscountType: 'FREE_TRIAL', transactionReason: 'PURCHASE', purchaseDate: ms('2026-11-20'), originalPurchaseDate: ms('2026-11-20') }), null, now);
  eq('the free month: open, a trial, not a paid month yet', [trial.open, trial.trial, trial.firstPaidAt, trial.startedAt], [true, true, null, iso('2026-11-20')]);
  const down = S.appleGrantOf(tx(), renewal({ autoRenewProductId: 'essential_yearly' }), now);
  eq('a move down waits for the renewal', down.pendingChange, { plan: 'essential', cycle: 'yearly' });
  eq('a sandbox purchase (TestFlight, App Review) is a test', S.appleGrantOf(tx({ environment: 'Sandbox' }), null, now).test, true);
  eq('not Essential or Plus: no grant', S.appleGrantOf(tx({ productId: 'something_else' }), null, now), null);

  const before = { ...g, startedAt: iso('2025-06-01'), firstPaidAt: iso('2025-06-01'), originalTransactionId: '2000000100' };
  const renewed = S.appleGrantOf(tx({ purchaseDate: ms('2026-12-10'), expiresDate: ms('2027-01-10') }), null, at('2026-12-11'), S.appleMembershipOf(before, tx({ purchaseDate: ms('2026-12-10') })));
  eq('a renewal keeps the membership\'s start and first paid day', [renewed.startedAt, renewed.firstPaidAt], [iso('2025-06-01'), iso('2025-06-01')]);
  const ended = { ...before, open: false, state: 'expired', expiresAt: iso('2026-08-01') };
  const back = tx({ transactionReason: 'PURCHASE', purchaseDate: ms('2026-11-25'), expiresDate: ms('2026-12-25') });
  eq('a restart after the plan ended starts again', S.appleMembershipOf(ended, back), { kind: 'restart' });
  const restarted = S.appleGrantOf(back, renewal({ recentSubscriptionStartDate: ms('2025-06-01'), signedDate: ms('2026-11-25') }), now, S.appleMembershipOf(ended, back));
  eq('…from the day it restarted, even if Apple counts a short lapse as one run', [restarted.startedAt, restarted.firstPaidAt], [iso('2026-11-25'), now.toISOString()]);
  eq('another Apple subscription is a new membership', S.appleMembershipOf({ ...before, originalTransactionId: '777' }, tx()), { kind: 'new' });
}

// ── Ownership ──
eq('bought with this member\'s account id', S.appleOwnership(tx(), 'member-1', null), 'ok');
eq('…even if another account claimed the subscription before', S.appleOwnership(tx(), 'member-1', 'member-2'), 'ok');
eq('…the account id in capitals (as StoreKit prints it)', S.appleOwnership(tx({ appAccountToken: token.toUpperCase() }), 'member-1', null), 'ok');
eq('bought with another member\'s account id', S.appleOwnership(tx(), 'member-2', null), 'other-account');
eq('bought without one: first to claim it', [S.appleOwnership(tx({ appAccountToken: undefined }), 'member-2', null), S.appleOwnership(tx({ appAccountToken: undefined }), 'member-2', 'member-1')], ['ok', 'other-user']);
eq('ours: Essential and Plus bought by this Apple account', [S.isOurSubscription(tx()), S.isOurSubscription(tx({ inAppOwnershipType: 'FAMILY_SHARED' })), S.isOurSubscription(tx({ productId: 'x' })), S.isOurSubscription(tx({ originalTransactionId: '' }))], [true, false, false, false]);

// ── Out of order ──
const keptTx = tx();
eq('a later purchase replaces the one kept', S.newerTransaction(keptTx, tx({ transactionId: '2000000106', purchaseDate: ms('2026-12-10') })), true);
eq('an earlier one never does', S.newerTransaction(keptTx, tx({ transactionId: '2000000104', purchaseDate: ms('2026-10-10') })), false);
eq('the same transaction read again (a refund since) does', S.newerTransaction(keptTx, tx({ revocationDate: ms('2026-11-20'), signedDate: ms('2026-11-20') })), true);
eq('a transaction a move up replaced doesn\'t', S.newerTransaction(keptTx, tx({ transactionId: '2000000106', purchaseDate: ms('2026-12-10'), isUpgraded: true })), false);
eq('renewal info: the later signed wins', [S.newerRenewal(renewal(), renewal({ signedDate: ms('2026-11-20') })), S.newerRenewal(renewal(), renewal({ signedDate: ms('2026-11-01') })), S.newerRenewal(null, renewal())], [true, false, true]);
eq('only the needed fields are kept', Object.keys(S.keptTransaction({ ...tx(), storefront: 'IND', price: 99000, currency: 'INR' })).includes('storefront'), false);

// ── Grants with an App Store plan ──
{
  const now = at('2026-11-28');
  const appleG = { ...S.appleGrantOf(tx(), renewal(), now), startedAt: iso('2026-01-10'), firstPaidAt: iso('2026-02-10') };
  const sum = S.settle([{ id: 'gift-A', ...S.givenGrant('gift', 'essential', 12, now) }, { id: 'apple', ...appleG }], now).summary;
  eq('Plus from the App Store, with an Essential gift that waits for its end', [sum.plan, sum.source, sum.memberSince, sum.next.map(n => [n.plan, n.months, n.from])], ['plus', 'apple', iso('2026-01-10'), [['essential', 12, null]]]);
  eq('an App Store member has paid (for referrals)', [S.everPaid([appleG]), S.firstPaidMonthDone([appleG], now, 30)], [true, true]);
  eq('a referral month goes to the App Store subscription', S.rewardRoute([appleG], now), { kind: 'apple' });
  eq('…not to one that won\'t renew', S.rewardRoute([{ ...appleG, autoRenewing: false }], now), { kind: 'grant', plan: 'plus' });
  eq('a month is 28 to 31 days, as Apple counts', [S.extensionDays(iso('2026-12-10'), 1, S.addMonths), S.extensionDays(iso('2027-02-10'), 1, S.addMonths)], [31, 28]);
}

// ── Signatures (a made-up chain shaped like Apple's) ──
function makeCert(subject, issuer, pub, issuerKey, ext) {
  const c = new KJUR.asn1.x509.Certificate({
    version: 3, serial: { int: Math.floor(Math.random() * 1e9) }, issuer: { str: issuer }, subject: { str: subject },
    notbefore: '260101000000Z', notafter: '360101000000Z', sbjpubkey: pub, ext, sigalg: 'SHA256withECDSA', cakey: issuerKey,
  });
  return Buffer.from(c.getEncodedHex(), 'hex');
}
function makeChain() {
  const rootKey = KEYUTIL.generateKeypair('EC', 'secp256r1');
  const midKey = KEYUTIL.generateKeypair('EC', 'secp256r1');
  const leafKey = KEYUTIL.generateKeypair('EC', 'secp256r1');
  const rootDer = makeCert('/CN=Made-up Root', '/CN=Made-up Root', rootKey.pubKeyObj, rootKey.prvKeyObj, [{ extname: 'basicConstraints', cA: true }]);
  const midDer = makeCert('/CN=Made-up Intermediate', '/CN=Made-up Root', midKey.pubKeyObj, rootKey.prvKeyObj,
    [{ extname: 'basicConstraints', cA: true }, { extname: '1.2.840.113635.100.6.2.1', extn: '0500' }]);
  const leafDer = makeCert('/CN=Made-up Signer', '/CN=Made-up Intermediate', leafKey.pubKeyObj, midKey.prvKeyObj,
    [{ extname: '1.2.840.113635.100.6.11.1', extn: '0500' }]);
  const leafPriv = createPrivateKey(KEYUTIL.getPEM(leafKey.prvKeyObj, 'PKCS8PRV'));
  return { rootDer, x5c: [leafDer, midDer, rootDer].map(b => b.toString('base64')), leafPriv };
}
const b64url = o => Buffer.from(JSON.stringify(o)).toString('base64url');
const jws = (chain, payload) => {
  const head = `${b64url({ alg: 'ES256', x5c: chain.x5c })}.${b64url(payload)}`;
  return `${head}.${signWith('sha256', Buffer.from(head), { key: chain.leafPriv, dsaEncoding: 'ieee-p1363' }).toString('base64url')}`;
};
{
  const chain = makeChain();
  const other = makeChain();
  const v = S.makeVerifiers([chain.rootDer], 'com.wallette.app', 6700000001, false);
  const sandboxOnly = S.makeVerifiers([chain.rootDer], 'com.wallette.app', null, false);
  const payload = tx({ environment: 'Sandbox', signedDate: ms('2026-11-10') });
  const kind = async p => { try { await p; return 'ok'; } catch (e) { return e?.kind ?? String(e); } };

  const good = await S.verifiedTransaction(v, jws(chain, payload));
  eq('a signed transaction passes and decodes', [good.productId, good.originalTransactionId, good.environment], ['plus_monthly', '2000000100', 'Sandbox']);
  eq('Production, with the app\'s Apple ID set', await kind(S.verifiedTransaction(v, jws(chain, { ...payload, environment: 'Production' }))), 'ok');
  eq('another app\'s transaction is refused', await kind(S.verifiedTransaction(v, jws(chain, { ...payload, bundleId: 'com.example.other' }))), 'invalid');
  const changed = jws(chain, payload).split('.');
  changed[1] = b64url({ ...payload, productId: 'plus_yearly' });
  eq('a changed payload is refused', await kind(S.verifiedTransaction(v, changed.join('.'))), 'invalid');
  eq('a chain to an unknown root is refused', await kind(S.verifiedTransaction(v, jws(other, payload))), 'invalid');
  eq('an Xcode test transaction is refused', await kind(S.verifiedTransaction(v, jws(chain, { ...payload, environment: 'Xcode' }))), 'invalid');
  eq('Production before config/apple names the app: not set up yet', await kind(S.verifiedTransaction(sandboxOnly, jws(chain, { ...payload, environment: 'Production' }))), 'setup');
  eq('…while Sandbox (TestFlight) works already', await kind(S.verifiedTransaction(sandboxOnly, jws(chain, payload))), 'ok');
  eq('not a JWS at all', await kind(S.verifiedTransaction(v, 'nonsense')), 'invalid');

  const ren = renewal({ environment: 'Sandbox', autoRenewProductId: 'essential_monthly' });
  const notice = {
    notificationType: 'DID_CHANGE_RENEWAL_PREF', subtype: 'DOWNGRADE', notificationUUID: '0b8a7c47-5a4e-4b8e-9f07-1c2d3e4f5a6b', version: '2.0', signedDate: ms('2026-11-12'),
    data: { appAppleId: 6700000001, bundleId: 'com.wallette.app', environment: 'Sandbox', signedTransactionInfo: jws(chain, payload), signedRenewalInfo: jws(chain, ren) },
  };
  const n = await S.verifiedNotification(v, jws(chain, notice));
  eq('a notification passes, with its transaction and renewal info checked', [n.type, n.subtype, n.environment, n.transaction?.transactionId, n.renewal?.autoRenewProductId], ['DID_CHANGE_RENEWAL_PREF', 'DOWNGRADE', 'Sandbox', '2000000105', 'essential_monthly']);
  eq('a Production notification must name this app', await kind(S.verifiedNotification(v, jws(chain, { ...notice, data: { ...notice.data, environment: 'Production', appAppleId: 6799999999, signedTransactionInfo: undefined, signedRenewalInfo: undefined } }))), 'invalid');
  eq('a notification with a forged transaction inside is refused', await kind(S.verifiedNotification(v, jws(chain, { ...notice, data: { ...notice.data, signedTransactionInfo: jws(other, payload) } }))), 'invalid');
  eq('a test notification', (await S.verifiedNotification(v, jws(chain, { notificationType: 'TEST', notificationUUID: '1d2e3f40-0000-4000-8000-000000000000', version: '2.0', signedDate: ms('2026-11-12'), data: { bundleId: 'com.wallette.app', environment: 'Sandbox' } }))).type, 'TEST');
  eq('the environment is read only to pick the verifier', [S.peekEnvironment(jws(chain, payload)), S.peekEnvironment(jws(chain, notice)), S.peekEnvironment('x')], ['Sandbox', 'Sandbox', null]);
}

console.log(failures ? `\n${failures} of ${checks} App Store server checks failed` : `\nAll ${checks} App Store server checks passed`);
process.exit(failures ? 1 : 0);
