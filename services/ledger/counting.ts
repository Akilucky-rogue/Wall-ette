// ═══════════════════════════════════════════════════════════════
// COUNTING — the ledger, as the screens before 1.15 read it
// ═══════════════════════════════════════════════════════════════
//
// Home, Pulse, Story, Splitz and the shares read entries: each spending,
// income or money moved (services/spend.ts FlowInfo), and `counted`, the
// entries that count. From 1.15 both come from the ledger, so every screen
// gives the numbers Cash flow, Budget and Net worth give:
//   - an entry counts as spending or income when its event has an Expense
//     or Income line; otherwise it's money moved, for the reason its field
//     gives (your accounts, Cash, investments, loans and cards, …);
//   - `counted` holds one item per Income or Expense line: most entries are
//     one line, the entry itself; a payment split with friends is your share
//     (`<id>`); income with TDS counts gross; a sale's fees and income parts
//     are items of their own (`<id>~<field>`). A refund on a spending field is
//     a negative amount of that spending (the framework's contra), never income.
//
// No React or Firebase imports: scripts/check-ledger-wallet.mjs runs it.

import { TransactionType, type Transaction } from '../../types';
import { CASH_KEY, OTHER_ENTRIES } from '../accounts';
import type { FlowInfo, MovedKind } from '../spend';
import { measure } from './metrics';
import { fieldLabel, type Field } from './fields';
import type { Posting } from './engine';
import { isUnsorted, type EntryBooking, type WalletBook } from './wallet';


/** What entries waiting for Review show as their category. */
export const TO_REVIEW = 'To review';

/** Why an entry is money moved, from the field it books to. */
export function movedKindOf(f: Field, b?: EntryBooking): MovedKind {
  if (b?.why === 'reversal' || f.nature === 'reversal') return 'reversal';
  if (b?.why === 'split') return 'hub';
  if (f.code === 'TR-002' || f.code === 'TR-003') return 'cash';
  if (f.code === 'TR-010' || f.code === 'OUT-071' || f.code === 'OUT-072' || f.nature === 'borrowing' || f.nature === 'repayment') return 'loan';
  if (f.nature === 'transfer') return 'mine';
  if (f.nature === 'equity') return 'owner';
  if (f.nature === 'opening' || f.kind === 'adj') return 'adjustment';
  if (isUnsorted(f.code)) return 'unsorted';
  if (f.nature === 'clearing') return 'pending';
  if (f.code === 'OUT-069' || f.code === 'IN-043') return 'ignore';
  if (f.group === 'Lending & Recoverable Payments' || f.group === 'Lending Recoveries') return f.code === 'OUT-066' ? 'family' : 'lent';
  return 'investment';
}

export interface Counting {
  /** Every entry under its field's label ("To review" while unsorted). */
  shown: Transaction[];
  /** How an entry counts: spending, income or money moved. */
  flowOf: (t: Transaction) => FlowInfo;
  /** One item per Income or Expense line, newest first. */
  counted: Transaction[];
}

const byNewest = (a: Transaction, b: Transaction): number => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0);
const LENT: FlowInfo = { flow: 'moved', moved: 'hub', rule: null };
const CASH_SIDE: FlowInfo = { flow: 'moved', moved: 'cash', rule: null };
const COUNT_FOUND: FlowInfo = { flow: 'moved', moved: 'adjustment', rule: null };

/**
 * `entries`: the wallet's entries as saved; `owed`: your shares of what
 * friends paid, when they count. `fallback` books an entry the wallet
 * doesn't hold (an import's rows before they're added).
 */
