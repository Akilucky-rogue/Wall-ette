/**
 * The web app's Firebase settings: services/firebase.ts for the app, and
 * background/capture.ts for payments added while the Android app is closed
 * (from 1.10.0). They name the project and aren't secret; the Firestore rules
 * guard the data.
 */
// authDomain is wall-ette.com, the custom domain Firebase Hosting serves for
// this project, so the web's Google popup runs on Wall·ette's own address
// (wall-ette.com/__/auth/handler) and not on the Firebase project's. That
// address is an authorized redirect URI on the web OAuth client (Google Cloud
// console; docs/PLAY_SUBMISSION.md §5a). The Android app doesn't use it: it
// signs in without the popup helper (services/firebase.ts, services/googleSignIn.ts).
export const firebaseConfig = {
  apiKey: "AIzaSyD-hkH72RsRSKwpltZQSZSfEzynqb8n4Os",
  authDomain: "wall-ette.com",
  projectId: "wall-e-7a113",
  storageBucket: "wall-e-7a113.firebasestorage.app",
  messagingSenderId: "881370415293",
  appId: "1:881370415293:web:46ddaf1f8ae83fcd1877d4",
  measurementId: "G-59W9LNWQ0K"
};
