// ═══════════════════════════════════════════════════════════════
// ENGINE — a wallet's events, booked (1.15.0)
// ═══════════════════════════════════════════════════════════════
//
// book() posts every event with its template, keeps the ones that balance
// (I-1) and reports the rest, then walks the clearing accounts day by day:
// none may go past zero against the side it was opened from (I-6). Every
// report — cash flow, budget, net worth — reads the postings it returns, so
// they agree with each other to the paisa.
//
// No React or Firebase imports: scripts/check-ledger.mjs runs it in Node.

import { IN_NET_WORTH, type ClearingCode, type LedgerAccount } from './accounts';
import { balanced } from './metrics';
import { CLEARING_SIDE, post, type LedgerEvent, type Status } from './templates';

/** One line of the ledger: an event's line, with the event's date, field and status. */
export interface Posting {
  event: string;
  date: string;
  field: string;
  status: Status;
  account: LedgerAccount;
  dr: number;
  cr: number;
}

export interface Problem {
  /** I-1: an event that doesn't balance or can't be booked (left out); I-6: a clearing account past zero. */
  rule: 'I-1' | 'I-6';
  event?: string;
  account?: string;
  date?: string;
  detail: string;
}

export interface Book {
  /** By date, then in the order the events were given. */
  postings: Posting[];
  /** Every account a posting names, by key. */
  accounts: Map<string, LedgerAccount>;
  problems: Problem[];
}

export function book(events: Iterable<LedgerEvent>): Book {
  const postings: Posting[] = [];
  const accounts = new Map<string, LedgerAccount>();
  const problems: Problem[] = [];

  for (const e of events) {
    let lines;
    try {
      lines = post(e);
    } catch (err) {
      problems.push({ rule: 'I-1', event: e.id, date: e.date, detail: err instanceof Error ? err.message : String(err) });
      continue;
    }
    if (!balanced(lines)) {
      problems.push({ rule: 'I-1', event: e.id, date: e.date, detail: `${e.field}: the lines don't balance` });
      continue;
    }
    for (const l of lines) {
      const known = accounts.get(l.account.key);
      if (!known) accounts.set(l.account.key, l.account);
      postings.push({ event: e.id, date: e.date, field: e.field, status: e.status, account: known ?? l.account, dr: l.dr, cr: l.cr });
    }
  }
  // A stable sort keeps each day's events in the order given.
  postings.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));

  // I-6, at each day's end: a money-in clearing account keeps a credit balance, a money-out one a debit balance.
  const running = new Map<string, number>();
  const touched = new Set<string>();
  let day = '';
  const endOfDay = () => {
    for (const key of touched) {
      const balance = running.get(key)!;
      const acct = accounts.get(key)!;
      const side = CLEARING_SIDE[acct.type as ClearingCode];
      if ((side === 'in' && balance > 0) || (side === 'out' && balance < 0)) {
        problems.push({ rule: 'I-6', account: key, date: day, detail: `${acct.name} cleared past zero by ${Math.abs(balance)} paise` });
      }
    }
    touched.clear();
  };
  for (const p of postings) {
    if (p.date !== day) { endOfDay(); day = p.date; }
    if (p.account.cls !== 'clearing') continue;
    running.set(p.account.key, (running.get(p.account.key) ?? 0) + p.dr - p.cr);
    touched.add(p.account.key);
  }
  endOfDay();
  return { postings, accounts, problems };
}

/** Postings dated from `from` to `to`, both included (YYYY-MM-DD; either may be left open). */
export const between = (postings: readonly Posting[], from?: string, to?: string): Posting[] =>
  postings.filter(p => (!from || p.date >= from) && (!to || p.date <= to));

/** Each account's balance, Σ(Dr − Cr), at the end of `asOf` (all postings when it's left out). */
export function balances(postings: readonly Posting[], asOf?: string): Map<string, number> {
  const out = new Map<string, number>();
  for (const p of postings) {
    if (asOf && p.date > asOf) continue;
    out.set(p.account.key, (out.get(p.account.key) ?? 0) + p.dr - p.cr);
  }
  return out;
}

export interface Worth {
  /** Asset (liquid), Asset, Clearing and Liability balances added up (Dr − Cr), in paise. */
  total: number;
  liquid: number;
  assets: number;
  /** Open clearing accounts: in net worth, and the reason it's Provisional. */
  clearing: number;
  /** What's owed, as a positive number. */
  liabilities: number;
  /** Net worth includes amounts awaiting evidence. */
  provisional: boolean;
}

export function worth(book: Pick<Book, 'postings' | 'accounts'>, asOf?: string): Worth {
  const w: Worth = { total: 0, liquid: 0, assets: 0, clearing: 0, liabilities: 0, provisional: false };
  for (const [key, balance] of balances(book.postings, asOf)) {
    const cls = book.accounts.get(key)?.cls;
    if (!cls || !IN_NET_WORTH.has(cls)) continue;
    w.total += balance;
    if (cls === 'liquid') w.liquid += balance;
    else if (cls === 'asset') w.assets += balance;
    else if (cls === 'clearing') w.clearing += balance;
    else w.liabilities -= balance;
    if (cls === 'clearing' && balance !== 0) w.provisional = true;
  }
  return w;
}
