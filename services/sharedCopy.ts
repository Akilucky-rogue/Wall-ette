/**
 * What a share shows (docs: "Plan Shared, profiles and money terms" §3): the
 * copy the owner's own device writes for the person they chose, cut to the
 * share's level, accounts and months (components/app/SharedHost.tsx writes it;
 * firestore.rules refuse anything outside the level and months).
 *
 *   Balances     each account's balance now, by name (never its number), the
 *                total, and what went into and came out of investments and
 *                loans over the share's months
 *   Summary      also, for each month: inflow and outflow by nature, income
 *                and spending, spending by category
 *   Every entry  also each entry: day, payee as Vault shows it, category,
 *                nature, amount, account name; its note only if the owner
 *                chose to include notes; from 1.13.0, for Books, the other
 *                half of a move inside the wallet when that half is shared
 *                too, and whether it's in Cash
 *
 * A business's or an HUF's wallet says so on the balances (what a business
 * does and how it's set up, never its GSTIN), so the person sees its Books.
 *
 * Inflow and outflow are Home's (services/cashflow.ts): every rupee in and
 * out of the accounts shared, with money that only moved between two of
 * them (or to and from Cash, or sent back by the bank) left out when both
 * sides are shared, so a month's nature rows add up to its inflow and
 * outflow. Income and spending are Pulse's (the wallet's `counted`).
 *
 * No React or Firebase imports: scripts/check-shared-copy.mjs runs it in Node.
 */
import { TransactionType, type Transaction } from '../types';
import { prettyMerchant } from './analyticsService';
import { accountSummaries, entryAccount, legacyAccount, CASH_KEY, OTHER_ENTRIES, type AccountAnchors } from './accounts';
import type { InsidePairs } from './cashflow';
import type { FlowInfo } from './spend';
import type { MonthStatements } from './ledger/snapshots';
import type { TaxPack } from './taxPack';
import {
  LIMITS, type CopyDoc, type Level, type Nature, type Period, type ShareBalances, type ShareEntriesPart, type ShareEntry,
  type ShareMonth, type ShareWallet,
} from './shareTypes';

// As Home reads an entry's day (services/cashflow.ts).
const dayOf = (t: Transaction): string => (typeof t.date === 'string' ? t.date.slice(0, 10) : '');
const paise = (rupees: number): number => Math.round(rupees * 100);

// ── Months ──────────────────────────────────────────────────────────────────

/**
 * Today in India (YYYY-MM-DD), as the server and the rules reckon a share's
 * months, wherever this device is.
 */
export const indiaDay = (now: Date = new Date()): string =>
  new Date(now.getTime() + 330 * 60_000).toISOString().slice(0, 10);

const monthIndex = (m: string): number => Number(m.slice(0, 4)) * 12 + Number(m.slice(5, 7)) - 1;
const monthOf = (i: number): string => `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`;

/**
 * The months a share covers today, oldest first, as the server reckons them
 * (functions/src/shared.ts shareMonths): never after this month; the last
 * 12 roll on.
 */
export function shareMonths(s: { period: Period; from: string; to?: string }, today: string): string[] {
  const now = monthIndex(today.slice(0, 7));
  let first = monthIndex(s.from);
  if (s.period === 'last12') first = Math.max(first, now - 11);
  const last = Math.min(s.to ? monthIndex(s.to) : now, now);
  const out: string[] = [];
  for (let i = first; i <= last; i++) out.push(monthOf(i));
  return out;
}

/** The financial year a month falls in, by its first month: 2026-02 → 2025-04. */
export const fyStart = (month: string): string => {
  const i = monthIndex(month);
  return `${Math.floor(i / 12) - (i % 12 < 3 ? 1 : 0)}-04`;
};

// ── Natures ─────────────────────────────────────────────────────────────────

/**
 * What an entry was in a wallet: natureOf, and in a business's wallet (from
 * 1.13.0) money to or from "My own account" that isn't a move between two of
 * the business's own accounts is the owner's: capital introduced or drawings.
 */
