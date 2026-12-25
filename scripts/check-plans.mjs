#!/usr/bin/env node
/**
 * Free, Essential and Plus (services/planRules.ts; "Plan Free, Essential and
 * Plus", 21 Dec 2026):
 *   - who can do what: paid plans switched off open everything; Free when
 *     there's no paid plan; each feature's cheapest plan
 *   - each plan's limits: Free's one bank account and 3 months, Essential's
 *     2 bank accounts, 2 cards, 2 wallets and 12 months, Plus's every one;
 *     the accounts a plan keeps, read-only entries past them, the
 *     statements a plan takes
 *   - moving between plans: up now, down at the next renewal whenever a
 *     member asks, and Google Play's replacement mode for each
 *   - what a year costs paid monthly and paid yearly, and the day of the
 *     first charge, in each store's own free month
 *   - the same prices, trial and Spread terms as the website
 *     (site/src/lib/plans.ts, programs.ts) and the server
 *     (functions/src/plans.ts), share limits included
 *   - the website's words: no old price, no page that speaks of two plans,
 *     and each feature's tag names the plans that have it
 *   - codes: typed loosely, shown in groups of four
 *
 * Usage: node scripts/check-plans.mjs
 */
import { build } from 'esbuild'; // installed with Vite
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'wallette-plans-'));
const entry = join(tmp, 'entry.ts');
writeFileSync(entry, [
  `export * from ${JSON.stringify(join(root, 'services', 'planRules.ts'))};`,
  `export { PLANS as SITE_PLANS, PLAN_RULES as SITE_RULES } from ${JSON.stringify(join(root, 'site', 'src', 'lib', 'plans.ts'))};`,
  `export { REFERRAL_REWARD as SITE_REFERRAL, STUDENT_OFFER as SITE_STUDENT } from ${JSON.stringify(join(root, 'site', 'src', 'lib', 'programs.ts'))};`,
].join('\n'));
const bundle = join(tmp, 'plans.mjs');
await build({ entryPoints: [entry], outfile: bundle, bundle: true, platform: 'node', format: 'esm', logLevel: 'error' });
const P = await import(pathToFileURL(bundle).href);
rmSync(tmp, { recursive: true, force: true });

let failures = 0;
let checks = 0;
const eq = (label, actual, expected) => {
  checks++;
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a !== e) { failures++; console.log(`  FAIL ${label}: got ${a}, expected ${e}`); }
};

const day = s => Date.parse(`${s}T12:00:00Z`);
const ent = (plan, extra = {}) => ({
  plan, cycle: plan ? 'monthly' : null, source: plan ? 'play' : null, state: plan ? 'active' : 'expired',
  expiresAt: null, trial: false, autoRenewing: true, memberSince: '2026-01-10', pendingChange: null, test: false, ...extra,
});

