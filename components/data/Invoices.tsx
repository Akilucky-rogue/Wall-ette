import React, { useEffect, useId, useMemo, useState } from 'react';
import { TransactionType } from '../../types';
import { useAuth } from '../../context/AuthContext';
import { useWallet } from '../../context/WalletContext';
import { prettyMerchant } from '../../services/analyticsService';
import { db } from '../../services/firebase';
import {
  dueText, expected, invoiceProblem, invoicesCsv, isOverdue, nextNumber, owedSummary, paidInYear, paymentCandidates,
  INVOICE_LIMITS, type Invoice, type InvoiceDraft, type PaymentEntry,
} from '../../services/invoices';
import { addInvoice, cancelInvoice, changeInvoice, deleteInvoice, listenInvoices, markPaid, reopenInvoice } from '../../services/invoiceStore';
import type { Profile } from '../../services/profileTypes';
import { addDays, localDay } from '../../utils/dates';
import { exportFile } from '../../utils/exportFile';
import { tick } from '../../utils/haptics';
import { log } from '../../utils/log';
import { dayLabel, fieldClass, Label, money, primaryButton, secondaryButton, Sheet } from '../hub/common';
import { Card } from '../ui/Paper';

/**
 * A business's invoices (from 1.13.0, services/invoices.ts), in its Books:
 * what clients still owe and what's late, the year's paid ones, and a sheet
 * to add one, change it, or mark it paid by the entry its money came as.
 */

const toPaise = (s: string): number | null => {
  const t = s.replace(/[,\s₹]/g, '');
  if (!t) return 0;
  if (!/^\d+(\.\d{0,2})?$/.test(t)) return null;
  return Math.round(Number(t) * 100);
};
const rupeesText = (p?: number): string => (p ? (p % 100 ? (p / 100).toFixed(2) : String(p / 100)) : '');

const MoneyField: React.FC<{ id: string; label: string; value: string; onChange: (v: string) => void; placeholder?: string; hint?: string }> = ({ id, label, value, onChange, placeholder, hint }) => (
  <div>
    <Label htmlFor={id}>{label}</Label>
    <div className="relative">
      <span className="absolute left-4 top-1/2 -translate-y-1/2 text-[15px] text-muted-taupe" aria-hidden="true">₹</span>
      <input id={id} inputMode="decimal" value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder} aria-describedby={hint ? `${id}-hint` : undefined} className={`${fieldClass} pl-8 tabular-nums`} />
    </div>
    {hint && <p id={`${id}-hint`} className="text-[12px] text-muted-taupe mt-1">{hint}</p>}
  </div>
);

