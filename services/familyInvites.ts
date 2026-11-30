/**
 * Family links in the app (from 1.9.0, docs/PLAN_1.9.0.md): the owner sends
 * a link themselves (WhatsApp, the share sheet), so no phone number or
 * contact reaches Wall·ette. The server decides everything
 * (functions/src/index.ts: familyInvite, familyInvitePeek, familyJoin,
 * familyRevokeInvite, familyLeave, familyRemove); its refusals are written
 * for people and shown as they are.
 *
 * A link is https://wall-ette.com/app/family/<CODE>. It opens the Android
 * app straight away when it's on the phone (App Links: the verified filter's
 * /app/family/ path, from 1.9.0); otherwise the web app. Either way the code
 * waits here until the person has signed in, then the family page shows it.
 * Hub's links (/app/join/, services/hubInvites.ts) work the same way.
 */
import { Capacitor } from '@capacitor/core';
import { callError, callFunction } from './functions';
import type { Share } from './familyStore';

export { shareInvite } from './hubInvites';

export const LINK_DAYS = 14;
const CODE_LENGTH = 10;
const PENDING_KEY = 'familyJoinCode';
/** Links already shown, so the link the Android app was launched with doesn't come back after a reload. */
const SEEN_KEY = 'familyJoinSeen';
/** A link opened but not acted on is forgotten after a day. */
const PENDING_MS = 24 * 60 * 60 * 1000;

/** The code in a family link (https or wallette://), or null. */
export function familyCodeFrom(url: string | null | undefined): string | null {
  if (!url) return null;
  const m = /(?:^wallette:\/\/family\/|\/family\/)([A-Za-z0-9-]{8,24})\/?(?:[?#].*)?$/i.exec(url.trim());
  if (!m) return null;
  const code = m[1].toUpperCase().replace(/[^A-Z0-9]/g, '');
  return code.length === CODE_LENGTH ? code : null;
}

// ── The link waiting for sign-in ─────────────────────────────────────────────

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

/** Keeps a link until the person has signed in. `launch`: the link the Android app was started with. */
export function setPendingFamilyInvite(code: string, o: { launch?: boolean } = {}): void {
  if (o.launch && seen().includes(code)) return;
  pending = code;
  try { localStorage.setItem(PENDING_KEY, JSON.stringify({ code, at: Date.now() })); } catch { /* private mode: this run only */ }
  listeners.forEach(l => l());
}

export function clearPendingFamilyInvite(): void {
  const code = pending;
  pending = null;
  try {
    localStorage.removeItem(PENDING_KEY);
    if (code) localStorage.setItem(SEEN_KEY, JSON.stringify([code, ...seen().filter(c => c !== code)].slice(0, 20)));
  } catch { /* storage unavailable */ }
  listeners.forEach(l => l());
}

export const pendingFamilyInvite = (): string | null => pending;

export function onPendingFamilyInvite(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/**
 * On the web, a family link opened the app at /app/family/<CODE>: keep the
 * code and put the address back to the app's own, so a reload doesn't open
 * it again. Returns the code, if there was one.
 */
export function takeFamilyInviteFromAddress(): string | null {
  if (Capacitor.isNativePlatform()) return null;
  const code = familyCodeFrom(window.location.pathname);
  if (!code) return null;
  setPendingFamilyInvite(code);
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

export interface FamilyLink { code: string; link: string; expiresAt: string }
/** A link to the family (its owner's). */
export const makeFamilyLink = (familyId: string) => call<FamilyLink>('familyInvite', { familyId });

export interface FamilyPeek {
  familyId: string;
  name: string;
  invitedBy: string | null;
  people: number;
  already: boolean;
  /** It has 10 people. */
  full: boolean;
  /** You're in another family: leave it first. */
  inOther: boolean;
}
export const peekFamily = (code: string) => call<FamilyPeek>('familyInvitePeek', { code });

export interface FamilyJoinChoice { name: string; share: Share; shareFrom: string }
export const joinFamily = (code: string, choice: FamilyJoinChoice) =>
  call<{ familyId: string; already?: boolean }>('familyJoin', { code, ...choice });

/** Turns off every link the family has (owner). */
export const turnOffFamilyLinks = (familyId: string) => call<{ revoked: number }>('familyRevokeInvite', { familyId });
/** Leaves the family. The last one out deletes it. */
export const leaveFamily = (familyId: string) => call<{ deleted: boolean }>('familyLeave', { familyId });
/** The owner takes someone out of the family; a profile's account or the owner takes the profile out (`{uid}~{pid}`). */
export const removeFromFamily = (familyId: string, uid: string) => call<object>('familyRemove', { familyId, uid });

/** What the owner sends with a link. It goes from their own phone, so it needn't say who it's from. */
export function familyInviteMessage(o: { link: string; family: string }): string {
  return `Join ${o.family} on Wall·ette, so we can see our household's money together. You choose what you share: ${o.link}\n(The link works for ${LINK_DAYS} days.)`;
}