// ── Access ──
{
  const now = day('2026-11-28');
  eq('switched off: everything open, whatever the entitlement', [P.accessOf({ live: false, entitlement: null, now }), P.accessOf({ live: false, entitlement: ent(null), now })], ['open', 'open']);
  eq('switched on with no paid plan: Free', [P.accessOf({ live: true, entitlement: null, now }), P.accessOf({ live: true, entitlement: ent(null), now })], ['free', 'free']);
  eq('a plan the server says is open', [P.accessOf({ live: true, entitlement: ent('plus'), now }), P.accessOf({ live: true, entitlement: ent('essential'), now })], ['plus', 'essential']);
  const ended = ent('plus', { expiresAt: '2026-11-20T00:00:00Z' });
  eq('past its end by more than the renewal slack: Free', P.accessOf({ live: true, entitlement: ended, now }), 'free');
  const justEnded = ent('plus', { expiresAt: '2026-11-27T00:00:00Z' });
  eq('a day past its end: still open while the store\'s notice may be late', P.accessOf({ live: true, entitlement: justEnded, now }), 'plus');
  eq('…and the app asks again', P.needsRefresh({ live: true, entitlement: justEnded, now }), true);
  eq('nothing to ask while it runs or when switched off', [P.needsRefresh({ live: true, entitlement: ent('plus', { expiresAt: '2026-12-28T00:00:00Z' }), now }), P.needsRefresh({ live: false, entitlement: justEnded, now })], [false, false]);
  // Given, not bought: no store's notice can be late, so it ends on its day, on every screen.
  const given = ['gift', 'student', 'reward', 'early'].map(source => ent('plus', { source, cycle: null, autoRenewing: false, expiresAt: '2026-11-27T18:29:59Z' }));
  const onDay = Date.parse('2026-11-27T18:29:00Z'), afterIt = Date.parse('2026-11-27T18:30:00Z');
  eq('a plan that was given: until its end, and not a day more', given.map(e => [P.accessOf({ live: true, entitlement: e, now: onDay }), P.accessOf({ live: true, entitlement: e, now: afterIt })]), Array(4).fill(['plus', 'free']));
  eq('…as every screen shows it, whatever the server\'s last word was', given.map(e => [P.planNow(e, onDay) === e, P.planNow(e, afterIt).plan, P.planNow(e, afterIt).source, P.planNow(e, afterIt).state]), Array(4).fill([true, null, null, 'expired']));
  eq('…and the app asks the server to add up again', given.map(e => P.needsRefresh({ live: true, entitlement: e, now: afterIt })), [true, true, true, true]);
  eq('a store\'s plan shows as it was until the store says otherwise', [P.planNow(ended, now), P.planNow(null, now)], [ended, null]);
  const A = ['open', 'plus', 'essential', 'free'];
  eq('at least: open, then Plus, Essential, Free', A.map(a => [P.atLeast(a, 'free'), P.atLeast(a, 'essential'), P.atLeast(a, 'plus')]),
    [[true, true, true], [true, true, true], [true, true, false], [true, false, false]]);
  eq('Plus features: open and Plus only', A.map(a => P.opens(a, 'rewind')), [true, true, false, false]);
  eq('Essential features: open, Plus and Essential', A.map(a => P.opens(a, 'recurring')), [true, true, true, false]);
  // The Features tab, row by row: each paid feature's cheapest plan.
  eq('Essential\'s features', Object.entries(P.FEATURE_PLAN).filter(([, p]) => p === 'essential').map(([f]) => f).sort(),
    ['accent', 'balance-trend', 'bill-reminders', 'budget-plan', 'display-currency', 'flow', 'recurring', 'split-extras', 'trends']);
  eq('Plus\'s features', Object.entries(P.FEATURE_PLAN).filter(([, p]) => p === 'plus').map(([f]) => f).sort(),
    ['ask', 'documents', 'household', 'net-worth', 'priority-support', 'rewind', 'statements', 'story', 'tax-pack']);
}

