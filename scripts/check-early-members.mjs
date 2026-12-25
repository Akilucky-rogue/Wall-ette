#!/usr/bin/env node
/**
 * Plus at ₹0 for three months for people who joined before paid plans start
 * (functions/src/index.ts, the nightly job; functions/src/grants.ts
 * earlyGrant), against the Auth and Firestore emulators:
 *   - nothing until config/app has a real day in plansStartOn
 *   - then everyone who has joined gets it, however many, and their summary
 *     (what the app reads) says so; a sign-in with no member record doesn't
 *   - a second night writes nothing; a moved day gives it again to the new end
 *   - someone who joined on the day, or later, doesn't get it
 *   - a plan of their own stays beside it, and so does one given by hand
 *   - plan testers can still buy before launch, so they get theirs once plans
 *     are on; the account the stores' reviewers use never does
 *   - a week after the day it stops looking
 *   - a gift used during the three months counts from their end
 *   - when the three months end, the app's question (refreshPlan) puts the
 *     member on Free, or on the plan they have beside it
 *
 * Usage (from the repo):
 *   npx firebase emulators:exec --only auth,firestore --project demo-wallette "node scripts/check-early-members.mjs"
 */
import { execSync } from 'node:child_process';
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
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
execSync('npx tsc -p functions', { cwd: root, stdio: 'inherit' });
const fns = await import(pathToFileURL(join(root, 'functions', 'lib', 'index.js')).href);
const require = createRequire(join(root, 'functions', 'package.json'));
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

const DAY = 86_400_000;
/** A day by India's calendar, so many days from now. */
const day = offset => new Date(Date.now() + offset * DAY).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
const until = start => { const d = new Date(`${start}T00:00:00Z`); const n = d.getUTCDate(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + 3); d.setUTCDate(Math.min(n, new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate())); return new Date(`${d.toISOString().slice(0, 10)}T23:59:59+05:30`).toISOString(); };
/** Made-up accounts, joined so many days ago. */
const join_ = async (people, record = true) => {
  const { failureCount, errors } = await getAuth().importUsers(people.map(([uid, ago]) => {
    const when = new Date(Date.now() - ago * DAY).toUTCString();
    return { uid, email: `${uid}@example.com`, metadata: { creationTime: when, lastSignInTime: when } };
  }));
  if (failureCount) throw new Error(JSON.stringify(errors));
  if (record) for (let i = 0; i < people.length; i += 400) {
    const batch = db.batch();
    for (const [uid] of people.slice(i, i + 400)) batch.set(db.doc(`users/${uid}`), { termsAccepted: true });
    await batch.commit();
  }
};
const night = () => fns.referralRewards.run({});
const early = async uid => (await db.doc(`entitlements/${uid}/grants/early`).get()).data() ?? null;
const summary = async uid => { const s = (await db.doc(`entitlements/${uid}`).get()).data(); return s ? [s.plan, s.source, s.expiresAt] : null; };
const config = fields => db.doc('config/app').set(fields);
const given = async () => (await db.collectionGroup('grants').get()).docs.filter(d => d.id === 'early').length;

await join_([['asha', 200], ['bilal', 1], ['chitra', 40], ['tester', 90], ['reviewer', 90], ['hand', 90]]);
await join_([['no-record', 30]], false);
await db.doc('planTesters/tester').set({ addedAt: 'then' });
await db.doc('planTesters/reviewer').set({ addedAt: 'then', review: true });
const play = { source: 'play', plan: 'essential', cycle: 'monthly', open: true, state: 'active', expiresAt: new Date(Date.now() + 9 * DAY).toISOString(), trial: false, autoRenewing: true, startedAt: new Date(Date.now() - 20 * DAY).toISOString(), firstPaidAt: null, pendingChange: null, test: true };
await db.doc('entitlements/chitra/grants/play').set(play);
const byHand = { ...play, source: 'early', plan: 'plus', cycle: null, autoRenewing: false, expiresAt: '2029-01-01T00:00:00.000Z' };
await db.doc('entitlements/hand/grants/early').set(byHand);

// ── No day, or a slip in the console ──
await config({ plansLive: false });
await night();
await config({ plansLive: false, plansStartOn: '15/01/2027' });
await night();
eq('no real day set: nobody is given anything', await given(), 1);

