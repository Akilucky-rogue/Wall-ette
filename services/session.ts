/**
 * Signing out and deleting the account, including this device's copy of the
 * data (audit M2), and staying signed in on a computer that's their own.
 *
 * The device holds a user's data twice: WalletContext's mirror in the
 * browser's storage (keys ending in `_<uid>`, with the fingerprint flag) and
 * Firestore's offline cache in IndexedDB. In the web app that's so only on a
 * computer they said is their own; elsewhere both live in the tab
 * (services/thisComputer.ts). Both go on sign-out and after account deletion,
 * with any waiting or shown phone notifications (services/phoneNotifier.ts).
 * The cache also queues changes that haven't reached the cloud, so sign-out
 * only clears it once those have synced; offline, it stays, and they sync at
 * this user's next sign-in on the device (on the web, within a week).
 *
 * Clearing the cache stops Firestore for the rest of the page's life, so the
 * app reloads afterwards and skips the launch splash.
 */
import { browserLocalPersistence, browserSessionPersistence, setPersistence, signOut } from 'firebase/auth';
import { clearIndexedDbPersistence, terminate, waitForPendingWrites } from 'firebase/firestore';
import { auth, db } from './firebase';
import { forgetGoogleAccount, signsInWithGoogle } from './googleSignIn';
import { forgetAppleSession, signsInWithApple } from './appleSignIn';
import { clearPhoneNotes } from './phoneNotifier';
import { removeCopies } from './browserCopies';
import { changesOnTheWay, retryUnsaved } from './cloudSaves';
import { claimComputer, KEEPING, leaveComputer } from './thisComputer';
import { IS_WEB } from '../utils/platform';
import { log } from '../utils/log';
import { setReaderOn } from './paymentAlertsBridge';

const QUIET_START_KEY = 'walletQuietStart';
/** How long sign-out waits for unsynced changes to reach the cloud. */
const SYNC_WAIT_MS = 4000;

/** Removes what belongs to `uid` from the browser's storage. On the web, whoever signs in next is asked whose computer it is. */
async function removeUser(uid: string, synced: boolean): Promise<void> {
  try {
    removeCopies(localStorage, uid);
    removeCopies(sessionStorage, uid);
    leaveComputer(synced);
  } catch { /* storage unavailable */ }
  if (IS_WEB) await setPersistence(auth, browserSessionPersistence).catch(() => {});
}

/** "Yes, it's my own computer": they stay signed in, and what this tab had is kept. */
export async function keepOnThisComputer(): Promise<void> {
  claimComputer();
  try {
    await setPersistence(auth, browserLocalPersistence);
  } catch (e) {
    log.warn('Could not keep the sign-in', e);
  }
}

/** Whether every queued change reaches the cloud within `ms`. */
export async function changesSynced(ms: number = SYNC_WAIT_MS): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      waitForPendingWrites(db).then(() => true),
      new Promise<boolean>(resolve => { timer = setTimeout(() => resolve(false), ms); }),
    ]);
  } catch (e) {
    log.warn('Could not check for unsynced changes', e);
    return false;
  } finally {
    clearTimeout(timer);
  }
}

/** Stops Firestore and deletes its offline cache. Firestore can't be used again in this page. */
export async function clearOfflineCache(): Promise<void> {
  try {
    await terminate(db);
    await clearIndexedDbPersistence(db);
  } catch (e) {
    log.warn('Could not clear the offline cache', e);
  }
}

let reloading = false;

/** Where nothing is kept, a change still on its way is only in this tab, so closing the tab asks first. */
export function askBeforeLosingChanges(): void {
  if (KEEPING !== 'nothing') return;
  window.addEventListener('beforeunload', e => { if (!reloading && changesOnTheWay()) e.preventDefault(); });
}

/** Starts the page again without the launch splash. */
export function reloadQuietly(): void {
  reloading = true;
  try { sessionStorage.setItem(QUIET_START_KEY, '1'); } catch { /* storage unavailable */ }
  window.location.reload();
}

/**
 * Wall·ette is open again after it was closed for a while (services/notices.ts):
 * sends the changes that were refused meanwhile, then starts the app again.
 */
export async function startAfresh(ms = 20_000): Promise<void> {
  // Its answer, not only Firestore's queue: a change looks where it goes before it joins that.
  await Promise.race([retryUnsaved(), new Promise(late => setTimeout(late, ms))]);
  await changesSynced(ms);
  reloadQuietly();
}

/**
 * Signs out and removes this user's data from the device. Reloads the app
 * when the cache was cleared; otherwise the auth listener shows sign-in.
 */
export async function signOutOfDevice(): Promise<void> {
  const uid = auth.currentUser?.uid ?? null;
  const google = signsInWithGoogle(auth.currentUser);
  const apple = signsInWithApple(auth.currentUser);
  // Checked before signing out: the queue belongs to the signed-in user.
  const synced = uid ? await changesSynced() : true;
  await signOut(auth);
  // The next Google sign-in on this phone asks which account again, and the
  // iPhone drops Apple's last token.
  if (google) await forgetGoogleAccount();
  if (apple) await forgetAppleSession();
  // Bill reminders and alerts are this user's; none may show after sign-out.
  await clearPhoneNotes();
  // Payments from your apps stops, and forgets notifications not read yet:
  // they'd go to whoever signs in next.
  await setReaderOn(false).catch(() => {});
  if (uid) await removeUser(uid, synced);
  if (synced) {
    await clearOfflineCache();
    reloadQuietly();
  }
}

/** After the account is deleted: removes what's left of it on this device, then reloads. */
export async function forgetDeletedAccount(uid: string): Promise<void> {
  await clearPhoneNotes();
  await setReaderOn(false).catch(() => {});
  await removeUser(uid, true);
  await clearOfflineCache();
  reloadQuietly();
}

/** True once, on the start-up right after one of the reloads above. */
export function consumeQuietStart(): boolean {
  try {
    const quiet = sessionStorage.getItem(QUIET_START_KEY) === '1';
    sessionStorage.removeItem(QUIET_START_KEY);
    return quiet;
  } catch {
    return false;
  }
}
