/**
 * Family mode (docs/PLAN_1.9.0.md): the decisions the family functions make,
 * with no Firestore in them, so scripts/check-family.mjs can test them.
 *
 * families/{familyId}: name, createdBy, ownerUid, memberUids (at most 10),
 *   createdAt, updatedAt. The app creates it with itself as the one account;
 *   only the server adds accounts or changes the owner.
 * families/{familyId}/members/{uid}: name, role, share, shareFrom, joinedAt,
 *   updatedAt. A profile an account manages (from 1.9.0's second part) is a
 *   member too, {uid}~{pid}, role 'profile', with managedBy: it isn't in
 *   memberUids, and goes when its account leaves.
 * families/{familyId}/months/{uid}_{YYYY-MM}: what that member shares of
 *   that month, written by their own device (services/familyShare.ts).
 * familyInvites/{CODE} (server only): familyId, createdBy, createdAt,
 *   expiresAt, revoked?
 *
 * Invite codes, their 14 days and the reuse of a link with a week or more
 * left are Hub's (functions/src/hub.ts).
 */
import { DAY_MS } from './plans.js';
import { cleanName, INVITE_REUSE_DAYS } from './hub.js';

/** As the app and the rules have them (services/familyStore.ts LIMITS). */
export const MAX_FAMILY = 10;
/** How far back a member may share: this month and the 11 before it. */
export const SHARE_MONTHS_MAX = 12;

export type Share = 'none' | 'totals' | 'entries';
export const SHARES: readonly Share[] = ['none', 'totals', 'entries'];

export interface FamilyDoc {
  name: string;
  createdBy: string;
  ownerUid: string;
  memberUids: string[];
  createdAt?: string;
  updatedAt?: string;
}

export interface FamilyMemberDoc {
  name: string;
  role: 'owner' | 'member' | 'profile';
  /** A profile's account. */
  managedBy?: string;
  share: Share;
  shareFrom: string;
  /** 1.15.0: their net worth is in the household's (Vault › Family). */
  worth?: boolean;
  joinedAt: string;
  updatedAt?: string;
}

export interface FamilyInviteDoc {
  familyId: string;
  createdBy: string;
  createdAt: string;
  expiresAt: string;
  revoked?: boolean;
}

export type FamilyRefusal =
  | 'malformed' | 'not-found' | 'revoked' | 'expired' | 'gone' | 'full' | 'other-family' | 'no-name' | 'bad-share' | 'child';

/** What the app shows when a family link can't be used. */
export const FAMILY_REFUSALS: Record<FamilyRefusal, string> = {
  malformed: "That doesn't look like a Wall·ette family link.",
  'not-found': "That family link doesn't work. Ask for a new one.",
  revoked: 'That family link was turned off. Ask for a new one.',
  expired: 'That family link has expired. Links last 14 days: ask for a new one.',
  gone: 'That family no longer exists.',
  full: 'That family is full: it has 10 people.',
  'other-family': "You're in another family. Leave it first (Family → Settings), then open this link again.",
  'no-name': 'Add your name to join.',
  'bad-share': 'Choose what you share with the family.',
  child: "A child's account can only be in a family its parent or guardian is in.",
};

export const cleanShare = (raw: unknown): Share | null =>
  (SHARES as readonly unknown[]).includes(raw) ? (raw as Share) : null;

const MONTH = /^(\d{4})-(0[1-9]|1[0-2])$/;
const monthIndex = (y: number, m: number): number => y * 12 + m;
/** "YYYY-MM" of a month index (year × 12 + month, January 0). */
const monthOf = (i: number): string => `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`;

/**
 * The first month a member shares: the month they ask for, kept within the
 * last SHARE_MONTHS_MAX months. Their device's month is a day either side of
 * the server's (time zones), so one month ahead is allowed too. Without a
 * valid month, the server's month.
 */
export function cleanShareFrom(raw: unknown, now: Date): string {
  const nowIndex = monthIndex(now.getUTCFullYear(), now.getUTCMonth());
  const m = typeof raw === 'string' ? MONTH.exec(raw) : null;
  if (!m) return monthOf(nowIndex);
  const asked = monthIndex(Number(m[1]), Number(m[2]) - 1);
  const earliest = nowIndex - (SHARE_MONTHS_MAX - 1);
  return monthOf(Math.min(Math.max(asked, earliest), nowIndex + 1));
}

export type FamilyJoinPlan =
  | { kind: 'already' }
  | { kind: 'new'; name: string; share: Share; shareFrom: string };

/**
 * What joining does for this account: nothing if it's in this family
 * already; refused while it's in another family or this one is full.
 * `otherFamilies`: how many other families the account is in.
 */