export function natureIn(t: Pick<Transaction, 'id' | 'category' | 'type'>, info: FlowInfo, pairs: InsidePairs, business: boolean): Nature {
  if (business && info.moved === 'mine' && !pairs.other.has(t.id)) return 'owner';
  return natureOf(t, info);
}

/**
 * What an entry was (docs: Plan, §1), from how the wallet counts it. From
 * 1.15.0 a refund is money in that makes spending smaller (the ledger's
 * contra), never income; "Refunds" is how versions before it named one.
 */
export function natureOf(t: Pick<Transaction, 'category' | 'type'>, info: FlowInfo): Nature {
  if (info.flow === 'income') return t.category === 'Refunds' ? 'refund' : 'income';
  if (info.flow === 'spend') return t.type === TransactionType.INCOME ? 'refund' : 'spending';
  switch (info.moved) {
    case 'mine': return 'own';
    case 'family': return 'family';
    case 'lent': return 'family';
    case 'investment': return 'investment';
    case 'loan': return 'loan';
    case 'hub': return 'friends';
    case 'cash': return 'cash';
    case 'reversal': return 'reversal';
    case 'owner': return 'owner';
    default: return 'other';
  }
}

// ── Names, with no account numbers ──────────────────────────────────────────

/** A name a viewer may see: any run of three or more digits (and its dots or x's) taken out. */
export const withoutNumbers = (name: string): string =>
  name.replace(/[•*xX]*\d{3,}/g, '').replace(/\s+/g, ' ').trim();

/**
 * Each account's name for the person shared with: the name the owner gave
 * it, or its bank; Cash; "Other entries". Never its number. Two alike get
 * "(2)", "(3)".
 */
