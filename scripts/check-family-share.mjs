#!/usr/bin/env node
/**
 * What a member shares with their family (services/familyShare.ts, 1.9.0):
 *   - spent, in and spending by category equal the member's own Pulse
 *     (analyzePulse) to the paisa, with payee rules, own transfers and Cash
 *     applied the same way
 *   - money to Family payees: to the household's other members (their names)
 *     or to family outside it
 *   - "every entry": day, payee as Vault shows it, category, amount, kind;
 *     nothing else
 *   - which months: from the month chosen, at most 12; what to write and
 *     what to delete when the choice changes
 *   - the rules' limits: 60 categories (the rest as Other), 3,000 entries
 *   - telling whether a month changed since it was written
 *
 * Usage: node scripts/check-family-share.mjs
 */
import { build } from 'esbuild'; // installed with Vite
import { mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
process.env.TZ = 'Asia/Kolkata';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
// Built where Node finds the firebase package the store imports.
const outDir = join(root, 'node_modules', '.cache', 'check-family-share');
mkdirSync(outDir, { recursive: true });
const bundle = join(outDir, 'share.mjs');
await build({
  stdin: {
    contents: [
      "export * from './services/familyShare.ts';",
      "export { analyzePulse } from './services/pulseAnalysis.ts';",
      "export { flowClassifier } from './services/spend.ts';",
      "export { prettyMerchant } from './services/analyticsService.ts';",
    ].join('\n'),
    resolveDir: root, loader: 'ts',
  },
  outfile: bundle, bundle: true, platform: 'node', format: 'esm', logLevel: 'error',
  external: ['firebase', 'firebase/*'],
});
const S = await import(pathToFileURL(bundle).href);

let failures = 0;
let checks = 0;
const eq = (label, actual, expected) => {
  checks++;
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a !== e) { failures++; console.log(`  FAIL ${label}: got ${a}, expected ${e}`); }
};

// ── Which months ──
eq('from September', S.shareMonths('2026-09', '2026-11-30'), ['2026-09', '2026-10', '2026-11']);
eq('this month', S.shareMonths('2026-11', '2026-11-01'), ['2026-11']);
eq('never more than 12', S.shareMonths('2024-01', '2026-11-30'), ['2025-12', '2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11']);
eq('across the new year', S.shareMonths('2026-11', '2027-01-02'), ['2026-11', '2026-12', '2027-01']);
eq('a month not yet begun here', S.shareMonths('2026-12', '2026-11-30'), []);
eq('sharing nothing: delete all', S.sharePlan({ share: 'none', shareFrom: '2026-09', today: '2026-11-30', shared: ['2026-09', '2026-10'] }), { write: [], remove: ['2026-09', '2026-10'] });
eq('a later first month: delete the earlier', S.sharePlan({ share: 'totals', shareFrom: '2026-11', today: '2026-11-30', shared: ['2026-09', '2026-10', '2026-11'] }), { write: ['2026-11'], remove: ['2026-09', '2026-10'] });
eq('an earlier one: write more', S.sharePlan({ share: 'entries', shareFrom: '2026-10', today: '2026-11-30', shared: ['2026-11'] }), { write: ['2026-10', '2026-11'], remove: [] });
eq('a month older than 12 goes', S.sharePlan({ share: 'totals', shareFrom: '2025-11', today: '2026-11-30', shared: ['2025-11', '2025-12'] }).remove, ['2025-11']);

// ── The household ──
eq('a member by full name', S.isHousehold('MR PRIYA RAO', ['Priya Rao']), true);
eq('in another order', S.isHousehold('RAO PRIYA', ['Priya Rao']), true);
eq('an initial is left out', S.isHousehold('Ravi Kumar', ['Ravi K']), true);
eq('part of a word isn\'t a name', S.isHousehold('ASHOK STORES', ['Asha']), false);
eq('one of the names missing', S.isHousehold('PRIYA SHARMA', ['Priya Rao']), false);
eq('nobody else in the family', S.isHousehold('PRIYA RAO', []), false);
eq('a name of one letter matches nothing', S.isHousehold('A B C', ['A']), false);

// ── A month, against Pulse ──
let n = 0;
const t = (date, amount, type, category, merchant, extra = {}) => ({ id: `t${++n}`, date, amount, type, category, merchant, note: 'private note', accountLast4: '1234', ...extra });
const wallet = [
  t('2026-11-01', 80000, 'INCOME', 'Salary', 'ACME TECHNOLOGIES PVT LTD'),
  t('2026-11-03', 1234.56, 'EXPENSE', 'Groceries', 'UPI/DMART/9876543210@ybl/Groceries'),
  t('2026-11-05', 20000, 'EXPENSE', 'Rent', 'KAPOOR HOMES'),
  t('2026-11-07', 450.1, 'EXPENSE', 'Dining', 'ZOMATO'),
  t('2026-11-08', 10000, 'EXPENSE', 'Transfer', 'UPI/PRIYA RAO/priya@okhdfc'),
  t('2026-11-09', 5000, 'EXPENSE', 'Transfer', 'UPI/MOM/mom@oksbi'),
  t('2026-11-10', 3000, 'EXPENSE', 'Transfer', 'TO OWN ACCOUNT'),
  t('2026-11-11', 2000, 'INCOME', 'Refund', 'AMAZON REFUND'),
  t('2026-10-30', 999, 'EXPENSE', 'Groceries', 'DMART'),
  t('2026-11-12', 15000, 'EXPENSE', 'Investment', 'ZERODHA'),
];
const rules = [
  { id: 'r1', match: 'priya rao', kind: 'family' },
  { id: 'r2', match: 'mom', kind: 'family' },
];
const flowOf = S.flowClassifier(rules, new Set(), { ownPairs: new Map([['t7', 'x']]) });
const counted = wallet.filter(x => flowOf(x).flow !== 'moved');
const base = { member: 'uidA', month: '2026-11', counted, ledger: wallet, flowOf, household: ['Priya Rao'], updatedAt: '2026-11-30T00:00:00.000Z' };
const m = S.monthShare({ ...base, level: 'totals' });
const pulse = S.analyzePulse({ counted, month: new Date(2026, 10, 1), now: new Date(2026, 10, 30), money: v => String(v) });
eq('spent as Pulse has it, in paise', m.spent, Math.round(pulse.spent * 100));
eq('in as Pulse has it, in paise', m.in, Math.round(pulse.cameIn * 100));
eq('spent', m.spent, 123456 + 2000000 + 45010);
eq('in: salary and the refund', m.in, 8000000 + 200000);
eq('to the household: Priya', m.household, 1000000);
eq('to family outside it: Mom', m.family, 500000);
eq('by category, biggest first', m.byCategory, { Rent: 2000000, Groceries: 123456, Dining: 45010 });
eq('totals carry no entries', 'entries' in m, false);
eq('the fields of a month', Object.keys(m), ['member', 'month', 'level', 'spent', 'in', 'family', 'household', 'byCategory', 'updatedAt']);

