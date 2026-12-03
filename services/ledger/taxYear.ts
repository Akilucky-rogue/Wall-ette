// ═══════════════════════════════════════════════════════════════
// THE TAX PACK FROM THE LEDGER (1.15.0)
// ═══════════════════════════════════════════════════════════════
//
// The tax pack (services/taxPack.ts, from 1.13.0) read a share's entries by
// their category and payee. From 1.15.0 the person's own device works it
// out from the ledger's postings by field, which knows more:
//
//   - income is gross: TDS taken off (on an entry, typed for the year, or
//     the AIS's) is a tax credit, and the TDS lines say how much, by kind;
//   - an EMI split by the lender's statement or interest certificate (or
//     the loan's schedule) gives home loan interest and principal apart;
//   - gains on what was sold, where the books know the cost;
//   - fields say what a payment was: a term or savings-linked policy, a
//     health policy, tuition, a donation, PPF; the payee says ELSS or NPS.
//
// Over the months given (a share's months of the year, or all twelve).
// Every line is still "possible": Form 16 (Form 130 from tax year 2026-27),
// the AIS and the CA decide what counts.
//
// Pure, no React or Firebase: the check scripts run it in Node.

import type { Nature, ShareEntry } from '../shareTypes';
import {
  actOf, sectionText, yearCover, yearText, type TaxGroup, type TaxKey, type TaxLine, type TaxPack,
} from '../taxPack';
import type { Posting } from './engine';
import type { Field } from './fields';
import { fieldLabel, FIELD_BY_CODE } from './fields';
import { TDS_KIND_NAME, tdsKindOfField, type TdsKind, type TdsYear } from './tds';
import { monthRange } from './reports';

/** How an event shows in a line: its payee, and where the money moved (an account's name, never its number). */
export interface EventText { payee: string; account?: string }

export interface TaxYearInput {
  postings: readonly Posting[];
  /** Every field the wallet books to, the person's own included. */
  chart?: ReadonlyMap<string, Field>;
  /** The financial year's first month (April). */
  fyStart: string;
  /** The months of the year to cover (YYYY-MM). */
  months: readonly string[];
  /** The year's TDS typed or read from the AIS, for each TDS line's source. */
  tds: readonly TdsYear[];
  /** An event's payee and account; null shows the field's name. */
  describe: (eventId: string) => EventText | null;
}

interface LedgerLineDef { key: TaxKey; group: TaxGroup; title: string; note: string }

