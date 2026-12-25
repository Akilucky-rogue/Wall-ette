import React from 'react';
import PlanLock from '../account/PlanLock';
import { usePlan } from '../../services/plan';
import { opens } from '../../services/planRules';
import { AppScreen } from '../../types';
import { LIABILITIES, type LiabilityKind } from '../../services/ledger/accounts';
import { yearDays, yearEnded } from '../../services/ledger/terms';
import { TDS_KIND_NAME } from '../../services/ledger/tds';
import type { AisPlan } from '../../services/documents/applyAis';
import { CAS_KIND_NAME, type CasPlan } from '../../services/documents/applyCas';
import type { LenderPlan } from '../../services/documents/applyLender';
import type { LenderDocument } from '../../services/documents/lenderStatement';
import { localDay } from '../../utils/dates';
import { ImportSteps, showDay } from './parts';
import type { ImportModel } from './useImport';

/** What a lender's statement or certificate gives the books, line by line. */
function lenderLines(doc: LenderDocument, plan: LenderPlan, money: (n: number) => string): string[] {
  const lines: string[] = [];
  const sum = (principal: boolean) => plan.clearings.reduce((s, c) => s + c.parts
    .filter(p => (principal ? p.key === plan.loan.key : p.key.startsWith('expense:')))
    .reduce((x, p) => x + Math.round(p.amount * 100), 0), 0) / 100;
  const kind = plan.move ? LIABILITIES[plan.move.to.split(':')[1] as LiabilityKind]?.name.toLowerCase() : undefined;
  lines.push(plan.move && kind
    ? `For ${plan.loan.label}, a ${kind}: its EMIs book to it from now on.`
    : `For ${plan.loan.label}${plan.loan.known ? '' : ', added to your loans'}.`);
  const n = plan.clearings.length;
  if (n > 0) lines.push(`${n} EMI${n === 1 ? '' : 's'} split into principal ${money(sum(true))} and interest ${money(sum(false))}.`);
  if (doc.kind !== 'certificate' && plan.unmatched.length > 0) {
    const one = plan.unmatched.length === 1;
    lines.push(`${plan.unmatched.length} of its ${plan.rows} rows ${one ? 'matches' : 'match'} no EMI here: paid from another account, or in a statement not imported yet.`);
  }
  if (plan.owed) lines.push(`Owed ${money(plan.owed.value)} on ${showDay(plan.owed.date)}: the loan's balance from the lender.`);
  if (plan.year) {
    lines.push(`Paid in ${plan.year.year}: interest ${money(plan.year.interest)}, principal ${money(plan.year.principal)}. `
      + (yearEnded(plan.year.year, localDay()) ? "The year's interest becomes the lender's." : "The year's interest becomes the lender's once the year is over."));
  }
  return lines;
}

/** What a CAS gives the books: each kind of investment it lists, and what it's worth. */
function casLines(plan: CasPlan, money: (n: number) => string): string[] {
  const lines = plan.kinds.map(k => {
    const noun = k.kind === 'mutualFund' ? (k.count === 1 ? 'scheme' : 'schemes') : (k.count === 1 ? 'holding' : 'holdings');
    return `${CAS_KIND_NAME[k.kind]}: ${k.count} ${noun} worth ${money(k.value)}${k.cost !== undefined ? `, cost ${money(k.cost)}` : ''}.`;
  });
  lines.push(`Each becomes what your investments of that kind are worth on ${showDay(plan.asOf)}. The first time, what your entries don't already hold is added as a balance; after that, the difference is a change in value. Neither is income.`);
  return lines;
}

/** What an AIS gives the books: the year's TDS by kind of income, and what's added beyond the entries'. */
function aisLines(plan: AisPlan, money: (n: number) => string): string[] {
  const lines = plan.lines.map(l => {
    const head = `${TDS_KIND_NAME[l.kind]}: TDS ${money(l.tds)} on ${money(l.paid)} paid.`;
    if (l.added <= 0) return `${head} Your entries hold all of it.`;
    return `${head} ${l.held > 0 ? `${money(l.held)} is in your entries; ` : ''}${money(l.added)} is added as tax to claim, and the income counts in full.`;
  });
  if (plan.other > 0) lines.push(`TDS and TCS on anything else: ${money(plan.other)}, kept for your tax pack but not added to income.`);
  const { to } = yearDays(plan.year);
  lines.push(localDay() > to
    ? `The year's TDS becomes the AIS's, on ${showDay(to)}.`
    : "The year's TDS becomes the AIS's so far; read the AIS again when the year is over.");
  return lines;
}

