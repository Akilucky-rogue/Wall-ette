#!/usr/bin/env node
/**
 * In-app notifications (services/notifications.ts).
 *
 * Builds the bell's notifications from made-up wallets and checks that:
 *   - failed unlock attempts are reported, but not a wrong password fixed a
 *     moment later, nor old ones; a wrong code reads as a code
 *   - budgets nearly used (90%) and over budget (a group's limit against
 *     the ledger's spending, from 1.15.0), and today's limit, use this
 *     month's spending; a budget going over after nearing is news again
 *   - entries imported twice (removed in Vault) and price rises still
 *     being charged (Pulse → Recurring) are found
 *   - recurring charges due in the next three days are listed, later ones not;
 *     bills due and price rises stay off where recurring tracking is (Essential)
 *   - an import reminder appears once the newest entry is a month old, and
 *     last month's savings goal only once that month is complete
 *   - once paid plans are on: the free month's reminder from day 25 with the
 *     first charge, a yearly plan a week before it renews, a payment the
 *     store couldn't take, a plan that won't renew; nothing without a plan
 *     or after it ends
 *   - before they start: the day, until it comes
 *   - a message from Wall·ette comes first, and stays until it's taken back
 *   - seen, dismissed and old records: "New", "Earlier", pruning, and a
 *     storage key that sign-out removes
 *
 * Usage (after `npm ci`):
 *   node scripts/check-notifications.mjs
 *
 * Exits with code 1 if any check fails.
 */
import { build } from 'esbuild'; // installed with Vite
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

process.env.TZ = 'Asia/Kolkata';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'wallette-notifications-'));
const bundle = join(tmp, 'notifications.mjs');
await build({
  entryPoints: [join(root, 'services', 'notifications.ts')],
  outfile: bundle,
  bundle: true,
  platform: 'node',
  format: 'esm',
  logLevel: 'error',
});
const N = await import(pathToFileURL(bundle).href);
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
const ok = (label, value) => eq(label, !!value, true);

const NOW = new Date(2026, 10, 20, 18, 30); // Fri 20 Nov 2026, 18:30
const money = n => `₹${Math.round(n).toLocaleString('en-IN')}`;
let seq = 0;
const tx = (date, type, amount, category, merchant, id) =>
  ({ id: id ?? `t${++seq}`, date, type, amount, category, merchant, note: '' });
const out = (date, amount, category, merchant, id) => tx(date, 'EXPENSE', amount, category, merchant, id);
const inc = (date, amount, category, merchant) => tx(date, 'INCOME', amount, category, merchant);

const base = (over = {}) => ({
  now: NOW,
  transactions: [],
  counted: [],
  budgetLines: [],
  dailyLimit: 0,
  savingsGoal: 0,
  unlocks: [],
  updateReady: false,
  release: { versionCode: 14, version: '1.5.6', first: null },
  money,
  ...over,
});
const build_ = over => {
  const input = base(over);
  if (over.transactions && !over.counted) input.counted = over.transactions;
  return N.buildNotifications(input);
};
const ids = list => list.map(n => n.id);
const byPrefix = (list, prefix) => list.filter(n => n.id.startsWith(prefix));

// ── Security log ───────────────────────────────────────────────────────────
{
  const at = (d, h, m) => new Date(2026, 10, d, h, m);
  const typo = [{ at: at(19, 9, 0), ok: false, method: 'PASSWORD' }, { at: at(19, 9, 1), ok: true, method: 'PASSWORD' }];
  eq('security: a typo fixed a minute later is not news', ids(build_({ unlocks: typo })), []);

  const old = [{ at: at(1, 22, 0), ok: false, method: 'PASSWORD' }];
  eq('security: older than two weeks is left out', ids(build_({ unlocks: old })), []);

  const tries = [
    { at: at(20, 2, 10), ok: false, method: 'PASSWORD' },
    { at: at(20, 2, 11), ok: false, method: 'PASSWORD' },
    { at: at(20, 8, 0), ok: true, method: 'BIOMETRIC' }, // hours later: the tries still count
    ...typo,
  ];
  const [s] = build_({ unlocks: tries });
  eq('security: id is the latest failed try', s?.id, `security:${at(20, 2, 11).getTime()}`);
  eq('security: title counts the tries', s?.title, '2 failed unlock attempts');
  eq('security: body', s?.body, "Wrong passwords were entered on the lock screen, most recently today at 02:11. If that wasn't you, tap to change your password.");
  eq('security: opens Account and security', s?.action, { kind: 'screen', screen: 'SELF_ACCOUNT' });
  eq('security: first in the list', s?.rank, 0);

  const [code] = build_({ unlocks: [{ at: at(19, 23, 14), ok: false, method: 'MFA' }] });
  eq('security: a wrong code', code?.body, "A wrong code was entered on the lock screen yesterday at 23:14. If that wasn't you, tap to change your password.");
  eq('security: one try', code?.title, 'Failed unlock attempt');
}

