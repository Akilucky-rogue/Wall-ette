import React, { useMemo, useState } from 'react';
import CategoryPicker, { type PickItem } from './CategoryPicker';
import type { PayeeKind } from '../types';
import { useWallet } from '../context/WalletContext';
import { BUSINESS_REVIEW_CHOICES, REVIEW_CHOICES, reviewPayees, type ReviewChoice, type ReviewPayee } from '../services/review';
import { useProfiles } from '../context/ProfilesContext';
import { AGE_LABELS, agedReview } from '../services/reconcile';
import { isSmallPayee } from '../services/merchantHints';
import { localDay, parseDay } from '../utils/dates';
import { tick } from '../utils/haptics';

interface ReviewPayeesProps {
  /** Only payees with a payment among these ids: the rows an import just added. */
  onlyIds?: ReadonlySet<string>;
  /** How many to show before "Show more" (in each age, when aged). */
  first?: number;
  /**
   * Money moved (from 1.13.0): grouped by how long their payments have
   * waited, oldest first, each age with the money at stake
   * (services/reconcile.ts).
   */
  aged?: boolean;
  className?: string;
}

/**
 * Payments still to review (services/review.ts), one card per payee, largest
 * first: what each payee was, with Wall-ette's guess from the name marked.
 * A tap saves a Money moved rule, so every payment to that payee, past and
 * future, reads the same; the card then leaves the list.
 */
