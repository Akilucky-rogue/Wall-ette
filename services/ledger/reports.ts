// ═══════════════════════════════════════════════════════════════
// REPORTS — Cash Flow, budget actuals and Net Worth, from the ledger (1.15.0)
// ═══════════════════════════════════════════════════════════════
//
// The framework's Report Mapping, read from a wallet's postings (wallet.ts):
//   Cash Flow  1 Money in (income postings, gross of TDS, by line)
//              2 Spending (expense postings, Dr − Cr, one line per Outflow
//                group, Family Support Given on its own, taxes last; refunds
//                reduce their group, card swipes count on the swipe)
//              3 Surplus = 1 − 2
//              4 Investing (holdings and property bought and sold, gains on
//                what was sold), 5 Lending (receivables given and
//                recovered, TDS to claim), 6 Financing (loans borrowed and
//                repaid, the card balance's change, an owner's money)
//              7 Awaiting evidence (clearing accounts' movement: Provisional)
//              8 Net change in cash = 3 to 7, with balances added (an
//                account's opening, cash counted over the books); it must
//                equal the change in cash and bank (I-2, I-4)
//   Budget     Actual: expense postings by line and field; taxes tracked, not
//              budgeted; unsorted money is in no budget
//   Net Worth  one line per kind of asset and liability, with its date and
//              status; open clearing balances (Provisional); the bridge:
//              opening + surplus + realised + unrealised gains + balances
//              added = closing (I-5); the trend and the mix
//
// Every amount is worked in paise and handed back in rupees. No React or
// Firebase imports: scripts/check-ledger-reports.mjs runs it in Node.

import { ASSET_TYPES, FIELD_BY_CODE, LIABILITY_TYPES, fieldLabel, type Field } from './fields';
import { balances, worth, type Posting } from './engine';
import type { LedgerAccount } from './accounts';
import type { Status } from './templates';
import type { EntryBooking } from './wallet';

/** What a reported number rests on: provider evidence, a confirmed entry, an estimate, or money awaiting evidence. */
export type LineStatus = 'reconciled' | 'confirmed' | 'estimated' | 'provisional';

export interface ReportLine {
  key: string;
  label: string;
  /** Rupees, signed as the report shows it. */
  amount: number;
  status: LineStatus;
}

/** What a report needs of a wallet's book. */
export interface ReportBook {
  postings: readonly Posting[];
  accounts: ReadonlyMap<string, LedgerAccount>;
  /** Each entry as booked: its status once cleared, which the postings don't carry. */
  entries?: ReadonlyMap<string, Pick<EntryBooking, 'status'>>;
  /** Every field, the person's own included. */
  chart?: ReadonlyMap<string, Field>;
}

const RANK: Readonly<Record<LineStatus, number>> = { reconciled: 0, confirmed: 1, estimated: 2, provisional: 3 };
const ofStatus = (s: Status): LineStatus =>
  s === 'pending' || s === 'imported' ? 'provisional' : s === 'estimated' || s === 'suggested' ? 'estimated' : s === 'reconciled' ? 'reconciled' : 'confirmed';
/** A line's status: the weakest of its postings' (all reconciled is Reconciled; one awaiting evidence makes it Provisional). */
const weaker = (a: LineStatus | undefined, b: LineStatus): LineStatus => (!a || RANK[b] > RANK[a] ? b : a);

const rupees = (paise: number): number => paise / 100;

/** First and last day of a month ('2026-11' → 1 and 30 Nov). */
export function monthRange(month: string): { from: string; to: string } {
  const y = Number(month.slice(0, 4)), m = Number(month.slice(5, 7));
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { from: `${month}-01`, to: `${month}-${String(last).padStart(2, '0')}` };
}

/** The month before ('2026-01' → '2025-12'). */
export const prevMonth = (month: string): string => {
  const y = Number(month.slice(0, 4)), m = Number(month.slice(5, 7));
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
};