// ── Each plan's limits ──
{
  const L = P.PLAN_LIMITS;
  eq('Free: one bank account, no cards or wallets, 3 months, 3 category limits, one goal, 3 shares, no profiles',
    L.free, { bankAccounts: 1, cards: 0, wallets: 0, months: 3, categoryLimits: 3, goals: 1, shares: 3, profiles: 0 });
  eq('Essential: 2 bank accounts, 2 cards, 2 wallets, 12 months, every limit and goal, 3 shares',
    [L.essential.bankAccounts, L.essential.cards, L.essential.wallets, L.essential.months, L.essential.categoryLimits, L.essential.goals, L.essential.shares, L.essential.profiles],
    [2, 2, 2, 12, null, null, 3, 0]);
  eq('Plus: every account, card, wallet and month, 10 shares, 5 profiles',
    [L.plus.bankAccounts, L.plus.cards, L.plus.wallets, L.plus.months, L.plus.shares, L.plus.profiles], [null, null, null, null, 10, 5]);
  eq('switched off: as before, three shares', [P.limitsOf('open').shares, P.limitsOf('open').bankAccounts, P.limitsOf('open').profiles], [3, null, 5]);
  eq('the next plan with more: a second bank account is Essential, a third Plus', [P.nextPlanFor('free', 'bankAccounts'), P.nextPlanFor('essential', 'bankAccounts'), P.nextPlanFor('plus', 'bankAccounts')], ['essential', 'plus', null]);
  eq('…shares go straight to Plus, profiles too', [P.nextPlanFor('free', 'shares'), P.nextPlanFor('essential', 'shares'), P.nextPlanFor('free', 'profiles')], ['plus', 'plus', 'plus']);

  eq('12 months: this month and the 11 before', [P.historyStart('2026-11-28', 12), P.historyStart('2026-01-15', 12), P.historyStart('2026-12-01', 12)], ['2025-12-01', '2025-02-01', '2026-01-01']);
  eq('3 months: this month and the 2 before, across a year', [P.historyStart('2026-11-28', 3), P.historyStart('2026-02-10', 3)], ['2026-09-01', '2025-12-01']);
  eq('one month is this month', P.historyStart('2026-11-28', 1), '2026-11-01');

  const accounts = {
    'hdfc-bank:1234': { asOf: '2026-03-01' }, 'equitas:5678': { asOf: '2025-11-01' }, 'sbi:9999': { asOf: null },
    'card:hdfc-bank:4321': { asOf: '2026-05-01' }, 'card:axis-bank:1111': { asOf: '2026-02-01' }, 'card:sbi-card:2222': { asOf: '2026-06-01' },
    cash: { asOf: '2025-01-01' },
  };
  eq('bank accounts kept: the earliest statements first, none with no known day before one with', P.keptAccounts(accounts, 'bank', 2), ['equitas:5678', 'hdfc-bank:1234']);
  eq('cards kept, apart from bank accounts', P.keptAccounts(accounts, 'card', 2), ['card:axis-bank:1111', 'card:hdfc-bank:4321']);
  eq('Cash is neither', [P.keptAccounts(accounts, 'bank', 9).includes('cash'), P.keptAccounts(accounts, 'card', 9).includes('cash')], [false, false]);
  eq('none kept on a plan without any', P.keptAccounts(accounts, 'card', 0), []);

  const today = '2026-11-28';
  const free = P.limitsFor('free', accounts, today);
  const ess = P.limitsFor('essential', accounts, today);
  const plus = P.limitsFor('plus', accounts, today);
  eq('Free\'s limits on a wallet', [free.from, free.banks, free.cards], ['2026-09-01', ['equitas:5678'], []]);
  eq('Essential\'s', [ess.from, ess.banks, ess.cards], ['2025-12-01', ['equitas:5678', 'hdfc-bank:1234'], ['card:axis-bank:1111', 'card:hdfc-bank:4321']]);
  eq('Plus\'s: none', [plus.from, plus.banks, plus.cards], [null, null, null]);
  eq('switched off: none', [P.limitsFor('open', accounts, today).from, P.limitsFor('open', accounts, today).banks], [null, null]);

  const other = 'other';
  const at = (account, date = '2026-11-02') => ({ date, account });
  eq('Free: its account, Cash, and typed-in or app entries can be changed', [P.editable(free, at('equitas:5678'), other), P.editable(free, at('cash'), other), P.editable(free, at(other), other)], [true, true, true]);
  eq('Free: another bank account and any card are read-only', [P.editable(free, at('hdfc-bank:1234'), other), P.editable(free, at('card:axis-bank:1111'), other)], [false, false]);
  eq('an entry of any date can be changed', P.editable(free, at('equitas:5678', '2019-01-01'), other), true);
  eq('Essential: its 2 accounts and 2 cards; not a third of either', [P.editable(ess, at('hdfc-bank:1234'), other), P.editable(ess, at('card:hdfc-bank:4321'), other), P.editable(ess, at('sbi:9999'), other), P.editable(ess, at('card:sbi-card:2222'), other)], [true, true, false, false]);
  eq('Plus: everything', [P.editable(plus, at('sbi:9999'), other), P.editable(plus, at('card:sbi-card:2222'), other)], [true, true]);

  eq('Free takes its own account, Cash, or one not known yet', [P.takesAccount(free, 'equitas:5678'), P.takesAccount(free, 'cash'), P.takesAccount(free, null)], [true, true, true]);
  eq('…not a second account, nor a card', [P.takesAccount(free, 'hdfc-bank:1234'), P.takesAccount(free, 'card:new:1')], [false, false]);
  const fresh = P.limitsFor('free', {}, today);
  eq('Free with no accounts yet takes the first', P.takesAccount(fresh, 'icici-bank:3333'), true);
  const one = P.limitsFor('essential', { 'hdfc-bank:1234': { asOf: '2026-03-01' } }, today);
  eq('Essential takes a second account while there\'s room, and a first card', [P.takesAccount(one, 'equitas:5678'), P.takesAccount(one, 'card:new:1')], [true, true]);
  eq('…not a third', P.takesAccount(ess, 'icici-bank:3333'), false);
  eq('Plus takes any', [P.takesAccount(plus, 'icici-bank:3333'), P.takesAccount(plus, 'card:new:1')], [true, true]);
}

