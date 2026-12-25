#!/usr/bin/env node
/**
 * Family mode on the server, without Firestore (functions/src/family.ts):
 *   - what each member may share, and from which month (12 months at most)
 *   - joining: once; refused when the family has 10, when the account is in
 *     another family, without a name or a share choice
 *   - leaving: the last one out deletes the family; an owner hands it to the
 *     member who has been in it longest
 *   - removing: the owner only, anyone but themselves
 *   - profiles ({uid}~{pid}): taken out by their account or the owner, never
 *     another member; an account's profiles go with it; never the owner
 *   - links: shared again while they have a week left; what a link tells
 *     someone before they join
 *
 * Usage: node scripts/check-family.mjs
 * The callables themselves: scripts/check-family-server.mjs (emulator).
 */
import { build } from 'esbuild'; // installed with Vite
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'wallette-family-'));
const bundle = join(tmp, 'family.mjs');
await build({ entryPoints: [join(root, 'functions', 'src', 'family.ts')], outfile: bundle, bundle: true, platform: 'node', format: 'esm', logLevel: 'error',
  plugins: [{ name: 'js-to-ts', setup(b) { b.onResolve({ filter: /^\.\/.*\.js$/ }, a => ({ path: join(a.resolveDir, a.path.replace(/\.js$/, '.ts')) })); } }] });
const F = await import(pathToFileURL(bundle).href);
rmSync(tmp, { recursive: true, force: true });

let failures = 0;
let checks = 0;
const eq = (label, actual, expected) => {
  checks++;
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a !== e) { failures++; console.log(`  FAIL ${label}: got ${a}, expected ${e}`); }
};

const now = new Date('2026-11-30T06:00:00Z');
const family = (uids, owner = uids[0]) => ({ name: 'The Raos', createdBy: uids[0], ownerUid: owner, memberUids: uids });
const member = (name, joinedAt, role = 'member') => ({ name, role, share: 'totals', shareFrom: '2026-11', joinedAt });

// ── Limits and choices ──
eq('ten accounts at most', F.MAX_FAMILY, 10);
eq('twelve months at most', F.SHARE_MONTHS_MAX, 12);
eq('share choices', F.SHARES, ['none', 'totals', 'entries']);
for (const s of ['none', 'totals', 'entries']) eq(`share ${s}`, F.cleanShare(s), s);
for (const s of ['all', '', null, undefined, 3, 'Totals']) eq(`no share ${JSON.stringify(s)}`, F.cleanShare(s), null);

// ── From which month ──
eq('this month', F.cleanShareFrom('2026-11', now), '2026-11');
eq('last 3 months', F.cleanShareFrom('2026-09', now), '2026-09');
eq('last 12 months', F.cleanShareFrom('2025-12', now), '2025-12');
eq('13 months back: the 12th', F.cleanShareFrom('2025-11', now), '2025-12');
eq('years back: the 12th', F.cleanShareFrom('2019-01', now), '2025-12');
eq('next month (a time zone ahead)', F.cleanShareFrom('2026-12', now), '2026-12');
eq('two months ahead: next month', F.cleanShareFrom('2027-01', now), '2026-12');
eq('no month: this month', F.cleanShareFrom(undefined, now), '2026-11');
for (const bad of ['2026-13', '2026-00', '26-11', '2026-1', '2026-11-01', 7]) eq(`bad month ${bad}`, F.cleanShareFrom(bad, now), '2026-11');
eq('across the new year', F.cleanShareFrom('2026-02', new Date('2027-01-15T00:00:00Z')), '2026-02');
eq('across the new year, 13 back', F.cleanShareFrom('2026-01', new Date('2027-01-15T00:00:00Z')), '2026-02');

// ── Joining ──
const choice = { name: '  Asha   Rao ', share: 'entries', shareFrom: '2026-09' };
eq('a new member', F.planFamilyJoin(family(['a']), 'b', 0, choice, now),
  { ok: true, plan: { kind: 'new', name: 'Asha Rao', share: 'entries', shareFrom: '2026-09' } });
