#!/usr/bin/env node
/**
 * What the iPhone app says, how the plans sheet opens, and what the notice of
 * paid plans and the new terms say. Draws the screens whose words differ by
 * phone (Import's first step, Export, Membership, the plans, the notice, the
 * terms and About) as an iPhone, an Android phone and the web app show them,
 * and reads the text:
 *   - an iPhone screen never names Android: Apple's guideline 2.3.10 allows no
 *     other mobile platform in an app
 *   - it doesn't offer what an iPhone can't do: iPhones keep other apps'
 *     notifications private, so there are no payments from other apps
 *   - the App Store's free month is a calendar month, Google Play's 30 days
 *   - the plans sheet opens on monthly and on the cheapest plan, never on the
 *     dearest, and says what a year of each plan costs both ways; each plan
 *     and period has one price, from the start
 *   - the notice names the day, what stays free, what changes, the prices
 *     and how to take a copy of the records; new terms can be put off, and
 *     are accepted by a parent or guardian on a child's account
 *   - people who joined before paid plans are told until when Plus is free
 *     for them, before the day and after it, and are sold nothing meanwhile
 *   - the free month never comes without what it asks for, no price says GST
 *     is in it, and the web app doesn't say that paying there is coming
 *   - a plan can be cancelled from where its member is: a link to the store's
 *     own page on the web, and to Apple's on Android. An iPhone has no link
 *     to Google Play
 *   - a child's account is offered nothing to buy, nobody to share its money
 *     with, and no family of its own to start
 *   - Membership says what comes after the plan open now (a gift, a friend's
 *     month) or that it waits for the plan they pay for, and which store goes
 *     on charging them under a plan they were given; whoever buys a plan with
 *     a gift left is told that it waits
 *   - About says how to reach whoever makes the app (email, phone, office),
 *     who backs it and what that means
 *
 * A plan billed by Google Play is left out of the first rule: its member is
 * told so on an iPhone too, because that's where they cancel it.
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
  import SharedPage from ${at('components', 'shared', 'SharedPage.tsx')};
  import FamilyPage from ${at('components', 'family', 'FamilyPage.tsx')};
  import PlanLock from ${at('components', 'account', 'PlanLock.tsx')};
  import Profile from ${at('components', 'account', 'Profile.tsx')};
  import { NewTermsSheet, PlansNoticeSheet } from ${at('components', 'account', 'NoticeSheets.tsx')};
  import { membershipLine } from ${at('services', 'plan.ts')};
  const go = () => {};
  const read = el => renderToStaticMarkup(el).replace(/<span[^>]*material-symbols-outlined[^>]*>[^<]*<\\/span>/g, ' ').replace(/<[^>]+>/g, ' ')
    .replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/\\s+/g, ' ');
  export const importStart = () => read(<ChooseStatement m={{ format: null, importReceipts: [], formatAmount: String, chooseFormat: go }} onNavigate={go} />);
  export const exportPage = () => read(<ExportReports onNavigate={go} />);
  export const membership = () => read(<YourPlan onNavigate={go} />);
  const linksIn = el => [...renderToStaticMarkup(el).matchAll(/<a [^>]*?href="([^"]+)"[^>]*>(.*?)<\\/a>/gs)]
    .map(m => [m[2].replace(/<span[^>]*material-symbols-outlined[^>]*>[^<]*<\\/span>/g, '').replace(/<[^>]+>/g, '').replace(/&#x27;/g, "'").trim(), m[1].replace(/&amp;/g, '&')]);
  export const membershipLinks = () => linksIn(<YourPlan onNavigate={go} />);
  export const about = () => read(<Profile onNavigate={go} page="about" />);
  export const aboutLinks = () => linksIn(<Profile onNavigate={go} page="about" />).map(([, to]) => to);
  export const plans = () => read(<PlansSheet reason={null} />);
  export const notice = () => read(<PlansNoticeSheet onNavigate={go} />);
  export const terms = () => read(<NewTermsSheet />);
  export const shared = () => read(<SharedPage onNavigate={go} />);
  export const family = () => read(<FamilyPage onNavigate={go} />);
  export const lock = () => read(<PlanLock reason="trends" />);
  /** Membership's line in Account, for the plan and the notices as they stand. */
  export const line = () => membershipLine(globalThis.__plan, globalThis.__notices.startsOn);
  // What each group of choices has picked: the words of its checked radio.
  export const picked = reason => [...renderToStaticMarkup(<PlansSheet reason={reason} />).matchAll(/<button role="radio" aria-checked="true"[^>]*>(.*?)<\\/button>/gs)]
    .map(m => m[1].replace(/<ul.*$/s, '').replace(/<[^>]+>/g, ' ').replace(/\\s+/g, ' ').trim());