// ── Moving between plans ──
{
  const today = '2026-11-28';
  const t = (plan, cycle) => ({ plan, cycle });
  const down = { kind: 'at-renewal', replacement: 'DEFERRED' };
  eq('no plan: start one', P.changeOf(null, t('plus', 'yearly')), { kind: 'start' });
  eq('the same plan', P.changeOf(t('plus', 'yearly'), t('plus', 'yearly')), { kind: 'same' });
  eq('Essential to Plus, same period: now, the difference charged', P.changeOf(t('essential', 'monthly'), t('plus', 'monthly')), { kind: 'upgrade-now', replacement: 'CHARGE_PRORATED_PRICE' });
  eq('monthly to yearly: now at the yearly price, unused time added', P.changeOf(t('essential', 'monthly'), t('essential', 'yearly')), { kind: 'switch-now', replacement: 'CHARGE_FULL_PRICE' });
  eq('Essential monthly to Plus yearly: now, full price', P.changeOf(t('essential', 'monthly'), t('plus', 'yearly')), { kind: 'switch-now', replacement: 'CHARGE_FULL_PRICE' });
  eq('Essential yearly to Plus monthly: Plus now', P.changeOf(t('essential', 'yearly'), t('plus', 'monthly')), { kind: 'switch-now', replacement: 'CHARGE_FULL_PRICE' });
  eq('yearly to monthly: at the renewal', P.changeOf(t('plus', 'yearly'), t('plus', 'monthly')), down);
  // No waiting for a year (the owner, 25 Dec 2026): a member who joined yesterday can ask too, as an iPhone's own Settings allow.
  eq('Plus to Essential: at the next renewal, on every period', [['monthly', 'monthly'], ['monthly', 'yearly'], ['yearly', 'monthly'], ['yearly', 'yearly']]
    .map(([from, to]) => P.changeOf({ ...t('plus', from), memberSince: today }, t('essential', to))), Array(4).fill(down));
  eq('months added keep the day where the month has it', [P.addMonths('2026-01-31', 1), P.addMonths('2024-01-31', 1), P.addMonths('2026-11-28', 12), P.addMonths('2026-03-15', -3)], ['2026-02-28', '2024-02-29', '2027-11-28', '2025-12-15']);
  // Paid plans' first year (21 Dec): Essential's ₹699 year is more than 12 × ₹49, so it saves nothing; Plus's ₹899 saves 5%.
  eq('a year against twelve months: Essential 0%, Plus 5%', [P.yearlySaving('essential'), P.yearlySaving('plus')], [0, 5]);
  eq('the first year\'s prices', P.PRICES, { essential: { monthly: 49, yearly: 699 }, plus: { monthly: 79, yearly: 899 } });
  eq('what a year costs, paid monthly and paid yearly', [P.yearCosts(P.PRICES.essential), P.yearCosts(P.PRICES.plus)], [{ monthly: 588, yearly: 699 }, { monthly: 948, yearly: 899 }]);
  eq('…with paise in a store\'s price', P.yearCosts({ monthly: 49.5, yearly: 699 }), { monthly: 594, yearly: 699 });

  // The first charge comes when the free time ends: Google Play counts 30 days, the App Store a calendar month.
  eq('first charge after 30 days: day 31', [P.firstChargeDay('30 days', '2026-12-25'), P.firstChargeDay('30 days', '2027-01-31')], ['2027-01-24', '2027-03-02']);
  eq('first charge after a calendar month', [P.firstChargeDay('1 month', '2026-12-25'), P.firstChargeDay('1 month', '2027-01-31')], ['2027-01-25', '2027-02-28']);
  eq('…in weeks, or a year', [P.firstChargeDay('2 weeks', '2026-12-25'), P.firstChargeDay('1 year', '2026-12-25')], ['2027-01-08', '2027-12-25']);
  eq('no free time: no day to name', [P.firstChargeDay('', '2026-12-25'), P.firstChargeDay('soon', '2026-12-25')], [null, null]);

  // The line under the button: the price, the period, the day, and how to pay nothing.
  const say = (store, trial) => P.startTerms({ store, trial, price: '₹79', cycle: 'monthly', today: '2026-12-25' });
  eq('Google Play: the free month\'s terms', say('play', '30 days'), '₹0 for 30 days, then ₹79 a month. First charge on 24 Jan 2027; cancel in Google Play before then and you pay nothing. Google Play asks for a payment method now.');
  eq('the App Store: the free month\'s terms', say('apple', '1 month'), '₹0 for 1 month, then ₹79 a month, renewing automatically until you cancel. First charge on 25 Jan 2027; cancel in Settings → your name → Subscriptions, at least 24 hours before then, and you pay nothing.');
  // Essential by the month costs more after a member's first 12 months, and says so before they start.
  const steps = (store, trial) => P.startTerms({ store, trial, price: '₹49.00', cycle: 'monthly', today: '2026-12-25', later: { price: '₹69.00', months: 12 } });
  eq('Google Play: ₹49 for 12 months, then ₹69', [steps('play', '30 days'), steps('play', '')], [
    '₹0 for 30 days, then ₹49.00 a month for 12 months and ₹69.00 a month after that. First charge on 24 Jan 2027; cancel in Google Play before then and you pay nothing. Google Play asks for a payment method now.',
    '₹49.00 a month for 12 months and ₹69.00 a month after that, charged now and renewing until you cancel in Google Play.',
  ]);
  eq('the App Store: the same', [steps('apple', '1 month'), steps('apple', '')], [
    '₹0 for 1 month, then ₹49.00 a month for 12 months and ₹69.00 a month after that, renewing automatically until you cancel. First charge on 25 Jan 2027; cancel in Settings → your name → Subscriptions, at least 24 hours before then, and you pay nothing.',
    '₹49.00 a month for 12 months and ₹69.00 a month after that, charged now and renewing automatically until you cancel in Settings → your name → Subscriptions, at least 24 hours before a renewal.',
  ]);
  eq('no free month left', [say('play', ''), say('apple', '')], ['₹79 a month, charged now and renewing until you cancel in Google Play.', '₹79 a month, charged now and renewing automatically until you cancel in Settings → your name → Subscriptions, at least 24 hours before a renewal.']);
}

