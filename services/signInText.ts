/**
 * What the sign-in methods say, and how their failures are told apart
 * (services/googleSignIn.ts, services/appleSignIn.ts).
 *
 * No imports, so scripts/check-sign-in.mjs can test it in Node.
 */

export const codeOf = (e: unknown): string =>
  typeof e === 'object' && e !== null && 'code' in e ? String((e as { code: unknown }).code) : '';

export const messageOf = (e: unknown): string =>
  typeof e === 'object' && e !== null && 'message' in e ? String((e as { message: unknown }).message) : String(e ?? '');

/** They closed Google's picker, Apple's sheet or either popup: nothing to report. */
export function isSignInCancel(e: unknown): boolean {
  const code = codeOf(e);
  return code === 'USER_CANCELLED'
    || code === 'auth/popup-closed-by-user'
    || code === 'auth/cancelled-popup-request'
    || /cancell?ed by (the )?user/i.test(messageOf(e));
}

/** A failed Google sign-in, in the app's words. */
export function googleErrorMessage(e: unknown): string {
  const code = codeOf(e);
  const message = messageOf(e);
  switch (code) {
    case 'auth/network-request-failed':
      return "You're offline. Connect to the internet and try again.";
    case 'auth/account-exists-with-different-credential':
      return 'This email already has a Wall·ette account. Sign in the way you did before.';
    case 'auth/user-mismatch':
      return "That's a different Google account. Choose the one you use for Wall·ette.";
    case 'auth/user-disabled':
      return 'This account has been switched off. Write to us from the About page.';
    case 'auth/operation-not-allowed':
    case 'auth/unauthorized-domain':
      return "Google sign-in isn't switched on yet. Use your email for now.";
    case 'auth/popup-blocked':
      return "Your browser blocked Google's window. Allow pop-ups for this site and try again.";
    case 'sign-in/not-ready':
      return "Google's window wasn't ready yet. Tap the button again.";
    case 'auth/too-many-requests':
      return 'Too many attempts. Wait a few minutes, then try again.';
    case 'auth/invalid-credential':
    case 'google/no-token':
      return "Google couldn't confirm your account. Try again.";
  }
  if (/not configured for this installed build|28444|28404|Developer console/i.test(message)) {
    return "Google sign-in isn't set up for this copy of Wall·ette yet. Use your email for now.";
  }
  if (/No credentials? available|no viable credential/i.test(message)) {
    return 'There’s no Google account on this phone. Add one in Settings, then try again.';
  }
  return "Google sign-in didn't work. Try again, or use your email.";
}

/** A failed Sign in with Apple, in the app's words. */
export function appleErrorMessage(e: unknown): string {
  const code = codeOf(e);
  switch (code) {
    case 'auth/network-request-failed':
      return "You're offline. Connect to the internet and try again.";
    case 'auth/account-exists-with-different-credential':
      return 'This email already has a Wall·ette account. Sign in the way you did before.';
    case 'auth/user-mismatch':
      return "That's a different Apple Account. Use the one you signed up with.";
    case 'auth/user-disabled':
      return 'This account has been switched off. Write to us from the About page.';
    case 'auth/operation-not-allowed':
    case 'auth/unauthorized-domain':
      return "Sign in with Apple isn't switched on yet. Use your email for now.";
    case 'auth/popup-blocked':
      return "Your browser blocked Apple's window. Allow pop-ups for this site and try again.";
    case 'sign-in/not-ready':
      return "Apple's window wasn't ready yet. Tap the button again.";
    case 'auth/too-many-requests':
      return 'Too many attempts. Wait a few minutes, then try again.';
    case 'auth/invalid-credential':
    case 'auth/missing-or-invalid-nonce':
    case 'apple/no-token':
      return "Apple couldn't confirm your account. Try again.";
  }
  // AuthenticationServices error 1000: no Apple Account on the phone, or
  // Sign in with Apple missing from this build.
  if (/AuthorizationError error 1000\b/i.test(messageOf(e))) {
    return "Apple couldn't sign you in. Check this iPhone is signed in to an Apple Account in Settings, then try again.";
  }
  return "Sign in with Apple didn't work. Try again, or use your email.";
}

/**
 * How an account signs in, after its email in Account ("Signed in as …"):
 * nothing for a password alone, otherwise its Google and Apple sign-ins and
 * any password, from the provider IDs Firebase lists for it.
 */
export function signInMethodsText(providerIds: readonly string[]): string {
  const ways = [
    providerIds.includes('google.com') ? 'Google' : '',
    providerIds.includes('apple.com') ? 'Apple' : '',
  ].filter(Boolean);
  if (ways.length === 0) return '';
  if (providerIds.includes('password')) ways.push('your password');
  if (ways.length === 1) return ` with ${ways[0]}`;
  return `, with ${ways.slice(0, -1).join(', ')} or ${ways[ways.length - 1]}`;
}
