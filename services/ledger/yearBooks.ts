// ═══════════════════════════════════════════════════════════════
// A BUSINESS'S OR AN HUF'S BOOKS FROM THE LEDGER (1.15.0)
// ═══════════════════════════════════════════════════════════════
//
// The owner (3 Dec 2026): business and HUF profiles go "on the ledger with
// business fields (Sales, Fees received, Purchases, Salaries & wages, GST,
// TDS, Capital, Drawings); Books, Cash flow and Net worth read from it".
// Books (services/books.ts, from 1.13.0) read the entries by category; from
// 1.15.0 the year's figures come from the postings, so Books, Vault's Cash
// flow and Net worth agree to the paisa: income gross of TDS, refunds off
// the expense they came back to, an EMI's interest as the lender split it,
// and the owner's money (capital in, drawings out) apart from profit.
//
// The same YearBooks shape, so Books' screen, its CSV and the presumptive
// schemes (services/presumptive.ts) read it unchanged. Paise throughout.
//
// Pure, no React or Firebase: the check scripts run it in Node.

import type { BookLine, YearBooks } from '../books';
import type { Posting } from './engine';
import type { Field } from './fields';
import { fieldLabel, FIELD_BY_CODE } from './fields';
import { cashFlow, type ReportBook } from './reports';

/** Income that isn't the business's receipts: interest, dividends, rent, gifts and support, an insurance claim. */
const OTHER_INCOME = new Set(['IN-007', 'IN-008', 'IN-009', 'IN-010', 'IN-011', 'IN-012', 'IN-013', 'IN-014', 'IN-015', 'IN-016', 'IN-017', 'IN-018', 'IN-051', 'X-RFIN']);
/** Taxes kept apart from the expenses: GST, TDS deposited, income tax, property tax. */
const TAXES = new Set(['B-GST', 'B-TDS', 'OUT-046', 'OUT-047']);
const CASH = 'liquid:cash';

const monthIndex = (m: string): number => Number(m.slice(0, 4)) * 12 + Number(m.slice(5, 7)) - 1;

/** One financial year's books from the ledger (`fy`: its first month, YYYY-04), as of `today`. */
export function ledgerYearBooks(book: ReportBook & { chart?: ReadonlyMap<string, Field> }, fy: string, today: string): YearBooks {
  const y = Number(fy.slice(0, 4));
  const from = `${y}-04-01`, to = `${y + 1}-03-31`;
  const fieldOf = (code: string | undefined) => (code ? book.chart?.get(code) ?? FIELD_BY_CODE.get(code) : undefined);
  const nameOf = (code: string | undefined) => { const f = fieldOf(code); return f ? fieldLabel(f) : 'Other'; };

  const byEvent = new Map<string, Posting[]>();
  let first = '', last = '';
  for (const p of book.postings) {
    if (p.date < from || p.date > to) continue;
    const list = byEvent.get(p.event);
    if (list) list.push(p); else byEvent.set(p.event, [p]);
    // The months with entries: an account's opening balance isn't one.
    if (p.field === 'ADJ-001') continue;
    const m = p.date.slice(0, 7);
    if (!first || m < first) first = m;
    if (!last || m > last) last = m;
  }

  const receipts = new Map<string, BookLine>(), otherIncome = new Map<string, BookLine>(), expenses = new Map<string, BookLine>(), taxes = new Map<string, BookLine>();
  const add = (m: Map<string, BookLine>, label: string, paise: number) => {
    if (paise === 0) return;
    const l = m.get(label);
    if (l) { l.amount += paise; l.count++; } else m.set(label, { label, amount: paise, count: 1 });
  };
  let cashReceipts = 0, capital = 0, drawings = 0;
  for (const ps of byEvent.values()) {
    const intoCash = ps.some(p => p.account.key === CASH && p.dr > 0);
    for (const p of ps) {
      const code = p.account.type;
      if (p.account.cls === 'income') {
        const paise = p.cr - p.dr;
        if (OTHER_INCOME.has(code ?? '')) add(otherIncome, nameOf(code), paise);
        else {
          add(receipts, code === 'IN-053' ? 'Other receipts' : nameOf(code), paise);
          if (intoCash) cashReceipts += paise;
        }
      } else if (p.account.cls === 'expense') {
        add(TAXES.has(code ?? '') ? taxes : expenses, code === 'OUT-090' ? 'Other expenses' : nameOf(code), p.dr - p.cr);
      } else if (p.account.key === 'equity:capital') {
        capital += p.cr - p.dr;
      } else if (p.account.key === 'equity:drawings') {
        drawings += p.dr - p.cr;
      }
    }
  }
  const sorted = (m: Map<string, BookLine>) => [...m.values()].filter(l => l.amount !== 0).sort((a, b) => b.amount - a.amount || a.label.localeCompare(b.label));
  const sum = (ls: readonly BookLine[]) => ls.reduce((s, l) => s + l.amount, 0);
  const r = sorted(receipts), oi = sorted(otherIncome), ex = sorted(expenses), tx = sorted(taxes);
  const totals = { receipts: sum(r), otherIncome: sum(oi), expenses: sum(ex), taxes: sum(tx) };
  const profit = totals.receipts + totals.otherIncome - totals.expenses;
  const cf = cashFlow(book, from, today < to ? today : to);
  const p = (rupees: number) => Math.round(rupees * 100);
  return {
    fy,
    span: first ? { from: first, to: last } : null,
    closed: monthIndex(today.slice(0, 7)) >= monthIndex(fy) + 12,
    receipts: r, otherIncome: oi, expenses: ex, refunds: 0, taxes: tx, totals, cashReceipts, profit,
    cash: {
      operating: profit - totals.taxes,
      investing: { bought: p(cf.investing.bought), sold: p(cf.investing.sold) },
      financing: { capital, drawings, borrowed: p(cf.financing.borrowed), repaid: p(cf.financing.repaid) },
      other: { in: p(cf.lending.recovered), out: p(cf.lending.given) },
      // Every rupee in less every rupee out: the accounts' change, without balances added (an opening, a count).
      net: p(cf.closing - cf.opening - cf.added),
    },
  };
}
