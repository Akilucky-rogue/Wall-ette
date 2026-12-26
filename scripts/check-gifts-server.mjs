#!/usr/bin/env node
/**
 * Gifts from the order to the last day, against the Auth and Firestore
 * emulators (functions/src/index.ts; scripts/plans-admin.mjs, run as the
 * owner would), with a stand-in for Google Play. The rules themselves are
 * checked by check-gifts.mjs. Here:
 *   - the owner makes an order's codes, with a last day; not twice by mistake
 *   - a code works once; typed again by the same person it says they have it
 *   - each gift is kept on its own: a second one never replaces the first,
 *     even when both are typed at the same moment
 *   - beside a plan Google Play bills, a gift waits; it gets its day when
 *     they cancel, starts when that plan ends, stops when they buy again,
 *     and starts even if Google has forgotten the old subscription
 *   - a friend's month waits its turn too, and isn't given twice
 *   - the owner lists an order's codes, gets the unused ones to send again,
 *     switches codes off (and back on), and ends the plan a misused one
 *     opened; each says what it would do first, and names nobody
 *   - deleting the account takes its gifts with it
 *
 * Usage (from the repo):
 *   npx firebase emulators:exec --only auth,firestore --project demo-wallette "node scripts/check-gifts-server.mjs"
 */
import { execSync, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const host = process.env.FIRESTORE_EMULATOR_HOST;
if (!host || !process.env.FIREBASE_AUTH_EMULATOR_HOST) {
  console.log('Emulators not running: start this with firebase emulators:exec (see the top of the file).');
  process.exit(1);
}
const project = process.env.GCLOUD_PROJECT || 'demo-wallette';
process.env.GCLOUD_PROJECT = project;
process.env.METADATA_SERVER_DETECTION = 'none'; // no Google Cloud machine to ask
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
execSync('npx tsc -p functions', { cwd: root, stdio: 'inherit' });
const require = createRequire(join(root, 'functions', 'package.json'));

// ── Google Play, stood in for ────────────────────────────────────────────────
const DAY = 86_400_000;
const subs = new Map(); // purchase token → what Google says about it
const moved = []; // tokens whose next charge was put off
require('@googleapis/androidpublisher').androidpublisher = () => ({ purchases: {
  subscriptionsv2: { get: async ({ token }) => { if (!subs.has(token)) throw new Error('The subscription purchase is no longer available for query.'); return { data: subs.get(token) }; } },
  subscriptions: {
    acknowledge: async () => {},
    defer: async ({ token, requestBody }) => { moved.push(token); subs.get(token).lineItems[0].expiryTime = new Date(Number(requestBody.deferralInfo.desiredExpiryTimeMillis)).toISOString(); },
  },
} });
const fns = await import(pathToFileURL(join(root, 'functions', 'lib', 'index.js')).href);
const { codeEnds } = await import(pathToFileURL(join(root, 'functions', 'lib', 'codes.js')).href);
const { getAuth } = require('firebase-admin/auth');
const { getFirestore } = require('firebase-admin/firestore');
const db = getFirestore('mumbai');
await fetch(`http://${host}/emulator/v1/projects/${project}/databases/mumbai/documents`, { method: 'DELETE' });
await fetch(`http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}/emulator/v1/projects/${project}/accounts`, { method: 'DELETE', headers: { Authorization: 'Bearer owner' } });

let failures = 0;
let checks = 0;
const eq = (label, actual, expected) => {
  checks++;
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a !== e) { failures++; console.log(`  FAIL ${label}: got ${a}, expected ${e}`); }
};
const ok = (label, passed, shown = '') => { checks++; if (!passed) { failures++; console.log(`  FAIL ${label}${shown ? `:\n${String(shown).replace(/^/gm, '       ')}` : ''}`); } };

// ── People, and what they do ─────────────────────────────────────────────────
// Names no other check has. The next check starts by clearing the database; when the functions emulator runs too,
// it then tidies away whatever belongs to the accounts that went, and mustn't find that check's own under the same name.
const people = ['noor', 'omkar', 'pooja', 'qasim', 'rekha', 'uma', 'varun', 'yash', 'zoya'];
const joined = new Date(Date.now() - 200 * DAY).toUTCString();
await getAuth().importUsers(people.map(uid => ({ uid, email: `${uid}@example.com`, metadata: { creationTime: joined, lastSignInTime: joined } })));
for (const uid of people) await db.doc(`users/${uid}`).set({ termsAccepted: true });
await db.doc('config/app').set({ plansLive: true });

