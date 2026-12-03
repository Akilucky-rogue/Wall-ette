// ═══════════════════════════════════════════════════════════════
// METRICS — what a set of postings adds up to (1.15.0)
// ═══════════════════════════════════════════════════════════════
//
// The booking framework's Checks, on any lines: one event's, a month's, a
// wallet's. All in paise.
//
//   income    Σ(Cr − Dr) over Income
//   spending  Σ(Dr − Cr) over Expense (a refund makes it smaller)
//   cash      Σ(Dr − Cr) over Asset (liquid)
//   worth     Σ(Dr − Cr) over Asset (liquid), Asset, Clearing and Liability
//   gains     Σ(Cr − Dr) over Gain/Loss (realised and unrealised)
//   equity    Σ(Cr − Dr) over Equity (opening balances; a business's capital
//             less drawings)
//
// I-1: the lines balance. I-5, the net worth bridge: worth = income −
// spending + gains + equity. With I-1 the bridge holds whenever every account
// has a class, so a broken bridge means an account outside the eight.

import { IN_NET_WORTH, type AccountClass } from './accounts';
import type { Line } from './templates';

export interface Measures {
  dr: number;
  cr: number;
  income: number;
  spending: number;
  cash: number;
  worth: number;
  gains: number;
  equity: number;
}

const CLASSES: ReadonlySet<AccountClass> = new Set<AccountClass>(['liquid', 'asset', 'clearing', 'liability', 'income', 'expense', 'gain', 'equity']);

export function measure(lines: Iterable<Line>): Measures {
  const m: Measures = { dr: 0, cr: 0, income: 0, spending: 0, cash: 0, worth: 0, gains: 0, equity: 0 };
  for (const l of lines) {
    m.dr += l.dr;
    m.cr += l.cr;
    const net = l.dr - l.cr;
    const cls = l.account.cls;
    if (cls === 'income') m.income -= net;
    else if (cls === 'expense') m.spending += net;
    else if (cls === 'gain') m.gains -= net;
    else if (cls === 'equity') m.equity -= net;
    if (cls === 'liquid') m.cash += net;
    if (IN_NET_WORTH.has(cls)) m.worth += net;
  }
  return m;
}

/** I-1 for one event: amounts are whole paise, each line is a debit or a credit, and they balance. */
export function balanced(lines: readonly Line[]): boolean {
  if (lines.length < 2) return false;
  let dr = 0, cr = 0;
  for (const l of lines) {
    if (!Number.isSafeInteger(l.dr) || !Number.isSafeInteger(l.cr) || l.dr < 0 || l.cr < 0) return false;
    if ((l.dr > 0) === (l.cr > 0)) return false;
    if (!CLASSES.has(l.account.cls)) return false;
    dr += l.dr;
    cr += l.cr;
  }
  return dr === cr;
}

/** I-5: net worth change = income − spending + gains + equity. */
export const bridgeHolds = (m: Measures): boolean => m.worth === m.income - m.spending + m.gains + m.equity;