/** The day before a YYYY-MM-DD day. */
export const dayBefore = (day: string): string => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
};

// ── Lines ───────────────────────────────────────────────────────────────────

const fieldOf = (b: ReportBook, code: string | undefined): Field | undefined => (code ? b.chart?.get(code) ?? FIELD_BY_CODE.get(code) : undefined);
/** An income or expense account's field: its type is the field's code. */
const accountField = (b: ReportBook, a: LedgerAccount): Field | undefined => fieldOf(b, a.type ?? a.key.split(':')[1]);

const MONEY_IN_ORDER = ['Earned income', 'Interest & distributions', 'Rental income', 'Other money in'];

/** The Money in line an income account is reported on ("Earned income"). */
function moneyInLine(f: Field | undefined): { key: string; label: string } {
  const label = f?.cashFlow.startsWith('Money in · ') ? f.cashFlow.slice('Money in · '.length) : 'Other money in';
  return { key: `in:${label}`, label };
}

/**
 * The Spending line an expense account is reported on: its Outflow group,
 * or for a field with a budget line of its own (Family Support Given), that
 * field.
 */
export function spendingLine(f: Field | undefined): { key: string; label: string; taxes: boolean } {
  if (!f) return { key: 'group:Other', label: 'Other', taxes: false };
  if (f.budget === 'own-line') return { key: `line:${f.code}`, label: fieldLabel(f).replace(/\s+Given$/, ''), taxes: false };
  return { key: `group:${f.group}`, label: f.group, taxes: f.group === 'Taxes' };
}

/** A balance-sheet account's own words: "Holding: Mutual Fund" → "Mutual Fund". */
const plainName = (a: LedgerAccount): string => a.name.replace(/^(Holding|Asset|Receivable|Liability|Clearing|Income|Expense|Equity): /, '');

const isCard = (a: LedgerAccount): boolean => a.type === 'L-014';

// ── Cash Flow ───────────────────────────────────────────────────────────────

export interface CashFlowSection {
  /** Rupees, signed as the report shows it. */
  total: number;
  lines: ReportLine[];
}

export interface CashFlowReport {
  from: string;
  to: string;
  /** 1: income, gross of TDS. */
  moneyIn: CashFlowSection;
  /** 2: positive; refunds reduce their line. */
  spending: CashFlowSection;
  /** 3: money in − spending. */
  surplus: number;
  /** Surplus ÷ money in; null with no money in. */
  savingsRate: number | null;
  /** 4: − bought, + sold (gains on what was sold included). */
  investing: CashFlowSection & { bought: number; sold: number };
  /** 5: − given, + recovered. */
  lending: CashFlowSection & { given: number; recovered: number };
  /** 6: + borrowed, − repaid; the card balance's change (+ swipes, − bills paid); an owner's money. */
  financing: CashFlowSection & { borrowed: number; repaid: number; swipes: number; billsPaid: number };
  /** 7: clearing accounts' movement; Provisional when not zero. */
  awaiting: { total: number; status: LineStatus };
  /** Balances added: an account's opening, cash counted over the books. */
  added: number;
  /** 8: 3 + 4 + 5 + 6 + 7 + balances added. */
  netCash: number;
  /** Cash and bank at the start and end. */
  opening: number;
  closing: number;
  /** The net change in cash equals closing − opening (I-2, I-4). */
  ties: boolean;
  /** Something in it awaits evidence or a sort. */
  provisional: boolean;
}

interface Acc { paise: number; status?: LineStatus; label: string; order?: number }
const add = (m: Map<string, Acc>, key: string, label: string, paise: number, status: LineStatus, order?: number) => {
  const a = m.get(key) ?? { paise: 0, label, ...(order !== undefined ? { order } : {}) };
  a.paise += paise;
  a.status = weaker(a.status, status);
  m.set(key, a);
};
const toLines = (m: Map<string, Acc>): ReportLine[] =>
  [...m.entries()].filter(([, a]) => a.paise !== 0).map(([key, a]) => ({ key, label: a.label, amount: rupees(a.paise), status: a.status ?? 'confirmed' }));