// ── Budgets and the daily limit ────────────────────────────────────────────
{
  const list = [
    out('2026-11-03', 4000, 'Dining', 'UPI/DR/1/CAFE ONE/x/y'),
    out('2026-11-15', 2200, 'Dining', 'UPI/DR/2/CAFE TWO/x/y'),
    out('2026-11-08', 6500, 'Groceries', 'UPI/DR/3/GREEN GROCER/x/y'),
    out('2026-11-09', 1000, 'Travel', 'UPI/DR/4/CAB CO/x/y'),
    out('2026-10-30', 9000, 'Travel', 'UPI/DR/5/AIRLINE/x/y'), // last month: doesn't count
    out('2026-11-20', 1640, 'Shopping', 'UPI/DR/6/SHOE SHOP/x/y'),
    out('2026-11-20', 700, 'Coffee', 'UPI/DR/7/BEAN BAR/x/y'),
  ];
  // From 1.15.0 a budget is a group's limit, against what the ledger says was spent (Vault › Budget).
  const FOOD = 'group:Food & Everyday Living', SHOP = 'group:Shopping & Lifestyle';
  const budgetLines = [
    { key: FOOD, label: 'Food & Everyday Living', limit: 5000, actual: 6200 },
    { key: SHOP, label: 'Shopping & Lifestyle', limit: 8000, actual: 7300 },
    { key: 'group:Transport & Travel', label: 'Transport & Travel', limit: 3000, actual: 1000 },
    { key: 'group:Healthcare', label: 'Healthcare', limit: 8000, actual: 6500 },
    { key: 'group:Housing & Utilities', label: 'Housing & Utilities', limit: 25000, actual: 25000, fixed: true },
  ];
  const got = build_({ transactions: list, budgetLines, dailyLimit: 1500 });
  const b = byPrefix(got, 'budget:');
  eq('budgets: over, then nearly used (90%); a fixed item never alerts', ids(b), [`budget:${FOOD}:2026-11:over`, `budget:${SHOP}:2026-11:near`]);
  eq('budgets: over title', b[0]?.title, 'Food & Everyday Living is over budget');
  eq('budgets: over body', b[0]?.body, '₹6,200 spent in November against a ₹5,000 budget, ₹1,200 over.');
  eq('budgets: near title', b[1]?.title, 'Shopping & Lifestyle budget 91% used');
  eq('budgets: near body', b[1]?.body, '₹7,300 of ₹8,000 spent, with 10 days left in November.');
  eq('budgets: open Vault\'s Budget', b[0]?.action, { kind: 'screen', screen: 'GOALS' });
  const limit = byPrefix(got, 'limit:');
  eq('limit: over today', ids(limit), ['limit:2026-11-20']);
  eq('limit: body', limit[0]?.body, '₹2,340 spent today, ₹840 more than your ₹1,500 daily limit.');
  eq('limit: under the limit says nothing', ids(byPrefix(build_({ transactions: list, dailyLimit: 5000 }), 'limit:')), []);
  eq('order: over budget before over the limit before nearly used', ids(got).filter(id => /^(budget|limit)/.test(id)),
    [`budget:${FOOD}:2026-11:over`, 'limit:2026-11-20', `budget:${SHOP}:2026-11:near`]);

  const lastDay = build_({ transactions: [out('2026-11-30', 900, 'Dining', 'x')], budgetLines: [{ key: FOOD, label: 'Food & Everyday Living', limit: 1000, actual: 900 }], now: new Date(2026, 10, 30, 12) });
  eq('budgets: on the last day', lastDay[0]?.body, '₹900 of ₹1,000 spent, on the last day of November.');
}

