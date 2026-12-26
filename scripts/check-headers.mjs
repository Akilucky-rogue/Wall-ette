#!/usr/bin/env node
/**
 * What browsers are told about wall-ette.com (from 1.15.2), in two places: the
 * headers every address gets (firebase.json), and the rules written into each
 * page as the site is built (scripts/page-rules.mjs, scripts/build-hosting.mjs):
 *   - no other site can show a page of ours inside its own
 *   - only our own scripts run, and Google's for its sign-in window; one that's
 *     written into a page runs only if it is, word for word, what was built,
 *     on Windows too, where the files' lines end differently
 *   - a page can send only to the addresses our code and Firebase's ask: each
 *     is read from the code that asks it, and the list has nothing else
 *   - what must go on working is allowed: Google's and Apple's sign-in windows,
 *     printing a statement, pictures and fonts kept inside a file
 *   - every page is given its rules, the not-found page too, and one that
 *     couldn't work under them stops the build
 *   - the phone apps' pages are as they were
 * How the pages behave under them was tried in Chrome, Firefox and Safari's
 * engine on 26 Dec 2026 (docs/TECH_SPEC.md, "What browsers are told about
 * wall-ette.com").
 *
 * Usage (after `npm ci`): node scripts/check-headers.mjs
 */
import { build } from 'esbuild'; // installed with Vite
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { PRINT_SCRIPT, giveRules, rulesFor, withRules } from './page-rules.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = f => readFileSync(join(root, f), 'utf8');

let checks = 0, failures = 0;
const eq = (label, got, want) => {
  checks++;
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g !== w) { failures++; console.log(`  FAIL ${label}:\n    got      ${g}\n    expected ${w}`); }
};
/** "a 'self' x; b y" as { a: ["'self'", 'x'], b: ['y'] }. */
const rules = text => Object.fromEntries((text ?? '').split(';').map(d => d.trim().split(/\s+/)).filter(d => d[0]).map(([name, ...rest]) => [name, rest]));
const prints = list => (list ?? []).filter(x => x.startsWith("'sha256-"));
const others = list => (list ?? []).filter(x => !x.startsWith("'sha256-"));
const refused = fn => { try { fn(); return 'allowed'; } catch (e) { return e.message; } };

// ── Every address ──────────────────────────────────────────────────────────
const { headers } = JSON.parse(read('firebase.json')).hosting;
const every = Object.fromEntries((headers.find(h => h.source === '**')?.headers ?? []).map(h => [h.key, h.value]));
eq('no other site can show ours inside its own, in the new words and the old', [rules(every['Content-Security-Policy'])['frame-ancestors'], every['X-Frame-Options']], [["'self'"], 'SAMEORIGIN']);
eq('…and the header stops nothing a page writes itself: its scripts are named in the page', Object.keys(rules(every['Content-Security-Policy'])).sort(), ['base-uri', 'form-action', 'frame-ancestors', 'object-src']);
eq('no plug-ins, no changed base address, forms only to us', ['object-src', 'base-uri', 'form-action'].map(d => rules(every['Content-Security-Policy'])[d]), [["'none'"], ["'none'"], ["'self'"]]);
eq('a file is only what it says it is', every['X-Content-Type-Options'], 'nosniff');
eq('another site learns only that someone came from wall-ette.com, not the page', every['Referrer-Policy'], 'strict-origin-when-cross-origin');
eq('a site that opened ours can\'t steer its tab, and the sign-in windows we open still answer', every['Cross-Origin-Opener-Policy'], 'same-origin-allow-popups');
eq('no page may ask for the camera, the microphone or where someone is', ['camera', 'microphone', 'geolocation'].filter(f => !(every['Permissions-Policy'] ?? '').split(/,\s*/).includes(`${f}=()`)), []);
eq('…but copying and sharing still work', /clipboard|web-share/.test(every['Permissions-Policy'] ?? ''), false);
eq('the headers there were are still there', headers.filter(h => h.source !== '**').map(h => h.source),
  ['/.well-known/apple-app-site-association', '/app/version.json', '/assets/**', '/app/assets/**', '/img/**']);