/**
 * Events a cash flow leaves out: those that move nothing it reports, no cash
 * and no income, spending or money awaiting evidence: a value changed, an
 * opening of anything but cash and bank, a lender's correction.
 */
function skipped(postings: readonly Posting[]): Set<string> {
  const counts = new Set<string>();
  const all = new Set<string>();
  for (const p of postings) {
    all.add(p.event);
    const c = p.account.cls;
    if (c === 'liquid' || c === 'income' || c === 'expense' || c === 'clearing') counts.add(p.event);
  }
  const out = new Set<string>();
  for (const e of all) if (!counts.has(e)) out.add(e);
  return out;
}

/** The Cash Flow statement for the days `from` to `to`, both included. */
export function cashFlow(b: ReportBook, from: string, to: string): CashFlowReport {
  const period = b.postings.filter(p => p.date >= from && p.date <= to);
  const skip = skipped(period);
  const statusOf = (p: Posting): LineStatus => {
    const e = b.entries?.get(p.event);
    return ofStatus(e ? e.status : p.status);
  };
  const moneyIn = new Map<string, Acc>(), spending = new Map<string, Acc>();
  const investing = new Map<string, Acc>(), lending = new Map<string, Acc>(), financing = new Map<string, Acc>();
  const taxes = new Set<string>();
  let bought = 0, sold = 0, given = 0, recovered = 0, borrowed = 0, repaid = 0, swipes = 0, billsPaid = 0;
  let awaiting = 0, added = 0;
  let provisional = false;

  for (const p of period) {
    if (skip.has(p.event)) continue;
    const a = p.account;
    const st = statusOf(p);
    // The cash side of a non-cash account's movement: a credit brought money in.
    const cash = p.cr - p.dr;
    switch (a.cls) {
      case 'liquid':
        break;
      case 'income': {
        const f = accountField(b, a);
        const line = moneyInLine(f);
        const order = MONEY_IN_ORDER.indexOf(line.label);
        add(moneyIn, line.key, line.label, cash, st, order < 0 ? MONEY_IN_ORDER.length : order);
        if (st === 'provisional') provisional = true;
        break;
      }
      case 'expense': {
        const f = accountField(b, a);
        const line = spendingLine(f);
        if (line.taxes) taxes.add(line.key);
        add(spending, line.key, line.label, -cash, st);
        if (st === 'provisional') provisional = true;
        break;
      }
      case 'gain':
        // A gain on what was sold is part of what selling brought in; a change in value moves no cash.
        if (a.key === 'gain:realised') { add(investing, 'gain', 'Gains on what was sold', cash, st, 99); sold += cash; }
        break;
      case 'asset': {
        if (a.key.startsWith('asset:holding:') || a.key.startsWith('asset:owned:')) {
          add(investing, `inv:${a.type ?? a.key}`, plainName(a), cash, st);
          if (cash < 0) bought += -cash; else sold += cash;
        } else {
          add(lending, `lend:${a.type ?? a.key}`, a.key === 'asset:tax-credit' ? 'Tax deducted (TDS), to claim' : plainName(a), cash, st);
          if (cash < 0) given += -cash; else recovered += cash;
        }
        break;
      }
      case 'liability':
        if (isCard(a)) {
          add(financing, 'card', 'Card balance change', cash, st, 90);
          if (cash > 0) swipes += cash; else billsPaid += -cash;
        } else {
          add(financing, `loan:${a.type ?? a.key}`, plainName(a), cash, st);
          if (cash > 0) borrowed += cash; else repaid += -cash;
        }
        break;
      case 'equity':
        if (a.key === 'equity:opening') added += cash;
        else {
          add(financing, `owner:${a.key}`, a.key === 'equity:capital' ? "Owner's money in" : "Owner's drawings", cash, st, 95);
          if (cash > 0) borrowed += cash; else repaid += -cash;
        }
        break;
      case 'clearing':
        awaiting += cash;
        break;
    }
  }
  if (awaiting !== 0) provisional = true;

  const sum = (m: Map<string, Acc>) => [...m.values()].reduce((s, x) => s + x.paise, 0);
  const inP = sum(moneyIn), spentP = sum(spending);
  const invP = sum(investing), lendP = sum(lending), finP = sum(financing);
  const surplusP = inP - spentP;
  const netP = surplusP + invP + lendP + finP + awaiting + added;
  const before = balances(b.postings, dayBefore(from)), after = balances(b.postings, to);
  let opening = 0, closing = 0;
  for (const [k, v] of before) if (b.accounts.get(k)?.cls === 'liquid') opening += v;
  for (const [k, v] of after) if (b.accounts.get(k)?.cls === 'liquid') closing += v;

  const byAmount = (x: ReportLine, y: ReportLine) => Math.abs(y.amount) - Math.abs(x.amount);
  const spendLines = toLines(spending).sort((x, y) => (taxes.has(x.key) ? 1 : 0) - (taxes.has(y.key) ? 1 : 0) || byAmount(x, y));
  const inLines = [...moneyIn.entries()].filter(([, a]) => a.paise !== 0)
    .sort(([, x], [, y]) => (x.order ?? 0) - (y.order ?? 0) || y.paise - x.paise)
    .map(([key, a]) => ({ key, label: a.label, amount: rupees(a.paise), status: a.status ?? 'confirmed' }));
  const ordered = (m: Map<string, Acc>) => [...m.entries()].filter(([, a]) => a.paise !== 0)
    .sort(([, x], [, y]) => (x.order ?? 0) - (y.order ?? 0) || Math.abs(y.paise) - Math.abs(x.paise))
    .map(([key, a]) => ({ key, label: a.label, amount: rupees(a.paise), status: a.status ?? 'confirmed' }));

  return {
    from, to,
    moneyIn: { total: rupees(inP), lines: inLines },
    spending: { total: rupees(spentP), lines: spendLines },
    surplus: rupees(surplusP),
    savingsRate: inP > 0 ? surplusP / inP : null,
    investing: { total: rupees(invP), lines: ordered(investing), bought: rupees(bought), sold: rupees(sold) },
    lending: { total: rupees(lendP), lines: ordered(lending), given: rupees(given), recovered: rupees(recovered) },
    financing: { total: rupees(finP), lines: ordered(financing), borrowed: rupees(borrowed), repaid: rupees(repaid), swipes: rupees(swipes), billsPaid: rupees(billsPaid) },
    awaiting: { total: rupees(awaiting), status: awaiting !== 0 ? 'provisional' : 'confirmed' },
    added: rupees(added),
    netCash: rupees(netP),
    opening: rupees(opening),
    closing: rupees(closing),
    ties: netP === closing - opening,
    provisional,
  };
}