// ── Entries imported twice; price rises ────────────────────────────────────
{
  const myntra = 'UPI/DR/631811223344/MYNTRA DESIGNS/YESB/myntra@ybl/UPI';
  const imported = 'NEFT/N123456789/ACME RENTALS/HDFC0001234';
  const spotify = n => `UPI/DR/61${n}00000000/SPOTIFY INDIA/HDFC/spotify@hdfc/UPI`;
  const list = [
    out('2026-11-14', 1299, 'Clothing', myntra),
    out('2026-11-14', 1299, 'Clothing', myntra), // the same day twice, typed: not a statement copy
    out('2026-11-06', 590, 'Bank Charges', 'DEBIT CARD ANNUAL FEE'),
    out('2026-11-05', 15000, 'Rent', imported, 'import-1'),
    out('2026-11-05', 15000, 'Rent', imported, 'import-2'), // the same statement row, imported twice
    ...['2026-06-05', '2026-07-05', '2026-08-05'].map((d, i) => out(d, 119, 'Streaming', spotify(i))),
    ...['2026-09-05', '2026-10-05', '2026-11-05'].map((d, i) => out(d, 139, 'Streaming', spotify(i + 3))),
  ];
  const got = build_({ transactions: list });
  const copies = byPrefix(got, 'copies:');
  eq('copies: found', ids(copies), ['copies:1:-15000']);
  eq('copies: title', copies[0]?.title, 'A transaction is in your wallet twice');
  eq('copies: body', copies[0]?.body, 'Usually from importing an overlapping statement. They change your balance by ₹15,000. Remove the extra copies in Vault.');
  eq('copies: opens Vault', copies[0]?.action, { kind: 'screen', screen: 'HISTORY' });
  eq('no double-charge or bank-charge notices', ids(got).filter(id => /^(double|fees):/.test(id)), []);
  const creep = byPrefix(got, 'creep:');
  eq('creep: the price rise', creep[0]?.title, 'Spotify costs more');
  eq('creep: body', creep[0]?.body, 'Up from ₹119 to ₹139 a month, about ₹240 more a year.');
  eq('creep: opens Recurring', creep[0]?.action, { kind: 'screen', screen: 'PULSE_RECURRING' });

  const stopped = list.filter(t => !(t.merchant.includes('SPOTIFY') && t.date >= '2026-10-01'));
  eq('creep: not once the charges stopped weeks ago', ids(byPrefix(build_({ transactions: stopped, now: new Date(2026, 11, 28) }), 'creep:')), []);

  eq('creep: not on Essential (recurring is in Plus)', ids(byPrefix(build_({ transactions: list, recurring: false }), 'creep:')), []);
  eq('copies: still on Essential', ids(byPrefix(build_({ transactions: list, recurring: false }), 'copies:')), ['copies:1:-15000']);

  const thrice = [...list, out('2026-11-05', 15000, 'Rent', imported, 'import-3')];
  eq('copies: three of one row', byPrefix(build_({ transactions: thrice }), 'copies:')[0]?.title, 'A transaction is in your wallet more than once');
}

// ── Recurring charges due soon ─────────────────────────────────────────────
{
  const netflix = n => `UPI/DR/62${n}00000000/NETFLIX COM/ICIC/netflix@icici/UPI`;
  const gym = n => `NACH/DR/6${n}/IRONHOUSE GYM`;
  const list = [
    ...['2026-08-22', '2026-09-22', '2026-10-22'].map((d, i) => out(d, 649, 'Streaming', netflix(i))),
    ...['2026-08-01', '2026-09-01', '2026-10-01', '2026-11-01'].map((d, i) => out(d, 1800, 'Fitness', gym(i))),
  ];
  const due = byPrefix(build_({ transactions: list }), 'due:');
  eq('due: Netflix in two days, not the gym in 11', ids(due), ['due:upidrnetflixcomicicnetflixiciciupi:2026-11-22']);
  eq('due: title', due[0]?.title, 'Netflix is due on 22 Nov');
  eq('due: body', due[0]?.body, 'Usually about ₹649 a month.');
  eq('due: opens Recurring', due[0]?.action, { kind: 'screen', screen: 'PULSE_RECURRING' });
  eq('due: tomorrow', byPrefix(build_({ transactions: list, now: new Date(2026, 10, 21, 9) }), 'due:')[0]?.title, 'Netflix is due tomorrow');
  eq('due: today', byPrefix(build_({ transactions: list, now: new Date(2026, 10, 22, 9) }), 'due:')[0]?.title, 'Netflix is due today');
  eq('due: not when it is already past', ids(byPrefix(build_({ transactions: list, now: new Date(2026, 10, 24, 9) }), 'due:')), []);
  eq('due: not on Essential (recurring is in Plus)', ids(byPrefix(build_({ transactions: list, recurring: false }), 'due:')), []);
}

