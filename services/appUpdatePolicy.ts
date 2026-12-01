/**
 * When to require an update: from Google Play on Android, from the App Store
 * on iPhone (the end of this file).
 *
 * Pure logic with no imports, so scripts/check-app-updates.mjs can test it in
 * Node. services/appUpdates.ts feeds it what the store reports and acts on the plan.
 * The numbers mirror Google Play's in-app update API, as passed through by
 * @capawesome/capacitor-app-update.
 *
 * From 1.10.0 every update Play offers is required: nobody keeps using an old
 * version. It only blocks when Play actually offers an update, so a phone the
 * update hasn't reached yet (a staged rollout, an older Android) is never
 * locked out. Builds up to 1.9.0 require one only below
 * `androidMinVersionCode` in the Firestore document config/app (or at in-app
 * update priority 4–5), and they still read it: raising it is how those
 * builds are made to update.
 */

export const UpdateAvailability = {
  UNKNOWN: 0,
  NOT_AVAILABLE: 1,
  AVAILABLE: 2,
  /** An update the app started (flexible or immediate) is still running. */
  IN_PROGRESS: 3,
} as const;

/** Install status of a flexible update that has finished downloading. */
export const INSTALL_DOWNLOADED = 11;

export interface UpdateFacts {
  availability: number;
  installStatus: number;
  immediateAllowed: boolean;
}

/**
 * - `ready-required`: an update has downloaded; block the app until a
 *   restart installs it.
 * - `immediate`: run Google's full-screen update.
 * - `required-store`: Google's full-screen update can't start (one is
 *   already running, or Play doesn't allow it); block the app and send
 *   people to the store page.
 * - `none`: nothing to do.
 */
export type UpdatePlan = 'none' | 'ready-required' | 'immediate' | 'required-store';

/**
 * What the last check found, for Account → About and the bell:
 * - `latest`: the store has nothing newer for this phone.
 * - `available`: the store has a newer version.
 * - `downloading`: an update is downloading (Android).
 * - `ready`: an update has downloaded and waits for a restart (Android).
 * - `not-from-play`: this copy wasn't installed from Google Play (a build from
 *   Android Studio, or an APK), so Play can't update it.
 * - `not-allowed`: Play can't update apps on this phone just now.
 * - `not-on-store`: the App Store doesn't list Wall-ette in its country yet
 *   (iPhone, before the App Store release; TestFlight builds get this).
 * - `needs-newer-ios`: the App Store's newer version needs a later iOS than
 *   this iPhone has, so it can't be installed here.
 * - `unavailable`: the store couldn't be asked: offline, no Play Store, or no answer.
 */
export type UpdateFinding =
  | 'latest' | 'available' | 'downloading' | 'ready'
  | 'not-from-play' | 'not-allowed' | 'not-on-store' | 'needs-newer-ios' | 'unavailable';

export function findingOf(availability: number, installStatus: number): UpdateFinding {
  if (installStatus === INSTALL_DOWNLOADED) return 'ready';
  if (availability === UpdateAvailability.IN_PROGRESS) return 'downloading';
  if (availability === UpdateAvailability.AVAILABLE) return 'available';
  if (availability === UpdateAvailability.NOT_AVAILABLE) return 'latest';
  return 'unavailable';
}

/**
 * A failed check, from Play's error message. Play refuses with
 * InstallErrorCode.ERROR_APP_NOT_OWNED (-10) when the app wasn't installed
 * from Play: "Install Error(-10): The app is not owned by any user on this device…",
 * and with ERROR_INSTALL_NOT_ALLOWED (-6) when the phone won't allow it just
 * now: no Google account in Play, low storage or battery. Neither is the
 * connection, which is what 'unavailable' says.
 */
export function failureOf(message: string): UpdateFinding {
  if (/Install Error\(-10\)|ERROR_APP_NOT_OWNED|not owned by any user/i.test(message)) return 'not-from-play';
  if (/Install Error\(-6\)|ERROR_INSTALL_NOT_ALLOWED|not allowed, due to the current device state/i.test(message)) return 'not-allowed';
  return 'unavailable';
}

