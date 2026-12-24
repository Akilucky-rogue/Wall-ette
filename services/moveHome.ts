/**
 * The first start after the wallet moved to Mumbai (1.15.2). Versions before
 * kept this device's copy of the old database, and could leave changes in it
 * the cloud never got: entries added with no connection, then the app updated.
 * Firestore opens another copy for the new database and never looks at that
 * one again, so this sends what's in it (services/moveHomeRules.ts says in
 * what order) and then lets it go.
 *
 * context/AuthContext.tsx waits for it before the app opens. A phone waits
 * until its wallet has arrived; a browser only while it holds changes from an
 * earlier version (services/thisComputer.ts).
 */
import { Capacitor } from '@capacitor/core';
import { collection, doc, getDocFromServer, getDocsFromServer } from 'firebase/firestore';
import { doneWaiting, OLD_CACHE, oldCache } from './browserCopies';
import { db, restTarget } from './firebase';
import { DATABASE } from './firebaseConfig';
import { commitWrites, monthsCollection, walletPath } from './monthStore';
import { bring, stillToMove, type Change, type Cloud, type OldCopy } from './moveHomeRules';
import { reloadQuietly } from './session';
import { KEEPING } from './thisComputer';
import { log } from '../utils/log';

/** Why the wallet isn't open yet. */
export type Waiting = 'offline' | 'on its way';

const phone = Capacitor.isNativePlatform();
/** This person's wallet has arrived on this phone. One of their own keys, so it goes when they sign out. */
const movedKey = (uid: string): string => `walletHome_${uid}`;

export function mustMove(uid: string): boolean {
  let moved: string | null = null;
  try { moved = localStorage.getItem(movedKey(uid)); } catch { /* storage unavailable: looked for each time */ }
  return stillToMove({ phone, moved, keeping: KEEPING });
}

// ── The old copy ─────────────────────────────────────────────────────────────

/** Some browsers never answer; the app starts anyway. */
const ANSWER_MS = 2000;

/** Opens it; null when there isn't one. */
const openOld = (): Promise<IDBDatabase | null> => new Promise((resolve, reject) => {
  const late = setTimeout(() => reject(new Error('No answer')), ANSWER_MS);
  const open = indexedDB.open(OLD_CACHE);
  // There isn't one, and opening it would make one.
  open.onupgradeneeded = () => open.transaction?.abort();
  open.onerror = () => {
    clearTimeout(late);
    if (open.error?.name === 'AbortError') resolve(null); else reject(open.error);
  };
  open.onsuccess = () => { clearTimeout(late); resolve(open.result); };
});

const MUTATIONS = 'mutations';
async function inOld<T>(mode: IDBTransactionMode, act: (store: IDBObjectStore) => IDBRequest<T>, without: T): Promise<T | null> {
  const old = await openOld();
  if (!old) return null;
  try {
    if (!old.objectStoreNames.contains(MUTATIONS)) return without;
    return await new Promise<T>((resolve, reject) => {
      const asked = act(old.transaction(MUTATIONS, mode).objectStore(MUTATIONS));
      asked.onsuccess = () => resolve(asked.result);
      asked.onerror = () => reject(asked.error);
    });
  } finally { old.close(); }
}

const oldCopy: OldCopy = {
  changes: () => inOld<Change[]>('readonly', store => store.getAll(), []),
  sent: async batchId => { await inOld('readwrite', store => store.delete(batchId), undefined); },
  drop: oldCache.drop,
};

// ── The database in Mumbai ───────────────────────────────────────────────────

/** A wallet as the app opens it: its settings and its months. */
const readWallet = (wallet: string) => Promise.all([
  getDocFromServer(doc(db, `${walletPath(wallet)}/settings/preferences`)),
  getDocsFromServer(monthsCollection(db, wallet)),
]);

const cloud: Cloud = {
  here: async uid => {
    if (!navigator.onLine) throw new Error('No connection');
    return (await getDocFromServer(doc(db, `users/${uid}`))).exists();
  },
  send: writes => commitWrites(restTarget(), writes),
  fill: async uid => {
    const [profiles] = await Promise.all([getDocsFromServer(collection(db, `users/${uid}/profiles`)), readWallet(uid)]);
    await Promise.all(profiles.docs.map(p => readWallet(p.ref.path)));
  },
};

/** Brings this person's wallet home. Null when the app can open; else why it can't yet. */
export async function bringHome(uid: string): Promise<Waiting | null> {
  const brought = await bring(uid, oldCopy, cloud, phone);
  log.debug('Old copy:', brought);
  if (phone) {
    if (brought === 'offline' || brought === 'on its way') return brought;
    if (brought !== 'unread') {
      try { localStorage.setItem(movedKey(uid), DATABASE); } catch { /* storage unavailable */ }
    }
  } else if (brought === 'moved') {
    // This run keeps a copy for those changes, on a computer that isn't
    // theirs. They're saved, so the page starts again and keeps nothing.
    doneWaiting(localStorage);
    reloadQuietly();
    return new Promise(() => {});
  }
  return null;
}
