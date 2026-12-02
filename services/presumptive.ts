/**
 * Presumptive income (from 1.13.0; docs: "Plan Shared, profiles and money
 * terms" §4): a business's year as the presumptive schemes would take it,
 * from its Books (services/books.ts), for the owner and for a CA it's shared
 * with. Instead of working out profit from books of account, a small
 * business may declare a set share of its receipts as income:
 *
 *   A business   6% of receipts by bank (account payee cheque, bank transfer,
 *                UPI and other electronic modes), 8% of the rest; turnover up
 *                to ₹2 crore, or ₹3 crore when no more than 5% came in cash.
 *                For a resident individual, HUF or firm (not an LLP); not for
 *                a listed profession, commission or brokerage, or an agency
 *                business. Section 44AD of the 1961 Act; section 58, table
 *                Sl. No. 1 of the Income-tax Act, 2025.
 *   A profession 50% of gross receipts; up to ₹50 lakh, or ₹75 lakh when no
 *                more than 5% came in cash. For a resident individual or firm
 *                (not an LLP, and since 2021 not an HUF) in a listed
 *                profession: section 44AA(1)'s and the notified ones, now
 *                section 62(4)'s. Section 44ADA; section 58, Sl. No. 3.
 *
 * Either is the least declared: more may be claimed. Declaring less needs
 * books and an audit once total income is over the basic exemption limit;
 * a business that leaves its scheme can't come back for five years. The
 * higher limits (₹3 crore, ₹75 lakh) apply from FY 2023-24 (Finance Act,
 * 2023). A cheque or draft that isn't account payee counts as cash.
 *
 * Sources: incometaxindia.gov.in, sections 44AD, 44ADA, 58 and 62(4), and
 * the notifications under section 44AA(1) (authorised representative and
 * film artist, 1977; company secretary, 1992; information technology, 2001).
 *
 * What the app can tell: receipts are Books' (sales, fees and other
 * receipts; not interest, dividends or rent), and those into Cash are the
 * cash ones; everything into a bank account counts as received by bank.
 *
 * Amounts in paise. No React or Firebase imports: scripts/check-presumptive.mjs
 * runs it in Node.
 */
import type { YearBooks } from './books';
import type { BusinessDoes, BusinessForm } from './profileTypes';
import { actOf, type TaxAct } from './taxPack';

export type Scheme = 'business' | 'profession';

/** ₹ in paise. */
const CRORE = 1_00_00_000_00;
const LAKH = 1_00_000_00;

export const SCHEME_LIMITS: Record<Scheme, { base: number; raised: number }> = {
  business: { base: 2 * CRORE, raised: 3 * CRORE },
  profession: { base: 50 * LAKH, raised: 75 * LAKH },
};

/** The higher limits apply from FY 2023-24. */
const RAISED_FROM = '2023-04';

/** Each scheme's section, under the 1961 Act and under the 2025 Act (with the old number). */
const SECTIONS: Record<Scheme, [string, string]> = {
  business: ['Section 44AD', 'Section 58, Sl. No. 1 (was 44AD)'],
  profession: ['Section 44ADA', 'Section 58, Sl. No. 3 (was 44ADA)'],
};

/** The listed professions, as the Act the year falls under has them. */
export function professionsText(act: TaxAct): string {
  return act === '1961'
    ? 'legal, medical, engineering, architecture, accountancy, technical consultancy, interior decoration, information technology, company secretary, film artist or authorised representative'
    : 'legal, medical, engineering, architecture, accountancy, technical consultancy, interior decoration, information technology or company secretary, or one the Board notifies';
}

export interface SchemeResult {
  scheme: Scheme;
  section: string;
  /** The limit that applies this year, in paise. */
  limit: number;
  /** Whether that's the higher limit: no more than 5% came in cash (from FY 2023-24). */
  raised: boolean;
  /** Receipts are within it. */
  within: boolean;
  /** The least income declared under it, in paise. */
  deemed: number;
}

export interface Presumptive {
  fy: string;
  act: TaxAct;
  /** Whether the year is over; if not, these are the year so far. */
  closed: boolean;
  /** Books' receipts (turnover or gross receipts), in paise. */
  receipts: number;
  /** Of which into Cash. */
  cash: number;
  /** The rest: received by bank. */
  digital: number;
  /** Cash as a percent of receipts to a tenth, rounded up so a share over 5% never reads 5% (5.01% reads 5.1%). */
  cashPercent: number;
  /** Which schemes may fit, the likelier first; none for an LLP. */
  options: SchemeResult[];
  /** Books' profit, to set beside them. */
  profit: number;
  gst: boolean;
}

