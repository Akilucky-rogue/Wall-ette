/**
 * Hub invites (docs/PLAN_1.7.0_HUB.md): the decisions the functions make,
 * with no Firestore in them, so scripts/check-hub-server.mjs can test them.
 *
 * hubInvites/{CODE} (server only):
 *   groupId, memberId (the placeholder it's for, or null for anyone),
 *   createdBy, createdAt, expiresAt, revoked?
 *
 * A friend who opens an invite either claims a placeholder (a member with a
 * name and no account), comes back to the member they left, or joins as a
 * new member. A pair (a group of two) has room for its one friend only.
 */
import { CODE_ALPHABET, DAY_MS } from './plans.js';

export const INVITE_DAYS = 14;
/** An invite is shared again (not replaced) while it has this long left. */
export const INVITE_REUSE_DAYS = 7;
export const INVITE_CODE_LENGTH = 10;
/** As the app and the rules have them (services/hubStore.ts LIMITS). */
export const MAX_MEMBERS = 50;
export const NAME_MAX = 40;
export const UPI_MAX = 100;

export interface InviteDoc {
  groupId: string;
  memberId: string | null;
  createdBy: string;
  createdAt: string;
  expiresAt: string;
  revoked?: boolean;
}

export interface GroupDoc {
  name: string;
  kind: 'group' | 'pair';
  createdBy: string;
  memberUids: string[];
}

export interface MemberDoc {
  name: string;
  uid?: string;
  upi?: string;
  left?: boolean;
  addedBy?: string;
  addedAt?: string;
}

export type InviteRefusal =
  | 'malformed' | 'not-found' | 'revoked' | 'expired' | 'gone' | 'full' | 'taken' | 'pair-full' | 'no-name';

/** What the app shows when an invite can't be used. */
export const INVITE_REFUSALS: Record<InviteRefusal, string> = {
  malformed: "That doesn't look like a Wall·ette invite link.",
  'not-found': "That invite link doesn't work. Ask for a new one.",
  revoked: 'That invite link was turned off. Ask for a new one.',
  expired: 'That invite link has expired. Invite links last 14 days: ask for a new one.',
  gone: 'That group no longer exists.',
  full: 'That group is full: it has 50 people.',
  taken: 'Someone else has joined as that person. Pick another, or join with your own name.',
  'pair-full': 'Someone else has already joined. Ask your friend for a new link.',
  'no-name': 'Add your name to join.',
};

/** "k7qm 2xpa-hd" → "K7QM2XPAHD". */
export const normalizeInviteCode = (raw: unknown): string =>
  typeof raw === 'string' ? raw.toUpperCase().replace(/[^A-Z0-9]/g, '') : '';

export const looksLikeInviteCode = (code: string): boolean =>
  code.length === INVITE_CODE_LENGTH && [...code].every(c => CODE_ALPHABET.includes(c));

/** A new code; `random(n)` returns an integer in [0, n). */
export function newInviteCode(random: (n: number) => number): string {
  let out = '';
  for (let i = 0; i < INVITE_CODE_LENGTH; i++) out += CODE_ALPHABET[random(CODE_ALPHABET.length)];
  return out;
}

export const inviteExpiry = (now: Date): string => new Date(now.getTime() + INVITE_DAYS * DAY_MS).toISOString();

/** Whether an invite can be used now. */
/** What every invite has, Hub's and families' (functions/src/family.ts). */
export type InviteTiming = Pick<InviteDoc, 'expiresAt' | 'revoked'>;

export function inviteState(invite: InviteTiming | null, now: Date): { ok: true } | { ok: false; reason: 'not-found' | 'revoked' | 'expired' } {
  if (!invite) return { ok: false, reason: 'not-found' };
  if (invite.revoked) return { ok: false, reason: 'revoked' };
  if (Date.parse(invite.expiresAt) <= now.getTime()) return { ok: false, reason: 'expired' };
  return { ok: true };
}

/**
 * An invite of the group's to share again instead of making another: the
 * same placeholder (or the same "anyone" link), still working, with at
 * least INVITE_REUSE_DAYS left.
 */
export function reusableInvite(invites: readonly (InviteDoc & { code: string })[], memberId: string | null, now: Date): string | null {
  const until = now.getTime() + INVITE_REUSE_DAYS * DAY_MS;
  const fit = invites
    .filter(i => (i.memberId ?? null) === memberId && !i.revoked && Date.parse(i.expiresAt) > until)
    .sort((a, b) => b.expiresAt.localeCompare(a.expiresAt));
  return fit[0]?.code ?? null;
}

/** Invites past their use: expired or turned off, to tidy away. */
export const spentInvites = <T extends InviteTiming>(invites: readonly T[], now: Date): T[] =>
  invites.filter(i => i.revoked || Date.parse(i.expiresAt) <= now.getTime());

/** A name as members have them: trimmed, one line, at most NAME_MAX characters; null if empty. */
export function cleanName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const s = raw.replace(/\s+/g, ' ').trim().slice(0, NAME_MAX).trim();
  return s || null;
}

