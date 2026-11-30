/**
 * Google Play in-app updates (Android builds installed from Play).
 *
 * checkForUpdate() runs whenever the main screen appears, at start-up and
 * after every unlock (components/AppUpdates.tsx), and again when the app
 * comes back to the front after a while (checkIfDue):
 * 1. Ask Play for update info. Debug builds, sideloaded APKs, phones without
 *    Play and offline phones fail here, and nothing happens.
 * 2. A finished download → block the app until a restart installs it.
 * 3. Any update Play offers → Google's full-screen update; if the user backs
 *    out, a screen that blocks the app until they update. From 1.10.0 every
 *    update is required (services/appUpdatePolicy.ts). Builds up to 1.9.0
 *    still go by `androidMinVersionCode` in the Firestore document config/app.
 *
 * Every check also records what it found (`finding`): Account → About shows
 * the answer of its "Check for updates" button. Play only answers for a copy
 * it installed; a build from Android Studio or an APK gets `not-from-play`.
 * While the app is closed, the Android side checks Play on its own and posts
 * a notification when an update is out (UpdateCheckJob.java).
 *
 * The state lives here rather than in React: the main screen unmounts each
 * time the app locks, but a required update the user backed out of carries on.
 */
import { Capacitor } from '@capacitor/core';
import { AppUpdate, AppUpdateResultCode, FlexibleUpdateInstallStatus } from '@capawesome/capacitor-app-update';
import { log } from '../utils/log';
import { failureOf, findingOf, planUpdate, UpdateAvailability, type UpdateFinding } from './appUpdatePolicy';

export type UpdatePhase = 'idle' | 'downloading' | 'ready' | 'installing' | 'required';

export interface UpdateState {
  phase: UpdatePhase;
  /**
   * For `required`: the button runs Google's update (`play`), opens the store
   * page when that can't start (`store`), or installs a finished download (`restart`).
   */
  requiredVia: 'play' | 'store' | 'restart';
  /** Google's update screen is opening. */
  busy: boolean;
  error: string | null;
  /** The "Restart" banner was closed; it comes back at the next start-up. */
  bannerClosed: boolean;
  /** What the last check found; null until one has run. */
  finding: UpdateFinding | null;
  /** The versionCode Play offers, when it offers one. */
  availableVersionCode: number;
  /** A check is running (shown by Self → About's button). */
  checking: boolean;
}

let state: UpdateState = {
  phase: 'idle',
  requiredVia: 'play',
  busy: false,
  error: null,
  bannerClosed: false,
  finding: null,
  availableVersionCode: 0,
  checking: false,
};
const subscribers = new Set<() => void>();

function set(patch: Partial<UpdateState>): void {
  state = { ...state, ...patch };
  subscribers.forEach(fn => fn());
}

/** For useSyncExternalStore. */
export function subscribe(fn: () => void): () => void {
  subscribers.add(fn);
  return () => { subscribers.delete(fn); };
}

export function getUpdateState(): UpdateState {
  return state;
}

/** In-app updates exist only on Android (Google Play). */
export const updatesSupported = (): boolean => Capacitor.getPlatform() === 'android';

/** Back in front after this long, the app asks Play again (checkIfDue). */
export const RECHECK_AFTER_MS = 15 * 60 * 1000;

let running: Promise<void> | null = null;
let lastCheckAt = 0;
/** The user backed out of a required update this session: show the blocking screen instead of reopening Google's. */
let leftRequiredUpdate = false;

/** Asks Play and acts on the answer (`force`: Account → About's "Check for updates"). */
export function checkForUpdate(): Promise<void> {
  if (!updatesSupported()) return Promise.resolve();
  if (!running) {
    set({ checking: true });
    lastCheckAt = Date.now();
    running = check().finally(() => {
      running = null;
      set({ checking: false });
    });
  }
  return running;
}

/** The app came back to the front: ask Play again if the last check was a while ago. */
export function checkIfDue(now = Date.now()): Promise<void> {
  if (now - lastCheckAt < RECHECK_AFTER_MS) return Promise.resolve();
  return checkForUpdate();
}

