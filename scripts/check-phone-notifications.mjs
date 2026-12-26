#!/usr/bin/env node
/**
 * Phone notifications (services/phoneNotifications.ts).
 *
 * Plans them from made-up wallets and checks that:
 *   - a bill gets a reminder the evening before it's due, or that morning once
 *     the evening has passed, and none once the morning has passed too; bills
 *     more than a week away wait
 *   - the same bill planned twice gets the same number, so it replaces itself
 *   - the bell's budget and daily-limit notes become alerts that open the
 *     same screens, each shown once; records of shown alerts are pruned
 *   - the free month's first charge and a yearly renewal are planned ahead,
 *     at 10 in the morning, on a channel of their own: with the switch off
 *     too, and gone after sign-out
 *   - the switch and the record live under keys ending in `_<uid>`, which
 *     sign-out removes
 *
 * Usage (after `npm ci`):
 *   node scripts/check-phone-notifications.mjs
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
const tmp = mkdtempSync(join(tmpdir(), 'wallette-phone-'));
const bundle = join(tmp, 'phone.mjs');
await build({
  entryPoints: [join(root, 'services', 'phoneNotifications.ts')],
  outfile: bundle,
  bundle: true,
  platform: 'node',
  format: 'esm',
  logLevel: 'error',
});
const P = await import(pathToFileURL(bundle).href);
// The part that posts them, with a phone that only remembers what it's told.
const poster = join(tmp, 'poster.mjs');
await build({
  entryPoints: [join(root, 'services', 'phoneNotifier.ts')],
  outfile: poster,
  bundle: true,
  platform: 'node',
  format: 'esm',
  logLevel: 'error',
  define: { 'import.meta.env': '{"PROD":true,"DEV":false}' },
  plugins: [{
    name: 'a-phone',
    setup(b) {
      b.onResolve({ filter: /^@capacitor\// }, a => ({ path: a.path, namespace: 'phone' }));
      b.onLoad({ filter: /.*/, namespace: 'phone' }, a => ({ contents: a.path === '@capacitor/core'
        ? 'export const Capacitor = { isNativePlatform: () => true, getPlatform: () => globalThis.__phone.os };'
        : 'export const LocalNotifications = new Proxy({}, { get: (_t, name) => arg => globalThis.__phone[name](arg) });' }));
    },
  }],
});
const N = await import(pathToFileURL(poster).href);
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

const money = n => `₹${Math.round(n).toLocaleString('en-IN')}`;
let seq = 0;
const out = (date, amount, category, merchant) =>
  ({ id: `t${++seq}`, date, type: 'EXPENSE', amount, category, merchant, note: '' });
