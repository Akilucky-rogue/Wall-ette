#!/usr/bin/env node
/**
 * One failure stays in one place (24 Dec 2026). Until then a screen's file
 * that couldn't be loaded, or one bad value while a screen was drawn, blanked
 * the whole app until it was reloaded by hand. Checks that:
 *   - a screen's file that fails is asked for once more (a dropped connection)
 *   - when it's gone because a new version is out, the page reloads once for
 *     that version and comes back to the same screen; never in a loop, and
 *     never when no newer version is out or it can't be told
 *   - a screen that needs more than its name (a share opened, a guide) comes
 *     back to its list
 *   - the boundary shows its fallback instead of what failed, tells crash
 *     reports where it was, and shows the children again on a retry
 *   - on screen, in React itself: a file that won't load ends in the message,
 *     not in loading for ever, and Try again, or opening the screen again,
 *     asks for it again
 *   - the app, every screen and every part above them has a boundary, and no
 *     screen is loaded around services/screenFiles.ts
 *
 * Usage: node scripts/check-screen-failures.mjs
 */
import { build } from 'esbuild'; // installed with Vite
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
// Beside the app's packages, where Node finds the same React.
const tmp = join(root, 'node_modules', '.cache', 'check-screen-failures');
mkdirSync(tmp, { recursive: true });
const entry = join(tmp, 'entry.ts');
writeFileSync(entry, [
  `export * from ${JSON.stringify(join(root, 'services', 'screenFiles.ts'))};`,
  `export { ErrorBoundary } from ${JSON.stringify(join(root, 'components', 'app', 'ErrorBoundary.tsx'))};`,
  `export { AppScreen } from ${JSON.stringify(join(root, 'types.ts'))};`,
  `export { lazyScreen } from ${JSON.stringify(join(root, 'components', 'app', 'lazyScreen.tsx'))};`,
].join('\n'));
const bundle = join(tmp, 'failures.mjs');
await build({
  entryPoints: [entry], outfile: bundle, bundle: true, platform: 'node', format: 'esm', logLevel: 'error', jsx: 'automatic',
  external: ['react', 'react/*', 'react-dom/*', '@capacitor/*'],
  define: { __WEB_BUILD__: '"31-old"', 'import.meta.env.BASE_URL': '"/app/"', 'import.meta.env.PROD': 'true' },
  plugins: [{
    name: 'crash-reports-stand-in',
    setup(b) {
      b.onResolve({ filter: /crashReports$/ }, () => ({ path: 'crashReports', namespace: 'stand-in' }));
      b.onLoad({ filter: /.*/, namespace: 'stand-in' }, () => ({ contents: 'export const reportError = (e, where) => { globalThis.__reports.push([String(e?.message ?? e), where]); };' }));
    },
  }],
});
globalThis.__reports = [];
const F = await import(pathToFileURL(bundle).href);
const { default: React } = await import('react');
rmSync(tmp, { recursive: true, force: true });

let failures = 0;
let checks = 0;
const eq = (label, actual, expected) => {
  checks++;
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a !== e) { failures++; console.log(`  FAIL ${label}: got ${a}, expected ${e}`); }
};

// ── A screen's file ──────────────────────────────────────────────────────────
const gone = () => Promise.reject(new TypeError('Failed to fetch dynamically imported module: https://wall-ette.com/app/assets/Budget-abc.js'));
const storage = () => { const m = new Map(); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => { m.set(k, v); }, removeItem: k => { m.delete(k); } }; };
const world = ({ newer = null, session = storage() } = {}) => {
  const w = { waits: 0, asked: 0, reloads: 0, session };
  w.help = { wait: async () => { w.waits++; }, newer: async () => { w.asked++; return newer; }, reload: () => { w.reloads++; }, session };
  return w;
};
/** What became of it: the file, the error, or still waiting (the page is going). */
const outcome = p => Promise.race([
  p.then(v => ['loaded', v], e => ['failed', e?.name]),
  new Promise(r => { setTimeout(() => r(['waiting']), 20); }),
]);

