#!/usr/bin/env node
/**
 * App update check.
 *
 * Runs services/appUpdatePolicy.ts and services/releaseNotes.ts on made-up
 * answers from Google Play and checks that:
 *   - every update Play offers is required (from 1.10.0): Google's
 *     full-screen update when Play allows it, the store page when it doesn't
 *     or one is already running, and a restart before use once one has
 *     downloaded
 *   - nothing happens when Play has no update or can't say, so a phone the
 *     update hasn't reached is never blocked
 *   - on iPhone, a newer version the App Store lists is required too, but
 *     never on a phone whose iOS is too old for it (or can't be told, behind
 *     WebKit's frozen user agent), and Apple's lookup answer is read safely
 *   - a web tab counts as out of date only when version.json names another
 *     build, never when it can't be read
 *   - "What's new" shows nothing on a new install or after a downgrade, the
 *     current notes after an update from a build that didn't record them, and
 *     otherwise everything since the last version shown, newest first, at most 3
 *   - the release notes are well formed, fit Play's 500-character release notes,
 *     and are never for a versionCode above android/app/build.gradle
 *   - from 1.15.2, the launch build, the Play app blocks screenshots, as the
 *     privacy policy says; only debug and test builds allow them
 *
 * Usage (after `npm ci`):
 *   node scripts/check-app-updates.mjs
 *
 * Exits with code 1 if any check fails.
 */
import { build } from 'esbuild'; // installed with Vite
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'wallette-updates-'));
const bundle = join(tmp, 'updates.mjs');
await build({
  stdin: {
    contents: [
      `export * from ${JSON.stringify(join(root, 'services', 'appUpdatePolicy.ts'))};`,
      `export * from ${JSON.stringify(join(root, 'services', 'releaseNotes.ts'))};`,
      `export * from ${JSON.stringify(join(root, 'services', 'webVersion.ts'))};`,
    ].join('\n'),
    resolveDir: root,
    loader: 'ts',
  },
  outfile: bundle,
  bundle: true,
  platform: 'node',
  format: 'esm',
  logLevel: 'error',
});
const {
  planUpdate, UpdateAvailability: A, INSTALL_DOWNLOADED,
  findingOf, failureOf,
  compareVersions, iosVersionOf, storeReleaseOf, planAppStore, FROZEN_IOS_FROM,
  RELEASE_NOTES, notesFor, notesToShow, latestNotes, isStale,
} = await import(pathToFileURL(bundle).href);
rmSync(tmp, { recursive: true, force: true });

let failures = 0;
let checks = 0;
const eq = (label, actual, expected) => {
  checks++;
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a !== e) {
    failures++;
    console.log(`  FAIL ${label}: got ${a}, expected ${e}`);
  }
};
const ok = (label, condition) => eq(label, Boolean(condition), true);

// ── Update plans ───────────────────────────────────────────────────────────
const facts = (over = {}) => ({
  availability: A.AVAILABLE,
  installStatus: 0,
  immediateAllowed: true,
  ...over,
});

console.log('Update plans');
eq('any update is required', planUpdate(facts()), 'immediate');
eq('full-screen not allowed: the store page', planUpdate(facts({ immediateAllowed: false })), 'required-store');
eq('an update already running', planUpdate(facts({ availability: A.IN_PROGRESS })), 'required-store');
eq('no update', planUpdate(facts({ availability: A.NOT_AVAILABLE })), 'none');
eq('Play unsure', planUpdate(facts({ availability: A.UNKNOWN })), 'none');
eq('nothing on Play: never blocks', planUpdate(facts({ availability: A.NOT_AVAILABLE, immediateAllowed: false })), 'none');
eq('downloaded: a restart before use', planUpdate(facts({ installStatus: INSTALL_DOWNLOADED })), 'ready-required');
eq('downloaded with no update reported', planUpdate(facts({ installStatus: INSTALL_DOWNLOADED, availability: A.NOT_AVAILABLE })), 'ready-required');

console.log('Web app after a deploy');
eq('the same build', isStale('23-abc', '23-abc'), false);
eq('another build', isStale('23-abc', '23-abd'), true);
eq('a newer version', isStale('23-abc', '24-abc'), true);
eq('version.json unreadable', isStale('23-abc', null), false);
eq('version.json without a build', isStale('23-abc', undefined), false);
eq('an empty build', isStale('23-abc', ''), false);
eq('a build that is not text', isStale('23-abc', 24), false);

