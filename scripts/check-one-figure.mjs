#!/usr/bin/env node
/**
 * One figure for what's left this month (26 Dec 2026). Until then Home and
 * its page worked it out one way and Vault › Budget and the printed Budget
 * Report another, so the same wallet could have ₹5,497 left in one and be
 * ₹3,087 over in the other. This books a made-up wallet with the real ledger,
 * draws all four from it (the real screens, the real print) and checks that:
 *   - each says the same figure, the one worked out by hand here
 *   - the lines of each add up to its figure, and Money in and Spent are
 *     Cash flow's
 *   - an earlier month's "Left at month end" is the same on screen and paper,
 *     with no bills to come
 *   - counted from pay day, Budget shows Home's figure and its period
 *   - with nothing in yet, neither gives a figure
 *
 * Usage: node scripts/check-one-figure.mjs
 */
import { build } from 'esbuild'; // installed with Vite
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

process.env.TZ = 'Asia/Kolkata';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'wallette-one-figure-'));
const at = (...path) => JSON.stringify(join(root, ...path));

writeFileSync(join(tmp, 'entry.tsx'), `
  import React from 'react';
  import { renderToStaticMarkup } from 'react-dom/server';
  import LeftToSpendCard from ${at('components', 'home', 'LeftToSpendCard.tsx')};
  import LeftToSpendPage from ${at('components', 'home', 'LeftToSpend.tsx')};
  import Budget from ${at('components', 'vault', 'Budget.tsx')};
  export { pickVaultMonth } from ${at('components', 'vault', 'vaultMonth.ts')};
  export { bookWallet } from ${at('services', 'ledger', 'wallet.ts')};
  export { countWallet } from ${at('services', 'ledger', 'counting.ts')};
  export { cashFlow } from ${at('services', 'ledger', 'reports.ts')};
  export { liveLinks, withHub } from ${at('services', 'hubLedger.ts')};
  export { accountKey, cardKey } from ${at('services', 'accounts.ts')};
  export { cardPaymentPairs, ownTransferPairs } from ${at('services', 'ownTransfers.ts')};
  const go = () => {};
  const words = html => html.replace(/<style[^>]*>.*?<\\/style>/gs, ' ').replace(/<span[^>]*material-symbols-outlined[^>]*>[^<]*<\\/span>/g, ' ').replace(/<[^>]+>/g, ' ')
    .replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/\\s+/g, ' ').trim();
  export const home = () => words(renderToStaticMarkup(<LeftToSpendCard onNavigate={go} />));
  const pageHtml = () => renderToStaticMarkup(<LeftToSpendPage onNavigate={go} />);
  export const page = () => words(pageHtml());
  /** The page's lines: [words, amount] in rupees, signed. */
  export const lines = () => [...pageHtml().matchAll(/<dt[^>]*>(.*?)<\\/dt><dd[^>]*>(.*?)<\\/dd>/gs)].map(m => [words(m[1]), words(m[2])]);
  export const budget = () => words(renderToStaticMarkup(<Budget onNavigate={go} />));
  /** The printed Budget Report, as its button makes it. */
  export const paper = () => { renderToStaticMarkup(<Budget onNavigate={go} />); globalThis.__printed = ''; globalThis.__print?.(); return words(globalThis.__printed); };
`);

