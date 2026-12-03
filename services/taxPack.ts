/**
 * The tax pack (docs: "Plan Shared, profiles and money terms" §3): for a CA
 * someone shares Every entry with, one financial year's entries that may
 * matter for the return, worked out from the share's own entries (their
 * category, kind and payee, as the owner's Vault shows them):
 *
 *   Income       salary credited, interest, dividends, rent received, fees and sales
 *   Investments  bought; sold or redeemed (for capital gains)
 *   Possible deductions (the old tax regime only)
 *                life insurance, PPF, ELSS, Sukanya Samriddhi and tuition;
 *                NPS (own); health insurance; home loan EMIs; rent paid;
 *                donations; other insurance to check
 *   Tax          tax paid from the account; refunds
 *
 * Every line is "possible": the owner's categories decide what's found, and
 * Form 16 (Form 130 from tax year 2026-27), the AIS and the CA decide what
 * counts. Section numbers follow the Act the year falls under: the
 * Income-tax Act, 1961 up to FY 2025-26, and the Income-tax Act, 2025 from
 * tax year 2026-27 (in force from 1 April 2026), which renumbered them
 * (80C is section 123, 80D 126, 80TTA and 80TTB 153, 24(b) 22).
 *
 * No React or Firebase imports: scripts/check-tax-pack.mjs runs it in Node.
 */
import type { ShareEntry } from './shareTypes';

export type TaxGroup = 'income' | 'investments' | 'deductions' | 'tax' | 'tds';
/**
 * A line. From 1.15.0 the pack from the ledger (services/ledger/taxYear.ts)
 * adds gains on what was sold, home loan interest and principal apart (for
 * the entries' Home loan EMIs), and TDS by kind of income.
 */
export type TaxKey =
  | 'salary' | 'interest' | 'dividends' | 'rentIn' | 'fees'
  | 'invested' | 'redeemed' | 'gains'
  | 'savings' | 'nps' | 'health' | 'homeLoan' | 'homeInterest' | 'homePrincipal' | 'rentPaid' | 'donations' | 'insurance'
  | 'taxPaid' | 'taxRefund'
  | `tds-${'salary' | 'interest' | 'dividend' | 'rent' | 'fees' | 'other'}`;

export const TAX_GROUPS: { group: TaxGroup; title: string; note?: string }[] = [
  { group: 'income', title: 'Income' },
  { group: 'investments', title: 'Investments' },
  { group: 'deductions', title: 'Possible deductions', note: 'Only if the old tax regime is chosen: the default new regime allows none of these.' },
  { group: 'tax', title: 'Tax paid and refunds' },
  { group: 'tds', title: 'Tax deducted at source (TDS)', note: 'Credits against the year\'s tax, by kind of income. Income above is counted before them.' },
];

/** The Act a financial year falls under: the 1961 Act up to FY 2025-26, the 2025 Act from tax year 2026-27. */
export type TaxAct = '1961' | '2025';
export const actOf = (fyStart: string): TaxAct => (fyStart >= '2026-04' ? '2025' : '1961');

/** Each line's sections, in words: under the 1961 Act, and under the 2025 Act (with the old numbers). */
const SECTIONS: Partial<Record<TaxKey, [string, string]>> = {
  interest: ['Section 80TTA or 80TTB', 'Section 153 (was 80TTA, 80TTB)'],
  savings: ['Section 80C', 'Section 123 (was 80C)'],
  nps: ['Section 80CCD(1B)', 'Section 124 (was 80CCD(1B))'],
  health: ['Section 80D', 'Section 126 (was 80D)'],
  homeLoan: ['Sections 80C and 24(b)', 'Sections 123 and 22 (were 80C and 24(b))'],
  homeInterest: ['Section 24(b)', 'Section 22 (was 24(b))'],
  homePrincipal: ['Section 80C', 'Section 123 (was 80C)'],
  rentPaid: ['HRA, or section 80GG', 'HRA, or section 134 (was 80GG)'],
  donations: ['Section 80G', 'Section 133 (was 80G)'],
  insurance: ['Section 80D, if health', 'Section 126 (was 80D), if health'],
};