eq('already in it', F.planFamilyJoin(family(['a', 'b']), 'b', 0, choice, now), { ok: true, plan: { kind: 'already' } });
eq('already in it, though in another too', F.planFamilyJoin(family(['a', 'b']), 'b', 1, choice, now), { ok: true, plan: { kind: 'already' } });
eq('in another family', F.planFamilyJoin(family(['a']), 'b', 1, choice, now), { ok: false, reason: 'other-family' });
const nine = Array.from({ length: 9 }, (_, i) => `u${i}`);
eq('the tenth joins', F.planFamilyJoin(family(nine), 'b', 0, choice, now).ok, true);
eq('the eleventh is refused', F.planFamilyJoin(family([...nine, 'u9']), 'b', 0, choice, now), { ok: false, reason: 'full' });
eq('no name', F.planFamilyJoin(family(['a']), 'b', 0, { ...choice, name: '   ' }, now), { ok: false, reason: 'no-name' });
eq('no share', F.planFamilyJoin(family(['a']), 'b', 0, { ...choice, share: 'everything' }, now), { ok: false, reason: 'bad-share' });
eq('a long name is cut to 40', F.planFamilyJoin(family(['a']), 'b', 0, { ...choice, name: 'x'.repeat(60) }, now).plan.name.length, 40);
eq('no month: this month', F.planFamilyJoin(family(['a']), 'b', 0, { name: 'B', share: 'none' }, now).plan.shareFrom, '2026-11');

// ── Leaving ──
const members = {
  a: member('Asha', '2026-11-01T00:00:00Z', 'owner'),
  b: member('Bala', '2026-11-03T00:00:00Z'),
  c: member('Chitra', '2026-11-02T00:00:00Z'),
};
eq('not in it', F.planLeave(family(['a', 'b']), members, 'z'), { kind: 'none' });
eq('the last one out', F.planLeave(family(['a']), members, 'a'), { kind: 'delete' });
eq('a member leaves', F.planLeave(family(['a', 'b', 'c']), members, 'b'), { kind: 'leave', newOwner: null });
eq('the owner hands over to the longest in', F.planLeave(family(['a', 'b', 'c']), members, 'a'), { kind: 'leave', newOwner: 'c' });
eq('an owner who isn\'t the starter', F.planLeave(family(['a', 'b', 'c'], 'b'), members, 'b'), { kind: 'leave', newOwner: 'a' });
eq('a tie goes to the lower id', F.nextOwner(family(['a', 'y', 'x']), { y: member('Y', '2026-11-05'), x: member('X', '2026-11-05') }, 'a'), 'x');
eq('a member with no record comes last', F.nextOwner(family(['a', 'q', 'b']), members, 'a'), 'b');
eq('nobody else', F.nextOwner(family(['a']), members, 'a'), null);

// ── Removing ──
eq('the owner removes', F.canRemove(family(['a', 'b']), 'a', 'b'), { ok: true });
eq('a member can\'t', F.canRemove(family(['a', 'b', 'c']), 'b', 'c'), { ok: false, reason: 'not-owner' });
eq('not themselves', F.canRemove(family(['a', 'b']), 'a', 'a'), { ok: false, reason: 'self' });
eq('someone not in it', F.canRemove(family(['a', 'b']), 'a', 'z'), { ok: false, reason: 'not-member' });