/** The schemes what a business does may fit: a practice is a profession; freelance work may be either. */
export function schemesFor(does: BusinessDoes, form: BusinessForm): Scheme[] {
  if (form === 'llp') return [];
  if (does === 'professional') return ['profession'];
  if (does === 'freelance') return ['profession', 'business'];
  return ['business'];
}

/** One scheme's limit and least income for a year's receipts. */
export function schemeResult(scheme: Scheme, fy: string, receipts: number, cash: number): SchemeResult {
  const act = actOf(fy);
  const { base, raised: higher } = SCHEME_LIMITS[scheme];
  // No more than 5% in cash raises the limit (from FY 2023-24); nothing received counts as within.
  const raised = fy >= RAISED_FROM && cash * 20 <= receipts;
  const limit = raised ? higher : base;
  const digital = receipts - cash;
  const deemed = scheme === 'profession' ? Math.round(receipts / 2) : Math.round((digital * 6 + cash * 8) / 100);
  return { scheme, section: SECTIONS[scheme][act === '1961' ? 0 : 1], limit, raised, within: receipts <= limit, deemed };
}

/** A business's year as the presumptive schemes would take it. */
export function presumptive(b: Pick<YearBooks, 'fy' | 'closed' | 'totals' | 'cashReceipts' | 'profit'>, w: { does: BusinessDoes; form: BusinessForm; gst?: boolean }): Presumptive {
  const receipts = Math.max(0, b.totals.receipts);
  const cash = Math.min(receipts, Math.max(0, b.cashReceipts));
  return {
    fy: b.fy,
    act: actOf(b.fy),
    closed: b.closed,
    receipts,
    cash,
    digital: receipts - cash,
    cashPercent: receipts > 0 ? Math.ceil((cash * 1000) / receipts) / 10 : 0,
    options: schemesFor(w.does, w.form).map(s => schemeResult(s, b.fy, receipts, cash)),
    profit: b.profit,
    gst: !!w.gst,
  };
}

/** "₹2 crore", "₹75 lakh". */
export function limitText(paise: number): string {
  if (paise % CRORE === 0) return `₹${paise / CRORE} crore`;
  return `₹${paise / LAKH} lakh`;
}

/** What a scheme takes as income, in words. */
export function rateText(scheme: Scheme): string {
  return scheme === 'profession' ? '50% of receipts' : '6% of receipts by bank, 8% of cash';
}

/** Who a scheme is for and what it asks, in a sentence or two. */
export function schemeNote(scheme: Scheme, act: TaxAct): string {
  return scheme === 'profession'
    ? `For ${professionsText(act)}. No expenses are set against it.`
    : "Not for one of the listed professions, commission or brokerage, or business as someone's agent. No expenses are set against it, and a business that opts in and then leaves can't come back for five years.";
}

/** The limit, and whether the receipts are within it. */
export function limitNote(r: SchemeResult, fy: string, closed: boolean): string {
  const { base, raised } = SCHEME_LIMITS[r.scheme];
  const rule = fy < RAISED_FROM ? limitText(base)
    : r.raised ? `${limitText(raised)}, as no more than 5% came in cash`
    : `${limitText(base)}, or ${limitText(raised)} with no more than 5% in cash`;
  return r.within
    ? `Within the limit${closed ? '' : ' so far'}: ${rule}.`
    : `Over the limit: ${rule}. The scheme isn't open this year.`;
}

// ── As CSV rows (section, line, amount) for Books' CSV ───────────────────────

/** Presumptive income as rows for Books' CSV. */
export function presumptiveRows(p: Presumptive): [string, string, number][] {
  const rows: [string, string, number][] = [
    ['Presumptive income', 'Receipts', p.receipts],
    ['Presumptive income', 'Received in cash', p.cash],
  ];
  for (const o of p.options) {
    rows.push(['Presumptive income', `${o.section}: ${rateText(o.scheme)} (${o.within ? 'within' : 'over'} the ${limitText(o.limit)} limit)`, o.deemed]);
  }
  return rows;
}
