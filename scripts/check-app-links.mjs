#!/usr/bin/env node
/**
 * Invite links that open the Android app (Android App Links, from 1.8.0) and
 * the iPhone app (Universal Links, from 1.13.0).
 *
 * Checks, without a network, that:
 *   - android/assetlinks.json says wall-ette.com's links may open
 *     com.wallette.app (signed with Play's app signing keys or the upload
 *     key) and com.wallette.app.test (the test build's debug key), with
 *     well-formed SHA-256 fingerprints, none twice, and the test build's key
 *     not among the real app's
 *   - the manifest asks Android to verify https://wall-ette.com/app/join/...,
 *     from 1.9.0 /app/family/..., sharing links /app/shared/..., and from
 *     1.13.0 hand-over links /app/handover/..., and keeps wallette://join
 *     for older links
 *   - the app tells a Hub link, a family link, a sharing link and a
 *     hand-over link apart (services/hubInvites.ts, familyInvites.ts,
 *     shareInvites.ts, handover.ts), however the code is written
 *   - wall-ette.com serves the file: the hosting build copies it to
 *     .well-known/ and firebase.json doesn't leave dot folders out
 *   - iPhone: ios/apple-app-site-association names the team's app
 *     (2FX9LY64Z7.com.wallette.app) for /app/join/*, /app/family/*,
 *     /app/shared/* and /app/handover/* only,
 *     the app asks for applinks:wall-ette.com (App.entitlements), and the
 *     file is served from .well-known/ as JSON; the cloud build checks the
 *     profile allows it and the team matches APPLE_TEAM_ID
 *
 * After a hosting deploy, on a phone with the app from Play:
 *   adb shell pm get-app-links com.wallette.app   (wall-ette.com: verified)
 * and for the iPhone, Apple's copy (what iPhones read):
 *   https://app-site-association.cdn-apple.com/a/v1/wall-ette.com
 *
 * Usage: node scripts/check-app-links.mjs. Exits with code 1 if any check fails.
 */
import { build as esbuild } from 'esbuild'; // installed with Vite
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { minimatch } from 'minimatch';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf8');
let failures = 0, checks = 0;
const ok = (label, cond, extra = '') => { checks++; if (!cond) { failures++; console.log(`  FAIL ${label}${extra ? `: ${extra}` : ''}`); } };

const links = JSON.parse(read('android/assetlinks.json'));
const FP = /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/;
ok('two statements', Array.isArray(links) && links.length === 2);
const of = (pkg) => links.find(s => s?.target?.package_name === pkg);
for (const pkg of ['com.wallette.app', 'com.wallette.app.test']) {
  const s = of(pkg);
  ok(`${pkg}: present`, !!s);
  if (!s) continue;
  ok(`${pkg}: handles all URLs`, JSON.stringify(s.relation) === JSON.stringify(['delegate_permission/common.handle_all_urls']));
  ok(`${pkg}: an Android app`, s.target.namespace === 'android_app');
  const fps = s.target.sha256_cert_fingerprints ?? [];
  ok(`${pkg}: fingerprints`, fps.length > 0 && fps.every(f => FP.test(f)), JSON.stringify(fps));
  ok(`${pkg}: none twice`, new Set(fps).size === fps.length);
}
const app = of('com.wallette.app')?.target.sha256_cert_fingerprints ?? [];
const test = of('com.wallette.app.test')?.target.sha256_cert_fingerprints ?? [];
ok('the real app: Play\'s keys and the upload key (four)', app.length === 4);
ok('the test build\'s key isn\'t the real app\'s', test.every(f => !app.includes(f)));

const manifest = read('android/app/src/main/AndroidManifest.xml');
const filter = /<intent-filter android:autoVerify="true">([\s\S]*?)<\/intent-filter>/.exec(manifest)?.[1] ?? '';
ok('manifest: an App Links filter', !!filter);
ok('manifest: VIEW, DEFAULT and BROWSABLE', /android\.intent\.action\.VIEW/.test(filter) && /category\.DEFAULT/.test(filter) && /category\.BROWSABLE/.test(filter));
ok('manifest: https://wall-ette.com/app/join/', /android:scheme="https"/.test(filter) && /android:host="wall-ette\.com"/.test(filter) && /android:pathPrefix="\/app\/join\/"/.test(filter));
ok('manifest: wallette://join kept for older links', /android:scheme="wallette" android:host="join"/.test(manifest));
ok('manifest: https://wall-ette.com/app/family/ (1.9.0)', /android:host="wall-ette\.com" android:pathPrefix="\/app\/family\/"/.test(filter));
ok('manifest: https://wall-ette.com/app/shared/ (sharing links)', /android:host="wall-ette\.com" android:pathPrefix="\/app\/shared\/"/.test(filter));
ok('manifest: https://wall-ette.com/app/handover/ (hand-over links, 1.13.0)', /android:host="wall-ette\.com" android:pathPrefix="\/app\/handover\/"/.test(filter));

