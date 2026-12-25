#!/usr/bin/env node
/**
 * Prices on the phone (1.15.0), with made-up prices (nothing is fetched):
 *   - reading what the sources send: mf.captnemo.in's NAVs (the latest and
 *     every day's), AMFI's NAVAll.txt (by either ISIN of a scheme)
 *   - the price book: each ISIN's month-ends for 13 months and its latest;
 *     a price on a day (the latest on or before it)
 *   - price moves: what a CAS's units gained or lost since its day, at each
 *     month's end and the latest price's day, each from the last; booked as
 *     a change in value of the kind (Estimated), Net worth saying "Prices"
 *   - past values: each of the last 12 months' ends before a CAS's day at
 *     that month's NAVs, with the units the CAS's history says were held;
 *     none for a kind without every holding's history, or a month missing
 *     a price
 *   - what's asked of whom (made-up answers, nothing fetched): a phone reads
 *     AMFI's whole-market file for the latest NAVs and tells the per-fund
 *     source a fund's ISIN once for its history, then about once a month;
 *     the web asks the per-fund source for each fund daily; data saver
 *     skips the whole-market file
 *   - shares, ETFs, bonds and gold bonds (from 1.15.2, the owner: 25 Dec
 *     2026): no exchange is asked for a price, no app code names one's site,
 *     and the closes an earlier version kept are gone
 *
 * Usage (after `npm ci`):
 *   node scripts/check-prices.mjs
 *
 * Exits with code 1 if any check fails.
 */
import { build } from 'esbuild'; // installed with Vite
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'wallette-prices-'));
const entry = join(tmp, 'entry.ts');
writeFileSync(entry, [
  `export * from ${JSON.stringify(join(root, 'services', 'prices', 'sources.ts'))};`,
  `export * from ${JSON.stringify(join(root, 'services', 'prices', 'priceBook.ts'))};`,
  `export { loadPrices, refreshPrices, savePrices } from ${JSON.stringify(join(root, 'services', 'prices', 'fetchPrices.ts'))};`,
  `export { bookWallet } from ${JSON.stringify(join(root, 'services', 'ledger', 'wallet.ts'))};`,
  `export { balances } from ${JSON.stringify(join(root, 'services', 'ledger', 'engine.ts'))};`,
  `export { netWorth } from ${JSON.stringify(join(root, 'services', 'ledger', 'reports.ts'))};`,
].join('\n'));
const bundle = join(tmp, 'prices.mjs');
await build({ entryPoints: [entry], outfile: bundle, bundle: true, platform: 'node', format: 'esm', logLevel: 'error', define: { 'import.meta.env.PROD': 'true' } });
// A device's storage, as a phone keeps it: what an earlier version left, with BSE's closes of a share in it.
const kept0 = new Map([
  ['walletOwnComputer', '1'],
  ['prices_v1_u1', JSON.stringify({ book: { INE000A01011: { '2026-12-03': 2975.4 }, INF000K01AA1: { '2026-12-03': 1860.5 } }, fetched: { funds: '2026-12-03', listed: '2026-12-03', months: ['2026-11-30'] } })],
]);
globalThis.localStorage = {
  getItem: k => kept0.get(k) ?? null, setItem: (k, v) => { kept0.set(k, String(v)); }, removeItem: k => { kept0.delete(k); },
  key: i => [...kept0.keys()][i] ?? null, get length() { return kept0.size; },
};
const P = await import(pathToFileURL(bundle).href);
rmSync(tmp, { recursive: true, force: true });

let checks = 0, failures = 0;
const eq = (label, got, want) => {
  checks++;
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g !== w) { failures++; console.log(`  FAIL ${label}:\n    got      ${g}\n    expected ${w}`); }
};