/** A UPI ID as the app accepts it (services/hub.ts cleanUpi); null otherwise. */
export function cleanUpi(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const s = raw.trim().toLowerCase();
  return s.length <= UPI_MAX && /^[a-z0-9.\-_]{2,256}@[a-z][a-z0-9.\-]{1,63}$/.test(s) ? s : null;
}

/** Placeholders a friend can claim: no account, not left, in the order they were added. */
export function openPlaceholders(members: Record<string, MemberDoc>): { id: string; name: string }[] {
  return Object.entries(members)
    .filter(([, m]) => !m.uid && !m.left)
    .sort(([a, x], [b, y]) => (x.addedAt ?? '').localeCompare(y.addedAt ?? '') || a.localeCompare(b))
    .map(([id, m]) => ({ id, name: m.name }));
}

/** Members still in the group. */
const activeCount = (members: Record<string, MemberDoc>): number =>
  Object.values(members).filter(m => !m.left).length;

export type JoinPlan =
  /** Already in the group: nothing to do. */
  | { kind: 'already'; memberId: string | null }
  /** Their member left the group earlier: back in, with its history. */
  | { kind: 'return'; memberId: string }
  /** A placeholder becomes theirs. */
  | { kind: 'claim'; memberId: string }
  /** A new member with their name. */
  | { kind: 'new'; name: string };

/**
 * What joining does for this account, given the choice it made: a
 * placeholder to claim (`memberId`) or a name to join with.
 */
export function planJoin(
  group: GroupDoc,
  members: Record<string, MemberDoc>,
  uid: string,
  choice: { memberId?: unknown; name?: unknown },
): { ok: true; plan: JoinPlan } | { ok: false; reason: InviteRefusal } {
  const own = Object.entries(members).find(([, m]) => m.uid === uid);
  if (group.memberUids.includes(uid)) return { ok: true, plan: { kind: 'already', memberId: own?.[0] ?? null } };
  if (group.memberUids.length >= MAX_MEMBERS) return { ok: false, reason: 'full' };
  if (own) {
    if (own[1].left && activeCount(members) >= MAX_MEMBERS) return { ok: false, reason: 'full' };
    return { ok: true, plan: { kind: 'return', memberId: own[0] } };
  }
  if (typeof choice.memberId === 'string' && choice.memberId) {
    const m = members[choice.memberId];
    if (!m || m.left) return { ok: false, reason: 'taken' };
    if (m.uid) return { ok: false, reason: group.kind === 'pair' ? 'pair-full' : 'taken' };
    return { ok: true, plan: { kind: 'claim', memberId: choice.memberId } };
  }
  if (group.kind === 'pair') {
    // A pair's one friend claims the placeholder; nobody else joins it.
    const open = openPlaceholders(members);
    return open.length ? { ok: true, plan: { kind: 'claim', memberId: open[0].id } } : { ok: false, reason: 'pair-full' };
  }
  const name = cleanName(choice.name);
  if (!name) return { ok: false, reason: 'no-name' };
  if (activeCount(members) >= MAX_MEMBERS) return { ok: false, reason: 'full' };
  return { ok: true, plan: { kind: 'new', name } };
}

/** How a group is named to someone invited to it: a pair by the person who invites. */
export function invitedTo(group: GroupDoc, members: Record<string, MemberDoc>, invitedBy: string): string {
  if (group.kind !== 'pair') return group.name;
  return Object.values(members).find(m => m.uid === invitedBy)?.name ?? group.name;
}

/**
 * Deleting an account: what happens to each of its groups. A group nobody
 * else has joined goes, items and all. In any other, the account comes off
 * the group and its member stays, marked as left, with no name, account or
 * UPI ID of theirs (formerName), so the others keep their history. A group it
 * had left before is 'none' here: forgetHub finds those by their member.
 */
export function forgetPlanFor(group: GroupDoc, uid: string): 'delete' | 'leave' | 'none' {
  if (!group.memberUids.includes(uid)) return 'none';
  return group.memberUids.length === 1 ? 'delete' : 'leave';
}

/** What stands in place of an account that's gone, where a group says whose it was (createdBy, updatedBy, addedBy). */
export const FORMER_ACCOUNT = 'former';
/** Every place a group says so, besides its own createdBy. */
export const SAYS_WHOSE = [
  ['members', 'addedBy'], ['items', 'createdBy'], ['items', 'updatedBy'], ['repeats', 'createdBy'], ['repeats', 'updatedBy'],
] as const;

const FORMER = 'Former member';
/** What a group calls someone whose account is gone; numbered when it already has one. */
export function formerName(members: Readonly<Record<string, Pick<MemberDoc, 'name'>>>): string {
  const had = Object.values(members).filter(m => /^Former member( \d+)?$/.test(m.name)).length;
  return had ? `${FORMER} ${had + 1}` : FORMER;
}
