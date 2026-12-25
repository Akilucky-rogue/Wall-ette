/**
 * Handing a family member's profile over to their own account (from 1.13.0;
 * docs: "Plan Shared, profiles and money terms" §4, decision 3). The person
 * who manages the profile sends a link themselves; whoever opens it with a
 * Wall·ette account whose own wallet is still empty takes the wallet, whole.
 * The server does the moving (functions/src/index.ts: handoverCreate,
 * handoverCancel, handoverPeek, handoverAccept; functions/src/handover.ts).
 *
 * A link is https://wall-ette.com/app/handover/<CODE>. It opens the Android
 * app (App Links: the verified filter's /app/handover/ path) and the iPhone
 * app (Universal Links), otherwise the web app, and waits here until the
 * person has signed in; then the app offers the wallet (HandoverHost).
 *
 * A child's (under 18) wallet: once config/app.childAccounts is on, the
 * person making the link says whether it's for someone under 18 and, if so,
 * that they are 18 or over and the child's parent or lawful guardian and
 * agree; the server records that consent with the link (functions/src/
 * handover.ts). It's the only way a child's account starts.
 */
import { Capacitor } from '@capacitor/core';
import { collection, doc, getDoc, onSnapshot, query, where, type Firestore } from 'firebase/firestore';
import { callError, callFunction } from './functions';

export { shareInvite } from './hubInvites';

export const LINK_DAYS = 14;
const CODE_LENGTH = 10;
const PENDING_KEY = 'handoverCode';
const SEEN_KEY = 'handoverSeen';
const PENDING_MS = 24 * 60 * 60 * 1000;

/** The code in a hand-over link (https or wallette://), or null. */
export function handoverCodeFrom(url: string | null | undefined): string | null {
  if (!url) return null;
  const m = /(?:^wallette:\/\/handover\/|\/handover\/)([A-Za-z0-9-]{8,24})\/?(?:[?#].*)?$/i.exec(url.trim());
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
export function setPendingHandover(code: string, o: { launch?: boolean } = {}): void {
  if (o.launch && seen().includes(code)) return;
  pending = code;
  try { localStorage.setItem(PENDING_KEY, JSON.stringify({ code, at: Date.now() })); } catch { /* this run only */ }
  listeners.forEach(l => l());
}

export function clearPendingHandover(): void {
  const code = pending;
  pending = null;
  try {
    localStorage.removeItem(PENDING_KEY);
    if (code) localStorage.setItem(SEEN_KEY, JSON.stringify([code, ...seen().filter(c => c !== code)].slice(0, 20)));
  } catch { /* storage unavailable */ }
  listeners.forEach(l => l());
}

export const pendingHandover = (): string | null => pending;

export function onPendingHandover(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** On the web: a hand-over link opened the app at /app/handover/<CODE>. Keeps the code and tidies the address. */
export function takeHandoverFromAddress(): string | null {
  if (Capacitor.isNativePlatform()) return null;
  const code = handoverCodeFrom(window.location.pathname);
  if (!code) return null;
  setPendingHandover(code);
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

/**
 * A link to send: the same one while it has a week or more left. `child`:
 * it's for someone under 18, and the person sending it has ticked that they
 * are their parent or guardian and agree.
 */
export const makeHandover = (profile: string, fromName: string, child = false) =>
  call<{ code: string; link: string; expiresAt: string }>('handoverCreate', { profile, fromName, ...(child ? { child: true, consent: true } : {}) });

/** config/app.childAccounts: under-18s can be handed their own wallet (the terms that allow it are live). */
export async function childAccountsOn(db: Firestore): Promise<boolean> {
  try {
    return (await getDoc(doc(db, 'config', 'app'))).get('childAccounts') === true;
  } catch {
    return false;
  }
}

/** Stops a profile's links that nobody has begun taking. */
export const stopHandover = (profile: string) => call<{ stopped: number }>('handoverCancel', { profile });

export interface HandoverPeek {
  fromName: string;
  /** The profile's name: whose wallet it is. */
  name: string;
  expiresAt: string;
  entries: number;
  /** The first month with entries, YYYY-MM. */
  first: string | null;
  accounts: number;
  /** Whether this account can take it (its own wallet is empty). */
  ready: boolean;
  why: string | null;
  /** A child's wallet: whoever sent it, as their parent or guardian, has agreed for them. */
  child?: boolean;
}

export const peekHandover = (code: string) => call<HandoverPeek>('handoverPeek', { code });

/**
 * Takes the wallet: it becomes this account's own. `over18`: the person
 * taking an adult's link confirmed they're 18 or over (a child's link
 * carries their parent's or guardian's consent instead).
 */
export const takeHandover = (code: string, over18 = false) =>
  call<{ name: string; months: number }>('handoverAccept', { code, ...(over18 ? { over18: true } : {}) });

/** What the person managing it sends with the link, from their own phone. */
export const handoverMessage = (name: string, link: string): string =>
  `Your Wall·ette wallet is ready for you to have on your own account, with everything in it. Open this with a new Wall·ette account: ${link}\n(The link works for ${LINK_DAYS} days, for one person.)`;

// ── The person managing it: the links they've made ─────────────────────────

export interface HandoverLink {
  code: string;
  profile: string;
  name: string;
  expiresAt: string;
  /** Someone has begun taking it. */
  taken: boolean;
  done: boolean;
  /** For someone under 18, with this account's consent. */
  child: boolean;
}

/** The hand-over links this account has made (firestore.rules let it read only its own). */
export function listenHandovers(db: Firestore, uid: string, on: (links: HandoverLink[]) => void, onError?: (e: Error) => void): () => void {
  return onSnapshot(
    query(collection(db, 'handovers'), where('from', '==', uid)),
    snap => on(snap.docs.map(d => ({
      code: d.id,
      profile: String(d.get('profile') ?? ''),
      name: String(d.get('name') ?? ''),
      expiresAt: String(d.get('expiresAt') ?? ''),
      taken: !!d.get('usedBy'),
      done: d.get('state') === 'done',
      child: d.get('child') === true,
    }))),
    e => onError?.(e),
  );
}