// Which link is which, in the app.
const outDir = join(root, 'node_modules', '.cache', 'check-app-links');
mkdirSync(outDir, { recursive: true });
const linksBundle = join(outDir, 'links.mjs');
await esbuild({
  stdin: { contents: "export { inviteCodeFrom } from './services/hubInvites.ts'; export { familyCodeFrom } from './services/familyInvites.ts'; export { sharedCodeFrom } from './services/shareInvites.ts'; export { handoverCodeFrom } from './services/handover.ts';", resolveDir: root, loader: 'ts' },
  outfile: linksBundle, bundle: true, platform: 'node', format: 'esm', logLevel: 'error',
  external: ['firebase', 'firebase/*', '@capacitor/*'],
  define: { 'import.meta.env.BASE_URL': '"/app/"' },
});
const L = await import(pathToFileURL(linksBundle).href);
ok('a family link', L.familyCodeFrom('https://wall-ette.com/app/family/K7QM2XPAHD') === 'K7QM2XPAHD');
ok('a family link, written loosely', L.familyCodeFrom('https://wall-ette.com/app/family/k7qm-2xpa-hd/?utm=x') === 'K7QM2XPAHD');
ok('a family link in the app\'s own scheme', L.familyCodeFrom('wallette://family/K7QM2XPAHD') === 'K7QM2XPAHD');
ok('a Hub link isn\'t a family link', L.familyCodeFrom('https://wall-ette.com/app/join/K7QM2XPAHD') === null);
ok('a family link isn\'t a Hub link', L.inviteCodeFrom('https://wall-ette.com/app/family/K7QM2XPAHD') === null);
ok('a Hub link still is one', L.inviteCodeFrom('https://wall-ette.com/app/join/K7QM2XPAHD') === 'K7QM2XPAHD');
ok('a short code is neither', L.familyCodeFrom('https://wall-ette.com/app/family/K7QM') === null);
ok('a sharing link', L.sharedCodeFrom('https://wall-ette.com/app/shared/K7QM2XPAHD') === 'K7QM2XPAHD');
ok('a sharing link, written loosely', L.sharedCodeFrom('https://wall-ette.com/app/shared/k7qm-2xpa-hd/?utm=x') === 'K7QM2XPAHD');
ok('a sharing link in the app\'s own scheme', L.sharedCodeFrom('wallette://shared/K7QM2XPAHD') === 'K7QM2XPAHD');
ok('a sharing link is neither a Hub nor a family link', L.inviteCodeFrom('https://wall-ette.com/app/shared/K7QM2XPAHD') === null && L.familyCodeFrom('https://wall-ette.com/app/shared/K7QM2XPAHD') === null);
ok('a Hub or family link isn\'t a sharing link', L.sharedCodeFrom('https://wall-ette.com/app/join/K7QM2XPAHD') === null && L.sharedCodeFrom('https://wall-ette.com/app/family/K7QM2XPAHD') === null);
ok('a hand-over link', L.handoverCodeFrom('https://wall-ette.com/app/handover/K7QM2XPAHD') === 'K7QM2XPAHD');
ok('a hand-over link, written loosely', L.handoverCodeFrom('https://wall-ette.com/app/handover/k7qm-2xpa-hd/?utm=x') === 'K7QM2XPAHD');
ok('a hand-over link in the app\'s own scheme', L.handoverCodeFrom('wallette://handover/K7QM2XPAHD') === 'K7QM2XPAHD');
ok('a hand-over link is no other link', ['inviteCodeFrom', 'familyCodeFrom', 'sharedCodeFrom'].every(f => L[f]('https://wall-ette.com/app/handover/K7QM2XPAHD') === null));
ok('no other link is a hand-over link', ['join', 'family', 'shared'].every(k => L.handoverCodeFrom(`https://wall-ette.com/app/${k}/K7QM2XPAHD`) === null));

