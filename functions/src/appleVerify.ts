/**
 * Checking what the App Store signs, with Apple's App Store Server Library:
 * transactions the app sends after a purchase or restore, renewal info, and
 * App Store Server Notifications (version 2). Every one is a JWS whose
 * certificate chain must lead to Apple Root CA - G3 (functions/certs), for
 * this app's bundle id, in the environment it says it's from. Without
 * Firebase, so scripts/check-apple-server.mjs can test it with a made-up
 * chain of its own.
 */
import {
  Environment, SignedDataVerifier, VerificationException, VerificationStatus,
} from '@apple/app-store-server-library';
import { peekEnvironment, type AppleRenewal, type AppleTransaction } from './apple.js';

/** Why a signed payload wasn't accepted: refused for good, worth retrying later, or the server isn't set up. */
export class AppleCheckError extends Error {
  constructor(readonly kind: 'invalid' | 'retry' | 'setup', message: string) {
    super(message);
  }
}

export interface AppleVerifiers {
  /** The verifier for the environment a payload says it's from. */
  forPayload(jws: string): SignedDataVerifier;
}

/**
 * Production and Sandbox verifiers (TestFlight, App Review and sandbox
 * testers buy in Sandbox; their grants are marked as tests). Production
 * also checks the app's Apple ID, so it needs config/apple.appAppleId.
 * `online` checks the certificates' revocation with Apple each time.
 */
export function makeVerifiers(roots: Buffer[], bundleId: string, appAppleId: number | null, online: boolean): AppleVerifiers {
  const made = new Map<string, SignedDataVerifier>();
  return {
    forPayload(jws: string): SignedDataVerifier {
      const env = peekEnvironment(jws);
      if (env !== Environment.PRODUCTION && env !== Environment.SANDBOX) {
        throw new AppleCheckError('invalid', `Not from the App Store (environment ${env ?? 'missing'}).`);
      }
      if (env === Environment.PRODUCTION && !appAppleId) {
        throw new AppleCheckError('setup', "config/apple.appAppleId isn't set, so App Store purchases can't be checked yet.");
      }
      let v = made.get(env);
      if (!v) {
        v = new SignedDataVerifier(roots, online, env, bundleId, appAppleId ?? undefined);
        made.set(env, v);
      }
      return v;
    },
  };
}

function refused(e: unknown): AppleCheckError {
  if (e instanceof AppleCheckError) return e;
  if (e instanceof VerificationException) {
    return e.status === VerificationStatus.RETRYABLE_VERIFICATION_FAILURE
      ? new AppleCheckError('retry', 'Apple could not be reached to check the certificate.')
      : new AppleCheckError('invalid', `Not signed by the App Store for this app (${VerificationStatus[e.status] ?? e.status}).`);
  }
  return new AppleCheckError('invalid', e instanceof Error ? e.message : String(e));
}

/** A transaction the App Store signed for this app. */
export async function verifiedTransaction(v: AppleVerifiers, jws: string): Promise<AppleTransaction> {
  try {
    return (await v.forPayload(jws).verifyAndDecodeTransaction(jws)) as AppleTransaction;
  } catch (e) {
    throw refused(e);
  }
}

/** Renewal info the App Store signed for this app. */
export async function verifiedRenewal(v: AppleVerifiers, jws: string): Promise<AppleRenewal> {
  try {
    return (await v.forPayload(jws).verifyAndDecodeRenewalInfo(jws)) as AppleRenewal;
  } catch (e) {
    throw refused(e);
  }
}

export interface AppleNotice {
  type: string;
  subtype: string | null;
  uuid: string | null;
  environment: string | null;
  transaction: AppleTransaction | null;
  renewal: AppleRenewal | null;
}

/**
 * An App Store Server Notification (version 2): the notification itself and
 * the transaction and renewal info inside it, each checked.
 */
export async function verifiedNotification(v: AppleVerifiers, signedPayload: string): Promise<AppleNotice> {
  let decoded;
  try {
    decoded = await v.forPayload(signedPayload).verifyAndDecodeNotification(signedPayload);
  } catch (e) {
    throw refused(e);
  }
  const data = decoded.data;
  return {
    type: String(decoded.notificationType ?? ''),
    subtype: decoded.subtype ? String(decoded.subtype) : null,
    uuid: decoded.notificationUUID ?? null,
    environment: data?.environment ? String(data.environment) : null,
    transaction: data?.signedTransactionInfo ? await verifiedTransaction(v, data.signedTransactionInfo) : null,
    renewal: data?.signedRenewalInfo ? await verifiedRenewal(v, data.signedRenewalInfo) : null,
  };
}
