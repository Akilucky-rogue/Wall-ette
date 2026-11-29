/**
 * How long Wall-ette can be in the background before it locks (Self →
 * Account): straight away, or after up to five minutes away. Like biometric
 * unlock (utils/biometric.ts) it is per device and per account, stored on the
 * device only. App.tsx applies it when the app goes to the background.
 *
 * The test build (__QA_BUILD__) also offers Never, and starts there: it holds
 * a made-up account and is driven from a computer, so it didn't lock before
 * this setting existed. Choosing a time turns its lock on, to try it out.
 */

/** The choices, in seconds. Five minutes is the most. */
export const LOCK_AFTER_CHOICES: readonly number[] = [0, 15, 30, 60, 120, 300];
export const LOCK_AFTER_MAX = 300;
/** Test build only: no lock on leaving the app. */
export const LOCK_NEVER = -1;

const key = (uid: string) => `lockAfter_${uid}`;
const fallback = (): number => (__QA_BUILD__ ? LOCK_NEVER : 0);

/** The choices this build offers, in seconds. */
export function lockAfterChoices(): number[] {
  return __QA_BUILD__ ? [...LOCK_AFTER_CHOICES, LOCK_NEVER] : [...LOCK_AFTER_CHOICES];
}

/** A stored value made safe: a whole number of seconds, 0 to five minutes (or Never in the test build). */
export function cleanLockAfter(value: unknown): number {
  const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : typeof value === 'number' ? value : NaN;
  if (n === LOCK_NEVER) return __QA_BUILD__ ? LOCK_NEVER : 0;
  if (!Number.isFinite(n) || n < 0) return fallback();
  return Math.min(Math.round(n), LOCK_AFTER_MAX);
}

/** Seconds away before the app locks, for this account on this device. */
export function lockAfterSeconds(uid: string): number {
  try {
    const raw = localStorage.getItem(key(uid));
    return raw === null ? fallback() : cleanLockAfter(raw);
  } catch {
    return fallback();
  }
}

export function setLockAfterSeconds(uid: string, seconds: number): void {
  try { localStorage.setItem(key(uid), String(cleanLockAfter(seconds))); } catch { /* storage unavailable: non-fatal */ }
}

/** Back in the app after `awayMs` away: lock now? */
export function lockOnReturn(awayMs: number, seconds: number): boolean {
  if (seconds === LOCK_NEVER) return false;
  return awayMs >= Math.max(0, seconds) * 1000;
}

/** "Straight away", "30 seconds", "1 minute", "5 minutes", "Never". */
export function lockAfterWords(seconds: number): string {
  if (seconds === LOCK_NEVER) return 'Never';
  if (seconds <= 0) return 'Straight away';
  if (seconds < 60) return `${seconds} seconds`;
  const min = Math.round(seconds / 60);
  return `${min} minute${min === 1 ? '' : 's'}`;
}

/** The short label on its choice chip: "Now", "15 s", "1 min", "Never". */
export function lockAfterChip(seconds: number): string {
  if (seconds === LOCK_NEVER) return 'Never';
  if (seconds <= 0) return 'Now';
  return seconds < 60 ? `${seconds} s` : `${Math.round(seconds / 60)} min`;
}
