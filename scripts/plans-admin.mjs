#!/usr/bin/env node
/**
 * The owner's tool for the parts of Spread that a person confirms
 * (wall-ette.com/spread): a gift order's codes, from the payment to a code
 * given back or misused, institution code batches, approving a student
 * review, Plus at ₹0 by hand, plan testers who see paid plans before
 * config/app.plansLive is on, and looking at a member's plan.
 *
 * Runs as the project's owner, signed in with
 * `gcloud auth application-default login`; no key file is needed:
 *   npm --prefix functions run build
 *   node scripts/plans-admin.mjs <command> [options]
 *
 *   gift-codes        --plan plus|essential --count N --batch <order id> [--months 12] [--lasts 12] [--more]
 *   gift-order        <order id>
 *   gift-resend       <order id>
 *   gift-off          <order id or code> [--end-plan | --undo] [--yes]
 *   institution-codes --institution "<name>" --course-end YYYY-MM-DD --count N --batch <id>
 *   approve-student   <uid> --course-end YYYY-MM-DD
 *   early             --plan plus|essential --until YYYY-MM-DD (--joined-before YYYY-MM-DD | --uids a,b,c) [--dry-run]
 *   tester            <email or uid> [--review | --remove]
 *   show              <uid>
 *   apple             --app-id <the app's Apple ID> [--key-id <In-App Purchase key id> --issuer-id <issuer id>]
 *
 * `gift-codes` makes a paid order's codes: each opens the plan for `--months`,
 * and stops working `--lasts` months from today (both 12), at the end of the
 * day it prints, which goes in the email with them. It won't make codes for
 * an order that has some, unless told `--more`.
 *
 * `gift-order` says which of an order's codes are used, unused, off or past
 * their last day, and never by whom. `gift-resend` prints the unused ones, to
 * send again to the address that ordered them.
 *
 * `gift-off` is for a code that's given back or misused. It switches off what
 * nobody has used; a used code stays, unless `--end-plan` says to end the plan
 * it opened too (paid for with a stolen card, say): their other gifts go on.
 * `--undo` switches unused ones back on. Without `--yes` it says what it would
 * do, and does nothing.
 *
 * `early` gives a plan at ₹0 by hand, to the end of a day. Everyone who joined
 * before paid plans start gets their three months of Plus without it: the
 * server gives them each night once config/app.plansStartOn is set
 * (functions/src/index.ts), and leaves one given here as it is.
 *
 * `tester --review` is for the account the stores' reviewers sign in with:
 * it never gets the three months, because they sign in to buy a plan.
 *
 * `apple` writes config/apple (server only): the app's Apple ID (App Store
 * Connect → App Information), which App Store purchases in Production must
 * name, and the In-App Purchase key's ids. The key itself is the secret
 * APPLE_IAP_KEY (firebase functions:secrets:set APPLE_IAP_KEY --data-file
 * AuthKey_<key id>.p8), never this script or the repo.
 *
 * Codes are printed once; the person delivers them. Nothing here charges anyone.
 */
import { createRequire } from 'node:module';
import { randomInt } from 'node:crypto';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const lib = join(root, 'functions', 'lib');
if (!existsSync(join(lib, 'grants.js'))) {
  console.error('Build the functions first: npm --prefix functions run build');
  process.exit(1);
}
const require = createRequire(join(root, 'functions', 'package.json'));
const { initializeApp } = require('firebase-admin/app');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');
const { getAuth } = require('firebase-admin/auth');
const { fixedGrant, savedWith, settle, studentGrant } = await import(pathToFileURL(join(lib, 'grants.js')).href);
const { newCode, normalizeCode, codeEnds, courseEndsAt, giftState, validCourseEnd, GIFT_CODE_LENGTH } = await import(pathToFileURL(join(lib, 'codes.js')).href);
const { isPlanId, GIFT_CODE_MONTHS, GIFT_MONTHS, STUDENT_RECHECK_MONTHS } = await import(pathToFileURL(join(lib, 'plans.js')).href);
const { DATABASE } = await import(pathToFileURL(join(lib, 'place.js')).href);

const [command, ...rest] = process.argv.slice(2);
const opt = name => {
  const i = rest.indexOf(`--${name}`);
  return i >= 0 ? rest[i + 1] : undefined;
};
const flag = name => rest.includes(`--${name}`);
/** Options that stand alone: what follows one isn't its value. */
const ALONE = new Set(['--more', '--end-plan', '--undo', '--yes', '--dry-run', '--review', '--remove']);
const positional = rest.find((a, i) => !a.startsWith('--') && !(i > 0 && rest[i - 1].startsWith('--') && !ALONE.has(rest[i - 1])));
const fail = msg => { console.error(msg); process.exit(1); };

