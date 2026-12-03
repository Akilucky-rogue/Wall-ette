/**
 * Transfers between your own accounts (from 1.8.0). Money sent from one of
 * your bank accounts to another shows in both statements: a debit in one and
 * a credit in the other. Paired, both are money moved ("My accounts"), so the
 * transfer counts once and is neither spending nor income, with no payee
 * rule to set.
 *
 * A debit and a credit can pair when they're in two different bank accounts
 * of the wallet (not Cash), for the same amount to the paisa, with the
 * credit no more than a day before or two days after the debit. They pair:
 *   - sure: either narration names the other account's last four digits
 *     (masked, like XX1234, or after A/C), both say SELF, or both name you;
 *   - likely: both read as transfers (Transfer Out and Transfer In), the
 *     same day or the next, for ₹1,000 or more, neither has another match
 *     it could be, and neither narration names a third account of yours.
 * Each entry pairs once, sure pairs first, then with the nearest day.
 * Entries the person said aren't a transfer between their accounts
 * (`refused`) never pair.
 *
 * Only type imports, so the check scripts can run it in Node.
 */
import type { Transaction } from '../types';
import type { AccountAnchors } from './accounts';

const CASH = 'cash';
const DAY_MS = 86_400_000;
const LIKELY_FROM_PAISE = 1000 * 100;

const NOT_DEBITS = new Set(['Cash Withdrawal', 'Investment', 'Adjustment', 'Credit Card', 'Loan & EMI']);
const NOT_CREDITS = new Set(['Cash Deposit', 'Redemption proceeds', 'Adjustment', 'Salary', 'Interest Income', 'Dividend', 'Refunds']);

const paise = (n: number): number => Math.round(n * 100);
const dayNumber = (day: string): number => Math.round(Date.parse(`${day.slice(0, 10)}T00:00:00Z`) / DAY_MS);

const last4Patterns = new Map<string, RegExp>();

/** The narration names an account ending in these four digits: XX1234, ****1234, A/C …1234. */
export function namesLast4(text: string, last4: string): boolean {
  if (!/^\d{4}$/.test(last4) || !text) return false;
  let re = last4Patterns.get(last4);
  if (!re) {
    re = new RegExp(`(?:[x*]{2,}[0-9x*]*|a\\/?c[\\s.:#no-]*[0-9x*]*)${last4}(?![0-9])`, 'i');
    last4Patterns.set(last4, re);
  }
  return re.test(text);
}

const lower = (s: string | undefined) => (s ?? '').toLowerCase();
const saysSelf = (text: string): boolean => /(^|[^a-z])(self|own a\/?c|own account)([^a-z]|$)/i.test(text);

/** The words of a name worth looking for in a narration: two or more letters each. */
const nameWords = (name: string | undefined): string[] =>
  lower(name).split(/[^a-z]+/).filter(w => w.length >= 2);

/** The narration has your first and last names (or your one name, four letters or more). */
export function namesYou(text: string, name: string | undefined): boolean {
  const words = nameWords(name);
  if (words.length === 0) return false;
  const have = new Set(lower(text).split(/[^a-z]+/));
  if (words.length === 1) return words[0].length >= 4 && have.has(words[0]);
  return have.has(words[0]) && have.has(words[words.length - 1]);
}

interface Side {
  t: Transaction;
  cents: number;
  day: number;
}

/**
 * The pairs, each entry's id mapped to its other half's (both ways).
 * `ownerName` is the name you gave Wall-ette, for narrations that name you.
 */