const anything = 'module.exports = new Proxy(function () {}, { get: (_t, name) => (name === "__esModule" ? undefined : () => undefined) });';
const stubs = {
  capacitor: `exports.Capacitor = { getPlatform: () => 'web', isNativePlatform: () => false, isPluginAvailable: () => false };
    exports.registerPlugin = () => new Proxy({}, { get: () => async () => undefined });`,
  portal: 'exports.createPortal = children => children;',
  plan: "exports.usePlan = () => ({ live: false, access: 'open' });",
  wallet: 'exports.useWallet = () => globalThis.__wallet;',
  profiles: 'exports.useProfiles = () => ({ profiles: [], activeProfile: null });',
  scope: "exports.useScopeStatements = () => null; exports.useVaultScope = () => ({ kind: 'personal' }); exports.scopeEntries = () => []; exports.setVaultScope = () => {};",
  tabs: 'exports.VaultHeader = exports.VaultScopeSwitch = () => null;',
  react: "module.exports = { ...require('react'), useSyncExternalStore: (_subscribe, get) => get() };",
  // The real pieces and the real print, but the button hands its maker over and the page is kept.
  parts: `export * from ${at('components', 'vault', 'parts.tsx')}; export const PrintButton = ({ make }) => { globalThis.__print = make; return null; };`,
  print: `export * from ${at('components', 'vault', 'printStatement.ts')}; export const printStatement = async html => { globalThis.__printed = html; return ''; };`,
  anything,
};
const stand = [
  [/^react$/, 'react'], [/^@capacitor\/core$/, 'capacitor'], [/^react-dom$/, 'portal'], [/\/WalletContext$/, 'wallet'], [/\/ProfilesContext$/, 'profiles'],
  [/\/vaultScope$/, 'scope'], [/\/VaultTabs$/, 'tabs'], [/\/parts$/, 'parts'], [/\/printStatement$/, 'print'], [/\/services\/plan$/, 'plan'],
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
      b.onResolve({ filter: /\.woff2\?inline$/ }, () => ({ path: 'anything', namespace: 'stand-in' }));
      b.onLoad({ filter: /.*/, namespace: 'raw' }, a => ({ contents: readFileSync(a.path, 'utf8'), loader: 'text' }));
    },
  }],
});

let failures = 0, checks = 0;
const eq = (label, actual, expected) => {
  checks++;
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a !== e) { failures++; console.log(`  FAIL ${label}:\n       got      ${a}\n       expected ${e}`); }
};

// Monday 23 November 2026, 6 in the evening, wherever this runs.
const RealDate = Date;
const NOW = new RealDate(2026, 10, 23, 18, 0).getTime();
globalThis.Date = class extends RealDate { constructor(...a) { super(...(a.length ? a : [NOW])); } static now() { return NOW; } };
globalThis.document = { body: {}, documentElement: {} };
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
const S = await import(pathToFileURL(join(tmp, 'screens.mjs')).href);
rmSync(tmp, { recursive: true, force: true });