// ── How recent the data is; last month's savings ───────────────────────────
{
  const old = [out('2026-10-12', 500, 'Dining', 'x'), out('2026-09-30', 200, 'Dining', 'y')];
  const stale = byPrefix(build_({ transactions: old }), 'stale:');
  eq('stale: a month without entries', ids(stale), ['stale:2026-11']);
  eq('stale: body', stale[0]?.body, 'Your newest entry is from 12 Oct. Import your latest statement to keep Home, Vault and Pulse up to date.');
  eq('stale: opens Import', stale[0]?.action, { kind: 'screen', screen: 'IMPORT' });
  eq('stale: not within a month', ids(byPrefix(build_({ transactions: [out('2026-10-25', 500, 'Dining', 'x')] }), 'stale:')), []);
  eq('stale: nothing for an empty wallet', ids(build_({ transactions: [] })), []);

  const october = [inc('2026-10-01', 50000, 'Salary', 'ACME'), out('2026-10-10', 32000, 'Rent', 'x'), out('2026-11-02', 300, 'Coffee', 'y')];
  const met = byPrefix(build_({ transactions: october, savingsGoal: 15000 }), 'goal:');
  eq('goal: met', met[0]?.title, 'You met your savings goal in October');
  eq('goal: met body', met[0]?.body, '₹18,000 saved against a goal of ₹15,000.');
  eq('goal: tone', met[0]?.tone, 'good');
  eq('goal: opens Vault\'s Goals', met[0]?.action, { kind: 'screen', screen: 'GOALS' });
  const short = byPrefix(build_({ transactions: october, savingsGoal: 20000 }), 'goal:');
  eq('goal: short', [short[0]?.title, short[0]?.body], ["October's savings: ₹18,000", '₹2,000 short of your ₹20,000 goal.']);
  eq('goal: not until the data reaches this month', ids(byPrefix(build_({ transactions: october.slice(0, 2), savingsGoal: 15000 }), 'goal:')), []);
}

// ── The app ────────────────────────────────────────────────────────────────
{
  const got = build_({ updateReady: true, release: { versionCode: 14, version: '1.5.6', first: 'The bell on Home tells you what needs a look.' } });
  eq('app: update and release notes', ids(got), ['update:14', 'release:14']);
  eq('app: restart action', got[0]?.action, { kind: 'restart' });
  eq('app: what is new', [got[1]?.title, got[1]?.action], ["What's new in 1.5.6", { kind: 'whatsNew' }]);
  const release = { versionCode: 14, version: '1.5.6', first: null };
  const available = build_({ updateAvailable: 15, release });
  eq('app: update on Play', [ids(available), available[0]?.title, available[0]?.action], [['update-available:15'], 'Update available', { kind: 'update' }]);
  eq('app: a downloaded update wins over one on Play', ids(build_({ updateReady: true, updateAvailable: 15, release })), ['update:14']);
  eq('app: nothing newer than this version', ids(build_({ updateAvailable: 14, release })), []);
  eq('app: a newer one is a new note', ids(build_({ updateAvailable: 16, release })), ['update-available:16']);
}
{
  const got = build_({ plansStart: '2026-12-15' });
  eq('paid plans about to start: the day', [ids(got), got[0]?.title, got[0]?.action], [['plans-start:2026-12-15'], 'Paid plans start on 15 December', { kind: 'plansNotice' }]);
  eq('…and nothing when no day is set', ids(build_({ plansStart: null })), []);
}
{
  const at = NOW.getTime() - 3_600_000;
  const got = build_({ plansStart: '2026-12-15', updateReady: true, unlocks: [{ at: new Date(NOW.getTime() - 60_000), ok: false }], messages: [{ id: 'm1', title: 'Please read this', text: 'What happened.', at }] });
  eq('a message from Wall·ette comes before everything else', [ids(got)[0], got.length], ['message:m1', 4]);
  eq('…and opens it again', [got[0].title, got[0].body, got[0].action, got[0].at.getTime()], ['Please read this', 'A message from Wall·ette. Tap to read it.', { kind: 'message', id: 'm1' }, at]);
}