const ReviewPayees: React.FC<ReviewPayeesProps> = ({ onlyIds, first = 6, aged = false, className = '' }) => {
  const { transactions, flowOf, savePayeeRule, savePayeeRules, formatAmountCompact } = useWallet();
  const choices = useProfiles().activeProfile?.type === 'business' ? BUSINESS_REVIEW_CHOICES : REVIEW_CHOICES;
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const [sorted, setSorted] = useState<{ name: string; label: string } | null>(null);
  const payees = useMemo(() => (aged ? [] : reviewPayees(transactions, flowOf, onlyIds)), [aged, transactions, flowOf, onlyIds]);
  // Review's ages, with small payees (up to ₹1,000 in all, in three payments
  // or fewer) taken out into one group at the end that can be filed at once:
  // the owner's list was 155 payees for ₹34K, nearly all small (3 Dec 2026).
  const { groups, small } = useMemo(() => {
    if (!aged) return { groups: [], small: [] as ReviewPayee[] };
    const all = agedReview(transactions, flowOf, localDay());
    const small: ReviewPayee[] = [];
    const groups = all.map(g => {
      const keep = g.payees.filter(p => {
        if (isSmallPayee(p) && (p.suggestion === null || p.suggestion === 'spend' || p.suggestion === 'family')) { small.push(p); return false; }
        return true;
      });
      return { ...g, payees: keep, amount: keep.reduce((n, p) => n + p.out, 0), count: keep.reduce((n, p) => n + p.count, 0) };
    }).filter(g => g.payees.length > 0);
    return { groups, small };
  }, [aged, transactions, flowOf]);
  const smallTotal = small.reduce((n, p) => n + p.out, 0);
  const smallCount = small.reduce((n, p) => n + p.count, 0);
  const fileSmall = () => {
    tick();
    savePayeeRules(small.map(p => ({ match: p.name, kind: 'counts' as const, category: 'Other' })));
    setSorted({ name: `${small.length} small payees`, label: 'Other spending' });
  };
  const dayLabel = (day: string) => parseDay(day).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  const toggle = (key: string) => setOpen(prev => {
    const next = new Set(prev);
    if (next.has(key)) next.delete(key); else next.add(key);
    return next;
  });

  const choose = (name: string, choice: ReviewChoice) => {
    tick();
    savePayeeRule(name, choice.kind, choice.category);
    setSorted({ name, label: choice.label });
  };

  // Any category (3 Dec 2026 review): the picker, with what the payee was in
  // place of the transfer categories, since those are payee rules here.
  const business = useProfiles().activeProfile?.type === 'business';
  const [picking, setPicking] = useState<string | null>(null);
  const kinds: readonly PickItem[] = business
    ? [
        { id: 'kind:mine', label: 'The owner', icon: 'person' },
        { id: 'kind:investment', label: 'Investment', icon: 'trending_up' },
        { id: 'kind:loan', label: 'Loan or card', icon: 'credit_card' },
      ]
    : [
        { id: 'kind:mine', label: 'My own account', icon: 'account_balance' },
        { id: 'kind:family', label: 'Family', icon: 'diversity_3' },
        { id: 'kind:investment', label: 'Investment', icon: 'trending_up' },
        { id: 'kind:loan', label: 'Loan or card', icon: 'credit_card' },
      ];
  const pickFor = (name: string, id: string) => {
    setPicking(null);
    if (id.startsWith('kind:')) {
      savePayeeRule(name, id.slice(5) as PayeeKind);
      setSorted({ name, label: kinds.find(k => k.id === id)?.label ?? 'sorted' });
    } else {
      savePayeeRule(name, 'counts', id);
      setSorted({ name, label: id });
    }
  };

  const card = (p: ReviewPayee) => (
    <li key={p.match} className="bg-white p-4 rounded-3xl border border-black/[0.02] shadow-soft">
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-premium-charcoal font-semibold text-[15px] truncate" title={p.name}>{p.name}</p>
        <p className="text-premium-charcoal text-[13px] font-semibold tabular-nums shrink-0">{formatAmountCompact(p.out)} out</p>
      </div>
      <p className="text-muted-taupe text-[11px] mt-0.5">
        {p.count} {p.count === 1 ? 'payment' : 'payments'} · {aged && p.count > 1 ? `since ${dayLabel(p.first)}` : `last ${dayLabel(p.last)}`}
        {p.in > 0 && <> · {formatAmountCompact(p.in)} came back</>}
      </p>
      <div className="flex flex-wrap gap-2 mt-3" role="group" aria-label={`What were the payments to ${p.name}?`}>
        {choices.map(choice => {
          const suggested = p.suggestion === choice.id;
          return (
            <button
              key={choice.id}
              onClick={() => choose(p.name, choice)}
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[12px] font-semibold transition-transform active:scale-95 ${
                suggested
                  ? 'bg-sage text-white shadow-soft'
                  : 'bg-zen-cream text-premium-charcoal border border-premium-charcoal/[0.08] hover:border-sage/40'
              }`}
              aria-describedby={suggested ? `suggested-${p.match.replace(/\s+/g, '-')}` : undefined}
            >
              <span className="material-symbols-outlined text-[16px]" aria-hidden="true">{choice.icon}</span>
              {choice.label}
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => { tick(); setPicking(p.name); }}
          className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[12px] font-semibold border border-dashed border-sage/50 text-sage hover:bg-sage-light/40 active:scale-95 transition-transform"
        >
          <span className="material-symbols-outlined text-[16px]" aria-hidden="true">category</span>
          Choose a category
        </button>
      </div>
      {p.suggestion && choices.some(c => c.id === p.suggestion) && (
        <p id={`suggested-${p.match.replace(/\s+/g, '-')}`} className="mt-2 text-[11px] text-muted-taupe">
          Wall-ette's guess from the name is highlighted. Nothing changes until you tap.
        </p>
      )}
    </li>
  );

  const more = (key: string, total: number) => total > first && (
    <button
      onClick={() => toggle(key)}
      className="w-full mt-3 text-[11px] font-semibold text-sage uppercase tracking-wider py-2"
    >
      {open.has(key) ? 'Show fewer' : `Show ${total - first} more`}
    </button>
  );

  const empty = aged ? groups.length === 0 && small.length === 0 : payees.length === 0;
  return (
    <div className={className}>
      {sorted && (
        <p className="mb-3 px-1 text-[12px] text-muted-taupe" role="status">
          Saved: payments to <span className="font-semibold text-premium-charcoal">{sorted.name}</span> are {sorted.label === 'Other spending' ? 'other spending' : sorted.label}. Change it any time in Review's rules.
        </p>
      )}
      {empty ? (
        <p className="px-1 text-[13px] text-muted-taupe">Nothing left to review.</p>
      ) : aged ? (
        <div className="space-y-5">
          {groups.map(g => (
            <section key={g.age} aria-label={`${AGE_LABELS[g.age]}: ${formatAmountCompact(g.amount)} to review`}>
              <div className="flex items-baseline justify-between gap-3 mb-2 px-1">
                <h4 className="text-premium-charcoal text-[13px] font-semibold">{AGE_LABELS[g.age]}</h4>
                <p className="text-muted-taupe text-[11px] tabular-nums">
                  {formatAmountCompact(g.amount)} · {g.count} {g.count === 1 ? 'payment' : 'payments'}
                </p>
              </div>
              <ul className="space-y-3">
                {(open.has(g.age) ? g.payees : g.payees.slice(0, first)).map(card)}
              </ul>
              {more(g.age, g.payees.length)}
            </section>
          ))}
          {small.length > 0 && (
            <section aria-label={`Small payments: ${formatAmountCompact(smallTotal)} to review`} className="rounded-3xl border border-dashed border-premium-charcoal/[0.14] p-4">
              <div className="flex items-baseline justify-between gap-3 mb-1">
                <h4 className="text-premium-charcoal text-[13px] font-semibold">Small payments</h4>
                <p className="text-muted-taupe text-[11px] tabular-nums">
                  {formatAmountCompact(smallTotal)} · {small.length} {small.length === 1 ? 'payee' : 'payees'} · {smallCount} {smallCount === 1 ? 'payment' : 'payments'}
                </p>
              </div>
              <p className="text-[12px] text-muted-taupe leading-snug">
                Up to ₹1,000 to a payee in all, to people and shops Wall-ette can't name. They already count as spending; file them as Other spending at once, or sort any of them.
              </p>
              <div className="flex flex-wrap gap-2 mt-3">
                <button
                  type="button"
                  onClick={fileSmall}
                  className="inline-flex items-center gap-1.5 rounded-full bg-sage text-white px-4 py-2 text-[12px] font-semibold shadow-soft active:scale-95 transition-transform"
                >
                  <span className="material-symbols-outlined text-[16px]" aria-hidden="true">done_all</span>
                  File all {small.length} as Other spending
                </button>
                <button
                  type="button"
                  onClick={() => toggle('small')}
                  aria-expanded={open.has('small')}
                  className="inline-flex items-center gap-1.5 rounded-full bg-white border border-premium-charcoal/[0.08] text-premium-charcoal px-4 py-2 text-[12px] font-semibold active:scale-95 transition-transform"
                >
                  {open.has('small') ? 'Hide them' : 'Show them'}
                </button>
              </div>
              {open.has('small') && <ul className="space-y-3 mt-4">{small.map(card)}</ul>}
            </section>
          )}
        </div>
      ) : (
        <>
          <ul className="space-y-3">
            {(open.has('all') ? payees : payees.slice(0, first)).map(card)}
          </ul>
          {more('all', payees.length)}
        </>
      )}
      {picking && (
        <CategoryPicker
          title={`What were the payments to ${picking}?`}
          business={business}
          heads={['expense', 'transfer']}
          start="expense"
          items={{ transfer: kinds }}
          onPick={id => pickFor(picking, id)}
          onClose={() => setPicking(null)}
        />
      )}
    </div>
  );
};

export default ReviewPayees;
