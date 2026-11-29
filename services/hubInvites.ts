/**
 * Hub invites in the app (docs/PLAN_1.7.0_HUB.md): links to a group that a
 * member sends to friends themselves (WhatsApp, the share sheet), so no
 * phone number or contact reaches Wall·ette. The server decides everything
 * (functions/src/index.ts hubInvite, hubInvitePeek, hubJoin,
 * hubRevokeInvite); its refusals are written for people and shown as they
 * are.
 *
 * A link is https://wall-ette.com/app/join/<CODE>. From 1.8.0 it opens the
 * Android app straight away when it's on the phone (Android App Links:
 * android/assetlinks.json, served at wall-ette.com/.well-known/); otherwise
 * the web app, which offers the Android app (wallette://join/<CODE>,
 * AndroidManifest.xml). Either way the code waits here until the person has
 * signed in, then Hub shows the invite.
 */
import { Capacitor } from '@capacitor/core';
import { callError, callFunction } from './functions';
import { skipLockOnce } from '../utils/externalFlow';

export const INVITE_DAYS = 14;
const CODE_LENGTH = 10;
const PENDING_KEY = 'hubJoinCode';
/** Invites already shown, so the link the Android app was launched with doesn't come back after a reload. */
const SEEN_KEY = 'hubJoinSeen';
/** An invite opened but not acted on is forgotten after a day. */
const PENDING_MS = 24 * 60 * 60 * 1000;