// ── The plan's dates (only while paid plans are on) ─────────────────────────
{
  const DAY = 24 * 60 * 60 * 1000;
  // A free month started on day 1 ends 30 days later: the charge falls on day 31.
  const plan = (daysLeft, over = {}) => ({
    plan: 'essential', cycle: 'monthly', trial: true, autoRenewing: true, state: 'active',
    expiresAt: new Date(NOW.getTime() + daysLeft * DAY).toISOString(), ...over,
  });
  eq('plan: no plan, nothing', ids(build_({ plan: null })), []);
  eq('plan: day 24 of the free month is too early', ids(build_({ plan: plan(6.5) })), []);
  const [trial] = build_({ plan: plan(6) });
  eq('plan: the reminder from day 25', trial?.id, `trial-end:${plan(6).expiresAt.slice(0, 10)}`);
  eq('plan: says the day', trial?.title, 'Your free month ends on 26 Nov');
  eq('plan: says the first charge', trial?.body, 'Google Play then charges ₹69 for Essential monthly. To pay nothing, cancel in Google Play before then.');
  eq('plan: Plus yearly price', build_({ plan: plan(2, { plan: 'plus', cycle: 'yearly' }) })[0]?.body, 'Google Play then charges ₹999 for Plus yearly. To pay nothing, cancel in Google Play before then.');
  eq('plan: opens Your plan', trial?.action, { kind: 'screen', screen: 'SELF_PLAN' });
  eq('plan: after security, before budgets', trial?.rank, 5);
  eq('plan: a cancelled free month says nothing is charged', build_({ plan: plan(3, { autoRenewing: false }) })[0]?.title, 'Your free month ends on 23 Nov');
  eq('plan: a renewing paid plan is quiet', ids(build_({ plan: plan(2, { trial: false }) })), []);
  // A year is long enough to forget: a week before it renews (docs/TECH_SPEC.md, "Selling plans plainly").
  const yearly = (daysLeft, over = {}) => build_({ plan: plan(daysLeft, { trial: false, plan: 'plus', cycle: 'yearly', ...over }) });
  eq('plan: eight days before a yearly plan renews, nothing yet', ids(yearly(8)), []);
  const [renews] = yearly(7);
  eq('plan: a week before a yearly plan renews', [renews?.id, renews?.title, renews?.tone], [`plan-renews:${plan(7).expiresAt.slice(0, 10)}`, 'Plus renews on 27 Nov', 'info']);
  eq('plan: …what it costs and how to stop it', renews?.body, 'Google Play then charges ₹999 for Plus yearly. To stop it, cancel in Google Play before then.');
  eq('plan: …opens Your plan', renews?.action, { kind: 'screen', screen: 'SELF_PLAN' });
  eq('plan: …from the App Store, its 24 hours', yearly(7, { source: 'apple' })[0]?.body, 'The App Store then charges ₹999 for Plus yearly. To stop it, cancel in Settings → your name → Subscriptions, at least 24 hours before then.');
  eq('plan: …moving down at that renewal, the plan and price it moves to', yearly(5, { pendingChange: { plan: 'essential', cycle: 'monthly' } }).map(n => [n.title, n.body]), [['Your plan moves to Essential on 25 Nov', 'Google Play then charges ₹69 for Essential monthly. To stop it, cancel in Google Play before then.']]);
  eq('plan: a yearly plan that won\'t renew says so instead', ids(yearly(4, { autoRenewing: false })).map(id => id.split(':')[0]), ['plan-end']);
  eq('plan: a gift doesn\'t renew, whatever it says', ids(yearly(4, { source: 'gift' })), []);
  const ending = build_({ plan: plan(4, { trial: false, autoRenewing: false, plan: 'plus' }) })[0];
  eq('plan: a paid plan that won\'t renew', [ending?.title, ending?.tone], ['Plus ends on 24 Nov', 'info']);
  // People who joined before paid plans started have Plus at ₹0 for three months (grants.ts earlyGrant).
  const free = (daysLeft) => build_({ plan: plan(daysLeft, { plan: 'plus', cycle: null, source: 'early', trial: false, autoRenewing: false }) })[0];
  eq('plan: an early member\'s Plus at ₹0', [free(4)?.title, free(4)?.body, free(4)?.tone], ['Your free Plus ends on 24 Nov', "Nothing is charged. After that you're on Free unless you choose a plan, and your records stay.", 'info']);
  eq('plan: …not three months ahead', free(80), undefined);
  eq('plan: not yet a week out', ids(build_({ plan: plan(8, { trial: false, autoRenewing: false }) })), []);
  // Gifts and friends' months take turns (grants.ts settle), and never beside a plan a store bills for.
  const then = (over, first = {}) => {
    const now_ = plan(4, { plan: 'plus', cycle: null, source: 'gift', trial: false, autoRenewing: false, ...first });
    return build_({ plan: { ...now_, next: [{ plan: 'essential', source: 'gift', months: 12, days: null, from: now_.expiresAt, until: plan(369).expiresAt, ...over }] } }).map(n => [n.title, n.body]);
  };
  eq('plan: a gift ends and another plan follows: which, and from when', [then({}), then({ months: null, days: 200 }), then({ source: 'reward' })], [
    [['Plus ends on 24 Nov', 'Essential starts that day, from your gift. Nothing is charged.']],
    [['Plus ends on 24 Nov', 'Essential goes on that day, from your gift. Nothing is charged.']],
    [['Plus ends on 24 Nov', "Essential starts that day, from a friend's invite. Nothing is charged."]],
  ]);
  eq('plan: …the same plan follows, or a cancelled one is followed by it: nothing changes, so nothing is said', [then({ plan: 'plus' }), then({ plan: 'plus' }, { source: 'play', cycle: 'monthly' })], [[], []]);
  const under = (days, over = {}, first = {}) => build_({ plan: { ...plan(days, { plan: 'plus', cycle: null, source: 'early', trial: false, autoRenewing: false, ...first }), next: [], billed: plan(20, { source: 'play', trial: false, ...over }) } }).map(n => [n.title, n.body]);
  eq('plan: Plus for joining early ends, with Essential paid for under it: renewing, cancelled with time left, or over by then', [under(4), under(4, { autoRenewing: false }), under(4, plan(3, { trial: false, source: 'play', autoRenewing: false }))], [
    [['Your free Plus ends on 24 Nov', "After that you're on Essential, which Google Play bills you for."]],
    [['Your free Plus ends on 24 Nov', "After that you're on the Essential you've paid for, until 10 Dec."]],
    [['Your free Plus ends on 24 Nov', "Nothing is charged. After that you're on Free unless you choose a plan, and your records stay."]],
  ]);
  eq('plan: …and what the store charges meanwhile is still reminded of', [
    under(60, plan(3, { source: 'play' })), under(60, { ...plan(6, { trial: false, source: 'apple', cycle: 'yearly' }) }), under(60, plan(3, { source: 'play', autoRenewing: false })),
  ], [
    [['Your free month ends on 23 Nov', 'Google Play then charges ₹69 for Essential monthly. To pay nothing, cancel in Google Play before then.']],
    [['Essential renews on 26 Nov', 'The App Store then charges ₹699 for Essential yearly. To stop it, cancel in Settings → your name → Subscriptions, at least 24 hours before then.']],
    [],
  ]);
  eq('plan: nothing once it has ended', ids(build_({ plan: plan(-1, { autoRenewing: false }) })), []);
  const pay = build_({ plan: plan(-1, { trial: false, state: 'grace' }) })[0];
  eq('plan: a payment Play couldn\'t take', [pay?.title, pay?.tone, pay?.icon], ["Google Play couldn't take your payment", 'alert', 'credit_card_off']);
  eq('plan: account hold too', build_({ plan: plan(-3, { trial: false, state: 'on-hold' }) })[0]?.id.startsWith('plan-payment:'), true);
  eq('plan: an App Store free month names Apple and its 24 hours', build_({ plan: plan(6, { source: 'apple' }) })[0]?.body,
    'The App Store then charges ₹69 for Essential monthly. To pay nothing, cancel in Settings → your name → Subscriptions, at least 24 hours before then.');
  const applePay = build_({ plan: plan(-1, { trial: false, state: 'grace', source: 'apple' }) })[0];
  eq('plan: a payment the App Store couldn\'t take', [applePay?.title, applePay?.body], ["The App Store couldn't take your payment",
    'Update your payment method on your Apple Account (Settings → your name → Payment and Shipping) to keep Essential. Your records stay either way.']);
}

