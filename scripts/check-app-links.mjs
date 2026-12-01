#!/usr/bin/env node
/**
 * Invite links that open the Android app (Android App Links, from 1.8.0).
 *
 * Checks, without a network, that:
 *   - android/assetlinks.json says wall-ette.com's links may open
 *     com.wallette.app (signed with Play's app signing keys or the upload
 *     key) and com.wallette.app.test (the test build's debug key), with
 *     well-formed SHA-256 fingerprints, none twice, and the test build's key
 *     not among the real app's
 *   - the manifest asks Android to verify https://wall-ette.com/app/join/...
 *     and, from 1.9.0, /app/family/..., and keeps wallette://join for older
 *     links
 *   - the app tells a Hub link from a family link (services/hubInvites.ts,
 *     services/familyInvites.ts), however the code is written
 *   - wall-ette.com serves the file: the hosting build copies it to
 *     .well-known/ and firebase.json doesn't leave dot folders out
 *
 * After a hosting deploy, on a phone with the app from Play:
 *   adb shell pm get-app-links com.wallette.app   (wall-ette.com: verified)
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

// Which link is which, in the app.
const outDir = join(root, 'node_modules', '.cache', 'check-app-links');
mkdirSync(outDir, { recursive: true });
const linksBundle = join(outDir, 'links.mjs');
await esbuild({
  stdin: { contents: "export { inviteCodeFrom } from './services/hubInvites.ts'; export { familyCodeFrom } from './services/familyInvites.ts';", resolveDir: root, loader: 'ts' },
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

const hosting = JSON.parse(read('firebase.json')).hosting;
const ignored = (path) => hosting.ignore.some(p => minimatch(path, p, { dot: true }));
ok('firebase.json: .well-known/assetlinks.json is served', !ignored('.well-known/assetlinks.json'), JSON.stringify(hosting.ignore));
ok('firebase.json: junk still left out', ignored('.DS_Store') && ignored('app/.git/config') && ignored('node_modules/x/y.js'));
ok('firebase.json: not rewritten to the app', !(hosting.rewrites ?? []).some(r => minimatch('/.well-known/assetlinks.json', r.source, { dot: true })));
const build = read('scripts/build-hosting.mjs');
ok('the hosting build copies it to .well-known', /android', 'assetlinks\.json'\), join\(out, '\.well-known', 'assetlinks\.json'\)/.test(build));

console.log(`app links: ${checks - failures}/${checks} checks passed`);
process.exit(failures ? 1 : 0);
