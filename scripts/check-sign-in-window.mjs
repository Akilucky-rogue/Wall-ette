#!/usr/bin/env node
/**
 * Google's script for its and Apple's sign-in windows on the web (from 1.15.2,
 * services/signInWindow.ts). Left to itself, Firebase loads it as soon as any
 * page opens in Safari and in phones' browsers. Runs Firebase's own browser
 * code in a made-up browser and checks that:
 *   - no page loads it by being opened, in any browser
 *   - once a Google or Apple button is on the screen, Safari and phones'
 *     browsers load it, once, because they refuse a window that opens after a
 *     wait; Chrome, Edge and Firefox on a computer load it only at the tap
 *   - with it loaded, a tap opens the window at once; a tap that came too early
 *     and was refused says to tap again, not that pop-ups are blocked; a load
 *     that failed is tried again
 *   - the app and the website start sign-in this way, with the same file, and
 *     every place that opens a window gets it ready first
 *   - the phone apps, which use no such window, start as before
 *
 * Usage (after `npm ci`): node scripts/check-sign-in-window.mjs
 */
import { build } from 'esbuild'; // installed with Vite
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = f => readFileSync(join(root, f), 'utf8');
const code = f => read(f).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
let checks = 0, failures = 0;
const eq = (label, got, want) => {
  checks++;
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g !== w) { failures++; console.log(`  FAIL ${label}:\n    got      ${g}\n    expected ${w}`); }
};

// ── Firebase's own code, as a browser gets it ──────────────────────────────
const tmp = mkdtempSync(join(tmpdir(), 'wallette-window-'));
const bundle = join(tmp, 'window.mjs');
await build({
  stdin: {
    contents: [
      `export { initializeApp } from 'firebase/app';`,
      `export { initializeAuth, inMemoryPersistence, browserPopupRedirectResolver, signInWithPopup, GoogleAuthProvider } from 'firebase/auth';`,
      `export * from ${JSON.stringify(join(root, 'services', 'signInWindow.ts'))};`,
    ].join('\n'),
    resolveDir: root, loader: 'ts',
  },
  outfile: bundle, bundle: true, platform: 'browser', format: 'esm', logLevel: 'error',
});

const BROWSERS = {
  'Safari on an iPhone': 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1',
  'Safari on a Mac': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Safari/605.1.15',
  'Chrome on Android': 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36',
  'Chrome on a computer': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36',
  'Edge on a computer': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0',
  'Firefox on a computer': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:146.0) Gecko/20100101 Firefox/146.0',
};
const EARLY = ['Safari on an iPhone', 'Safari on a Mac', 'Chrome on Android'];
const real = { setTimeout: globalThis.setTimeout, clearTimeout: globalThis.clearTimeout };
const tick = (ms = 5) => new Promise(r => real.setTimeout(r, ms));
/** Everything that runs without a wait: what still counts as the tap to a browser. */
const atOnce = async () => { for (let i = 0; i < 60; i++) await Promise.resolve(); };

let visit = 0;
/** One page opened in a browser. `helper`: how sign-in starts on it. */
async function open(browser, helper = (F) => F.signInWindow(F.browserPopupRedirectResolver)) {
  const scripts = [], windows = [];
  const place = { appendChild: el => { scripts.push(el); return el; } };
  Object.assign(globalThis, {
    window: globalThis, self: globalThis,
    document: { createElement: tag => ({ tag, setAttribute(k, v) { this[k] = v; } }), getElementsByTagName: () => [place], body: {}, addEventListener() {}, visibilityState: 'visible' },
    location: new URL('https://wall-ette.com/pricing'),
    screen: { availWidth: 1400, availHeight: 900 },
  });
  delete globalThis.gapi;
  Object.defineProperty(globalThis, 'navigator', { value: { userAgent: BROWSERS[browser], onLine: true, language: 'en-IN' }, configurable: true });
  const page = { scripts, windows, refuse: false };
  globalThis.open = url => { windows.push(String(url)); return page.refuse ? null : { closed: false, focus() {}, close() { this.closed = true; } }; };
  const F = await import(`${pathToFileURL(bundle).href}?visit=${++visit}`);
  const auth = F.initializeAuth(F.initializeApp({ apiKey: 'made-up', authDomain: 'wall-ette.com', projectId: 'made-up' }), { persistence: F.inMemoryPersistence, ...(helper ? { popupRedirectResolver: helper(F) } : {}) });
  // Firebase waits for the script before it says who's signed in, so don't wait for that here.
  void auth.authStateReady(); await tick(20);
  /** Google's script arrives, and the hidden page of ours answers. */
  page.arrives = async () => {
    const frame = { restyle: async () => {}, ping: async done => { done(); }, register() {}, send() {} };
    globalThis.gapi = { load: (_, { callback }) => callback(), iframes: { getContext: () => ({ open: (_, ready) => ready(frame) }), CROSS_ORIGIN_IFRAMES_FILTER: {} } };
    const at = new URL(scripts.at(-1).src); globalThis[at.searchParams.get('onload')](); await tick();
  };
  page.fails = async () => { scripts.at(-1).onerror(new Error('no connection')); await tick(); };
  page.tap = () => { const p = F.inSignInWindow(() => F.signInWithPopup(auth, new F.GoogleAuthProvider())); p.catch(() => {}); return p; };
  return { ...page, page, F, auth, asked: () => scripts.map(s => s.src.split('?')[0]) };
}
const SCRIPT = 'https://apis.google.com/js/api.js';

