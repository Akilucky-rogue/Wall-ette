/**
 * Device biometric unlock (fingerprint / face) — native only.
 *
 * Uses @aparajita/capacitor-biometric-auth on Android/iOS. On web the helpers
 * report "unavailable" and the UI hides biometric options.
 *
 * Note: biometrics gate the LOCAL session lock (the user is already signed in
 * to Firebase). Enablement is a per-device preference stored in localStorage,
 * not synced to Firestore — a fingerprint enrolled on one phone says nothing
 * about another device.
 */
import { Capacitor } from '@capacitor/core';
import { log } from './log';

export const isNative = (): boolean => Capacitor.isNativePlatform();

// One shared module load — checkBiometry and authenticate were each paying
// for their own dynamic import, adding visible latency to the unlock prompt.
let pluginPromise: Promise<typeof import('@aparajita/capacitor-biometric-auth')> | null = null;
const loadPlugin = () => (pluginPromise ??= import('@aparajita/capacitor-biometric-auth'));

/** Kick off the plugin load early (e.g., the moment the lock screen mounts). */
export function preloadBiometric(): void {
  if (isNative()) void loadPlugin();
}

/** What the phone unlocks with, for the lock screen's words. */
export type BiometryKind = 'faceId' | 'touchId' | 'fingerprint' | 'face' | 'biometrics';

/** "Face ID", "Touch ID", "fingerprint", "face" or "biometrics". */
export function biometryWords(kind: BiometryKind): string {
  return { faceId: 'Face ID', touchId: 'Touch ID', fingerprint: 'fingerprint', face: 'face', biometrics: 'biometrics' }[kind];
}

/** Before the phone says: Face ID on an iPhone, a fingerprint on Android. */
export const likelyBiometry = (): BiometryKind => (Capacitor.getPlatform() === 'ios' ? 'faceId' : 'fingerprint');

/**
 * Whether biometrics can unlock on this phone, and which kind. The plugin's
 * numbers: 1 Touch ID, 2 Face ID, 3 fingerprint, 4 face, 5 iris (Android);
 * an Android phone with more than one says "biometrics".
 */
export async function biometryInfo(): Promise<{ available: boolean; kind: BiometryKind }> {
  if (!isNative()) return { available: false, kind: likelyBiometry() };
  try {
    const { BiometricAuth } = await loadPlugin();
    const info = await BiometricAuth.checkBiometry();
    const types = (info.biometryTypes ?? []).map(Number);
    const one = types.length > 1 ? 0 : Number(info.biometryType);
    const kind: BiometryKind = one === 1 ? 'touchId' : one === 2 ? 'faceId' : one === 3 ? 'fingerprint' : one === 4 ? 'face' : 'biometrics';
    return { available: info.isAvailable, kind };
  } catch {
    log.warn('Biometry check failed');
    return { available: false, kind: likelyBiometry() };
  }
}

/**
 * Wait until the app is in front, up to `ms`. The phone shows a biometric
 * prompt only then: one asked for as the app leaves (the lock goes on at
 * that moment with "Lock straight away") is refused, and iOS's resume comes
 * a moment before the app is active. Measured by the clock, since timers
 * sleep in the background.
 */
export async function whenInFront(ms: number): Promise<boolean> {
  if (!isNative()) return document.visibilityState === 'visible';
  const { App } = await import('@capacitor/app');
  const until = Date.now() + ms;
  for (;;) {
    try {
      const { isActive } = await App.getState();
      if (isActive && document.visibilityState === 'visible') return true;
    } catch { /* not ready yet */ }
    if (Date.now() >= until) return false;
    await new Promise(r => setTimeout(r, 120));
  }
}

/** Is a biometric sensor available and enrolled on this device? */
export async function isBiometricAvailable(): Promise<boolean> {
  if (!isNative()) return false;
  try {
    const { BiometricAuth } = await loadPlugin();
    const info = await BiometricAuth.checkBiometry();
    return info.isAvailable;
  } catch (e) {
    log.warn('Biometry check failed');
    return false;
  }
}

/** Prompt the OS biometric dialog. Resolves true on success, false otherwise. */
export async function authenticateBiometric(reason: string): Promise<boolean> {
  if (!isNative()) return false;
  try {
    const { BiometricAuth } = await loadPlugin();
    await BiometricAuth.authenticate({
      reason,
      cancelTitle: 'Use password',
      allowDeviceCredential: true, // fall back to PIN/pattern if biometrics fail
      androidTitle: 'Unlock Wall-ette',
      androidSubtitle: reason,
      androidConfirmationRequired: false,
    });
    return true;
  } catch (e) {
    // User cancelled or auth failed — caller falls back to password.
    return false;
  }
}

// ── Per-device, per-user preference ─────────────────────────────────────────

const key = (uid: string) => `biometricUnlock_${uid}`;

export const isBiometricEnabled = (uid: string): boolean => {
  try { return localStorage.getItem(key(uid)) === '1'; } catch { return false; }
};

export const setBiometricEnabled = (uid: string, enabled: boolean): void => {
  try {
    if (enabled) localStorage.setItem(key(uid), '1');
    else localStorage.removeItem(key(uid));
  } catch { /* storage unavailable — non-fatal */ }
};
