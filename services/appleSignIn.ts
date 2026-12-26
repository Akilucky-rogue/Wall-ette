/**
 * Sign in with Apple.
 *
 * iPhone (from 1.12): Apple's own sheet (AuthenticationServices, through
 * @capgo/capacitor-social-login) returns an identity token issued for the
 * app's bundle ID, and Firebase signs in with it. Each request carries a fresh
 * random nonce: Apple gets its SHA-256 and writes that into the token, Firebase
 * gets the nonce itself and checks that the two agree, so a token can't be
 * used twice.
 * Web (wall-ette.com/app): Firebase's Apple popup, through the Services ID.
 * Android: not offered. Someone who joined with Apple sets a password with
 * "Forgot password" (the email reaches Apple's private relay too) and signs in
 * with their email there.
 *
 * Deleting the account also ends Wall·ette's access at Apple, as App Review
 * Guideline 5.1.1(v) asks: the sign-in that confirms the deletion hands back a
 * one-time code (iPhone) or an access token (web), and Firebase revokes it
 * with Apple.
 *
 * Outside the code (docs/IOS.md, "Sign in with Apple"): Sign in with Apple on
 * the App ID and in ios/App/App/App.entitlements; a Sign in with Apple key and
 * a Services ID returning to wall-ette.com/__/auth/handler; the Apple provider
 * switched on in Firebase Authentication with both; then APPLE_SIGN_IN_ON in
 * services/socialLogin.ts.
 */
import {
  OAuthProvider,
  getAdditionalUserInfo,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
  revokeAccessToken,
  signInWithCredential,
  signInWithPopup,
  updateProfile,
  type User,
  type UserCredential,
} from 'firebase/auth';
import type { FirebaseError } from 'firebase/app';
import { auth } from './firebase';
import { firebaseConfig } from './firebaseConfig';
import { inSignInWindow } from './signInWindow';
import { native, platform, socialLogin } from './socialLogin';
import { codeOf } from './signInText';
import { sha256Hex } from '../utils/sha256';
import { log } from '../utils/log';

export { appleSignInAvailable } from './socialLogin';
export { appleErrorMessage, isSignInCancel as isAppleCancel } from './signInText';

const APPLE = 'apple.com';
/** The iPhone app (capacitor.config.ts appId): Apple issues its codes to this. */
const IOS_BUNDLE_ID = 'com.wallette.app';

/** What Apple's sheet returned on the iPhone. */
interface AppleSheet {
  idToken: string;
  rawNonce: string;
  /** One-time authorization code, valid for five minutes, for revoking. */
  code: string;
  /** The person's name: Apple gives it on the first sign-in only. */
  name: string;
}

/** 32 random bytes as hex: the nonce Firebase checks the token against. */
function randomNonce(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
}

async function appleSheet(): Promise<AppleSheet> {
  const SocialLogin = await socialLogin();
  const rawNonce = randomNonce();
  const res = await SocialLogin.login({ provider: 'apple', options: { nonce: await sha256Hex(rawNonce) } });
  const r = res?.result as {
    idToken?: string | null;
    authorizationCode?: string;
    accessToken?: { token?: string } | null;
    profile?: { givenName?: string | null; familyName?: string | null };
  } | undefined;
  if (!r?.idToken) throw Object.assign(new Error('Apple returned no identity token'), { code: 'apple/no-token' });
  const name = [r.profile?.givenName, r.profile?.familyName].map(part => (part ?? '').trim()).filter(Boolean).join(' ');
  return { idToken: r.idToken, rawNonce, code: r.authorizationCode ?? r.accessToken?.token ?? '', name };
}

const credentialOf = (sheet: AppleSheet) =>
  new OAuthProvider(APPLE).credential({ idToken: sheet.idToken, rawNonce: sheet.rawNonce });

function popupProvider(): OAuthProvider {
  const provider = new OAuthProvider(APPLE);
  provider.addScope('email');
  provider.addScope('name');
  return provider;
}