// What a check found (Self → About, the bell).
eq('found: nothing newer', findingOf(A.NOT_AVAILABLE, 0), 'latest');
eq('found: an update', findingOf(A.AVAILABLE, 0), 'available');
eq('found: a download running', findingOf(A.IN_PROGRESS, 2), 'downloading');
eq('found: downloaded', findingOf(A.AVAILABLE, INSTALL_DOWNLOADED), 'ready');
eq('found: downloaded, no update reported', findingOf(A.NOT_AVAILABLE, INSTALL_DOWNLOADED), 'ready');
eq('found: Play unsure', findingOf(A.UNKNOWN, 0), 'unavailable');
// Play's own messages, as the plugin passes them on (InstallException.getMessage()).
const playError = (code, text, name) => `Install Error(${code}): ${text} (https://developer.android.com/reference/com/google/android/play/core/install/model/InstallErrorCode#${name})`;
eq('failed: not installed from Play',
  failureOf(playError(-10, 'The app is not owned by any user on this device. An app is "owned" if it has been acquired from Play.', 'ERROR_APP_NOT_OWNED')), 'not-from-play');
eq('failed: no Play Store',
  failureOf(playError(-9, 'The Play Store app is either not installed or not the official version.', 'ERROR_PLAY_STORE_NOT_FOUND')), 'unavailable');
eq('failed: API not available',
  failureOf(playError(-3, 'The API is not available on this device.', 'ERROR_API_NOT_AVAILABLE')), 'unavailable');
eq('failed: error -6, the phone not allowing it', failureOf(playError(-6, 'The download/install is not allowed, due to the current device state (e.g. low battery, low disk space, ...).', 'ERROR_INSTALL_NOT_ALLOWED')), 'not-allowed');
eq('failed: error -60 is not -6', failureOf(playError(-60, 'Something else.', 'ERROR_OTHER')), 'unavailable');
eq('failed: error -100 is not -10', failureOf(playError(-100, 'Internal error.', 'ERROR_INTERNAL_ERROR')), 'unavailable');
eq('failed: Play services missing', failureOf('GooglePlayServices are not available.'), 'unavailable');
eq('failed: offline', failureOf('Failed to bind to the service.'), 'unavailable');

// ── The App Store (iPhone) ─────────────────────────────────────────────────
console.log('App Store');
const sign = (n) => Math.sign(n);
eq('versions: equal', sign(compareVersions('1.13.0', '1.13.0')), 0);
eq('versions: numbers, not text', sign(compareVersions('1.10.0', '1.9.2')), 1);
eq('versions: lower', sign(compareVersions('1.12.0', '1.13.0')), -1);
eq('versions: a missing part is 0', sign(compareVersions('18.6', '18.6.0')), 0);
eq('versions: a longer one above', sign(compareVersions('18.6.2', '18.6')), 1);
eq('versions: spaces ignored', sign(compareVersions(' 1.2 ', '1.2')), 0);

const ua = (os) => `Mozilla/5.0 (iPhone; CPU iPhone OS ${os} like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148`;
eq('iOS from the user agent', iosVersionOf(ua('17_5')), '17.5');
eq('iOS with a third part', iosVersionOf(ua('16_7_10')), '16.7.10');
eq('iOS frozen by WebKit', iosVersionOf(ua('18_6')), '18.6');
eq('an iPad', iosVersionOf('Mozilla/5.0 (iPad; CPU OS 17_2 like Mac OS X) AppleWebKit/605.1.15'), '17.2');
eq('Android has none', iosVersionOf('Mozilla/5.0 (Linux; Android 15; Pixel 8) AppleWebKit/537.36'), null);
eq('a Mac has none', iosVersionOf('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15'), null);