const as = uid => ({ auth: { uid, token: {} } });
/**
 * Types a code. When two clash, Firestore says that a transaction has expired, and the library tries it again
 * by itself; the emulator now and then says "invalid or closed", which it doesn't know, so that's tried again here.
 */
const use = async (uid, code, tries = 5) => {
  try {
    return await fns.redeemCode.run({ ...as(uid), data: { code } });
  } catch (e) {
    if (tries > 1 && /Transaction is invalid or closed/.test(e?.message)) return use(uid, code, tries - 1);
    throw e;
  }
};
const held = async uid => Object.fromEntries((await db.collection(`entitlements/${uid}/grants`).get()).docs.map(d => [d.id, d.data()]));
const plan = async uid => (await db.doc(`entitlements/${uid}`).get()).data() ?? null;
const code = async c => (await db.doc(`codes/${c.replace(/-/g, '')}`).get()).data();
/** Within a minute of each other. */
const near = (a, b) => Math.abs(Date.parse(a) - new Date(b).getTime()) < 60_000;
const inAYear = from => { const d = new Date(from); d.setUTCFullYear(d.getUTCFullYear() + 1); return d; };
const plays = (token, product, days, over = {}) => subs.set(token, {
  subscriptionState: 'SUBSCRIPTION_STATE_ACTIVE', acknowledgementState: 'ACKNOWLEDGEMENT_STATE_ACKNOWLEDGED', startTime: new Date(Date.now() - 10 * DAY).toISOString(),
  lineItems: [{ productId: product, expiryTime: new Date(Date.now() + days * DAY).toISOString(), autoRenewingPlan: { autoRenewEnabled: true }, offerDetails: { basePlanId: `${product}-monthly` } }], ...over,
});
const buys = async (uid, token, product) => { plays(token, product, 20); return fns.verifyPlayPurchase.run({ ...as(uid), data: { purchaseToken: token, productId: product } }); };
/** Google's notice that something about a subscription has changed. */
const notice = token => fns.playNotifications.run({ data: { message: { json: { packageName: 'com.wallette.app', subscriptionNotification: { purchaseToken: token } } } } });
/** The owner's command, as he'd type it. */
const owner = (...args) => { const r = spawnSync(process.execPath, [join(root, 'scripts', 'plans-admin.mjs'), ...args], { cwd: root, encoding: 'utf8', env: process.env }); return { code: r.status, said: `${r.stdout}${r.stderr}`.trim() }; };
const codesIn = said => said.match(/\b[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}\b/g) ?? [];
const lastDay = new Date(codeEnds(new Date(), 12)).toLocaleDateString('en-GB', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'long', year: 'numeric' });

// ── An order's codes ─────────────────────────────────────────────────────────
const made = owner('gift-codes', '--plan', 'essential', '--count', '5', '--batch', '1042');
const [first, second, third, fourth, fifth] = codesIn(made.said);
eq('five codes for a paid order', [made.code, codesIn(made.said).length], [0, 5]);
ok('…with the last day they work, for the email', made.said.includes(lastDay), made.said);
eq('…kept with it', (({ kind, plan: p, months, batch, expiresAt }) => [kind, p, months, batch, expiresAt])(await code(first)), ['gift', 'essential', 12, '1042', codeEnds(new Date(), 12)]);
{
  const again = owner('gift-codes', '--plan', 'essential', '--count', '5', '--batch', '1042');
  eq('the same order typed twice makes no more', [again.code, codesIn(again.said).length, (await db.collection('codes').get()).size], [1, 0, 5]);
  ok('…and says why, and how to add to it', /has 5 codes already/.test(again.said) && /--more/.test(again.said), again.said);
  const more = owner('gift-codes', '--plan', 'plus', '--count', '1', '--batch', '1043', '--lasts', '6');
  eq('codes that last another time', (await code(codesIn(more.said)[0])).expiresAt, codeEnds(new Date(), 6));
}