// ── A page's own rules ─────────────────────────────────────────────────────
const page = (inside, head = '') => `<!DOCTYPE html><html lang="en"><head>${head}<meta charset="utf-8"/><title>A page</title></head><body>${inside}</body></html>`;
const HELLO = "alert('Hello, world.');", HELLO_IS = "'sha256-qznLcsROx4GACP2dm0UCKCzCG+HiZ1guq6ZZDob/Tng='"; // a published example of each
const site = rules(rulesFor(page(`<script>${HELLO}</script>`), {}));
const app = rules(rulesFor(page(''), { app: true }));
eq('a script in the page is named by its fingerprint', prints(site['script-src']), [HELLO_IS]);
eq('nothing else runs but our files and Google\'s sign-in script', [others(site['script-src']), others(app['script-src'])], [["'self'", 'https://apis.google.com'], ["'self'", 'https://apis.google.com']]);
eq('a page with no script of its own names none', prints(rules(rulesFor(page('<script src="/assets/a.js"></script>'), {}))['script-src']), []);
eq('facts for search engines aren\'t a script', prints(rules(rulesFor(page('<script type="application/ld+json">{"a":1}</script>'), {}))['script-src']), []);
eq('…modules are, and the same script twice is named once', prints(rules(rulesFor(page(`<script type="module">${HELLO}</script><script class="x">${HELLO}</script>`), {}))['script-src']), [HELLO_IS]);
const lines = "\n  // two\n  alert('lines');\n";
eq('a file saved on Windows gives the same fingerprint, as browsers read both alike',
  rulesFor(page(`<script>${lines.replace(/\n/g, '\r\n')}</script>`), {}), rulesFor(page(`<script>${lines}</script>`), {}));

// Who's asked, read from the code that asks. A new address goes in page-rules.mjs too, or the page can't reach it.
const from = (file, re) => { const m = re.exec(read(file)); return m ? m[1] : `nothing found in ${file}`; };
const firebase = f => readFileSync(join(root, 'node_modules', '@firebase', f), 'utf8');
const inFirebase = (dir, re) => { for (const f of readdirSync(join(root, 'node_modules', '@firebase', dir), { recursive: true }).map(String).filter(x => x.endsWith('.js')).sort()) { const m = re.exec(firebase(join(dir, f))); if (m) return m[1]; } return `nothing found in ${dir}`; };
const REGION = from('services/firebaseConfig.ts', /REGION = '([^']+)'/), PROJECT = from('services/firebaseConfig.ts', /projectId: "([^"]+)"/);
const signingIn = [`https://${inFirebase('auth/dist/esm2017', /"(identitytoolkit\.googleapis\.com)"/)}`, `https://${inFirebase('auth/dist/esm2017', /"(securetoken\.googleapis\.com)"/)}`];
const database = `https://${inFirebase('firestore/dist', /["'](firestore\.googleapis\.com)["']/)}`;
eq('the website asks Firebase, to sign in and to send a form', site['connect-src'], ["'self'", ...signingIn, database]);
eq('the web app asks our server and for exchange rates too', app['connect-src'],
  ["'self'", ...signingIn, database, `https://${REGION}-${PROJECT}.cloudfunctions.net`, from('context/WalletContext.tsx', /fetch\('(https:\/\/[^/']+)/)]);