// ── Seen, dismissed, pruned ────────────────────────────────────────────────
{
  const day = 24 * 60 * 60 * 1000;
  const t0 = NOW.getTime();
  const list = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
  let state = N.emptyState();
  eq('state: all new at first', N.arrange(list, state, t0).fresh.map(n => n.id), ['a', 'b', 'c']);
  state = N.markSeen(state, ['a', 'b'], t0);
  let view = N.arrange(list, state, t0 + day);
  eq('state: seen ones move to Earlier', [view.fresh.map(n => n.id), view.earlier.map(n => n.id)], [['c'], ['a', 'b']]);
  eq('state: seen time is kept', N.markSeen(state, ['a'], t0 + day).seen.a, t0);
  state = N.dismiss(state, 'b', t0 + day);
  view = N.arrange(list, state, t0 + day);
  eq('state: dismissed are hidden', [view.fresh.map(n => n.id), view.earlier.map(n => n.id)], [['c'], ['a']]);
  eq('state: Earlier keeps two weeks', N.arrange(list, state, t0 + 15 * day).earlier.map(n => n.id), []);
  const pruned = N.prune(state, ['a'], t0 + 62 * day);
  eq('state: prune keeps what still applies', [Object.keys(pruned.seen), Object.keys(pruned.dismissed)], [['a'], []]);

  const store = new Map();
  const storage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  N.saveState('uid123', state, storage);
  eq('state: saved and loaded', N.loadState('uid123', storage), state);
  eq('state: key ends in _<uid>, so sign-out removes it', N.storageKey('uid123').endsWith('_uid123'), true);
  store.set(N.storageKey('uid123'), '{not json');
  eq('state: damaged storage reads as empty', N.loadState('uid123', storage), N.emptyState());
}