export interface StatementTie {
  /** The bank account's ledger key. */
  account: string;
  /** The statement's last day. */
  day: string;
  /** Its closing balance, and the books' on that day, in rupees. */
  bank: number;
  books: number;
  ties: boolean;
}

/**
 * Each account's latest statement up to `asOf` against the books on its last
 * day (I-2: "each bank ledger equals the statement closing balance at each
 * statement date"). Statements without a closing balance aren't checked.
 */
export function statementTies(
  b: Pick<ReportBook, 'postings'>,
  statements: readonly { account: string; to: string; closing?: number }[],
  asOf: string,
): StatementTie[] {
  const latest = new Map<string, { to: string; closing: number }>();
  for (const s of statements) {
    if (s.closing === undefined || !Number.isFinite(s.closing) || s.to > asOf) continue;
    const had = latest.get(s.account);
    if (!had || s.to > had.to) latest.set(s.account, { to: s.to, closing: s.closing });
  }
  const out: StatementTie[] = [];
  for (const [account, s] of latest) {
    const books = balances(b.postings, s.to).get(account) ?? 0;
    const bank = Math.round(s.closing * 100);
    out.push({ account, day: s.to, bank: rupees(bank), books: rupees(books), ties: Math.abs(books - bank) <= 100 });
  }
  return out.sort((x, y) => (x.account < y.account ? -1 : 1));
}

