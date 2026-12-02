// ═══════════════════════════════════════════════════════════════
// CASH FLOW — inflow and outflow, as a statement shows them
// ═══════════════════════════════════════════════════════════════
//
// Home's cards (from 1.13.0) say Inflow and Outflow: every rupee into and out
// of the accounts a card shows, whatever it was. Income is one kind of inflow
// (a loan paid out to you is another, and it's a liability), and spending one
// kind of outflow (an EMI, an investment, money to family are others). Pulse,
// Flow, budgets and Left to spend keep income and spending for those.
//
// One account's card counts every entry of its own, as its bank statement
// does, so its balance at the start of the period + inflow − outflow = its
// balance at the end. All accounts is every account together, and money that
// only moved inside the wallet is left out both ways, as a group's accounts
// leave out what its companies paid each other:
//   - a transfer between two of your accounts (services/ownTransfers.ts),
//   - cash taken out of a bank or paid in, and its Cash side (accounts.ts),
//   - a payment and the reversal that sent it back (services/reversals.ts).
// A pair is left out only when both its sides fall in the period, so the same
// sum holds on All accounts too: a transfer still on its way at the end of a
// month counts in that month, and its other side in the next.
//
// No React or Firebase imports: scripts/check-cashflow.mjs runs it in Node.

import type { Transaction } from '../types';

export interface CashFlow {
  /** Money in and money out in the period, rupees. */
  inflow: number;
  outflow: number;
  /** How many entries came in and went out. */
  credits: number;
  debits: number;
  /** Inflow and outflow today. */
  todayIn: number;
  todayOut: number;
  /** Left out (All accounts): moved between your own accounts or to and from Cash, once per move. */
  between: number;
  /** Left out (All accounts): payments the bank sent back, once per pair. */
  reversed: number;
}

/** What a pair inside the wallet is, for saying what was left out. */
export type PairKind = 'own' | 'cash' | 'reversal';

export interface InsidePairs {
  /** Each side's id to the other side's. */
  other: ReadonlyMap<string, string>;
  kind: ReadonlyMap<string, PairKind>;
}

/**
 * Both sides of every move inside the wallet. A side pairs once: a payment
 * and its reversal first, then cash moves, then transfers between your
 * accounts (the order services/spend.ts decides them in).
 */
export function insidePairs(
  cashSide: readonly Transaction[],
  ownPairs: ReadonlyMap<string, string>,
  reversals: ReadonlyMap<string, string>,
): InsidePairs {
  const other = new Map<string, string>();
  const kind = new Map<string, PairKind>();
  const pair = (a: string, b: string, k: PairKind) => {
    if (a === b || other.has(a) || other.has(b)) return;
    other.set(a, b); other.set(b, a);
    kind.set(a, k); kind.set(b, k);
  };
  for (const [a, b] of reversals) if (reversals.get(b) === a) pair(a, b, 'reversal');
  for (const c of cashSide) if (c.cashOf) pair(c.cashOf, c.id, 'cash');
  for (const [a, b] of ownPairs) if (ownPairs.get(b) === a) pair(a, b, 'own');
  return { other, kind };
}

const dayOf = (t: Transaction): string => (typeof t.date === 'string' ? t.date.slice(0, 10) : '');
const paise = (t: Transaction): number => Math.round(t.amount * 100);
const isIn = (t: Transaction): boolean => String(t.type) === 'INCOME';

/**
 * Inflow and outflow of `entries` in a period (`inPeriod` says whether a day,
 * YYYY-MM-DD, is in it), to the paisa. With `pairs` (All accounts), a move
 * inside the wallet whose two sides are both in the period is left out, and
 * today's figures leave out one whose two sides are both today.
 */
export function cashFlow(
  entries: readonly Transaction[],
  inPeriod: (day: string) => boolean,
  today: string,
  pairs?: InsidePairs,
): CashFlow {
  const days = new Map<string, string>();
  if (pairs) for (const t of entries) days.set(t.id, dayOf(t));
  // The other side of a move inside the wallet, when there is one and it's here.
  const otherDay = (t: Transaction): string | undefined => {
    const id = pairs?.other.get(t.id);
    return id === undefined ? undefined : days.get(id);
  };
  let inflow = 0, outflow = 0, credits = 0, debits = 0, todayIn = 0, todayOut = 0, between = 0, reversed = 0;
  for (const t of entries) {
    const day = dayOf(t);
    const pd = pairs ? otherDay(t) : undefined;
    if (inPeriod(day)) {
      if (pd !== undefined && inPeriod(pd)) {
        // Left out; counted once, on the side that went out.
        if (!isIn(t)) {
          if (pairs!.kind.get(t.id) === 'reversal') reversed += paise(t); else between += paise(t);
        }
      } else if (isIn(t)) { inflow += paise(t); credits++; }
      else { outflow += paise(t); debits++; }
    }
    if (day === today && !(pd !== undefined && pd === today)) {
      if (isIn(t)) todayIn += paise(t); else todayOut += paise(t);
    }
  }
  return {
    inflow: inflow / 100, outflow: outflow / 100, credits, debits,
    todayIn: todayIn / 100, todayOut: todayOut / 100,
    between: between / 100, reversed: reversed / 100,
  };
}

/** A period of months as days: from the first of `from` up to the end of `to` (YYYY-MM), or all time when `to` is null. */
export function monthsPeriod(to: string | null, from?: string | null): (day: string) => boolean {
  if (!to) return () => true;
  const first = from ?? to;
  return (day: string) => {
    const m = day.slice(0, 7);
    return m >= first && m <= to;
  };
}