// ── Using them ───────────────────────────────────────────────────────────────
{
  const r = await use('noor', first.toLowerCase());
  eq('a code opens its plan now, for a year', [r.ok, r.kind, r.plan, r.months, near(r.from, Date.now()), near(r.until, inAYear(Date.now()))], [true, 'gift', 'essential', 12, true, true]);
  eq('…it\'s kept under its own name, and marked used', [Object.keys(await held('noor')), (await code(first)).usedBy], [[`gift-${first.replace(/-/g, '')}`], 'noor']);
  eq('…what the app reads', (({ plan: p, source, expiresAt, next, billed }) => [p, source, expiresAt === r.until, next, billed])(await plan('noor')), ['essential', 'gift', true, [], null]);
  eq('typed again by the same person: they have it', await use('noor', first), { ok: false, message: "You've used that code already. What it gave you is in Membership." });
  eq('…by someone else: used', await use('omkar', first), { ok: false, message: 'That code has been used already.' });
  const s = await use('noor', second);
  eq('a second gift follows the first, and both are kept', [s.ok, s.from === r.until, near(s.until, inAYear(r.until)), Object.keys(await held('noor')).length], [true, true, true, 2]);
}
{
  const [one, two] = codesIn(owner('gift-codes', '--plan', 'plus', '--count', '2', '--batch', '2001').said);
  await Promise.all([use('yash', one), use('yash', two)]);
  const g = Object.values(await held('yash')).sort((a, b) => (a.startsAt < b.startsAt ? -1 : 1));
  eq('two gifts typed at the same moment: both kept, one after the other', [g.length, g[1]?.startsAt === g[0]?.expiresAt], [2, true]);
  const [last] = codesIn(owner('gift-codes', '--plan', 'plus', '--count', '1', '--batch', '2002').said);
  const both = await Promise.all([use('varun', last), use('zoya', last)]);
  eq('one code typed by two people at the same moment: one of them has it', both.map(r => r.ok).sort(), [false, true]);
}

// ── Beside a plan Google Play bills ──────────────────────────────────────────
{
  const bought = await buys('pooja', 'token-pooja-0001', 'plus');
  eq('bought on Google Play', [bought.plan, bought.source], ['plus', 'play']);
  const r = await use('pooja', third);
  eq('a gift typed meanwhile waits, with no day yet', [r.ok, r.months, r.from, r.until], [true, 12, null, null]);
  eq('…they stay on what they pay for, and the app is told what waits', [r.summary.plan, r.summary.source, r.summary.next], ['plus', 'play', [{ plan: 'essential', source: 'gift', months: 12, days: null, from: null, until: null }]]);

  plays('token-pooja-0001', 'plus', 20, { subscriptionState: 'SUBSCRIPTION_STATE_CANCELED' });
  const paidTo = subs.get('token-pooja-0001').lineItems[0].expiryTime;
  subs.get('token-pooja-0001').lineItems[0].autoRenewingPlan.autoRenewEnabled = false;
  await notice('token-pooja-0001');
  const p = await plan('pooja');
  eq('they cancel: it starts on the last day they\'ve paid for', [p.plan, p.source, p.autoRenewing, p.next[0]?.from === paidTo], ['plus', 'play', false, true]);

  plays('token-pooja-0001', 'plus', -1, { subscriptionState: 'SUBSCRIPTION_STATE_EXPIRED' });
  await notice('token-pooja-0001');
  const g = (await held('pooja'))[`gift-${third.replace(/-/g, '')}`];
  eq('that plan ends (sooner, with a refund): the gift starts at once', [(await plan('pooja')).plan, (await plan('pooja')).source, near(g.startsAt, Date.now()), near(g.expiresAt, inAYear(Date.now()))], ['essential', 'gift', true, true]);
  eq('…with what the server keeps about the code still there', [g.code, g.months], [third.replace(/-/g, ''), 12]);

  await buys('pooja', 'token-pooja-0002', 'essential');
  const q = await plan('pooja');
  eq('they buy again: the gift stops, and keeps its days', [q.source, q.next[0]?.months, q.next[0]?.days > 360, q.next[0]?.from], ['play', null, true, null]);

  // Weeks later. Google has forgotten the subscription, and its notice never came.
  await db.doc('entitlements/pooja/grants/play').update({ expiresAt: new Date(Date.now() - 70 * DAY).toISOString() });
  subs.delete('token-pooja-0002');
  const back = await fns.refreshPlan.run({ ...as('pooja'), data: {} });
  eq('Google has forgotten that plan: the app asks, and the gift goes on', [back?.plan, back?.source, near(back?.expiresAt, inAYear(Date.now()))], ['essential', 'gift', true]);
}