/** The ledger's lines, in the order they're shown. */
const DEFS: LedgerLineDef[] = [
  { key: 'salary', group: 'income', title: 'Salary', note: 'Gross: what reached the bank and the tax deducted from it (the TDS lines). Form 16 (Form 130 from tax year 2026-27) has the employer\'s figures.' },
  { key: 'interest', group: 'income', title: 'Interest', note: 'Taxed as income, gross of any TDS. Savings account interest up to ₹10,000 may be deducted, or for those 60 and over interest on any deposit up to ₹50,000.' },
  { key: 'dividends', group: 'income', title: 'Dividends', note: 'Taxed as income, gross of any TDS.' },
  { key: 'rentIn', group: 'income', title: 'Rent received', note: 'Taxed as income from house property: 30% of it less property tax paid is deducted as standard.' },
  { key: 'fees', group: 'income', title: 'Fees, sales and business receipts', note: 'Receipts from work outside a job or from a business, gross of any TDS: the gross receipts business or profession income starts from.' },
  { key: 'invested', group: 'investments', title: 'Investments bought', note: 'For capital gains later: each purchase\'s date and cost.' },
  { key: 'redeemed', group: 'investments', title: 'Investments sold or redeemed', note: 'What came back. The gain is taxed, not the amount.' },
  { key: 'gains', group: 'investments', title: 'Gains on what was sold', note: 'Where the books know the cost: what came back over it. The fund\'s or broker\'s capital gains statement has the taxable gain, short and long term.' },
  { key: 'savings', group: 'deductions', title: 'Life insurance, PPF, ELSS, tuition', note: 'Up to ₹1,50,000 a year in all, with provident fund from salary and home loan principal. Tuition for up to two children\'s full-time education.' },
  { key: 'nps', group: 'deductions', title: 'NPS, your own', note: 'Up to ₹50,000 more, beyond the ₹1,50,000.' },
  { key: 'health', group: 'deductions', title: 'Health insurance', note: 'Up to ₹25,000 a year for yourself and family (₹50,000 if 60 or over), and more for parents.' },
  { key: 'homeInterest', group: 'deductions', title: 'Home loan interest', note: 'Up to ₹2,00,000 a year for a home you live in. Split from EMIs by the lender\'s statement or certificate, or the loan\'s schedule (an estimate until the lender\'s papers are in).' },
  { key: 'homePrincipal', group: 'deductions', title: 'Home loan principal', note: 'Counts within the ₹1,50,000. The lender\'s certificate has the year\'s figure.' },
  { key: 'rentPaid', group: 'deductions', title: 'Rent paid', note: 'For HRA, or the deduction for rent without HRA: rent receipts, and the landlord\'s PAN if the year\'s rent is over ₹1,00,000.' },
  { key: 'donations', group: 'deductions', title: 'Donations', note: 'Only to approved funds and charities, with their receipt.' },
  { key: 'insurance', group: 'deductions', title: 'Other insurance, to check', note: 'Premiums kept as other insurance. One may be health insurance; motor and travel insurance don\'t count.' },
  { key: 'taxPaid', group: 'tax', title: 'Tax paid', note: 'Advance or self-assessment tax paid from the account: the challan says for which year.' },
  { key: 'taxRefund', group: 'tax', title: 'Tax refunds', note: 'A refund of tax isn\'t income; interest paid with it is (in Interest).' },
  ...(['salary', 'interest', 'dividend', 'rent', 'fees', 'other'] as TdsKind[]).map(kind => ({
    key: `tds-${kind}` as TaxKey, group: 'tds' as TaxGroup, title: `TDS on ${kind === 'other' ? 'other income' : TDS_KIND_NAME[kind].toLowerCase()}`,
    note: 'Tax taken off before the money reached you: a credit against the year\'s tax. The AIS (and Form 26AS) is what will be credited; where one was read, the year\'s figure is its.',
  })),
];

const INCOME: ReadonlyMap<string, TaxKey> = new Map([
  ...['IN-001', 'IN-002', 'IN-003', 'IN-004'].map(c => [c, 'salary'] as const),
  ...['IN-007', 'IN-008', 'IN-009', 'IN-010', 'X-RFIN'].map(c => [c, 'interest'] as const),
  ...['IN-011', 'IN-012'].map(c => [c, 'dividends'] as const),
  ...['IN-013', 'IN-014', 'IN-015'].map(c => [c, 'rentIn'] as const),
  ...['IN-005', 'IN-006', 'B-SAL', 'B-FEE'].map(c => [c, 'fees'] as const),
]);
const BOUGHT = new Set(['OUT-052', 'OUT-053', 'OUT-054', 'OUT-055', 'OUT-056', 'OUT-057', 'OUT-058', 'OUT-059', 'OUT-061', 'OUT-062', 'OUT-063']);
const SOLD = new Set(['IN-019', 'IN-020', 'IN-021', 'IN-022', 'IN-023', 'IN-024', 'IN-025', 'IN-026', 'IN-027', 'IN-033']);
const EXPENSE: ReadonlyMap<string, TaxKey> = new Map([
  ['OUT-025', 'health'], ['OUT-005', 'rentPaid'], ['OUT-045', 'donations'], ['OUT-029', 'insurance'], ['OUT-046', 'taxPaid'], ['OUT-080', 'homeInterest'],
]);
/** Policies and tuition kept by field, with the reason the line shows. */
const SAVINGS_FIELD: ReadonlyMap<string, string> = new Map([
  ['OUT-026', 'Term life'], ['OUT-027', 'Savings-linked policy'], ['OUT-030', 'Tuition'],
]);
const NPS = /\bnps\b|national pension|pension system|\bpran\b/i;
const VPF = /\bvpf\b|voluntary provident/i;
const ELSS = /\belss\b|long term equity|tax ?saver|tax ?saving/i;
/** A home loan's liability, whatever the lender. */
const HOME_LOAN = new Set(['L-001']);
/** Moves of a loan's balance that aren't repayments: an opening, the lender's correction, interest added. */
const NOT_REPAID = new Set(['ADJ-001', 'ADJ-009', 'ADJ-010']);