/** Signs in (or creates the account, the first time) with Apple. */
export async function signInWithApple(): Promise<{ credential: UserCredential; isNewUser: boolean }> {
  let credential: UserCredential;
  if (native()) {
    const sheet = await appleSheet();
    credential = await signInWithCredential(auth, credentialOf(sheet));
    // The name isn't in Apple's token, so Firebase can't keep it on its own
    // here; the web popup keeps it itself.
    if (sheet.name && !credential.user.displayName) {
      await updateProfile(credential.user, { displayName: sheet.name.slice(0, 80) })
        .catch(() => log.warn('Name from Apple not saved'));
    }
  } else {
    credential = await inSignInWindow(() => signInWithPopup(auth, popupProvider()));
  }
  return { credential, isNewUser: getAdditionalUserInfo(credential)?.isNewUser ?? false };
}

/** What a fresh Apple sign-in handed back: enough to end Wall·ette's access at Apple. */
export type AppleGrant = { code: string } | { accessToken: string } | null;

/** The grant rides on a failed sign-in's error: a two-factor step still to come doesn't lose it. */
const withGrant = (e: unknown, grant: AppleGrant): unknown =>
  typeof e === 'object' && e !== null && grant ? Object.assign(e, { appleGrant: grant }) : e;

/** The grant from an Apple sign-in that stopped for the two-factor code, for once that's entered. */
export const appleGrantOf = (e: unknown): AppleGrant =>
  (typeof e === 'object' && e !== null && 'appleGrant' in e ? (e as { appleGrant: AppleGrant }).appleGrant : null);

/** Confirms it's still them, for the lock screen, two-factor sign-in and account deletion. */
export async function reauthenticateWithApple(user: User): Promise<AppleGrant> {
  if (native()) {
    const sheet = await appleSheet();
    const grant: AppleGrant = sheet.code ? { code: sheet.code } : null;
    try {
      await reauthenticateWithCredential(user, credentialOf(sheet));
    } catch (e) {
      throw withGrant(e, grant);
    }
    return grant;
  }
  try {
    const result = await inSignInWindow(() => reauthenticateWithPopup(user, popupProvider()));
    const accessToken = OAuthProvider.credentialFromResult(result)?.accessToken;
    return accessToken ? { accessToken } : null;
  } catch (e) {
    const accessToken = OAuthProvider.credentialFromError(e as FirebaseError)?.accessToken;
    throw withGrant(e, accessToken ? { accessToken } : null);
  }
}

/**
 * The iPhone's one-time code, revoked through Firebase the way Firebase's own
 * iOS SDK sends it (the JavaScript SDK revokes access tokens only): Firebase
 * swaps the code for Apple's token with the key, then revokes that.
 */
async function revokeCode(code: string, idToken: string): Promise<boolean> {
  const url = `https://identitytoolkit.googleapis.com/v2/accounts:revokeToken?key=${encodeURIComponent(firebaseConfig.apiKey)}`;
  const body = JSON.stringify({ providerId: APPLE, tokenType: 'CODE', token: code, idToken });
  const send = (headers: Record<string, string>) =>
    fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body });
  let res: Response;
  try {
    // With the app's bundle ID, as the iOS SDK sends every request: the code
    // was issued to it.
    res = await send({ 'X-Ios-Bundle-Identifier': IOS_BUNDLE_ID });
  } catch {
    // Refused before it was sent (the browser's cross-origin check), so the
    // code is still unused: once more without the header.
    res = await send({});
  }
  if (!res.ok) log.warn('Apple revoke refused:', res.status);
  return res.ok;
}

/**
 * Ends Wall·ette's access at Apple, just before the account is deleted. True
 * once Firebase confirms it. False leaves it to the person: iPhone Settings →
 * their name → Sign in with Apple → Wall·ette → Stop Using.
 */
export async function revokeAppleAccess(user: User, grant: AppleGrant): Promise<boolean> {
  if (!grant) return false;
  try {
    if ('accessToken' in grant) {
      await revokeAccessToken(auth, grant.accessToken);
      return true;
    }
    return await revokeCode(grant.code, await user.getIdToken());
  } catch (e) {
    log.warn('Apple revoke failed:', codeOf(e) || 'network');
    return false;
  }
}

/**
 * The iPhone keeps Apple's last token after sign-in, and the name from the
 * first one: sign-out forgets the token, account deletion both.
 */
export async function forgetAppleSession(alsoName = false): Promise<void> {
  if (platform() !== 'ios') return;
  try {
    await (await socialLogin()).logout({ provider: 'apple', clearCachedUserInfo: alsoName });
  } catch {
    /* nothing kept */
  }
}

export const signsInWithApple = (user: User | null | undefined): boolean =>
  !!user?.providerData?.some((p) => p.providerId === APPLE);