// ── Budget actuals ──────────────────────────────────────────────────────────

export interface BudgetLineActual {
  /** The Spending line's key ('group:Food & Everyday Living', 'line:OUT-043'). */
  key: string;
  label: string;
  /** Spending a budget can hold, rupees: refunds reduce it. */
  actual: number;
  /** Spending tracked but never budgeted (income tax, stamp duty, write-offs), rupees. */
  tracked: number;
  /** By field code, rupees: for limits on one category. */
  fields: Map<string, number>;
}

export interface BudgetActuals {
  lines: BudgetLineActual[];
  /** Every spending line's actual and tracked together: Cash Flow's line 2. */
  total: number;
}

/** What was spent from `from` to `to`, by Spending line and field, as a budget counts it. */
export function budgetActuals(b: ReportBook, from: string, to: string): BudgetActuals {
  const lines = new Map<string, { key: string; label: string; actual: number; tracked: number; fields: Map<string, number> }>();
  let total = 0;
  for (const p of b.postings) {
    if (p.date < from || p.date > to || p.account.cls !== 'expense') continue;
    const f = accountField(b, p.account);
    const line = spendingLine(f);
    const amount = p.dr - p.cr;
    let l = lines.get(line.key);
    if (!l) lines.set(line.key, (l = { key: line.key, label: line.label, actual: 0, tracked: 0, fields: new Map() }));
    if (!f || f.budget === 'track' || f.budget === 'no') l.tracked += amount;
    else {
      l.actual += amount;
      l.fields.set(f.code, (l.fields.get(f.code) ?? 0) + amount);
    }
    total += amount;
  }
  return {
    lines: [...lines.values()]
      .map(l => ({ key: l.key, label: l.label, actual: rupees(l.actual), tracked: rupees(l.tracked), fields: new Map([...l.fields].map(([k, v]) => [k, rupees(v)])) }))
      .filter(l => l.actual !== 0 || l.tracked !== 0)
      .sort((x, y) => y.actual + y.tracked - (x.actual + x.tracked)),
    total: rupees(total),
  };
}

// ── Net Worth ───────────────────────────────────────────────────────────────

export interface WorthLine {
  key: string;
  label: string;
  /** Rupees: assets positive, liabilities negative. */
  amount: number;
  /** The latest day its accounts moved or were valued. */
  asOf: string | null;
  /** How its value is known: Ledger, Cost, Your value, Statements. */
  basis: string;
  status: LineStatus | 'stale';
  /** The ledger accounts in it. */
  accounts: string[];
}

export interface NetWorthReport {
  asOf: string;
  assets: { total: number; lines: WorthLine[] };
  /** Total as a positive number; lines negative. */
  liabilities: { total: number; lines: WorthLine[] };
  /** Open clearing balances: in net worth, Provisional. */
  awaiting: number;
  total: number;
  provisional: boolean;
}

/** Net worth's asset lines, by the Asset sheet's group (and property being built apart). */
const ASSET_LINE: Readonly<Record<string, string>> = {
  'Liquid Assets': 'Cash and bank',
  'Fixed Investment': 'Fixed deposits',
  'Market Investments': 'Mutual funds and shares',
  'Managed & Alternative Investments': 'AIF and PMS',
  'Retirement & Long-Term Savings': 'Retirement and policies',
  'Precious Metals': 'Gold and silver',
  'Immovable Property': 'Property',
  'Movable Property': 'Vehicles and valuables',
  'Loans Receivable': 'Loans you gave',
  'Other Receivables': 'Owed to you',
  'Other Tracked Assets': 'Other assets',
};
const ASSET_ORDER = Object.values(ASSET_LINE);