// The made-up browser shows the problem: Firebase's own way, on a page nobody signs in on.
eq('Firebase by itself loads it on every page in Safari and on phones', await (async () => { const out = []; for (const b of Object.keys(BROWSERS)) if ((await open(b, F => F.browserPopupRedirectResolver)).asked().includes(SCRIPT)) out.push(b); return out; })(), EARLY);

for (const browser of Object.keys(BROWSERS)) {
  const early = EARLY.includes(browser), p = await open(browser);
  eq(`${browser}: opening a page asks Google nothing`, p.asked(), []);
  p.F.prepareSignInWindow(p.auth); p.F.prepareSignInWindow(p.auth); await tick();
  eq(`${browser}: a button on the screen ${early ? 'loads it, once' : 'still asks nothing'}`, p.asked(), early ? [SCRIPT] : []);
  if (early) {
    await p.page.arrives(); p.F.prepareSignInWindow(p.auth); await tick();
    eq(`${browser}: …and never again on that page`, p.asked(), [SCRIPT]);
    void p.page.tap(); await atOnce();
    eq(`${browser}: then a tap opens the window at once, on our own address`, p.windows.map(u => u.split('?')[0]), ['https://wall-ette.com/__/auth/handler']);
  } else {
    void p.page.tap(); await tick();
    eq(`${browser}: the tap loads it`, [p.asked(), p.windows.length], [[SCRIPT], 0]);
    await p.page.arrives(); await tick();
    eq(`${browser}: …and opens the window`, p.windows.length, 1);
  }
}

const said = async p => p.then(() => 'signed in', e => e.code);
{ // A tap while it's still loading. Safari refuses a window that comes late, and a second tap works.
  const p = await open('Safari on an iPhone'); p.F.prepareSignInWindow(p.auth); await tick();
  p.page.refuse = true; const first = said(p.page.tap()); await atOnce();
  eq('a tap before it has loaded can\'t open the window yet', p.windows.length, 0);
  await p.page.arrives();
  eq('…and when the browser refuses it, says it wasn\'t ready', await first, 'sign-in/not-ready');
  const second = said(p.page.tap()); await tick();
  eq('refused with it loaded, pop-ups really are blocked', await second, 'auth/popup-blocked');
}
{
  const p = await open('Chrome on a computer'); p.page.refuse = true; const first = said(p.page.tap()); await tick(); await p.page.arrives();
  eq('on a computer\'s Chrome a refused window means what it says', await first, 'auth/popup-blocked');
}
{ // No connection when the page opened.
  const p = await open('Safari on a Mac'); p.F.prepareSignInWindow(p.auth); await tick(); await p.page.fails();
  p.F.prepareSignInWindow(p.auth); await tick();
  eq('a load that failed is tried again', p.asked(), [SCRIPT, SCRIPT]);
}
{ // The phone apps give Firebase no helper.
  const p = await open('Chrome on Android', null); p.F.prepareSignInWindow(p.auth); await tick();
  eq('in the phone apps, which have no such window, it does nothing', p.asked(), []);
}
rmSync(tmp, { recursive: true, force: true });