// ── Play ids ──
{
  eq('base plans', ['essential', 'plus'].flatMap(p => ['monthly', 'yearly'].map(c => P.basePlanId(p, c))), ['essential-monthly', 'essential-yearly', 'plus-monthly', 'plus-yearly']);
  eq('base plan back to plan and period', [P.planOfBasePlan('plus-yearly'), P.planOfBasePlan('premium-monthly'), P.planOfBasePlan(null)], [{ plan: 'plus', cycle: 'yearly' }, null, null]);
  eq('products', P.PLAY_PRODUCTS, { essential: 'essential', plus: 'plus' });
  eq('App Store products: one per plan and period', [P.appleProductId('essential', 'monthly'), P.appleProductId('essential', 'yearly'), P.appleProductId('plus', 'monthly'), P.appleProductId('plus', 'yearly')],
    ['essential_monthly', 'essential_yearly', 'plus_monthly', 'plus_yearly']);
  eq('App Store product back to plan and period', [P.planOfAppleProduct('plus_yearly'), P.planOfAppleProduct('plus-yearly'), P.planOfAppleProduct(undefined)], [{ plan: 'plus', cycle: 'yearly' }, null, null]);
  eq('where a plan is billed', [P.storeOf(ent('plus')), P.storeOf(ent('plus', { source: 'apple' })), P.storeOf(ent('plus', { source: 'gift' })), P.storeOf(ent(null))], ['play', 'apple', null, null]);
  for (const id of ['essential-monthly', 'plus-yearly', P.FREE_MONTH_OFFER, P.FIRST_YEAR_OFFER, P.FREE_MONTH_FIRST_YEAR_OFFER]) {
    eq(`Play accepts the id ${id}`, /^[a-z0-9][a-z0-9-]{0,62}$/.test(id), true);
  }
}

