import { initializeApp } from 'firebase/app';
import {
  initializeAuth,
  setPersistence,
  browserLocalPersistence,
  browserPopupRedirectResolver,
  browserSessionPersistence,
  indexedDBLocalPersistence,
  type Auth,
} from 'firebase/auth';
import { initializeFirestore, memoryLocalCache, memoryLruGarbageCollector, persistentLocalCache } from 'firebase/firestore';
import { Capacitor } from '@capacitor/core';
import { log } from '../utils/log';
import { DATABASE, firebaseConfig } from './firebaseConfig';
import { startTab } from './browserCopies';
import type { RestTarget } from './monthStore';
import { signInWindow } from './signInWindow';
import { KEEPING } from './thisComputer';

const app = initializeApp(firebaseConfig);

const isNativePlatform = Capacitor.isNativePlatform && Capacitor.isNativePlatform();

// A closed tab opened again starts empty, unless the computer is their own.
if (!isNativePlatform) startTab();

// Native (Capacitor): the session stays on the device (IndexedDB, with
// localStorage as a fallback), so it survives backgrounding and restarts.
// Started with initializeAuth and no popup/redirect helper: the app signs in
// with email and password (plus an authenticator code) or the phone's own
// Google and Apple sheets, never a popup or redirect. getAuth() would add that
// helper, and on Android it loads apis.google.com/js/api.js and an auth iframe
// before the signed-in user is known, so a slow or broken connection held
// start-up on the spinner (60 s per stalled request on the emulator).
//
// Web: as getAuth() does it, except that the helper waits until a Google or
// Apple button is on the screen (services/signInWindow.ts): Safari and phones'
// browsers did the same loading there, on every page. The sign-in ends when
// the tab closes, unless they said the computer is their own
// (services/thisComputer.ts).
export const auth: Auth = isNativePlatform
  ? initializeAuth(app, { persistence: [indexedDBLocalPersistence, browserLocalPersistence] })
  : initializeAuth(app, {
    persistence: [indexedDBLocalPersistence, browserLocalPersistence, browserSessionPersistence],
    popupRedirectResolver: signInWindow(browserPopupRedirectResolver),
  });

if (!isNativePlatform) {
  setPersistence(auth, KEEPING === 'own' ? browserLocalPersistence : browserSessionPersistence).catch(() => {
    log.warn('Failed to set sign-in persistence');
  });
}

// Firestore's cache stays on the device, so the wallet opens and saves without
// a connection. On a computer that isn't theirs it lives in the tab instead,
// and keeps what it has read for as long (up to its usual 40 MB).
export const db = initializeFirestore(app, {
  localCache: KEEPING === 'nothing' ? memoryLocalCache({ garbageCollector: memoryLruGarbageCollector() }) : persistentLocalCache(),
}, DATABASE);

/** Firestore's own address for its REST API, unless this says another. The browser checks point it at the emulator. */
const firestoreRestBase: string | undefined = undefined;

/** That API as the signed-in person: the move to month storage (services/monthStore.ts) and the move to Mumbai (services/moveHome.ts). */
export const restTarget = (): RestTarget => ({
  projectId: firebaseConfig.projectId,
  base: firestoreRestBase,
  token: () => (auth.currentUser ? auth.currentUser.getIdToken() : Promise.reject(new Error('Signed out'))),
});

export default app;