{
  const w = world();
  eq('a file that loads', await outcome(F.loadFile(async () => 'Budget', w.help)), ['loaded', 'Budget']);
  eq('…waits for nothing and asks nothing', [w.waits, w.asked, w.reloads], [0, 0, 0]);
}
{
  const w = world({ newer: '32-new' });
  let tries = 0;
  eq('a dropped connection: the second try loads it', await outcome(F.loadFile(() => (++tries === 1 ? gone() : Promise.resolve('Budget')), w.help)), ['loaded', 'Budget']);
  eq('…after a wait, without a reload', [w.waits, w.reloads], [1, 0]);
}
{
  const w = world({ newer: '32-new' });
  F.nowShowing(F.AppScreen.GOALS);
  eq('gone, and a new version is out: the page is reloading, nothing fails meanwhile', [await outcome(F.loadFile(gone, w.help)), w.reloads], [['waiting'], 1]);
  eq('…and it comes back to the screen that was opened', F.screenAfterReload(w.session), 'GOALS');
  eq('…once: a later reload opens Home as usual', F.screenAfterReload(w.session), null);
  eq('still gone after that reload: it fails rather than reloading in a loop', [await outcome(F.loadFile(gone, w.help)), w.reloads], [['failed', 'FileNotLoaded'], 1]);
  const next = world({ newer: '33-newer', session: w.session });
  eq('the next version reloads again', [await outcome(F.loadFile(gone, next.help)), next.reloads], [['waiting'], 1]);
}
{
  const w = world({ newer: null });
  eq('gone with no newer version (offline, or it can\'t be told): it fails, without a reload', [await outcome(F.loadFile(gone, w.help)), w.reloads], [['failed', 'FileNotLoaded'], 0]);
  const bare = world({ newer: '32-new', session: null });
  eq('no session storage to remember the reload in: no reload', [await outcome(F.loadFile(gone, bare.help)), bare.reloads], [['failed', 'FileNotLoaded'], 0]);
}
for (const [opened, back] of [['SHARED_VIEW', 'SHARED'], ['SELF_RESOURCE', 'SELF_RESOURCES'], ['HUB', 'HUB'], ['DASHBOARD', 'DASHBOARD']]) {
  const w = world({ newer: '32-new' });
  F.nowShowing(opened);
  await outcome(F.loadFile(gone, w.help));
  eq(`${opened} comes back to ${back}`, F.screenAfterReload(w.session), back);
}
for (const kept of ['LOCK', 'NOT_A_SCREEN', '']) {
  const session = storage();
  session.setItem('walletScreenAfterReload', kept);
  eq(`"${kept}" is not a screen to come back to`, F.screenAfterReload(session), null);
}

// ── The boundary ─────────────────────────────────────────────────────────────
{
  const shown = [];
  const b = new F.ErrorBoundary({ where: 'screen GOALS', children: 'the screen', fallback: (retry, error) => { shown.push(error); return 'the fallback'; } });
  b.setState = s => { b.state = { ...b.state, ...s }; };
  eq('nothing failed: the screen shows', b.render(), 'the screen');
  const bad = new RangeError('Invalid time value');
  b.state = { ...b.state, ...F.ErrorBoundary.getDerivedStateFromError(bad) };
  b.componentDidCatch(bad, { componentStack: '' });
  eq('a bad value while drawing: the fallback shows, with what failed', [b.render(), shown[0] === bad], ['the fallback', true]);
  eq('…and crash reports hear where', globalThis.__reports, [['Invalid time value', 'screen GOALS']]);
  b.retry();
  eq('Try again shows the screen again', b.render(), 'the screen');
  b.state = { ...b.state, ...F.ErrorBoundary.getDerivedStateFromError(undefined) };
  eq('something thrown with no value is still a failure', b.render(), 'the fallback');
}