export function countWallet(
  wb: WalletBook,
  entries: readonly Transaction[],
  owed: readonly Transaction[] = [],
  fallback?: (t: Transaction) => FlowInfo,
): Counting {
  const lines = new Map<string, Posting[]>();
  for (const p of wb.postings) {
    if (p.account.cls !== 'income' && p.account.cls !== 'expense') continue;
    const list = lines.get(p.event);
    if (list) list.push(p); else lines.set(p.event, [p]);
  }

  const flows = new Map<string, FlowInfo>();
  const shown: Transaction[] = [];
  const counted: Transaction[] = [];

  const label = (b: EntryBooking | undefined, t: Transaction): string => {
    if (!b) return t.category;
    if (isUnsorted(b.field)) return TO_REVIEW;
    const f = wb.chart.get(b.field);
    return f ? fieldLabel(f) : t.category;
  };

  for (const t of entries) {
    const b = wb.entries.get(t.id);
    const category = label(b, t);
    const s = category === t.category ? t : { ...t, category };
    shown.push(s);
    if (!b) continue;
    const own = b.posts ? lines.get(t.id) ?? [] : [];
    const m = measure(own);
    const f = wb.chart.get(b.field);
    let info: FlowInfo;
    if (m.spending !== 0 && (t.type === TransactionType.EXPENSE || m.income === 0)) info = { flow: 'spend', moved: null, rule: b.rule ?? null };
    else if (m.income !== 0) info = { flow: 'income', moved: null, rule: b.rule ?? null };
    else info = { flow: 'moved', moved: f ? movedKindOf(f, b) : 'adjustment', rule: b.rule ?? null };
    flows.set(t.id, info);

    // The lines as items: the entry itself when it's one line for its whole amount, the way it moved.
    const paise = Math.round(t.amount * 100);
    if (own.length === 1) {
      const p = own[0];
      const isIncome = p.account.cls === 'income';
      const net = isIncome ? p.cr - p.dr : p.dr - p.cr;
      const sameWay = isIncome === (t.type === TransactionType.INCOME);
      if (net === paise && sameWay) { counted.push(s); continue; }
    }
    for (const p of own) {
      const isIncome = p.account.cls === 'income';
      const net = isIncome ? p.cr - p.dr : p.dr - p.cr;
      if (!net) continue;
      const code = p.account.type ?? '';
      const lf = wb.chart.get(code);
      const { typedAmount: _a, typedCurrency: _c, ...plain } = s;
      const item: Transaction = {
        ...plain,
        id: own.length === 1 || (code === b.field && !isIncome) ? t.id : `${t.id}~${code}`,
        type: isIncome ? TransactionType.INCOME : TransactionType.EXPENSE,
        amount: net / 100,
        category: lf ? fieldLabel(lf) : category,
      };
      // A split payment: your share keeps the entry's id; what friends owe isn't an item.
      if (b.why === 'split' && !isIncome) item.id = t.id;
      counted.push(item);
      flows.set(item.id, { flow: isIncome ? 'income' : 'spend', moved: null, rule: b.rule ?? null });
    }
  }

  // What clearings found (an EMI's interest, an FD's interest, a sale's gain or fees): items of the first entry they explain.
  const firstCleared = new Map<string, Transaction>();
  for (const t of shown) {
    const b = wb.entries.get(t.id);
    if (b?.cleared && !firstCleared.has(b.cleared)) firstCleared.set(b.cleared, t);
  }
  for (const [event, list] of lines) {
    if (!event.startsWith('clear:')) continue;
    const base = firstCleared.get(event.slice(6));
    if (!base) continue;
    for (const p of list) {
      const isIncome = p.account.cls === 'income';
      const net = isIncome ? p.cr - p.dr : p.dr - p.cr;
      if (!net) continue;
      const code = p.account.type ?? '';
      const lf = wb.chart.get(code);
      const { typedAmount: _a, typedCurrency: _c, ...plain } = base;
      const item: Transaction = {
        ...plain, id: `${base.id}~${code}`, type: isIncome ? TransactionType.INCOME : TransactionType.EXPENSE,
        amount: net / 100, category: lf ? fieldLabel(lf) : base.category, date: p.date,
      };
      counted.push(item);
      flows.set(item.id, { flow: isIncome ? 'income' : 'spend', moved: null, rule: null });
    }
  }

  // What the ledger books with no entry of its own: what a count of Cash or a wallet found gone (spending,
  // not itemised), and a deposit's interest added at each month end. Cash's count keeps its account, so it
  // reads as Cash's (services/accounts.ts countSides makes the same item for balances).
  for (const e of wb.events) {
    if (!e.id.startsWith('count:') && !e.id.startsWith('accrue:')) continue;
    const list = lines.get(e.id);
    if (!list) continue;
    const other = e.lines?.find(l => l.account.cls !== 'income' && l.account.cls !== 'expense')?.account;
    const cash = e.id.startsWith(`count:${CASH_KEY}:`);
    for (const p of list) {
      const isIncome = p.account.cls === 'income';
      const net = isIncome ? p.cr - p.dr : p.dr - p.cr;
      if (!net) continue;
      const code = p.account.type ?? '';
      const lf = wb.chart.get(code);
      const item: Transaction = {
        id: list.length === 1 ? e.id : `${e.id}~${code}`,
        amount: net / 100,
        type: isIncome ? TransactionType.INCOME : TransactionType.EXPENSE,
        category: lf ? fieldLabel(lf) : code,
        date: p.date,
        merchant: e.id.startsWith('count:') ? (cash ? 'Cash count' : `${other?.label ?? 'Wallet'} count`) : other?.label ?? other?.name.replace(/^Holding: /, '') ?? 'Deposit',
        account: cash ? CASH_KEY : OTHER_ENTRIES,
        ...(cash ? { countOf: e.id } : {}),
      };
      counted.push(item);
      flows.set(item.id, { flow: isIncome ? 'income' : 'spend', moved: null, rule: null });
    }
  }

  for (const t of owed) {
    const b = wb.entries.get(t.id);
    const f = b ? wb.chart.get(b.field) : undefined;
    const item = f ? { ...t, category: fieldLabel(f) } : t;
    counted.push(item);
    flows.set(t.id, { flow: 'spend', moved: null, rule: null });
  }
  counted.sort(byNewest);

  const unknown = new WeakMap<Transaction, FlowInfo>();
  const flowOf = (t: Transaction): FlowInfo => {
    // Worked-out parts of the entry lists screens keep (services/hubLedger.ts withHub, services/accounts.ts cashMoves).
    if (t.hubPart === 'lent') return LENT;
    if (t.cashOf) return CASH_SIDE;
    // What a count found: spending, or (more in hand than logged) an opening.
    if (t.countOf) return flows.get(t.countOf) ?? COUNT_FOUND;
    const known = flows.get(t.id);
    if (known) return known;
    if (!fallback) return { flow: t.type === TransactionType.INCOME ? 'income' : 'spend', moved: null, rule: null };
    let info = unknown.get(t);
    if (!info) { info = fallback(t); unknown.set(t, info); }
    return info;
  };
  return { shown, flowOf, counted };
}
