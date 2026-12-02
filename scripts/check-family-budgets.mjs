#!/usr/bin/env node
/**
 * Household budgets (services/familyBudgets.ts, from 1.10.0).
 *
 * Checks that:
 *   - budgets read from a family document keep only spending categories on
 *     the app's list, whole paise above zero and within ₹1,000 crore, twenty
 *     at most; anything else is left out
 *   - the categories firestore.rules allows are exactly the app's
 *     (BUDGET_CATEGORIES), so the owner can save every one the app offers
 *     and nothing else
 *   - amounts typed in rupees become whole paise
 *   - the household's spending by category adds every shared month up, to
 *     the paisa, on 300 random households, and each budget's line (spent,
 *     left, how full, over or nearly) and the totals follow from it
 *   - the fullest budgets come first; nearly used up from 80%, over only
 *     past the budget
 *   - the mark for how far through the month is right in long and short
 *     months and leap years, and absent for other months
 *   - suggestions put what the household spent most on first, never a
 *     category already budgeted or one that isn't spending
 *
 * Usage (after `npm ci`):
 *   node scripts/check-family-budgets.mjs
 *
 * Exits with code 1 if any check fails.
 */
import { build } from 'esbuild'; // installed with Vite
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'wallette-family-budgets-'));
const entry = join(tmp, 'entry.ts');
writeFileSync(entry, [
  `export * from ${JSON.stringify(join(root, 'services/familyBudgets.ts'))};`,
  `export { CATEGORIES, BUSINESS_CATEGORIES } from ${JSON.stringify(join(root, 'types.ts'))};`,
].join('\n'));
const bundle = join(tmp, 'family-budgets.mjs');
await build({ entryPoints: [entry], outfile: bundle, bundle: true, platform: 'node', format: 'esm', logLevel: 'error' });
const m = await import(pathToFileURL(bundle).href);
rmSync(tmp, { recursive: true, force: true });

let failures = 0;
let checks = 0;
const eq = (label, actual, expected) => {
  checks++;
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a !== e) { failures++; console.log(`  FAIL ${label}: got ${a}, expected ${e}`); }
};

// ── What's kept ─────────────────────────────────────────────────────────────
eq('kept as saved', m.asFamilyBudgets({ Groceries: 1500000, Rent: 2200000 }), { Groceries: 1500000, Rent: 2200000 });
eq('not a map', [m.asFamilyBudgets(null), m.asFamilyBudgets([1, 2]), m.asFamilyBudgets('x')], [{}, {}, {}]);
eq('only spending categories on the list', m.asFamilyBudgets({ Salary: 100, 'Transfer Out': 100, Medicine: 100, Uncategorized: 100, Groceries: 100 }), { Groceries: 100 });
eq('whole paise above zero', m.asFamilyBudgets({ Groceries: 10.5, Rent: 0, Dining: -100, Fuel: '500', Gas: NaN, Water: 200 }), { Water: 200 });
eq('within ₹1,000 crore', m.asFamilyBudgets({ Rent: 100_000_000_001, Groceries: 100_000_000_000 }), { Groceries: 100_000_000_000 });
const many = Object.fromEntries(m.BUDGET_CATEGORIES.slice(0, 25).map((c, i) => [c, (i + 1) * 100]));
eq('twenty at most, the first ones', Object.keys(m.asFamilyBudgets(many)), m.BUDGET_CATEGORIES.slice(0, 20));
eq('Cash Withdrawal and Other can have one', m.asFamilyBudgets({ 'Cash Withdrawal': 500000, Other: 100 }), { 'Cash Withdrawal': 500000, Other: 100 });

// ── The rules allow the same categories ─────────────────────────────────────
{
  const rules = readFileSync(join(root, 'firestore.rules'), 'utf8');
  const block = /function familyBudgets\(b\)[\s\S]*?hasOnly\(\[([\s\S]*?)\]\)/.exec(rules);
  const listed = block ? [...block[1].matchAll(/'([^']+)'/g)].map(x => x[1]) : [];
  eq("firestore.rules' categories are the app's", listed, [...m.BUDGET_CATEGORIES]);
  eq('and twenty at most there too', /b\.size\(\) <= 20/.test(rules), true);
  const notSpending = m.CATEGORIES.filter(c => !m.BUDGET_CATEGORIES.includes(c));
  eq('income, transfers, adjustments and a business\'s own have none', notSpending, ['Salary', 'Freelance', 'Bonus', 'Interest Income', 'Dividend', 'Investment Returns', 'Redemption proceeds', 'Rental Income', 'Refunds', 'Investment', 'Transfer Out', 'Transfer In', 'Cash Deposit', 'Adjustment', ...m.BUSINESS_CATEGORIES, 'Uncategorized']);
}