// ── Count your cash (1.8.0) ────────────────────────────────────────────────
{
  const cash = (asOf, counted) => ({ cash: { bank: 'Cash', last4: '', opening: 1000, asOf, added: true, ...(counted ? { counted } : {}) } });
  const spentInCash = { ...out('2026-11-01', 120, 'Groceries', 'Vegetable market'), account: 'cash' };
  const note = over => byPrefix(build_(over), 'cash-count:');
  eq('cash: none without Cash', note({ transactions: [spentInCash] }).length, 0);
  eq('cash: none within a month of adding it', note({ transactions: [spentInCash], accounts: cash('2026-10-25') }).length, 0);
  eq('cash: none when nothing went in or out since', note({ transactions: [], accounts: cash('2026-10-01') }).length, 0);
  const [n] = note({ transactions: [spentInCash], accounts: cash('2026-10-01') });
  ok('cash: a month on, with spending from Cash, a reminder', n && n.title === 'Count your cash' && /Last counted on 1 Oct/.test(n.body));
  eq('cash: … that opens Accounts on Cash', n?.action, { kind: 'screen', screen: 'BANK_ACCOUNTS', section: 'cash' });
  const side = { ...inc('2026-11-03', 2000, 'Cash Withdrawal', 'From HDFC Bank ••1234'), account: 'cash', cashOf: 'w1' };
  eq('cash: a withdrawal into Cash counts as use', note({ transactions: [], cashMoves: [side], accounts: cash('2026-10-01') }).length, 1);
  eq('cash: counting starts it over', note({ transactions: [spentInCash], accounts: cash('2026-09-01', '2026-11-10') }).length, 0);
  const later = N.buildNotifications(base({ now: new Date(2026, 11, 2, 9, 0), transactions: [spentInCash], counted: [spentInCash], accounts: cash('2026-10-01') }));
  ok('cash: a new reminder each month it isn\'t counted', byPrefix(later, 'cash-count:')[0]?.id !== n?.id);

  // 1.15.0, Cash for everyone: someone who hasn't counted it yet but takes out cash is reminded, once a month.
  const atm = { ...out('2026-11-12', 6000, 'Cash Withdrawal', 'ATW/NFS/MUMBAI'), account: 'hdfc-bank:1234' };
  const oldAtm = { ...out('2026-09-12', 6000, 'Cash Withdrawal', 'ATW/NFS/MUMBAI'), account: 'hdfc-bank:1234' };
  const [first] = note({ transactions: [atm] });
  ok('cash for everyone: a withdrawal in the last month and Cash never counted, a reminder', first && first.title === 'Count your cash' && /took out ₹6,000 in cash/.test(first.body));
  eq('cash for everyone: … that opens Accounts on Cash', first?.action, { kind: 'screen', screen: 'BANK_ACCOUNTS', section: 'cash' });
  eq('cash for everyone: none without a recent withdrawal', note({ transactions: [oldAtm, spentInCash] }).length, 0);
  const december = N.buildNotifications(base({ now: new Date(2026, 11, 5, 9, 0), transactions: [atm] }));
  ok('cash for everyone: a new reminder the next month', byPrefix(december, 'cash-count:')[0]?.id !== first?.id);
  eq('cash for everyone: once counted, the monthly count reminder takes over', note({ transactions: [atm], accounts: cash('2026-11-15') }).length, 0);
}

// ── Review's questions (1.15.0) ────────────────────────────────────────────
{
  const note = review => byPrefix(build_({ review }), 'review:');
  eq('review: nothing waiting, no note', note({ questions: 0, payees: 0, stillToSort: 0, waiting: 0 }).length, 0);
  eq('review: no summary, no note', note(undefined).length, 0);
  const [n] = note({ questions: 4, payees: 3, stillToSort: 4200, waiting: 1 });
  eq('review: the questions and what they hold', [n?.title, n?.body],
    ['4 questions waiting in Review', '3 payees to sort, 1 one-time question and 1 entry awaiting evidence, ₹4,200 in all. Reports stay Provisional until they\'re answered.']);
  eq('review: … that opens Review', n?.action, { kind: 'screen', screen: 'MONEY_MOVED' });
  eq('review: evidence alone', note({ questions: 0, payees: 0, stillToSort: 0, waiting: 2 })[0]?.title, '2 awaiting evidence in Review');
  const sameWeek = byPrefix(N.buildNotifications(base({ now: new Date(2026, 10, 22, 9, 0), review: { questions: 1, payees: 1, stillToSort: 100, waiting: 0 } })), 'review:')[0];
  const nextWeek = byPrefix(N.buildNotifications(base({ now: new Date(2026, 10, 23, 9, 0), review: { questions: 1, payees: 1, stillToSort: 100, waiting: 0 } })), 'review:')[0];
  eq('review: one note a week (Monday to Sunday)', [n?.id, sameWeek?.id, nextWeek?.id], ['review:2026-11-16', 'review:2026-11-16', 'review:2026-11-23']);
}