// Apple's lookup (itunes.apple.com/lookup?bundleId=…&country=in), trimmed to what's read.
const listed = (over = {}) => ({ resultCount: 1, results: [{ trackId: 6740000001, version: '1.13.0', minimumOsVersion: '15.0', bundleId: 'com.wallette.app', ...over }] });
eq('lookup: the listing', storeReleaseOf(listed()), { version: '1.13.0', minimumOsVersion: '15.0', storeId: '6740000001' });
eq('lookup: as text (native HTTP may not parse it)', storeReleaseOf(JSON.stringify(listed())), { version: '1.13.0', minimumOsVersion: '15.0', storeId: '6740000001' });
eq('lookup: not listed yet', storeReleaseOf({ resultCount: 0, results: [] }), null);
eq('lookup: no minimum iOS', storeReleaseOf(listed({ minimumOsVersion: undefined })).minimumOsVersion, '');
const throws = (label, fn) => { let threw = false; try { fn(); } catch { threw = true; } ok(label, threw); };
throws('lookup: an error page', () => storeReleaseOf('<html>Service unavailable</html>'));
throws('lookup: no results list', () => storeReleaseOf({ errorMessage: 'Invalid value' }));
throws('lookup: nothing at all', () => storeReleaseOf(null));
throws('lookup: a listing without a version', () => storeReleaseOf(listed({ version: '' })));
throws('lookup: a version that is not a number', () => storeReleaseOf(listed({ version: 'new' })));
throws('lookup: a listing without an id', () => storeReleaseOf(listed({ trackId: undefined })));

const release = (version, minimumOsVersion = '15.0') => ({ version, minimumOsVersion, storeId: '6740000001' });
eq('App Store: newer, phone can install it: required', planAppStore('1.12.0', release('1.13.0'), '17.5'), { finding: 'available', required: true });
eq('App Store: newer, old enough iOS exactly', planAppStore('1.12.0', release('1.13.0', '17.5'), '17.5'), { finding: 'available', required: true });
eq('App Store: the same version', planAppStore('1.13.0', release('1.13.0'), '17.5'), { finding: 'latest', required: false });
eq('App Store: TestFlight ahead of it', planAppStore('1.14.0', release('1.13.0'), '17.5'), { finding: 'latest', required: false });
eq('App Store: 1.10 is above 1.9', planAppStore('1.9.0', release('1.10.0'), '17.5'), { finding: 'available', required: true });
eq('App Store: not listed yet', planAppStore('1.13.0', null, '17.5'), { finding: 'not-on-store', required: false });
eq('App Store: needs a later iOS: never blocks', planAppStore('1.12.0', release('1.13.0', '17.0'), '16.7.10'), { finding: 'needs-newer-ios', required: false });
eq('App Store: frozen user agent, needs more than it shows: store decides', planAppStore('1.12.0', release('1.13.0', '26.0'), FROZEN_IOS_FROM), { finding: 'available', required: false });
eq('App Store: frozen user agent, 18.7', planAppStore('1.12.0', release('1.13.0', '26.0'), '18.7'), { finding: 'available', required: false });
eq('App Store: frozen user agent, low minimum: required', planAppStore('1.12.0', release('1.13.0', '15.0'), FROZEN_IOS_FROM), { finding: 'available', required: true });
eq('App Store: iOS unknown, a minimum given: store decides', planAppStore('1.12.0', release('1.13.0'), null), { finding: 'available', required: false });
eq('App Store: no minimum given: required', planAppStore('1.12.0', release('1.13.0', ''), null), { finding: 'available', required: true });

// ── What's new ─────────────────────────────────────────────────────────────
const note = (versionCode) => ({ versionCode, version: `1.${versionCode}.0`, items: [`Change ${versionCode}.`] });
const notes = [note(13), note(12), note(11), note(10)];
const codes = (list) => list.map(n => n.versionCode);

console.log("What's new");
eq('new install', codes(notesToShow(null, 13, true, notes)), []);
eq('update from a build that recorded nothing', codes(notesToShow(null, 13, false, notes)), [13]);
eq('already shown', codes(notesToShow(13, 13, false, notes)), []);
eq('one version on', codes(notesToShow(12, 13, false, notes)), [13]);
eq('several versions on, newest first', codes(notesToShow(11, 13, false, notes)), [13, 12]);
eq('at most three', codes(notesToShow(9, 13, false, notes)), [13, 12, 11]);
eq('nothing above the running version', codes(notesToShow(10, 12, false, notes)), [12, 11]);
eq('after a downgrade', codes(notesToShow(13, 11, false, notes)), []);
eq('a release without notes', codes(notesToShow(13, 14, false, notes)), []);
eq('order of the list does not matter', codes(notesToShow(10, 13, false, [note(11), note(13), note(12)])), [13, 12, 11]);
eq('latest for Profile', codes(latestNotes(13, notes)), [13, 12, 11]);
eq('latest for Profile, older build', codes(latestNotes(11, notes)), [11, 10]);