// ── The wallet: a bank, a card with its statement, a lender, friends, a plan ──
const BANK = S.accountKey('HDFC Bank', '1234'), CARD = S.cardKey('ICICI Bank', '9012');
const anchors = {
  [BANK]: { bank: 'HDFC Bank', last4: '1234', opening: 40000, asOf: '2026-08-01' },
  [CARD]: { bank: 'ICICI Bank', last4: '9012', opening: 0, asOf: '2026-08-01' },
};
let n = 0;
const out = (date, amount, category, merchant, extra = {}) => ({ id: `e${++n}`, amount, type: 'EXPENSE', category, date, merchant, account: BANK, ...extra });
const inn = (date, amount, category, merchant, extra = {}) => ({ ...out(date, amount, category, merchant, extra), type: 'INCOME' });
const months = (days, make) => days.map(make);
const entries = [
  // Pay on the 1st, ₹1,20,000 in the bank after ₹10,000 of tax deducted this month.
  ...months(['2026-09-01', '2026-10-01', '2026-11-01'], d => inn(d, 120000, 'Salary', 'NEFT/NORTHWIND LABS PVT LTD', { ...(d === '2026-11-01' ? { parts: { tds: 10000 } } : {}) })),
  ...months(['2026-09-03', '2026-10-03', '2026-11-03'], d => out(d, 22000, 'Rent', 'IMPS/P2A/1/SUNRISE HOMES')),
  // Still to come this month: a subscription on the 25th, support for family on the 26th, a fund on the 27th.
  ...months(['2026-08-25', '2026-09-25', '2026-10-25'], d => out(d, 649, 'Streaming', 'UPI/DR/6/NETFLIX COM/ICIC')),
  ...months(['2026-08-26', '2026-09-26', '2026-10-26'], d => out(d, 15000, 'Transfer Out', 'IMPS/P2A/2/SAMPLE MOTHER', { field: 'OUT-043' })),
  ...months(['2026-08-27', '2026-09-27', '2026-10-27'], d => out(d, 2000, 'Investment', 'NACH/DR/MF SIP/SMALLCAP FUND')),
  // Paid already: a fund on the 10th, a lender's EMI on the 7th (interest and principal not split yet).
  ...months(['2026-09-10', '2026-10-10', '2026-11-10'], d => out(d, 5000, 'Investment', 'NACH/DR/MF SIP/BLUECHIP FUND')),
  ...months(['2026-09-07', '2026-10-07', '2026-11-07'], d => out(d, 9000, 'Loan & EMI', 'NACH/SAMPLE LENDER/EMI')),
  // Borrowed: in the bank, but not pay.
  inn('2026-11-06', 50000, 'Transfer In', 'NEFT/CR/OTHER LENDER/LOAN DISB', { field: 'IN-036' }),
  out('2026-11-10', 6000, 'Groceries', 'UPI/DR/1/FRESHMART'),
  // The card: this month's swipe counts on its day; the bill is last month's swipe, counted then.
  out('2026-10-18', 4000, 'Shopping', 'CROMA', { account: CARD }),
  out('2026-11-12', 3200, 'Shopping', 'DECATHLON', { account: CARD }),
  out('2026-11-15', 4000, 'Credit Card', 'BILLPAY ICICI CARD XX9012'),
  inn('2026-11-16', 4000, 'Credit Card', 'PAYMENT RECEIVED THANK YOU', { account: CARD }),
  // Cash taken out each month before Cash is counted: spent the day it's taken, and not a bill.
  ...months(['2026-08-24', '2026-09-24', '2026-10-24'], d => out(d, 3000, 'Cash Withdrawal', 'ATW/NFS/MG ROAD')),
  // Nobody has said what these were.
  out('2026-11-14', 1800, 'Transfer Out', 'UPI/DR/1/ASHA RAO/SBIN/asha@okaxis'),
  inn('2026-11-16', 2000, 'Transfer In', 'UPI/CR/2/MEERA NAIR/SBIN/meera@okaxis'),
  // Dinner for three: ₹1,600 of it yours.
  out('2026-11-21', 4800, 'Dining', 'BEACH SHACK', { id: 'dinner', hub: { group: 'g', item: 'dinner', kind: 'expense', share: 1600 } }),
];
/** Your share of what a friend paid: spending, though nothing has left your account. */
const owed = [{ id: 'hub:g:scooter', amount: 800, type: 'EXPENSE', category: 'Transport', date: '2026-11-22', merchant: 'Scooter rental', hub: { group: 'g', item: 'scooter', kind: 'expense' }, hubPart: 'owed' }];
const rules = [{ id: 'r1', match: 'sample lender', kind: 'loan', out: 'OUT-071' }];
const plan = {
  lines: {
    'group:Food & Everyday Living': { limit: 12000 }, 'group:Housing & Utilities': { limit: 22000, fixed: true },
    'line:OUT-043': { limit: 15000, fixed: true }, 'group:Household Staff': { limit: 6000, fixed: true },
  },
  fields: {},
};
const inr = v => `${v < 0 ? '−' : ''}₹${Math.abs(Math.round(v)).toLocaleString('en-IN')}`;