const hosting = JSON.parse(read('firebase.json')).hosting;
const ignored = (path) => hosting.ignore.some(p => minimatch(path, p, { dot: true }));
ok('firebase.json: .well-known/assetlinks.json is served', !ignored('.well-known/assetlinks.json'), JSON.stringify(hosting.ignore));
ok('firebase.json: junk still left out', ignored('.DS_Store') && ignored('app/.git/config') && ignored('node_modules/x/y.js'));
ok('firebase.json: not rewritten to the app', !(hosting.rewrites ?? []).some(r => minimatch('/.well-known/assetlinks.json', r.source, { dot: true })));
const build = read('scripts/build-hosting.mjs');
ok('the hosting build copies it to .well-known', /android', 'assetlinks\.json'\), join\(out, '\.well-known', 'assetlinks\.json'\)/.test(build));

// ── The iPhone app (Universal Links, from 1.13.0) ──────────────────────────
const TEAM_APP = '2FX9LY64Z7.com.wallette.app';
const aasa = JSON.parse(read('ios/apple-app-site-association'));
const details = aasa?.applinks?.details ?? [];
ok('iPhone: one app in the file', details.length === 1 && JSON.stringify(details[0].appIDs) === JSON.stringify([TEAM_APP]), JSON.stringify(details.map(d => d.appIDs)));
ok('iPhone: the team ID is ten letters and digits', /^[A-Z0-9]{10}\.com\.wallette\.app$/.test(details[0]?.appIDs?.[0] ?? ''));
const paths = (details[0]?.components ?? []).map(c => c['/']);
ok('iPhone: Split and family invites, sharing and hand-over links, nothing else', JSON.stringify(paths) === JSON.stringify(['/app/join/*', '/app/family/*', '/app/shared/*', '/app/handover/*']), JSON.stringify(paths));
ok('iPhone: no exclusions or query rules', (details[0]?.components ?? []).every(c => Object.keys(c).every(k => k === '/' || k === 'comment')));
// Apple's patterns: * is any run of characters, as minimatch's ** with dots.
const opens = (url) => paths.some(p => minimatch(new URL(url).pathname, p.replace('*', '**'), { dot: true }));
ok('iPhone: a Split invite opens the app', opens('https://wall-ette.com/app/join/K7QM2XPAHD'));
ok('iPhone: a family invite opens the app', opens('https://wall-ette.com/app/family/K7QM2XPAHD'));
ok('iPhone: a sharing link opens the app', opens('https://wall-ette.com/app/shared/K7QM2XPAHD'));
ok('iPhone: a hand-over link opens the app', opens('https://wall-ette.com/app/handover/K7QM2XPAHD'));
ok('iPhone: the web app itself stays in the browser', !opens('https://wall-ette.com/app/') && !opens('https://wall-ette.com/app/signin'));
ok('iPhone: the website stays in the browser', !opens('https://wall-ette.com/privacy') && !opens('https://wall-ette.com/'));
const entitlements = read('ios/App/App/App.entitlements');
ok('iPhone: App.entitlements asks for applinks:wall-ette.com',
  /<key>com\.apple\.developer\.associated-domains<\/key>\s*<array>\s*<string>applinks:wall-ette\.com<\/string>\s*<\/array>/.test(entitlements));
ok('iPhone: the hosting build copies the file to .well-known',
  /'ios', 'apple-app-site-association'\), join\(out, '\.well-known', 'apple-app-site-association'\)/.test(build));
ok('iPhone: firebase.json serves it', !ignored('.well-known/apple-app-site-association')
  && !(hosting.rewrites ?? []).some(r => minimatch('/.well-known/apple-app-site-association', r.source, { dot: true })));
ok('iPhone: firebase.json serves it as JSON', (hosting.headers ?? []).some(h => h.source === '/.well-known/apple-app-site-association'
  && h.headers.some(x => x.key === 'Content-Type' && x.value === 'application/json')));
const workflow = read('.github/workflows/ios-build.yml');
ok('iPhone: the cloud build checks the profile allows Associated Domains', workflow.includes("Print :Entitlements:com.apple.developer.associated-domains"));
ok('iPhone: the cloud build checks the file names its team', /grep -qF .*\$APPLE_TEAM_ID\.com\.wallette\.app.* ios\/apple-app-site-association/.test(workflow));

console.log(`app links: ${checks - failures}/${checks} checks passed`);
process.exit(failures ? 1 : 0);
