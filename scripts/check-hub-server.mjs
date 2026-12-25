#!/usr/bin/env node
/**
 * Hub invites on the server, without Firestore (functions/src/hub.ts):
 *   - codes: their shape, and reading them back however they were typed
 *   - an invite works until it's turned off or 14 days have passed; the
 *     same link is shared again while it has a week left
 *   - joining: claiming a friend who hasn't joined, coming back to the
 *     member you left, or joining with your name; a pair has room for its
 *     one friend only; a group stops at 50
 *   - names and UPI IDs as the app has them
 *   - deleting an account: the groups it alone was in go; it leaves the rest,
 *     where its name becomes "Former member"; every place that says whose
 *     account it was is known, and the index that finds the groups it had
 *     left before is there (the emulator doesn't need one, Google does)
 *
 * Usage: node scripts/check-hub-server.mjs
 */
import { build } from 'esbuild'; // installed with Vite
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'wallette-hub-server-'));
const bundle = join(tmp, 'hub.mjs');
await build({ entryPoints: [join(root, 'functions', 'src', 'hub.ts')], outfile: bundle, bundle: true, platform: 'node', format: 'esm', logLevel: 'error',
  plugins: [{ name: 'js-to-ts', setup(b) { b.onResolve({ filter: /^\.\/.*\.js$/ }, a => ({ path: join(a.resolveDir, a.path.replace(/\.js$/, '.ts')) })); } }] });
const H = await import(pathToFileURL(bundle).href);
rmSync(tmp, { recursive: true, force: true });

let failures = 0;
let checks = 0;
const eq = (label, actual, expected) => {
  checks++;
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a !== e) { failures++; console.log(`  FAIL ${label}: got ${a}, expected ${e}`); }
};
const at = s => new Date(`${s}T12:00:00Z`);

// ── Codes ────────────────────────────────────────────────────────────────────
let seed = 7;
const code = H.newInviteCode(n => (seed = (seed * 31 + 11) % 9973) % n);
eq('a code is 10 characters from the unmistakable alphabet', H.looksLikeInviteCode(code), true);
eq('read back however it was typed', H.normalizeInviteCode(` ${code.slice(0, 4).toLowerCase()}-${code.slice(4)} `), code);
eq('not a code: too short', H.looksLikeInviteCode('ABCD2345'), false);
eq('not a code: a letter that could be misread', H.looksLikeInviteCode('ABCD2345O1'), false);
eq('not a code: not text', H.normalizeInviteCode(42), '');

// ── Invites ──────────────────────────────────────────────────────────────────
const made = at('2026-11-28');
const invite = { groupId: 'g1', memberId: null, createdBy: 'u1', createdAt: made.toISOString(), expiresAt: H.inviteExpiry(made) };
eq('an invite lasts 14 days', invite.expiresAt, at('2026-12-12').toISOString());
eq('works the day it is made', H.inviteState(invite, made), { ok: true });
eq('works on day 13', H.inviteState(invite, at('2026-12-11')), { ok: true });
eq('expired on day 14', H.inviteState(invite, at('2026-12-12')), { ok: false, reason: 'expired' });
eq('turned off', H.inviteState({ ...invite, revoked: true }, made), { ok: false, reason: 'revoked' });
eq('no such invite', H.inviteState(null, made), { ok: false, reason: 'not-found' });
const invites = [
  { ...invite, code: 'AAAAAAAAAA' },
  { ...invite, code: 'BBBBBBBBBB', memberId: 'm2' },
  { ...invite, code: 'CCCCCCCCCC', memberId: 'm3', revoked: true },
];
eq('the group link is shared again', H.reusableInvite(invites, null, at('2026-12-01')), 'AAAAAAAAAA');
eq('…and a friend\'s own link', H.reusableInvite(invites, 'm2', at('2026-12-01')), 'BBBBBBBBBB');
eq('not one that was turned off', H.reusableInvite(invites, 'm3', at('2026-12-01')), null);
eq('not one with less than a week left', H.reusableInvite(invites, null, at('2026-12-06')), null);
eq('spent invites: expired or turned off', H.spentInvites(invites, at('2026-12-01')).map(i => i.code), ['CCCCCCCCCC']);
eq('…all of them once expired', H.spentInvites(invites, at('2026-12-13')).length, 3);