// ── Typed amounts ───────────────────────────────────────────────────────────
eq('rupees to paise', [m.budgetPaise(15000), m.budgetPaise(99.99), m.budgetPaise(0.004), m.budgetPaise(-5), m.budgetPaise(NaN), m.budgetPaise(1e13)], [1500000, 9999, 0, 0, 0, 100_000_000_000]);

// ── The household against its budgets ───────────────────────────────────────
{
  const months = [
    { byCategory: { Groceries: 812000, Rent: 2200000, Dining: 386000 } },
    { byCategory: { Groceries: 645050, Dining: 520000, Education: 980100 } },
    { byCategory: {} },
    {},
  ];
  const by = m.householdByCategory(months);
  eq('spending added up', Object.fromEntries(by), { Groceries: 1457050, Rent: 2200000, Dining: 906000, Education: 980100 });
  const lines = m.budgetLines({ Groceries: 1500000, Rent: 2200000, Dining: 800000, Utilities: 400000, Education: 1000000 }, by);
  eq('the fullest first', lines.map(l => l.category), ['Dining', 'Rent', 'Education', 'Groceries', 'Utilities']);
  eq('over past the budget only', lines.map(l => l.state), ['over', 'near', 'near', 'near', 'ok']);
  eq('left, below zero when over', lines.map(l => l.left), [-106000, 0, 19900, 42950, 400000]);
  eq('the totals', m.budgetTotals(lines), { budget: 5900000, spent: 5543150, over: 1, near: 3 });
  eq('nearly used up from 80%', m.budgetLines({ Rent: 1000 }, new Map([['Rent', 800]]))[0].state, 'near');
  eq('… not before', m.budgetLines({ Rent: 1000 }, new Map([['Rent', 799]]))[0].state, 'ok');
  eq('a budget with nothing spent', m.budgetLines({ Pets: 50000 }, new Map())[0], { category: 'Pets', budget: 50000, spent: 0, left: 50000, used: 0, state: 'ok' });
  eq('none, no lines', m.budgetLines({}, by), []);
}

// Random households: the lines and totals follow from the months, to the paisa.
let seed = 7;
const random = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
let good = 0;
for (let run = 0; run < 300; run++) {
  const members = 1 + Math.floor(random() * 6);
  const months = Array.from({ length: members }, () => ({
    byCategory: Object.fromEntries(m.BUDGET_CATEGORIES.filter(() => random() < 0.3).map(c => [c, Math.floor(random() * 5_000_000)])),
  }));
  const budgets = m.asFamilyBudgets(Object.fromEntries(m.BUDGET_CATEGORIES.filter(() => random() < 0.25).map(c => [c, 1 + Math.floor(random() * 6_000_000)])));
  const by = m.householdByCategory(months);
  const lines = m.budgetLines(budgets, by);
  const totals = m.budgetTotals(lines);
  const spent = (c) => months.reduce((s, x) => s + (x.byCategory[c] ?? 0), 0);
  const right = lines.length === Object.keys(budgets).length
    && lines.every(l => l.spent === spent(l.category) && l.left === l.budget - l.spent && l.state === (l.spent > l.budget ? 'over' : l.spent >= 0.8 * l.budget ? 'near' : 'ok'))
    && lines.every((l, i) => i === 0 || lines[i - 1].used >= l.used)
    && totals.budget === Object.values(budgets).reduce((s, v) => s + v, 0)
    && totals.spent === Object.keys(budgets).reduce((s, c) => s + spent(c), 0);
  if (right) good++;
}
eq('300 random households, to the paisa', good, 300);

// ── How far through the month ───────────────────────────────────────────────
eq('the 15th of a 30-day month', m.monthProgress('2026-11', '2026-11-15'), 0.5);
eq('the 1st of December', m.monthProgress('2026-12', '2026-12-01'), 1 / 31);
eq('February in a leap year', m.monthProgress('2028-02', '2028-02-29'), 1);
eq('February otherwise', m.monthProgress('2027-02', '2027-02-14'), 0.5);
eq('another month has none', m.monthProgress('2026-11', '2026-12-01'), null);

// ── Suggestions ─────────────────────────────────────────────────────────────
{
  const by = new Map([['Fuel', 410000], ['Education', 980100], ['Salary', 9_000_000], ['Groceries', 1457050], ['Medicine', 640000]]);
  const s = m.budgetSuggestions({ Groceries: 1500000 }, by);
  eq('what the household spent on first', s.slice(0, 2), ['Education', 'Fuel']);
  eq('never budgeted ones, income, or names off the list', [s.includes('Groceries'), s.includes('Salary'), s.includes('Medicine')], [false, false, false]);
  eq('then the rest of the list, once each', [s.length, new Set(s).size], [m.BUDGET_CATEGORIES.length - 1, m.BUDGET_CATEGORIES.length - 1]);
}

console.log(`\n${checks - failures}/${checks} household budget checks passed.`);
if (failures) process.exit(1);