export function ownTransferPairs(
  entries: readonly Transaction[],
  anchors: AccountAnchors,
  refused: ReadonlySet<string> = new Set(),
  ownerName?: string,
): Map<string, string> {
  const pairs = new Map<string, string>();
  // Banks only: Cash has its own side of withdrawals, and cards pair with their bills (cardPaymentPairs).
  const banks = new Set(Object.keys(anchors).filter(k => k !== CASH && !k.startsWith('card:')));
  if (banks.size < 2) return pairs;

  const usable = (t: Transaction) =>
    !!t.account && banks.has(t.account) && !t.cashOf && !t.hub && !t.hubPart && !refused.has(t.id)
    && typeof t.date === 'string' && t.amount > 0;
  const debits: Side[] = [];
  const credits = new Map<number, Side[]>();
  for (const t of entries) {
    if (!usable(t)) continue;
    const side = { t, cents: paise(t.amount), day: dayNumber(t.date) };
    if (String(t.type) === 'EXPENSE') {
      if (!NOT_DEBITS.has(t.category)) debits.push(side);
    } else if (!NOT_CREDITS.has(t.category)) {
      const list = credits.get(side.cents);
      if (list) list.push(side); else credits.set(side.cents, [side]);
    }
  }
  if (debits.length === 0 || credits.size === 0) return pairs;

  const last4Of = (key: string) => anchors[key]?.last4 ?? '';
  const candidates = (d: Side): Side[] =>
    (credits.get(d.cents) ?? []).filter(c => c.t.account !== d.t.account && c.day - d.day >= -1 && c.day - d.day <= 2);
  const sure = (d: Side, c: Side): boolean => {
    const dt = d.t.merchant ?? '', ct = c.t.merchant ?? '';
    return namesLast4(dt, last4Of(c.t.account!)) || namesLast4(ct, last4Of(d.t.account!))
      || (saysSelf(dt) && saysSelf(ct))
      || (namesYou(dt, ownerName) && namesYou(ct, ownerName));
  };
  // A narration that names a third account of yours says the money went
  // (or came) there, so this isn't the pair.
  const namesThird = (text: string, a: string, b: string): boolean => {
    for (const key of banks) if (key !== a && key !== b && namesLast4(text, last4Of(key))) return true;
    return false;
  };
  const likely = (d: Side, c: Side): boolean =>
    d.t.category === 'Transfer Out' && c.t.category === 'Transfer In'
    && c.day - d.day >= 0 && c.day - d.day <= 1 && d.cents >= LIKELY_FROM_PAISE
    && !namesThird(d.t.merchant ?? '', d.t.account!, c.t.account!)
    && !namesThird(c.t.merchant ?? '', d.t.account!, c.t.account!);
  const byDay = (d: Side) => (a: Side, b: Side) =>
    Math.abs(a.day - d.day) - Math.abs(b.day - d.day) || (a.t.id < b.t.id ? -1 : a.t.id > b.t.id ? 1 : 0);

  const ordered = [...debits].sort((a, b) => a.day - b.day || (a.t.id < b.t.id ? -1 : 1));
  const taken = new Set<string>();
  const pair = (d: Side, c: Side) => {
    pairs.set(d.t.id, c.t.id);
    pairs.set(c.t.id, d.t.id);
    taken.add(d.t.id);
    taken.add(c.t.id);
  };

  // Sure pairs first, nearest day first.
  for (const d of ordered) {
    const c = candidates(d).filter(x => !taken.has(x.t.id) && sure(d, x)).sort(byDay(d))[0];
    if (c) pair(d, c);
  }
  // Then likely ones, only where nothing else could be the match.
  const debitsFor = new Map<string, number>();
  for (const d of ordered) {
    if (taken.has(d.t.id)) continue;
    for (const c of candidates(d)) debitsFor.set(c.t.id, (debitsFor.get(c.t.id) ?? 0) + 1);
  }
  for (const d of ordered) {
    if (taken.has(d.t.id)) continue;
    const open = candidates(d).filter(x => !taken.has(x.t.id));
    if (open.length !== 1) continue;
    const c = open[0];
    if ((debitsFor.get(c.t.id) ?? 0) === 1 && likely(d, c)) pair(d, c);
  }
  return pairs;
}

// ── A card's bill and the card's payment row (from 1.15.0) ─────────────────

/** A bank row that reads as paying a credit card's bill. */
const PAYS_A_CARD = /CREDIT\s*CARD|\bCC\s*(?:PAY|BILL)|CARD\s*(?:PAY|BILL|DUES)|\bCRED\b|CHEQ|BILLDESK|\bBBPS\b|SBI\s*CARD|CARDS?\s*SERVICES/i;
/** A card row that reads as a payment into the card. */
const PAID_IN = /PAYMENT|THANK\s*YOU|\bBBPS\b|AUTO\s*(?:PAY|DEBIT)|NEFT|IMPS|NET\s*BANKING|\bUPI\b/i;

