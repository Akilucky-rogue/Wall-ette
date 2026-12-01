/**
 * When to require a Google Play update.
 *
 * Pure logic with no imports, so scripts/check-app-updates.mjs can test it in
 * Node. services/appUpdates.ts feeds it what Play reports and acts on the plan.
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
 * - `latest`: Google Play has nothing newer for this phone.
 * - `available`: Play has a newer version.
 * - `downloading`: an update is downloading.
 * - `ready`: an update has downloaded and waits for a restart.
 * - `not-from-play`: this copy wasn't installed from Google Play (a build from
 *   Android Studio, or an APK), so Play can't update it.
 * - `unavailable`: Play couldn't be asked: offline, no Play Store, or no answer.
 */
export type UpdateFinding = 'latest' | 'available' | 'downloading' | 'ready' | 'not-from-play' | 'not-allowed' | 'unavailable';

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