const NATURE: Readonly<Record<string, Nature>> = {
  income: 'income', expense: 'spending', 'asset-swap': 'investment', repayment: 'loan', borrowing: 'loan', contra: 'refund',
};

/** The financial year as "2026-27", the TDS records' way. */
const yearKey = (fyStart: string): string => `${fyStart.slice(0, 4)}-${String(Number(fyStart.slice(0, 4)) + 1).slice(2)}`;

/** A financial year's tax pack from the ledger's postings, over `months` of it. */
export function ledgerTaxPack(i: TaxYearInput): TaxPack {
  const act = actOf(i.fyStart);
  const cover = yearCover(i.fyStart, i.months);
  const inMonths = new Set(cover.covered ? i.months : []);
  const fieldOf = (code: string): Field | undefined => i.chart?.get(code) ?? FIELD_BY_CODE.get(code);
  const byEvent = new Map<string, Posting[]>();
  for (const p of i.postings) {
    if (!inMonths.has(p.date.slice(0, 7))) continue;
    const list = byEvent.get(p.event);
    if (list) list.push(p); else byEvent.set(p.event, [p]);
  }

  const lines = new Map<TaxKey, TaxLine>(DEFS.map(d => [d.key, {
    key: d.key, group: d.group, title: d.title, section: sectionText(d.key, act), note: d.note, total: 0, entries: [],
  }]));
  const year = yearKey(i.fyStart);
  const sourceOf = (kind: TdsKind): string =>
    i.tds.some(t => t.year === year && t.kind === kind && t.source === 'ais') ? 'From your AIS'
      : i.tds.some(t => t.year === year && t.kind === kind && t.source === 'typed') ? 'Typed for the year' : '';

  const put = (key: TaxKey, ps: readonly Posting[], paise: number, t: 'i' | 'o', why?: string) => {
    if (paise <= 0) return;
    const first = ps[0];
    const f = fieldOf(first.field);
    const text = i.describe(first.event);
    const e: ShareEntry = {
      id: first.event.slice(0, 120),
      d: first.date,
      p: (text?.payee || (f ? fieldLabel(f) : first.field)).slice(0, 80),
      c: f ? fieldLabel(f) : first.field,
      n: (f && NATURE[f.nature]) ?? 'other',
      a: paise,
      t,
    };
    if (text?.account) e.ac = text.account;
    const line = lines.get(key)!;
    line.total += paise;
    line.entries.push(why ? { e, why } : { e });
  };

  for (const ps of byEvent.values()) {
    const code = ps[0].field;
    const text = i.describe(ps[0].event);
    const payee = text?.payee ?? '';
    // Income by field, gross (the TDS lines say what was taken off).
    const incomeBy = new Map<TaxKey, number>();
    for (const p of ps) {
      if (p.account.cls !== 'income') continue;
      const key = INCOME.get(p.account.type ?? '');
      if (key) incomeBy.set(key, (incomeBy.get(key) ?? 0) + p.cr - p.dr);
    }
    for (const [key, paise] of incomeBy) put(key, ps, paise, 'i');
    // Spending and the tax paid by field (cleared EMIs' interest included).
    const outBy = new Map<TaxKey, number>();
    for (const p of ps) {
      if (p.account.cls !== 'expense') continue;
      const key = EXPENSE.get(p.account.type ?? '');
      if (key) outBy.set(key, (outBy.get(key) ?? 0) + p.dr - p.cr);
      const why = SAVINGS_FIELD.get(p.account.type ?? '');
      if (why) put('savings', ps, p.dr - p.cr, 'o', why);
    }
    for (const [key, paise] of outBy) put(key, ps, paise, 'o');
    // Home loan principal: what came off a home loan, other than an opening or a correction.
    if (!NOT_REPAID.has(code)) {
      const principal = ps.reduce((s, p) => s + (p.account.cls === 'liability' && HOME_LOAN.has(p.account.type ?? '') ? p.dr - p.cr : 0), 0);
      if (principal > 0) put('homePrincipal', ps, principal, 'o');
    }
    // PPF, VPF and NPS (one field); ELSS by the payee.
    if (code === 'OUT-060') put(NPS.test(payee) ? 'nps' : 'savings', ps, eventAmount(ps), 'o', NPS.test(payee) ? undefined : VPF.test(payee) ? 'VPF' : 'PPF');
    if (code === 'OUT-054' && ELSS.test(payee)) put('savings', ps, eventAmount(ps), 'o', 'ELSS');
    if (BOUGHT.has(code)) put('invested', ps, eventAmount(ps), 'o');
    if (SOLD.has(code)) put('redeemed', ps, eventAmount(ps), 'i');
    if (code === 'IN-048') put('taxRefund', ps, eventAmount(ps), 'i');
    const gain = ps.reduce((s, p) => s + (p.account.key === 'gain:realised' ? p.cr - p.dr : 0), 0);
    if (gain > 0) put('gains', ps, gain, 'i');
    // TDS: a tax credit booked with income of a kind (or a refund's or filing's use of it, left out).
    if (code !== 'IN-048' && code !== 'ADJ-008') {
      const credit = ps.reduce((s, p) => s + (p.account.key === 'asset:tax-credit' ? p.dr - p.cr : 0), 0);
      if (credit > 0) {
        const incomeField = ps.find(p => p.account.cls === 'income')?.account.type ?? '';
        const kind = tdsKindOfField(incomeField) ?? 'other';
        const source = code === 'ADJ-007' ? sourceOf(kind) || 'For the year' : 'On the entry';
        put(`tds-${kind}` as TaxKey, ps, credit, 'o', source);
      }
    }
  }

  for (const l of lines.values()) l.entries.sort((a, b) => b.e.d.localeCompare(a.e.d) || b.e.a - a.e.a || a.e.id.localeCompare(b.e.id));
  // TDS lines only for kinds with some; the rest of the lines always, as the pack has them.
  const shown = [...lines.values()].filter(l => l.group !== 'tds' || l.entries.length > 0);
  return { fy: i.fyStart, act, year: yearText(i.fyStart), covered: cover.covered, full: cover.full, lines: shown };
}

/** What moved through the bank: the event's liquid (or card) leg. */
function eventAmount(ps: readonly Posting[]): number {
  const liquid = ps.filter(p => p.account.cls === 'liquid' || (p.account.cls === 'liability' && p.account.type === 'L-014'));
  const v = liquid.reduce((s, p) => s + Math.abs(p.dr - p.cr), 0);
  return v || Math.max(...ps.map(p => Math.max(p.dr, p.cr)));
}

/** The months of a financial year up to a day: all twelve once it's over. */
export function yearMonths(fyStart: string, today: string): string[] {
  const y = Number(fyStart.slice(0, 4));
  const out: string[] = [];
  for (let k = 0; k < 12; k++) {
    const m = k < 9 ? `${y}-${String(k + 4).padStart(2, '0')}` : `${y + 1}-${String(k - 8).padStart(2, '0')}`;
    if (monthRange(m).from > today) break;
    out.push(m);
  }
  return out;
}
