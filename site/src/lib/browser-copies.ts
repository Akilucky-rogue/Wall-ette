/**
 * What the web app can keep in a browser, and how it goes (24 Dec 2026). The
 * website has this same file, word for word (site/src/lib/browser-copies.ts):
 * its sign-in and Sign out are the app's too. scripts/check-this-computer.mjs
 * holds the two alike, so nothing here may import anything.
 *
 * A person's own things are the wallet's copy and small settings (keys ending
 * in _<uid>), the account last used for an entry, and Firestore's cache, which
 * also queues the changes that haven't reached the cloud.
 */

export type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'>;

/** They said this computer is their own. */
export const OWN = 'walletOwnComputer';
/** They said it isn't. In the tab only, so the next person is asked. */
export const SHARED = 'walletSharedComputer';
/** Since when (ms) the cache has stayed for changes the cloud never got. */
const WAITING = 'walletWaitingToSync';
/** How long it stays for them. */
const WAIT_MS = 7 * 86_400_000;

/** A Firebase account's id is 28 letters and digits. */
const PERSONAL = /_[A-Za-z0-9]{28}$/;
export const LAST_ACCOUNT = 'wallette_entryAccount';

/** Whether they said this computer is their own. */
export function ownComputer(local?: Store): boolean {
  try { return (local ?? localStorage).getItem(OWN) === '1'; } catch { return false; }
}

/** The keys that hold one person's things, or everyone's. */
export function copiesIn(storage: Store, uid?: string): string[] {
  const keys: string[] = [];
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (key && (uid ? key.endsWith(`_${uid}`) : PERSONAL.test(key))) keys.push(key);
  }
  return keys;
}

/** Removes one person's things, or everyone's, and the account last used. */
export function removeCopies(storage: Store, uid?: string): void {
  try {
    for (const key of [...copiesIn(storage, uid), LAST_ACCOUNT]) storage.removeItem(key);
  } catch { /* storage unavailable */ }
}

// ── The 15-minute lock ───────────────────────────────────────────────────────

/** The web app is locked (services/webLock.ts). One of the person's own keys, so it goes with them. */
const LOCKED = 'walletLocked_';
export const lockKey = (uid: string): string => LOCKED + uid;

/** The locks kept here: one at most, as one person at a time is signed in. */
export const locksIn = (storage: Store): string[] => copiesIn(storage).filter(key => key.startsWith(LOCKED));

/** Takes the lock off, whoever put it on. */
export function forgetLock(storage: Store): void {
  for (const key of locksIn(storage)) storage.removeItem(key);
}

// ── A closed tab, opened again ───────────────────────────────────────────────

/** When this tab last had one of our pages open (ms). */
const TAB_SEEN = 'walletTabSeen';
/** Going Back, a page starts loading before the last one goes. Reopening a tab takes a person longer than this. */
const GAP_MS = 2000;

/**
 * A browser can reopen a closed tab with everything it held, the sign-in too:
 * on a computer that isn't theirs, for whoever is next. So a tab that was
 * closed starts again empty. Called on every page before the sign-in is read.
 *
 * Chrome, Edge and Firefox open such a tab as if by Back, but long after its
 * last page went. The gap alone won't do: on a slow phone the next page can
 * start before the last one's mark is in (seen on 24 Dec 2026), and a refresh
 * must never sign anyone out. A tab the browser put to sleep to save memory
 * was never closed.
 */
export function startTab(): void {
  try {
    const opened = (performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined)?.type;
    const started = Date.now() - performance.now();
    const closed = opened === 'back_forward' && started - Number(sessionStorage.getItem(TAB_SEEN) || NaN) > GAP_MS;
    if (closed && !ownComputer() && !(document as { wasDiscarded?: boolean }).wasDiscarded) sessionStorage.clear();
    const mark = () => sessionStorage.setItem(TAB_SEEN, String(Date.now()));
    mark();
    addEventListener('pagehide', mark);
  } catch { /* storage unavailable: nothing is kept in it */ }
}

// ── Firestore's cache ────────────────────────────────────────────────────────

export interface Cache {
  /** Whether it holds changes the cloud never got; null when it can't be read. */
  waiting: () => Promise<boolean | null>;
  drop: () => Promise<void>;
}

/** What Firestore called this project's cache before 1.15.2, when the database was in the US. */
export const OLD_CACHE = 'firestore/[DEFAULT]/wall-e-7a113/main';
/** And since, in Mumbai. */
const CACHE = 'firestore/[DEFAULT]/wall-e-7a113.mumbai/main';
/** Some browsers never answer; the app starts anyway. */
const ANSWER_MS = 2000;

const cacheNamed = (name: string): Cache => ({
  waiting: () => new Promise(resolve => {
    setTimeout(() => resolve(null), ANSWER_MS);
    try {
      const open = indexedDB.open(name);
      // There isn't one, and opening it would make one.
      open.onupgradeneeded = () => open.transaction?.abort();
      open.onerror = () => resolve(open.error?.name === 'AbortError' ? false : null);
      open.onsuccess = () => {
        const cache = open.result;
        const say = (answer: boolean | null) => { cache.close(); resolve(answer); };
        if (!cache.objectStoreNames.contains('mutations')) return say(false);
        const changes = cache.transaction('mutations').objectStore('mutations').count();
        changes.onsuccess = () => say(changes.result > 0);
        changes.onerror = () => say(null);
      };
    } catch { resolve(null); }
  }),
  drop: () => new Promise(resolve => {
    setTimeout(resolve, ANSWER_MS);
    try {
      const gone = indexedDB.deleteDatabase(name);
      gone.onsuccess = () => resolve();
      gone.onerror = () => resolve();
    } catch { resolve(); }
  }),
});

export const oldCache = cacheNamed(OLD_CACHE);
const newCache = cacheNamed(CACHE);

/** Both: kept while either holds changes, and gone together. */
export const browserCache: Cache = {
  waiting: async () => {
    const answers = await Promise.all([oldCache.waiting(), newCache.waiting()]);
    return answers.includes(true) || (answers.includes(null) ? null : false);
  },
  drop: async () => { await Promise.all([oldCache.drop(), newCache.drop()]); },
};

/** Whether the cache is still being kept for changes the cloud never got. */
export function stillWaiting(local: Store, now: number): boolean {
  const since = Number(local.getItem(WAITING) || NaN);
  return now - since <= WAIT_MS;
}

/** Marks the cache as kept for its changes, from now if it wasn't already. */
export function keepForChanges(local: Store, now: number): void {
  if (!Number(local.getItem(WAITING))) local.setItem(WAITING, String(now));
}

export function doneWaiting(local: Store): void {
  local.removeItem(WAITING);
}

/** Drops the cache, unless changes in it still have time to reach the cloud. */
export async function dropCache(local: Store, cache: Cache, now: number): Promise<void> {
  const waiting = await cache.waiting();
  if (waiting === null) return;
  if (waiting) {
    keepForChanges(local, now);
    if (stillWaiting(local, now)) return;
  }
  doneWaiting(local);
  await cache.drop();
}

/** Signing out on the website: the app's copies, its cache and their answer go. */
export async function forgetComputer(local: Store = localStorage, tab: Store = sessionStorage, cache: Cache = browserCache, now: number = Date.now()): Promise<void> {
  removeCopies(local);
  removeCopies(tab);
  local.removeItem(OWN);
  tab.removeItem(SHARED);
  await dropCache(local, cache, now);
}
