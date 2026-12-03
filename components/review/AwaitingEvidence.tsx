import React, { useId, useMemo, useState } from 'react';
import { AppScreen, TransactionType, type Transaction } from '../../types';
import { useWallet } from '../../context/WalletContext';
import { balances } from '../../services/ledger/engine';
import {
  evidenceForm, evidenceParts, INSURANCE_PICKS, insuranceParts, newClearingId, policyHeld,
  type EvidenceForm, type InsurancePick,
} from '../../services/ledger/evidence';
import type { WaitingItem, WaitingKind } from '../../services/ledger/reviewQueue';
import type { Clearing } from '../../services/ledger/clearings';
import { payeeName } from '../../services/spend';
import { prettyMerchant } from '../../services/analyticsService';
import { getCurrencyFormatter, getWholeCurrencyFormatter } from '../../utils/currencyUtils';
import { parseDay } from '../../utils/dates';
import { tick } from '../../utils/haptics';
import { Sheet, fieldClass, primaryButton } from '../hub/common';
import { loanOf } from '../../services/ledger/evidence';
import TermsSheet from '../vault/TermsSheet';

const SHOW_FIRST = 4;

/** What each kind waits for, as Review asks it (the owner's design: "Survival benefit, bonus or maturity?"). */
const ASK: Readonly<Record<WaitingKind, { icon: string; what: string; question: string }>> = {
  insurance: { icon: 'shield', what: "Insurer's credit", question: "Survival benefit, bonus or maturity? Add the insurer's letter, or pick one." },
  emi: { icon: 'account_balance', what: 'EMI', question: "How much was principal and how much interest? Import the lender's statement or interest certificate, add its numbers, or give the loan's details once and EMIs split by its schedule after 45 days." },
  fd: { icon: 'savings', what: 'FD maturity', question: "How much was interest, and was TDS held back? Add the numbers from the bank's maturity advice." },
  bond: { icon: 'receipt_long', what: 'Bond', question: 'How much was principal, interest and gain? Add the numbers from the advice or contract note.' },
  card: { icon: 'credit_card', what: 'Card bill', question: "Paid before the card's statement is in. Import the statement and it's matched." },
};

// Evidence is in rupees, whatever currency amounts are shown in: the documents are.
const rupees = getCurrencyFormatter('INR');
const rupeesWhole = getWholeCurrencyFormatter('INR');
const inr = (n: number): string => (Number.isInteger(n) ? rupeesWhole : rupees).format(n);

const nameOf = (t: Transaction): string => prettyMerchant(payeeName(t.merchant) ?? t.merchant ?? 'A payment');

/**
 * Awaiting evidence (the owner's design, 1.15.0): entries waiting in a
 * Clearing account for a document, oldest first, each with its question.
 * "Add evidence" takes the document's numbers (only the numbers are kept);
 * an insurer's credit can be answered with a word instead, as an estimate;
 * a card bill waits for the card's statement.
 */