/** Net worth's liability lines, by type. */
const LIABILITY_LINE: Readonly<Record<string, string>> = {
  'L-001': 'Home loan', 'L-002': 'Loan against property', 'L-003': 'Vehicle loan', 'L-004': 'Gold loan', 'L-005': 'Loan against investments',
  'L-006': 'Personal loan', 'L-007': 'Consumer loan', 'L-008': 'Education loan', 'L-009': 'Other loans',
  'L-010': 'Loans from family', 'L-011': 'Loans from friends', 'L-012': 'Loan from your company', 'L-013': 'Other borrowing',
  'L-014': 'Credit cards', 'L-015': 'Card EMIs', 'L-016': 'Overdraft', 'L-017': 'Credit line', 'L-018': 'Pay later',
  'L-019': 'Shared costs you owe', 'L-020': 'Reimbursements you owe', 'L-021': 'Tax payable', 'L-022': 'Other payables',
};

const typeByCode = new Map(ASSET_TYPES.map(t => [t.code, t]));
const liabilityByCode = new Map(LIABILITY_TYPES.map(t => [t.code, t]));
const DAY_MS = 86_400_000;
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY_MS);

/** An asset account's line: its type's group; property being built on its own; cash and bank for any liquid account. */
function assetLine(a: LedgerAccount): { key: string; label: string; stale: number } {
  if (a.cls === 'liquid') return { key: 'Cash and bank', label: 'Cash and bank', stale: 35 };
  const t = a.type ? typeByCode.get(a.type) : undefined;
  if (t?.code === 'A-030') return { key: 'Property under construction', label: 'Property under construction', stale: t.staleDays };
  const label = (t && ASSET_LINE[t.group]) ?? 'Other assets';
  return { key: label, label, stale: t?.staleDays ?? 365 };
}

/** Set by a value (its opening included), a valuation or a lender's correction, rather than by money moving. */
const VALUED = new Set(['ADJ-001', 'ADJ-002', 'ADJ-003', 'ADJ-004', 'ADJ-009']);

