// ═══════════════════════════════════════════════════════════════
// HOUSEHOLD BUDGETS — the family's monthly budgets by category
// ═══════════════════════════════════════════════════════════════
//
// From 1.10.0 (docs/PLAN_1.9.0.md, "Household budgets"). Monthly budgets on
// the family, by category, set by its owner and seen by every member,
// against the spending the members share (each month's byCategory added
// up). Amounts in paise, as the family's months are. The owner's device
// writes them to the family document (familyStore setFamilyBudgets);
// firestore.rules (familyBudgets) checks their categories and count, and
// every device reads them through asFamilyBudgets.
//
// No React or Firebase imports: scripts/check-family-budgets.mjs runs it in
// Node.

import { BUSINESS_CATEGORIES, CATEGORIES } from '../types';

/** Categories that aren't spending, so a household can't budget them. */
const NOT_SPENDING: ReadonlySet<string> = new Set([
  'Salary', 'Freelance', 'Bonus', 'Interest Income', 'Dividend', 'Investment Returns', 'Redemption proceeds',
  'Rental Income', 'Refunds', 'Investment', 'Transfer Out', 'Transfer In', 'Cash Deposit', 'Adjustment', 'Uncategorized',
]);

/** A business's categories (from 1.13.0) are its own, not a household's. */
const BUSINESS: ReadonlySet<string> = new Set(BUSINESS_CATEGORIES);

/** The categories a household can budget, in the app's order. firestore.rules lists the same names. */
export const BUDGET_CATEGORIES: readonly string[] = CATEGORIES.filter(c => !NOT_SPENDING.has(c) && !BUSINESS.has(c));

export const FAMILY_BUDGETS = {
  /** Budgets a family keeps. */
  categories: 20,
  /** The most one can be: ₹1,000 crore, as the family's months allow. */
  maxPaise: 100_000_000_000,
} as const;

/** Category → paise. */
export type FamilyBudgets = Readonly<Record<string, number>>;

/**
 * Budgets as saved or about to be: categories on the list, whole paise above
 * zero and within the most; at most 20, the first ones given. Anything else
 * is left out, so a family document written by anything but the app can't
 * break the page.
 */
export function asFamilyBudgets(raw: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [c, v] of Object.entries(raw as Record<string, unknown>)) {
    if (Object.keys(out).length >= FAMILY_BUDGETS.categories) break;
    if (!BUDGET_CATEGORIES.includes(c)) continue;
    if (typeof v !== 'number' || !Number.isInteger(v) || v <= 0 || v > FAMILY_BUDGETS.maxPaise) continue;
    out[c] = v;
  }
  return out;
}

/** Whole paise from rupees as typed; 0 for nothing or less. */
export const budgetPaise = (rupees: number): number =>
  Number.isFinite(rupees) && rupees > 0 ? Math.min(FAMILY_BUDGETS.maxPaise, Math.round(rupees * 100)) : 0;

/** What the members who share spent in each category this month, every shared month added up, in paise. */
export function householdByCategory(months: readonly { byCategory?: Record<string, number> }[]): Map<string, number> {
  const by = new Map<string, number>();
  for (const m of months) {
    for (const [c, v] of Object.entries(m.byCategory ?? {})) {
      if (typeof v === 'number' && Number.isFinite(v) && v > 0) by.set(c, (by.get(c) ?? 0) + Math.round(v));
    }
  }
  return by;
}

export type BudgetState = 'ok' | 'near' | 'over';

/** From this share of a budget it's nearly used up: sand, as personal budgets are. */
export const NEAR = 0.8;

export interface BudgetLine {
  category: string;
  /** Paise. */
  budget: number;
  spent: number;
  /** budget − spent: below zero when over. */
  left: number;
  /** spent ÷ budget. */
  used: number;
  state: BudgetState;
}

/** Each budget with what the household spent in its category, the fullest first. */
export function budgetLines(budgets: FamilyBudgets, spentBy: ReadonlyMap<string, number>): BudgetLine[] {
  return Object.entries(budgets)
    .filter(([, b]) => b > 0)
    .map(([category, budget]): BudgetLine => {
      const spent = Math.max(0, Math.round(spentBy.get(category) ?? 0));
      const used = spent / budget;
      return { category, budget, spent, left: budget - spent, used, state: spent > budget ? 'over' : used >= NEAR ? 'near' : 'ok' };
    })
    .sort((a, b) => b.used - a.used || b.budget - a.budget || a.category.localeCompare(b.category));
}

/** The budgets together: what they allow, what was spent in their categories, how many are over or nearly. */
export function budgetTotals(lines: readonly BudgetLine[]): { budget: number; spent: number; over: number; near: number } {
  return lines.reduce(
    (t, l) => ({ budget: t.budget + l.budget, spent: t.spent + l.spent, over: t.over + (l.state === 'over' ? 1 : 0), near: t.near + (l.state === 'near' ? 1 : 0) }),
    { budget: 0, spent: 0, over: 0, near: 0 },
  );
}

/**
 * How far through a month a day is, 0 to 1: the mark on a budget's bar that
 * shows where spending would be if it went evenly. Null for a month that
 * isn't the one the day is in.
 */
export function monthProgress(month: string, today: string): number | null {
  if (today.slice(0, 7) !== month) return null;
  const [y, m] = month.split('-').map(Number);
  const days = new Date(y, m, 0).getDate();
  return Math.min(1, Number(today.slice(8, 10)) / days);
}

/**
 * Categories to offer for a new budget: the ones the household spent most
 * on this month first, then the rest of the list; none already budgeted.
 */
export function budgetSuggestions(budgets: FamilyBudgets, spentBy: ReadonlyMap<string, number>): string[] {
  const taken = new Set(Object.keys(budgets));
  const spent = [...spentBy.entries()]
    .filter(([c, v]) => v > 0 && BUDGET_CATEGORIES.includes(c) && !taken.has(c))
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([c]) => c);
  const seen = new Set(spent);
  return [...spent, ...BUDGET_CATEGORIES.filter(c => !taken.has(c) && !seen.has(c))];
}
