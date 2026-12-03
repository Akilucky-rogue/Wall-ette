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
 * A child's (under 18) wallet hands over only with its parent's or
 * guardian's consent, and only once config/app.childAccounts is on (the
 * terms that let under-18s have an account are live): the person making the
 * link says they are 18 or over and the child's parent or lawful guardian,
 * and agrees to the child having an account of their own. The link records
 * it (child, consentAt), and once taken it stays as the record of that
 * consent for as long as the child's account exists, even if the parent's
 * goes first (docs: "Under-18 users: terms and privacy draft").
 *
 *   handovers/{code}: from, fromName, profile, name, createdAt, expiresAt,
 *     child?, consentAt?, usedBy?, state? ('moving' | 'done'), copied?, doneAt?
 */
import { INVITE_REUSE_DAYS, inviteState } from './hub.js';

const DAY_MS = 24 * 60 * 60 * 1000;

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
  /**
   * For a child (under 18): whoever made it said they are 18 or over and the
   * child's parent or lawful guardian, and gave their consent.
   */
  child?: boolean;
  /** When they gave it (the last time they sent the link). */
  consentAt?: string;
  /** The account taking it, once it's begun. */
  usedBy?: string;
  state?: 'moving' | 'done';
  /** The entries and settings are across (a second try skips them). */
  copied?: boolean;
  doneAt?: string;
}

export type HandoverRefusal =
  | 'malformed' | 'not-found' | 'revoked' | 'expired' | 'taken' | 'own' | 'not-empty' | 'not-family' | 'no-profile' | 'no-name' | 'done'
  | 'no-consent' | 'child-closed';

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
  'no-consent': "To hand over a child's wallet, confirm that you're their parent or guardian and that you agree.",
  'child-closed': "A wallet for someone under 18 can't be handed over yet.",
};

/**
 * What a request to make a link is for: someone 18 or over, or a child,
 * which needs the switch on (config/app.childAccounts) and the consent box
 * ticked.
 */
export function linkKind(
  data: { child?: unknown; consent?: unknown },
  childAccounts: boolean,
): { ok: true; child: boolean } | { ok: false; reason: 'no-consent' | 'child-closed' } {
  if (data.child !== true) return { ok: true, child: false };
  if (!childAccounts) return { ok: false, reason: 'child-closed' };
  if (data.consent !== true) return { ok: false, reason: 'no-consent' };
  return { ok: true, child: true };
}

/**
 * A profile's link to send again instead of making another: nobody has
 * begun taking it, it isn't stopped, it has a week or more left, and it's
 * for the same kind of person (a child's or not).
 */
export function reusableHandover<T extends HandoverDoc>(links: readonly T[], child: boolean, now: Date): T | null {
  const until = now.getTime() + INVITE_REUSE_DAYS * DAY_MS;
  return links.find(l => !l.usedBy && !l.revoked && !!l.child === child && Date.parse(l.expiresAt) > until) ?? null;
}

/**
 * A profile's links to tidy before making a new one: untaken, and stopped,
 * expired or for the other kind of person, so a child's wallet never has an
 * adult's link waiting beside it (or the other way round).
 */
export function spentHandovers<T extends HandoverDoc>(links: readonly T[], child: boolean, now: Date): T[] {
  return links.filter(l => !l.usedBy && (!!l.revoked || Date.parse(l.expiresAt) <= now.getTime() || !!l.child !== child));
}

/**
 * Whether a link stays when the account that made it is deleted: a child's
 * that was taken is the record of the parent's consent, kept while the
 * child's account exists (deleting that account deletes it).
 */
export const keptAfterMakerLeaves = (link: Pick<HandoverDoc, 'child' | 'usedBy'>): boolean => !!link.child && !!link.usedBy;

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
  // 1.15.0: the wallet's own categories (its fields under a group).
  'ownFields',
] as const;

/**
 * From 1.15.0 the wallet's ledger settings move with it too (settings/ledger:
 * what money awaiting evidence turned out to be, cash counts, values set,
 * loans' and deposits' terms, interest certificates, holdings, TDS, the
 * budget plan and the months' log), in place of any the account had: its
 * wallet is empty, and these describe the wallet's entries.
 */
export const takenLedger = (wallet: Record<string, unknown> | undefined): Record<string, unknown> | null =>
  wallet && Object.keys(wallet).length ? { ...wallet } : null;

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

/** What the link says before it's taken; `child`: its parent or guardian has agreed for the person taking it. */
export function peekOf(invite: HandoverDoc, facts: { entries: number; first: string | null; accounts: number }) {
  return { fromName: invite.fromName, name: invite.name, expiresAt: invite.expiresAt, child: !!invite.child, ...facts };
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