`);

// Stand-ins for what reaches the phone, the server or the member's wallet.
const anything = 'module.exports = new Proxy(function () {}, { get: (_t, name) => (name === "__esModule" ? undefined : () => undefined) });';
const stubs = {
  capacitor: `exports.Capacitor = { getPlatform: () => globalThis.__platform, isNativePlatform: () => globalThis.__platform !== 'web', isPluginAvailable: () => false };
    exports.registerPlugin = () => new Proxy({}, { get: () => async () => undefined });`,
  portal: 'exports.createPortal = children => children;',
  auth: "exports.useAuth = () => ({ user: { uid: 'member-1' } });",
  plan: "exports.usePlan = () => globalThis.__plan; exports.applyEntitlement = exports.setPreview = () => {}; exports.membershipLine = () => '';",
  notices: 'exports.useNotices = () => globalThis.__notices; exports.askTerms = () => false; exports.acceptTerms = exports.closeNotice = exports.showPlansNotice = () => {};',
  wallet: `exports.useWallet = () => new Proxy({ transactions: [], ledger: [], storedTransactions: [], accounts: {}, currency: 'INR', shownCurrency: 'INR', lastLoginTime: null }, {
    get: (t, name) => (name in t ? t[name] : typeof name === 'string' && /^(open|un|savings|daily)/.test(name) ? 0 : () => '') });`,
  shared: 'exports.useShared = () => ({ owned: [], seen: [], loaded: true, error: null, questions: {}, setViewing() {} }); exports.isLive = () => true;',
  profiles: 'exports.useProfiles = () => ({ profiles: [], active: null });',
  family: 'exports.useFamily = () => ({ family: null, members: {}, me: null, loaded: true, ready: true, isOwner: false, error: null });',
  // Drawing to text reads a store once; nothing subscribes.
  react: "module.exports = { ...require('react'), useSyncExternalStore: (_subscribe, get) => get() };",
  font: "module.exports = '';",
  signIn: 'exports.onAuthStateChanged = () => () => {};',
  // The bar at the top of Home, with the bell: not what's read here. Nor are Account's budgets and questions.
  bar: 'module.exports = () => null;',
  budgets: 'exports.useBudgetLines = () => [];',
  review: 'exports.useReviewSummary = () => ({});',
  anything,
};
const stand = [
  [/^react$/, 'react'], [/^@capacitor\/core$/, 'capacitor'], [/^react-dom$/, 'portal'], [/\/AuthContext$/, 'auth'], [/\/WalletContext$/, 'wallet'],
  [/\/SharedContext$/, 'shared'], [/\/ProfilesContext$/, 'profiles'], [/\/FamilyContext$/, 'family'], [/\/home\/HomeBar$/, 'bar'],
  [/\/vault\/useReports$/, 'budgets'], [/\/review\/useReviewSummary$/, 'review'],
  [/\/services\/plan$/, 'plan'], [/\/services\/notices$/, 'notices'],
  [/^firebase\/auth$/, 'signIn'], [/^(@capacitor|@capgo|@capawesome|@capacitor-firebase|firebase)\//, 'anything'], [/\/services\/firebase$|^\.\/firebase$/, 'anything'],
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
      // A saved statement's fonts: nothing here saves one.
      b.onResolve({ filter: /\.woff2\?inline$/ }, () => ({ path: 'font', namespace: 'stand-in' }));
      b.onLoad({ filter: /.*/, namespace: 'raw' }, a => ({ contents: readFileSync(a.path, 'utf8'), loader: 'text' }));
    },
  }],
});

let failures = 0;
let checks = 0;
const ok = (label, passed, shown) => { checks++; if (!passed) { failures++; console.log(`  FAIL ${label}${shown ? `\n       …${shown}…` : ''}`); } };
const near = (text, re) => { const m = re.exec(text); return m ? text.slice(Math.max(0, m.index - 70), m.index + 90).trim() : null; };

globalThis.document = { body: {} };
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
/** Each screen's text on one platform: before paid plans start, and on Free once they have. */
async function screens(platform) {
  globalThis.__platform = platform;
  const s = await import(`${pathToFileURL(join(tmp, 'screens.mjs')).href}?${platform}`);
  const on = live => { globalThis.__plan = { live, preview: null, entitlement: null, access: live ? 'free' : 'open', limits: {} }; };
  const say = notices => { globalThis.__notices = { startsOn: null, earlyUntil: null, mustAgree: false, termsVersion: null, plansStarted: false, child: false, open: null, ...notices }; };
  on(false);
  say({ startsOn: '2027-01-15', earlyUntil: '2027-04-15' });
  const told = { 'The notice': s.notice(), 'Membership, with the day set': s.membership(), 'Plans, with the day set': s.plans() };
  const lines = [s.line()];
  say({ startsOn: '2027-01-15' });
  Object.assign(told, { 'The notice, joined on the day': s.notice(), 'Membership, joined on the day': s.membership(), 'Plans, joined on the day': s.plans() });
  say({ mustAgree: true, termsVersion: '2027-01-15', plansStarted: true });
  const asked = { 'New terms': s.terms() };
  say({ mustAgree: true, termsVersion: '2027-05-13', child: true });
  asked["New terms, a child's account"] = s.terms();
  say({});
  const before = { ...told, ...asked, 'Import': s.importStart(), 'Export': s.exportPage(), 'About': s.about(), 'Membership, before plans start': s.membership(), 'Plans, before they start': s.plans() };
  on(true);
  const drawn = { ...before, 'Membership, on Free': s.membership(), 'Plans': s.plans() };
  // Paid plans have started, and this member joined before: Plus, given until 15 April.
  globalThis.__plan = { live: true, preview: null, entitlement: { plan: 'plus', cycle: null, source: 'early', state: 'active', expiresAt: '2027-04-15T18:29:59.000Z', trial: false, autoRenewing: false, memberSince: null, pendingChange: null, test: false }, access: 'plus', limits: {} };
  const pickedEarly = s.picked(null);
  lines.push(s.line());
  Object.assign(drawn, { 'Membership, joined before': s.membership(), 'Plans, joined before': s.plans() });
  const theirs = globalThis.__plan;
  globalThis.__plan = { ...theirs, entitlement: { ...theirs.entitlement, source: 'gift', expiresAt: '2028-04-15T10:00:00.000Z' } };
  Object.assign(drawn, { 'Membership, given Plus': s.membership(), 'Plans, given Plus': s.plans() });
  globalThis.__plan = { ...theirs, access: 'essential', entitlement: { ...theirs.entitlement, plan: 'essential', source: 'gift', expiresAt: '2028-04-15T10:00:00.000Z' } };
  const givenEssential = s.plans();
  globalThis.__plan = theirs;
  say({ mustAgree: true, termsVersion: '2027-01-15', plansStarted: true });
  drawn['New terms, joined before'] = s.terms();
  say({});
  on(true);
  lines.push(s.line());
  const grown = { shared: s.shared(), lock: s.lock() };
  say({ child: true });
  const child = { 'Plans': s.plans(), 'Membership': s.membership(), 'Shared': s.shared(), 'A lock': s.lock() };
  on(false);
  Object.assign(child, { 'Family': s.family() });
  say({});
  Object.assign(grown, { family: s.family() });
  on(true);
  const picked = s.picked(null), pickedForNetWorth = s.picked('net-worth');
  const store = platform === 'ios' ? 'apple' : 'play';
  globalThis.__plan = { live: true, preview: null, entitlement: { plan: 'essential', cycle: 'monthly', source: store, state: 'active', expiresAt: '2027-02-14T12:00:00.000Z', trial: true, autoRenewing: true, memberSince: null, pendingChange: null, test: false }, access: 'essential', limits: {} };
  const trial = s.membership();
  globalThis.__plan = { live: true, preview: null, entitlement: { plan: 'plus', cycle: 'yearly', source: store, state: 'active', expiresAt: null, trial: false, autoRenewing: true, memberSince: null, pendingChange: null, test: false }, access: 'plus', limits: {} };
  const pickedOnPlus = s.picked(null);
  // The same plan, billed by each store, and one that was given.
  const billed = globalThis.__plan;
  const links = Object.fromEntries(['play', 'apple', 'gift'].map(source => {
    globalThis.__plan = { ...billed, entitlement: { ...billed.entitlement, source } };
    return [source, s.membershipLinks()];
  }));
  // Gifts take turns, and wait for a plan they pay for (check-gifts.mjs has the rules; here, what's drawn).
  const nothing = { trial: false, autoRenewing: false, memberSince: null, pendingChange: null, test: false };
  const show = (access, entitlement) => { globalThis.__plan = { live: true, preview: null, access, limits: {}, entitlement: { cycle: null, state: 'active', next: [], billed: null, ...nothing, ...entitlement } }; return { text: s.membership(), links: s.membershipLinks(), plans: s.plans() }; };
  const monthly = { plan: 'essential', cycle: 'monthly', source: store, state: 'active', expiresAt: '2027-02-20T12:00:00.000Z', ...nothing, autoRenewing: true };
  const gifts = {
    waiting: show('essential', { ...monthly, next: [{ plan: 'plus', source: 'gift', months: 12, days: null, from: null, until: null }, { plan: 'essential', source: 'reward', months: null, days: 12, from: null, until: null }] }),
    following: show('plus', { plan: 'plus', source: 'gift', expiresAt: '2028-04-15T10:00:00.000Z', next: [
      { plan: 'plus', source: 'reward', months: 1, days: null, from: '2028-04-15T10:00:00.000Z', until: '2028-05-15T10:00:00.000Z' },
      { plan: 'essential', source: 'gift', months: 12, days: null, from: '2028-05-15T10:00:00.000Z', until: '2029-05-15T10:00:00.000Z' }] }),
    billedToo: show('plus', { plan: 'plus', source: 'early', expiresAt: '2027-04-15T18:29:59.000Z', billed: monthly }),
    cancelledToo: show('plus', { plan: 'plus', source: 'early', expiresAt: '2027-04-15T18:29:59.000Z', billed: { ...monthly, state: 'canceled', autoRenewing: false } }),
    earlyThen: show('plus', { plan: 'plus', source: 'early', expiresAt: '2027-04-15T18:29:59.000Z', next: [{ plan: 'essential', source: 'gift', months: 12, days: null, from: '2027-04-15T18:29:59.000Z', until: '2028-04-15T18:29:59.000Z' }] }),
    essentialGift: show('essential', { plan: 'essential', source: 'gift', expiresAt: '2028-04-15T10:00:00.000Z' }),
    twoStores: show('plus', { ...monthly, plan: 'plus', source: store === 'apple' ? 'apple' : 'play', billed: { ...monthly, source: store === 'apple' ? 'play' : 'apple' } }),
    none: show('free', { plan: null, source: null, state: 'expired', expiresAt: null }),
  };
  const aboutLinks = s.aboutLinks();
  return Object.defineProperties(drawn, Object.fromEntries(Object.entries({ picked, pickedForNetWorth, pickedOnPlus, pickedEarly, lines, trial, givenEssential, grown, child, links, gifts, aboutLinks }).map(([k, value]) => [k, { value }])));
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
// The terms themselves are planRules.ts startTerms (scripts/check-plans.mjs).
const sheet = readFileSync(join(root, 'components', 'account', 'PlansSheet.tsx'), 'utf8');
ok("the buy button and its terms say the store's own free time", /Start \$\{trial\} at ₹0/.test(sheet) && /startTerms\(\{[^}]*\btrial\b/.test(sheet) && !/\$\{trialDays\} days/.test(sheet), near(sheet, /\$\{trialDays\} days/));

for (const [name, s] of [['iPhone', ios], ['Android', android]]) {
  ok(`${name}: until the store has answered, nothing is said about when they'd be charged`, /Loading prices from/.test(s.Plans) && !/charged now|First charge/.test(s.Plans), near(s.Plans, /charged now|First charge/));
}