// ── A friend's month, and a gift from before gifts took turns ────────────────
{
  const ends = new Date(Date.now() + 100 * DAY).toISOString();
  await db.doc('entitlements/qasim/grants/gift').set({ source: 'gift', plan: 'essential', cycle: null, open: true, state: 'active', expiresAt: ends, trial: false, autoRenewing: false, startedAt: new Date(Date.now() - 265 * DAY).toISOString(), pendingChange: null, test: false, code: 'OLDSHAPE2345' });
  await buys('rekha', 'token-rekha-000001', 'essential');
  await db.doc('entitlements/rekha/grants/play').update({ firstPaidAt: new Date(Date.now() - 31 * DAY).toISOString() });
  const waiting = { joinedWith: { by: 'qasim', code: 'W7KQ2M9P', at: new Date(Date.now() - 60 * DAY).toISOString(), state: 'waiting' } };
  await db.doc('referrals/rekha').set(waiting);
  await fns.referralRewards.run({});
  const months = Object.entries(await held('qasim')).filter(([id]) => id.startsWith('reward-'));
  eq('a friend has paid for a month: Google Play puts off their next charge', moved, ['token-rekha-000001']);
  eq('…and whoever invited them has a month after the gift they have', [months.length, months[0]?.[1].startsAt === ends, (await plan('qasim')).next.map(n => [n.plan, n.source, n.months])], [1, true, [['essential', 'reward', 1]]]);
  ok('…with nothing in it that says who the friend is', !JSON.stringify(months).includes('rekha'));
  await db.doc('referrals/rekha').set(waiting);
  await fns.referralRewards.run({});
  eq('the night does it again after failing halfway: still one month', Object.keys(await held('qasim')).filter(id => id.startsWith('reward-')).length, 1);
}