/** What the screens read (context/WalletContext.tsx), from the real books. */
function walletOf(list, { shares = owed, savingsGoal = 20000, payDay = null, budgetPlan = plan } = {}) {
  const views = new Map();
  const linked = S.liveLinks(list, views, 'me');
  const ownPairs = new Map([...S.ownTransferPairs(list, anchors), ...S.cardPaymentPairs(list, anchors)]);
  const book = S.bookWallet({ entries: linked.entries, anchors, rules, ownPairs, splitz: { shares: linked.shares, owed: shares }, today: '2026-11-23', cardBills: 'clearing' });
  const counting = S.countWallet(book, linked.entries, shares);
  const known = {
    transactions: counting.shown, storedTransactions: list, ledger: S.withHub(counting.shown, views, 'me'), counted: counting.counted, flowOf: counting.flowOf,
    book, bookingOf: t => book.entries.get(t.id), budgetPlan, savingsGoal, payDay, dailyLimit: 0, accounts: anchors, importReceipts: [], monthMarks: [], statementsReach: new Map(),
    shownCurrency: 'INR', shownRate: 1, currency: 'INR', profileName: 'Sample', formatWhole: inr, formatAmount: inr,
  };
  return new Proxy(known, { get: (t, name) => (name in t ? t[name] : () => undefined) });
}

const rupeesIn = text => Number(text.replace(/[^0-9]/g, '')) * (/[−-]/.test(text) ? -1 : 1);
const figure = (text, re) => { const m = re.exec(text); return m ? m[1] : `not found in: ${text.slice(0, 400)}`; };
const homeFigure = () => figure(S.home(), /Left to spend · [^₹]*?(₹[\d,]+(?: over)?)/);
const pageFigure = () => figure(S.page(), /to spend .*?(₹[\d,]+(?: over)?)/);
const LEFT = '(?:Left to spend (?:this month|until [^₹−]*?)|Left at month end)';
const budgetFigure = () => figure(S.budget(), new RegExp(`${LEFT} (−?₹[\\d,]+(?: over)?)`));
const paperFigure = () => figure(S.paper(), new RegExp(`${LEFT}: (−?₹[\\d,]+(?: over)?)`));
/** What the figure says it's made of, in Budget and on paper: the words after it, up to its note. */
const madeOf = (text, colon) => figure(text, new RegExp(`${LEFT}${colon} −?₹[\\d,]+(?: over)? (.*?)\\. An estimate from entries`));
/** "Money in ₹10 + x ₹2 − y ₹3": 9. */
const addsUp = words => [...words.matchAll(/(^Money in|[+−] )[^₹]*?₹([\d,]+)/g)].reduce((s, m) => s + (m[1].startsWith('−') ? -1 : 1) * Number(m[2].replace(/,/g, '')), 0);

// ── This month: worked out by hand ───────────────────────────────────────────
globalThis.__wallet = walletOf(entries);
S.pickVaultMonth('2026-11');
const cf = S.cashFlow(globalThis.__wallet.book, '2026-11-01', '2026-11-23');
const moneyIn = 130000; // the pay before tax
const spent = 22000 + 6000 + 3200 + 1600 + 800; // rent, food, the card on its day, your share of dinner and of the scooter
const moved = 10000 + 5000 + 9000 + (3200 - 800) + 1800; // tax, the fund, the EMI, what friends owe you (less what you owe them), unsorted
const bills = 649 + 15000 + 2000 + 6000; // the subscription, family, the fund, and the staff's fixed line nobody has paid yet
const goal = 20000 - 5000 - 2000; // less what's invested and what's about to be
const left = moneyIn + 2000 - spent - moved - bills - goal;
eq('by hand: what these come to', left, 33551);
eq('Cash flow says the same Money in and Spending', [cf.moneyIn.total, cf.spending.total], [moneyIn, spent]);
eq('Home', homeFigure(), inr(left));
eq('the page', pageFigure(), inr(left));
eq('Vault › Budget', budgetFigure(), inr(left));
eq('the printed Budget Report', paperFigure(), inr(left));
{
  const list = S.lines();
  const amounts = list.map(([, a]) => rupeesIn(a));
  eq('the page: its lines add up to its figure', amounts.slice(0, -1).reduce((s, v) => s + v, 0), amounts[amounts.length - 1]);
  eq('the page: the lines', list.map(([w, a]) => `${w.split(/[.₹]| Sort now/)[0].trim()} ${a}`), [
    `Money in this month +${inr(moneyIn)}`, `Still to sort +${inr(2000)}`, `Spent −${inr(spent)}`,
    `Invested, repaid, lent, deducted as tax and still to sort −${inr(moved)}`,
    `Bills still to come −${inr(bills)}`, `Savings goal to set aside −${inr(goal)}`, `Left to spend ${inr(left)}`,
  ]);
}