// ── Shared: questions and answers ──────────────────────────────────────────
{
  const q = (id, payee, askedAt) => ({ id, payee, askedAt });
  const asked = [{ shareId: 's1', who: 'Ravi', questions: [q('q1', 'Rent', '2026-11-18T10:00:00Z'), q('q2', 'Swiggy', '2026-11-19T10:00:00Z')] },
    { shareId: 's2', who: 'Dad', questions: [] }];
  const notes = byPrefix(build_({ shared: { asked, answered: [] } }), 'share-asked:');
  eq('shared: one note a share, with its count and newest question', notes.map(n => [n.id, n.title, n.body]),
    [['share-asked:s1:q2', 'Ravi asked about 2 entries', 'The newest is Swiggy. Answer them in Shared.']]);
  eq('shared: it opens Shared', notes[0]?.action, { kind: 'screen', screen: 'SHARED' });
  const one = byPrefix(build_({ shared: { asked: [{ shareId: 's1', who: 'Ravi', questions: [q('q1', 'Rent', '2026-11-18T10:00:00Z')] }], answered: [] } }), 'share-asked:');
  eq('shared: one question', one.map(n => [n.title, n.body]), [['Ravi asked about an entry', 'Rent: answer in Shared.']]);
  const answered = [{ shareId: 's9', owner: 'Asha', questions: [
    { id: 'a1', payee: 'Rent', answeredAt: '2026-11-19T08:00:00Z' },
    { id: 'a2', payee: 'Old one', answeredAt: '2026-10-01T08:00:00Z' },
  ] }];
  eq('shared: answers to you, for two weeks', byPrefix(build_({ shared: { asked: [], answered } }), 'share-answered:').map(n => [n.title, n.body]),
    [['Asha answered you', 'About Rent. Open Asha\'s money in Shared to read it.']]);
  eq('shared: nothing without shares', byPrefix(build_({}), 'share-').length, 0);
}

// ── Splitz: reminders and payments to confirm (3 Dec 2026 review) ─────────
{
  const splitz = [
    { id: 'nudge:g1:b_a:2026-11-18T09:00:00Z', kind: 'reminder', who: 'Bala', group: 'Goa trip', amount: 125050, at: '2026-11-18T09:00:00Z' },
    { id: 'confirm:g2:i9', kind: 'confirm', who: 'Sameer', group: 'Sameer', amount: 200000, at: '2026-11-19T10:00:00Z' },
  ];
  const notes = byPrefix(build_({ splitz }), 'splitz:');
  eq('splitz: a reminder and a payment to confirm', notes.map(n => [n.title, n.body, n.tone]), [
    ['Sameer says they paid you', '₹2,000 by UPI. Confirm it in Splitz once it\'s in your account.', 'info'],
    ['Bala reminded you to settle up', 'You owe Bala ₹1,250.50 in Goa trip. Settle up in Splitz.', 'warn'],
  ]);
  eq('splitz: both open Splitz', notes.every(n => n.action.kind === 'screen' && n.action.screen === 'HUB'), true);
  eq('splitz: nothing without Splitz', byPrefix(build_({}), 'splitz:').length, 0);
}

// ── Everything together ────────────────────────────────────────────────────
{
  ok('whenSaid: another day', N.whenSaid(new Date(2026, 10, 12, 18, 40), NOW) === 'on 12 Nov at 18:40');
  const many = Array.from({ length: 30 }, (_, i) => out('2026-11-10', 100 + i, `Cat${i}`, `M${i}`));
  const budgetLines = many.map(t => ({ key: `group:${t.category}`, label: t.category, limit: 50, actual: t.amount }));
  eq('limit: at most 20', build_({ transactions: many, budgetLines }).length, 20);
}

console.log(`${checks - failures}/${checks} notification checks passed`);
if (failures) process.exit(1);