/** Net worth at the end of `asOf`: one line per kind of asset and liability, then what awaits evidence. */
export function netWorth(b: ReportBook, asOf: string): NetWorthReport {
  const bal = balances(b.postings, asOf);
  // Each account's last movement and last value: when, how it was set, and whether it's an estimate.
  type Moved = { date: string; field: string; status: Status };
  const last = new Map<string, Moved>(), lastValue = new Map<string, Moved>();
  for (const p of b.postings) {
    if (p.date > asOf) break;
    const m = { date: p.date, field: p.field, status: p.status };
    last.set(p.account.key, m);
    if (VALUED.has(p.field)) lastValue.set(p.account.key, m);
  }
  // Funds, shares and bonds are worth what their last value said, on its day; what was bought since is in at
  // cost, and doesn't make the value newer. A CAS values a kind together, on the kind's own account: the ones
  // the person named in it too.
  const marketValue = (a: LedgerAccount): Moved | undefined => {
    if (a.cls !== 'asset' || !a.type || typeByCode.get(a.type)?.group !== 'Market Investments') return undefined;
    const own = lastValue.get(a.key), kind = lastValue.get(a.key.split(':').slice(0, 3).join(':'));
    return kind?.status === 'reconciled' && (!own || kind.date >= own.date) ? kind : own;
  };
  type L = { key: string; label: string; paise: number; asOf: string | null; basis: Set<string>; status?: LineStatus; stale: number; accounts: string[]; order: number };
  const assets = new Map<string, L>(), liabilities = new Map<string, L>();
  let awaiting = 0;
  let provisional = false;
  for (const [key, v] of bal) {
    if (v === 0) continue;
    const a = b.accounts.get(key);
    if (!a) continue;
    if (a.cls === 'clearing') { awaiting += v; provisional = true; continue; }
    if (a.cls !== 'liquid' && a.cls !== 'asset' && a.cls !== 'liability') continue;
    const moved = marketValue(a) ?? last.get(key);
    const liability = a.cls === 'liability';
    const line = liability
      ? { key: a.type ?? 'other', label: (a.type && LIABILITY_LINE[a.type]) ?? 'Other payables', stale: (a.type && liabilityByCode.get(a.type)?.staleDays) || 365 }
      : assetLine(a);
    const into = liability ? liabilities : assets;
    const l = into.get(line.key) ?? { key: line.key, label: line.label, paise: 0, asOf: null, basis: new Set<string>(), stale: line.stale, accounts: [], order: liability ? 0 : ASSET_ORDER.indexOf(line.label) };
    l.paise += v;
    l.accounts.push(key);
    if (moved && (!l.asOf || moved.date > l.asOf)) l.asOf = moved.date;
    // How it's known: cash and loans from the ledger; investments and property at cost until someone values
    // them; a value read from a statement, or one you set.
    const valued = !!moved && a.cls !== 'liquid' && VALUED.has(moved.field);
    const fromStatement = valued && moved!.status === 'reconciled';
    l.basis.add(valued ? (fromStatement ? 'Statement' : 'Your value') : a.cls === 'asset' && (key.startsWith('asset:holding:') || key.startsWith('asset:owned:')) ? 'Cost' : 'Ledger');
    // Money in an account of yours with no statement yet is where the transfers say it went: Provisional.
    // Otherwise a balance is as sure as its last movement, a value someone set is an estimate, and
    // an entry still to sort doesn't make a bank's balance any less known.
    const guessed = key.startsWith('liquid:own:');
    const last1 = moved ? ofStatus(moved.status) : 'confirmed';
    const st: LineStatus = guessed ? 'provisional' : fromStatement ? 'reconciled' : valued ? 'estimated' : last1 === 'provisional' ? 'confirmed' : last1;
    l.status = weaker(l.status, st);
    if (guessed) provisional = true;
    into.set(line.key, l);
  }
  const done = (m: Map<string, L>, sign: number): WorthLine[] => [...m.values()]
    .filter(l => l.paise !== 0)
    .sort((x, y) => (x.order - y.order) || Math.abs(y.paise) - Math.abs(x.paise))
    .map(l => {
      const stale = l.asOf !== null && daysBetween(l.asOf, asOf) > l.stale;
      return {
        key: l.key, label: l.label, amount: rupees(l.paise) * sign, asOf: l.asOf,
        basis: [...l.basis].sort().join(', '),
        status: stale && l.status !== 'provisional' ? 'stale' : l.status ?? 'confirmed',
        accounts: l.accounts.sort(),
      };
    });
  const assetLines = done(assets, 1);
  // A liability's balance is a credit (negative Dr − Cr): shown as it reduces net worth.
  const liabilityLines = done(liabilities, 1);
  const assetsP = [...assets.values()].reduce((s, l) => s + l.paise, 0);
  const liabilitiesP = -[...liabilities.values()].reduce((s, l) => s + l.paise, 0);
  return {
    asOf,
    assets: { total: rupees(assetsP), lines: assetLines },
    liabilities: { total: rupees(liabilitiesP), lines: liabilityLines },
    awaiting: rupees(awaiting),
    total: rupees(assetsP - liabilitiesP + awaiting),
    provisional,
  };
}

export interface WorthBridge {
  from: string;
  to: string;
  /** Net worth at the end of the day before `from`. */
  opening: number;
  /** Money in − spending. */
  surplus: number;
  /** Gains on what was sold. */
  realised: number;
  /** Changes in value (a newer CAS's, or yours). */
  unrealised: number;
  /** Balances added (an account's opening) and an owner's money in or out. */
  added: number;
  closing: number;
  /** opening + surplus + realised + unrealised + added = closing (I-5). */
  holds: boolean;
}

