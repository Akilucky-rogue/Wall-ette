import React, { useState } from 'react';
import { useWallet } from '../../context/WalletContext';
import { REVIEW_CHOICES, ruleOfChoice } from '../../services/review';
import { ruleForField } from '../../services/ledger/legacy';
import type { PayeeQuestion } from '../../services/ledger/reviewQueue';
import { prettyMerchant } from '../../services/analyticsService';
import { tick } from '../../utils/haptics';

/** An insurer's premiums, by the kind of policy (the owner's decision: one Review question). */
const POLICY_KINDS: readonly { code: string; label: string }[] = [
  { code: 'OUT-025', label: 'Health' },
  { code: 'OUT-026', label: 'Term life' },
  { code: 'OUT-027', label: 'Savings-linked' },
  { code: 'OUT-028', label: 'Motor' },
  { code: 'OUT-029', label: 'Other' },
];

const LOAN = REVIEW_CHOICES.find(c => c.id === 'loan')!;

/**
 * One question each for payees 1.14 left half-sorted (the owner's
 * decisions, 3 Dec 2026): a "Loan or card" payee is a loan (its EMIs wait
 * for the lender's split) or a card (its bills move money to the card),
 * with a guess from the name; an insurer's premiums are health, term,
 * savings-linked (a policy you hold, in net worth) or motor. One answer
 * covers every payment, past and future.
 */
const PayeeQuestions: React.FC<{ loanOrCard: readonly PayeeQuestion[]; insurers: readonly PayeeQuestion[] }> = ({ loanOrCard, insurers }) => {
  const { savePayeeRules, formatAmountCompact } = useWallet();
  const [saved, setSaved] = useState<string | null>(null);
  if (loanOrCard.length === 0 && insurers.length === 0 && !saved) return null;

  const answerLoan = (q: PayeeQuestion, card: boolean) => {
    tick();
    // The loan's account named as statements name the lender ("Sample Finance Ltd", where the rule says "sample finance").
    const rule = ruleOfChoice(LOAN, q.match, card);
    savePayeeRules([rule.account ? { ...rule, accountLabel: prettyMerchant(q.name) } : rule]);
    setSaved(`${prettyMerchant(q.name)} is ${card ? 'a credit card: its bills move money to the card' : "a loan: its EMIs wait for the lender's split"}.`);
  };
  const answerPolicy = (q: PayeeQuestion, kind: { code: string; label: string }) => {
    tick();
    savePayeeRules([{ match: q.match, ...ruleForField(kind.code, true) }]);
    setSaved(`${prettyMerchant(q.name)}'s premiums are ${kind.code === 'OUT-029' ? 'other insurance' : `${kind.label.toLowerCase()} insurance`}.`);
  };
  const chip = (label: string, on: boolean, onClick: () => void) => (
    <button
      key={label}
      type="button"
      onClick={onClick}
      className={`inline-flex items-center rounded-full px-3 py-1.5 text-[12px] font-semibold transition-transform active:scale-95 ${
        on ? 'bg-sage text-white shadow-soft' : 'bg-zen-cream text-premium-charcoal border border-premium-charcoal/[0.08] hover:border-sage/40'
      }`}
    >
      {label}
    </button>
  );
  const payments = (n: number) => `${n} ${n === 1 ? 'payment' : 'payments'}`;

  return (
    <section className="px-6 pt-6" aria-labelledby="payee-questions">
      <h3 id="payee-questions" className="text-muted-taupe text-[11px] font-bold uppercase tracking-[0.2em] mb-1 pl-1">One question each</h3>
      <p className="text-muted-taupe text-[12px] mb-3 pl-1">
        Payees sorted before this version, that Wall·ette now books more exactly. One answer covers every payment.
      </p>
      {saved && <p className="mb-3 px-1 text-[12px] text-muted-taupe" role="status">Saved: {saved}</p>}
      <ul className="space-y-3">
        {loanOrCard.map(q => (
          <li key={`loan-${q.match}`} className="bg-white p-4 rounded-3xl border border-black/[0.02] shadow-soft">
            <div className="flex items-baseline justify-between gap-3">
              <p className="text-premium-charcoal font-semibold text-[15px] truncate" title={q.name}>{prettyMerchant(q.name)}</p>
              <p className="text-premium-charcoal text-[13px] font-semibold tabular-nums shrink-0">{formatAmountCompact(q.amount)}</p>
            </div>
            <p className="text-muted-taupe text-[12px] mt-0.5">{payments(q.count)} · sorted as Loan or card. Which is it?</p>
            <div className="flex flex-wrap gap-2 mt-3" role="group" aria-label={`Is ${q.name} a loan or a card?`}>
              {chip('A loan', q.guess === 'loan', () => answerLoan(q, false))}
              {chip('A credit card', q.guess === 'card', () => answerLoan(q, true))}
            </div>
            <p className="mt-2 text-[11px] text-muted-taupe">Wall-ette's guess from the name is highlighted.</p>
          </li>
        ))}
        {insurers.map(q => (
          <li key={`ins-${q.match}`} className="bg-white p-4 rounded-3xl border border-black/[0.02] shadow-soft">
            <div className="flex items-baseline justify-between gap-3">
              <p className="text-premium-charcoal font-semibold text-[15px] truncate" title={q.name}>{prettyMerchant(q.name)}</p>
              <p className="text-premium-charcoal text-[13px] font-semibold tabular-nums shrink-0">{formatAmountCompact(q.amount)}</p>
            </div>
            <p className="text-muted-taupe text-[12px] mt-0.5">{payments(q.count)} of insurance premiums. What kind of policy?</p>
            <div className="flex flex-wrap gap-2 mt-3" role="group" aria-label={`What kind of policy are ${q.name}'s premiums for?`}>
              {POLICY_KINDS.map(k => chip(k.label, false, () => answerPolicy(q, k)))}
            </div>
            <p className="mt-2 text-[11px] text-muted-taupe">A savings-linked policy (endowment, money-back, ULIP) is something you hold: its premiums go to your net worth, not spending.</p>
          </li>
        ))}
      </ul>
    </section>
  );
};

export default PayeeQuestions;
