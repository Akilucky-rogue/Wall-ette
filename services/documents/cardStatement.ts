/**
 * Credit card statements (from 1.15.0): HDFC Bank, ICICI Bank, SBI Card and
 * Axis Bank, read from their public layouts (the owner, 3 Dec 2026: samples
 * come later, one at a time). A card statement prints the card's masked
 * number, the statement date, the payment due date, what was owed before
 * (the previous balance), the total due and the minimum due, and its rows:
 * a day, what it was, and the amount, credits marked Cr (C on SBI Card's).
 *
 * The rows are the card's entries: spending at the swipe, and payments and
 * refunds into the card. The previous balance plus the debits less the
 * credits is the total due; Import checks that as it checks a bank's
 * balance, with what's owed as a balance below zero.
 *
 * Pure, so scripts/check-documents.mjs runs it in Node.
 */
import { readDateText } from '../statementValues';
import { BANKS } from '../accounts';
import { linesOf, maskedLast4, readFields, rupees, type Label } from './read';

/** The four the owner named; another bank's card statement is read the same way, under that bank's name. */
export type CardIssuer = 'HDFC Bank' | 'ICICI Bank' | 'SBI Card' | 'Axis Bank' | (string & {});

export interface CardRow {
  date: string;
  description: string;
  amount: number;
  /** Money into the card: a payment, a refund, cashback. */
  credit: boolean;
}

export interface CardStatement {
  issuer: CardIssuer;
  last4: string | null;
  /** The statement's first and last days. */
  from: string;
  to: string;
  dueDate: string | null;
  /** What was owed before the statement's rows (negative: money of yours on the card). */
  previous: number;
  previousKnown: boolean;
  /** What's owed after them. */
  totalDue: number;
  totalKnown: boolean;
  minimumDue: number | null;
  rows: CardRow[];
  /** The previous balance plus the debits less the credits is the total due, to the rupee. */
  adds: boolean;
}

/** The issuer, by how its statements name it (SBI Card before the banks: its statements mention SBI's bank). */
const ISSUERS: readonly { issuer: CardIssuer; re: RegExp }[] = [
  { issuer: 'SBI Card', re: /\bSBI\s*Card(s)?\b/i },
  { issuer: 'HDFC Bank', re: /\bHDFC\s*Bank\b/i },
  { issuer: 'ICICI Bank', re: /\bICICI\s*Bank\b/i },
  { issuer: 'Axis Bank', re: /\bAxis\s*Bank\b/i },
];

/** A card statement, not a bank's: a minimum due, a payment due date and a card. */
export const isCardStatement = (text: string): boolean =>
  /Minimum\s*(?:Amount\s*)?(?:Due|Payment)/i.test(text)
  && /(?:Payment\s*)?Due\s*Date/i.test(text)
  && /Credit\s*Card|Card\s*(?:No\.?|Number)\b/i.test(text);

const LABELS: readonly Label[] = [
  { key: 'statement', re: /Statement\s*Date/i, day: true },
  { key: 'due', re: /(?:Payment\s*)?Due\s*Date/i, day: true },
  { key: 'total', re: /Total\s*(?:Amount\s*)?(?:Dues?|Payment\s*Due|Outstanding)\b(?!\s*Date)/i },
  { key: 'minimum', re: /Minimum\s*(?:Amount\s*)?(?:Dues?|Payment\s*Due)\b/i },
  { key: 'previous', re: /(?:Previous|Opening)\s*(?:Statement\s*)?(?:Balance|Dues?)\b/i },
];

