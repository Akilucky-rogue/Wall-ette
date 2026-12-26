/**
 * Sign in with Google.
 *
 * Android: Google's own account picker (Android's Credential Manager, through
 * @capgo/capacitor-social-login) returns an ID token issued for this Firebase
 * project's web client, and Firebase signs in with that. No web page or popup
 * is involved, so it works inside the app's WebView, and Firebase Auth needs
 * no popup helper (services/firebase.ts).
 * iOS (from 1.12): the same plugin with the app's iOS client, once it exists
 * (GOOGLE_IOS_CLIENT_ID in services/socialLogin.ts), and only beside Sign in
 * with Apple; until then the button isn't shown there.
 * Web (wall-ette.com/app): Firebase's Google popup.
 *
 * Outside the code (docs/PLAY_SUBMISSION.md, "Sign in with Google"): the Google
 * provider switched on in Firebase Authentication; the SHA-1 of every key that
 * signs an installed copy (debug, upload, Play app signing) on the Android app
 * in Firebase project settings; and wall-ette.com among the authorized domains.
 */
import {
  GoogleAuthProvider,
  getAdditionalUserInfo,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
  signInWithCredential,
  signInWithPopup,
  type User,
  type UserCredential,
} from 'firebase/auth';
import { auth } from './firebase';
import { inSignInWindow } from './signInWindow';
import { native, socialLogin } from './socialLogin';

export { GOOGLE_IOS_CLIENT_ID, GOOGLE_WEB_CLIENT_ID, googleSignInAvailable } from './socialLogin';
export { googleErrorMessage, isSignInCancel as isGoogleCancel } from './signInText';

/** Google's ID token for the account the person picks (Android, iPhone). */
async function nativeIdToken(): Promise<string> {
  const SocialLogin = await socialLogin();
  const res = await SocialLogin.login({ provider: 'google', options: {} });
  const token = (res?.result as { idToken?: string | null } | undefined)?.idToken;
  if (!token) throw Object.assign(new Error('Google returned no ID token'), { code: 'google/no-token' });
  return token;
}

function popupProvider(): GoogleAuthProvider {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  return provider;
}

/** Signs in (or creates the account, the first time) with Google. */
export async function signInWithGoogle(): Promise<{ credential: UserCredential; isNewUser: boolean }> {
  const credential = native()
    ? await signInWithCredential(auth, GoogleAuthProvider.credential(await nativeIdToken()))
    : await inSignInWindow(() => signInWithPopup(auth, popupProvider()));
  return { credential, isNewUser: getAdditionalUserInfo(credential)?.isNewUser ?? false };
}

/** Confirms it's still them, for the lock screen and account deletion. */
export async function reauthenticateWithGoogle(user: User): Promise<void> {
  if (native()) await reauthenticateWithCredential(user, GoogleAuthProvider.credential(await nativeIdToken()));
  else await inSignInWindow(() => reauthenticateWithPopup(user, popupProvider()));
}

/** After sign-out: the next Google sign-in shows the account picker again (Android). */
export async function forgetGoogleAccount(): Promise<void> {
  if (!native()) return;
  try {
    await (await socialLogin()).logout({ provider: 'google' });
  } catch {
    /* nothing to forget */
  }
}

export const signsInWithGoogle = (user: User | null | undefined): boolean =>
  !!user?.providerData?.some((p) => p.providerId === 'google.com');

export const hasPassword = (user: User | null | undefined): boolean =>
  !!user?.providerData?.some((p) => p.providerId === 'password');
