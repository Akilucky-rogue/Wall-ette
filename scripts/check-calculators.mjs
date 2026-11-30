#!/usr/bin/env node
/**
 * The money calculators (services/calculators.ts), the same sums as the
 * website's Resources (site/src/lib/calculators.ts):
 *   - typed amounts: blank, invalid, negative and infinite count as zero,
 *     capped at 1e12; durations are whole months
 *   - left to spend can go below zero; 50/30/20 splits; emergency fund and
 *     savings goal never ask for less than nothing
 *   - EMI: 0% and a known 12% loan, and on 300 random loans the reducing
 *     balance ends at zero and EMI × months − interest is the principal
 *   - salary in hand, FY 2026–27: new-regime rebate and marginal relief, the
 *     old regime's rebate, slab edges, cess, and the ₹50 lakh scope
 *   - the website's own test cases give the same answers
 *
 * Usage: node scripts/check-calculators.mjs
 * Exits with code 1 if any check fails.
 */
import { build } from 'esbuild'; // installed with Vite
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'wallette-calc-'));
const entry = join(tmp, 'entry.ts');
writeFileSync(entry, `export * from ${JSON.stringify(join(root, 'services', 'calculators.ts'))};\n`);
const bundle = join(tmp, 'calc.mjs');
await build({ entryPoints: [entry], outfile: bundle, bundle: true, platform: 'node', format: 'esm', logLevel: 'error' });
const C = await import(pathToFileURL(bundle).href);
rmSync(tmp, { recursive: true, force: true });

let failures = 0, checks = 0;
const ok = (label, cond, extra = '') => { checks++; if (!cond) { failures++; if (failures <= 30) console.log(`  FAIL ${label} ${extra}`); } };
const eq = (label, a, e) => ok(label, JSON.stringify(a) === JSON.stringify(e), `got ${JSON.stringify(a)}, expected ${JSON.stringify(e)}`);
const near = (label, a, e, tol = 1e-6) => ok(label, a !== null && Math.abs(a - e) <= tol, `got ${a}, expected ${e}`);

// Typed amounts
for (const v of ['', undefined, null, 'bad', -1, -Infinity, Infinity, NaN]) eq(`safe(${String(v)}) is 0`, C.safe(v), 0);
eq('safe: a number string', C.safe('1234.5'), 1234.5);
eq('safe: capped at 1e12', C.safe(5e12), 1e12);

// The website's test cases (site/src/lib/calculators.test.ts)
eq('left to spend', C.leftToSpend(50000, 20000, 10000, 5000), 15000);
eq('left to spend: a deficit shows', C.leftToSpend(100, 200, 0, 0), -100);
eq('50/30/20', C.split503020(50000), [25000, 15000, 10000]);
eq('EMI at 0%', C.emi(120000, 0, 12), 10000);
near('EMI at 12% for a year', C.emi(100000, 12, 12), 8884.8789, 1e-3);
eq('EMI: no months', C.emi(100000, 12, 0), null);
eq('savings goal: no months', C.savingsGoal(100, 0, 0), null);
eq('savings goal: a month', C.savingsGoal(100000, 10000, 9), 10000);
eq('savings goal: already there', C.savingsGoal(100, 200, 3), 0);
eq('subscriptions: monthly × 12, yearly once', C.subscriptionsYearly([{ amount: 99, yearly: false }, { amount: 449, yearly: true }]), 1637);
eq('subscriptions: none', C.subscriptionsYearly([]), 0);
eq('salary: new-regime rebate up to ₹12 lakh taxable', C.salaryInHand(1275000, 0, 0, true)?.tax, 0);
eq('salary: marginal relief just above', C.salaryInHand(1276000, 0, 0, true)?.tax, 1040);
eq('salary: above ₹50 lakh is out of scope', C.salaryInHand(5000001, 0, 0, true), null);
eq('salary: old-regime rebate to ₹5 lakh taxable', C.salaryInHand(550000, 0, 0, false)?.tax, 0);

// Whole months
eq('emergency fund: whole months only', C.emergencyFund(30000, 6.9, 50000), { target: 180000, toBuild: 130000 });
eq('emergency fund: already covered', C.emergencyFund(30000, 3, 500000), { target: 90000, toBuild: 0 });
eq('EMI: a part month is dropped', C.emi(120000, 0, 12.7), 10000);

// EMI on random loans: the balance reaches zero, and payments less interest are the principal
let seed = 7;
const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
for (let n = 0; n < 300; n++) {
  const p = Math.round(rnd() * 5_000_000) + 1000;
  const rate = Math.round(rnd() * 2400) / 100; // 0–24%
  const months = 1 + Math.floor(rnd() * 360);
  const m = C.emi(p, rate, months);
  let balance = p, interest = 0;
  for (let i = 0; i < months; i++) { const due = balance * rate / 1200; interest += due; balance = balance + due - m; }
  ok(`EMI loan ${n}: paid off (₹${p} at ${rate}% for ${months})`, Math.abs(balance) < 1e-4 * p, `balance left ${balance}`);
  near(`EMI loan ${n}: payments − interest = principal`, m * months - interest, p, 1e-4 * p);
}

// Salary: slab edges, cess and the old regime's deductions
const tax = (g, d, nr) => C.salaryInHand(g, d, 0, nr)?.tax;
near('new regime: ₹16 lakh taxable', tax(1675000, 0, true), (20000 + 40000 + 60000) * 1.04);
near('new regime: ₹25 lakh taxable', tax(2575000, 0, true), (20000 + 40000 + 60000 + 80000 + 100000 + 30000) * 1.04);
near('old regime: ₹10 lakh taxable', tax(1050000, 0, false), (12500 + 100000) * 1.04);
near('old regime: deductions lower the taxable income', tax(1200000, 150000, false), (12500 + 100000) * 1.04);
eq('new regime ignores old-regime deductions', tax(1675000, 150000, true), tax(1675000, 0, true));
const s = C.salaryInHand(1800000, 0, 21600, true);
near('in hand a month: (gross − tax − payroll) ÷ 12', s.monthly, (1800000 - s.tax - 21600) / 12);
// Marginal relief keeps the tax to the income above ₹12 lakh taxable (gross
// ₹12.75–13.46 lakh); cess then adds 4% of it, so there each extra rupee
// costs ₹1.04 and in hand dips by 4 paise a rupee, as the law works it out.
// Everywhere else more salary never means less in hand.
const inRelief = g => g > 1_275_000 && g < 1_345_590;
for (let n = 0; n < 400; n++) {
  const g = Math.round(rnd() * 4_999_000);
  const a = C.salaryInHand(g, 0, 0, true), b = C.salaryInHand(g + 1000, 0, 0, true);
  if (inRelief(g) || inRelief(g + 1000)) {
    if (inRelief(g) && inRelief(g + 1000)) near(`new regime ${n}: in the relief band, ₹40 a year less per ₹1,000 more`, (b.monthly - a.monthly) * 12, -40, 1e-6);
    continue;
  }
  ok(`new regime ${n}: more salary never means less in hand`, b.monthly >= a.monthly - 1e-9, `${g}: ${a.monthly} → ${b.monthly}`);
}
near('relief band: in hand at ₹13,00,000', C.salaryInHand(1300000, 0, 0, true).tax, 25000 * 1.04);

// Showing amounts
eq('rupees: Indian grouping', C.rupees(123456.4), '₹1,23,456');
eq('rupees: below zero', C.rupees(-500.6), '−₹501');
eq('rupees: zero', C.rupees(-0), '₹0');

console.log(`calculators: ${checks - failures}/${checks} checks passed`);
process.exit(failures ? 1 : 0);
