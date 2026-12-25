#!/usr/bin/env node
/**
 * Investments are worth what the member's own papers say (from 1.15.2, the
 * owner: 25 Dec 2026). 1.15.0 and 1.15.1 fetched funds' NAVs and shares'
 * closing prices on the device; now exchange rates are the only prices that
 * come from outside. On made-up data:
 *   - no code in the apps or the server names a source of fund or share
 *     prices, and what the app itself asks of the internet is on a short list
 *   - the prices an earlier version kept are gone from the device at the next
 *     start, and nothing else is
 *   - funds, shares and bonds in Net worth are worth what the last CAS said,
 *     on its day, and out of date only after 35 days, when the next month's
 *     CAS is due
 *   - a kind's first CAS adds what the books didn't hold (bought before the
 *     entries start, and years of gains): a balance added, not that month's
 *     gain; what the next CAS adds or takes is a change in value; one that
 *     says less than the entries put in is a change in value too
 *   - what's bought after a CAS counts at cost, and the line keeps the CAS's
 *     day and basis (a monthly payment made it "At cost", and never out of
 *     date), a fund they named themselves too; a deposit's line keeps the day
 *     its interest was last added
 *   - Net worth's twelve months hold to that: the entries' cost before the
 *     first CAS, each CAS's value from its day on
 *   - the Privacy Policy and the Cookies page say it, and what's kept from a CAS
 *
 * Usage (after `npm ci`):
 *   node scripts/check-prices.mjs
 *
 * Exits with code 1 if any check fails.
 */
import { build } from 'esbuild'; // installed with Vite
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'wallette-prices-'));
const entry = join(tmp, 'entry.ts');
writeFileSync(entry, [
  `export { clearLeftovers } from ${JSON.stringify(join(root, 'services', 'thisComputer.ts'))};`,
  `export { bookWallet } from ${JSON.stringify(join(root, 'services', 'ledger', 'wallet.ts'))};`,
  `export { balances } from ${JSON.stringify(join(root, 'services', 'ledger', 'engine.ts'))};`,
  `export { lastMonths, netWorth, worthBridge, worthChangeWords, worthTrend } from ${JSON.stringify(join(root, 'services', 'ledger', 'reports.ts'))};`,
].join('\n'));
const bundle = join(tmp, 'prices.mjs');
await build({ entryPoints: [entry], outfile: bundle, bundle: true, platform: 'node', format: 'esm', logLevel: 'error', define: { 'import.meta.env.PROD': 'true' } });
const L = await import(pathToFileURL(bundle).href);
rmSync(tmp, { recursive: true, force: true });

let checks = 0, failures = 0;
const eq = (label, got, want) => {
  checks++;
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g !== w) { failures++; console.log(`  FAIL ${label}:\n    got      ${g}\n    expected ${w}`); }
};

// ── Who is asked ───────────────────────────────────────────────────────────
const read = f => readFileSync(join(root, f), 'utf8');
const files = dir => readdirSync(join(root, dir), { withFileTypes: true, recursive: true })
  .filter(d => d.isFile() && /\.(tsx?|mjs|java|swift)$/.test(d.name)).map(d => join(d.parentPath, d.name).slice(root.length + 1));
const app = [...['services', 'components', 'context', 'utils'].flatMap(files), 'App.tsx', 'index.tsx'];
const all = [...app, ...['functions/src', 'android/app/src/main/java', 'ios/App/App'].flatMap(files)];
eq('no code in the apps or the server names a source of fund or share prices',
  all.filter(f => /bseindia|nseindia|bhavcopy|amfiindia|NAVAll|captnemo|mfapi\.in/i.test(read(f))), []);