/** "Section 80C", or under the 2025 Act "Section 123 (was 80C)"; null where no section applies. */
export function sectionText(key: TaxKey, act: TaxAct): string | null {
  const s = SECTIONS[key];
  return s ? s[act === '1961' ? 0 : 1] : null;
}

interface LineDef { key: TaxKey; group: TaxGroup; title: string; note: (act: TaxAct) => string }

const LINES: LineDef[] = [
  { key: 'salary', group: 'income', title: 'Salary credited',
    note: act => `What reached the bank, after tax deducted at source. ${act === '1961' ? 'Form 16' : 'Form 130 (once Form 16)'} shows the gross pay and the tax deducted.` },
  { key: 'interest', group: 'income', title: 'Interest credited',
    note: () => 'Taxed as income. Savings account interest up to ₹10,000 may be deducted, or for those 60 and over interest on any deposit up to ₹50,000.' },
  { key: 'dividends', group: 'income', title: 'Dividends', note: () => 'Taxed as income; the company may have deducted tax.' },
  { key: 'rentIn', group: 'income', title: 'Rent received', note: () => 'Taxed as income from house property.' },
  { key: 'fees', group: 'income', title: 'Fees and sales',
    note: act => `Receipts from work outside a job or from a business: the gross receipts business or profession income starts from. A small business or a listed profession may declare a set share of them as income instead (${act === '1961' ? 'section 44AD or 44ADA' : 'section 58, was 44AD and 44ADA'}).` },
  { key: 'invested', group: 'investments', title: 'Investments bought', note: () => 'For capital gains later: each purchase\'s date and cost.' },
  { key: 'redeemed', group: 'investments', title: 'Investments sold or redeemed',
    note: () => 'The gain is taxed, not the amount: the broker\'s or fund\'s capital gains statement has it.' },
  { key: 'savings', group: 'deductions', title: 'Life insurance, PPF, ELSS, tuition',
    note: () => 'Up to ₹1,50,000 a year in all, with provident fund from salary and home loan principal. Tuition for up to two children\'s full-time education.' },
  { key: 'nps', group: 'deductions', title: 'NPS, your own', note: () => 'Up to ₹50,000 more, beyond the ₹1,50,000.' },
  { key: 'health', group: 'deductions', title: 'Health insurance',
    note: () => 'Up to ₹25,000 a year for yourself and family (₹50,000 if 60 or over), and more for parents.' },
  { key: 'homeLoan', group: 'deductions', title: 'Home loan EMIs',
    note: () => 'Principal may count within the ₹1,50,000; interest up to ₹2,00,000 a year for a home you live in. The lender\'s certificate splits them.' },
  { key: 'rentPaid', group: 'deductions', title: 'Rent paid',
    note: () => 'For HRA, or the deduction for rent without HRA: rent receipts, and the landlord\'s PAN if the year\'s rent is over ₹1,00,000.' },
  { key: 'donations', group: 'deductions', title: 'Donations', note: () => 'Only to approved funds and charities, with their receipt.' },
  { key: 'insurance', group: 'deductions', title: 'Other insurance, to check',
    note: () => 'Premiums whose payee doesn\'t say health or life. One may be health insurance; motor and travel insurance don\'t count.' },
  { key: 'taxPaid', group: 'tax', title: 'Tax paid', note: () => 'Advance or self-assessment tax paid from the account: the challan says for which year.' },
  { key: 'taxRefund', group: 'tax', title: 'Tax refunds', note: () => 'A refund of tax isn\'t income; interest paid with it is.' },
];

// ── What an entry may be ────────────────────────────────────────────────────