// This project, whichever one gcloud is set to; on the emulators, theirs.
const projectId = process.env.FIRESTORE_EMULATOR_HOST ? process.env.GCLOUD_PROJECT || 'demo-wallette' : 'wall-e-7a113';
// Signed in as a person, Google wants to know which project is asking.
if (!process.env.GOOGLE_APPLICATION_CREDENTIALS) process.env.GOOGLE_CLOUD_QUOTA_PROJECT ??= projectId;
initializeApp({ projectId });
const db = getFirestore(DATABASE);
const now = new Date();

const heldIn = snap => snap.docs.map(d => ({ ...d.data(), id: d.id }));
const grantsOf = uid => db.collection(`entitlements/${uid}/grants`);
/** Saves a member's plan as the server does (functions/src/index.ts saveGrants), so gifts and friends' months keep their turn. */
function save(tx, uid, held, changed) {
  const { write, summary } = savedWith(held, changed, now);
  for (const { id, ...grant } of write) tx.set(grantsOf(uid).doc(id), { ...grant, updatedAt: FieldValue.serverTimestamp() });
  tx.set(db.doc(`entitlements/${uid}`), { ...summary, updatedAt: FieldValue.serverTimestamp() });
}
const writeGrant = (uid, changed) => db.runTransaction(async tx => save(tx, uid, heldIn(await tx.get(grantsOf(uid))), changed));

async function makeCodes(count, doc) {
  const made = [];
  while (made.length < count) {
    const code = newCode(GIFT_CODE_LENGTH, n => randomInt(n));
    const ref = db.doc(`codes/${code}`);
    const created = await db.runTransaction(async tx => {
      if ((await tx.get(ref)).exists) return false;
      tx.set(ref, { ...doc, createdAt: FieldValue.serverTimestamp() });
      return true;
    });
    if (created) made.push(code);
  }
  return made;
}
const shown = code => code.replace(/(.{4})(?=.)/g, '$1-');

// ── Gift orders ──
const NAME = { essential: 'Essential', plus: 'Plus' };
const codesWord = n => `${n} ${n === 1 ? 'code' : 'codes'}`;
const dayOf = iso => new Date(iso).toLocaleDateString('en-GB', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'long', year: 'numeric' });
const giftsIn = docs => docs.map(d => ({ ...d.data(), code: d.id })).filter(c => c.kind === 'gift').sort((a, b) => a.code.localeCompare(b.code));
/** Every gift code made for an order. */
const codesOf = async order => giftsIn((await db.collection('codes').where('batch', '==', order).get()).docs);
const lastDay = c => (c.expiresAt ? `works until ${dayOf(c.expiresAt)}` : 'with no last day');
/** Where a code stands, in words. Never who used it. */
const standing = c => ({
  unused: `unused, ${lastDay(c)}`,
  used: `used on ${dayOf(c.usedAt)}`,
  off: `switched off on ${dayOf(c.offAt)}${c.usedAt ? `, after it was used on ${dayOf(c.usedAt)}` : ''}`,
  expired: `never used, and stopped working after ${c.expiresAt && dayOf(c.expiresAt)}`,
})[giftState(c, now)];
const giftLine = (c, says) => `  ${shown(c.code)}  ${NAME[c.plan]}, ${c.months} months  ${says}`;

// What gift-off does to one code, and what it says once it has. Someone may be typing that code at this very moment.
const changeCode = (c, change) => db.runTransaction(async tx => {
  const ref = db.doc(`codes/${c.code}`);
  return change(tx, ref, (await tx.get(ref)).get('usedBy'));
});
const switchOff = c => changeCode(c, (tx, ref, usedBy) => {
  if (usedBy) return 'stays as it is: used just now';
  tx.update(ref, { offAt: now.toISOString() });
  return 'switched off';
});
const switchOn = c => changeCode(c, (tx, ref) => {
  tx.update(ref, { offAt: null });
  return `on again, ${lastDay(c)}`;
});
const endPlanOf = c => changeCode(c, async (tx, ref, uid) => {
  const held = heldIn(await tx.get(grantsOf(uid)));
  const theirs = held.find(g => g.source === 'gift' && g.code === c.code && g.open && !(g.expiresAt && Date.parse(g.expiresAt) <= now.getTime()));
  tx.update(ref, { offAt: now.toISOString() });
  if (!theirs) return 'switched off; the plan it opened was over already';
  save(tx, uid, held, { ...theirs, open: false, state: 'expired', expiresAt: now.toISOString() });
  return `switched off, and the plan it opened has ended. Write and tell them why: in Firebase, Authentication has the address of ${uid}`;
});

