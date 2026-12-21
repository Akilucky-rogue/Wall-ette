/**
 * Shared in the app (docs: "Plan Shared, profiles and money terms" §3):
 * letting someone (a CA, an adviser, family) see part of your money. The
 * owner sends a link themselves (WhatsApp, the share sheet), so no phone
 * number or contact reaches Wall·ette. The server decides everything
 * (functions/src/index.ts: shareCreate, shareChange, shareRelink,
 * shareInvitePeek, shareAccept, shareStop); its refusals are written for
 * people and shown as they are.
 *
 * A link is https://wall-ette.com/app/shared/<CODE>. It opens the Android
 * app straight away when it's on the phone (App Links: the verified filter's
 * /app/shared/ path) and the iPhone app (Universal Links); otherwise the web
 * app. Either way the code waits here until the person has signed in (they
 * need a Wall·ette account), then Home's Shared mode shows it. Once opened,
 * the link only takes that person back to the share.
 */
import { Capacitor } from '@capacitor/core';
import { callError, callFunction } from './functions';
import type { Level, Period } from './shareTypes';

export { shareInvite } from './hubInvites';

export const LINK_DAYS = 14;
const CODE_LENGTH = 10;
const PENDING_KEY = 'sharedOpenCode';
/** Links already shown, so the link the app was launched with doesn't come back after a reload. */
const SEEN_KEY = 'sharedOpenSeen';
/** A link opened but not acted on is forgotten after a day. */
const PENDING_MS = 24 * 60 * 60 * 1000;

/** The code in a sharing link (https or wallette://), or null. */
export function sharedCodeFrom(url: string | null | undefined): string | null {
  if (!url) return null;
  const m = /(?:^wallette:\/\/shared\/|\/shared\/)([A-Za-z0-9-]{8,24})\/?(?:[?#].*)?$/i.exec(url.trim());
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

/** Keeps a link until the person has signed in. `launch`: the link the app was started with. */
export function setPendingShare(code: string, o: { launch?: boolean } = {}): void {
  if (o.launch && seen().includes(code)) return;
  pending = code;
  try { localStorage.setItem(PENDING_KEY, JSON.stringify({ code, at: Date.now() })); } catch { /* private mode: this run only */ }
  listeners.forEach(l => l());
}

export function clearPendingShare(): void {
  const code = pending;
  pending = null;
  try {
    localStorage.removeItem(PENDING_KEY);
    if (code) localStorage.setItem(SEEN_KEY, JSON.stringify([code, ...seen().filter(c => c !== code)].slice(0, 20)));
  } catch { /* storage unavailable */ }
  listeners.forEach(l => l());
}

export const pendingShare = (): string | null => pending;

export function onPendingShare(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/**
 * On the web, a sharing link opened the app at /app/shared/<CODE>: keep the
 * code and put the address back to the app's own, so a reload doesn't open
 * it again. Returns the code, if there was one.
 */
export function takeShareFromAddress(): string | null {
  if (Capacitor.isNativePlatform()) return null;
  const code = sharedCodeFrom(window.location.pathname);
  if (!code) return null;
  setPendingShare(code);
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

/** What the owner chooses (functions/src/shared.ts ShareChoice). */
export interface ShareChoice {
  /** Who it's for, as the owner calls them ("My CA"). */
  label: string;
  /** How they see the owner. */
  ownerName: string;
  level: Level;
  period: Period;
  /** YYYY-MM: the first month (from), or a month in the financial year (fy). */
  from?: string;
  notes: boolean;
  /** YYYY-MM-DD, the last day they see it; null for no end. */
  untilDay: string | null;
  /** Account keys; [] for every account. Names go with them, with no numbers. */
  accounts: string[];
  accountNames: string[];
  /** A wallet the owner manages, when sharing that one. */
  profile?: string;
}

export interface ShareLink { code: string; link: string; expiresAt: string }

/** Starts sharing; with a link to send. */
export const makeShare = (choice: ShareChoice) => call<ShareLink & { shareId: string }>('shareCreate', choice);
/** Changes what a share shows: only what's given. `untilDay: null` takes the end away. */
export const changeShare = (shareId: string, choice: Partial<ShareChoice>) => call<{ removed: number }>('shareChange', { shareId, ...choice });
/** A link again, for a share nobody has opened yet. */
export const relinkShare = (shareId: string) => call<ShareLink>('shareRelink', { shareId });
/** Stops a share: its owner stops sharing, or the person it's for stops seeing it. */
export const stopShare = (shareId: string) => call<object>('shareStop', { shareId });

export interface SharePeek {
  shareId: string;
  ownerName: string;
  level: Level;
  levelName: string;
  /** "The last 12 months", "From Apr 2025", "FY 2025–26". */
  period: string;
  /** "All accounts", or their names. */
  accounts: string;
  /** "Until you stop it", or the last day. */
  until: string;
  notes: boolean;
  /** This account opened it already. */
  already: boolean;
  /** It's this account's own link. */
  own: boolean;
  /** Someone else opened it. */
  taken: boolean;
}
export const peekShare = (code: string) => call<SharePeek>('shareInvitePeek', { code });
/** Opens a share from its link, under the name given. */
export const openShare = (code: string, name: string) => call<{ shareId: string; already: boolean }>('shareAccept', { code, name });

// ── Words ────────────────────────────────────────────────────────────────────

/** What each level shows, for the owner choosing it and the person opening it. */
export const LEVEL_DETAIL: Record<Level, string> = {
  balances: "Each account's balance now, and what went into investments and loans. No entries.",
  summary: 'Balances, and each month: money in and out by kind, income, spending by category.',
  entries: "The summary, and each entry: its day, payee, category and amount, with a tax pack for a CA. Never account numbers.",
};
/** Every entry, on a plan without the tax pack (Plus's). */
export const ENTRIES_WITHOUT_TAX_PACK = 'The summary, and each entry: its day, payee, category and amount. Never account numbers. The tax pack for a CA is in Plus.';

/** What the owner sends with a link. It goes from their own phone, so it needn't say who it's from. */
export function shareLinkMessage(o: { link: string; levelName: string; period: string }): string {
  return `I've shared my money with you on Wall·ette (${o.levelName.toLowerCase()}, ${o.period.toLowerCase()}). You can see it, not change it. Open it with a free Wall·ette account: ${o.link}\n(The link works for ${LINK_DAYS} days, for one person.)`;
}
