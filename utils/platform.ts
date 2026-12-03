import { Capacitor } from '@capacitor/core';

/**
 * The web app (wall-ette.com/app), as against the Android app. Some of the
 * web app's layout differs (after 1.9.0, docs/PLAN_1.9.0.md): on desktops
 * the rail carries the logo, Import and Ask Wall-ette, so the screens don't
 * repeat them, and every tab has the same top bar.
 */
export const IS_WEB = !Capacitor.isNativePlatform();

/**
 * Which app this is: 'android', 'ios' (from 1.11, docs/IOS.md) or 'web'.
 * Phone features that exist on Android only (payments from your apps, Share
 * to Wall-ette, Google Play's updates and billing) check IS_ANDROID; the rest
 * of the phone app is the same on both.
 */
export const PLATFORM = Capacitor.getPlatform();
export const IS_ANDROID = PLATFORM === 'android';
export const IS_IOS = PLATFORM === 'ios';

/**
 * Marks <html> with the app it runs in (platform-ios, platform-android or
 * platform-web), for the few layout rules that differ: index.html moves the
 * page headers closer to the status bar and the bottom bar down to the home
 * indicator on iPhones, whose insets are taller than Android's.
 */
export const markPlatform = (): void => {
  document.documentElement.classList.add(`platform-${PLATFORM}`);
};

/**
 * Splitting costs with friends: "Splitz" (the code's Hub). Until 1.9.0 the
 * Android app called it Hub; from 1.10.0 both apps said Split, and Splitz
 * from the 3 Dec 2026 review.
 */
export const SPLIT_NAME = 'Splitz';

/** You and your settings: "Account" (the Android app's Self until 1.9.0); a menu in the top bar on phones from the 3 Dec 2026 review. */
export const SELF_NAME = 'Account';