/**
 * A card's bill paid from a bank account and the payment the card's own
 * statement shows: the same money, so they pair and the bill is booked once
 * (the bank's row: Bank to Credit Card), and neither waits for evidence.
 * They pair for the same amount to the paisa, the card's row no more than a
 * day before or five days after the bank's (cards take a day or two to show
 * a payment):
 *   - sure: the bank's narration names the card's last four digits;
 *   - likely: the bank's row reads as a card payment (or was said to be
 *     one) and the card's as a payment in, and neither could be another's.
 * Each entry pairs once; `refused` never pair.
 */
export function cardPaymentPairs(
  entries: readonly Transaction[],
  anchors: AccountAnchors,
  refused: ReadonlySet<string> = new Set(),
): Map<string, string> {
  const pairs = new Map<string, string>();
  const cards = new Set(Object.keys(anchors).filter(k => k.startsWith('card:')));
  if (!cards.size) return pairs;
  const banks = new Set(Object.keys(anchors).filter(k => k !== CASH && !cards.has(k)));
  const usable = (t: Transaction) => !!t.account && !t.cashOf && !t.hub && !t.hubPart && !refused.has(t.id) && typeof t.date === 'string' && t.amount > 0;
  const bills: Side[] = [];
  const paid = new Map<number, Side[]>();
  for (const t of entries) {
    if (!usable(t)) continue;
    const side = { t, cents: paise(t.amount), day: dayNumber(t.date) };
    if (String(t.type) === 'EXPENSE' && (banks.has(t.account!) || (!anchors[t.account!] && t.account !== CASH && !cards.has(t.account!)))) {
      bills.push(side);
    } else if (String(t.type) === 'INCOME' && cards.has(t.account!) && (t.field === 'TR-010' || PAID_IN.test(t.merchant ?? ''))) {
      const list = paid.get(side.cents);
      if (list) list.push(side); else paid.set(side.cents, [side]);
    }
  }
  if (!bills.length || !paid.size) return pairs;
  const names = (bill: Side, card: Side) => namesLast4(bill.t.merchant ?? '', anchors[card.t.account!]?.last4 ?? '');
  const reads = (bill: Side) => bill.t.field === 'TR-010' || bill.t.category === 'Credit Card' || PAYS_A_CARD.test(bill.t.merchant ?? '');
  const candidates = (bill: Side) => (paid.get(bill.cents) ?? []).filter(c => c.day - bill.day >= -1 && c.day - bill.day <= 5);
  const near = (bill: Side) => (a: Side, b: Side) => Math.abs(a.day - bill.day) - Math.abs(b.day - bill.day) || (a.t.id < b.t.id ? -1 : 1);
  const ordered = [...bills].sort((a, b) => a.day - b.day || (a.t.id < b.t.id ? -1 : 1));
  const taken = new Set<string>();
  const pair = (a: Side, b: Side) => { pairs.set(a.t.id, b.t.id); pairs.set(b.t.id, a.t.id); taken.add(a.t.id); taken.add(b.t.id); };
  for (const bill of ordered) {
    const c = candidates(bill).filter(x => !taken.has(x.t.id) && names(bill, x)).sort(near(bill))[0];
    if (c) pair(bill, c);
  }
  // Likely: a bill that reads as one, with one payment in it could be, which no other bill could be.
  const billsFor = new Map<string, number>();
  for (const bill of ordered) if (!taken.has(bill.t.id) && reads(bill)) for (const c of candidates(bill)) billsFor.set(c.t.id, (billsFor.get(c.t.id) ?? 0) + 1);
  for (const bill of ordered) {
    if (taken.has(bill.t.id) || !reads(bill)) continue;
    const open = candidates(bill).filter(x => !taken.has(x.t.id));
    if (open.length === 1 && billsFor.get(open[0].t.id) === 1) pair(bill, open[0]);
  }
  return pairs;
}