const AwaitingEvidence: React.FC<{ items: readonly WaitingItem[]; onNavigate: (screen: AppScreen) => void }> = ({ items, onNavigate }) => {
  const { saveClearing, removeClearing, book, formatWhole, ledgerSettings } = useWallet();
  const [all, setAll] = useState(false);
  // An EMI's loan, to give its details once: its EMIs then split by its schedule after 45 days.
  const [loanTerms, setLoanTerms] = useState<{ account: string; label: string } | null>(null);
  const [adding, setAdding] = useState<WaitingItem | null>(null);
  const [saved, setSaved] = useState<{ id: string; name: string; how: string } | null>(null);
  const thisYear = new Date().getFullYear();
  const dayLabel = (day: string) => {
    const d = parseDay(day.slice(0, 10));
    return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(d.getFullYear() === thisYear ? {} : { year: 'numeric' }) });
  };

  const save = (item: WaitingItem, c: Clearing, how: string) => {
    tick();
    saveClearing(c);
    setSaved({ id: c.id, name: nameOf(item.entry), how });
  };
  const pick = (item: WaitingItem, p: { id: InsurancePick; label: string; note: string }) => {
    const t = item.entry;
    // The policy a payout comes from, at what its premiums put in the books by that day.
    const held = policyHeld(balances(book.postings, t.date.slice(0, 10)));
    save(item, { id: newClearingId(), entries: [t.id], by: 'estimate', parts: insuranceParts(p.id, t.amount, held), date: t.date.slice(0, 10), note: p.note }, `a ${p.label.toLowerCase()}, as an estimate`);
  };

  if (items.length === 0 && !saved) return null;
  const shown = all ? items : items.slice(0, SHOW_FIRST);
  return (
    <section className="px-6 pt-6" aria-labelledby="awaiting-evidence">
      <h3 id="awaiting-evidence" className="text-muted-taupe text-[11px] font-bold uppercase tracking-[0.2em] mb-1 pl-1">Awaiting evidence</h3>
      <p className="text-muted-taupe text-[12px] mb-3 pl-1">
        Known money whose split a document gives. It waits apart, neither spending nor income, until the numbers are in.
      </p>
      {saved && (
        <p className="mb-3 px-1 text-[12px] text-muted-taupe" role="status">
          Saved: <span className="font-semibold text-premium-charcoal">{saved.name}</span> is {saved.how}.{' '}
          <button type="button" onClick={() => { removeClearing(saved.id); setSaved(null); }} className="font-semibold text-sage underline underline-offset-2">Undo</button>
        </p>
      )}
      <ul className="space-y-3">
        {shown.map(item => {
          const t = item.entry;
          const ask = ASK[item.kind];
          const into = t.type === TransactionType.INCOME;
          return (
            <li key={t.id} className="bg-white p-4 rounded-3xl border border-black/[0.02] shadow-soft">
              <div className="flex items-start gap-3">
                <div className="bg-sand-light text-sand-ink p-2 rounded-2xl shrink-0">
                  <span className="material-symbols-outlined text-[20px]" aria-hidden="true">{ask.icon}</span>
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-3">
                    <p className="text-premium-charcoal font-semibold text-[14px] truncate" title={nameOf(t)}>{nameOf(t)}</p>
                    <p className="text-premium-charcoal text-[13px] font-semibold tabular-nums shrink-0">{into ? '+' : '−'}{formatWhole(t.amount)}</p>
                  </div>
                  <p className="text-muted-taupe text-[11px] mt-0.5">{ask.what} · {dayLabel(t.date)}</p>
                  {item.kind === 'emi' ? (
                    <p className="text-premium-charcoal/80 text-[12px] mt-1.5 leading-snug">
                      How much was principal and how much interest?{' '}
                      <button type="button" onClick={() => onNavigate(AppScreen.IMPORT)} className="font-semibold text-sage underline underline-offset-2">
                        Import the lender's statement
                      </button>{' '}
                      or interest certificate, add its numbers, or give the loan's details once and EMIs split by its schedule after 45 days.
                    </p>
                  ) : (
                    <p className="text-premium-charcoal/80 text-[12px] mt-1.5 leading-snug">{ask.question}</p>
                  )}
                </div>
              </div>
              <div className="flex flex-wrap gap-2 mt-3">
                {item.kind === 'insurance' && INSURANCE_PICKS.map(p => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => pick(item, p)}
                    className="inline-flex items-center rounded-full px-3 py-1.5 text-[12px] font-semibold bg-zen-cream text-premium-charcoal border border-premium-charcoal/[0.08] hover:border-sage/40 active:scale-95 transition-transform"
                  >
                    {p.label}
                  </button>
                ))}
                {item.kind === 'card' ? (
                  <button
                    type="button"
                    onClick={() => onNavigate(AppScreen.IMPORT)}
                    className="inline-flex items-center gap-1.5 rounded-full bg-sage text-white px-4 py-2 text-[12px] font-semibold active:scale-95 transition-transform"
                  >
                    <span className="material-symbols-outlined text-[16px]" aria-hidden="true">upload_file</span>
                    Import a statement
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => { tick(); setAdding(item); }}
                    className="inline-flex items-center gap-1.5 rounded-full bg-sage text-white px-4 py-2 text-[12px] font-semibold active:scale-95 transition-transform"
                  >
                    <span className="material-symbols-outlined text-[16px]" aria-hidden="true">note_add</span>
                    Add evidence
                  </button>
                )}
                {item.kind === 'emi' && (() => {
                  const loan = loanOf(t, item.booking);
                  const has = ledgerSettings.loans.some(l => l.account === loan.key);
                  return (
                    <button
                      type="button"
                      onClick={() => { tick(); setLoanTerms({ account: loan.key, label: loan.label ?? nameOf(t) }); }}
                      className="inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-[12px] font-semibold bg-zen-cream text-premium-charcoal border border-premium-charcoal/[0.08] hover:border-sage/40 active:scale-95 transition-transform"
                    >
                      <span className="material-symbols-outlined text-[16px]" aria-hidden="true">event_repeat</span>
                      {has ? 'Loan details' : "Use the loan's schedule"}
                    </button>
                  );
                })()}

              </div>
            </li>
          );
        })}
      </ul>
      {items.length > SHOW_FIRST && (
        <button onClick={() => setAll(v => !v)} className="w-full mt-3 text-[11px] font-semibold text-sage uppercase tracking-wider py-2">
          {all ? 'Show fewer' : `Show ${items.length - SHOW_FIRST} more`}
        </button>
      )}
      {loanTerms && <TermsSheet kind="loan" account={loanTerms.account} label={loanTerms.label} onClose={() => setLoanTerms(null)} />}
      {adding && (() => {
        const form = evidenceForm(adding.kind, adding.entry, adding.booking, policyHeld(balances(book.postings, adding.entry.date.slice(0, 10))).key);
        return form ? (
          <EvidenceSheet
            item={adding}
            form={form}
            onClose={() => setAdding(null)}
            onSave={c => { save(adding, c, 'split from the document'); setAdding(null); }}
          />
        ) : null;
      })()}
    </section>
  );
};

