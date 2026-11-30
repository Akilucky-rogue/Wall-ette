import { Capacitor } from '@capacitor/core';

/**
 * The web app (wall-ette.com/app), as against the Android app. Some of the
 * web app's layout and wording differ (after 1.9.0, docs/PLAN_1.9.0.md):
 * on desktops the rail carries the logo, Import and Ask Wall-ette, so the
 * screens don't repeat them, and every tab has the same top bar.
 */
export const IS_WEB = !Capacitor.isNativePlatform();

/** Hub, splitting costs with friends: "Split" in the web app, "Hub" in the Android app. */
export const SPLIT_NAME = IS_WEB ? 'Split' : 'Hub';

/** The fourth tab, you and your settings: "Account" in the web app, "Self" in the Android app. */
export const SELF_NAME = IS_WEB ? 'Account' : 'Self';