const LIFE = /\blici?\b(?!\s*(housing|hfl))|life insurance|\b(hdfc|sbi|max|kotak|kotak mahindra|tata aia|pnb metlife|bajaj allianz|canara hsbc|bharti axa|indiafirst|shriram|ageas federal|edelweiss tokio|future generali|reliance nippon|aviva|pramerica|aegon|exide|sahara) life\b|icici pru(dential)? life|aditya birla sun ?life insurance|star union dai-?ichi/i;
const PPF = /\bppf\b|public provident/i;
const ELSS = /\belss\b|long term equity/i;
const TAX_SAVER = /tax ?saver|tax ?saving/i;
const SUKANYA = /sukanya|\bssy\b/i;
const SCHOOL = /school|tuition|vidyalaya|vidyalay|college|university|convent/i;
const HEALTH_INSURER = /star health|niva bupa|max bupa|care health|religare health|manipal ?cigna|cigna ?ttk|aditya birla health|galaxy health|health insurance|medi ?claim/i;
const HEALTH_WORD = /health|medi ?claim/i;
const NPS = /\bnps\b|national pension|pension system|\bpran\b/i;
const HOME = /home ?loan|home ?fin|housing|lichfl|\bhfl\b|\bhfc\b/i;
const DONATION = /donation|pm ?cares|relief fund/i;
const TAX_PAID = /\bcbdt\b|income ?tax|advance ?tax|self ?assessment|tin ?nsdl|\boltas\b|\bitns\b|e-?pay ?tax|tax ?payment|challan ?28[01]/i;
const TAX_REFUND = /(income ?tax|\bitd\b|cbdt|\bcpc\b|\btax)\W*refund|refund\W*(income ?tax|\bitd\b|cbdt)/i;
const INTEREST = /\binterest\b|\bint\.?\s?(pd|paid|cr|credit|on)\b|\b(sb|fd|td|rd) ?int\b/i;
const DIVIDEND = /dividend|\bdiv\b/i;

// Categories by their names before 1.15 and as 1.15's fields (services/ledger/fields.ts): a
// share made by either version reads the same.
const names = (...list: string[]): ReadonlySet<string> => new Set(list);
const SALARY_C = names('Salary', 'Bonus', 'Salary & Wages', 'Bonus & Incentives', 'Director Remuneration', 'Pension');
const INTEREST_C = names('Interest Income', 'Savings Bank Interest', 'FD Interest', 'Bond Interest', 'Loan Interest Received', 'Interest on Refund');
const DIVIDEND_C = names('Dividend', 'Dividends', 'Fund Distributions (IDCW)');
const RENT_IN_C = names('Rental Income', 'Residential Rent Received', 'Commercial Rent Received', 'Other Rent Received');
const FEES_C = names('Freelance', 'Fees received', 'Sales', 'Professional Fees', 'Business Income', 'Fees Received');
const INCOME_TAX_C = names('Income tax', 'Income Tax Paid');
const GST_TDS_C = names('GST paid', 'TDS paid', 'GST Paid', 'TDS Deposited');
const LOAN_C = names('Loan & EMI', 'EMI', 'Home Loan Interest', 'Home Loan Principal');
const INSURANCE_C = names('Insurance', 'Health Insurance Premium', 'Term Life Premium', 'Motor Insurance Premium', 'Other Insurance Premium');
const RENT_PAID_C = names('Rent', 'Rent Paid');
const CHARITY_C = names('Charity', 'Charitable Donation');
const SCHOOL_C = names('Education', 'School & Tuition Fees');

/** Why an entry is on the savings line: "PPF", "Life insurance"… */
function savingsKind(e: ShareEntry): string | null {
  if (PPF.test(e.p)) return 'PPF';
  if (SUKANYA.test(e.p)) return 'Sukanya Samriddhi';
  if (ELSS.test(e.p)) return 'ELSS';
  if (TAX_SAVER.test(e.p)) return 'Tax saver';
  if (LIFE.test(e.p)) return 'Life insurance';
  if (SCHOOL_C.has(e.c) && SCHOOL.test(e.p)) return 'Tuition';
  return null;
}

