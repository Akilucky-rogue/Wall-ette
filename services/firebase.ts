import { initializeApp } from 'firebase/app';
import {
  getAuth,
  initializeAuth,
  setPersistence,
  browserLocalPersistence,
  browserSessionPersistence,
  indexedDBLocalPersistence,
  type Auth,
} from 'firebase/auth';
import { initializeFirestore, memoryLocalCache, memoryLruGarbageCollector, persistentLocalCache } from 'firebase/firestore';
import { Capacitor } from '@capacitor/core';
import { log } from '../utils/log';
import { firebaseConfig } from './firebaseConfig';
import { startTab } from './browserCopies';
import { KEEPING } from './thisComputer';

const app = initializeApp(firebaseConfig);

const isNativePlatform = Capacitor.isNativePlatform && Capacitor.isNativePlatform();

// A closed tab opened again starts empty, unless the computer is their own.
if (!isNativePlatform) startTab();

// Native (Capacitor): the session stays on the device (IndexedDB, with
// localStorage as a fallback), so it survives backgrounding and restarts.
// Started with initializeAuth and no popup/redirect helper: the app signs in
// with email and password (plus an authenticator code), never a Google popup
// or redirect. getAuth() would add that helper, and on Android it loads
// apis.google.com/js/api.js and an auth iframe before the signed-in user is
// known, so a slow or broken connection held start-up on the spinner (60 s
// per stalled request on the emulator).
//
// Web: getAuth() as before. The sign-in ends when the tab closes, unless they
// said the computer is their own (services/thisComputer.ts).
export const auth: Auth = isNativePlatform
  ? initializeAuth(app, { persistence: [indexedDBLocalPersistence, browserLocalPersistence] })
  : getAuth(app);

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
});

/**
 * Firestore's REST API, for the one-time move to month storage
 * (services/monthStore.ts); undefined means Firestore's own address. The
 * browser checks point it at the emulator.
 */
export const firestoreRestBase: string | undefined = undefined;

export default app;
