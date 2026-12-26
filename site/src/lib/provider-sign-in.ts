// Sign in with Google or Apple on the website, in a popup: the same Firebase
// account as the Wall·ette app (services/googleSignIn.ts and
// services/appleSignIn.ts there). A first sign-in creates the account, with
// the consent the note beside the buttons asks for recorded as an email
// sign-up's is.
import type { MultiFactorResolver } from "firebase/auth";
import { firebaseAuth, firestore } from "@/lib/firebase";
import { TERMS_VERSION, errorCode } from "@/lib/auth-rules";
import { inSignInWindow } from "@/lib/sign-in-window";

/**
 * Sign in with Apple is set up: the Services ID and key in Firebase's Apple
 * provider (the app's docs/IOS.md, "Sign in with Apple"). The app's
 * services/socialLogin.ts has the same switch; they change together.
 */
export const APPLE_SIGN_IN_ON: boolean = true;

export type Provider = "google" | "apple";

export type ProviderOutcome =
  | { status: "signed-in" }
  | { status: "cancelled" }
  | { status: "second-factor"; resolver: MultiFactorResolver }
  | { status: "failed"; message: string };

export async function continueWith(via: Provider): Promise<ProviderOutcome> {
  const [auth, m] = await Promise.all([firebaseAuth(), import("firebase/auth")]);
  let provider: InstanceType<typeof m.GoogleAuthProvider> | InstanceType<typeof m.OAuthProvider>;
  if (via === "apple") {
    const apple = new m.OAuthProvider("apple.com");
    apple.addScope("email");
    apple.addScope("name");
    provider = apple;
  } else {
    const google = new m.GoogleAuthProvider();
    google.setCustomParameters({ prompt: "select_account" });
    provider = google;
  }
  try {
    const credential = await inSignInWindow(() => m.signInWithPopup(auth, provider));
    if (m.getAdditionalUserInfo(credential)?.isNewUser) {
      try {
        const [db, f] = await Promise.all([firestore(), import("firebase/firestore")]);
        await f.setDoc(f.doc(db, "users", credential.user.uid), { termsAccepted: true, termsVersion: TERMS_VERSION, termsAcceptedAt: f.serverTimestamp(), termsAcceptedVia: via, ageConfirmed: "adult" }, { merge: true });
      } catch {
        // The account exists either way.
      }
    }
    return { status: "signed-in" };
  } catch (e) {
    const code = errorCode(e);
    if (code === "auth/multi-factor-auth-required") return { status: "second-factor", resolver: m.getMultiFactorResolver(auth, e as Parameters<typeof m.getMultiFactorResolver>[1]) };
    if (code === "auth/popup-closed-by-user" || code === "auth/cancelled-popup-request") return { status: "cancelled" };
    return { status: "failed", message: providerMessage(via, code) };
  }
}

/** A failed Google or Apple sign-in, in the app's words. */
export function providerMessage(via: Provider, code: string | undefined): string {
  const name = via === "apple" ? "Apple" : "Google";
  const method = via === "apple" ? "Sign in with Apple" : "Google sign-in";
  switch (code) {
    case "auth/popup-blocked":
      return `Your browser blocked ${name}’s window. Allow pop-ups for this site and try again.`;
    case "sign-in/not-ready":
      return `${name}’s window wasn’t ready yet. Tap the button again.`;
    case "auth/account-exists-with-different-credential":
      return "This email already has a Wall·ette account. Sign in the way you did before.";
    case "auth/network-request-failed":
      return "You’re offline. Connect to the internet and try again.";
    case "auth/operation-not-allowed":
    case "auth/unauthorized-domain":
      return `${method} isn’t switched on yet. Use your email for now.`;
    case "auth/user-disabled":
      return "This account has been switched off. Write to us from the Contact page.";
    case "auth/too-many-requests":
      return "Too many attempts. Wait a few minutes, then try again.";
    default:
      return `${method} didn’t work. Try again, or use your email.`;
  }
}