// ── The day is set, weeks ahead ──
const start = day(20);
await config({ plansLive: false, plansStartOn: start });
await night();
eq('a member from long ago, and one from yesterday', [(await early('asha'))?.expiresAt, (await early('bilal'))?.expiresAt], [until(start), until(start)]);
eq('their summary, which the app reads', await summary('asha'), ['plus', 'early', until(start)]);
eq('an account with no member record: nothing', [await early('no-record'), await summary('no-record')], [null, null]);
eq('a plan of their own stays beside it', [(await db.doc('entitlements/chitra/grants/play').get()).get('plan'), (await summary('chitra'))[1]], ['essential', 'early']);
eq('one given by hand stays as it is', (await early('hand')).expiresAt, byHand.expiresAt);
eq('before launch, a plan tester can still buy, and so can the reviewers\' account', [await early('tester'), await early('reviewer')], [null, null]);

const wrote = async () => (await db.collectionGroup('grants').get()).docs.map(d => d.updateTime.toMillis()).sort();
const once = await wrote();
await night();
eq('the next night: nothing written again', await wrote(), once);

const moved = day(27);
await config({ plansLive: false, plansStartOn: moved });
await night();
eq('the day moves: to the new end', [(await early('asha')).expiresAt, (await summary('asha'))[2]], [until(moved), until(moved)]);

// ── Launch day has come ──
const began = day(-2);
await join_([['on-the-day', 1.2], ['newcomer', 0]]);
await config({ plansLive: true, plansStartOn: began });
await night();
eq('joined on the day or after: no', [await early('on-the-day'), await early('newcomer')], [null, null]);
eq('a tester has it once plans are on; the reviewers\' account never', [(await early('tester'))?.expiresAt, await early('reviewer')], [until(began), null]);

// ── Many members ──
await join_(Array.from({ length: 230 }, (_, i) => [`many-${i}`, 60]));
await night();
eq('however many there are', (await db.collectionGroup('grants').get()).docs.filter(d => d.id === 'early' && d.ref.path.includes('/many-')).length, 230);

// ── Long after ──
await join_([['late', 60]]);
await config({ plansLive: true, plansStartOn: day(-9) });
await night();
eq('a week after the day, it stops looking', await early('late'), null);

// ── A gift during those months ──
{
  await db.doc('codes/SAMPLEGIFT').set({ kind: 'gift', plan: 'essential', months: 12 });
  const ends = new Date((await early('many-0')).expiresAt), later = new Date(ends);
  later.setUTCFullYear(later.getUTCFullYear() + 1);
  const used = await fns.redeemCode.run({ auth: { uid: 'many-0' }, data: { code: 'SAMPLEGIFT' } });
  eq('it counts from their end, and they keep Plus until then', [used.ok, used.until, await summary('many-0')], [true, later.toISOString(), ['plus', 'early', ends.toISOString()]]);
}

// ── The three months are over ──
{
  const ask = uid => fns.refreshPlan.run({ auth: { uid }, data: {} });
  const over = { ...byHand, expiresAt: new Date(Date.now() - 60_000).toISOString() };
  for (const uid of ['asha', 'bilal']) {
    await db.doc(`entitlements/${uid}/grants/early`).set(over);
    await db.doc(`entitlements/${uid}`).set({ plan: 'plus', source: 'early', expiresAt: over.expiresAt });
  }
  await db.doc('entitlements/bilal/grants/gift').set({ ...byHand, source: 'gift', plan: 'essential' });
  const [asha, bilal] = [await ask('asha'), await ask('bilal')];
  eq('with nothing else: Free, in the answer and in what the app follows', [asha?.plan ?? null, await summary('asha')], [null, [null, null, over.expiresAt]]);
  eq('with a gift beside it: the gift goes on', [bilal?.plan, await summary('bilal')], ['essential', ['essential', 'gift', byHand.expiresAt]]);
  eq('someone who never had a plan: nothing is written', [await ask('newcomer'), await summary('newcomer')], [null, null]);
}

console.log(failures ? `\n${failures} of ${checks} early member checks failed` : `\nAll ${checks} early member checks passed`);
process.exit(failures ? 1 : 0);