// ── What the sources send ──────────────────────────────────────────────────
eq('days: each way a source writes one', ['03-Dec-2026', '03-12-2026', '20261203', '2026-12-03', '3-Dec-26'].map(P.isoDay), ['2026-12-03', '2026-12-03', '2026-12-03', '2026-12-03', null]);
eq('captnemo: every day\'s NAV and the latest, from a day on', P.readCaptnemo({
  ISIN: 'INF000K01AA1', name: 'Sample Flexi Cap Fund', nav: 1860.5, date: '2026-12-03',
  historical_nav: [['2025-10-31', 1500.1], ['2025-11-28', 1520.25], ['2026-11-30', 1850.1234], ['2026-12-02', 'x']],
}, '2025-11-01'), { '2025-11-28': 1520.25, '2026-11-30': 1850.1234, '2026-12-03': 1860.5 });
eq('captnemo: not a fund', [P.readCaptnemo(null), P.readCaptnemo({ error: 'not found' })], [{}, {}]);
const NAVALL = `Scheme Code;ISIN Div Payout/ ISIN Growth;ISIN Div Reinvestment;Scheme Name;Net Asset Value;Date

Open Ended Schemes(Equity Scheme - Flexi Cap Fund)

Sample Mutual Fund

100001;INF000K01AA1;-;Sample Flexi Cap Fund - Regular Plan - Growth;1,860.5000;03-Dec-2026
100002;INF000K01BB1;INF000K01BB2;Sample Flexi Cap Fund - IDCW;25.12;03-Dec-2026
100003;INF000K01CC1;-;Another Fund;N.A.;03-Dec-2026`;
eq('AMFI: the ISINs asked for, by either column', P.readAmfiNavAll(NAVALL, new Set(['INF000K01AA1', 'INF000K01BB2', 'INF000K01CC1', 'INF999'])), {
  INF000K01AA1: ['2026-12-03', 1860.5], INF000K01BB2: ['2026-12-03', 25.12],
});
eq('urls', [P.captnemoUrl('INF000K01AA1'), P.AMFI_NAV_URL], ['https://mf.captnemo.in/nav/INF000K01AA1', 'https://portal.amfiindia.com/spages/NAVAll.txt']);

// ── The price book ─────────────────────────────────────────────────────────
eq('month ends after a day, to a day', [P.monthEndsBetween('2026-09-15', '2026-12-04'), P.monthEndsBetween('2026-11-30', '2026-11-30'), P.monthEnd('2028-02')],
  [['2026-09-30', '2026-10-31', '2026-11-30'], [], '2028-02-29']);
const kept = P.withPrices({ A: { '2025-06-30': 1, '2025-12-15': 9 } }, { A: { '2025-12-31': 10, '2026-11-27': 20, '2026-11-30': 21, '2026-12-02': 22, '2026-12-03': 23 } }, '2026-12-04');
eq('the book keeps each month\'s last day for 13 months and the latest', kept, { A: { '2025-12-31': 10, '2026-11-30': 21, '2026-12-03': 23 } });
eq('a price on a day: the latest on or before it, after a day', [P.priceOn(kept, 'A', '2026-12-01'), P.priceOn(kept, 'A', '2025-12-01'), P.priceOn(kept, 'A', '2026-12-01', '2026-11-30'), P.priceOn(kept, 'B', '2026-12-01')], [21, null, null, null]);

// ── Price moves after a CAS's day ──────────────────────────────────────────
const funds = { kind: 'mutualFund', held: 'soa', asOf: '2026-10-15', source: 'CAMS and KFintech', items: [
  { isin: 'INF000K01AA1', name: 'Sample Flexi Cap Fund', units: 100, price: 1800, value: 180000 },
  { isin: 'INF000K02BB2', name: 'Other Sample Liquid Fund', units: 20, price: 2800, value: 56000 },
] };
const shares = { kind: 'shares', held: 'demat', asOf: '2026-11-30', source: 'NSDL', items: [{ isin: 'INE000A01011', name: 'SAMPLE INDUSTRIES', units: 50, price: 2950, value: 147500 }] };
const book = {
  INF000K01AA1: { '2026-10-31': 1810, '2026-11-30': 1850, '2026-12-03': 1860 },
  INF000K02BB2: { '2026-10-31': 2805, '2026-12-03': 2820 },
  INE000A01011: { '2026-11-28': 2940, '2026-12-03': 2975.4 },
};
const moves = P.priceMoves([funds, shares], book, '2026-12-04');
eq('moves: each month\'s end and the latest day, each from the last; a price from before the CAS isn\'t used', moves.map(m => [m.id, m.delta]), [
  ['price:mutualFund:2026-10-31', 1100], ['price:mutualFund:2026-11-30', 4000], ['price:mutualFund:2026-12-03', 1300], ['price:shares:2026-12-03', 1270],
]);
eq('moves: none without prices', P.priceMoves([funds], {}, '2026-12-04'), []);
const wb = P.bookWallet({ entries: [], anchors: {}, valuations: [
  { id: 'cas-mf', account: 'asset:holding:mutualFund', value: 236000, date: '2026-10-15', basis: 'statement', group: true },
  { id: 'cas-sh', account: 'asset:holding:shares', value: 147500, date: '2026-11-30', basis: 'statement', group: true },
], priceMoves: moves, today: '2026-12-04' });
const bal = P.balances(wb.postings, '2026-12-04');
eq('moves: booked as changes in value of the kind, the CAS\'s value first', [wb.problems, bal.get('asset:holding:mutualFund') / 100, bal.get('asset:holding:shares') / 100, -(bal.get('gain:unrealised') ?? 0) / 100],
  [[], 242400, 148770, 7670]);
