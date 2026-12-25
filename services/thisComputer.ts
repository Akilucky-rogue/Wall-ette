/**
 * Whose computer the web app is on (24 Dec 2026). Closing the tab used to sign
 * people out and leave every entry readable in the browser's storage, on an
 * office or cyber-café computer too. Now nothing is kept until the person says
 * the computer is their own (components/app/OwnComputer.tsx):
 *
 *   - "own": stays signed in, with the wallet's copy and Firestore's cache, as
 *     the phone apps always do
 *   - "nothing": all of it lives in the tab and goes with it
 *   - "waiting": a computer nobody has claimed, with a copy an earlier version
 *     left. The copy goes before the app starts; the cache stays only while it
 *     holds changes the cloud never got, for a week at most
 *
 * Decided once as the app starts, because Firestore's cache is
 * (services/firebase.ts). "Yes" keeps the sign-in and copies at once, and the
 * cache from the next start.
 */
import { Capacitor } from '@capacitor/core';
import {
  browserCache, copiesIn, doneWaiting, dropCache, forgetLock, keepForChanges, LAST_ACCOUNT, OWN, ownComputer, removeCopies, SHARED, stillWaiting,
  type Cache, type Store,
} from './browserCopies';

export type Keeping = 'own' | 'waiting' | 'nothing';

export function keepingAt(web: boolean, local: Store | null, now: number): Keeping {
  if (!web) return 'own';
  try {
    if (!local) return 'nothing';
    if (ownComputer(local)) return 'own';
    return copiesIn(local).length > 0 || stillWaiting(local, now) ? 'waiting' : 'nothing';
  } catch { return 'nothing'; }
}

const browserStorage = (): Store | null => { try { return localStorage; } catch { return null; } };

/** What this run of the app keeps. */
export const KEEPING: Keeping = keepingAt(!Capacitor.isNativePlatform(), browserStorage(), Date.now());

let own = KEEPING === 'own';

export const isOwn = (): boolean => own;

/** Where a person's own things are kept: for good on their own computer and in the phone apps, else only while the tab is open. */
export const personal = (): Storage => (own ? localStorage : sessionStorage);

/** Fund and share prices that 1.15.0 and 1.15.1 kept here: nothing reads them from 1.15.2, which fetches none (the owner, 25 Dec 2026). */
function dropOldPrices(local: Store): void {
  try {
    for (const key of copiesIn(local)) if (/^prices_v\d+_/.test(key)) local.removeItem(key);
  } catch { /* storage unavailable: nothing was kept */ }
}

/**
 * Before the app starts: what earlier versions left on a computer that isn't
 * theirs goes. True when the page has to start again, because that changed what
 * this start chose.
 */
export async function clearLeftovers(keeping: Keeping = KEEPING, local: Store = localStorage, cache: Cache = browserCache, now: number = Date.now()): Promise<boolean> {
  dropOldPrices(local);
  if (keeping === 'own') return false;
  try {
    removeCopies(local);
    await dropCache(local, cache, now);
    return keepingAt(true, local, now) !== keeping;
  } catch { return false; }
}

// ── The question ─────────────────────────────────────────────────────────────

/** Whether to ask. Not while a cache is waiting: this run already keeps one. */
export function shouldAsk(keeping: Keeping, local: Store, tab: Store): boolean {
  try { return keeping === 'nothing' && !ownComputer(local) && tab.getItem(SHARED) !== '1'; } catch { return false; }
}

/** "Yes": kept from now on, with what this tab already had. */
export function saidOwn(local: Store, tab: Store): void {
  try {
    local.setItem(OWN, '1');
    for (const key of [...copiesIn(tab), LAST_ACCOUNT]) {
      const value = tab.getItem(key);
      if (value !== null) local.setItem(key, value);
    }
    // The time this tab would lock isn't theirs to keep (services/webLock.ts).
    forgetLock(local);
  } catch { /* storage full: the cloud has it */ }
  removeCopies(tab);
}

/** "No": not asked again in this tab. */
export function saidShared(tab: Store): void {
  try { tab.setItem(SHARED, '1'); } catch { /* asked again on the next start */ }
}

/** "Yes", for this browser. The sign-in follows in services/session.ts. */
export function claimComputer(): void {
  saidOwn(localStorage, sessionStorage);
  own = true;
}

/** Signing out forgets the answer. Changes not sent yet keep the cache for their week, where there is one. */
export function signedOutHere(synced: boolean, keeping: Keeping, local: Store, tab: Store, now: number): void {
  try {
    local.removeItem(OWN);
    tab.removeItem(SHARED);
    if (synced) doneWaiting(local);
    else if (keeping !== 'nothing') keepForChanges(local, now);
  } catch { /* storage unavailable */ }
}

/** Signed out: this browser and this run of the app forget whose computer it is. The phone apps keep theirs. */
export function leaveComputer(synced: boolean): void {
  if (Capacitor.isNativePlatform()) return;
  signedOutHere(synced, KEEPING, localStorage, sessionStorage, Date.now());
  own = false;
}

/** What to call the thing they're on. An iPad says it's a Mac. */
export function deviceWord(userAgent: string): 'phone' | 'tablet' | 'computer' {
  if (/iPhone|Android.*Mobile/i.test(userAgent)) return 'phone';
  return /iPad|Android/i.test(userAgent) ? 'tablet' : 'computer';
}