const said = madeOf(S.budget(), '');
eq('Budget: its words add up to its figure', addsUp(said), left);
eq('Budget and the print say the same words', madeOf(S.paper(), ':'), said);
eq('Budget: what the figure is made of', said, `Money in ${inr(moneyIn)} + still to sort ${inr(2000)} − spent ${inr(spent)} − invested, repaid, lent, deducted as tax and still to sort ${inr(moved)} − bills to come ${inr(bills)} − savings goal ${inr(goal)}`);
eq('Budget: the goal is judged by the same figure', figure(S.budget(), /(On track: [^.]*\.)/), `On track: with it set aside, ${inr(left)} is left to spend.`);
eq('the page: each bill once, cash taken out not among them', figure(S.page(), /Bills before 1 Dec (.*?) Money between/).replace(/(Wed|Thu|Fri),/g, '$1'),
  `Netflix Due Wed 25 Nov ${inr(649)} Sample Mother Due Thu 26 Nov ${inr(15000)} Smallcap Fund Due Fri 27 Nov ${inr(2000)} Household Staff Fixed in your budget, not paid yet ${inr(6000)}`);

// ── More gone out than came in: the same, said the same way ─────────────────
{
  globalThis.__wallet = walletOf([...entries, out('2026-11-22', 40000, 'Travel Booking', 'MAKEMYTRIP')]);
  const over = `${inr(40000 - left)} over`;
  eq('over: in all four', [homeFigure(), pageFigure(), budgetFigure(), paperFigure()], [over, over, over, over]);
  eq('over: the goal falls short by the same', figure(S.budget(), /(As things stand, [^.]*\.)/), `As things stand, ${inr(40000 - left)} short of it.`);
}

// ── A month that's over ─────────────────────────────────────────────────────
{
  globalThis.__wallet = walletOf(entries);
  S.pickVaultMonth('2026-10');
  // October: pay, rent, the subscription, family, two funds, the EMI (split by now or not, it's gone), a swipe, cash.
  const was = 120000 - (22000 + 649 + 15000 + 4000 + 3000) - (5000 + 2000 + 9000) - (20000 - 7000);
  eq('last month: Budget and its print', [budgetFigure(), paperFigure()], [inr(was), inr(was)]);
  eq('last month: said as what it was, with no bills to come', [/Left at month end ₹/.test(S.budget()), /bills to come/.test(madeOf(S.budget(), ''))], [true, false]);
  eq('last month: the words add up', addsUp(madeOf(S.budget(), '')), was);
  S.pickVaultMonth('2026-11');
}

// ── Counted from pay day ────────────────────────────────────────────────────
{
  globalThis.__wallet = walletOf(entries, { payDay: 20, budgetPlan: { ...plan, leftFrom: 'payday' } });
  const home = homeFigure();
  eq('from pay day: Budget and the print give Home\'s figure', [pageFigure(), budgetFigure(), paperFigure()], [home, home, home]);
  eq('from pay day: and say from when and until when', [/Left to spend until 1 Dec/.test(S.budget()), /Money in since 1 Nov/.test(S.budget()), /Left to spend until 1 Dec: /.test(S.paper())], [true, true, true]);
}

// ── Nothing in yet ──────────────────────────────────────────────────────────
{
  globalThis.__wallet = walletOf(entries.filter(t => t.date < '2026-11-01' || t.type === 'EXPENSE'));
  eq('nothing in yet: no figure on Home, in Budget or on paper', [S.home(), /Nothing has come in yet\. Once your pay/.test(S.budget()), new RegExp(LEFT).test(S.paper())], ['', true, false]);
}

console.log(`${checks - failures}/${checks} checks passed that what's left is one figure`);
if (failures) process.exit(1);