// ── How the plans sheet opens ──
for (const [name, s] of [['iPhone', ios], ['Android', android], ['web', web]]) {
  ok(`${name}: with no plan, it opens on monthly and on Essential`, s.picked[0] === 'Monthly' && /^Essential ₹69 a month/.test(s.picked[1] ?? ''), JSON.stringify(s.picked));
  ok(`${name}: a lock opens the cheapest plan that has what it locks, by the month`, s.pickedForNetWorth[0] === 'Monthly' && /^Plus ₹89 a month/.test(s.pickedForNetWorth[1] ?? ''), JSON.stringify(s.pickedForNetWorth));
  ok(`${name}: a member's own plan and period stay chosen`, /^Yearly/.test(s.pickedOnPlus[0]) && /^Plus Your plan ₹999 a year/.test(s.pickedOnPlus[1] ?? ''), JSON.stringify(s.pickedOnPlus));
  ok(`${name}: Essential is ₹69 a month, one price from the start, wherever it's named`, /Essential · ₹69 a month/.test(s.grown.lock) && /Essential at ₹69 a month and Plus at ₹89/.test(s['Membership, with the day set']) && ![s.Plans, s.grown.lock, s['Membership, with the day set'], s['The notice'], s.trial].some(t => /₹49\b|₹79\b|₹899\b|first 12|after 12 months|from ₹/.test(t)), near(s.grown.lock, /₹\d/) ?? near(s['Membership, with the day set'], /Essential/));
  ok(`${name}: in the free month, Membership says what comes after it`, /Then (Google Play|the App Store) charges ₹69 a month unless you cancel/.test(s.trial), near(s.trial, /Free month/));
  ok(`${name}: each plan says what a year costs, paid monthly and paid yearly`, /A year costs ₹828 paid monthly, or ₹699 paid yearly\./.test(s.Plans) && /A year costs ₹1,068 paid monthly, or ₹999 paid yearly\./.test(s.Plans), near(s.Plans, /A year costs/) ?? s.Plans.slice(0, 300));
}