/** Typed rupees: digits and one point; a leading minus where a loss can be typed. */
const cleanAmount = (s: string, negative: boolean): string => {
  const minus = negative && s.trim().startsWith('-') ? '-' : '';
  const [whole, ...rest] = s.replace(/[^0-9.]/g, '').split('.');
  return minus + (rest.length ? `${whole}.${rest.join('').slice(0, 2)}` : whole);
};

/**
 * The document's numbers for one waiting entry. People type every line but
 * the first, which is the rest, so the parts always add up to what moved.
 */
const EvidenceSheet: React.FC<{
  item: WaitingItem;
  form: EvidenceForm;
  onClose: () => void;
  onSave: (c: Clearing) => void;
}> = ({ item, form, onClose, onSave }) => {
  const id = useId();
  const t = item.entry;
  const [typed, setTyped] = useState<Record<string, string>>({});
  const values = useMemo(() => {
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(typed)) if (v && v !== '-' && v !== '.') out[k] = Number(v);
    return out;
  }, [typed]);
  const result = evidenceParts(form, t.amount, values);
  const [first, ...others] = form.lines;
  const rest = 'parts' in result ? (result.parts.find(p => p.key === first.key)?.amount ?? 0) : result.rest;
  const save = () => {
    if (!('parts' in result)) return;
    onSave({ id: newClearingId(), entries: [t.id], by: 'evidence', parts: result.parts, date: t.date.slice(0, 10), note: form.note });
  };

  return (
    <Sheet title={`Split ${inr(t.amount)}`} icon="note_add" onClose={onClose}>
      <p className="text-[13px] text-muted-taupe leading-snug -mt-2 mb-4">
        {nameOf(t)}, {parseDay(t.date.slice(0, 10)).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}.
        Type the numbers from {form.document}, in rupees. Only the numbers are kept, not the document.
      </p>
      <div className="space-y-3">
        {others.map(l => (
          <div key={l.id}>
            <label htmlFor={`${id}-${l.id}`} className="block text-[12px] font-semibold text-premium-charcoal mb-1">{l.label}</label>
            <div className="relative">
              <span className="absolute left-4 top-1/2 -translate-y-1/2 text-muted-taupe text-[15px]" aria-hidden="true">₹</span>
              <input
                id={`${id}-${l.id}`}
                type="text"
                inputMode="decimal"
                enterKeyHint="next"
                value={typed[l.id] ?? ''}
                onChange={e => setTyped(prev => ({ ...prev, [l.id]: cleanAmount(e.target.value, !!l.signed) }))}
                placeholder="0"
                className={`${fieldClass} pl-9 tabular-nums`}
              />
            </div>
          </div>
        ))}
        <div className="flex items-baseline justify-between gap-3 rounded-2xl bg-zen-bg px-4 py-3">
          <span className="text-[12px] font-semibold text-premium-charcoal">{first.label}, the rest</span>
          <span className={`text-[15px] font-semibold tabular-nums ${rest < 0 ? 'text-rose' : 'text-premium-charcoal'}`}>{inr(rest)}</span>
        </div>
      </div>
      <p className="mt-3 text-[12px] min-h-[18px] leading-snug" role="status">
        {'parts' in result
          ? <span className="text-muted-taupe">Adds up to the {inr(t.amount)} {t.type === TransactionType.INCOME ? 'received' : 'paid'}.</span>
          : result.error === 'over'
            ? <span className="text-rose">These come to more than the {inr(t.amount)} {t.type === TransactionType.INCOME ? 'received' : 'paid'}.</span>
            : result.error === 'negative'
              ? <span className="text-rose">Only a gain can be below zero.</span>
              : <span className="text-rose">Type at least one number.</span>}
      </p>
      <button type="button" onClick={save} disabled={!('parts' in result)} className={`${primaryButton} mt-4`}>
        Save the split
      </button>
    </Sheet>
  );
};

export default AwaitingEvidence;