const e = S.monthShare({ ...base, level: 'entries' });
eq('every entry: the same totals', [e.spent, e.in, e.family, e.household], [m.spent, m.in, m.family, m.household]);
eq('the entries, newest first', e.entries.map(x => [x.d, x.k, x.a]), [
  ['2026-11-11', 'i', 200000], ['2026-11-09', 'f', 500000], ['2026-11-08', 'h', 1000000], ['2026-11-07', 's', 45010],
  ['2026-11-05', 's', 2000000], ['2026-11-03', 's', 123456], ['2026-11-01', 'i', 8000000],
]);
eq('each entry: day, payee, category, amount, kind only', e.entries.every(x => JSON.stringify(Object.keys(x)) === '["d","p","c","a","k"]'), true);
eq('payees as Vault shows them, no UPI handles', e.entries.some(x => /@|9876543210/.test(x.p)), false);
eq('payee as Vault has it', e.entries.find(x => x.d === '2026-11-03').p, S.prettyMerchant('UPI/DMART/9876543210@ybl/Groceries'));
eq('no own transfers, investments or other months', e.entries.length, 7);
eq('nothing private travels', JSON.stringify(e).includes('private note') || JSON.stringify(e).includes('1234"'), false);

// The household by a payee rule's name, though the narration differs.
const byRule = S.monthShare({ ...base, level: 'totals', ledger: [t('2026-11-15', 700, 'EXPENSE', 'Transfer', 'IMPS P2A 1234 PRIYA RAO SBIN')], counted: [] });
eq('a Family rule naming a member', byRule.household, 70000);
const noHousehold = S.monthShare({ ...base, level: 'totals', household: [] });
eq('a family of one: everything is sent to family', [noHousehold.family, noHousehold.household], [1500000, 0]);

// ── Limits ──
const many = Array.from({ length: 70 }, (_, i) => t('2026-11-20', i + 1, 'EXPENSE', `Cat${String(i).padStart(2, '0')}`, 'SHOP'));
const capped = S.monthShare({ ...base, level: 'totals', counted: many, ledger: many, household: [] });
eq('60 categories at most', Object.keys(capped.byCategory).length, 60);
eq('the rest as Other', capped.byCategory.Other, (1 + 11) * 11 / 2 * 100);
eq('nothing lost', Object.values(capped.byCategory).reduce((s, v) => s + v, 0), capped.spent);
const lots = Array.from({ length: 3100 }, (_, i) => t(`2026-11-${String(1 + (i % 28)).padStart(2, '0')}`, 10, 'EXPENSE', 'Snacks', 'SHOP'));
const kept = S.monthShare({ ...base, level: 'entries', counted: lots, ledger: lots, household: [] });
eq('3,000 entries at most', kept.entries.length, 3000);
eq('the newest kept', kept.entries[0].d, '2026-11-28');
eq('totals still count all', kept.spent, 3100 * 1000);
const odd = S.monthShare({ ...base, level: 'totals', counted: [t('2026-11-02', 5, 'EXPENSE', '', 'X'), t('2026-11-02', 6, 'EXPENSE', '__name__', 'Y')], ledger: [], household: [] });
eq('categories Firestore takes', odd.byCategory, { name: 600, Uncategorised: 500 });

// ── Changed since written? ──
const later = { ...m, updatedAt: '2026-12-01T00:00:00.000Z' };
eq('a new time alone: the same', S.shareSignature(later), S.shareSignature(m));
eq('another amount: changed', S.shareSignature({ ...m, byCategory: { ...m.byCategory, Rent: 1 } }) === S.shareSignature(m), false);
const reordered = Object.fromEntries(Object.entries(m).reverse());
reordered.byCategory = Object.fromEntries(Object.entries(m.byCategory).reverse());
eq('the same content in another order: the same', S.shareSignature(reordered), S.shareSignature(m));
eq('an entry changed: changed', S.shareSignature({ ...e, entries: e.entries.map((x, i) => (i ? x : { ...x, p: 'Other' })) }) === S.shareSignature(e), false);

console.log(failures ? `\n${failures} of ${checks} family share checks failed` : `\nAll ${checks} family share checks passed`);
process.exit(failures ? 1 : 0);
