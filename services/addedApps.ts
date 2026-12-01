/**
 * Bank apps the person added for payments from their apps (from 1.11.0,
 * docs/PLAN_1.11.0.md): how far each is trusted. The apps themselves are
 * kept by the native reader (android/…/PaymentAlertStore.java), on the
 * phone; this keeps, also on the phone (the app and the closed-app page
 * share its storage), how many of an app's payments were added as read.
 *
 * An added app's payments ask "Add this?" until three have been added as
 * read; then its clear ones are added with Undo, like a listed bank's.
 * Not a payment, or Undo on one added, sends it back to asking for three
 * more.
 */
import type { Seen, ToCheck } from './captured';

/** Payments added as read before an app's clear ones are added by themselves. */
export const TRUST_AFTER = 3;

const KEY = 'wallette.bankAppTrust';

/** The next count: one more for a payment added as read, back to none for a wrong one. */
export const nextTrust = (count: number, kept: boolean): number => (kept ? Math.min(TRUST_AFTER, Math.max(0, count) + 1) : 0);

function read(): Record<string, number> {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
    // Only counts survive: anything else stored there starts over at none.
    return Object.fromEntries(Object.entries(raw).filter(([, n]) => typeof n === 'number' && Number.isFinite(n)));
  } catch {
    return {};
  }
}
function write(map: Record<string, number>): void {
  try { localStorage.setItem(KEY, JSON.stringify(map)); } catch { /* storage off: asks again */ }
}

/** Whether an added app's clear payments are added without asking. */
export const trustedApp = (pkg: string): boolean => (read()[pkg] ?? 0) >= TRUST_AFTER;

/** What a payment from an added app taught: added as read, or not a payment (or undone). */
export function appVerdict(pkg: string | undefined, kept: boolean): void {
  if (!pkg) return;
  const map = read();
  map[pkg] = nextTrust(map[pkg] ?? 0, kept);
  write(map);
}

/** Answers on "Add this?" for these entries: each added app's verdict. */
export function checkedVerdicts(list: readonly Pick<ToCheck, 'entry' | 'pkg'>[], ids: readonly string[], kept: boolean): void {
  for (const w of list) if (w.pkg && ids.includes(w.entry.id)) appVerdict(w.pkg, kept);
}

/** Undo on payments added by themselves: the added apps they came from go back to asking. */
export function undoneVerdicts(seen: readonly Pick<Seen, 'entryId' | 'pkg'>[], ids: readonly string[]): void {
  const apps = new Set(seen.filter(s => s.pkg && ids.includes(s.entryId)).map(s => s.pkg!));
  for (const pkg of apps) appVerdict(pkg, false);
}

/** Forgets an app's count (when it's removed). */
export function forgetAppTrust(pkg: string): void {
  const map = read();
  delete map[pkg];
  write(map);
}