eq('what fetched prices is gone', existsSync(join(root, 'services', 'prices')), false);
// Exchange rates; the App Store's newest version; an Apple sign-in's token; whether the web app itself has a newer version.
eq('the app\'s own requests: exchange rates are the only prices',
  app.filter(f => /\bfetch\(|CapacitorHttp\.|XMLHttpRequest|sendBeacon/.test(read(f))).sort(),
  ['context/WalletContext.tsx', 'services/appUpdates.ts', 'services/appleSignIn.ts', 'services/webVersion.ts']);
eq('…the wallet asks for nothing but them', read('context/WalletContext.tsx').match(/\bfetch\([^)]*\)/g), ["fetch('https://api.exchangerate-api.com/v4/latest/INR')"]);

// ── What an earlier version kept ───────────────────────────────────────────
{
  const store = init => {
    const m = new Map(Object.entries(init));
    return { getItem: k => m.get(k) ?? null, setItem: (k, v) => { m.set(k, String(v)); }, removeItem: k => { m.delete(k); }, key: i => [...m.keys()][i] ?? null, get length() { return m.size; }, all: () => [...m.keys()].sort() };
  };
  const DIYA = 'a1B2c3D4e5F6g7H8i9J0k1L2m3N4', RAVI = 'z9Y8x7W6v5U4t3S2r1Q0p9O8n7M6';
  const cache = () => ({ waiting: async () => false, drop: async () => {} });
  const mine = { walletOwnComputer: '1', walletThemeMode: 'sage', fxRates_v2: '{}', [`transactions_${DIYA}`]: '[1]', [`ledger~p1_${DIYA}`]: '{}' };
  const phone = store({ ...mine, [`prices_v1_${DIYA}`]: '{}', [`prices_v2_${DIYA}`]: '{}', [`prices_v1_${RAVI}`]: '{}' });
  eq('a phone, or their own computer: the prices kept go at the next start, and nothing else', [await L.clearLeftovers('own', phone, cache()), phone.all()], [false, Object.keys(mine).sort()]);
  const again = store(mine);
  eq('…with none there, nothing changes', [await L.clearLeftovers('own', again, cache()), again.all()], [false, Object.keys(mine).sort()]);
  const no = () => { throw new Error('blocked'); };
  eq('…and storage that\'s blocked doesn\'t stop the app', await L.clearLeftovers('own', { getItem: no, setItem: no, removeItem: no, key: no, get length() { return no(); } }, cache()), false);
}

// ── What they're worth ─────────────────────────────────────────────────────
const cas = (id, kind, value, date) => ({ id, account: `asset:holding:${kind}`, value, date, basis: 'statement', group: true });
const line = (valuations, day) => L.netWorth(L.bookWallet({ entries: [], anchors: {}, today: day, valuations }), day).assets.lines.map(l => [l.label, l.amount, l.basis, l.asOf, l.status]);
for (const kind of ['mutualFund', 'shares', 'bond', 'sgb']) {
  const v = [cas('c', kind, 236000, '2026-11-30')];
  eq(`${kind}: the CAS's value and day until the next month's CAS is due, then out of date`, [line(v, '2026-12-08'), line(v, '2027-01-04'), line(v, '2027-01-05')], [
    [['Mutual funds and shares', 236000, 'Statement', '2026-11-30', 'reconciled']],
    [['Mutual funds and shares', 236000, 'Statement', '2026-11-30', 'reconciled']],
    [['Mutual funds and shares', 236000, 'Statement', '2026-11-30', 'stale']],
  ]);
}