/** How net worth went from the day before `from` to the end of `to` (I-5). */
export function worthBridge(b: ReportBook, from: string, to: string): WorthBridge {
  let income = 0, spending = 0, realised = 0, unrealised = 0, added = 0;
  for (const p of b.postings) {
    if (p.date < from || p.date > to) continue;
    const c = p.cr - p.dr;
    switch (p.account.cls) {
      case 'income': income += c; break;
      case 'expense': spending -= c; break;
      case 'gain': if (p.account.key === 'gain:realised') realised += c; else unrealised += c; break;
      case 'equity': added += c; break;
    }
  }
  const opening = worth({ postings: b.postings as Posting[], accounts: b.accounts as Map<string, LedgerAccount> }, dayBefore(from)).total;
  const closing = worth({ postings: b.postings as Posting[], accounts: b.accounts as Map<string, LedgerAccount> }, to).total;
  const surplus = income - spending;
  return {
    from, to,
    opening: rupees(opening), surplus: rupees(surplus), realised: rupees(realised), unrealised: rupees(unrealised), added: rupees(added), closing: rupees(closing),
    holds: opening + surplus + realised + unrealised + added === closing,
  };
}

/**
 * How much net worth went up or down: what was kept, gains, and values. Not
 * the balances added: a loan or a flat someone already had changes what the
 * books know about, not what they're worth (24 Dec 2026: adding an old home
 * loan read "Down ₹37.6L this month").
 */
export const worthChange = (b: Pick<WorthBridge, 'surplus' | 'realised' | 'unrealised'>): number =>
  Math.round((b.surplus + b.realised + b.unrealised) * 100) / 100;

/** "Up ₹76.9K this month, not counting −₹38.4L of balances added". */
export function worthChangeWords(b: WorthBridge, when: string, money: (n: number) => string): string {
  const change = worthChange(b);
  const said = change === 0 ? `No change ${when}` : `${change > 0 ? 'Up' : 'Down'} ${money(Math.abs(change))} ${when}`;
  return b.added === 0 ? said : `${said}, not counting ${b.added > 0 ? '+' : '−'}${money(Math.abs(b.added))} of balances added`;
}

/** Net worth at each month's end, oldest first (rupees). */
export function worthTrend(b: ReportBook, months: readonly string[]): { month: string; total: number }[] {
  const w = { postings: b.postings as Posting[], accounts: b.accounts as Map<string, LedgerAccount> };
  return months.map(month => ({ month, total: rupees(worth(w, monthRange(month).to).total) }));
}

/** The twelve months up to `month`, oldest first. */
export function lastMonths(month: string, count = 12): string[] {
  const out = [month];
  while (out.length < count) out.unshift(prevMonth(out[0]));
  return out;
}

export interface MixSlice {
  label: string;
  /** 0 to 1 of everything owned. */
  share: number;
  amount: number;
}

/** What net worth's assets are made of: property, market and alternatives, retirement, cash and deposits, the rest. */
export function assetMix(r: NetWorthReport): MixSlice[] {
  const bucket: Readonly<Record<string, string>> = {
    'Property': 'Property', 'Property under construction': 'Property', 'Vehicles and valuables': 'Property',
    'Mutual funds and shares': 'Market and AIF', 'AIF and PMS': 'Market and AIF',
    'Retirement and policies': 'Retirement',
    'Cash and bank': 'Cash and deposits', 'Fixed deposits': 'Cash and deposits',
  };
  const by = new Map<string, number>();
  let total = 0;
  for (const l of r.assets.lines) {
    if (l.amount <= 0) continue;
    const k = bucket[l.label] ?? 'Other';
    by.set(k, (by.get(k) ?? 0) + l.amount);
    total += l.amount;
  }
  if (total <= 0) return [];
  return [...by.entries()].map(([label, amount]) => ({ label, amount, share: amount / total })).sort((a, b) => b.amount - a.amount);
}
