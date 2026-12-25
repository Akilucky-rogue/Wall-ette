#!/usr/bin/env node
/**
 * What the iPhone app says. Draws the screens whose words differ by phone
 * (Import's first step, Export, Membership and the plans) as an iPhone, an
 * Android phone and the web app show them, and reads the text:
 *   - an iPhone screen never names Android: Apple's guideline 2.3.10 allows no
 *     other mobile platform in an app
 *   - it doesn't offer what an iPhone can't do: iPhones keep other apps'
 *     notifications private, so there are no payments from other apps
 *   - the App Store's free month is a calendar month, Google Play's 30 days
 *
 * Not drawn here: a plan billed by Google Play. Its member is told so on an
 * iPhone too, because that's where they cancel it.
 *
 * Usage: node scripts/check-iphone-words.mjs
 */
import { build } from 'esbuild'; // installed with Vite
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'wallette-iphone-'));
const at = (...path) => JSON.stringify(join(root, ...path));

writeFileSync(join(tmp, 'entry.tsx'), `
  import React from 'react';
  import { renderToStaticMarkup } from 'react-dom/server';
  import ChooseStatement from ${at('components', 'import', 'ChooseStatement.tsx')};
  import ExportReports from ${at('components', 'data', 'ExportReports.tsx')};
  import YourPlan from ${at('components', 'account', 'YourPlan.tsx')};
  import PlansSheet from ${at('components', 'account', 'PlansSheet.tsx')};
  const go = () => {};
  const read = el => renderToStaticMarkup(el).replace(/<span[^>]*material-symbols-outlined[^>]*>[^<]*<\\/span>/g, ' ').replace(/<[^>]+>/g, ' ')
    .replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/\\s+/g, ' ');
  export const importStart = () => read(<ChooseStatement m={{ format: null, importReceipts: [], formatAmount: String, chooseFormat: go }} onNavigate={go} />);
  export const exportPage = () => read(<ExportReports onNavigate={go} />);
  export const membership = () => read(<YourPlan onNavigate={go} />);
  export const plans = () => read(<PlansSheet reason={null} />);
`);