/**
 * A document that isn't a statement of entries (from 1.15.0): a lender's
 * statement or interest certificate, a CAS or the AIS. Not entries to
 * add, but what it gives the books: each EMI's principal and interest,
 * what's owed, a year's interest; what investments are worth; the year's
 * TDS. Shown, then applied with one tap.
 */
const ReadDocument: React.FC<{ m: ImportModel; onNavigate: (screen: AppScreen) => void }> = ({ m, onNavigate }) => {
  const { applyReadDocument, document, documentApplied, documentPlan, formatAmount: money, handleDiscard } = m;
  const documentsOpen = opens(usePlan().access, 'documents');
  if (!document) return null;
  // Once applied, what was applied (the wallet's books have moved on since).
  const applied = !!documentApplied;
  const plan = documentApplied ?? documentPlan;
  const cas = document.kind === 'cas';
  let heading: string, sub: string, lines: string[] = [];
  if (document.kind === 'lender') {
    const doc = document.doc;
    const certificate = doc.kind === 'certificate';
    const first = doc.rows[0]?.date, last = doc.rows[doc.rows.length - 1]?.date;
    const period = certificate && doc.year ? `Financial year ${doc.year}`
      : first && last ? `${showDay(first)} to ${showDay(last)}`
        : doc.outstandingOn ? `As on ${showDay(doc.outstandingOn)}` : '';
    heading = applied ? 'Added to your loan' : certificate ? 'Interest certificate' : "Lender's statement";
    sub = `${doc.lender} loan${doc.last4 ? ` ••${doc.last4}` : ''} PDF${period ? ` · ${period}` : ''}`;
    if (plan?.kind === 'lender') lines = lenderLines(doc, plan.plan, money);
  } else if (document.kind === 'cas') {
    heading = applied ? 'Added to your investments' : 'Consolidated account statement';
    sub = `${document.doc.source} PDF · as on ${showDay(document.doc.asOf)}`;
    if (plan?.kind === 'cas') lines = casLines(plan.plan, money);
  } else {
    heading = applied ? 'Added to your tax' : 'Annual Information Statement';
    sub = `AIS PDF · Financial year ${document.doc.year}`;
    if (plan?.kind === 'ais') lines = aisLines(plan.plan, money);
  }
  const button = 'flex-1 font-semibold py-3.5 rounded-full shadow-soft active:scale-[0.99] transition-transform';
  // Reading a CAS, a lender's statement or the AIS into the books is Plus's.
  if (!documentsOpen && !applied) {
    return (
      <div className="space-y-6 animate-slide-up">
        <ImportSteps current={2} />
        <PlanLock reason="documents" />
        <button onClick={handleDiscard} className={`${button} w-full bg-white text-sage border border-sage/30`}>Import another</button>
      </div>
    );
  }
  return (
    <div className="space-y-6 animate-slide-up">
        <ImportSteps current={applied ? 4 : 2} />
        <div className="bg-white rounded-3xl p-5 shadow-soft border border-black/[0.02]">
          <p className="font-display text-[20px] font-bold text-premium-charcoal mb-0.5">{heading}</p>
          <p className="text-[12px] text-muted-taupe">{sub}</p>
          {plan ? (
            <ul className="mt-3 space-y-1 text-[13px] text-premium-charcoal leading-snug">
              {lines.map(line => <li key={line}>{line}</li>)}
            </ul>
          ) : (
            <p className="mt-3 text-[13px] text-premium-charcoal leading-snug">
              No EMI here matches its rows, and it prints no balance, so it has nothing to add to your books. Import the bank statement its EMIs were paid from first, then this again.
            </p>
          )}
          <p className="mt-3 flex items-start gap-2 text-[12px] text-premium-charcoal leading-snug">
            <span className="material-symbols-outlined text-[18px] shrink-0 text-ocean" aria-hidden="true">info</span>
            <span>
              <b>Numbers only:</b> the document itself isn't kept. Reading it again replaces what it gave before{document.kind === 'lender' ? '; numbers you typed for an EMI stay.' : '.'}
            </span>
          </p>
        </div>

        <div className="flex gap-3">
          {applied || !plan ? (
            <button onClick={() => onNavigate(AppScreen.DASHBOARD)} className={`${button} bg-sage text-white`}>Done</button>
          ) : (
            <button onClick={applyReadDocument} className={`${button} bg-sage text-white`}>{cas ? 'Add to investments' : document.kind === 'ais' ? 'Add the TDS' : 'Add to my loan'}</button>
          )}
          <button onClick={handleDiscard} className={`${button} bg-white text-sage border border-sage/30`}>
            {applied || !plan ? 'Import another' : 'Cancel'}
          </button>
        </div>
    </div>
  );
};

export default ReadDocument;
