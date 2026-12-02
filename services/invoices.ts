/**
 * A business's invoices (from 1.13.0; docs: "Plan Shared, profiles and money
 * terms" §4, decision 1): for a business that bills clients and is paid
 * later, what each client was billed and whether they've paid, so the books
 * show what's still owed. Amounts in paise.
 *
 *   users/{uid}/profiles/{pid}/invoices/{id}: number, client, issued, due?,
 *     amount, gst?, tds?, note?, status, paid?, received?, entry?,
 *     createdAt, updatedAt
 *
 * The books stay on a cash basis (services/books.ts): an invoice is counted
 * when its money arrives, as an entry. Marking one paid links that entry.
 * No React or Firebase imports: scripts/check-invoices.mjs runs it in Node;
 * services/invoiceStore.ts reads and writes these, firestore.rules
 * (invoiceShape) holds the same shape.
 */

export type InvoiceStatus = 'open' | 'paid' | 'cancelled';

export interface Invoice {
  id: string;
  /** As written on it ("INV-014"). */
  number: string;
  client: string;
  /** The day it was issued, YYYY-MM-DD. */
  issued: string;
  /** When it's due, if it says. */
  due?: string;
  /** What was billed, GST included, in paise. */
  amount: number;
  /** The GST in the amount. */
  gst?: number;
  /** Tax the client deducts at source before paying. */
  tds?: number;
  note?: string;
  status: InvoiceStatus;
  /** The day it was paid. */
  paid?: string;
  /** What arrived, in paise (the amount less any TDS, say). */
  received?: number;
  /** The entry the money arrived as. */
  entry?: string;
  createdAt: string;
  updatedAt: string;
}

/** An invoice before it's saved: what the form holds. */
export type InvoiceDraft = Omit<Invoice, 'id' | 'createdAt' | 'updatedAt' | 'status' | 'paid' | 'received' | 'entry'>;

export const INVOICE_LIMITS = { number: 40, client: 80, note: 200, amount: 100_000_000_000 } as const;

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const cut = (s: string, max: number): string => s.replace(/\s+/g, ' ').trim().slice(0, max).trim();

/** Why a draft won't do, in words for the person, or null. */
export function invoiceProblem(d: InvoiceDraft): string | null {
  if (!cut(d.client, INVOICE_LIMITS.client)) return "Add who it's for.";
  if (!cut(d.number, INVOICE_LIMITS.number)) return 'Add its number.';
  if (!DAY.test(d.issued)) return 'Add the day it was issued.';
  if (d.due !== undefined && d.due !== '' && (!DAY.test(d.due) || d.due < d.issued)) return "It can't be due before it was issued.";
  if (!Number.isInteger(d.amount) || d.amount <= 0) return 'Add what was billed.';
  if (d.amount > INVOICE_LIMITS.amount) return 'That amount is too big for an invoice here.';
  if (d.gst !== undefined && (!Number.isInteger(d.gst) || d.gst < 0 || d.gst >= d.amount)) return "The GST is part of the amount, so it's less than it.";
  if (d.tds !== undefined && (!Number.isInteger(d.tds) || d.tds < 0 || d.tds >= d.amount)) return 'The TDS is taken from the amount, so it\'s less than it.';
  return null;
}

/** What to store for a draft (no empty optional fields), checked. */
export function draftToStore(d: InvoiceDraft): Record<string, string | number> {
  const problem = invoiceProblem(d);
  if (problem) throw new Error(problem);
  const out: Record<string, string | number> = {
    number: cut(d.number, INVOICE_LIMITS.number),
    client: cut(d.client, INVOICE_LIMITS.client),
    issued: d.issued,
    amount: d.amount,
  };
  if (d.due) out.due = d.due;
  if (d.gst) out.gst = d.gst;
  if (d.tds) out.tds = d.tds;
  const note = cut(d.note ?? '', INVOICE_LIMITS.note);
  if (note) out.note = note;
  return out;
}