/** Adding an invoice, or changing one: what it says, then whether it's paid. */
const InvoiceSheet: React.FC<{
  uid: string;
  pid: string;
  invoice: Invoice | null;
  suggestNumber: string;
  payments: readonly PaymentEntry[];
  taken: ReadonlySet<string>;
  onClose: () => void;
}> = ({ uid, pid, invoice, suggestNumber, payments, taken, onClose }) => {
  const id = useId();
  const today = localDay();
  const [client, setClient] = useState(invoice?.client ?? '');
  const [number, setNumber] = useState(invoice?.number ?? suggestNumber);
  const [issued, setIssued] = useState(invoice?.issued ?? today);
  const [due, setDue] = useState(invoice?.due ?? addDays(today, 30));
  const [amount, setAmount] = useState(rupeesText(invoice?.amount));
  const [gst, setGst] = useState(rupeesText(invoice?.gst));
  const [tds, setTds] = useState(rupeesText(invoice?.tds));
  const [note, setNote] = useState(invoice?.note ?? '');
  const [paying, setPaying] = useState(false);
  const [byHand, setByHand] = useState<{ day: string; amount: string } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const run = async (fn: () => Promise<unknown>, close = true) => {
    setBusy(true);
    setProblem(null);
    try { await fn(); if (close) onClose(); } catch (e) { setProblem((e as Error).message || "That didn't save. Try again."); }
    setBusy(false);
  };

  const draft = (): InvoiceDraft | null => {
    const a = toPaise(amount), g = toPaise(gst), t = toPaise(tds);
    if (a === null || g === null || t === null) { setProblem('Type amounts in rupees, like 25000.'); return null; }
    const d: InvoiceDraft = { client, number, issued, amount: a };
    if (due) d.due = due;
    if (g) d.gst = g;
    if (t) d.tds = t;
    if (note.trim()) d.note = note;
    const why = invoiceProblem(d);
    if (why) { setProblem(why); return null; }
    return d;
  };
  const save = () => {
    const d = draft();
    if (!d) return;
    void run(() => (invoice ? changeInvoice(db, uid, pid, invoice.id, d) : addInvoice(db, uid, pid, d)));
  };

  const candidates = useMemo(() => (invoice ? paymentCandidates(invoice, payments, taken) : []), [invoice, payments, taken]);

  if (invoice && paying) {
    return (
      <Sheet title={`${invoice.number} paid`} icon="price_check" onClose={() => setPaying(false)} busy={busy}>
        <div className="space-y-4">
          <p className="text-[14px] text-premium-charcoal">
            {invoice.client} was to pay {money(expected(invoice))}{invoice.tds ? ` (${money(invoice.amount)} less ${money(invoice.tds)} TDS)` : ''}. Which entry was it?
          </p>
          {candidates.length ? (
            <ul className="rounded-2xl border border-black/[0.06] bg-zen-bg divide-y divide-black/[0.04]">
              {candidates.map(e => (
                <li key={e.id}>
                  <button
                    onClick={() => { tick(); void run(() => markPaid(db, uid, pid, invoice.id, { day: e.d, received: Math.min(e.a, invoice.amount), entry: e.id })); }}
                    disabled={busy}
                    className="w-full flex items-center gap-3 px-4 py-3 text-left"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block text-[14px] font-semibold text-premium-charcoal truncate">{e.p}</span>
                      <span className="block text-[12px] text-muted-taupe">{dayLabel(e.d)}</span>
                    </span>
                    <span className="text-[14px] font-semibold tabular-nums text-sage">+{money(e.a)}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[13px] text-muted-taupe">No money in since {dayLabel(invoice.issued)} looks like it: none for that amount, or from a payee with {invoice.client}'s name.</p>
          )}
          {byHand ? (
            <div className="space-y-3 rounded-2xl border border-black/[0.06] p-4">
              <div>
                <Label htmlFor={`${id}-paid-day`}>Paid on</Label>
                <input id={`${id}-paid-day`} type="date" value={byHand.day} max={today} min={invoice.issued} onChange={e => setByHand({ ...byHand, day: e.target.value })} className={fieldClass} />
              </div>
              <MoneyField id={`${id}-paid-amount`} label="What arrived" value={byHand.amount} onChange={v => setByHand({ ...byHand, amount: v })} />
              <button
                onClick={() => {
                  const a = toPaise(byHand.amount);
                  if (!a || a > invoice.amount) { setProblem(`What arrived is between ₹0.01 and ${money(invoice.amount)}.`); return; }
                  if (!byHand.day || byHand.day < invoice.issued) { setProblem("It can't be paid before it was issued."); return; }
                  void run(() => markPaid(db, uid, pid, invoice.id, { day: byHand.day, received: a }));
                }}
                disabled={busy}
                className={primaryButton}
              >Mark it paid</button>
            </div>
          ) : (
            <button onClick={() => setByHand({ day: today, amount: rupeesText(expected(invoice)) })} className={secondaryButton}>
              Paid, but not in Wall·ette yet
            </button>
          )}
          {problem && <p role="alert" className="text-[13px] text-rose">{problem}</p>}
        </div>
      </Sheet>
    );
  }

  return (
    <Sheet title={invoice ? `${invoice.number} · ${invoice.client}` : 'New invoice'} icon="receipt_long" onClose={onClose} busy={busy}>
      <div className="space-y-4">
        {invoice && (
          <p className={`text-[13px] font-semibold ${isOverdue(invoice, today) ? 'text-rose' : 'text-muted-taupe'}`}>
            {dueText(invoice, today)}{invoice.status === 'paid' && invoice.received ? ` · ${money(invoice.received)} arrived` : ''}
          </p>
        )}
        <div>
          <Label htmlFor={`${id}-client`}>Client</Label>
          <input id={`${id}-client`} value={client} onChange={e => setClient(e.target.value)} maxLength={INVOICE_LIMITS.client} placeholder="Contoso Ltd" className={fieldClass} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <Label htmlFor={`${id}-number`}>Number</Label>
            <input id={`${id}-number`} value={number} onChange={e => setNumber(e.target.value)} maxLength={INVOICE_LIMITS.number} className={fieldClass} />
          </div>
          <div>
            <Label htmlFor={`${id}-issued`}>Issued</Label>
            <input id={`${id}-issued`} type="date" value={issued} max={today} onChange={e => setIssued(e.target.value)} className={fieldClass} />
          </div>
        </div>
        <div>
          <Label htmlFor={`${id}-due`}>Due</Label>
          <input id={`${id}-due`} type="date" value={due} min={issued} onChange={e => setDue(e.target.value)} className={fieldClass} />
          <div className="flex gap-2 mt-2">
            {[15, 30, 45].map(n => (
              <button key={n} type="button" onClick={() => { tick(); setDue(addDays(issued, n)); }} className="px-3 py-1.5 rounded-full text-[12px] font-semibold bg-zen-bg border border-black/[0.06] text-premium-charcoal">
                {n} days
              </button>
            ))}
            <button type="button" onClick={() => { tick(); setDue(''); }} className="px-3 py-1.5 rounded-full text-[12px] font-semibold bg-zen-bg border border-black/[0.06] text-muted-taupe">No due day</button>
          </div>
        </div>
        <MoneyField id={`${id}-amount`} label="Amount billed" value={amount} onChange={setAmount} placeholder="GST included" />
        <div className="grid grid-cols-2 gap-3">
          <MoneyField id={`${id}-gst`} label="GST in it" value={gst} onChange={setGst} placeholder="None" />
          <MoneyField id={`${id}-tds`} label="TDS they deduct" value={tds} onChange={setTds} placeholder="None" />
        </div>
        <div>
          <Label htmlFor={`${id}-note`}>Note</Label>
          <input id={`${id}-note`} value={note} onChange={e => setNote(e.target.value)} maxLength={INVOICE_LIMITS.note} placeholder="What it was for" className={fieldClass} />
        </div>
        {problem && <p role="alert" className="text-[13px] text-rose">{problem}</p>}
        <button onClick={save} disabled={busy} className={primaryButton}>{busy ? 'Saving…' : invoice ? 'Save' : 'Add invoice'}</button>

        {invoice && (
          <div className="space-y-2 pt-1">
            {invoice.status === 'open' && (
              <button onClick={() => { tick(); setProblem(null); setPaying(true); }} disabled={busy} className={secondaryButton}>
                <span className="material-symbols-outlined text-[20px]" aria-hidden="true">price_check</span>
                Mark it paid
              </button>
            )}
            {invoice.status === 'paid' && (
              <button onClick={() => run(() => reopenInvoice(db, uid, pid, invoice.id), false)} disabled={busy} className={secondaryButton}>Not paid after all</button>
            )}
            {invoice.status === 'open' && (
              <button onClick={() => run(() => cancelInvoice(db, uid, pid, invoice.id))} disabled={busy} className="w-full py-2.5 text-[14px] font-semibold text-muted-taupe">Cancel it: no longer owed</button>
            )}
            {invoice.status === 'cancelled' && (
              <button onClick={() => run(() => reopenInvoice(db, uid, pid, invoice.id), false)} disabled={busy} className={secondaryButton}>Owed again</button>
            )}
            {confirmDelete ? (
              <button onClick={() => run(() => deleteInvoice(db, uid, pid, invoice.id))} disabled={busy} className="w-full bg-rose text-white py-3 rounded-2xl font-semibold">Delete {invoice.number} for good</button>
            ) : (
              <button onClick={() => setConfirmDelete(true)} disabled={busy} className="w-full py-2.5 text-[14px] font-semibold text-rose">Delete it</button>
            )}
          </div>
        )}
      </div>
    </Sheet>
  );
};

/** In a business's Books: what's owed, what's late, and the invoices. */
export const InvoicesCard: React.FC<{ profile: Profile; fy?: string }> = ({ profile, fy }) => {
  const { user } = useAuth();
  const { ledger } = useWallet();
  const uid = user?.uid ?? null;
  const today = localDay();
  const [invoices, setInvoices] = useState<Invoice[] | null>(null);
  const [open, setOpen] = useState<Invoice | 'new' | null>(null);
  const [all, setAll] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    if (!uid) return;
    setInvoices(null);
    return listenInvoices(db, uid, profile.id, setInvoices, e => { log.warn('Invoices listener:', (e as { code?: string }).code || e.message); setInvoices([]); });
  }, [uid, profile.id]);

  const payments = useMemo<PaymentEntry[]>(() => ledger
    .filter(t => t.type === TransactionType.INCOME)
    .map(t => ({ id: t.id, d: t.date.slice(0, 10), p: prettyMerchant(t.merchant || '') || t.category || 'Entry', a: Math.round(t.amount * 100), t: 'i' as const })), [ledger]);
  const taken = useMemo(() => new Set((invoices ?? []).filter(i => i.entry).map(i => i.entry!)), [invoices]);

  if (!uid) return null;
  const list = invoices ?? [];
  const owed = owedSummary(list, today);
  const paid = fy ? paidInYear(list, fy) : null;
  const shown = all ? list : owed.open;

  const download = async () => {
    const { csv, rows } = invoicesCsv(list);
    const stem = profile.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'business';
    try {
      const how = await exportFile(`wall-ette-${stem}-invoices.csv`, 'text/csv;charset=utf-8;', csv);
      setNote(`${rows} invoices ${how === 'downloaded' ? 'downloaded' : 'ready to save or send'}.`);
    } catch {
      setNote("Couldn't save the file. Try again.");
    }
  };

  return (
    <Card className="space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-display font-bold text-[17px] text-premium-charcoal">Invoices</h2>
          <p className="text-[13px] text-muted-taupe">
            {invoices === null ? 'Loading…'
              : owed.open.length ? `${money(owed.owed)} owed on ${owed.open.length} ${owed.open.length === 1 ? 'invoice' : 'invoices'}`
              : list.length ? 'Nothing owed.' : 'What clients were billed, and what they still owe.'}
          </p>
          {owed.overdue.count > 0 && (
            <p className="text-[13px] font-semibold text-rose">{owed.overdue.count} late: {money(owed.overdue.amount)}</p>
          )}
        </div>
        <button onClick={() => { tick(); setOpen('new'); }} className="shrink-0 px-3.5 py-2 rounded-full bg-sage text-white text-[13px] font-semibold flex items-center gap-1">
          <span className="material-symbols-outlined text-[18px]" aria-hidden="true">add</span>
          New
        </button>
      </div>

      {shown.length > 0 && (
        <ul className="rounded-2xl border border-black/[0.06] bg-zen-bg divide-y divide-black/[0.04]">
          {shown.map(i => {
            const late = isOverdue(i, today);
            return (
              <li key={i.id}>
                <button onClick={() => { tick(); setOpen(i); }} className="w-full flex items-center gap-3 px-4 py-3 text-left">
                  <span className="min-w-0 flex-1">
                    <span className="block text-[14px] font-semibold text-premium-charcoal truncate">{i.client}</span>
                    <span className={`block text-[12px] ${late ? 'text-rose font-semibold' : 'text-muted-taupe'}`}>{i.number} · {dueText(i, today)}</span>
                  </span>
                  <span className={`text-[14px] font-semibold tabular-nums shrink-0 ${i.status === 'open' ? 'text-premium-charcoal' : 'text-muted-taupe'}`}>{money(i.status === 'paid' ? i.received ?? expected(i) : expected(i))}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px]">
        {paid && paid.count > 0 && <span className="text-muted-taupe">{paid.count} paid this year: {money(paid.amount)}</span>}
        {list.length > owed.open.length && (
          <button onClick={() => { tick(); setAll(v => !v); }} className="font-semibold text-sage">{all ? 'Only what\'s owed' : `All ${list.length} invoices`}</button>
        )}
        {list.length > 0 && <button onClick={download} className="font-semibold text-sage">Invoices (CSV)</button>}
      </div>
      {note && <p role="status" className="text-[12px] text-muted-taupe">{note}</p>}

      {open && (
        <InvoiceSheet
          uid={uid}
          pid={profile.id}
          invoice={open === 'new' ? null : open}
          suggestNumber={nextNumber(list)}
          payments={payments}
          taken={open !== 'new' && open.entry ? new Set([...taken].filter(e => e !== open.entry)) : taken}
          onClose={() => setOpen(null)}
        />
      )}
    </Card>
  );
};