// ── The same terms as the website ──
{
  const site = Object.fromEntries(P.SITE_PLANS.map(p => [p.id, p]));
  eq('prices as on wall-ette.com', P.PRICES, { essential: { monthly: site.essential.monthly, yearly: site.essential.yearly }, plus: { monthly: site.plus.monthly, yearly: site.plus.yearly } });
  eq('Essential\'s price after a member\'s first 12 paid months', [P.LATER_MONTHLY, P.FIRST_PRICE_MONTHS], [{ essential: site.essential.laterMonthly, plus: site.plus.laterMonthly }, P.SITE_RULES.firstPriceMonths]);
  eq('Plus at ₹0 for people who joined before paid plans', [P.EARLY_PLAN, P.EARLY_MONTHS], [P.SITE_RULES.earlyPlan, P.SITE_RULES.earlyMonths]);
  eq('the free month', [P.TRIAL_DAYS, P.TRIAL_DAYS], [site.essential.trialDays, site.plus.trialDays]);
  eq('moving down: at any time, from the next renewal', [P.SITE_RULES.downgradeAnytime, P.SITE_RULES.moveDownAtRenewal], [true, true]);
  eq('referral reward', P.REFERRAL_REWARD_MONTHS, P.SITE_REFERRAL.freeMonths);
  eq('student age and recheck', [P.STUDENT_MIN_AGE, P.STUDENT_RECHECK_MONTHS], [P.SITE_STUDENT.minimumAge, P.SITE_STUDENT.verificationIntervalMonths]);
}