/** The code in an invite link (https or wallette://), or null. */
export function inviteCodeFrom(url: string | null | undefined): string | null {
  if (!url) return null;
  const m = /(?:^wallette:\/\/join\/|\/join\/)([A-Za-z0-9-]{8,24})\/?(?:[?#].*)?$/i.exec(url.trim());
  if (!m) return null;
  const code = m[1].toUpperCase().replace(/[^A-Z0-9]/g, '');
  return code.length === CODE_LENGTH ? code : null;
}

/** The same invite, opened in the Android app (or Google Play without it). */
export function appLinkFor(code: string, playStoreUrl: string): string {
  return `intent://join/${code}#Intent;scheme=wallette;S.browser_fallback_url=${encodeURIComponent(playStoreUrl)};end`;
}

// ── The invite waiting for sign-in ───────────────────────────────────────────

const listeners = new Set<() => void>();
let pending: string | null = readPending();

function readPending(): string | null {
  try {
    const raw = localStorage.getItem(PENDING_KEY);
    if (!raw) return null;
    const { code, at } = JSON.parse(raw) as { code?: string; at?: number };
    if (typeof code !== 'string' || typeof at !== 'number' || Date.now() - at > PENDING_MS) {
      localStorage.removeItem(PENDING_KEY);
      return null;
    }
    return code;
  } catch {
    return null;
  }
}

function seen(): string[] {
  try {
    const list = JSON.parse(localStorage.getItem(SEEN_KEY) ?? '[]');
    return Array.isArray(list) ? list.filter((c): c is string => typeof c === 'string') : [];
  } catch {
    return [];
  }
}

/**
 * Keeps an invite until the person has signed in. `launch`: the link the
 * Android app was started with, which it reports again after every reload;
 * one already shown is let go.
 */
export function setPendingInvite(code: string, o: { launch?: boolean } = {}): void {
  if (o.launch && seen().includes(code)) return;
  pending = code;
  try { localStorage.setItem(PENDING_KEY, JSON.stringify({ code, at: Date.now() })); } catch { /* private mode: this run only */ }
  listeners.forEach(l => l());
}

export function clearPendingInvite(): void {
  const code = pending;
  pending = null;
  try {
    localStorage.removeItem(PENDING_KEY);
    if (code) localStorage.setItem(SEEN_KEY, JSON.stringify([code, ...seen().filter(c => c !== code)].slice(0, 20)));
  } catch { /* storage unavailable */ }
  listeners.forEach(l => l());
}

export const pendingInvite = (): string | null => pending;

export function onPendingInvite(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/**
 * On the web, an invite link opened the app at /app/join/<CODE>: keep the
 * code and put the address back to the app's own, so a reload doesn't open
 * the invite again. Returns the code, if there was one.
 */
export function takeInviteFromAddress(): string | null {
  if (Capacitor.isNativePlatform()) return null;
  const code = inviteCodeFrom(window.location.pathname);
  if (!code) return null;
  setPendingInvite(code);
  try { window.history.replaceState(window.history.state, '', import.meta.env.BASE_URL); } catch { /* keeps the address */ }
  return code;
}

// ── The server ───────────────────────────────────────────────────────────────

export type Outcome<T> = ({ ok: true } & T) | { ok: false; message: string };

async function call<T extends object>(name: string, data: unknown): Promise<Outcome<T>> {
  try {
    const r = await callFunction<{ ok?: boolean; message?: string } & T>(name, data);
    if (r && r.ok === false) return { ok: false, message: r.message ?? "That didn't work." };
    return { ok: true, ...r } as Outcome<T>;
  } catch (e) {
    return { ok: false, message: callError(e) };
  }
}

export interface InviteLink { code: string; link: string; expiresAt: string }

/** A link to the group, for anyone or for one friend who hasn't joined. */
export const makeInvite = (groupId: string, memberId?: string | null) =>
  call<InviteLink>('hubInvite', { groupId, memberId: memberId ?? null });

export interface InvitePeek {
  groupId: string;
  kind: 'group' | 'pair';
  /** The group's name; a pair is named after who invited you. */
  name: string;
  invitedBy: string | null;
  /** Friends who haven't joined: one of them may be you. */
  placeholders: { id: string; name: string }[];
  /** The friend the link was made for, if they're still to join. */
  suggested: string | null;
  already: boolean;
  /** You left this group as this person: joining brings you back. */
  returning: string | null;
  people: number;
}

export const peekInvite = (code: string) => call<InvitePeek>('hubInvitePeek', { code });

export interface JoinChoice { memberId?: string; name?: string; upi?: string }

export const joinGroup = (code: string, choice: JoinChoice) =>
  call<{ groupId: string; already?: boolean }>('hubJoin', { code, ...choice });

/** Turns off every invite link the group has. */
export const turnOffInvites = (groupId: string) => call<{ revoked: number }>('hubRevokeInvite', { groupId });

/**
 * What a member sends with a link. It goes from their own phone, so it
 * needn't say who it's from.
 */
export function inviteMessage(o: { link: string; group: string; kind: 'group' | 'pair'; friend?: string | null }): string {
  const what = o.kind === 'pair'
    ? `let's keep track of what we split on Wall·ette`
    : `join ${o.group} on Wall·ette so we can split costs`;
  const line = o.friend ? `Hi ${o.friend}, ${what}` : what.charAt(0).toUpperCase() + what.slice(1);
  return `${line}: ${o.link}\n(The link works for ${INVITE_DAYS} days.)`;
}

/**
 * Sends a link the way the person chooses: the share sheet on the phone, the
 * browser's own sharing where it has one, or a copy to paste.
 */
export async function shareInvite(text: string): Promise<'shared' | 'copied' | 'cancelled' | 'failed'> {
  try {
    if (Capacitor.isNativePlatform()) {
      const { Share } = await import('@capacitor/share');
      // The share sheet and the app picked from it put Wall·ette in the
      // background: coming back from sending the link doesn't lock it.
      skipLockOnce();
      await Share.share({ text, dialogTitle: 'Send the invite' });
      return 'shared';
    }
    if (navigator.share) {
      await navigator.share({ text });
      return 'shared';
    }
    await navigator.clipboard.writeText(text);
    return 'copied';
  } catch (e) {
    const name = (e as { name?: string; message?: string })?.name ?? '';
    const message = (e as { message?: string })?.message ?? '';
    if (name === 'AbortError' || /cancel/i.test(message)) return 'cancelled';
    try {
      await navigator.clipboard.writeText(text);
      return 'copied';
    } catch {
      return 'failed';
    }
  }
}