/** The lines an entry may be on, with why when there's more to say. */
export function taxLinesOf(e: ShareEntry): { key: TaxKey; why?: string }[] {
  const out: { key: TaxKey; why?: string }[] = [];
  if (e.t === 'i') {
    if (TAX_REFUND.test(e.p)) out.push({ key: 'taxRefund' });
    else if (SALARY_C.has(e.c)) out.push({ key: 'salary' });
    else if (INTEREST_C.has(e.c) || INTEREST.test(e.p)) out.push({ key: 'interest' });
    else if (DIVIDEND_C.has(e.c) || DIVIDEND.test(e.p)) out.push({ key: 'dividends' });
    else if (RENT_IN_C.has(e.c)) out.push({ key: 'rentIn' });
    else if (FEES_C.has(e.c)) out.push({ key: 'fees' });
    else if (e.n === 'investment') out.push({ key: 'redeemed' });
    return out;
  }
  // Money out: what it bought, then at most one possible deduction, or tax paid.
  if (e.n === 'investment') out.push({ key: 'invested' });
  if (INCOME_TAX_C.has(e.c) || (TAX_PAID.test(e.p) && !/\bgst\b/i.test(e.p) && !GST_TDS_C.has(e.c))) { out.push({ key: 'taxPaid' }); return out; }
  const loan = e.n === 'loan' || LOAN_C.has(e.c);
  const savings = savingsKind(e);
  if (loan && HOME.test(e.p)) out.push({ key: 'homeLoan' });
  else if (NPS.test(e.p)) out.push({ key: 'nps' });
  else if (savings) out.push({ key: 'savings', why: savings });
  else if (HEALTH_INSURER.test(e.p) || e.c === 'Health Insurance Premium' || (INSURANCE_C.has(e.c) && HEALTH_WORD.test(e.p))) out.push({ key: 'health' });
  else if (RENT_PAID_C.has(e.c)) out.push({ key: 'rentPaid' });
  else if (CHARITY_C.has(e.c) || DONATION.test(e.p)) out.push({ key: 'donations' });
  else if (INSURANCE_C.has(e.c)) out.push({ key: 'insurance' });
  return out;
}

// ── A year ──────────────────────────────────────────────────────────────────

