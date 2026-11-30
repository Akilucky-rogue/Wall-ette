/**
 * The money calculators (after 1.9.0): the same seven as the website's
 * Resources (site/src/lib/calculators.ts), inside the app on the web and
 * Android, so nobody is sent to the website for them. Same sums, same limits:
 * blank, negative or non-finite amounts count as zero; amounts stop at
 * ₹1,00,00,00,00,000 (1e12); durations are whole months. Nothing here is
 * saved. Checked by scripts/check-calculators.mjs.
 */

/** A typed amount as a number: blank, negative, non-finite or not a number is 0; at most 1e12. */
export const safe = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(1e12, Math.max(0, n)) : 0;
};

/** Left to spend: money received − spent so far − bills still to come − savings still to set aside (may go below 0). */
export const leftToSpend = (income: number, spent: number, bills: number, savings: number): number =>
  safe(income) - safe(spent) - safe(bills) - safe(savings);

/** 50/30/20: needs, wants, and savings or extra debt repayment. */
export const split503020 = (income: number): [number, number, number] => {
  const i = safe(income);
  return [i * 0.5, i * 0.3, i * 0.2];
};

/** Emergency fund: the buffer (essential expenses × whole months) and what's still to build. */
export const emergencyFund = (expenses: number, months: number, saved: number): { target: number; toBuild: number } => {
  const target = safe(expenses) * Math.floor(safe(months));
  return { target, toBuild: Math.max(0, target - safe(saved)) };
};

/** Savings goal: the monthly contribution over whole months (none: null), with no returns assumed. */
export const savingsGoal = (target: number, saved: number, months: number): number | null => {
  const n = Math.floor(safe(months));
  return n > 0 ? Math.max(0, safe(target) - safe(saved)) / n : null;
};

/** Subscriptions' combined yearly cost: monthly ones × 12, yearly ones once. */
export const subscriptionsYearly = (items: readonly { amount: number; yearly: boolean }[]): number =>
  items.reduce((sum, i) => sum + safe(i.amount) * (i.yearly ? 1 : 12), 0);

/**
 * A fixed-rate EMI on a reducing balance: P × r ÷ (1 − (1 + r)^−n), r the
 * annual rate ÷ 1,200; at 0% P ÷ n. No months: null.
 */
export function emi(principal: number, annualRate: number, months: number): number | null {
  const p = safe(principal);
  const n = Math.floor(safe(months));
  const r = safe(annualRate) / 1200;
  if (!n) return null;
  return r ? (p * r) / -Math.expm1(-n * Math.log1p(r)) : p / n;
}

/**
 * Salary in hand for FY 2026–27, simplified (as the website's): a resident
 * under 60 with salary income only, gross cash salary up to ₹50 lakh (above
 * that: null). New regime: ₹75,000 standard deduction, slabs 0/5/10/15/20/25/30%
 * at ₹4/8/12/16/20/24 lakh, no tax to ₹12 lakh taxable with marginal relief
 * above it. Old regime: ₹50,000 standard deduction plus the deductions given,
 * slabs 0/5/20/30% at ₹2.5/5/10 lakh, no tax to ₹5 lakh taxable. 4% cess on
 * both. In hand a month = (gross − tax − payroll deductions) ÷ 12.
 */
export function salaryInHand(gross: number, deductions: number, payroll: number, newRegime: boolean): { tax: number; taxable: number; monthly: number } | null {
  const g = safe(gross);
  if (g > 5_000_000) return null;
  const taxable = Math.max(0, g - (newRegime ? 75_000 : 50_000) - (newRegime ? 0 : safe(deductions)));
  const bands: [number, number][] = newRegime
    ? [[400_000, 0], [800_000, 0.05], [1_200_000, 0.1], [1_600_000, 0.15], [2_000_000, 0.2], [2_400_000, 0.25], [Infinity, 0.3]]
    : [[250_000, 0], [500_000, 0.05], [1_000_000, 0.2], [Infinity, 0.3]];
  let tax = 0;
  let previous = 0;
  for (const [ceiling, rate] of bands) {
    tax += Math.max(0, Math.min(taxable, ceiling) - previous) * rate;
    previous = ceiling;
  }
  if (newRegime) tax = taxable <= 1_200_000 ? 0 : Math.min(tax, taxable - 1_200_000);
  else if (taxable <= 500_000) tax = 0;
  tax *= 1.04;
  return { tax, taxable, monthly: (g - tax - safe(payroll)) / 12 };
}

/** ₹ to the nearest rupee, Indian grouping: "₹1,23,456"; below zero "−₹500". */
export const rupees = (n: number): string =>
  `${n < 0 ? '−' : ''}₹${Math.round(Math.abs(n)).toLocaleString('en-IN')}`;
