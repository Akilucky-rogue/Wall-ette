/**
 * Handing a family member's profile over to their own account (from 1.13.0;
 * docs: "Plan Shared, profiles and money terms" §4, decision 3). The
 * decisions the hand-over functions in index.ts make, with no Firestore, so
 * scripts/check-handover.mjs can check them.
 *
 * The person who manages the profile makes a link (/app/handover/<CODE>, 14
 * days, for one person). Whoever opens it with an account whose own wallet
 * is still empty takes the wallet: its entries, accounts, budgets and rules
 * become that account's own, its place in the family becomes theirs, any
 * share of it ends, and the profile leaves the account that managed it.
 *
 *   handovers/{code}: from, fromName, profile, name, createdAt, expiresAt,
 *     usedBy?, state? ('moving' | 'done'), copied?, doneAt?
 */
import { inviteState } from './hub.js';

export interface HandoverDoc {
  /** The account that manages the profile. */
  from: string;
  /** How the person taking it sees them. */
  fromName: string;
  profile: string;
  /** The profile's name: the person it's for. */
  name: string;
  createdAt: string;
  expiresAt: string;
  revoked?: boolean;
  /** The account taking it, once it's begun. */
  usedBy?: string;
  state?: 'moving' | 'done';
  /** The entries and settings are across (a second try skips them). */
  copied?: boolean;
  doneAt?: string;
}

export type HandoverRefusal =
  | 'malformed' | 'not-found' | 'revoked' | 'expired' | 'taken' | 'own' | 'not-empty' | 'not-family' | 'no-profile' | 'no-name' | 'done';

export const HANDOVER_REFUSALS: Record<HandoverRefusal, string> = {
  malformed: "That doesn't look like a Wall·ette link. Check it was copied whole.",
  'not-found': "That link doesn't work. Ask for a new one.",
  revoked: 'That link was stopped. Ask for a new one.',
  expired: 'That link has expired. Ask for a new one.',
  taken: 'Someone else has already taken this wallet.',
  own: "That's your own link: send it to the person the wallet is for, to open with their own account.",
  'not-empty': "This account already has entries of its own, so it can't take another wallet. Open the link with a new account, or ask for the wallet to be shared instead.",
  'not-family': "Only a family member's wallet can be handed over; a business's or an HUF's stays with you.",
  'no-profile': "That wallet isn't one you manage any more.",
  'no-name': 'Add your name as they know you.',
  done: 'This wallet is already yours.',
};

/**
 * Whether a link can be taken by this account now: it works and nobody else
 * has begun taking it (the same account may try again after a failure).
 */
export function handoverState(
  invite: HandoverDoc | null,
  uid: string,
  now: Date,
): { ok: true; again: boolean } | { ok: false; reason: HandoverRefusal } {
  if (!invite) return { ok: false, reason: 'not-found' };
  if (invite.from === uid) return { ok: false, reason: 'own' };
  if (invite.usedBy) {
    if (invite.usedBy !== uid) return { ok: false, reason: 'taken' };
    return invite.state === 'done' ? { ok: false, reason: 'done' } : { ok: true, again: true };
  }
  const state = inviteState(invite, now);
  return state.ok ? { ok: true, again: false } : { ok: false, reason: state.reason };
}

/** A profile's type, as stored (none is family). */
export const handsOver = (profile: { type?: unknown } | undefined): boolean => !profile?.type || profile.type === 'family';

/**
 * A wallet's own settings, which move with it. The account's own stay with
 * the account taking it: its name in Wall·ette, set-up, two-step sign-in,
 * Split shares.
 */
export const WALLET_FIELDS = [
  'currency', 'payeeRules', 'importReceipts', 'dailyLimit', 'budgets', 'savingsGoal', 'openingBalance',
  'openingBalanceAsOf', 'accounts', 'notPaired', 'payDay',
] as const;

/**
 * The settings the account taking the wallet ends up with: its own, with the
 * wallet's in place of any it had, kept by month, set up (it has entries
 * now), and the profile's name as its name if it had none.
 */
export function takenPreferences(
  wallet: Record<string, unknown>,
  mine: Record<string, unknown>,
  profileName: string,
  now: Date,
): Record<string, unknown> {
  const out: Record<string, unknown> = { ...mine };
  for (const f of WALLET_FIELDS) {
    if (f in wallet) out[f] = wallet[f];
    else delete out[f];
  }
  out.entriesIn = 'months';
  const onboarding = mine.onboarding as { done?: unknown } | undefined;
  if (!onboarding || onboarding.done !== true) out.onboarding = { version: 1, done: true, at: now.toISOString(), listDismissed: false };
  if (typeof mine.profileName !== 'string' || !mine.profileName.trim()) out.profileName = profileName;
  return out;
}

/**
 * Whether an account's own wallet is empty enough to take one: no month with
 * an entry, and nothing in the old one-document-per-entry layout.
 */
export const walletEmpty = (monthEntryCounts: readonly number[], oldEntries: number): boolean =>
  oldEntries === 0 && monthEntryCounts.every(n => n === 0);

/** What the link says before it's taken. */
export function peekOf(invite: HandoverDoc, facts: { entries: number; first: string | null; accounts: number }) {
  return { fromName: invite.fromName, name: invite.name, expiresAt: invite.expiresAt, ...facts };
}

/**
 * A family member's months as the account taking the wallet's: the same
 * months under its uid. `docs`: the family's month documents of the profile.
 */
export function rekeyedMonths(
  docs: readonly { id: string; data: Record<string, unknown> }[],
  uid: string,
): { id: string; data: Record<string, unknown> }[] {
  return docs
    .filter(d => typeof d.data.month === 'string' && /^\d{4}-\d{2}$/.test(d.data.month as string))
    .map(d => ({ id: `${uid}_${d.data.month as string}`, data: { ...d.data, member: uid } }));
}