const monthIndex = (m: string): number => Number(m.slice(0, 4)) * 12 + Number(m.slice(5, 7)) - 1;
const monthOf = (i: number): string => `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`;
const fyOf = (month: string): string => {
  const i = monthIndex(month);
  return `${Math.floor(i / 12) - (i % 12 < 3 ? 1 : 0)}-04`;
};
const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const monthText = (m: string): string => `${MONTH_SHORT[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;

/** The financial years some months fall in, by their first month (April), newest first. */
export const taxYears = (months: readonly string[]): string[] =>
  [...new Set(months.map(fyOf))].sort().reverse();

/**
 * "FY 2025–26 (AY 2026–27)" under the 1961 Act; "Tax year 2026–27" under
 * the 2025 Act, which has no assessment year.
 */
export function yearText(fyStart: string): string {
  const y = Number(fyStart.slice(0, 4));
  const span = (a: number) => `${a}–${String(a + 1).slice(2)}`;
  return actOf(fyStart) === '1961' ? `FY ${span(y)} (AY ${span(y + 1)})` : `Tax year ${span(y)}`;
}

export interface TaxLine {
  key: TaxKey;
  group: TaxGroup;
  title: string;
  section: string | null;
  note: string;
  /** In paise. */
  total: number;
  /** Newest first; why, where it says more (PPF, Life insurance…). */
  entries: { e: ShareEntry; why?: string }[];
}

export interface TaxPack {
  /** The year's first month (April). */
  fy: string;
  act: TaxAct;
  year: string;
  /** The months of the year the share holds, first and last; null when none. */
  covered: { from: string; to: string } | null;
  /** The share holds all twelve. */
  full: boolean;
  lines: TaxLine[];
}

/** Which months of a financial year some months hold: first and last, and whether all twelve. */
export function yearCover(fyStart: string, months: readonly string[]): Pick<TaxPack, 'fy' | 'covered' | 'full'> {
  const first = monthIndex(fyStart);
  const held = months.filter(m => { const i = monthIndex(m); return i >= first && i < first + 12; }).sort();
  return { fy: fyStart, covered: held.length ? { from: held[0], to: held[held.length - 1] } : null, full: held.length === 12 };
}

/**
 * The year's lines from a share's entries (any months; those outside the
 * year are left out). `months`: the months the share holds, for what the
 * pack covers.
 */
export function taxPack(entries: readonly ShareEntry[], fyStart: string, months: readonly string[]): TaxPack {
  const act = actOf(fyStart);
  const first = monthIndex(fyStart);
  const inYear = (m: string) => { const i = monthIndex(m); return i >= first && i < first + 12; };
  const cover = yearCover(fyStart, months);
  const lines = new Map<TaxKey, TaxLine>(LINES.map(l => [l.key, {
    key: l.key, group: l.group, title: l.title, section: sectionText(l.key, act), note: l.note(act), total: 0, entries: [],
  }]));
  const list = entries.filter(e => inYear(e.d.slice(0, 7))).sort((a, b) => b.d.localeCompare(a.d) || b.a - a.a || a.id.localeCompare(b.id));
  for (const e of list) {
    for (const { key, why } of taxLinesOf(e)) {
      const line = lines.get(key)!;
      line.total += e.a;
      line.entries.push(why ? { e, why } : { e });
    }
  }
  return { fy: fyStart, act, year: yearText(fyStart), covered: cover.covered, full: cover.full, lines: [...lines.values()] };
}

/**
 * Which months of the year are shared, in words. With `today`, a year still
 * running whose months are shared up to now reads "so far", not "only".
 */
export function coverText(p: Pick<TaxPack, 'fy' | 'covered' | 'full'>, today?: string): string {
  if (!p.covered) return 'No months of this year are shared.';
  if (p.full) return 'The whole year is shared.';
  const { from, to } = p.covered;
  const now = today?.slice(0, 7);
  const running = !!now && now >= p.fy && now <= monthOf(monthIndex(p.fy) + 11);
  if (running && to === now) {
    return from === p.fy ? 'The year so far is shared.' : `Shared from ${monthText(from)} so far; the year's months before it aren't.`;
  }
  return from === to ? `Only ${monthText(from)} of this year is shared.` : `Only ${monthText(from)} to ${monthText(to)} of this year is shared.`;
}

// ── As CSV ──────────────────────────────────────────────────────────────────

const csvCell = (s: string): string => `"${s.replace(/"/g, '""')}"`;
const csvSafe = (s: string): string => csvCell(/^[=+\-@\t\r]/.test(s) ? `'${s}` : s);
const rupees = (p: number): string => (p / 100).toFixed(2);
const GROUP_TITLE: Record<TaxGroup, string> = { income: 'Income', investments: 'Investments', deductions: 'Possible deductions (old regime)', tax: 'Tax paid and refunds', tds: 'TDS' };

/** Every line's entries, then its total, with the year and its sections. */
export function taxPackCsv(p: TaxPack): { csv: string; rows: number } {
  const head = ['Year', 'Group', 'Item', 'Section', 'Date', 'Payee', 'Category', 'Inflow (INR)', 'Outflow (INR)', 'Why'];
  const rows: string[] = [];
  for (const l of p.lines) {
    if (!l.entries.length) continue;
    for (const { e, why } of l.entries) {
      rows.push([csvCell(p.year), csvCell(GROUP_TITLE[l.group]), csvCell(l.title), csvCell(l.section ?? ''), e.d, csvSafe(e.p), csvSafe(e.c),
        e.t === 'i' ? rupees(e.a) : '', e.t === 'o' ? rupees(e.a) : '', csvCell(why ?? '')].join(','));
    }
    const money = l.entries[0].e.t === 'i' ? [rupees(l.total), ''] : ['', rupees(l.total)];
    rows.push([csvCell(p.year), csvCell(GROUP_TITLE[l.group]), csvCell(l.title), csvCell(l.section ?? ''), '', csvCell('Total'), '', ...money, ''].join(','));
  }
  return { csv: [head.map(csvCell).join(','), ...rows].join('\n'), rows: rows.length };
}
