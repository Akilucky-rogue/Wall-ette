/**
 * Two-factor sign-in with an authenticator app (Firebase TOTP: Google
 * Authenticator, Microsoft Authenticator and the like).
 *
 * The project allows it from 29 Nov 2026: Identity Platform's config has the
 * TOTP provider on (`mfa.providerConfigs[].totpProviderConfig`,
 * adjacentIntervals 5), set through the Admin API; the console has no switch
 * for TOTP. Firebase asks for a confirmed email and a recent sign-in before
 * someone enrols (TwoFactorSheet walks through both). There are no backup
 * codes: the key can go into a second device, and support can remove the
 * factor (scripts/mfa-admin.mjs) once it's sure the account is theirs.
 */
import {
  multiFactor,
  sendEmailVerification,
  getMultiFactorResolver,
  TotpMultiFactorGenerator,
  TotpSecret,
  type User,
  type MultiFactorError,
  type MultiFactorResolver,
  type UserCredential,
} from 'firebase/auth';
import { auth } from './firebase';
import { log } from '../utils/log';

export interface TotpEnrollmentStart {
  secret: TotpSecret;
  /** otpauth:// URI for QR codes and authenticator-app deep links */
  uri: string;
  /** Base32 secret for manual entry */
  secretKey: string;
}

/** The issuer authenticator apps show beside the account. */
const ISSUER = 'Wall-ette';

/** Does the signed-in user already have a TOTP factor enrolled? */
export const isTotpEnrolled = (user: User): boolean =>
  multiFactor(user).enrolledFactors.some(f => f.factorId === TotpMultiFactorGenerator.FACTOR_ID);

/** Step 1 of enrollment: generate a secret (requires recent login). */
export async function startTotpEnrollment(user: User): Promise<TotpEnrollmentStart> {
  const session = await multiFactor(user).getSession();
  const secret = await TotpMultiFactorGenerator.generateSecret(session);
  const uri = secret.generateQrCodeUrl(user.email ?? 'Wall-ette account', ISSUER);
  return { secret, uri, secretKey: secret.secretKey };
}

/** Step 2: confirm the 6-digit code from the authenticator app. */
export async function finishTotpEnrollment(
  user: User,
  secret: TotpSecret,
  code: string
): Promise<void> {
  const assertion = TotpMultiFactorGenerator.assertionForEnrollment(secret, code.trim());
  await multiFactor(user).enroll(assertion, 'Authenticator app');
}

/** Remove the TOTP factor (requires recent login). */
export async function unenrollTotp(user: User): Promise<void> {
  const factor = multiFactor(user).enrolledFactors
    .find(f => f.factorId === TotpMultiFactorGenerator.FACTOR_ID);
  if (factor) await multiFactor(user).unenroll(factor);
}

// ── Before enrolling ─────────────────────────────────────────────────────────

/**
 * Firebase enrols a second factor only for a confirmed email. Accounts made
 * with Google come confirmed; email-and-password ones may not be.
 */
export const needsEmailCheck = (user: User): boolean => !user.emailVerified;

/** Sends the confirmation link to the account's email (Firebase's own page and sender). */
export const sendEmailCheck = (user: User): Promise<void> => sendEmailVerification(user);

/** Reads the account again: true once the link in the email has been opened. */
export async function emailChecked(user: User): Promise<boolean> {
  await user.reload();
  return (auth.currentUser ?? user).emailVerified;
}

export const isRecentLoginError = (e: any): boolean => e?.code === 'auth/requires-recent-login';
export const isUnverifiedEmailError = (e: any): boolean => e?.code === 'auth/unverified-email';

// ── Sign-in / reauth resolution ──────────────────────────────────────────────

export const isMfaRequiredError = (e: any): boolean =>
  e?.code === 'auth/multi-factor-auth-required';

/** Build a resolver from the multi-factor-auth-required error. */
export const mfaResolverFromError = (e: MultiFactorError): MultiFactorResolver =>
  getMultiFactorResolver(auth, e);

/** Complete sign-in (or reauth) with the 6-digit TOTP code. */
export async function resolveTotpSignIn(
  resolver: MultiFactorResolver,
  code: string
): Promise<UserCredential> {
  const hint = resolver.hints.find(h => h.factorId === TotpMultiFactorGenerator.FACTOR_ID);
  if (!hint) {
    log.warn('No TOTP factor on account');
    throw new Error('No authenticator app is enrolled on this account.');
  }
  const assertion = TotpMultiFactorGenerator.assertionForSignIn(hint.uid, code.trim());
  return resolver.resolveSignIn(assertion);
}

/** Plain words for what went wrong. */
export function mfaErrorMessage(e: any): string {
  switch (e?.code) {
    case 'auth/operation-not-allowed':
      return "Two-factor sign-in isn't available right now. Try again later.";
    case 'auth/invalid-verification-code':
    case 'auth/missing-code':
      return "That code didn't match. Use the newest code in your authenticator app.";
    case 'auth/totp-challenge-timeout':
    case 'auth/code-expired':
      return 'That took too long. Start again.';
    case 'auth/requires-recent-login':
      return "Confirm it's you first.";
    case 'auth/unverified-email':
      return 'Confirm your email first.';
    case 'auth/maximum-second-factor-count-exceeded':
      return 'This account already has an authenticator app. Turn two-factor off first to set up a new one.';
    case 'auth/wrong-password':
    case 'auth/invalid-credential':
      return "That password isn't right.";
    case 'auth/too-many-requests':
      return 'Too many tries. Wait a few minutes, then try again.';
    case 'auth/network-request-failed':
      return 'No connection. Check it and try again.';
    default:
      return e?.message?.replace('Firebase: ', '') || 'Something went wrong. Try again.';
  }
}