// A change on some apps only: each app shows its own sentences, and a release
// with none for an app isn't shown there.
const mixed = [
  { versionCode: 21, version: '1.21.0', items: ['Everywhere.', { text: 'iPhone only.', only: ['ios'] }] },
  { versionCode: 20, version: '1.20.0', items: [{ text: 'Web and iPhone.', only: ['web', 'ios'] }] },
];
eq('iPhone: both releases, its sentences', notesFor('ios', mixed).map(n => n.items), [['Everywhere.', 'iPhone only.'], ['Web and iPhone.']]);
eq('Android: the shared sentence only', notesFor('android', mixed).map(n => n.items), [['Everywhere.']]);
eq('Android: a release with nothing for it is left out', codes(notesFor('android', mixed)), [21]);
eq('web', notesFor('web', mixed).map(n => n.items), [['Everywhere.'], ['Web and iPhone.']]);

// ── The real release notes ─────────────────────────────────────────────────
console.log('Release notes');
const gradle = readFileSync(join(root, 'android', 'app', 'build.gradle'), 'utf8');
const gradleCode = Number(/versionCode\s+(\d+)/.exec(gradle)?.[1]);
const gradleName = /versionName\s+"([^"]+)"/.exec(gradle)?.[1];
ok('build.gradle has a versionCode', Number.isInteger(gradleCode));

const seen = new Set();
RELEASE_NOTES.forEach((n, i) => {
  const at = `entry ${i} (versionCode ${n.versionCode})`;
  ok(`${at}: integer versionCode`, Number.isInteger(n.versionCode) && n.versionCode > 0);
  ok(`${at}: versionCode used once`, !seen.has(n.versionCode));
  seen.add(n.versionCode);
  ok(`${at}: newest first`, i === 0 || n.versionCode < RELEASE_NOTES[i - 1].versionCode);
  ok(`${at}: version name`, typeof n.version === 'string' && n.version.trim() !== '');
  ok(`${at}: has items`, Array.isArray(n.items) && n.items.length > 0);
  const sentence = (t) => typeof t === 'string' && t.trim() === t && t.length > 0;
  ok(`${at}: items are non-empty sentences`, n.items.every(t => sentence(t) || sentence(t?.text)));
  ok(`${at}: an item for some apps names some of android, ios and web`, n.items.every(t => typeof t === 'string'
    || (Array.isArray(t.only) && t.only.length > 0 && t.only.every(p => ['android', 'ios', 'web'].includes(p)))));
  const android = notesFor('android', [n])[0]?.items ?? [];
  ok(`${at}: fits Play's 500-character release notes`, android.join('\n').length <= 500);
  ok(`${at}: not above build.gradle's versionCode ${gradleCode}`, n.versionCode <= gradleCode);
  if (n.versionCode === gradleCode) eq(`${at}: version name matches build.gradle`, n.version, gradleName);
});
if (!RELEASE_NOTES.some(n => n.versionCode === gradleCode)) {
  console.log(`  note: no "What's new" entry for versionCode ${gradleCode}; fine if this release has nothing to announce`);
} else {
  // To paste: Play Console's release notes, and App Store Connect's What's New.
  for (const [where, platform] of [['Play Console (Android)', 'android'], ['App Store Connect (iPhone)', 'ios']]) {
    const lines = notesFor(platform).find(n => n.versionCode === gradleCode)?.items ?? [];
    console.log(`\n  ${where}, ${gradleName}:${lines.length ? '' : ' nothing new to say'}`);
    lines.forEach(line => console.log(`    ${line}`));
  }
}

// ── Screenshots ────────────────────────────────────────────────────────────
// Allowed from 1.7.0 to 1.15.1, while testers needed them.
const activity = readFileSync(join(root, 'android', 'app', 'src', 'main', 'java', 'com', 'wallette', 'app', 'MainActivity.java'), 'utf8');
eq('the Play app blocks screenshots', gradleCode < 32 || /boolean BLOCK_SCREEN_CAPTURE = true;/.test(activity), true);
eq('…and only debug and test builds allow them', /if \(BLOCK_SCREEN_CAPTURE && !debuggable\) \{\s*getWindow\(\)\.addFlags\(WindowManager\.LayoutParams\.FLAG_SECURE\);/.test(activity), true);

console.log(failures ? `\n${failures} of ${checks} checks failed` : `\nAll ${checks} checks passed`);
process.exit(failures ? 1 : 0);