const hhmm = d => d && `${d.getDate()} ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;

// ── Numbers ────────────────────────────────────────────────────────────────
{
  const a = P.notificationNumber('bill:netflix:2026-11-22');
  eq('number: stable', P.notificationNumber('bill:netflix:2026-11-22'), a);
  ok('number: a positive 31-bit int', Number.isInteger(a) && a > 0 && a <= 0x7fffffff);
  const keys = Array.from({ length: 500 }, (_, i) => `budget:Cat${i}:2026-11:over`);
  eq('number: 500 keys, 500 numbers', new Set(keys.map(P.notificationNumber)).size, 500);
}

// ── Bills ──────────────────────────────────────────────────────────────────
const netflix = n => `UPI/DR/62${n}00000000/NETFLIX COM/ICIC/netflix@icici/UPI`;
const rent = n => `IMPS/P2A/51${n}0000000/SUNRISE HOMES/ICIC0000456`;
const gym = n => `NACH/DR/6${n}/IRONHOUSE GYM`;
const list = [
  ...['2026-08-22', '2026-09-22', '2026-10-22'].map((d, i) => out(d, 649, 'Streaming', netflix(i))), // due 22 Nov
  ...['2026-08-25', '2026-09-25', '2026-10-25'].map((d, i) => out(d, 22000, 'Rent', rent(i))), // due 25 Nov
  ...['2026-08-01', '2026-09-01', '2026-10-01', '2026-11-01'].map((d, i) => out(d, 1800, 'Fitness', gym(i))), // due 1 Dec
];
{
  const now = new Date(2026, 10, 20, 12, 0); // Fri 20 Nov, noon
  const r = P.billReminders(list, now, money);
  eq('bills: this week, soonest first; the gym on 1 Dec waits', r.map(b => [b.title, hhmm(b.at)]), [
    ['Netflix is due tomorrow', '21 18:00'],
    ['Sunrise Homes is due tomorrow', '24 18:00'],
  ]);
  eq('bills: body', r[0]?.body, 'Usually about ₹649, going by your past payments.');
  eq('bills: open Recurring', [r[0]?.screen, r[0]?.kind], ['PULSE_RECURRING', 'bill']);
  ok('bills: key names the payee and day', /^bill:.+:2026-11-22$/.test(r[0]?.key ?? ''));
  eq('bills: planned again, same numbers', P.billReminders(list, new Date(2026, 10, 20, 15), money).map(b => b.id), r.map(b => b.id));

  const eveningGone = P.billReminders(list, new Date(2026, 10, 21, 19, 0), money);
  eq('bills: evening before gone, that morning instead', eveningGone.map(b => [b.title, hhmm(b.at)])[0], ['Netflix is due today', '22 9:00']);
  const morningGone = P.billReminders(list, new Date(2026, 10, 22, 10, 0), money);
  eq('bills: due today, morning gone: nothing for it', morningGone.map(b => b.title), ['Sunrise Homes is due tomorrow']);
  const later = P.billReminders(list, new Date(2026, 10, 26, 10, 0), money);
  // Monthly on the 1st, 31 days apart at most: expected 2 Dec.
  eq('bills: a week ahead, the gym', later.map(b => [b.title, hhmm(b.at)]), [['Ironhouse Gym is due tomorrow', '1 18:00']]);

  const many = Array.from({ length: 12 }, (_, k) =>
    ['2026-08-23', '2026-09-23', '2026-10-23'].map((d, i) => out(d, 100 + k, 'Bills', `NACH/DR/7${k}${i}/PAYEE ${String.fromCharCode(65 + k)} LTD`))).flat();
  eq('bills: at most 8 waiting', P.billReminders(many, now, money).length, 8);
}

// ── The plan's money ───────────────────────────────────────────────────────
{
  const now = new Date(2026, 10, 1, 12, 0);
  // The period ends on 30 Nov 2026 at 14:20 IST.
  const plan = (over = {}) => ({ plan: 'essential', cycle: 'monthly', source: 'play', state: 'active', trial: true, autoRenewing: true, expiresAt: '2026-11-30T08:50:00.000Z', pendingChange: null, ...over });
  const [first, ...more] = P.planReminders(plan(), now);
  eq('plan: six days before the first charge, at 10 in the morning', [first?.title, hhmm(first?.at), more.length], ['Your free month ends on 30 Nov', '24 10:00', 0]);
  // They may have cancelled in the store since the app was last open.
  eq('plan: …true for someone who has cancelled since', first?.body, "Unless you've cancelled, Google Play then charges ₹69 for Essential monthly. To pay nothing, cancel in Google Play before then.");
  eq('plan: …opens Membership, under the bell\'s own name', [first?.kind, first?.screen, first?.key, first?.id], ['plan', 'SELF_PLAN', 'trial-end:2026-11-30', P.notificationNumber('trial-end:2026-11-30')]);
  eq('plan: …on an iPhone, Apple\'s way', P.planReminders(plan({ source: 'apple' }), now)[0]?.body, "Unless you've cancelled, the App Store then charges ₹69 for Essential monthly. To pay nothing, cancel in Settings → your name → Subscriptions, at least 24 hours before then.");
  const year = { trial: false, plan: 'plus', cycle: 'yearly', expiresAt: '2027-11-30T08:50:00.000Z' };
  const [renewal] = P.planReminders(plan(year), now);
  eq('plan: a week before a yearly plan renews, planned a year ahead', [renewal?.title, renewal?.at?.getFullYear(), hhmm(renewal?.at)], ['Plus renews on 30 Nov', 2027, '23 10:00']);
  eq('plan: …what it costs and how to stop it', renewal?.body, "Unless you've cancelled, Google Play then charges ₹999 for Plus yearly. To stop it, cancel in Google Play before then.");
  const none = { 'a monthly plan': { trial: false }, 'a cancelled free month': { autoRenewing: false }, 'a gift': { ...year, source: 'gift' }, 'Plus given for joining early': { ...year, cycle: null, source: 'early', autoRenewing: false }, 'a payment being retried': { ...year, state: 'grace' }, 'no plan': { plan: null }, 'no end': { expiresAt: null } };
  eq('plan: nothing for anything else', Object.entries(none).filter(([, over]) => P.planReminders(plan(over), now).length).map(([name]) => name), []);
  const given = { plan: 'plus', cycle: null, source: 'early', state: 'active', trial: false, autoRenewing: false, expiresAt: '2027-02-15T18:29:59.000Z', pendingChange: null };
  eq('plan: a free month that goes on under Plus given for joining early keeps its reminder', P.planReminders({ ...given, billed: plan() }, now).map(n => [n.title, n.key]), [['Your free month ends on 30 Nov', 'trial-end:2026-11-30']]);
  eq('plan: nor once its morning has passed: the phone showed it then, and the bell has it', P.planReminders(plan(), new Date(2026, 10, 24, 10, 1)), []);

  // On the phone.
  let waiting = [], channels = [], allowed = 'granted', asked = 0;
  globalThis.__phone = {
    os: 'android',
    checkPermissions: async () => ({ display: allowed }),
    requestPermissions: async () => { asked++; allowed = globalThis.__phone.says; return { display: allowed }; },
    createChannel: async c => { channels.push(c); },
    getPending: async () => ({ notifications: waiting }),
    cancel: async ({ notifications }) => { waiting = waiting.filter(w => !notifications.some(n => n.id === w.id)); },
    schedule: async ({ notifications }) => { waiting = [...waiting.filter(w => !notifications.some(n => n.id === w.id)), ...notifications]; },
    removeAllDeliveredNotifications: async () => {},
  };
  const titles = () => waiting.map(w => w.title).sort();
  const bills = P.billReminders(list, new Date(2026, 10, 20, 12), money);
  await N.postPhoneNotes(bills, []);
  await N.postPlanReminders([first]);
  eq('phone: the plan\'s reminder waits beside the bills', titles(), ['Netflix is due tomorrow', 'Sunrise Homes is due tomorrow', 'Your free month ends on 30 Nov']);
  eq('phone: …on its own channel, so the bills\' can be turned off without it', [waiting.find(w => w.extra.kind === 'plan')?.channelId, new Set(channels.map(c => c.id)).size, channels.every(c => c.visibility === 0)], ['your-plan', 2, true]);
  await N.postPhoneNotes(bills.slice(0, 1), []);
  await N.postPlanReminders([renewal]);
  eq('phone: each is planned again without the other', titles(), ['Netflix is due tomorrow', 'Plus renews on 30 Nov']);
  await N.clearPhoneNotes({ keepPlan: true });
  eq('phone: with phone notifications switched off, the plan\'s stays', titles(), ['Plus renews on 30 Nov']);
  await N.postPlanReminders([]);
  eq('phone: cancelled, so no reminder', titles(), []);
  await N.postPlanReminders([first]);
  await N.clearPhoneNotes();
  eq('phone: gone after sign-out', titles(), []);

  // Starting a plan: the phone is asked once, if it hasn't answered yet.
  const soon = plan({ expiresAt: new Date(Date.now() + 30 * 86_400_000).toISOString() });
  allowed = 'prompt'; globalThis.__phone.says = 'granted';
  const on = await N.startPlanReminder(soon);
  // Counted in days of the calendar: the reminder is for 10:00, whatever the hour the free month began.
  const midnight = d => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  eq('phone: starting a free month asks, plans the reminder and says its day', [asked, titles().length, Math.round((midnight(new Date(soon.expiresAt)) - midnight(on)) / 86_400_000)], [1, 1, 6]);
  await N.clearPhoneNotes();
  allowed = 'prompt'; globalThis.__phone.says = 'denied';
  eq('phone: …refused, nothing is planned or promised', [await N.startPlanReminder(soon), titles()], [null, []]);
  allowed = 'prompt'; asked = 0;
  eq('phone: …and a plan with nothing to remind about asks nothing', [await N.startPlanReminder(plan({ trial: false, expiresAt: soon.expiresAt })), asked], [null, 0]);
}

// ── Alerts ─────────────────────────────────────────────────────────────────
{
  const now = new Date(2026, 10, 20, 18, 30);
  const month = [
    out('2026-11-03', 3200, 'Dining', 'A'), out('2026-11-12', 3000, 'Dining', 'B'),
    out('2026-11-05', 6500, 'Groceries', 'C'),
    out('2026-11-20', 2340, 'Shopping', 'D'),
  ];
  // A group's limit against the ledger's spending (Vault › Budget, 1.15.0).
  const FOOD = 'group:Food & Everyday Living', SHOP = 'group:Shopping & Lifestyle';
  const budgetLines = [
    { key: FOOD, label: 'Food & Everyday Living', limit: 5000, actual: 6200 },
    { key: SHOP, label: 'Shopping & Lifestyle', limit: 8000, actual: 7300 },
  ];
  const alerts = P.currentAlerts({ counted: month, budgetLines, dailyLimit: 1500, now, money });
  eq('alerts: the bell\'s budget and limit notes', alerts.map(a => a.key), [`budget:${FOOD}:2026-11:over`, `budget:${SHOP}:2026-11:near`, 'limit:2026-11-20']);
  eq('alerts: shown now', alerts.map(a => a.at), [null, null, null]);
  eq('alerts: a budget opens Vault\'s Budget', [alerts[0].screen, alerts[0].section], ['GOALS', undefined]);
  eq('alerts: the limit opens Pulse', alerts[2].screen, 'ANALYSIS');
  eq('alerts: title', alerts[0].title, 'Food & Everyday Living is over budget');
  // 1.15.0: Alerts' reminders and review nudges reach the phone too.
  const atm = { id: 'atm', date: '2026-11-12', type: 'EXPENSE', amount: 6000, category: 'Cash Withdrawal', merchant: 'ATW/NFS', account: 'hdfc-bank:1234' };
  const more = P.currentAlerts({ counted: [], budgetLines: [], dailyLimit: 0, now, money, transactions: [atm], accounts: {}, review: { questions: 2, payees: 2, stillToSort: 900, waiting: 0 } });
  eq('alerts: count your cash and Review\'s questions', more.map(a => [a.key.replace(/:\d{4}-\d{2}(-\d{2})?$/, ''), a.screen, a.section]),
    [['cash-count:new', 'BANK_ACCOUNTS', 'cash'], ['review', 'MONEY_MOVED', undefined]]);

  const t0 = now.getTime();
  let shown = P.markShown({}, [`budget:${FOOD}:2026-11:over`], t0);
  eq('alerts: each shown once', P.newAlerts(alerts, shown).map(a => a.key), [`budget:${SHOP}:2026-11:near`, 'limit:2026-11-20']);
  shown = P.markShown(shown, ['limit:2026-11-20'], t0 + 1000);
  eq('alerts: first time kept', shown[`budget:${FOOD}:2026-11:over`], t0);
  const later = P.markShown(shown, [], t0 + 61 * 24 * 60 * 60 * 1000);
  eq('alerts: records older than two months dropped', Object.keys(later), []);
}

// ── The switch and the record ──────────────────────────────────────────────
{
  const mem = new Map();
  const storage = { getItem: k => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: k => mem.delete(k) };
  eq('switch: off at first', P.phoneNotificationsOn('u1', storage), false);
  P.setPhoneNotificationsOn('u1', true, storage);
  eq('switch: on', P.phoneNotificationsOn('u1', storage), true);
  eq('switch: per account', P.phoneNotificationsOn('u2', storage), false);
  P.saveShown('u1', { 'limit:2026-11-20': 5 }, storage);
  eq('record: read back', P.loadShown('u1', storage), { 'limit:2026-11-20': 5 });
  ok('keys end in _<uid>, so sign-out removes them', [...mem.keys()].every(k => k.endsWith('_u1')));
  P.setPhoneNotificationsOn('u1', false, storage);
  eq('switch: off again', P.phoneNotificationsOn('u1', storage), false);
  mem.set(P.phoneKeys('u1').shown, '{not json');
  eq('record: unreadable is empty', P.loadShown('u1', storage), {});
}

console.log(`${checks - failures}/${checks} phone notification checks passed`);
if (failures) process.exit(1);
