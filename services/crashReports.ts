/**
 * Crash reports, through Firebase Crashlytics: the Android app, and from
 * 1.13.0 the iPhone app when its build carries Firebase's file. On the web,
 * and on an iPhone build without the file, every call does nothing.
 *
 * The native SDK reports crashes of the app itself. This adds what happens in
 * the WebView, where nearly all of Wall-ette runs: uncaught errors, unhandled
 * promise rejections and problems the app reports (a change the cloud refused).
 * Messages go through crashFormat.redact first, and no user id is set, so a
 * report holds the error, where in the code it happened, the last screens and
 * the device details Crashlytics adds; never transactions, names or amounts.
 *
 * Off until someone turns them on, on this device: Account → Account and
 * security → Crash reports (1.15.2; they were on from the start before, and a
 * device that never chose is off now). The native default is off too, for a
 * crash before any of this has run (AndroidManifest.xml, Info.plist).
 */
import { Capacitor } from '@capacitor/core';
import { FirebaseCrashlytics } from '@capacitor-firebase/crashlytics';
import { describe, redact, stackFrames, type ReportFrame } from './crashFormat';

const PREF_KEY = 'crashReports'; // 'on' once turned on on this device
const MAX_PER_SESSION = 20;
// Browser noise with nothing to fix.
const IGNORED = /ResizeObserver loop/;

// On iOS the native SDK needs GoogleService-Info.plist in the app, written by
// the cloud build from a secret (docs/IOS.md). Without it Firebase isn't set
// up and Crashlytics would stop the app at the first call, so the iPhone app
// calls it only when its web code was built with the file
// (__IOS_CRASH_REPORTS__, which the workflow checks against the app). typeof:
// test bundles that don't define it count as without.
const iosWithFirebase = typeof __IOS_CRASH_REPORTS__ !== 'undefined' && __IOS_CRASH_REPORTS__;
const native = Capacitor.getPlatform() === 'android' || (Capacitor.getPlatform() === 'ios' && iosWithFirebase);

/** Whether this app sends crash reports at all (Account shows the switch). */
export const crashReportsSupported = (): boolean => native;
const sent = new Set<string>();

/** Whether crash reports are on for this device. */
export function crashReportsOn(): boolean {
  try { return localStorage.getItem(PREF_KEY) === 'on'; } catch { return false; }
}

/**
 * Turns crash reports on or off for this device. Either way, reports not yet
 * sent are deleted: turning off drops what's queued, and turning back on
 * mustn't send what the native side recorded while off.
 */
export async function setCrashReports(on: boolean): Promise<void> {
  try {
    if (on) localStorage.setItem(PREF_KEY, 'on');
    else localStorage.removeItem(PREF_KEY);
  } catch { /* storage unavailable */ }
  if (!native) return;
  try {
    if (on) await FirebaseCrashlytics.deleteUnsentReports();
    await FirebaseCrashlytics.setEnabled({ enabled: on });
    if (!on) await FirebaseCrashlytics.deleteUnsentReports();
  } catch { /* reporting must never break the app */ }
}

const active = (): boolean => native && crashReportsOn();

function send(message: string, frames: ReportFrame[], keys: Record<string, string>): void {
  const signature = `${message}|${frames[0]?.fileName ?? ''}:${frames[0]?.lineNumber ?? ''}`;
  if (sent.has(signature) || sent.size >= MAX_PER_SESSION) return;
  sent.add(signature);
  FirebaseCrashlytics.recordException({
    message,
    stacktrace: frames,
    keysAndValues: Object.entries(keys).map(([key, value]) => ({ key, value, type: 'string' as const })),
  }).catch(() => { /* never report a failed report */ });
}

/** An error nothing caught. `source` says how it surfaced. */
export function reportError(error: unknown, source: string): void {
  if (!active()) return;
  const message = describe(error);
  if (IGNORED.test(message)) return;
  const frames = stackFrames(error instanceof Error ? error.stack : undefined);
  // Crashlytics groups reports by their frames; give frameless ones their own.
  send(message, frames.length ? frames : [{ functionName: source, fileName: 'webview', lineNumber: 0 }], { source });
}

/**
 * A problem the app noticed and handled, such as a change the cloud refused.
 * `what` names it (no data); `keys` add context, e.g. Firestore's error code.
 */
export function reportProblem(what: string, keys: Record<string, string> = {}): void {
  if (!active()) return;
  const name = redact(what);
  const detail = Object.values(keys).map(redact).join('.');
  send(name, [{ functionName: detail ? `${name}.${detail}` : name, fileName: 'app', lineNumber: 0 }],
    Object.fromEntries(Object.entries(keys).map(([k, v]) => [k, redact(v)])));
}

/** A line in the log sent with the next report, e.g. which screen was open. */
export function breadcrumb(text: string): void {
  if (!active()) return;
  FirebaseCrashlytics.log({ message: redact(text) }).catch(() => {});
}

/** Starts reporting WebView errors, once they're on. Call once, before the app renders. */
export function initCrashReports(): void {
  if (!native) return;
  // The native side remembers its own switch: keep it in step with this
  // device's choice, and let it keep nothing meant for later while it's off.
  if (crashReportsOn()) void FirebaseCrashlytics.setEnabled({ enabled: true }).catch(() => {});
  else {
    void FirebaseCrashlytics.setEnabled({ enabled: false }).catch(() => {});
    void FirebaseCrashlytics.deleteUnsentReports().catch(() => {});
  }
  window.addEventListener('error', e => reportError(e.error ?? e.message, 'error'));
  window.addEventListener('unhandledrejection', e => reportError(e.reason, 'unhandledrejection'));
}