export function shareAccountNames(keys: readonly string[], anchors: AccountAnchors): Map<string, string> {
  const out = new Map<string, string>();
  const used = new Map<string, number>();
  for (const key of keys) {
    const a = anchors[key];
    const base = key === CASH_KEY ? 'Cash'
      : key === OTHER_ENTRIES ? 'Other entries'
      : withoutNumbers(a?.name?.trim() || a?.bank || key.split(':')[0].split('-').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ')) || 'Account';
    const n = (used.get(base) ?? 0) + 1;
    used.set(base, n);
    out.set(key, n === 1 ? base : `${base} (${n})`);
  }
  return out;
}

/**
 * A payee a viewer may see: as Vault shows it, with no run of four or more
 * digits (an account number, a reference, a phone number), so Cash's
 * "From HDFC Bank ••1234" reads "From HDFC Bank".
 */
export const sharePayee = (t: Pick<Transaction, 'merchant' | 'category'>): string => {
  const shown = prettyMerchant(t.merchant || t.category)
    .replace(/[•*xX#]*\d{4,}/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s/:·-]+|[\s/:·-]+$/g, '')
    .trim();
  return (shown || withoutNumbers(t.category || '') || 'Entry').slice(0, LIMITS.payee);
};

// ── The copy ────────────────────────────────────────────────────────────────

export interface CopyInput {
  share: { level: Level; period: Period; from: string; to?: string; notes: boolean; allAccounts: boolean };
  /** The accounts it covers, by key; null for all of them. */
  keys: readonly string[] | null;
  /**
   * Every entry as it counts, money moved included: the wallet's `ledger`
   * (each payment split in Split as your share and the part lent, Cash's
   * side of each withdrawal). Adds up to the balance.
   */
  entries: readonly Transaction[];
  /** Income and spending as Pulse counts them. */
  counted: readonly Transaction[];
  flowOf: (t: Transaction) => FlowInfo;
  anchors: AccountAnchors;
  /** What the wallet's opening balance holds that no account claims. */
  unassignedOpening: number;
  /** Moves inside the wallet (services/cashflow.ts insidePairs). */
  pairs: InsidePairs;
  today: string;
  updatedAt: string;
  /** A business's wallet (from 1.13.0): its owner's money shows as capital and drawings. */
  business?: boolean;
  /** A business's or an HUF's wallet (from 1.13.0), written on the balances so the person sees its Books. */
  wallet?: ShareWallet;
  /**
   * From 1.15.0, for a share of every account: a month's statements from the
   * ledger at the share's level (services/ledger/snapshots.ts); null for a
   * month with nothing to say.
   */
  statements?: (month: string, level: Level) => MonthStatements | null;
  /**
   * From 1.15.0, at Every entry for a share of every account: a financial
   * year's tax pack from the ledger, over the year's months the share holds.
   */
  taxPack?: (fyStart: string, months: readonly string[]) => TaxPack | null;
  /** false: the owner's plan has no tax pack, so none is written and the balances say so. */
  taxPackOpen?: boolean;
}

/** Plain data for Firestore: no undefined anywhere (it refuses them), numbers that aren't finite as null. */
const plain = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

/** A wallet's kind as the copy carries it: only what Books need. */
export function shareWallet(w: ShareWallet | undefined): ShareWallet | undefined {
  if (!w) return undefined;
  if (w.type === 'huf') return { type: 'huf' };
  return { type: 'business', does: w.does ?? 'other', form: w.form ?? 'proprietorship', gst: !!w.gst };
}

/** A category as a map key Firestore takes: never empty, never __reserved__. */
const categoryKey = (c: string | undefined): string => {
  const s = (c ?? '').trim().slice(0, 60);
  return !s ? 'Uncategorised' : /^__.*__$/.test(s) ? s.replace(/^_+|_+$/g, '') || 'Uncategorised' : s;
};

/** The biggest categories, the rest as "Other", within the rules' 60. */
function capCategories(by: Map<string, number>): Record<string, number> {
  const rows = [...by.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  if (rows.length <= LIMITS.categories) return Object.fromEntries(rows);
  const kept = rows.slice(0, LIMITS.categories - 1);
  const rest = rows.slice(LIMITS.categories - 1).reduce((s, [, v]) => s + v, 0);
  const other = kept.find(([k]) => k === 'Other');
  if (other) other[1] += rest; else kept.push(['Other', rest]);
  return Object.fromEntries(kept);
}

// ── Parts of a month's entries ──────────────────────────────────────────────

/** Bytes of a string in UTF-8. */
const utf8 = (s: string): number => {
  let n = 0;
  for (const ch of s) {
    const c = ch.codePointAt(0)!;
    n += c < 0x80 ? 1 : c < 0x800 ? 2 : c < 0x10000 ? 3 : 4;
  }
  return n;
};

/** An entry's size as Firestore counts it: each field's name and value. */
export const entryBytes = (e: ShareEntry): number => {
  let n = 0;
  for (const [k, v] of Object.entries(e)) n += utf8(k) + 1 + (typeof v === 'number' ? 8 : utf8(String(v)) + 1);
  return n;
};

/** Most of a part's 1 MiB a month's entries may take, leaving room for the rest of the document. */
export const PART_BYTES = 800_000;

/** A month's entries in parts: at most 2,000 to a part, and well inside a document's size. */
export function inParts(rows: readonly ShareEntry[]): ShareEntry[][] {
  const parts: ShareEntry[][] = [];
  let part: ShareEntry[] = [];
  let bytes = 0;
  for (const e of rows) {
    const b = entryBytes(e);
    if (part.length && (part.length >= LIMITS.entriesPerPart || bytes + b > PART_BYTES)) {
      parts.push(part);
      part = [];
      bytes = 0;
    }
    part.push(e);
    bytes += b;
  }
  if (part.length) parts.push(part);
  return parts;
}

/** The documents a share should hold now, by id: balances, and each month's summary and entries as its level has them. */
export function buildCopy(i: CopyInput): Map<string, CopyDoc> {
  const legacy = legacyAccount(i.anchors);
  const accountOf = (t: Transaction): string => entryAccount(t, legacy);
  const keep = i.keys === null ? () => true : ((set: Set<string>) => (t: Transaction) => set.has(accountOf(t)))(new Set(i.keys));
  const entries = i.entries.filter(keep);
  const counted = i.counted.filter(keep);
  const months = shareMonths(i.share, i.today);
  const inMonths = new Set(months);
  const out = new Map<string, CopyDoc>();
  const business = !!i.business || i.wallet?.type === 'business';
  const wallet = shareWallet(i.wallet);

  // ── Balances ──
  const summaries = accountSummaries(i.entries, i.anchors, i.unassignedOpening);
  const all = [...summaries.accounts, ...(summaries.other ? [summaries.other] : [])]
    .filter(s => (i.keys === null ? true : i.keys.includes(s.key)));
  const names = shareAccountNames(all.map(s => s.key), i.anchors);
  let investIn = 0, investOut = 0, borrowIn = 0, borrowOut = 0, newest = '';
  for (const t of entries) {
    const day = dayOf(t);
    if (day > i.today) continue;
    if (day > newest) newest = day;
    if (!inMonths.has(day.slice(0, 7))) continue;
    const moved = i.flowOf(t).moved;
    const a = paise(t.amount);
    const isIn = t.type === TransactionType.INCOME;
    if (moved === 'investment') { if (isIn) investIn += a; else investOut += a; }
    if (moved === 'loan') { if (isIn) borrowIn += a; else borrowOut += a; }
  }
  const balances: ShareBalances = {
    kind: 'balances',
    asOf: newest || i.today,
    accounts: all.slice(0, 21).map(s => ({
      n: names.get(s.key) ?? 'Account',
      k: s.key === CASH_KEY ? 'cash' : s.key === OTHER_ENTRIES ? 'other' : 'bank',
      b: paise(s.balance),
    })),
    total: all.reduce((sum, s) => sum + paise(s.balance), 0),
    investing: { in: investIn, out: investOut },
    borrowing: { in: borrowIn, out: borrowOut },
    updatedAt: i.updatedAt,
  };
  if (wallet) balances.wallet = wallet;
  if (i.taxPackOpen === false) balances.taxPack = false;
  out.set('balances', balances);

  // ── Statements (1.15.0): only for a share of every account, as the ledger is the whole wallet's ──
  if (i.share.allAccounts && i.statements) {
    for (const month of months) {
      const st = i.statements(month, i.share.level);
      if (st) out.set(`s_${month}`, { kind: 'statements', month, st: plain(st), updatedAt: i.updatedAt });
    }
  }
  if (i.share.allAccounts && i.taxPack && i.taxPackOpen !== false && i.share.level === 'entries') {
    for (const fy of [...new Set(months.map(fyStart))]) {
      const pack = i.taxPack(fy, months.filter(m => fyStart(m) === fy));
      if (pack) out.set(`tx_${fy.slice(0, 4)}`, { kind: 'tax', fy, pack: plain(pack), updatedAt: i.updatedAt });
    }
  }
  if (i.share.level === 'balances') return out;

  // ── Months ──
  const byMonth = new Map<string, Transaction[]>();
  for (const t of entries) {
    const m = dayOf(t).slice(0, 7);
    if (!inMonths.has(m)) continue;
    const list = byMonth.get(m);
    if (list) list.push(t); else byMonth.set(m, [t]);
  }
  const monthOfId = new Map(entries.map(t => [t.id, dayOf(t).slice(0, 7)]));
  const accountName = shareAccountNames([...new Set(entries.map(accountOf))], i.anchors);
  const many = accountName.size > 1;
  // A move's other half is linked when it's shared too (its account and month), for Books.
  const sharedHalf = (id: string | undefined): boolean => id !== undefined && inMonths.has(monthOfId.get(id) ?? '');

  for (const month of months) {
    const list = byMonth.get(month) ?? [];
    const inBy: Partial<Record<Nature, number>> = {};
    const outBy: Partial<Record<Nature, number>> = {};
    let inflow = 0, outflow = 0;
    for (const t of list) {
      // Left out when both sides of a move inside the wallet are shared, in this month.
      const other = i.pairs.other.get(t.id);
      if (other !== undefined && monthOfId.get(other) === month) continue;
      const n = natureIn(t, i.flowOf(t), i.pairs, business);
      const a = paise(t.amount);
      if (t.type === TransactionType.INCOME) { inBy[n] = (inBy[n] ?? 0) + a; inflow += a; }
      else { outBy[n] = (outBy[n] ?? 0) + a; outflow += a; }
    }
    let income = 0, spending = 0;
    const byCategory = new Map<string, number>();
    for (const t of counted) {
      if (dayOf(t).slice(0, 7) !== month) continue;
      const a = paise(t.amount);
      if (!(a > 0)) continue;
      if (t.type === TransactionType.INCOME) income += a;
      else {
        spending += a;
        const c = categoryKey(t.category);
        byCategory.set(c, (byCategory.get(c) ?? 0) + a);
      }
    }
    const summary: ShareMonth = {
      kind: 'month', month, inflow, outflow, income, spending, inBy, outBy,
      byCategory: capCategories(byCategory),
      updatedAt: i.updatedAt,
    };

    if (i.share.level === 'entries') {
      const rows: ShareEntry[] = list
        .map(t => {
          const e: ShareEntry = {
            id: t.id.slice(0, 120),
            d: dayOf(t),
            p: sharePayee(t),
            c: categoryKey(t.category),
            n: natureIn(t, i.flowOf(t), i.pairs, business),
            a: paise(t.amount),
            t: t.type === TransactionType.INCOME ? 'i' : 'o',
          };
          if (many) e.ac = accountName.get(accountOf(t)) ?? 'Account';
          const note = i.share.notes ? (t.note ?? '').replace(/\s+/g, ' ').trim().slice(0, LIMITS.note) : '';
          if (note) e.no = note;
          const other = i.pairs.other.get(t.id);
          if (sharedHalf(other)) e.o = other!.slice(0, 120);
          if (accountOf(t) === CASH_KEY) e.k = 'cash';
          return e;
        })
        .sort((x, y) => y.d.localeCompare(x.d) || y.a - x.a || x.id.localeCompare(y.id));
      const parts = inParts(rows).slice(0, LIMITS.parts);
      summary.parts = parts.length;
      parts.forEach((list, p) => {
        const part: ShareEntriesPart = { kind: 'entries', month, part: p + 1, entries: list, updatedAt: i.updatedAt };
        out.set(`e_${month}_${p + 1}`, part);
      });
    }
    out.set(`m_${month}`, summary);
  }
  return out;
}

/** JSON with every object's keys sorted, however deep, so the same content reads the same. */
const canonical = (v: unknown): string => {
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o).sort().map(k => `${JSON.stringify(k)}:${canonical(o[k])}`).join(',')}}`;
  }
  return JSON.stringify(v) ?? 'null';
};

/** A document's content without its time, to tell whether it changed since it was written. */
export const copySignature = (d: CopyDoc): string => {
  const { updatedAt: _ignored, ...rest } = d;
  return canonical(rest);
};

/**
 * What to write and what to delete: every wanted document that isn't on the
 * server as it is (`have`: id → signature), and every one there that isn't
 * wanted any more.
 */
export function copyPlan(want: ReadonlyMap<string, CopyDoc>, have: ReadonlyMap<string, string>): { write: string[]; remove: string[] } {
  // A month's entries before its summary (which says how many parts it has), the balances after them, the statements last.
  const rank = (id: string): number => (id.startsWith('e_') ? 0 : id.startsWith('m_') ? 1 : id === 'balances' ? 2 : 3);
  const write = [...want.entries()]
    .filter(([id, d]) => have.get(id) !== copySignature(d))
    .map(([id]) => id)
    .sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
  const remove = [...have.keys()].filter(id => !want.has(id)).sort();
  return { write, remove };
}

// ── For the person it's shared with: the copy as CSV ────────────────────────

const csvCell = (s: string): string => `"${s.replace(/"/g, '""')}"`;
// A cell that starts like a formula is written as text (CSV injection).
const csvSafe = (s: string): string => csvCell(/^[=+\-@\t\r]/.test(s) ? `'${s}` : s);
const rupees = (p: number): string => (p / 100).toFixed(2);
const NATURE_ORDER: readonly Nature[] = ['income', 'refund', 'spending', 'investment', 'loan', 'family', 'friends', 'own', 'cash', 'reversal', 'owner', 'other'];
const NATURE_HEAD: Record<Nature, string> = {
  income: 'Income', refund: 'Refunds', spending: 'Spending', investment: 'Investments', loan: 'Loans and cards',
  family: 'Family', friends: 'Friends', own: 'Own accounts', cash: 'Cash', reversal: 'Reversed', owner: 'Capital and drawings', other: 'Other',
};