/** An invoice as stored, read leniently (an odd one reads as open, never as paid). */
export function asInvoice(id: string, d: Record<string, unknown>): Invoice | null {
  const n = (v: unknown): number | undefined => (typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : undefined);
  const s = (v: unknown): string | undefined => (typeof v === 'string' && v ? v : undefined);
  const amount = n(d.amount);
  const issued = s(d.issued);
  if (!amount || !issued) return null;
  const status: InvoiceStatus = d.status === 'paid' && s(d.paid) ? 'paid' : d.status === 'cancelled' ? 'cancelled' : 'open';
  const inv: Invoice = {
    id, number: s(d.number) ?? '', client: s(d.client) ?? '', issued, amount, status,
    createdAt: s(d.createdAt) ?? '', updatedAt: s(d.updatedAt) ?? '',
  };
  if (s(d.due)) inv.due = d.due as string;
  if (n(d.gst)) inv.gst = d.gst as number;
  if (n(d.tds)) inv.tds = d.tds as number;
  if (s(d.note)) inv.note = d.note as string;
  if (status === 'paid') {
    inv.paid = d.paid as string;
    if (n(d.received)) inv.received = d.received as number;
    if (s(d.entry)) inv.entry = d.entry as string;
  }
  return inv;
}

// ── What's owed ─────────────────────────────────────────────────────────────

/** What a client is expected to pay: the amount less any TDS they deduct. */
export const expected = (i: Pick<Invoice, 'amount' | 'tds'>): number => i.amount - (i.tds ?? 0);

/** Days from one YYYY-MM-DD to another. */
export const daysBetween = (from: string, to: string): number =>
  Math.round((Date.UTC(+to.slice(0, 4), +to.slice(5, 7) - 1, +to.slice(8, 10)) - Date.UTC(+from.slice(0, 4), +from.slice(5, 7) - 1, +from.slice(8, 10))) / 86_400_000);

export const isOverdue = (i: Pick<Invoice, 'status' | 'due'>, today: string): boolean => i.status === 'open' && !!i.due && i.due < today;

export interface Owed {
  /** Open invoices, oldest due first (those with no due day by when issued). */
  open: Invoice[];
  /** What they're expected to pay. */
  owed: number;
  overdue: { count: number; amount: number };
}

/** What clients still owe, as of `today`. */
export function owedSummary(invoices: readonly Invoice[], today: string): Owed {
  const open = invoices.filter(i => i.status === 'open')
    .sort((a, b) => (a.due ?? a.issued).localeCompare(b.due ?? b.issued) || a.issued.localeCompare(b.issued) || a.number.localeCompare(b.number));
  const late = open.filter(i => isOverdue(i, today));
  return {
    open,
    owed: open.reduce((s, i) => s + expected(i), 0),
    overdue: { count: late.length, amount: late.reduce((s, i) => s + expected(i), 0) },
  };
}

/** Invoices paid in a financial year (`fy`: YYYY-04), and what arrived. */
export function paidInYear(invoices: readonly Invoice[], fy: string): { count: number; amount: number } {
  const start = `${fy}-01`;
  const end = `${Number(fy.slice(0, 4)) + 1}-03-31`;
  const paid = invoices.filter(i => i.status === 'paid' && i.paid && i.paid >= start && i.paid <= end);
  return { count: paid.length, amount: paid.reduce((s, i) => s + (i.received ?? expected(i)), 0) };
}

/** When an open invoice is due, in words: "Due in 5 days", "Due today", "12 days late", "Issued 3 Nov". */
export function dueText(i: Pick<Invoice, 'status' | 'due' | 'issued' | 'paid'>, today: string): string {
  const short = (d: string) => `${Number(d.slice(8, 10))} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(d.slice(5, 7)) - 1]}`;
  if (i.status === 'paid') return i.paid ? `Paid ${short(i.paid)}` : 'Paid';
  if (i.status === 'cancelled') return 'Cancelled';
  if (!i.due) return `Issued ${short(i.issued)}`;
  const n = daysBetween(today, i.due);
  if (n > 1) return `Due in ${n} days`;
  if (n === 1) return 'Due tomorrow';
  if (n === 0) return 'Due today';
  return n === -1 ? '1 day late' : `${-n} days late`;
}