// ── The website's words ──
{
  // Every page and part, and llms.txt; not the tests, nor the other apps' own prices.
  const src = join(root, 'site', 'src');
  const pages = readdirSync(src, { recursive: true }).map(String)
    .filter(f => /\.tsx?$/.test(f) && !/\.test\.tsx?$|comparison-catalog\.ts$|routeTree\.gen\.ts$/.test(f))
    .map(f => ({ file: f, text: readFileSync(join(src, f), 'utf8') }));
  const llms = readFileSync(join(root, 'site', 'public', 'llms.txt'), 'utf8');
  const where = re => [...pages, { file: 'llms.txt', text: llms }]
    .flatMap(({ file, text }) => text.split('\n').flatMap((line, i) => (re.test(line) ? [`${file}:${i + 1}`] : [])));
  eq('no page speaks of two plans', where(/\bboth plans\b/i), []);
  eq('no old price (₹449, ₹99)', where(/₹449\b|₹99\b/), []);
  eq('no price typed into the pages\' data for search engines', where(/price: "\d/), []);
  eq('no page denies the Free plan', where(/no permanent free plan/i), []);
  eq('no page makes a member wait a year to move down', where(/(mov(e|ing) down|downgrad)[^.;]*(after (the|your) first year|after year one|first year of your subscription)/i), []);
  const app = ['components', 'services'].flatMap(dir => readdirSync(join(root, dir), { recursive: true }).map(String).filter(f => /\.tsx?$/.test(f)).map(f => join(dir, f)));
  eq('nor does the app', app.filter(f => /after your first year|not-yet/.test(readFileSync(join(root, f), 'utf8'))), []);
  // ₹49 is each member's own first 12 paid months (25 Dec), not a year by the calendar.
  eq('no page ends Essential\'s ₹49 with paid plans\' first year', where(/₹49[^.;]{0,80}(in|for|after|is its price for) (the first year of paid plans|paid plans['’] first year)|₹69\b[^.;]{0,30}after paid plans['’] first year/i), []);
  eq('…and every page that says ₹49 a month says what it becomes', where(/(?<!from )₹49(\/| a )month(?!.{0,60}₹69\b)|m: "₹49"(?!.*₹69\b)/), []);
  const page = (...path) => pages.find(p => p.file === join(...path))?.text ?? '';
  const terms = page('components', 'site', 'LegalPage.tsx'), faq = page('routes', 'faq.tsx'), pricing = page('routes', 'pricing.tsx');
  eq('the Terms, the FAQ and llms.txt say when it becomes ₹69', [terms, faq, llms].map(t => /₹49[^;]{0,40}\bfirst 12 paid months/.test(t) || /₹69\b[^;]{0,20}\bafter your first 12 paid months/.test(t)), [true, true, true]);
  eq('…and what people who joined before paid plans have', [terms, llms].map(t => /join(ed)?[^.]*before[^.]*paid plans[^.]*Plus[^.]*(three|3) months/i.test(t) && /does(n[’']t| not) renew/.test(t)), [true, true]);
  eq('…as the FAQ and the pricing page do, in the same words', [faq, pricing].map(t => /\bEARLY_FAQ\b/.test(t)), [true, true]);
  // By place, a question added above moved the two along: one was asked twice and one not at all.
  eq('the FAQ picks the plans\' answers by their question', /PLAN_CHANGE_FAQ\[\d/.test(faq), false);
  eq('llms.txt has each plan at its prices', Object.entries(P.PRICES).filter(([, p]) => !new RegExp(`₹${p.monthly}/month.*₹${p.yearly}/year`).test(llms)).map(([plan]) => plan), []);

  const features = pages.find(p => p.file === join('routes', 'features', 'index.tsx'))?.text ?? '';
  const with_ = { free: 'Every plan', essential: 'Essential and Plus', plus: 'Plus' };
  const tag = title => (new RegExp(`title: "${title}"[^}]*plan: "([^"]+)"`).exec(features) ?? [])[1] ?? null;
  eq('features page: recurring bills', tag('Recurring bills'), with_[P.FEATURE_PLAN.recurring]);
  eq('features page: more than one account', tag('Multiple accounts'), with_.essential);
  eq('features page: what every plan has', ['Own-account transfers', 'Notes on entries', 'Export anytime', 'Split: share costs with friends'].map(tag), Array(4).fill(with_.free));
  const chip = title => (new RegExp(`${title} <span [^>]*>([^<]+)</span>`).exec(features) ?? [])[1] ?? null;
  eq('features page: Flow and Rewind', [chip('03 · Money flow'), chip('Step back with Rewind')], [with_[P.FEATURE_PLAN.flow], with_[P.FEATURE_PLAN.rewind]]);
}

// ── …and the server's copy ──
{
  const server = join(root, 'functions', 'src', 'plans.ts');
  if (existsSync(server)) {
    const text = readFileSync(server, 'utf8');
    const grab = re => (re.exec(text) ?? [])[1];
    eq('server: products', [grab(/essential:\s*'([^']+)'/), grab(/plus:\s*'([^']+)'/)], [P.PLAY_PRODUCTS.essential, P.PLAY_PRODUCTS.plus]);
    eq('server: free-month offer', grab(/FREE_MONTH_OFFER\s*=\s*'([^']+)'/), P.FREE_MONTH_OFFER);
    const appleOf = plan => { const m = new RegExp(`${plan}:\\s*\\{\\s*monthly:\\s*'([^']+)',\\s*yearly:\\s*'([^']+)'`).exec(text); return m ? [m[1], m[2]] : null; };
    eq('server: App Store products', [appleOf('essential'), appleOf('plus')], [[P.APPLE_PRODUCTS.essential.monthly, P.APPLE_PRODUCTS.essential.yearly], [P.APPLE_PRODUCTS.plus.monthly, P.APPLE_PRODUCTS.plus.yearly]]);
    eq('server: referral reward, gift and recheck months', [Number(grab(/REFERRAL_REWARD_MONTHS\s*=\s*(\d+)/)), Number(grab(/GIFT_MONTHS\s*=\s*(\d+)/)), Number(grab(/STUDENT_RECHECK_MONTHS\s*=\s*(\d+)/))], [P.REFERRAL_REWARD_MONTHS, P.GIFT_MONTHS, P.STUDENT_RECHECK_MONTHS]);
    eq('server: referral window and code alphabet', [Number(grab(/REFERRAL_WINDOW_DAYS\s*=\s*(\d+)/)), grab(/CODE_ALPHABET\s*=\s*'([^']+)'/)], [P.REFERRAL_WINDOW_DAYS, P.CODE_ALPHABET]);
    eq('server: Plus at ₹0 for people who joined before paid plans', [grab(/EARLY_PLAN[^=]*=\s*'(\w+)'/), Number(grab(/EARLY_MONTHS\s*=\s*(\d+)/))], [P.EARLY_PLAN, P.EARLY_MONTHS]);
    const shares = /SHARE_LIMITS[^=]*=\s*\{\s*free:\s*(\d+),\s*essential:\s*(\d+),\s*plus:\s*(\d+)\s*\}/.exec(text);
    eq('server: people each plan shares with', shares ? shares.slice(1).map(Number) : null, [P.PLAN_LIMITS.free.shares, P.PLAN_LIMITS.essential.shares, P.PLAN_LIMITS.plus.shares]);
    eq('server: the renewal slack', /RENEWAL_SLACK_MS\s*=\s*3\s*\*\s*DAY_MS/.test(text) && P.RENEWAL_SLACK_MS === 3 * 24 * 60 * 60 * 1000, true);
  } else {
    eq('the server keeps a copy of the plan constants (functions/src/plans.ts)', false, true);
  }
}

// ── Codes ──
{
  eq('typed loosely, read strictly', P.normalizeCode(' w7kq-2m9p '), 'W7KQ2M9P');
  eq('shown in fours', [P.showCode('W7KQ2M9P'), P.showCode('w7kq2m9pxz')], ['W7KQ-2M9P', 'W7KQ-2M9P-XZ']);
  eq('looks like a code', [P.looksLikeCode('W7KQ-2M9P'), P.looksLikeCode('ABC'), P.looksLikeCode('W0KQ-2M9P'), P.looksLikeCode('hello world!')], [true, false, false, false]);
}

console.log(failures ? `\n${failures} of ${checks} plan checks failed` : `\nAll ${checks} plan checks passed`);
process.exit(failures ? 1 : 0);