/** The months the copy holds, oldest first. */
export const copyMonths = (docs: ReadonlyMap<string, CopyDoc>): string[] =>
  [...docs.values()].filter((d): d is ShareMonth => d.kind === 'month').map(d => d.month).sort();

/** A month's entries from its parts, newest first. */
export function monthEntries(docs: ReadonlyMap<string, CopyDoc>, month: string): ShareEntry[] {
  const m = docs.get(`m_${month}`);
  const parts = m && m.kind === 'month' ? m.parts ?? 0 : 0;
  const out: ShareEntry[] = [];
  for (let p = 1; p <= parts; p++) {
    const d = docs.get(`e_${month}_${p}`);
    if (d && d.kind === 'entries') out.push(...d.entries);
  }
  return out;
}

/**
 * Each month as a row, in rupees: inflow and outflow (money moved between
 * the accounts shared left out), income, spending, then inflow and outflow
 * by kind.
 */
export function summaryCsv(docs: ReadonlyMap<string, CopyDoc>): { csv: string; rows: number } {
  const months = copyMonths(docs).map(m => docs.get(`m_${m}`) as ShareMonth);
  const head = ['Month', 'Inflow (INR)', 'Outflow (INR)', 'Income (INR)', 'Spending (INR)',
    ...NATURE_ORDER.map(n => `In: ${NATURE_HEAD[n]}`), ...NATURE_ORDER.map(n => `Out: ${NATURE_HEAD[n]}`)];
  const rows = months.map(m => [
    m.month, rupees(m.inflow), rupees(m.outflow), rupees(m.income), rupees(m.spending),
    ...NATURE_ORDER.map(n => rupees(m.inBy[n] ?? 0)), ...NATURE_ORDER.map(n => rupees(m.outBy[n] ?? 0)),
  ].join(','));
  return { csv: [head.map(csvCell).join(','), ...rows].join('\n'), rows: rows.length };
}

/** Every entry the copy holds, oldest first, in rupees, with its kind and account. */
export function entriesCsv(docs: ReadonlyMap<string, CopyDoc>, month?: string): { csv: string; rows: number } {
  const months = month ? [month] : copyMonths(docs);
  const list = months.flatMap(m => monthEntries(docs, m)).sort((a, b) => a.d.localeCompare(b.d) || a.id.localeCompare(b.id));
  const head = ['Date', 'Payee', 'Category', 'Kind', 'Inflow (INR)', 'Outflow (INR)', 'Account', 'Note'];
  const rows = list.map(e => [
    e.d, csvSafe(e.p), csvSafe(e.c), NATURE_HEAD[e.n] ?? 'Other',
    e.t === 'i' ? rupees(e.a) : '', e.t === 'o' ? rupees(e.a) : '',
    csvSafe(e.ac ?? ''), csvSafe(e.no ?? ''),
  ].join(','));
  return { csv: [head.map(csvCell).join(','), ...rows].join('\n'), rows: rows.length };
}