// ── Android and the web, as before ──
ok('Android: payments from your apps, in Import and on Free', /Payments from your apps/.test(android.Import) && /Cash and payments from your apps/.test(android.Plans));
ok('Android: 30 days at ₹0', /New members get 30 days at ₹0/.test(android.Plans));

// ── Before a plan is chosen, and after ──
for (const [name, s] of [['iPhone', ios], ['Android', android], ['web', web]]) {
  const offer = /(₹0[^.]*(1 month|30 days)|(1 month|30 days|first (month|30 days))[^.]*₹0)[^.]*\./g;
  const bare = Object.entries(s).flatMap(([screen, text]) => (text.match(offer) ?? []).filter(line => !/payment details/.test(line)).map(line => `${screen}: ${line}`));
  ok(`${name}: the free month never comes without what it asks for`, bare.length === 0 && /payment details/.test(s.Plans), bare.join('\n       '));
  ok(`${name}: no price says GST is in it`, !Object.values(s).some(t => /GST/.test(t)), near(s['The notice'], /GST/));
}
ok("the web app says where plans are bought, and doesn't promise paying there", /Plans are bought in the Android and iPhone apps, and work here too\./.test(web.Plans) && !/opens soon|Paying here/.test(web.Plans), near(web.Plans, /Paying here|Plans are bought/));
const GOOGLE = ['Manage in Google Play', 'https://play.google.com/store/account/subscriptions?sku=plus&package=com.wallette.app'];
const APPLE = ["Manage on Apple's site", 'https://account.apple.com/account/manage/section/subscriptions'];
ok('web: a plan is cancelled on its own store\'s page, one tap away', JSON.stringify([web.links.play, web.links.apple]) === JSON.stringify([[GOOGLE], [APPLE]]), JSON.stringify(web.links));
ok('Android: a plan the App Store bills, on Apple\'s page; Google Play\'s opens from its own button', JSON.stringify([android.links.play, android.links.apple]) === JSON.stringify([[], [APPLE]]), JSON.stringify(android.links));
ok('iPhone: no link to Google Play, whoever bills the plan', JSON.stringify([ios.links.play, ios.links.apple]) === '[[],[]]', JSON.stringify(ios.links));
ok('a gift has nothing to cancel', [ios, android, web].every(s => s.links.gift.length === 0), JSON.stringify(web.links.gift));
ok('the web app says that Import works in the Android app', /In the Android app/.test(web.Import));