/** The next number in the business's own style: INV-014 after INV-013; INV-001 to begin with. */
export function nextNumber(invoices: readonly Pick<Invoice, 'number' | 'issued'>[]): string {
  const latest = [...invoices].sort((a, b) => b.issued.localeCompare(a.issued) || b.number.localeCompare(a.number))
    .find(i => /\d+\s*$/.test(i.number));
  if (!latest) return 'INV-001';
  const m = /^(.*?)(\d+)(\s*)$/.exec(latest.number)!;
  const prefix = m[1];
  const width = m[2].length;
  let n = 0;
  for (const i of invoices) {
    const x = /^(.*?)(\d+)\s*$/.exec(i.number);
    if (x && x[1] === prefix) n = Math.max(n, Number(x[2]));
  }
  return `${prefix}${String(n + 1).padStart(width, '0')}`;
}

// ── Paid by which entry ─────────────────────────────────────────────────────

/** A received entry that may be an invoice's money, as the books read entries. */
export interface PaymentEntry { id: string; d: string; p: string; a: number; t: 'i' | 'o' }

const words = (s: string): string[] => s.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter(w => w.length >= 3 && !/^(ltd|limited|pvt|private|the|and|llp|inc|co|company|india|services)$/.test(w));

/**
 * Entries that may be an invoice's payment: money in on or after it was
 * issued (within a year), not already another invoice's, either for what was
 * expected or the full amount (to the rupee), or from a payee whose name
 * shares a word with the client's. Best first: amount and name, then
 * amount, then name; nearer the due day first.
 */
export function paymentCandidates(inv: Invoice, entries: readonly PaymentEntry[], taken: ReadonlySet<string>, max = 5): PaymentEntry[] {
  const want = [expected(inv), inv.amount];
  const client = new Set(words(inv.client));
  const anchor = inv.due ?? inv.issued;
  const scored = entries
    .filter(e => e.t === 'i' && !taken.has(e.id) && e.d >= inv.issued && daysBetween(inv.issued, e.d) <= 366)
    .map(e => {
      const amount = want.some(w => Math.abs(e.a - w) <= 100);
      const name = words(e.p).some(w => client.has(w));
      return { e, score: (amount ? 2 : 0) + (name ? 1 : 0), gap: Math.abs(daysBetween(anchor, e.d)) };
    })
    .filter(x => x.score > 0)
    .sort((a, b) => b.score - a.score || a.gap - b.gap || a.e.id.localeCompare(b.e.id));
  return scored.slice(0, max).map(x => x.e);
}

// ── As CSV ──────────────────────────────────────────────────────────────────

const csvCell = (s: string): string => `"${s.replace(/"/g, '""')}"`;
const csvSafe = (s: string): string => csvCell(/^[=+\-@\t\r]/.test(s) ? `'${s}` : s);
const rupees = (p: number): string => (p / 100).toFixed(2);

/** Every invoice, oldest first. */
export function invoicesCsv(invoices: readonly Invoice[]): { csv: string; rows: number } {
  const head = ['Number', 'Client', 'Issued', 'Due', 'Amount (INR)', 'GST (INR)', 'TDS (INR)', 'Status', 'Paid on', 'Received (INR)', 'Note'];
  const rows = [...invoices].sort((a, b) => a.issued.localeCompare(b.issued) || a.number.localeCompare(b.number)).map(i => [
    csvSafe(i.number), csvSafe(i.client), i.issued, i.due ?? '', rupees(i.amount), i.gst ? rupees(i.gst) : '', i.tds ? rupees(i.tds) : '',
    i.status, i.paid ?? '', i.received ? rupees(i.received) : '', csvSafe(i.note ?? ''),
  ].join(','));
  return { csv: [head.map(csvCell).join(','), ...rows].join('\n'), rows: rows.length };
}