/** A row: a day (a time may follow it), what it was, and the amount at the end, Cr or C for money in. */
const ROW = /^(\d{1,2}[/\-.]\d{1,2}[/\-.]\d{2,4}|\d{1,2}[\s\-][A-Za-z]{3}[\s\-]\d{2,4})(?:\s*\|?\s*\d{1,2}:\d{2}(?::\d{2})?)?\s+(.+?)\s+([+-])?\s*(?:₹|Rs\.?|INR|`)?\s*(\d{1,3}(?:,\d{2,3})*\.\d{2}|\d+\.\d{2})\s*(Cr|CR|C|Dr|DR|D)?\.?$/;

/** The statement's period, when printed: "01/11/2026 to 30/11/2026", "1 Nov 2026 - 30 Nov 2026". */
function periodOf(lines: readonly string[]): { from: string; to: string } | null {
  for (const line of lines) {
    if (!/(Statement|Billing)\s*(Period|Cycle)/i.test(line)) continue;
    const m = /(\d{1,2}[/\-.]\d{1,2}[/\-.]\d{2,4}|\d{1,2}[\s\-][A-Za-z]{3,9}[\s\-,]*\d{2,4})\s*(?:to|-|–|till)\s*(\d{1,2}[/\-.]\d{1,2}[/\-.]\d{2,4}|\d{1,2}[\s\-][A-Za-z]{3,9}[\s\-,]*\d{2,4})/i.exec(line);
    const from = m ? readDateText(m[1]) : null;
    const to = m ? readDateText(m[2]) : null;
    if (from && to) return { from, to };
  }
  return null;
}

/** Words that say money came into the card, for statements that don't mark credits. */
const CREDIT_WORDS = /PAYMENT\s*(?:RECEIVED|RECD|THANK)|THANK\s*YOU|REFUND|REVERSAL|CASHBACK|CASH\s*BACK|\bCREDIT\b/i;

/** A card statement's numbers and rows, or null when the text isn't one. */
export function readCardStatement(text: string): CardStatement | null {
  if (!isCardStatement(text)) return null;
  const issuer = ISSUERS.find(i => i.re.test(text))?.issuer
    ?? BANKS.find(b => new RegExp(`\\b${b.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s*')}\\b`, 'i').test(text));
  if (!issuer) return null;
  const lines = linesOf(text);
  const fields = readFields(lines, LABELS);

  const rows: CardRow[] = [];
  let marked = false;
  for (const line of lines) {
    const m = ROW.exec(line);
    if (!m) continue;
    const date = readDateText(m[1]);
    const description = m[2].replace(/\s+/g, ' ').trim();
    // A row says what it was: a value under a row of labels doesn't.
    if (!date || !/[A-Za-z]{2}/.test(description)) continue;
    const amount = Number(m[4].replace(/,/g, ''));
    if (!(amount > 0)) continue;
    const mark = (m[3] === '+' ? 'C' : m[3] === '-' ? 'D' : '') || (m[5] ?? '').toUpperCase();
    if (mark) marked = true;
    rows.push({ date, description, amount: rupees(amount), credit: mark === 'C' || mark === 'CR' });
  }
  // Without any marks, the words say which rows brought money in.
  if (!marked) for (const r of rows) r.credit = CREDIT_WORDS.test(r.description);
  if (!rows.length && !fields.has('total')) return null;

  const debits = rows.filter(r => !r.credit).reduce((s, r) => s + Math.round(r.amount * 100), 0);
  const credits = rows.filter(r => r.credit).reduce((s, r) => s + Math.round(r.amount * 100), 0);
  const total = fields.get('total');
  const prev = fields.get('previous');
  const totalKnown = !!total && Number.isFinite(total.amount);
  const previousKnown = !!prev && Number.isFinite(prev.amount);
  const totalP = totalKnown ? Math.round(total!.amount * 100) : null;
  const prevP = previousKnown ? Math.round(prev!.amount * 100) : null;
  // What isn't printed follows from the rows: previous + debits − credits = total due.
  const previous = prevP ?? (totalP !== null ? totalP - debits + credits : 0);
  const totalDue = totalP ?? previous + debits - credits;
  const adds = previousKnown && totalKnown ? Math.abs(previous + debits - credits - totalDue) <= 100 : true;

  const period = periodOf(lines);
  const days = rows.map(r => r.date).sort();
  const statementDay = fields.get('statement')?.day ?? null;
  const to = period?.to ?? statementDay ?? days[days.length - 1] ?? null;
  const from = period?.from ?? days[0] ?? to;
  if (!to || !from) return null;

  return {
    issuer,
    last4: maskedLast4(text),
    from,
    to,
    dueDate: fields.get('due')?.day ?? null,
    previous: previous / 100,
    previousKnown,
    totalDue: totalDue / 100,
    totalKnown,
    minimumDue: fields.has('minimum') && Number.isFinite(fields.get('minimum')!.amount) ? fields.get('minimum')!.amount : null,
    rows,
    adds,
  };
}

/**
 * The field a card row books to when its words say (the framework's): a
 * payment into the card is the bill paid (Bank to Credit Card); a fee, a
 * surcharge or the tax on one is Card Fees, and its reversal a Fee Reversal;
 * finance charges are Card Interest; a refund or cashback reduces what was
 * spent. Anything else is spending at a shop, decided as a bank row's is.
 */
export function cardRowField(r: Pick<CardRow, 'description' | 'credit'>): string | undefined {
  const d = r.description.toUpperCase();
  const fee = /\bFEES?\b|CHARGES?\b|SURCHARGE|PENALTY|\bI?GST\b|\bCGST\b|\bSGST\b|SERVICE\s*TAX/.test(d);
  if (r.credit) {
    if (fee && /REVERS|WAIVE|REFUND/.test(d)) return 'IN-047';
    if (/REFUND|REVERS|CASH\s*BACK|REWARD|CREDIT\s*ADJ/.test(d)) return 'IN-045';
    if (/PAYMENT|THANK\s*YOU|BBPS|AUTO\s*PAY|AUTO\s*DEBIT|NEFT|IMPS|RTGS|NET\s*BANKING|\bUPI\b/.test(d)) return 'TR-010';
    return undefined;
  }
  if (/FINANCE\s*CHARGE|INTEREST/.test(d)) return 'OUT-084';
  if (fee) return 'OUT-049';
  return undefined;
}