// ── Names and UPI IDs ────────────────────────────────────────────────────────
eq('a name is trimmed to one line', H.cleanName('  Meera \n  S '), 'Meera S');
eq('…at most 40 characters', H.cleanName('x'.repeat(60))?.length, 40);
eq('…and not empty', H.cleanName('   '), null);
eq('a UPI ID, lower case', H.cleanUpi(' Meera.S@OkSBI '), 'meera.s@oksbi');
eq('not a UPI ID', H.cleanUpi('meera at oksbi'), null);

// ── Joining ──────────────────────────────────────────────────────────────────
const group = { name: 'Goa trip', kind: 'group', createdBy: 'u1', memberUids: ['u1'] };
const members = {
  a: { name: 'Asha', uid: 'u1', addedAt: '2026-11-28T09:00:00.000Z' },
  r: { name: 'Ravi', addedAt: '2026-11-28T09:00:00.001Z' },
  m: { name: 'Meera', addedAt: '2026-11-28T09:00:00.002Z' },
  k: { name: 'Kabir', left: true, addedAt: '2026-11-28T09:00:00.003Z' },
};
eq('friends who can be claimed, in the order added', H.openPlaceholders(members), [{ id: 'r', name: 'Ravi' }, { id: 'm', name: 'Meera' }]);
eq('claiming Ravi', H.planJoin(group, members, 'u2', { memberId: 'r' }), { ok: true, plan: { kind: 'claim', memberId: 'r' } });
eq('not someone who left', H.planJoin(group, members, 'u2', { memberId: 'k' }), { ok: false, reason: 'taken' });
eq('not someone with an account', H.planJoin(group, members, 'u2', { memberId: 'a' }), { ok: false, reason: 'taken' });
eq('not someone who isn\'t there', H.planJoin(group, members, 'u2', { memberId: 'zz' }), { ok: false, reason: 'taken' });
eq('joining with a name', H.planJoin(group, members, 'u2', { name: ' Dev ' }), { ok: true, plan: { kind: 'new', name: 'Dev' } });
eq('…which is needed', H.planJoin(group, members, 'u2', { name: '' }), { ok: false, reason: 'no-name' });
eq('already in the group', H.planJoin(group, members, 'u1', { memberId: 'r' }), { ok: true, plan: { kind: 'already', memberId: 'a' } });
const left = { ...members, k: { ...members.k, uid: 'u4' } };
eq('back to the member you left, whatever you picked', H.planJoin(group, left, 'u4', { memberId: 'r' }), { ok: true, plan: { kind: 'return', memberId: 'k' } });
const fifty = { name: 'Big', kind: 'group', createdBy: 'u1', memberUids: Array.from({ length: 50 }, (_, i) => `u${i}`) };
eq('a group of 50 accounts is full', H.planJoin(fifty, members, 'new', { name: 'Dev' }), { ok: false, reason: 'full' });
const crowd = Object.fromEntries(Array.from({ length: 50 }, (_, i) => [`p${i}`, { name: `P${i}`, addedAt: '' }]));
eq('…and one of 50 members takes nobody new', H.planJoin(group, crowd, 'u2', { name: 'Dev' }), { ok: false, reason: 'full' });
eq('…though a friend can still claim their place', H.planJoin(group, crowd, 'u2', { memberId: 'p3' }), { ok: true, plan: { kind: 'claim', memberId: 'p3' } });