export function planUpdate(f: UpdateFacts): UpdatePlan {
  if (f.installStatus === INSTALL_DOWNLOADED) return 'ready-required';
  if (f.availability === UpdateAvailability.IN_PROGRESS) return 'required-store';
  if (f.availability !== UpdateAvailability.AVAILABLE) return 'none';
  return f.immediateAllowed ? 'immediate' : 'required-store';
}

// ── The App Store (iPhone) ───────────────────────────────────────────────────
// iPhones have nothing like Play's in-app updates, so the iPhone app asks
// Apple's public lookup (itunes.apple.com/lookup) which version the App Store
// lists, and sends people to its page.

/**
 * Compares dotted version numbers part by part, as numbers: 1.10.0 is above
 * 1.9.2, and a missing part counts as 0 (18.6 equals 18.6.0). Below zero when
 * a is lower than b, zero when they're equal, above zero when a is higher.
 */
export function compareVersions(a: string, b: string): number {
  const pa = a.trim().split('.');
  const pb = b.trim().split('.');
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (parseInt(pa[i] ?? '0', 10) || 0) - (parseInt(pb[i] ?? '0', 10) || 0);
    if (d !== 0) return d;
  }
  return 0;
}

/** The iOS version in a WebKit user agent ("CPU iPhone OS 17_5 like Mac OS X" → 17.5), or null. */
export function iosVersionOf(userAgent: string): string | null {
  const m = /\bOS (\d+)_(\d+)(?:_(\d+))? like Mac OS X/.exec(userAgent);
  return m ? [m[1], m[2], m[3]].filter(Boolean).join('.') : null;
}

/**
 * From iOS 26, WebKit puts a frozen iOS 18 version in the user agent (18.6 in
 * Safari, 18.6 or 18.7 in an app's web view) whatever iOS the phone runs. A
 * version at or above this one may be any later iOS.
 */
export const FROZEN_IOS_FROM = '18.6';

/** Wall-ette as the App Store lists it. */
export interface StoreRelease {
  version: string;
  /** The oldest iOS the listed version installs on, e.g. 15.0; empty if Apple didn't say. */
  minimumOsVersion: string;
  /** The App Store's number for the app: its page is apps.apple.com/app/id<storeId>. */
  storeId: string;
}

/**
 * The first result of Apple's lookup, or null when the store lists nothing
 * (not out in that country yet). Throws on an answer it can't read, which the
 * caller counts as the store not answering.
 */
export function storeReleaseOf(answer: unknown): StoreRelease | null {
  const json: unknown = typeof answer === 'string' ? JSON.parse(answer) : answer;
  const results = (json as { results?: unknown } | null)?.results;
  if (!Array.isArray(results)) throw new Error('Not an App Store lookup answer');
  const first = results[0] as Record<string, unknown> | undefined;
  if (!first) return null;
  const version = typeof first.version === 'string' ? first.version.trim() : '';
  const storeId = typeof first.trackId === 'number' || typeof first.trackId === 'string' ? String(first.trackId) : '';
  if (!/^\d+(\.\d+)*$/.test(version) || !/^\d+$/.test(storeId)) throw new Error('App Store lookup answer without a version or id');
  const minimumOsVersion = typeof first.minimumOsVersion === 'string' ? first.minimumOsVersion.trim() : '';
  return { version, minimumOsVersion, storeId };
}

export interface AppStorePlan {
  finding: UpdateFinding;
  /** Block the app with "Time to update" until the newer version is installed. */
  required: boolean;
}

/**
 * On iPhone, as on Android from 1.10.0, every newer version the App Store
 * lists is required, but only when this iPhone can install it: a version that
 * needs a later iOS never blocks the phone. When the phone's iOS can't be
 * told (WebKit's frozen version, or no user agent), nothing blocks and the
 * App Store decides when the Update button opens it.
 */
export function planAppStore(current: string, release: StoreRelease | null, deviceIos: string | null): AppStorePlan {
  if (!release) return { finding: 'not-on-store', required: false };
  if (compareVersions(release.version, current) <= 0) return { finding: 'latest', required: false };
  const needs = release.minimumOsVersion;
  if (!needs || (deviceIos !== null && compareVersions(deviceIos, needs) >= 0)) return { finding: 'available', required: true };
  if (deviceIos !== null && compareVersions(deviceIos, FROZEN_IOS_FROM) < 0) return { finding: 'needs-newer-ios', required: false };
  return { finding: 'available', required: false };
}