// ── The first CAS, and the next ────────────────────────────────────────────
{
  // ₹90,000 in and ₹60,000 spent a month, ₹5,000 of it to a fund they've held for years.
  const HDFC = 'hdfc-bank:1234';
  const months = L.lastMonths('2026-12', 12);
  const entries = months.flatMap(m => [
    { id: `pay-${m}`, date: `${m}-01`, amount: 90000, type: 'INCOME', category: 'Salary', description: 'NEFT/NORTHWIND LABS PVT LTD', account: HDFC, field: 'IN-001' },
    { id: `sip-${m}`, date: `${m}-05`, amount: 5000, type: 'EXPENSE', category: 'Investment', description: 'NACH/DR/MF SIP/SAMPLE FUND', account: HDFC, field: 'OUT-054' },
    { id: `food-${m}`, date: `${m}-10`, amount: 60000, type: 'EXPENSE', category: 'Groceries', description: 'DMART', account: HDFC, field: 'OUT-001' },
  ]);
  const anchors = { [HDFC]: { bank: 'HDFC Bank', last4: '1234', opening: 50000, asOf: '2026-01-01' } };
  const wallet = valuations => L.bookWallet({ entries, anchors, valuations, today: '2026-12-31' });
  const event = (wb, id) => { const e = wb.events.find(x => x.id === `value:${id}`); return e ? [e.field, e.status, (e.delta ?? e.amount) / 100] : null; };
  const month = (wb, m, to) => { const b = L.worthBridge(wb, `${m}-01`, to); return [b.surplus, b.unrealised, b.added, b.holds]; };
  const short = n => `₹${n}`;

  // Ten payments of ₹5,000 are in the entries by 31 Oct; the CAS of that day says ₹4,00,000 in all, the one of 30 Nov ₹4,13,000.
  const wb = wallet([cas('nov', 'mutualFund', 413000, '2026-11-30'), cas('oct', 'mutualFund', 400000, '2026-10-31')]);
  eq('no problems', wb.problems, []);
  eq('the first CAS: what the books didn\'t hold is a balance added, from a statement', event(wb, 'oct'), ['ADJ-001', 'reconciled', 350000]);
  eq('…so October isn\'t a gain', [month(wb, '2026-10', '2026-10-31'), L.worthChangeWords(L.worthBridge(wb, '2026-10-01', '2026-10-31'), 'in October', short)],
    [[30000, 0, 350000, true], 'Up ₹30000 in October, not counting +₹350000 of balances added']);
  eq('the next CAS: beyond that month\'s payment, a change in value', [event(wb, 'nov'), month(wb, '2026-11', '2026-11-30')], [['ADJ-002', 'reconciled', 8000], [30000, 8000, 0, true]]);
  eq('payments since the last CAS count at what they cost', L.balances(wb.postings, '2026-12-31').get('asset:holding:mutualFund') / 100, 418000);
  const worth = (w, day) => L.netWorth(w, day).assets.lines.filter(l => l.key !== 'Cash and bank').map(l => [l.label, l.amount, l.basis, l.asOf, l.status]);
  eq('…and the line stays the CAS\'s: its day, and out of date by it', [worth(wb, '2026-12-31'), worth(wb, '2027-01-05')],
    [[['Mutual funds and shares', 418000, 'Statement', '2026-11-30', 'reconciled']], [['Mutual funds and shares', 418000, 'Statement', '2026-11-30', 'stale']]]);
  eq('no CAS yet: at cost, on the last payment\'s day', worth(wallet([]), '2026-12-31'), [['Mutual funds and shares', 60000, 'Cost', '2026-12-05', 'confirmed']]);
  const byRule = entries.map(e => (e.id.startsWith('sip-') ? { ...e, field: undefined, merchant: 'SAMPLE FUND' } : e));
  const named = L.bookWallet({ entries: byRule, anchors, today: '2026-12-31', valuations: [cas('nov', 'mutualFund', 413000, '2026-11-30')], rules: [{ id: 'r', match: 'sample fund', kind: 'investment', out: 'OUT-054', account: 'asset:holding:mutualFund:sample-fund', accountLabel: 'Sample fund' }] });
  eq('a fund they named: the CAS values the kind together, so its line is the CAS\'s too', [named.problems, [...L.balances(named.postings, '2026-12-31')].filter(([k]) => /mutualFund/.test(k)).map(([k, v]) => [k, v / 100]), worth(named, '2026-12-31')],
    [[], [['asset:holding:mutualFund:sample-fund', 60000], ['asset:holding:mutualFund', 358000]], [['Mutual funds and shares', 418000, 'Statement', '2026-11-30', 'reconciled']]]);
  const fd = { id: 'd1', account: 'asset:holding:bankFd:sample-fd', label: 'Sample FD', principal: 100000, rate: 7.1, start: '2026-01-10', maturity: '2027-01-10' };
  const deposit = L.bookWallet({ entries: [], anchors: {}, deposits: [fd], today: '2026-12-31', valuations: [{ id: 'v-fd', account: fd.account, label: 'Sample FD', value: 100000, date: fd.start, basis: 'statement' }] });
  eq('a deposit: the day its interest was last added, not the day it was placed', worth(deposit, '2026-12-31').map(l => [l[0], l[3], l[4]]), [['Fixed deposits', '2026-12-31', 'estimated']]);
  eq('twelve months: what the entries say, then each CAS\'s value', L.worthTrend(wb, months).slice(8).map(t => [t.month, t.total]),
    [['2026-09', 320000], ['2026-10', 700000], ['2026-11', 738000], ['2026-12', 768000]]);

  const less = wallet([cas('low', 'mutualFund', 48000, '2026-10-31')]);
  eq('a first CAS that says less than the entries put in: a change in value', [event(less, 'low'), less.problems], [['ADJ-002', 'reconciled', -2000], []]);
  const same = wallet([cas('a', 'mutualFund', 50000, '2026-10-31'), cas('b', 'mutualFund', 56000, '2026-11-30')]);
  eq('a first CAS that agrees with the entries: the next one is still a change in value', [event(same, 'a'), event(same, 'b')], [null, ['ADJ-002', 'reconciled', 1000]]);
  const own = wallet([{ id: 'mine', account: 'asset:holding:mutualFund', value: 60000, date: '2026-09-30', basis: 'estimate' }, cas('c', 'mutualFund', 66000, '2026-10-31')]);
  eq('after a value they set themselves, a CAS is a change in value; theirs stays one too', [event(own, 'mine'), event(own, 'c')], [['ADJ-002', 'estimated', 15000], ['ADJ-002', 'reconciled', 1000]]);
  const both = wallet([cas('f', 'mutualFund', 400000, '2026-10-31'), cas('s', 'shares', 150000, '2026-11-30')]);
  eq('each kind has its own first CAS', [event(both, 'f'), event(both, 's')], [['ADJ-001', 'reconciled', 350000], ['ADJ-001', 'reconciled', 150000]]);
}

