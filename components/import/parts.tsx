// Import's small pieces, shared by its steps (components/data/ImportStatement.tsx).

import React from 'react';
import { Transaction, TransactionType } from '../../types';
import { parseDay } from '../../utils/dates';
import { Mascot } from '../ui/Brand';
import { receiptLines, type ImportReceipt } from '../../services/importReceipt';

// Pagination settings
export const ITEMS_PER_PAGE = 20;

/** A statement day as the rest of the app shows one: "18 Nov 2026". */
export const showDay = (day: string) => parseDay(day).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
/** A review row as a screen reader hears it: "Swiggy, expense of ₹450.00, 12 Mar 2026". */
export const rowName = (t: Transaction) =>
  `${t.merchant || 'Unnamed'}, ${t.type === TransactionType.EXPENSE ? 'expense' : 'income'} of ₹${t.amount.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}, ${showDay(t.date)}`;


/**
 * What an import did (services/importReceipt.ts): the statement's period,
 * the rows read and what became of them, and how the balance check read.
 */
export const ReceiptCard: React.FC<{ receipt: ImportReceipt; money: (n: number) => string; heading?: string; showWhen?: boolean }> = ({ receipt: r, money, heading, showWhen }) => {
  // A card's statement (1.15.0): what's owed, its total due.
  const card = r.kind === 'card';
  const check = card && (r.check === 'ok' || r.check === 'note')
    ? { icon: 'check_circle', cls: 'text-sage', text: `Adds up to the card's total due${r.closing !== undefined ? ` of ${money(Math.max(0, -r.closing))}` : ''} on ${showDay(r.to)}.` }
    : card && r.check === 'off'
      ? { icon: 'error', cls: 'text-rose', text: `Off by ${money(Math.abs(r.difference ?? 0))} against the card's total due on ${showDay(r.to)}.` }
    : r.check === 'ok'
    ? { icon: 'check_circle', cls: 'text-sage', text: `Matches the bank's closing balance${r.closing !== undefined ? ` of ${money(r.closing)}` : ''} on ${showDay(r.to)}.` }
    : r.check === 'note'
      ? { icon: 'info', cls: 'text-ocean', text: "The statement adds up row for row. Your wallet also holds other accounts or entries, so its balance can't equal this closing balance." }
      : r.check === 'off'
        ? { icon: 'error', cls: 'text-rose', text: `Off by ${money(Math.abs(r.difference ?? 0))} against the bank's closing balance on ${showDay(r.to)}.` }
        : { icon: 'help', cls: 'text-muted-taupe', text: "This statement doesn't print a closing balance, so there was nothing to check it against." };
  const when = new Date(r.at);
  return (
    <div className="bg-white rounded-3xl p-5 shadow-soft border border-black/[0.02]">
      {heading && <p className="font-display text-[20px] font-bold text-premium-charcoal mb-0.5">{heading}</p>}
      <p className="text-[12px] text-muted-taupe">
        {r.bank ?? 'Statement'}{card ? ' card' : ''}{r.last4 ? ` ••${r.last4}` : ''} {r.format} · {showDay(r.from)} to {showDay(r.to)}
      </p>
      <ul className="mt-3 space-y-1 text-[13px] text-premium-charcoal leading-snug">
        {receiptLines(r, money).map(line => <li key={line}>{line}</li>)}
      </ul>
      <p className="mt-3 flex items-start gap-2 text-[12px] text-premium-charcoal leading-snug">
        <span className={`material-symbols-outlined text-[18px] shrink-0 ${check.cls}`} aria-hidden="true">{check.icon}</span>
        <span><b>Balance check:</b> {check.text}</span>
      </p>
      <p className="mt-2 flex items-start gap-2 text-[12px] text-premium-charcoal leading-snug">
        <span className={`material-symbols-outlined text-[18px] shrink-0 ${r.toReview !== undefined ? 'text-ocean' : 'text-sage'}`} aria-hidden="true">
          {r.toReview !== undefined ? 'info' : 'check_circle'}
        </span>
        <span><b>Categories:</b> {r.toReview !== undefined ? `${money(r.toReview)} of payments left to name.` : 'every payment has a category.'}</span>
      </p>
      {showWhen && (
        <p className="mt-2 text-[11px] text-muted-taupe">
          Imported {when.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}, {when.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}
        </p>
      )}
    </div>
  );
};

/** The five steps of an import, in order. */
export const IMPORT_STEPS = ['Format', 'Statement', 'Balance', 'Categories', 'Summary'] as const;

/** Where the import is: the step done so far filled, its name in bold. */
export const ImportSteps: React.FC<{ current: number }> = ({ current }) => (
  <ol className="flex items-start gap-1.5 mb-6" aria-label={`Step ${current + 1} of ${IMPORT_STEPS.length}: ${IMPORT_STEPS[current]}`}>
    {IMPORT_STEPS.map((label, i) => (
      <li key={label} className="flex-1 min-w-0" aria-current={i === current ? 'step' : undefined}>
        <div className={`h-1 rounded-full ${i <= current ? 'bg-sage' : 'bg-sage/15'}`} />
        <p className={`mt-1.5 text-[10px] leading-tight truncate ${i === current ? 'text-premium-charcoal font-semibold' : 'text-muted-taupe'}`}>{label}</p>
      </li>
    ))}
  </ol>
);

/** A status on its own line: the balance check's, or the categories'. */
export const StatusLine: React.FC<{ label: string; tone: 'ok' | 'info' | 'warn' | 'muted'; text: string; action?: React.ReactNode }> = ({ label, tone, text, action }) => (
  <div className="flex items-start gap-2.5 rounded-2xl bg-white/70 border border-black/[0.04] px-4 py-3">
    <span className={`material-symbols-outlined text-[18px] mt-0.5 shrink-0 ${tone === 'ok' ? 'text-sage' : tone === 'info' ? 'text-ocean' : tone === 'warn' ? 'caution-mark' : 'text-muted-taupe'}`} aria-hidden="true">
      {tone === 'ok' ? 'check_circle' : tone === 'info' ? 'info' : tone === 'warn' ? 'error' : 'help'}
    </span>
    <p className="flex-1 min-w-0 text-[12px] text-premium-charcoal leading-snug"><b>{label}:</b> {text}</p>
    {action}
  </div>
);

export interface EditingTransaction {
    id: string;
    merchant: string;
    category: string;
    /** The field it books to now (1.15.0), and whether it was picked here. */
    field: string;
    fieldPicked: boolean;
    amount: number;
    type: TransactionType;
    date: string;
}

/** Reading the file: the mascot, what's happening, and that it stays here. */
export const ImportProcessing: React.FC<{ loadingMessage: string }> = ({ loadingMessage }) => (
    <div className="flex flex-col items-center justify-center flex-1 h-[60vh] animate-slide-up">
        <div className="w-full self-stretch"><ImportSteps current={1} /></div>
        <div className="mb-7">
            <Mascot pose="review" height={148} className="animate-pulse motion-reduce:animate-none" />
        </div>
        <h3 className="text-xl font-display font-bold text-premium-charcoal mb-2">{loadingMessage}</h3>
        <p className="text-muted-taupe text-xs">Processed on this device. The file is never uploaded.</p>
        <div className="mt-5 h-6 w-6 rounded-full border-[3px] border-sage/20 border-t-sage animate-spin" aria-hidden="true" />
    </div>
);