eq('…and what else its code asks is among them', [from('services/monthStore.ts', /REST_BASE = '(https:\/\/[^/']+)/), from('services/appleSignIn.ts', /`(https:\/\/[^/`]+)\/v2\/accounts:revokeToken/)].filter(a => !(app['connect-src'] ?? []).includes(a)), []);
eq('Google\'s sign-in script comes from where Firebase asks for it', new URL(inFirebase('auth/dist/esm2017', /['"](https:\/\/apis\.google\.com\/js\/api\.js)['"]/)).origin, 'https://apis.google.com');
eq('its hidden frame comes from the sign-in address', [site['frame-src'], app['frame-src']], Array(2).fill([`https://${from('services/firebaseConfig.ts', /authDomain: "([^"]+)"/)}`]));

eq('pictures and fonts: our files, and ones kept inside a file', [site, app].map(r => [r['img-src'], r['font-src']]), Array(2).fill([["'self'", 'data:'], ["'self'", 'data:']]));
eq('styles: our files, and what a page writes itself', [site['style-src'], app['style-src']], Array(2).fill(["'self'", "'unsafe-inline'"]));
eq('the statement reader works from our own file', app['worker-src'], ["'self'"]);
eq('anything not named: only from us', [site['default-src'], app['default-src']], Array(2).fill(["'self'"]));
eq('nothing may turn text into code, or run any script a page writes', [site, app].flatMap(r => r['script-src'] ?? ['https:']).filter(x => /unsafe|\*|^https?:$|data:|blob:/.test(x)), []);

// ── Written into the page ──────────────────────────────────────────────────
const TAG = /<meta http-equiv="Content-Security-Policy" content="([^"]*)">/g;
const early = `<script>${HELLO}</script>`;
const done = withRules(page('<p>Hello</p>', early), {});
eq('the rules come first, before any script', [done.indexOf('<meta http-equiv="Content-Security-Policy"'), done.match(TAG)?.length], [done.indexOf('<head>') + '<head>'.length, 1]);
eq('…and nothing else in the page changes', done.replace(TAG, ''), page('<p>Hello</p>', early));
eq('…with this page\'s script among them', [...done.matchAll(TAG)][0]?.[1], rulesFor(page('<p>Hello</p>', early), {}));
eq('a page that couldn\'t work under them stops the build', [
  refused(() => withRules(page('<button onclick="go()">Go</button>'), {})),
  refused(() => withRules(page('<a href="javascript:go()">Go</a>'), {})),
  refused(() => withRules(page('<script src="https://cdn.example.com/a.js"></script>'), {})),
  refused(() => withRules('<p>no head</p>', {})),
  refused(() => withRules(done, {})),
].map(m => m.replace(/: .*/, '')), ['a script in an onclick', 'a javascript', 'a script from cdn.example.com', 'no <head>', 'it has rules already']);
eq('…words that only look like one don\'t', refused(() => withRules(page('<p>Set onclick="x" in your page</p><p title="on hold=">javascript: a language</p>'), {})), 'allowed');

// Every page, wherever it is.
{
  const tmp = mkdtempSync(join(tmpdir(), 'wallette-headers-'));
  for (const f of ['index.html', '404.html', 'pricing/index.html', 'blog/one/index.html', 'app/index.html', 'app/capture.html']) { mkdirSync(dirname(join(tmp, f)), { recursive: true }); writeFileSync(join(tmp, f), page(`<script>/* ${f} */</script>`)); }
  mkdirSync(join(tmp, 'assets')); writeFileSync(join(tmp, 'assets', 'a.js'), 'x');
  eq('every page is given its rules', giveRules(tmp), 6);
  const of = f => rules([...readFileSync(join(tmp, f), 'utf8').matchAll(TAG)][0]?.[1]);
  eq('…the web app\'s the app\'s, the others the website\'s', ['index.html', '404.html', 'pricing/index.html', 'blog/one/index.html', 'app/index.html', 'app/capture.html'].map(f => !!of(f)['worker-src']), [false, false, false, false, true, true]);
  eq('…each with its own script', new Set(['index.html', '404.html', 'pricing/index.html', 'blog/one/index.html'].flatMap(f => prints(of(f)['script-src']))).size, 4);
  const bad = join(tmp, 'bad');
  mkdirSync(join(bad, 'pricing'), { recursive: true });
  writeFileSync(join(bad, 'index.html'), page(''));
  writeFileSync(join(bad, 'pricing', 'index.html'), page('<b onload="x()">'));
  eq('…and one that can\'t work is named', refused(() => giveRules(bad)).replace(/: browsers.*/, ''), 'pricing/index.html: a script in an onload');
  rmSync(tmp, { recursive: true, force: true });
}
const hosting = read('scripts/build-hosting.mjs');
eq('the build gives them once everything is in place, the not-found page included', [hosting.indexOf('giveRules(out)') > hosting.indexOf("'404.html'), notFound"), hosting.match(/giveRules\(out\)/g)?.length], [true, 1]);
eq('the web app\'s own page can work under them', refused(() => withRules(read('index.html'), { app: true })), 'allowed');

// ── Printing a statement ───────────────────────────────────────────────────
{
  const tmp = mkdtempSync(join(tmpdir(), 'wallette-print-'));
  await build({ entryPoints: [join(root, 'utils', 'printPage.ts')], outfile: join(tmp, 'print.mjs'), bundle: true, platform: 'node', format: 'esm', logLevel: 'error' });
  const { openToPrint } = await import(pathToFileURL(join(tmp, 'print.mjs')).href);
  rmSync(tmp, { recursive: true, force: true });
  const made = []; const real = { create: URL.createObjectURL, revoke: URL.revokeObjectURL, wait: globalThis.setTimeout };
  URL.createObjectURL = blob => { made.push(blob); return 'blob:made-up'; }; URL.revokeObjectURL = () => {}; globalThis.setTimeout = () => 0;
  let tab = {}; globalThis.window = { open: (...a) => { made.push(a); return tab; } };
  const opened = openToPrint(page('<p>₹1,200</p>')); tab = null; const blocked = openToPrint(page(''));
  Object.assign(URL, { createObjectURL: real.create, revokeObjectURL: real.revoke }); globalThis.setTimeout = real.wait; delete globalThis.window;
  const printed = await made[0].text();
  eq('it opens in a new tab, and says when the browser blocked that', [opened, blocked, made[1], made[0].type], [true, false, ['blob:made-up', '_blank'], 'text/html']);
  eq('the page is the statement, with one script that opens the print dialog', printed, page(`<p>₹1,200</p><script>${PRINT_SCRIPT}</script>`));
  // The new tab lives by the web app's rules, so its script has to be named in them.
  eq('…which the web app\'s rules name, and the website\'s don\'t', [prints(app['script-src']), prints(rules(rulesFor(page(''), {}))['script-src'])], [prints(rules(rulesFor(printed, {}))['script-src']), []]);
}
const appCode = [...['components', 'services', 'utils', 'context'].flatMap(d => readdirSync(join(root, d), { recursive: true }).map(f => join(d, String(f)).replace(/\\/g, '/'))), 'App.tsx', 'index.tsx'].filter(f => /\.tsx?$/.test(f));
eq('no other page the app writes has a script', appCode.filter(f => /<script\b/i.test(read(f))), ['utils/printPage.ts']);
eq('…and nothing in the app is a script in an attribute', appCode.filter(f => /javascript:/i.test(read(f)) || /setAttribute\(\s*['"]on/.test(read(f))), []);

// ── What the pages' code must not try ──────────────────────────────────────
const siteCode = readdirSync(join(root, 'site', 'src'), { recursive: true }).map(f => `site/src/${String(f).replace(/\\/g, '/')}`).filter(f => /\.tsx?$/.test(f));
eq('the website\'s forms use their checker told not to write code as it runs', [siteCode.filter(f => /from ["']zod["']/.test(read(f))), /z\.config\(\{ jitless: true \}\)/.test(existsSync(join(root, 'site/src/lib/zod.ts')) ? read('site/src/lib/zod.ts') : '')], [['site/src/lib/zod.ts'], true]);

// ── The phone apps ─────────────────────────────────────────────────────────
const scripts = JSON.parse(read('package.json')).scripts;
eq('the phone apps\' pages have no such rules', ['index.html', 'capture.html'].filter(f => /Content-Security-Policy/i.test(read(f))), []);
eq('…and only the build of wall-ette.com adds them', [Object.keys(scripts).filter(s => /build-hosting|page-rules/.test(scripts[s])), ['scripts/build-qa.mjs', 'vite.config.ts', 'capacitor.config.ts'].filter(f => /page-rules|Content-Security/.test(read(f)))], [['build:hosting'], []]);

console.log(`${checks} checks, ${failures} failed`);
process.exit(failures ? 1 : 0);