// ── What the policies say ──────────────────────────────────────────────────
{
  const policies = read('site/src/components/site/LegalPage.tsx');
  const says = re => (policies.match(re) ?? []).length;
  eq('the Privacy Policy: a CAS\'s value and date from 1.15.2, and nobody asked for a price', says(/From version 1\.15\.2, your mutual funds, shares, ETFs and bonds keep the value and date in your CAS, and the app asks no one for their prices\./g), 1);
  eq('…and what 1.15.0 and 1.15.1 did, as past', [says(/Versions 1\.15\.0 and 1\.15\.1 fetched prices on your device/g), says(/values the mutual funds a CAS lists at their latest NAVs/g)], [1, 0]);
  eq('…and what\'s kept from a CAS, without the units after each transaction that only past prices used',
    [says(/from a CAS, each fund’s or security’s name, ISIN, units, price and value, and its cost where the CAS gives one; from the AIS/g), says(/units held after each transaction/g)], [1, 0]);
  eq('the Cookies page: exchange rates only', [says(/The web app fetches public exchange rates; before version 1\.15\.2 it also asked mf\.captnemo\.in/g), says(/and, from version 1\.15\.0, the NAVs of the funds/g)], [1, 0]);
}

console.log(`${checks - failures} of ${checks} price checks passed`);
if (failures) { console.log(`${failures} failed`); process.exit(1); }