const nw = P.netWorth(wb, '2026-12-04');
eq('moves: net worth says Prices, Estimated', nw.assets.lines.filter(l => l.key !== 'Cash and bank').map(l => [l.label, l.basis, l.status]), [['Mutual funds and shares', 'Prices', 'estimated']]);

// ── Past values before a CAS's day ─────────────────────────────────────────
const withHistory = { ...funds, asOf: '2026-12-01', items: [
  { ...funds.items[0], history: [['2026-04-01', 0], ['2026-04-05', 50], ['2026-08-05', 100]] },
  { ...funds.items[1], history: [['2026-04-01', 20]] },
] };
const navs = {
  INF000K01AA1: { '2026-04-30': 1500, '2026-05-29': 1520, '2026-08-31': 1700, '2026-09-30': 1720, '2026-10-30': 1790, '2026-11-30': 1850 },
  INF000K02BB2: { '2026-04-30': 2700, '2026-05-29': 2710, '2026-07-31': 2740, '2026-08-31': 2750, '2026-09-30': 2760, '2026-10-30': 2780, '2026-11-30': 2800 },
};
eq('past: each month\'s end at its NAVs with the units held then; a month missing a NAV left out', P.pastValues([withHistory], navs, '2026-12-04').map(v => [v.date, v.value, v.basis, v.group]), [
  ['2026-04-30', 129000, 'estimate', true], ['2026-05-31', 130200, 'estimate', true], ['2026-08-31', 225000, 'estimate', true],
  ['2026-09-30', 227200, 'estimate', true], ['2026-10-31', 234600, 'estimate', true], ['2026-11-30', 241000, 'estimate', true],
]);
eq('past: none for a kind with a holding without history', P.pastValues([withHistory, { ...shares, kind: 'mutualFund' }], navs, '2026-12-04'), []);
eq('past: not on a day a value was set already', P.pastValues([withHistory], navs, '2026-12-04', [{ id: 'x', account: 'asset:holding:mutualFund', value: 1, date: '2026-04-30', basis: 'estimate' }]).length, 5);
eq('wanted: the funds a CAS listed; what trades on an exchange keeps the CAS\'s value', P.fundIsins([funds, shares, { ...funds, items: [{ ...funds.items[0], isin: undefined }, { ...funds.items[1], units: 0 }] }]), ['INF000K01AA1', 'INF000K02BB2']);

// ── What's asked of whom ───────────────────────────────────────────────────
eq('last month end', ['2026-12-04', '2026-11-30', '2026-03-01', '2026-01-15'].map(P.lastMonthEnd), ['2026-11-30', '2026-11-30', '2026-02-28', '2025-12-31']);
const A = 'INF000K01AA1', B = 'INF000K02BB2';
eq('history: never asked, or the last month\'s end missing and asked before it ended', P.historyWanted([A, B], {
  [A]: { '2026-11-28': 1850, '2026-12-03': 1860 }, [B]: { '2026-10-30': 2780, '2026-12-03': 2810 },
}, { [A]: '2026-11-02', [B]: '2026-11-02' }, '2026-12-04'), [B]);
eq('history: asked since that month ended, so not again until the next', P.historyWanted([A, B], { [A]: {}, [B]: {} }, { [A]: '2026-12-01', [B]: '2026-11-30' }, '2026-12-04'), [B]);
eq('history: a fund never asked', P.historyWanted([A], {}, {}, '2026-12-04'), [A]);

const amfiFile = [
  'Scheme Code;ISIN Div Payout/ ISIN Growth;ISIN Div Reinvestment;Scheme Name;Net Asset Value;Date',
  'Open Ended Schemes(Equity Scheme - Large Cap Fund)', '', 'Made-up Mutual Fund', '',
  `100001;${A};-;Made-up Large Cap Fund - Direct Plan - Growth;1862.5000;03-Dec-2026`,
  `100002;${B};-;Made-up Flexi Cap Fund - Direct Plan - Growth;2811.0000;03-Dec-2026`,
].join('\n');
const nemo = isin => JSON.stringify({ ISIN: isin, date: '2026-12-03', nav: isin === A ? 1862.5 : 2811, historical_nav: [['2026-11-28', isin === A ? 1850 : 2800], ['2026-10-30', isin === A ? 1790 : 2780]] });
const fake = (answers) => {
  const asked = [];
  return { asked, get: async url => { asked.push(url.replace(/^https:\/\/([^/]+).*?([A-Z]{2}[A-Z0-9]{9}\d)?$/, (_, host, isin) => isin ? `${host} ${isin}` : host)); return answers(url); } };
};
const fundList = [{ ...funds, asOf: '2026-10-15' }];
const answers = url => url.includes('amfiindia') ? amfiFile : url.includes('captnemo') ? nemo(url.slice(-12)) : null;