// ── What the owner sees and does ─────────────────────────────────────────────
{
  const list = owner('gift-order', '1042');
  const line = c => list.said.split('\n').find(l => l.includes(c)) ?? '';
  eq('an order: every code of it', [list.code, codesIn(list.said).sort()], [0, [first, second, third, fourth, fifth].sort()]);
  ok('…which are used, and which not, with their last day', /used/.test(line(first)) && !/unused/.test(line(first)) && /unused/.test(line(fourth)) && list.said.includes(lastDay), list.said);
  ok('…and nobody\'s name', !people.some(p => list.said.includes(p)), list.said);
  eq('an order that isn\'t there', [owner('gift-order', '9999').code, owner('gift-order').code], [1, 1]);
  const resend = owner('gift-resend', '1042');
  eq('to send again: only what nobody has used', [resend.code, codesIn(resend.said).sort()], [0, [fourth, fifth].sort()]);
  ok('…with their last day', resend.said.includes(lastDay), resend.said);

  const would = owner('gift-off', '1042');
  eq('switching an order off: says what it would do, and does nothing', [would.code, would.said.split('\n').filter(l => /will be switched off/.test(l)).length, would.said.split('\n').filter(l => /stays as it is: used on/.test(l)).length, /--yes/.test(would.said), (await code(fourth)).offAt ?? null], [0, 2, 3, true, null]);
  const one = owner('gift-off', fourth, '--yes');
  eq('one code given back', [one.code, Boolean((await code(fourth)).offAt), (await code(fifth)).offAt ?? null], [0, true, null]);
  eq('…opens nothing', await use('omkar', fourth), { ok: false, message: 'That code has been switched off. Ask whoever gave it to you.' });
  eq('…isn\'t sent again', codesIn(owner('gift-resend', '1042').said), [fifth]);
  eq('…and there\'s nothing more to switch off', owner('gift-off', fourth, '--yes').code, 1);
  owner('gift-off', fourth, '--undo', '--yes');
  eq('a slip: switched back on, it works', [(await use('omkar', fourth)).ok, (await plan('omkar')).plan], [true, 'essential']);
  const all = owner('gift-off', '1042', '--yes');
  eq('the whole order: what nobody has used is off, and nobody loses a plan', [all.code, Boolean((await code(fifth)).offAt), (await code(first)).offAt ?? null, (await plan('noor')).plan], [0, true, null, 'essential']);
  eq('all of it used or off: nothing to send', [owner('gift-resend', '1042').code, codesIn(owner('gift-resend', '1042').said)], [1, []]);

  // Paid for with a stolen card, say: the plan it opened ends too.
  const before = await held('noor');
  const asks = owner('gift-off', first, '--end-plan');
  eq('ending the plan a used code opened: says so first', [asks.code, /--yes/.test(asks.said), JSON.stringify(await held('noor')) === JSON.stringify(before)], [0, true, true]);
  const ended = owner('gift-off', first, '--end-plan', '--yes');
  const now = await held('noor'), s = now[`gift-${second.replace(/-/g, '')}`];
  eq('…then it\'s over, and their other gift starts at once, whole', [ended.code, now[`gift-${first.replace(/-/g, '')}`].open, near(s.startsAt, Date.now()), near(s.expiresAt, inAYear(Date.now())), (await plan('noor')).expiresAt === s.expiresAt], [0, false, true, true, true]);
  ok('…and it says to tell them why', /tell them why/i.test(ended.said), ended.said);
  eq('…that code is off, and can\'t be switched back on for someone else', [Boolean((await code(first)).offAt), owner('gift-off', first, '--undo', '--yes').code], [true, 1]);
  eq('a code or an order he mistyped', [owner('gift-off', 'ZZZZ-ZZZZ-ZZZZ', '--yes').code, owner('gift-off', '--yes').code], [1, 1]);

  // Plans he gives by hand go through the same rules.
  owner('early', '--plan', 'plus', '--until', new Date(Date.now() + 40 * DAY).toISOString().slice(0, 10), '--uids', 'omkar');
  const b = await plan('omkar');
  eq('Plus by hand for someone on a gift: the gift goes on after it', [b.plan, b.source, b.next[0]?.plan, b.next[0]?.from === b.expiresAt], ['plus', 'early', 'essential', true]);
  owner('approve-student', 'uma', '--course-end', new Date(Date.now() + 90 * DAY).toISOString().slice(0, 10));
  eq('student access by hand', [(await plan('uma')).plan, (await plan('uma')).source, Object.keys(await held('uma'))], ['essential', 'student', ['student']]);
  const shown = owner('show', 'omkar');
  ok('looking at someone\'s plan: what they have and what comes next', shown.code === 0 && /"next"/.test(shown.said) && /"gift-/.test(shown.said), shown.said);
}

// ── A student code beside a plan they pay for, and deleting an account ───────
{
  await db.doc('codes/STUDENTCODE2').set({ kind: 'institution', institution: 'Made-up College', courseEnd: new Date(Date.now() + 90 * DAY).toISOString().slice(0, 10), batch: 'college' });
  const r = await fns.redeemCode.run({ ...as('rekha'), data: { code: 'STUDENTCODE2', adult: true } });
  eq('student access doesn\'t wait: it has a last day of its own', [r.ok, near(r.from, Date.now()), r.until !== null, (await held('rekha')).student?.institution], [true, true, true, 'Made-up College']);
  await fns.forgetPlan.run({ params: { uid: 'noor' } });
  eq('an account is deleted: its gifts go with it', [await held('noor'), await plan('noor')], [{}, null]);
  eq('…and its codes stay used, without saying by whom', [(await code(second)).usedBy, await use('varun', second)], ['deleted-account', { ok: false, message: 'That code has been used already.' }]);
  const list = owner('gift-order', '1042').said.split('\n').find(l => l.includes(second)) ?? '';
  ok('…for the owner too', /used/.test(list) && !/unused/.test(list), list);
}

console.log(failures ? `\n${failures} of ${checks} gift server checks failed` : `\nAll ${checks} gift server checks passed`);
process.exit(failures ? 1 : 0);