// ── On screen ────────────────────────────────────────────────────────────────
// React's own renderer, on just enough of a page to draw text: what happens
// after a file fails is React's to decide, and it tries again by itself.
{
  class El {
    constructor(nodeName, nodeType, ownerDocument) { Object.assign(this, { nodeName, tagName: nodeName, nodeType, ownerDocument, childNodes: [], parentNode: null, style: {}, namespaceURI: 'http://www.w3.org/1999/xhtml', text: '' }); }
    get firstChild() { return this.childNodes[0] ?? null; }
    get lastChild() { return this.childNodes.at(-1) ?? null; }
    get nextSibling() { const all = this.parentNode?.childNodes ?? []; return all[all.indexOf(this) + 1] ?? null; }
    get textContent() { return this.style.display === 'none' ? '' : this.text + this.childNodes.map(c => c.textContent).join(''); }
    set textContent(v) { this.childNodes = []; this.text = v; }
    set nodeValue(v) { this.text = v; }
    insertBefore(child, before) { child.parentNode?.removeChild(child); child.parentNode = this; const at = before ? this.childNodes.indexOf(before) : this.childNodes.length; this.childNodes.splice(at, 0, child); return child; }
    appendChild(child) { return this.insertBefore(child, null); }
    removeChild(child) { this.childNodes = this.childNodes.filter(c => c !== child); child.parentNode = null; return child; }
    addEventListener() {} removeEventListener() {} setAttribute() {} removeAttribute() {}
  }
  const doc = new El('#document', 9, null);
  Object.assign(doc, { defaultView: globalThis, activeElement: null, createElement: n => new El(n.toUpperCase(), 1, doc), createTextNode: t => Object.assign(new El('#text', 3, doc), { text: t }) });
  Object.assign(globalThis, { window: globalThis, document: doc, HTMLIFrameElement: class {}, addEventListener: () => {} });
  const { createRoot } = await import('react-dom/client');
  const h = React.createElement;
  const sleep = ms => new Promise(r => { setTimeout(r, ms); });
  const quiet = console.error;
  console.error = () => {};

  let there = false, asked = 0, retry = null;
  const Budget = F.lazyScreen(() => { asked++; return there ? Promise.resolve({ default: () => h('p', null, 'the budget') }) : gone(); });
  const body = doc.createElement('div');
  const app = createRoot(body, { onCaughtError: () => {}, onRecoverableError: () => {} });
  const open = name => app.render(h(React.Suspense, { fallback: h('p', null, 'loading') }, h(F.ErrorBoundary, { key: name, where: name, fallback: again => { retry = again; return h('p', null, 'did not open'); } }, name === 'home' ? h('p', null, 'home') : h(Budget))));
  open('budget');
  await sleep(200);
  eq('while its file is on its way: loading', body.textContent, 'loading');
  await sleep(1500);
  eq('a file that won\'t load: the message, after two tries', [body.textContent, asked], ['did not open', 2]);
  await sleep(1500);
  eq('…and it isn\'t asked for behind the message', [body.textContent, asked], ['did not open', 2]);
  retry();
  await sleep(1600);
  eq('Try again, still nothing: the message again', [body.textContent, asked], ['did not open', 4]);
  there = true;
  retry();
  await sleep(700);
  eq('Try again once it can load: the screen', [body.textContent, asked], ['the budget', 5]);
  open('home');
  await sleep(50);
  there = false;
  const Goals = F.lazyScreen(() => { asked++; return there ? Promise.resolve({ default: () => h('p', null, 'the goals') }) : gone(); });
  const go = name => app.render(h(React.Suspense, { fallback: h('p', null, 'loading') }, h(F.ErrorBoundary, { key: name, where: name, fallback: () => h('p', null, 'did not open') }, name === 'home' ? h('p', null, 'home') : h(Goals))));
  go('goals');
  await sleep(1600);
  eq('another screen that won\'t load', body.textContent, 'did not open');
  go('home');
  await sleep(50);
  there = true;
  go('goals');
  await sleep(700);
  eq('…left and opened again once it can: the screen', body.textContent, 'the goals');
  app.unmount();
  console.error = quiet;
}

// ── Where the app uses them ──────────────────────────────────────────────────
const read = f => readFileSync(join(root, f), 'utf8');
const code = t => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const files = ['App.tsx', 'index.tsx', ...readdirSync(join(root, 'components'), { recursive: true }).filter(f => /\.tsx?$/.test(f)).map(f => `components/${f}`)];
eq('no screen is loaded with React.lazy directly', files.filter(f => f !== 'components/app/lazyScreen.tsx' && /\blazy\(/.test(code(read(f)))), []);
eq('the app as a whole has a boundary', /<ErrorBoundary[\s\S]*<App \/>[\s\S]*<\/ErrorBoundary>/.test(code(read('index.tsx'))), true);
const app = code(read('App.tsx'));
eq('every screen has one', /<ErrorBoundary[\s\S]{0,700}\{renderScreen\(\)\}\s*<\/ErrorBoundary>/.test(app), true);
eq('…and the sign-in page', /<ErrorBoundary where="sign-in"[\s\S]{0,400}<Auth\b/.test(app), true);
const hosts = ['AppUpdates', 'CloudSaveBanner', 'PhoneNotifications', 'PaymentIntake', 'PlansHost', 'SetupHost', 'FamilyShareHost', 'SharedHost', 'HandoverHost'];
eq('…and every part above them', hosts.filter(h => !new RegExp(`<Part name="[^"]+">\\s*<${h}\\b[^>]*/>\\s*</Part>`).test(app)), []);

console.log(failures ? `\n${failures} of ${checks} screen failure checks failed` : `\nAll ${checks} screen failure checks passed`);
process.exit(failures ? 1 : 0);