let f = fake(answers);
let r = await P.refreshPrices(fundList, { book: {}, fetched: {} }, '2026-12-04', { get: f.get, native: true, saving: false });
eq('phone, first day: AMFI\'s file, then each fund\'s history once', [f.asked, r.book[A], r.fetched.asked], [
  ['portal.amfiindia.com', `mf.captnemo.in ${A}`, `mf.captnemo.in ${B}`],
  { '2026-10-30': 1790, '2026-11-28': 1850, '2026-12-03': 1862.5 },
  { [A]: '2026-12-04', [B]: '2026-12-04' },
]);
f = fake(answers);
const next = await P.refreshPrices(fundList, r, '2026-12-05', { get: f.get, native: true, saving: false });
eq('phone, next day: AMFI\'s file only, no ISIN sent', [f.asked, next.book[A]['2026-12-03']], [['portal.amfiindia.com'], 1862.5]);
f = fake(answers);
await P.refreshPrices(fundList, next, '2026-12-05', { get: f.get, native: true, saving: false });
eq('phone, same day again: nothing fetched', f.asked, []);
f = fake(answers);
r = await P.refreshPrices(fundList, { book: {}, fetched: {} }, '2026-12-04', { get: f.get, native: false, saving: false });
eq('web: the per-fund source for each fund (AMFI\'s file is closed to browsers)', f.asked, [`mf.captnemo.in ${A}`, `mf.captnemo.in ${B}`]);
f = fake(url => url.includes('amfiindia') ? null : answers(url));
await P.refreshPrices(fundList, { book: {}, fetched: { asked: { [A]: '2026-12-01', [B]: '2026-12-01' } } }, '2026-12-04', { get: f.get, native: true, saving: false });
eq('phone, AMFI\'s file not come: the per-fund source for each, as on the web', f.asked, ['portal.amfiindia.com', `mf.captnemo.in ${A}`, `mf.captnemo.in ${B}`]);
f = fake(answers);
await P.refreshPrices([...fundList, shares], { book: {}, fetched: { asked: { [A]: '2026-12-01', [B]: '2026-12-01' } } }, '2026-12-04', { get: f.get, native: true, saving: true });
eq('phone, data saver: no whole-market file, and funds asked for already this month wait', f.asked, []);

// ── No exchange's prices (from 1.15.2) ─────────────────────────────────────
f = fake(answers);
eq('phone, shares only: nobody is asked', [await P.refreshPrices([shares], { book: {}, fetched: {} }, '2026-12-04', { get: f.get, native: true, saving: false }), f.asked], [null, []]);
f = fake(answers);
r = await P.refreshPrices([...fundList, shares], { book: {}, fetched: {} }, '2026-12-04', { get: f.get, native: true, saving: false });
eq('phone, funds and shares: only the funds\' sources, and no price for the share', [f.asked, Object.keys(r.book).sort()], [['portal.amfiindia.com', `mf.captnemo.in ${A}`, `mf.captnemo.in ${B}`], [A, B]]);
eq('what an earlier version kept, BSE\'s closes in it: gone from the device', [P.loadPrices('u1'), [...kept0.keys()]], [{ book: {}, fetched: {} }, ['walletOwnComputer']]);
P.savePrices('u1', r);
eq('…and what\'s fetched now is kept and read back', P.loadPrices('u1').book, r.book);
const shareWorth = today => P.netWorth(P.bookWallet({ entries: [], anchors: {}, today, priceMoves: [], valuations: [
  { id: 'cas-sh', account: 'asset:holding:shares', value: 147500, date: '2026-11-30', basis: 'statement', group: true },
] }), today).assets.lines.map(l => [l.label, l.amount, l.basis, l.asOf, l.status]);
eq('shares in Net worth: the CAS\'s value and day, and out of date only once the next month\'s CAS is due', [shareWorth('2026-12-30'), shareWorth('2027-01-05')], [
  [['Mutual funds and shares', 147500, 'Statement', '2026-11-30', 'reconciled']], [['Mutual funds and shares', 147500, 'Statement', '2026-11-30', 'stale']],
]);
const files = dir => readdirSync(join(root, dir), { withFileTypes: true, recursive: true })
  .filter(d => d.isFile() && /\.(tsx?|mjs|java|swift)$/.test(d.name)).map(d => join(d.parentPath, d.name));
const naming = ['services', 'components', 'context', 'utils', 'functions/src', 'android/app/src/main/java', 'ios/App/App'].flatMap(files)
  .filter(f => /bseindia|nseindia|bhavcopy/i.test(readFileSync(f, 'utf8'))).map(f => f.slice(root.length + 1));
eq('no code in the apps or the server names an exchange\'s site or its price file', naming, []);

console.log(`${checks - failures} of ${checks} price checks passed`);
if (failures) { console.log(`${failures} failed`); process.exit(1); }