// ── The notice of paid plans, and new terms ──
for (const [name, s] of [['iPhone', ios], ['Android', android], ['web', web]]) {
  const n = s['The notice'], m = s['Membership, with the day set'], p = s['Plans, with the day set'], t = s['New terms'], c = s["New terms, a child's account"];
  ok(`${name}: the notice names the day`, /Paid plans start on 15 January 2027/.test(n), n.slice(0, 120));
  ok(`${name}: …what stays free, with its limits`, /What stays free/.test(n) && /One bank account, with the balance check/.test(n) && /3 category limits/.test(n) && /Pulse for the last 3 months/.test(n), near(n, /What stays free/));
  ok(`${name}: …what changes`, /stay saved and readable/.test(n) && /Adding to them needs a paid plan/.test(n) && /need Essential/.test(n) && /need Plus/.test(n), near(n, /What changes/));
  ok(`${name}: …the prices`, /Essential ₹69 a month, or ₹699 a year\./.test(n) && /Plus ₹89 a month, or ₹999 a year\./.test(n), near(n, /₹69/));
  ok(`${name}: …that nobody is charged without choosing a plan, and nothing is deleted`, /Nobody is charged unless they choose a plan/.test(n) && /Nothing you've added is deleted/.test(n), near(n, /charged/));
  ok(`${name}: …and how to take a copy`, /Export my records/.test(n));
  ok(`${name}: Membership and the plans name the day too`, /Everything is open until 15 January/.test(m) && /Paid plans start on 15 January 2027/.test(p) && !/open soon/.test(p), near(p, /Paid plans/));
  ok(`${name}: new terms: the day, both documents, and a way to put them off`, /updated on 15 January 2027/.test(t) && /Terms of Use/.test(t) && /Privacy Policy/.test(t) && /Not now/.test(t) && /still see, export and delete everything/.test(t), t.slice(0, 200));
  ok(`${name}: …with what paid plans change, only when they came since`, /Paid plans have started/.test(t) && !/Paid plans have started/.test(c), near(c, /Paid plans/));
  ok(`${name}: …a member agrees for themselves, a parent or lawful guardian for a child`, /I agree to the Terms of Use/.test(t) && !/guardian/.test(t) && /parent or lawful guardian/.test(c), near(c, /guardian/) ?? c.slice(0, 200));
}
ok('iPhone: the first month at ₹0', /The first month on either is ₹0/.test(ios['The notice']), near(ios['The notice'], /₹0/));
ok('Android: the first 30 days at ₹0', /The first 30 days on either are ₹0/.test(android['The notice']), near(android['The notice'], /₹0/));

// ── Plus at ₹0 for people who joined before paid plans ──
for (const [name, s] of [['iPhone', ios], ['Android', android], ['web', web]]) {
  const n = s['The notice'], late = s['The notice, joined on the day'];
  ok(`${name}: the notice says until when Plus is free for them, that it asks for nothing and doesn't renew`, /Plus is free for you until 15 April 2027/.test(n) && /no payment details/.test(n) && /doesn't renew/.test(n), n.slice(0, 330));
  ok(`${name}: …and that Free's limits come after that, not on the day`, /What changes after 15 April, on Free/.test(n) && !/What changes that day/.test(n), near(n, /What changes/));
  ok(`${name}: someone who joined on the day isn't promised it`, !/April/.test(late) && /What changes that day, on Free/.test(late) && !/April/.test(s['Membership, joined on the day'] + s['Plans, joined on the day']), near(late, /April/) ?? near(late, /What changes/));
  ok(`${name}: Membership and the plans say it before the day too`, [s['Membership, with the day set'], s['Plans, with the day set']].every(t => /Then Plus is free for you until 15 April 2027/.test(t)), near(s['Plans, with the day set'], /Until then/));
  const m = s['Membership, joined before'], p = s['Plans, joined before'], t = s['New terms, joined before'];
  ok(`${name}: once they've started, Membership says until when, and what comes after`, /Plus is free for you until 15 April 2027/.test(m) && /Nothing is charged and it doesn't renew/.test(m) && /After that you're on Free unless you choose a plan/.test(m) && !/Change plan|Cancel any time/.test(m), near(m, /Plus is free|Early-member/i) ?? m.slice(0, 300));
  ok(`${name}: the plans sheet sells them nothing meanwhile, and says so`, /Plus is free for you until 15 April 2027/.test(p) && /nothing to buy/.test(p) && !/Loading prices|Restore purchases|Plans are bought in/.test(p), near(p, /Plus is free/) ?? p.slice(-400));
  ok(`${name}: …nor someone given Plus as a gift, without saying they joined early`, /Plus is free for you until 15 April 2028, so there's nothing to buy yet/.test(s['Plans, given Plus']) && !/Loading prices|Restore purchases|Plans are bought in/.test(s['Plans, given Plus']) && /A gift, until 15 Apr 2028/.test(s['Membership, given Plus']) && !/Change plan/.test(s['Membership, given Plus']), near(s['Plans, given Plus'], /nothing to buy|Loading prices|Plans are bought in/) ?? near(s['Membership, given Plus'], /A gift/));
  ok(`${name}: someone given Essential can still choose Plus`, !/nothing to buy/.test(s.givenEssential) && /Loading prices|Plans are bought in/.test(s.givenEssential), s.givenEssential.slice(-400));
  ok(`${name}: …and marks Plus as their plan, not Free`, /^Plus Your plan/.test(s.pickedEarly[1] ?? '') && !/Free Your plan/.test(p), JSON.stringify(s.pickedEarly));
  ok(`${name}: Membership's line in Account: until the day, then until when Plus is free, then Free`, s.lines.join(' | ') === 'Everything is open until 15 January | Plus, free until 15 April | Free · Essential ₹69 a month', s.lines.join(' | '));
  ok(`${name}: the new terms remind them`, /Plus is free for you until 15 April 2027/.test(t) && !/April/.test(s['New terms']), near(t, /Paid plans have started/));
}

// ── What comes after the plan open now, and what a store charges meanwhile ──
for (const [name, s, Store] of [['iPhone', ios, 'The App Store'], ['Android', android, 'Google Play'], ['web', web, 'Google Play']]) {
  const g = s.gifts, bought = name !== 'web';
  ok(`${name}: a gift that waits for the plan they pay for: Membership lists it, and what comes after it`, /What comes next/.test(g.waiting.text) && /Plus for a year Your gift\. It starts when the plan you pay for ends\./.test(g.waiting.text) && /The rest of your Essential, 12 days From a friend's invite\. It goes on after that\./.test(g.waiting.text) && /Renews on 20 Feb 2027/.test(g.waiting.text), near(g.waiting.text, /What comes next|Renews on/));
  ok(`${name}: what follows a gift, with its days`, /A gift, until 15 Apr 2028/.test(g.following.text) && /Plus for a month From a friend's invite: 15 Apr 2028 to 15 May 2028\. Essential for a year Your gift: 15 May 2028 to 15 May 2029\./.test(g.following.text), near(g.following.text, /What comes next/));
  ok(`${name}: …and nothing to buy until the last day of Plus`, /Plus is free for you until 15 May 2028, so there's nothing to buy yet\./.test(g.following.plans), near(g.following.plans, /Plus is free/));
  ok(`${name}: Plus for joining early, with a plan still billed under it: who charges, for what, and when next`, g.billedToo.text.includes(`${Store} goes on charging you for Essential meanwhile: next on 20 Feb 2027.`) && !/Nothing is charged|After that you're on Free/.test(g.billedToo.text) && /Cancel any time/.test(g.billedToo.text), near(g.billedToo.text, /Plus is free/));
  ok(`${name}: …cancelled: until when it runs, and that it won't renew`, g.cancelledToo.text.includes(`The Essential that ${Store[0].toLowerCase() === 't' ? Store.replace('The', 'the') : Store} billed you for ends on 20 Feb 2027 and won't renew.`) && !/goes on charging/.test(g.cancelledToo.text), near(g.cancelledToo.text, /Plus is free/));
  ok(`${name}: …with a gift after it: not "after that you're on Free"`, /Nothing is charged and it doesn't renew\./.test(g.earlyThen.text) && !/After that you're on Free/.test(g.earlyThen.text) && /Essential for a year Your gift: 15 Apr 2027 to 15 Apr 2028\./.test(g.earlyThen.text), near(g.earlyThen.text, /Plus is free/));
  ok(`${name}: choosing a plan with a gift left: it waits, and none of it is lost`, /What you were given waits while you pay for a plan, and goes on when that ends\. None of it is lost\./.test(g.essentialGift.plans) === bought && !/What you were given/.test(g.none.plans + g.waiting.plans), near(g.essentialGift.plans, /What you were given/) ?? g.essentialGift.plans.slice(-300));
  ok(`${name}: nothing to come: nothing said`, !/What comes next|goes on charging/.test(g.none.text + g.essentialGift.text));
}
for (const [name, s, Other] of [['iPhone', ios, 'Google Play'], ['Android', android, 'The App Store'], ['web', web, 'The App Store']]) {
  ok(`${name}: a plan in each store at once: told that the other one charges too, and that one is enough`, s.gifts.twoStores.text.includes(`${Other} is charging you for Essential as well: next on 20 Feb 2027. One plan is enough, so cancel the other where it's billed.`), near(s.gifts.twoStores.text, /as well|Renews on/));
}
ok('…with the way to each: this phone\'s own store by its button, the other by its page', JSON.stringify([android.gifts.twoStores.links.map(([t]) => t), web.gifts.twoStores.links.map(([t]) => t), ios.gifts.twoStores.links]) === JSON.stringify([["Manage on Apple's site"], ['Manage in Google Play', "Manage on Apple's site"], []]), JSON.stringify([android.gifts.twoStores.links, web.gifts.twoStores.links, ios.gifts.twoStores.links]));
ok('web: the plan under one that was given is cancelled on its store\'s page too', JSON.stringify(web.gifts.billedToo.links) === JSON.stringify([['Manage in Google Play', 'https://play.google.com/store/account/subscriptions?sku=essential&package=com.wallette.app']]), JSON.stringify(web.gifts.billedToo.links));
// Google Play is named on an iPhone only to a member it bills.
ok('iPhone: none of it names another platform', !Object.entries(ios.gifts).some(([k, g]) => k !== 'twoStores' && /Android|Google Play/.test(g.text + g.plans)), near(Object.values(ios.gifts).map(g => g.text + g.plans).join(' '), /Android|Google Play/));

// ── A child's account ──
for (const [name, { grown, child }] of [['iPhone', ios], ['Android', android], ['web', web]]) {
  ok(`${name}: a child sees the plans, and can't buy one`, /A plan can't be bought from a child's account/.test(child.Plans) && !/Restore purchases|Choose Essential|Loading prices|Start 30 days/.test(child.Plans), child.Plans.slice(-420));
  ok(`${name}: …nor is asked to, in Membership or at a lock`, !/See Essential and Plus|Invite a friend/.test(child.Membership) && !/See Essential/.test(child['A lock']) && /See Essential/.test(grown.lock), near(child.Membership, /See Essential|Invite a friend/) ?? child['A lock']);
  ok(`${name}: a child can't show their money through Shared, and still sees what's shared with them`, /A child's account can't show its entries/.test(child.Shared) && !/Share with someone/.test(child.Shared) && /Shared with you/.test(child.Shared) && /Share with someone/.test(grown.shared), child.Shared.slice(-300));
  ok(`${name}: nor start a family; their parent or guardian sends a link`, /parent or guardian can send you a link/.test(child.Family) && !/Start a family/.test(child.Family) && /Start a family/.test(grown.family), child.Family.slice(0, 500));
}

// ── About: who makes it, and how to reach them (the words are the website's: scripts/check-who-we-are.mjs) ──
const OFFICE = 'B/201, Hemu Classic Premises CS Ltd, 67, S V Road, Opp. New Era Cinema, Malad (West), Mumbai, Maharashtra 400064, India';
const SERNET = "SERNET Financial Services Private Limited publishes Wall·ette's iPhone app. It doesn't advise on, approve or guarantee anything in it.";
for (const [name, s] of [['iPhone', ios], ['Android', android], ['web', web]]) {
  const lacks = ['akshatbvora@gmail.com', '+91 88504 90510', 'Monday to Friday, 10:00 to 18:00 IST', OFFICE].filter(part => !s.About.includes(part));
  ok(`${name}: About gives the email address, the phone number with its hours, and the office`, lacks.length === 0, `lacks ${lacks.join(' | ')}`);
  ok(`${name}: …to tap, not only to read`, ['mailto:akshatbvora@gmail.com', 'tel:+918850490510'].every(to => s.aboutLinks.includes(to)), JSON.stringify(s.aboutLinks));
  ok(`${name}: …and says who makes it, who backs it, and what that means`, s.About.includes(`Made by Akshat Vora in Mumbai. Backed by SERNET. ${SERNET}`), near(s.About, /Made by|SERNET/) ?? s.About.slice(-200));
}

// ── Export says what happens on this device ──
for (const [name, text] of [['iPhone', ios.Export], ['Android', android.Export]]) ok(`${name}: Export opens the share sheet`, /The share sheet opens, so you can pick where a file goes\./.test(text), near(text, /share sheet/));
ok('web: Export saves to your downloads', /Files save to your downloads\./.test(web.Export) && !/share sheet/.test(web.Export), near(web.Export, /downloads/));

console.log(failures ? `\n${failures} of ${checks} iPhone wording checks failed` : `\nAll ${checks} iPhone wording checks passed`);
process.exit(failures ? 1 : 0);