async function check(): Promise<void> {
  let info;
  try {
    info = await AppUpdate.getAppUpdateInfo();
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    set({ finding: failureOf(message), availableVersionCode: 0 });
    log.debug('Play update info unavailable', e);
    return;
  }

  const availability = info.updateAvailability;
  const installStatus = info.installStatus ?? FlexibleUpdateInstallStatus.UNKNOWN;
  const availableVersionCode = Number(info.availableVersionCode) || 0;
  set({ finding: findingOf(availability, installStatus), availableVersionCode });
  const plan = planUpdate({
    availability,
    installStatus,
    immediateAllowed: info.immediateUpdateAllowed === true,
  });

  switch (plan) {
    case 'ready-required':
      set({ phase: 'required', requiredVia: 'restart' });
      return;
    case 'immediate':
      if (leftRequiredUpdate) set({ phase: 'required', requiredVia: 'play' });
      else await runRequiredUpdate();
      return;
    case 'required-store':
      set({ phase: 'required', requiredVia: 'store' });
      return;
    case 'none':
      // Play has nothing newer any more (an update was halted, say).
      if (state.phase === 'required') set({ phase: 'idle' });
      return;
  }
}

/** Google's full-screen update. Play restarts the app once it installs. */
async function runRequiredUpdate(): Promise<void> {
  set({ phase: 'required', requiredVia: 'play', busy: true, error: null });
  try {
    const { code } = await AppUpdate.performImmediateUpdate();
    if (code !== AppUpdateResultCode.OK) leftRequiredUpdate = true;
  } catch (e) {
    leftRequiredUpdate = true;
    log.warn('Required update did not start', e);
  } finally {
    set({ busy: false });
  }
}

/** The button on the blocking screen. */
export async function updateNow(): Promise<void> {
  if (state.busy) return;
  if (state.requiredVia === 'restart') {
    set({ busy: true, error: null });
    try {
      await AppUpdate.completeFlexibleUpdate();
    } catch (e) {
      log.warn('Installing the update failed', e);
      set({ error: "Couldn't install it. Free up some space, then try again." });
    } finally {
      set({ busy: false });
    }
    return;
  }
  if (state.requiredVia === 'play') {
    try {
      // The plugin needs fresh info before every update flow.
      const info = await AppUpdate.getAppUpdateInfo();
      if (info.updateAvailability === UpdateAvailability.AVAILABLE && info.immediateUpdateAllowed) {
        await runRequiredUpdate();
        return;
      }
    } catch (e) {
      log.warn('Play update info unavailable', e);
    }
  }
  try {
    set({ error: null });
    await AppUpdate.openAppStore();
  } catch (e) {
    log.warn('Could not open Google Play', e);
    set({ error: "Couldn't open Google Play. Open it yourself and update Wall-ette there." });
  }
}

/**
 * "Update" on the bell's note or in Account → About: every update is
 * required, so Google's full-screen update, else the store page.
 */
export async function installUpdate(): Promise<void> {
  if (!updatesSupported()) return;
  try {
    // The plugin needs fresh info before every update flow.
    const info = await AppUpdate.getAppUpdateInfo();
    if (info.updateAvailability === UpdateAvailability.AVAILABLE && info.immediateUpdateAllowed) {
      await runRequiredUpdate();
      return;
    }
  } catch (e) {
    log.warn('Play update info unavailable', e);
  }
  try {
    await AppUpdate.openAppStore();
  } catch (e) {
    log.warn('Could not open Google Play', e);
  }
}

/** "Restart" on the banner: Play installs the download and reopens the app. */
export async function restartToUpdate(): Promise<void> {
  if (state.phase !== 'ready') return;
  set({ phase: 'installing', error: null });
  try {
    await AppUpdate.completeFlexibleUpdate();
  } catch (e) {
    log.warn('Installing the update failed', e);
    set({ phase: 'ready', error: "Couldn't install it. Free up some space, then try again." });
  }
}

export function closeBanner(): void {
  set({ bannerClosed: true });
}