// Stand-ins for what reaches the phone, the server or the member's wallet.
const anything = 'module.exports = new Proxy(function () {}, { get: (_t, name) => (name === "__esModule" ? undefined : () => undefined) });';
const stubs = {
  capacitor: `exports.Capacitor = { getPlatform: () => globalThis.__platform, isNativePlatform: () => globalThis.__platform !== 'web', isPluginAvailable: () => false };
    exports.registerPlugin = () => new Proxy({}, { get: () => async () => undefined });`,
  portal: 'exports.createPortal = children => children;',
  auth: "exports.useAuth = () => ({ user: { uid: 'member-1' } });",
  plan: 'exports.usePlan = () => globalThis.__plan; exports.applyEntitlement = exports.setPreview = () => {};',
  wallet: `exports.useWallet = () => new Proxy({ transactions: [], ledger: [], storedTransactions: [], accounts: {}, currency: 'INR', shownCurrency: 'INR' }, {
    get: (t, name) => (name in t ? t[name] : typeof name === 'string' && /^(open|un|savings|daily)/.test(name) ? 0 : () => '') });`,
  // Drawing to text reads a store once; nothing subscribes.
  react: "module.exports = { ...require('react'), useSyncExternalStore: (_subscribe, get) => get() };",
  anything,
};
const stand = [
  [/^react$/, 'react'], [/^@capacitor\/core$/, 'capacitor'], [/^react-dom$/, 'portal'], [/\/AuthContext$/, 'auth'], [/\/WalletContext$/, 'wallet'], [/\/services\/plan$/, 'plan'],
  [/^(@capacitor|@capgo|@capawesome|@capacitor-firebase|firebase)\//, 'anything'], [/\/services\/firebase$|^\.\/firebase$/, 'anything'],
];
await build({
  entryPoints: [join(tmp, 'entry.tsx')], outfile: join(tmp, 'screens.mjs'), bundle: true, platform: 'node', format: 'esm', logLevel: 'error', jsx: 'automatic',
  nodePaths: [join(root, 'node_modules')], loader: { '.svg': 'dataurl', '.png': 'dataurl', '.webp': 'dataurl' },
  define: { __QA_BUILD__: 'false', __APP_BUILD__: '32', __APP_VERSION__: '"1.15.2"', 'import.meta.env': '{"PROD":true,"DEV":false,"BASE_URL":"/"}' },
  banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
  plugins: [{
    name: 'stand-ins',
    setup(b) {
      b.onResolve({ filter: /.*/ }, a => {
        if (a.namespace === 'stand-in' || a.importer.includes('node_modules')) return undefined;
        const found = stand.find(([re]) => re.test(a.path));
        return found ? { path: found[1], namespace: 'stand-in' } : undefined;
      });
      b.onLoad({ filter: /.*/, namespace: 'stand-in' }, a => ({ contents: stubs[a.path], loader: 'js', resolveDir: root }));
      b.onResolve({ filter: /\.svg\?raw$/ }, a => ({ path: resolve(a.resolveDir, a.path.replace('?raw', '')), namespace: 'raw' }));
      b.onLoad({ filter: /.*/, namespace: 'raw' }, a => ({ contents: readFileSync(a.path, 'utf8'), loader: 'text' }));
    },
  }],
});

let failures = 0;
let checks = 0;
const ok = (label, passed, shown) => { checks++; if (!passed) { failures++; console.log(`  FAIL ${label}${shown ? `\n       …${shown}…` : ''}`); } };
const near = (text, re) => { const m = re.exec(text); return m ? text.slice(Math.max(0, m.index - 70), m.index + 90).trim() : null; };

globalThis.document = { body: {} };
/** Each screen's text on one platform: before paid plans start, and on Free once they have. */
async function screens(platform) {
  globalThis.__platform = platform;
  const s = await import(`${pathToFileURL(join(tmp, 'screens.mjs')).href}?${platform}`);
  const on = live => { globalThis.__plan = { live, preview: null, entitlement: null, access: live ? 'free' : 'open', limits: {} }; };
  on(false);
  const before = { 'Import': s.importStart(), 'Export': s.exportPage(), 'Membership, before plans start': s.membership(), 'Plans, before they start': s.plans() };
  on(true);
  return { ...before, 'Membership, on Free': s.membership(), 'Plans': s.plans() };
}
const [ios, android, web] = [await screens('ios'), await screens('android'), await screens('web')];
rmSync(tmp, { recursive: true, force: true });

// ── An iPhone ──
for (const [name, text] of Object.entries(ios)) {
  ok(`iPhone, ${name}: drawn`, text.length > 200, text);
  ok(`iPhone, ${name}: names no other platform`, !/Android|Google Play/.test(text), near(text, /Android|Google Play/));
  ok(`iPhone, ${name}: offers no payments from other apps`, !/payments from your apps/i.test(text), near(text, /payments from your apps/i));
  ok(`iPhone, ${name}: the free month isn't 30 days`, !/30 days/.test(text), near(text, /30 days/));
}
ok('iPhone: Free lists what an iPhone does', /Typed entries and Cash/.test(ios.Plans) && /one bank account and Cash, with Pulse/.test(ios['Membership, on Free']), near(ios['Membership, on Free'], /Free, for ever/));
ok('iPhone: a month at ₹0', /New members get 1 month at ₹0/.test(ios.Plans) && /first month at ₹0/.test(ios['Membership, before plans start']), near(ios.Plans, /New members/));
// The buy button and its terms show once the store has answered, which doesn't happen here: they're read from the code.
const sheet = readFileSync(join(root, 'components', 'account', 'PlansSheet.tsx'), 'utf8');
ok("the buy button and its terms say the store's own free time", (sheet.match(/₹0 for \$\{trial\}, then|Start \$\{trial\} at ₹0/g) ?? []).length === 3 && !/\$\{trialDays\} days/.test(sheet), near(sheet, /\$\{trialDays\} days/));

// ── Android and the web, as before ──
ok('Android: payments from your apps, in Import and on Free', /Payments from your apps/.test(android.Import) && /Cash and payments from your apps/.test(android.Plans));
ok('Android: 30 days at ₹0', /New members get 30 days at ₹0/.test(android.Plans));
ok('the web app says that Import works in the Android app', /In the Android app/.test(web.Import));

// ── Export says what happens on this device ──
for (const [name, text] of [['iPhone', ios.Export], ['Android', android.Export]]) ok(`${name}: Export opens the share sheet`, /The share sheet opens, so you can pick where a file goes\./.test(text), near(text, /share sheet/));
ok('web: Export saves to your downloads', /Files save to your downloads\./.test(web.Export) && !/share sheet/.test(web.Export), near(web.Export, /downloads/));

console.log(failures ? `\n${failures} of ${checks} iPhone wording checks failed` : `\nAll ${checks} iPhone wording checks passed`);
process.exit(failures ? 1 : 0);
