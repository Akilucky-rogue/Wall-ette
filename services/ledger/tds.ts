// ═══════════════════════════════════════════════════════════════
// TDS — tax deducted at source, by year and kind of income (1.15.0)
// ═══════════════════════════════════════════════════════════════
//
// The framework books income gross: TDS taken off before money reaches you
// is a tax credit to claim (Tax Credit Receivable), the income counts in
// full. The owner (3 Dec 2026): TDS is "typed (on an entry or for the
// year) plus the AIS file".
//
//   - On an entry: its parts' TDS (Transaction.parts.tds), booked with it.
//   - For the year: what a Form 16 or 16A says, typed for a kind of income.
//   - The AIS: what the income-tax department's statement lists for the
//     year, by kind (services/documents/aisStatement.ts).
//
// For each year and kind, the year's TDS is the AIS's when one is read
// (what will be credited at filing), else what was typed for the year;
// what the books hold already (entries' TDS, an FD's TDS read from its
// advice) counts towards it, and the rest is booked on the year's last day
// (or today, in a year not over) as TDS Credit from 26AS or AIS (ADJ-007),
// grossing up the kind's income.
//
// Pure, no React or Firebase: the check scripts run it in Node.

export type TdsKind = 'salary' | 'interest' | 'dividend' | 'rent' | 'fees' | 'other';

export interface TdsYear {
  id: string;
  /** The financial year, '2025-26'. */
  year: string;
  kind: TdsKind;
  /** TDS, in rupees; and what was paid or credited, when known (the AIS's). */
  tds: number;
  paid?: number;
  /** Typed by you for the year, or read from the AIS. */
  source: 'typed' | 'ais';
}

/** The income fields each kind of TDS is taken from; the first is what it grosses up. */
export const TDS_FIELDS: Readonly<Record<TdsKind, readonly string[]>> = {
  salary: ['IN-001', 'IN-002', 'IN-003', 'IN-004'],
  interest: ['IN-008', 'IN-007', 'IN-009', 'IN-010'],
  dividend: ['IN-011', 'IN-012'],
  rent: ['IN-013', 'IN-014', 'IN-015'],
  fees: ['IN-005', 'IN-006'],
  other: [],
};

/** Each kind as Review and the tax pack name it. */
export const TDS_KIND_NAME: Readonly<Record<TdsKind, string>> = {
  salary: 'Salary', interest: 'Interest', dividend: 'Dividends', rent: 'Rent', fees: 'Fees and commission', other: 'Other',
};

/** The kind an income field's TDS is: salary for Salary & Wages, interest for FD Interest. */
export function tdsKindOfField(code: string): TdsKind | null {
  for (const [kind, fields] of Object.entries(TDS_FIELDS) as [TdsKind, readonly string[]][]) if (fields.includes(code)) return kind;
  return null;
}

/** The kind an AIS information code is: TDS-192 salary, TDS-194A interest, TDS-194 dividends. */
export function tdsKindOfCode(code: string): TdsKind {
  const c = code.toUpperCase().replace(/^TDS-?/, '').replace(/\s+/g, '');
  if (c === '192') return 'salary';
  if (['193', '194A', '194LB', '194LBA', '194LC', '194LD', '194EE'].includes(c)) return 'interest';
  if (c === '194' || c === '194K') return 'dividend';
  // Rent: 194I (its (a) and (b)) and 194IB; 194IA is a property bought, not rent.
  if (c === '194I' || c.startsWith('194I(') || c === '194IB') return 'rent';
  if (['194J', '194JA', '194JB', '194J(A)', '194J(B)', '194H', '194C', '194D', '194M', '194O', '194R'].includes(c)) return 'fees';
  return 'other';
}

const ID = /^[A-Za-z0-9_-]{1,64}$/;
const YEAR = /^20\d{2}-\d{2}$/;
const KINDS = new Set<string>(['salary', 'interest', 'dividend', 'rent', 'fees', 'other']);
const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1e11;

/** TDS by year read back; anything malformed is left out, one per year, kind and source (the last). */
export function asTdsYears(raw: unknown): TdsYear[] {
  if (!Array.isArray(raw)) return [];
  const by = new Map<string, TdsYear>();
  for (const v of raw.slice(-300)) {
    if (!v || typeof v !== 'object') continue;
    const r = v as Record<string, unknown>;
    if (typeof r.id !== 'string' || !ID.test(r.id) || typeof r.year !== 'string' || !YEAR.test(r.year)) continue;
    if (typeof r.kind !== 'string' || !KINDS.has(r.kind) || (r.source !== 'typed' && r.source !== 'ais') || !num(r.tds)) continue;
    const t: TdsYear = {
      id: r.id, year: r.year, kind: r.kind as TdsKind, tds: Math.round(r.tds * 100) / 100, source: r.source,
      ...(num(r.paid) ? { paid: Math.round(r.paid * 100) / 100 } : {}),
    };
    by.set(`${t.year}|${t.kind}|${t.source}`, t);
  }
  return [...by.values()];
}

/** The year's TDS of a kind, in paise: the AIS's when read, else what was typed; null when neither. */
export function yearTds(list: readonly TdsYear[], year: string, kind: TdsKind): number | null {
  const ais = list.find(t => t.year === year && t.kind === kind && t.source === 'ais');
  const typed = list.find(t => t.year === year && t.kind === kind && t.source === 'typed');
  const t = ais ?? typed;
  return t ? Math.round(t.tds * 100) : null;
}

/** A posting, as much of it as heldTds reads (engine.ts Posting). */
interface PostingLike {
  event: string;
  date: string;
  account: { key: string };
  dr: number;
  cr: number;
}

/**
 * TDS the books hold for a year and kind, in paise, other than what an
 * earlier AIS or typed year booked (tds:… events): entries' TDS, and for
 * interest an FD's or a bond's TDS read from its advice. The ledger books
 * the year's TDS less this (wallet.ts).
 */
export function heldTds(postings: readonly PostingLike[], year: string, kind: TdsKind, days: { from: string; to: string }): number {
  const fields = new Set(TDS_FIELDS[kind].map(c => `income:${c}`));
  const events = new Map<string, PostingLike[]>();
  for (const p of postings) {
    if (p.date < days.from || p.date > days.to || p.event.startsWith('tds:')) continue;
    const list = events.get(p.event) ?? [];
    list.push(p);
    events.set(p.event, list);
  }
  let held = 0;
  for (const lines of events.values()) {
    const credit = lines.reduce((x, l) => x + (l.account.key === 'asset:tax-credit' ? l.dr - l.cr : 0), 0);
    if (credit <= 0) continue;
    const ofKind = lines.some(l => fields.has(l.account.key))
      || (kind === 'interest' && lines.some(l => l.account.key === 'clearing:CL-FDM' || l.account.key === 'clearing:CL-BND'));
    if (ofKind) held += credit;
  }
  return held;
}