const pair = { name: 'Ravi', kind: 'pair', createdBy: 'u1', memberUids: ['u1'] };
const pairMembers = { a: { name: 'Asha', uid: 'u1' }, r: { name: 'Ravi' } };
eq('a pair\'s friend claims the one place, whatever they picked', H.planJoin(pair, pairMembers, 'u2', { name: 'Someone' }), { ok: true, plan: { kind: 'claim', memberId: 'r' } });
eq('…and nobody else joins it', H.planJoin(pair, { ...pairMembers, r: { name: 'Ravi', uid: 'u2' } }, 'u3', { name: 'Dev' }), { ok: false, reason: 'pair-full' });
eq('…not even by picking the friend', H.planJoin(pair, { ...pairMembers, r: { name: 'Ravi', uid: 'u2' } }, 'u3', { memberId: 'r' }), { ok: false, reason: 'pair-full' });
eq('a pair is named after who invites', H.invitedTo(pair, pairMembers, 'u1'), 'Asha');
eq('a group by its name', H.invitedTo(group, members, 'u1'), 'Goa trip');

// ── Deleting an account ──────────────────────────────────────────────────────
eq('a group only you were in goes', H.forgetPlanFor(group, 'u1'), 'delete');
eq('you leave one others are in', H.forgetPlanFor({ ...group, memberUids: ['u1', 'u2'] }, 'u2'), 'leave');
eq('nothing for a group you\'re not in', H.forgetPlanFor(group, 'u9'), 'none');
{
  const named = (...names) => Object.fromEntries(names.map((name, i) => [`m${i}`, { name }]));
  eq('and your name goes: "Former member"', H.formerName(named('Asha', 'Ravi')), 'Former member');
  eq('…numbered when the group has one already', [H.formerName(named('Former member', 'Ravi')), H.formerName(named('Former member', 'Former member 2', 'Asha'))], ['Former member 2', 'Former member 3']);
  eq('…which someone\'s own words don\'t count towards', H.formerName(named('Former members club')), 'Former member');
}

{
  // What the rules let a group's documents hold that names an account (…By; paidBy is a member), against what the server clears.
  const rules = readFileSync(join(root, 'firestore.rules'), 'utf8');
  const names = (from, start) => { const at = from.indexOf(start); return at < 0 ? null : [...from.slice(at).match(/hasOnly\(\[([^\]]*)\]/)[1].matchAll(/'(\w+By)'/g)].map(m => m[1]).filter(f => f !== 'paidBy').sort(); };
  const group = rules.slice(rules.indexOf('match /hubGroups/{groupId}'), rules.indexOf('function hubCanConfirm'));
  const cleared = part => H.SAYS_WHOSE.filter(([p]) => p === part).map(([, field]) => field).sort();
  eq('every place that says whose account it was is cleared', [cleared('members'), cleared('items'), cleared('repeats')],
    [names(group, 'match /members/'), names(group, 'function hubItemShape'), names(group, 'function hubRepeatShape')]);
  eq('…and a reminder holds none', names(group, 'match /nudges/'), []);
  eq('…by a word that is no account\'s code', /^[a-z]+$/.test(H.FORMER_ACCOUNT) && H.FORMER_ACCOUNT.length < 20, true);

  const { fieldOverrides } = JSON.parse(readFileSync(join(root, 'firestore.indexes.json'), 'utf8'));
  const uid = fieldOverrides.find(f => f.collectionGroup === 'members' && f.fieldPath === 'uid')?.indexes ?? [];
  eq('a group they had left before is found by their member: the index is there', uid.some(i => i.queryScope === 'COLLECTION_GROUP' && i.order === 'ASCENDING'), true);
  eq('…beside the ones Firestore keeps by itself', uid.filter(i => i.queryScope === 'COLLECTION').map(i => i.order ?? i.arrayConfig).sort(), ['ASCENDING', 'CONTAINS', 'DESCENDING']);
}

// Every refusal has words for the app.
eq('every refusal says something', Object.values(H.INVITE_REFUSALS).every(t => typeof t === 'string' && t.length > 10), true);

console.log(failures ? `\n${failures} of ${checks} Hub server checks failed` : `\nAll ${checks} Hub server checks passed`);
process.exit(failures ? 1 : 0);