export function planFamilyJoin(
  family: FamilyDoc,
  uid: string,
  otherFamilies: number,
  choice: { name?: unknown; share?: unknown; shareFrom?: unknown },
  now: Date,
): { ok: true; plan: FamilyJoinPlan } | { ok: false; reason: FamilyRefusal } {
  if (family.memberUids.includes(uid)) return { ok: true, plan: { kind: 'already' } };
  if (otherFamilies > 0) return { ok: false, reason: 'other-family' };
  if (family.memberUids.length >= MAX_FAMILY) return { ok: false, reason: 'full' };
  const name = cleanName(choice.name);
  if (!name) return { ok: false, reason: 'no-name' };
  const share = cleanShare(choice.share);
  if (!share) return { ok: false, reason: 'bad-share' };
  return { ok: true, plan: { kind: 'new', name, share, shareFrom: cleanShareFrom(choice.shareFrom, now) } };
}

/**
 * The member who has been in the family longest, after `uid`: who an
 * owner's family goes to when they leave. Ties go to the lower uid, so the
 * choice is the same every time.
 */
export function nextOwner(family: FamilyDoc, members: Record<string, FamilyMemberDoc>, uid: string): string | null {
  const others = family.memberUids.filter(u => u !== uid);
  if (!others.length) return null;
  return others
    .map(u => ({ u, at: members[u]?.joinedAt ?? '9999' }))
    .sort((a, b) => a.at.localeCompare(b.at) || a.u.localeCompare(b.u))[0].u;
}

export type LeavePlan =
  /** Not in the family. */
  | { kind: 'none' }
  /** The last one out: the family goes, with its months and invites. */
  | { kind: 'delete' }
  /** Out of the family; an owner hands it to `newOwner`. */
  | { kind: 'leave'; newOwner: string | null };

/** What leaving (or deleting the account) does to the family. */
export function planLeave(family: FamilyDoc, members: Record<string, FamilyMemberDoc>, uid: string): LeavePlan {
  if (!family.memberUids.includes(uid)) return { kind: 'none' };
  if (family.memberUids.length === 1) return { kind: 'delete' };
  return { kind: 'leave', newOwner: family.ownerUid === uid ? nextOwner(family, members, uid) : null };
}

export type RemoveRefusal = 'not-owner' | 'not-member' | 'self';

/** A profile's member key, {uid}~{pid}. */
export const isProfileKey = (id: string): boolean => /^[A-Za-z0-9]{1,40}~[A-Za-z0-9]{1,40}$/.test(id);

/**
 * Whether `actor` may take `target` out of the family: the owner, anyone but
 * themselves; a profile, the owner or the account that manages it.
 * `members`: the family's members, for profiles.
 */
export function canRemove(
  family: FamilyDoc,
  actor: string,
  target: string,
  members: Record<string, FamilyMemberDoc> = {},
): { ok: true } | { ok: false; reason: RemoveRefusal } {
  if (isProfileKey(target)) {
    const m = members[target];
    if (!m || m.role !== 'profile') return { ok: false, reason: 'not-member' };
    return family.ownerUid === actor || m.managedBy === actor ? { ok: true } : { ok: false, reason: 'not-owner' };
  }
  if (family.ownerUid !== actor) return { ok: false, reason: 'not-owner' };
  if (target === actor) return { ok: false, reason: 'self' };
  if (!family.memberUids.includes(target)) return { ok: false, reason: 'not-member' };
  return { ok: true };
}

/** The profiles `uid` manages in the family: they leave with it. */
export const profilesOf = (members: Record<string, FamilyMemberDoc>, uid: string): string[] =>
  Object.entries(members).filter(([, m]) => m.role === 'profile' && m.managedBy === uid).map(([id]) => id).sort();

/** A family link to share again instead of making another: working, with a week or more left. */
export function reusableFamilyInvite(invites: readonly (FamilyInviteDoc & { code: string })[], now: Date): string | null {
  const until = now.getTime() + INVITE_REUSE_DAYS * DAY_MS;
  const fit = invites
    .filter(i => !i.revoked && Date.parse(i.expiresAt) > until)
    .sort((a, b) => b.expiresAt.localeCompare(a.expiresAt));
  return fit[0]?.code ?? null;
}

/** What someone who opened a family link is told about it, before joining. */
export function familyPeek(
  family: FamilyDoc,
  members: Record<string, FamilyMemberDoc>,
  invite: FamilyInviteDoc,
  uid: string,
  otherFamilies: number,
): { name: string; invitedBy: string | null; people: number; already: boolean; full: boolean; inOther: boolean } {
  const already = family.memberUids.includes(uid);
  return {
    name: family.name,
    invitedBy: members[invite.createdBy]?.name ?? null,
    people: family.memberUids.length,
    already,
    full: !already && family.memberUids.length >= MAX_FAMILY,
    inOther: !already && otherFamilies > 0,
  };
}