// ── Profiles an account manages ──
const withProfiles = { ...members, 'a~amma': { name: 'Amma', role: 'profile', managedBy: 'a', share: 'totals', shareFrom: '2026-11', joinedAt: '2026-11-04' }, 'b~riya': { name: 'Riya', role: 'profile', managedBy: 'b', share: 'none', shareFrom: '2026-11', joinedAt: '2026-11-05' } };
eq('a profile\'s key', [F.isProfileKey('a~amma'), F.isProfileKey('a'), F.isProfileKey('a~'), F.isProfileKey('a~b~c'), F.isProfileKey('a/b~c')], [true, false, false, false, false]);
eq('the owner takes out a profile', F.canRemove(family(['a', 'b', 'c']), 'a', 'b~riya', withProfiles), { ok: true });
eq('its account takes it out', F.canRemove(family(['a', 'b', 'c']), 'b', 'b~riya', withProfiles), { ok: true });
eq('another member can\'t', F.canRemove(family(['a', 'b', 'c']), 'c', 'b~riya', withProfiles), { ok: false, reason: 'not-owner' });
eq('a profile not in it', F.canRemove(family(['a', 'b']), 'a', 'a~zzz', withProfiles), { ok: false, reason: 'not-member' });
eq('an account isn\'t a profile', F.canRemove(family(['a', 'b']), 'a', 'b~x', { 'b~x': { ...members.b } }), { ok: false, reason: 'not-member' });
eq('the profiles an account manages', [F.profilesOf(withProfiles, 'a'), F.profilesOf(withProfiles, 'b'), F.profilesOf(withProfiles, 'c')], [['a~amma'], ['b~riya'], []]);
eq('profiles don\'t take over a family', F.nextOwner(family(['a', 'b']), withProfiles, 'a'), 'b');

// ── Links ──
const day = 24 * 60 * 60 * 1000;
const link = (code, daysLeft, revoked) => ({ code, familyId: 'f', createdBy: 'a', createdAt: now.toISOString(), expiresAt: new Date(now.getTime() + daysLeft * day).toISOString(), ...(revoked ? { revoked: true } : {}) });
eq('a link with 10 days left comes back', F.reusableFamilyInvite([link('AAAAAAAAAA', 10)], now), 'AAAAAAAAAA');
eq('one with 6 days left doesn\'t', F.reusableFamilyInvite([link('AAAAAAAAAA', 6)], now), null);
eq('a turned-off one doesn\'t', F.reusableFamilyInvite([link('AAAAAAAAAA', 13, true)], now), null);
eq('the one with longest left', F.reusableFamilyInvite([link('AAAAAAAAAA', 9), link('BBBBBBBBBB', 12)], now), 'BBBBBBBBBB');
eq('none', F.reusableFamilyInvite([], now), null);

// ── What a link says ──
const invite = link('AAAAAAAAAA', 14);
eq('before joining', F.familyPeek(family(['a', 'b']), members, invite, 'z', 0),
  { name: 'The Raos', invitedBy: 'Asha', people: 2, already: false, full: false, inOther: false });
eq('already in it', F.familyPeek(family(['a', 'z']), members, invite, 'z', 1).already, true);
eq('already in it: not "full" or "in another"', [F.familyPeek(family([...nine, 'z']), members, invite, 'z', 1).full, F.familyPeek(family(['a', 'z']), members, invite, 'z', 1).inOther], [false, false]);
eq('full', F.familyPeek(family([...nine, 'u9']), members, invite, 'z', 0).full, true);
eq('in another family', F.familyPeek(family(['a']), members, invite, 'z', 1).inOther, true);
eq('who sent it has left', F.familyPeek(family(['b']), { b: members.b }, invite, 'z', 0).invitedBy, null);

// Every refusal has words for the app.
eq('every refusal says something', Object.values(F.FAMILY_REFUSALS).every(t => typeof t === 'string' && t.length > 10), true);
eq('a refusal for each reason', Object.keys(F.FAMILY_REFUSALS).sort(),
  ['bad-share', 'child', 'expired', 'full', 'gone', 'malformed', 'no-name', 'not-found', 'other-family', 'revoked']);

console.log(failures ? `\n${failures} of ${checks} family server checks failed` : `\nAll ${checks} family server checks passed`);
process.exit(failures ? 1 : 0);
