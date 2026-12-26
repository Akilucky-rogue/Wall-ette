// Firebase for the website: the same project as the Wall·ette app, so an
// account made here is the account the app signs in to.
//
// Pages are rendered at build time in Node, where Firebase must not start, so
// everything here loads on first use in the browser (from a click or an
// effect), never at import.
import type { FirebaseApp } from "firebase/app";
import type { Auth } from "firebase/auth";
import type { Firestore } from "firebase/firestore";
import { forgetLock, ownComputer, startTab } from "./browser-copies";
import { signInWindow } from "./sign-in-window";

// Public web configuration (the same as the app's services/firebase.ts).
// authDomain is wall-ette.com, so the Google popup runs on the site's own
// address (wall-ette.com/__/auth/handler); see services/firebase.ts.
const CONFIG = {
  apiKey: "AIzaSyD-hkH72RsRSKwpltZQSZSfEzynqb8n4Os",
  authDomain: "wall-ette.com",
  projectId: "wall-e-7a113",
  storageBucket: "wall-e-7a113.firebasestorage.app",
  messagingSenderId: "881370415293",
  appId: "1:881370415293:web:46ddaf1f8ae83fcd1877d4",
};
/** The database, in Google's Mumbai region (services/firebaseConfig.ts). */
const DATABASE = "mumbai";

let appPromise: Promise<FirebaseApp> | undefined;
let authPromise: Promise<Auth> | undefined;
let dbPromise: Promise<Firestore> | undefined;

function app(): Promise<FirebaseApp> {
  appPromise ??= import("firebase/app").then(({ initializeApp, getApps }) => getApps()[0] ?? initializeApp(CONFIG));
  return appPromise;
}

/**
 * Firebase Auth, kept as the web app keeps it, so signing in here and opening
 * /app is one sign-in: for this browser tab, or until they sign out once
 * they've told the app the computer is their own (lib/browser-copies.ts).
 * Nothing is asked of Google until a page has its or Apple's button
 * (lib/sign-in-window.ts).
 */
export function firebaseAuth(): Promise<Auth> {
  authPromise ??= Promise.all([app(), import("firebase/auth")]).then(async ([a, m]) => {
    startTab();
    const auth = m.initializeAuth(a, {
      persistence: [m.indexedDBLocalPersistence, m.browserLocalPersistence, m.browserSessionPersistence],
      popupRedirectResolver: signInWindow(m.browserPopupRedirectResolver),
    });
    await m.setPersistence(auth, ownComputer() ? m.browserLocalPersistence : m.browserSessionPersistence).catch(() => {});
    return auth;
  });
  return authPromise;
}

export function firestore(): Promise<Firestore> {
  dbPromise ??= Promise.all([app(), import("firebase/firestore")]).then(([a, m]) => m.getFirestore(a, DATABASE));
  return dbPromise;
}

/** Where people go once signed in: the web app, beside this site. */
export const APP_URL = "/app";

/** Signed in: on to the web app, unlocked if it had locked itself. */
export function openApp(): void {
  try {
    forgetLock(sessionStorage);
    forgetLock(localStorage);
  } catch {
    // Storage is blocked, so no lock was kept.
  }
  window.location.assign(APP_URL);
}
