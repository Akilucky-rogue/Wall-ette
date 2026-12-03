// ═══════════════════════════════════════════════════════════════
// IMPORT RECEIPTS — what each statement import did
// ═══════════════════════════════════════════════════════════════
//
// The audits found nothing recorded what an import did. Each import now
// leaves a receipt: the statement's period, the rows read, what was added,
// what was skipped and why, and how the balance check read. The last
// MAX_RECEIPTS are kept with the account's settings (and on this device),
// and the Import screen lists them. A receipt holds counts, the check's
// balances and the account's last four digits only: no payees, narrations or
// file names (a file name can carry an account number).
//
// No React or Firebase imports, so the check scripts run it in Node.

export type ReceiptCheck = 'ok' | 'note' | 'off';

export interface ImportReceipt {
  id: string;
  /** When the import ran, ISO. */
  at: string;
  /** The bank the reader recognised, or null for the general reader. */
  bank: string | null;
  /** The account number's last four digits, when the statement shows them (from 1.5.9). */
  last4?: string;
  /** A credit card's statement (from 1.15.0): bank and last4 are the card's issuer and number. */
  kind?: 'card';
  /** CSV from 1.10.0. */
  format: 'PDF' | 'Excel' | 'CSV';
  /** The statement's first and last day, YYYY-MM-DD. */
  from: string;
  to: string;
  /** Rows with money on them that were read. */
  rows: number;
  /** Entries added to the wallet. */
  added: number;
  /** Rows the wallet already had, skipped. */
  duplicates: number;
  /** Rows left unticked on the review that the wallet doesn't have. */
  leftOut: number;
  /** Rows with money on them the reader couldn't place (no day or direction). */
  unreadable: number;
  /** Balance adjustments this statement replaced. */
  replaced: number;
  /** An adjustment was added to bridge a gap before or after the statement. */
  bridged: boolean;
  /**
   * The balance check: 'ok' when the wallet matched the bank's closing
   * balance, 'note' when the statement checked out row for row but the
   * wallet holds more than this account, 'off' when it didn't add up; null
   * when the statement printed no closing balance.
   */
  check: ReceiptCheck | null;
  /** The bank's closing balance on `to`, in rupees. */
  closing?: number;
  /** The wallet's balance on `to` minus the bank's, in rupees (0 when it matched). */
  difference?: number;
  /** Money out this import left "To review", in rupees. */
  toReview?: number;
  /** The account's opening balance this import set or moved, in rupees (from 1.5.9). */
  opening?: number;
  /** Entries already in the wallet that this import marked with the account (from 1.5.9). */
  marked?: number;
  /** Payments read from your apps whose entries this statement's rows took the place of (from 1.6.0). */
  fromApps?: number;
}

export const MAX_RECEIPTS = 20;

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const count = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < 1e7;
const money = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) < 1e12;

/** Receipts as saved (settings or this device), newest first; anything malformed is dropped. */
export function asImportReceipts(raw: unknown): ImportReceipt[] {
  if (!Array.isArray(raw)) return [];
  const out: ImportReceipt[] = [];
  for (const r of raw) {
    if (!r || typeof r !== 'object') continue;
    const x = r as Record<string, unknown>;
    if (typeof x.id !== 'string' || x.id.length > 80 || typeof x.at !== 'string' || Number.isNaN(Date.parse(x.at))) continue;
    if (typeof x.from !== 'string' || !DAY.test(x.from) || typeof x.to !== 'string' || !DAY.test(x.to)) continue;
    if (x.format !== 'PDF' && x.format !== 'Excel' && x.format !== 'CSV') continue;
    if (![x.rows, x.added, x.duplicates, x.leftOut, x.unreadable, x.replaced].every(count)) continue;
    const check = x.check === 'ok' || x.check === 'note' || x.check === 'off' ? x.check : null;
    const receipt: ImportReceipt = {
      id: x.id, at: x.at,
      bank: typeof x.bank === 'string' && x.bank.length <= 60 ? x.bank : null,
      format: x.format, from: x.from, to: x.to,
      rows: x.rows as number, added: x.added as number, duplicates: x.duplicates as number,
      leftOut: x.leftOut as number, unreadable: x.unreadable as number, replaced: x.replaced as number,
      bridged: x.bridged === true, check,
    };
    if (money(x.closing)) receipt.closing = x.closing;
    if (money(x.difference)) receipt.difference = x.difference;
    if (money(x.toReview) && x.toReview > 0) receipt.toReview = x.toReview;
    if (typeof x.last4 === 'string' && /^\d{4}$/.test(x.last4)) receipt.last4 = x.last4;
    if (x.kind === 'card') receipt.kind = 'card';
    if (money(x.opening)) receipt.opening = x.opening;
    if (count(x.marked) && x.marked > 0) receipt.marked = x.marked;
    if (count(x.fromApps) && x.fromApps > 0) receipt.fromApps = x.fromApps;
    out.push(receipt);
  }
  return out.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0)).slice(0, MAX_RECEIPTS);
}

/** The list with `receipt` added as the newest, keeping MAX_RECEIPTS. */
export const withReceipt = (list: readonly ImportReceipt[], receipt: ImportReceipt): ImportReceipt[] =>
  [receipt, ...list.filter(r => r.id !== receipt.id)].slice(0, MAX_RECEIPTS);

/**
 * "Added 412 of 431 rows", then what happened to the rest, as short clauses.
 * `money` formats rupees, for the opening balance line.
 */
export function receiptLines(r: ImportReceipt, money?: (inr: number) => string): string[] {
  const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-IN')} ${n === 1 ? one : many}`;
  const lines = [`Added ${r.added.toLocaleString('en-IN')} of ${plural(r.rows, 'row')}`];
  if (r.duplicates > 0) lines.push(`${plural(r.duplicates, 'row')} already in your wallet, skipped`);
  if (r.leftOut > 0) lines.push(`${plural(r.leftOut, 'row')} left out on the review`);
  if (r.unreadable > 0) lines.push(`${plural(r.unreadable, 'row')} couldn't be read`);
  if (r.replaced > 0) lines.push(`${plural(r.replaced, 'balance adjustment')} replaced by this statement`);
  if (r.bridged) lines.push('A balance adjustment bridges a gap with no statement');
  if (r.opening !== undefined) {
    const amount = money ? money(r.opening) : `₹${r.opening.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    if (r.kind === 'card') lines.push(r.opening <= 0 ? `Owed on this card before its first statement here: ${money ? money(-r.opening) : amount.replace('-', '')}` : `Yours on this card before its first statement here: ${amount}`);
    else lines.push(`This account's opening balance is now ${amount}`);
  }
  if (r.marked) lines.push(`${plural(r.marked, 'entry', 'entries')} from earlier imports now belong to this account`);
  if (r.fromApps) lines.push(`${plural(r.fromApps, 'payment')} read from your apps now ${r.fromApps === 1 ? 'comes' : 'come'} from this statement`);
  return lines;
}