// ── Where it's used ────────────────────────────────────────────────────────
const inside = d => readdirSync(join(root, d), { recursive: true }).map(f => `${d}/${String(f).replace(/\\/g, '/')}`).filter(f => /\.tsx?$/.test(f) && !/\.test\./.test(f));
const all = [...['services', 'components', 'context', 'utils', 'background', 'site/src'].flatMap(inside), 'App.tsx', 'index.tsx'];
eq('nothing starts sign-in Firebase\'s own way', all.filter(f => /\bgetAuth\(/.test(code(f))), []);
eq('…these start it', all.filter(f => /\binitializeAuth\(/.test(code(f))).sort(), ['background/capture.ts', 'services/firebase.ts', 'site/src/lib/firebase.ts']);
eq('the web app, with the helper that waits; the phone apps with none, as before',
  /isNativePlatform\s*\?\s*initializeAuth\(app, \{ persistence: \[indexedDBLocalPersistence, browserLocalPersistence\] \}\)\s*:\s*initializeAuth\(app, \{\s*persistence: \[indexedDBLocalPersistence, browserLocalPersistence, browserSessionPersistence\],\s*popupRedirectResolver: signInWindow\(browserPopupRedirectResolver\),?\s*\}\)/.test(code('services/firebase.ts')), true);
eq('the website the same', /m\.initializeAuth\(a, \{\s*persistence: \[m\.indexedDBLocalPersistence, m\.browserLocalPersistence, m\.browserSessionPersistence\],\s*popupRedirectResolver: signInWindow\(m\.browserPopupRedirectResolver\),?\s*\}\)/.test(code('site/src/lib/firebase.ts')), true);
eq('the app and the website have the same file, word for word', read('site/src/lib/sign-in-window.ts') === read('services/signInWindow.ts'), true);

// Every window: opened through inSignInWindow, from a screen that got it ready.
const opens = /\b(signInWithPopup|reauthenticateWithPopup|linkWithPopup)\(/g;
eq('windows are opened in three files', all.filter(f => opens.test(code(f)) || (opens.lastIndex = 0)).sort(), ['services/appleSignIn.ts', 'services/googleSignIn.ts', 'site/src/lib/provider-sign-in.ts']);
eq('…each through the one that says when it wasn\'t ready', ['services/appleSignIn.ts', 'services/googleSignIn.ts', 'site/src/lib/provider-sign-in.ts'].map(f => [...code(f).matchAll(/(inSignInWindow\(\(\) => )?(?:m\.)?(?:signInWithPopup|reauthenticateWithPopup)\(/g)].filter(m => !m[1]).length), [0, 0, 0]);
// Which screens may load it, and when: signing in, signing up, and confirming it's you with Google or Apple.
const WHEN = {
  'components/account/Profile.tsx': /useSignInWindow\(delOpen && delVia !== 'password'\)/, // deleting the account
  'components/account/TwoFactorSheet.tsx': /useSignInWindow\(step === 'confirm' && confirmVia !== 'password'\)/,
  'components/app/Auth.tsx': /useSignInWindow\(withGoogle \|\| withApple\)/,
  'components/app/SecurityLock.tsx': /useSignInWindow\(withProvider\)/,
  'site/src/routes/signin.tsx': /<SignInButtons\b/,
  'site/src/routes/signup.tsx': /<SignInButtons\b/,
};
const callers = all.filter(f => !/^services\/(google|apple)SignIn\.ts$|provider-sign-in\.ts$/.test(f) && /\b(signInWithGoogle|signInWithApple|reauthenticateWithGoogle|reauthenticateWithApple|continueWith)\(/.test(code(f))).sort();
eq('every screen that opens one gets it ready, once its button shows', callers.map(f => [f, !!WHEN[f]?.test(code(f))]), Object.keys(WHEN).sort().map(f => [f, true]));
eq('…and nothing else does', all.filter(f => /\b(useSignInWindow|prepareSignInWindow)\b/.test(code(f)) && !WHEN[f]).sort(), ['components/app/useSignInWindow.ts', 'services/signInWindow.ts', 'site/src/components/site/SignInButtons.tsx', 'site/src/lib/sign-in-window.ts']);
eq('the lock only for people who sign in with Google or Apple', /const withProvider = \(google && googleSignInAvailable\(\)\) \|\| \(apple && appleSignInAvailable\(\)\);/.test(code('components/app/SecurityLock.tsx')) && /\{withProvider && \(/.test(code('components/app/SecurityLock.tsx')), true);
eq('the website\'s buttons do it as they\'re drawn', /useEffect\(\(\) => \{ void firebaseAuth\(\)\.then\(prepareSignInWindow\)/.test(code('site/src/components/site/SignInButtons.tsx')), true);
eq('on the website only the two sign-in pages draw them', all.filter(f => f.startsWith('site/src/') && /<SignInButtons\b/.test(code(f))).sort(), ['site/src/routes/signin.tsx', 'site/src/routes/signup.tsx']);

// ── What it says ───────────────────────────────────────────────────────────
const words = [read('services/signInText.ts'), read('site/src/lib/provider-sign-in.ts')].map(t => [...t.matchAll(/case ['"]sign-in\/not-ready['"]:\s*return (["'`])(.*?)\1;/g)].map(m => m[2]));
eq('a tap that came too early: tap again', words.map(list => [list.length, list.every(t => /wasn['’]t ready/.test(t) && /[Tt]ap the button again/.test(t))]), [[2, true], [1, true]]);

console.log(`${checks} checks, ${failures} failed`);
process.exit(failures ? 1 : 0);