switch (command) {
  case 'gift-codes': {
    const plan = opt('plan');
    const count = Number(opt('count'));
    const months = Number(opt('months') ?? GIFT_MONTHS);
    const lasts = Number(opt('lasts') ?? GIFT_CODE_MONTHS);
    const order = opt('batch');
    const whole = (n, most) => Number.isInteger(n) && n >= 1 && n <= most;
    if (!isPlanId(plan) || !whole(count, 500) || !whole(months, 36) || !whole(lasts, 36) || !order) fail('gift-codes --plan plus|essential --count N --batch <order id> [--months 12] [--lasts 12] [--more]');
    const had = await codesOf(order);
    if (had.length && !flag('more')) fail(`Order ${order} has ${codesWord(had.length)} already, so none were made. To see them: gift-order ${order}. To make more for the same order, add --more.`);
    const expiresAt = codeEnds(now, lasts);
    const codes = await makeCodes(count, { kind: 'gift', plan, months, batch: order, expiresAt });
    console.log(`Order ${order}: ${codesWord(count)}${count === 1 ? '' : ', each'} for ${months} months of ${NAME[plan]}.`);
    codes.forEach(c => console.log(`  ${shown(c)}`));
    console.log(`${count === 1 ? 'It works' : 'They work'} until ${dayOf(expiresAt)}, that day included. Say so in the email.`);
    break;
  }
  case 'gift-order': {
    const order = positional;
    if (!order) fail('gift-order <order id>');
    const codes = await codesOf(order);
    if (!codes.length) fail(`There are no gift codes for order ${order}.`);
    console.log(`Order ${order}: ${codesWord(codes.length)}.`);
    codes.forEach(c => console.log(giftLine(c, standing(c))));
    break;
  }
  case 'gift-resend': {
    const order = positional;
    if (!order) fail('gift-resend <order id>');
    const codes = await codesOf(order);
    const unused = codes.filter(c => giftState(c, now) === 'unused');
    if (!unused.length) fail(codes.length ? `Nothing to send: every code of order ${order} is used, off or past its last day.` : `There are no gift codes for order ${order}.`);
    console.log(`Order ${order}: ${codesWord(unused.length)} nobody has used. Send them only to the address that ordered them.`);
    unused.forEach(c => console.log(giftLine(c, lastDay(c))));
    break;
  }
  case 'gift-off': {
    const target = positional;
    if (!target || (flag('end-plan') && flag('undo'))) fail('gift-off <order id or code> [--end-plan | --undo] [--yes]');
    const typed = normalizeCode(target);
    const one = typed.length === GIFT_CODE_LENGTH ? giftsIn([await db.doc(`codes/${typed}`).get()].filter(d => d.exists)) : [];
    const codes = one.length ? one : await codesOf(target);
    if (!codes.length) fail(`There is no gift code or order ${target}.`);
    /** What this does to a code; null leaves it as it is. */
    const does = c => {
      const state = giftState(c, now);
      if (flag('undo')) return state === 'off' && !c.usedBy ? 'on' : null;
      return state === 'unused' ? 'off' : state === 'used' && flag('end-plan') ? 'end' : null;
    };
    const go = flag('yes');
    const willSay = { on: c => `will work again, until ${c.expiresAt ? dayOf(c.expiresAt) : 'it is used'}`, off: () => 'will be switched off', end: c => `${standing(c)}: will be switched off, and the plan it opened will end` };
    const doIt = { on: switchOn, off: switchOff, end: endPlanOf };
    const any = codes.some(does);
    console.log(`${one.length ? 'That code' : `Order ${target}`}${any && !go ? ', if you go ahead' : ''}:`);
    for (const c of codes) {
      const act = does(c);
      console.log(giftLine(c, !act ? `stays as it is: ${standing(c)}` : go ? await doIt[act](c) : willSay[act](c)));
    }
    if (!flag('undo') && !flag('end-plan') && codes.some(c => giftState(c, now) === 'used')) console.log('To end the plan a used code opened as well, add --end-plan.');
    if (!any) fail(`There's nothing to switch ${flag('undo') ? 'back on: only a code nobody has used can be' : 'off'}.`);
    if (!go) console.log('Nothing has changed yet. To do it, run this again with --yes.');
    break;
  }
  case 'institution-codes': {
    const institution = opt('institution');
    const courseEnd = opt('course-end');
    const count = Number(opt('count'));
    const batch = opt('batch');
    if (!institution || !validCourseEnd(courseEnd, now) || !(count >= 1 && count <= 2000) || !batch) fail('institution-codes --institution "<name>" --course-end YYYY-MM-DD --count N --batch <id>');
    const codes = await makeCodes(count, { kind: 'institution', institution, courseEnd, batch });
    console.log(`${codes.length} student codes for ${institution}, Essential until ${courseEnd} (checked again every ${STUDENT_RECHECK_MONTHS} months; batch ${batch}):`);
    codes.forEach(c => console.log(`  ${shown(c)}`));
    break;
  }
  case 'approve-student': {
    const uid = positional;
    const courseEnd = opt('course-end');
    if (!uid || !validCourseEnd(courseEnd, now)) fail('approve-student <uid> --course-end YYYY-MM-DD');
    const grant = studentGrant(now, courseEndsAt(courseEnd));
    await writeGrant(uid, { ...grant, id: 'student', via: 'review', courseEnd });
    await db.doc(`studentRequests/${uid}`).set({ state: 'approved', decidedAt: now.toISOString() }, { merge: true });
    console.log(`Student access for ${uid}: Essential until ${grant.expiresAt.slice(0, 10)}.`);
    break;
  }
  case 'early': {
    const plan = opt('plan');
    const until = opt('until');
    const joinedBefore = opt('joined-before');
    const uids = opt('uids')?.split(',').map(s => s.trim()).filter(Boolean);
    if (!isPlanId(plan) || !validCourseEnd(until, now) || (!joinedBefore && !uids?.length)) fail('early --plan plus|essential --until YYYY-MM-DD (--joined-before YYYY-MM-DD | --uids a,b,c) [--dry-run]');
    let list = uids ?? [];
    if (joinedBefore) {
      const cutoff = Date.parse(`${joinedBefore}T00:00:00Z`);
      let page;
      do {
        page = await getAuth().listUsers(1000, page?.pageToken);
        list.push(...page.users.filter(u => Date.parse(u.metadata.creationTime) < cutoff).map(u => u.uid));
      } while (page.pageToken);
    }
    const end = new Date(`${until}T23:59:59+05:30`);
    console.log(`${flag('dry-run') ? 'Would grant' : 'Granting'} ${plan} until ${until} to ${list.length} members.`);
    if (!flag('dry-run')) {
      for (const uid of list) {
        await writeGrant(uid, { ...fixedGrant('early', plan, now, end), id: 'early' });
      }
      console.log('Done.');
    }
    break;
  }
  case 'tester': {
    if (!positional) fail('tester <email or uid> [--review | --remove]');
    const uid = positional.includes('@') ? (await getAuth().getUserByEmail(positional)).uid : positional;
    const ref = db.doc(`planTesters/${uid}`);
    if (flag('remove')) {
      await ref.delete();
      console.log(`${uid} no longer sees paid plans before launch.`);
    } else {
      await ref.set({ addedAt: now.toISOString(), ...(flag('review') ? { review: true } : {}) });
      console.log(`${uid} sees paid plans now (sign out and in, or restart the app).${flag('review') ? ' It never gets the early members\' Plus, so it can buy one.' : ''}`);
    }
    break;
  }
  case 'show': {
    const uid = positional;
    if (!uid) fail('show <uid>');
    const { held: grants, summary } = settle(heldIn(await grantsOf(uid).get()), now);
    console.log(JSON.stringify({ summary, grants }, null, 2));
    break;
  }
  case 'apple': {
    const appAppleId = Number(opt('app-id'));
    if (!Number.isInteger(appAppleId) || appAppleId <= 0) fail('apple --app-id <number from App Store Connect → App Information → Apple ID> [--key-id <id> --issuer-id <id>]');
    const keyId = opt('key-id');
    const issuerId = opt('issuer-id');
    if ((keyId && !/^[A-Z0-9]{10}$/.test(keyId)) || (issuerId && !/^[0-9a-f-]{36}$/i.test(issuerId))) fail('The key id is 10 letters and digits; the issuer id is a UUID (both on the In-App Purchase keys page).');
    await db.doc('config/apple').set({ appAppleId, ...(keyId ? { keyId } : {}), ...(issuerId ? { issuerId } : {}), updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    console.log(`config/apple: app ${appAppleId}${keyId ? `, key ${keyId}` : ''}${issuerId ? ', issuer set' : ''}. The functions read it within 5 minutes.`);
    break;
  }
  default:
    fail('Commands: gift-codes, gift-order, gift-resend, gift-off, institution-codes, approve-student, early, tester, show, apple (see the top of this file).');
}
