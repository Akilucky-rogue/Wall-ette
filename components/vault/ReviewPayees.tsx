import React, { useMemo, useState } from 'react';
import CategoryPicker, { type PickItem } from '../home/CategoryPicker';
import { useWallet } from '../../context/WalletContext';
import { BUSINESS_REVIEW_CHOICES, GUESS_CHOICES, REVIEW_CHOICES, reviewPayees, ruleOfChoice, suggestChoice, transactionsOfPayeesIn, type ReviewChoice, type ReviewChoiceId, type ReviewPayee } from '../../services/review';
import { suggestPayees } from '../../services/spend';
import { ruleForField } from '../../services/ledger/legacy';
import { fieldLabel } from '../../services/ledger/fields';
import { CHANNEL_SHORT } from '../../services/ledger/channels';
import { payeeTrails } from '../../services/ledger/reviewQueue';
import { accountShortLabel, CASH_KEY } from '../../services/accounts';
import { useProfiles } from '../../context/ProfilesContext';
import { AGE_LABELS, agedReview } from '../../services/reconcile';
import { isSmallPayee } from '../../services/merchantHints';
import { localDay, parseDay } from '../../utils/dates';
import { tick } from '../../utils/haptics';

/** Review's answer for a payee in the family who was lent money, not given it. */
const FAMILY_LOAN: ReviewChoice = { id: 'family', label: 'A loan to family', icon: 'diversity_3', kind: 'family', out: 'OUT-066', in: 'IN-041' };
/** …and for money from family that was a loan to you: repaid later as the loan's principal. */
const FAMILY_BORROWED: ReviewChoice = { id: 'family', label: 'A loan from family', icon: 'diversity_3', kind: 'family', out: 'OUT-076', in: 'IN-037' };
/** `picking` for the small payees, filed together. */
const SMALL = '\u0000small';
/** What money in from a payee can be, of Review's answers: a category comes from the picker. */
const IN_ANSWERS: ReadonlySet<ReviewChoiceId> = new Set(['mine', 'family', 'investment', 'loan']);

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
  /**
   * Payments out (the default), or credits in from payees nothing goes out
   * to (1.15.0: unsorted money in is neither income nor spending, so every
   * payee's is asked about).
   */
  direction?: 'out' | 'in';
  /** A heading and a line under it, shown with the list (for money in, only when there's something to sort). */
  title?: string;
  note?: string;
  className?: string;
}

/**
 * Payments still to review (services/review.ts), one card per payee, largest
 * first: what each payee was, with Wall-ette's guess from the name marked,
 * and (1.15.0, the owner's design) the accounts and channels its payments
 * went through. A tap saves a payee rule, so every payment to that payee,
 * past and future, reads the same; the card then leaves the list.
 */
const ReviewPayees: React.FC<ReviewPayeesProps> = ({ onlyIds, first = 6, aged = false, direction = 'out', title, note, className = '' }) => {
  const { transactions, flowOf, bookingOf, savePayeeRules, formatAmountCompact, book, ownFields, addOwnField, accounts } = useWallet();
  const out = direction === 'out';
  const business = useProfiles().activeProfile?.type === 'business';
  const all = business ? BUSINESS_REVIEW_CHOICES : REVIEW_CHOICES;
  const choices = out ? all : all.filter(c => IN_ANSWERS.has(c.id));
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  // What the last answer saved, with the other way of reading it a tap away (Family: a loan; Loan or card: the other).
  const [sorted, setSorted] = useState<{ name: string; label: string; change?: { label: string; choice: ReviewChoice; asCard?: boolean } } | null>(null);
  const payees = useMemo((): ReviewPayee[] => {
    if (aged) return [];
    if (out) return reviewPayees(transactions, flowOf, onlyIds);
    // Credits in from payees nothing goes out to, every one (1.14 listed those from ₹5,000).
    return suggestPayees(onlyIds ? transactionsOfPayeesIn(transactions, onlyIds) : transactions, flowOf, 0)
      .filter(p => p.out === 0)
      .map(p => {
        // A person's name says nothing about money from them (support, a loan, paying you back): no guess.
        const guess = suggestChoice(p.name);
        return { ...p, suggestion: guess && guess !== 'family' && IN_ANSWERS.has(guess) ? guess : null };
      });
  }, [aged, out, transactions, flowOf, onlyIds]);
  // Where each payee's payments went through: the account and the channel (services/ledger/reviewQueue.ts).
  const trails = useMemo(() => payeeTrails(transactions, bookingOf), [transactions, bookingOf]);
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
  // Small payees filed at once, under one category picked for all of them.
  const fileSmall = (code: string) => {
    tick();
    savePayeeRules(small.map(p => ({ match: p.name, ...ruleForField(code, true) })));
    const f = book.chart.get(code);
    setSorted({ name: `${small.length} small payees`, label: f ? fieldLabel(f) : 'sorted' });
  };
  // "25 Nov", with the year when it isn't this one.
  const thisYear = new Date().getFullYear();
  const dayLabel = (day: string) => {
    const d = parseDay(day);
    return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(d.getFullYear() === thisYear ? {} : { year: 'numeric' }) });
  };
  const accountName = (key: string) => {
    const a = accounts[key];
    return a ? accountShortLabel(a) : key === CASH_KEY ? 'Cash' : 'Another account';
  };
  const toggle = (key: string) => setOpen(prev => {
    const next = new Set(prev);
    if (next.has(key)) next.delete(key); else next.add(key);
    return next;
  });

  const choose = (name: string, choice: ReviewChoice, asCard?: boolean) => {
    tick();
    const rule = ruleOfChoice(choice, name, asCard);
    savePayeeRules([rule]);
    const support = REVIEW_CHOICES.find(c => c.id === 'family')!;
    if (choice === FAMILY_LOAN) {
      setSorted({ name, label: 'a loan to family', change: { label: 'It was support, not a loan', choice: support } });
    } else if (choice === FAMILY_BORROWED) {
      setSorted({ name, label: 'a loan from family', change: { label: 'It was support, not a loan', choice: support } });
    } else if (choice.id === 'family') {
      setSorted({ name, label: 'Family Support', change: out ? { label: 'It was a loan to them', choice: FAMILY_LOAN } : { label: 'It was a loan to me', choice: FAMILY_BORROWED } });
    } else if (choice.id === 'loan') {
      const card = rule.out === 'TR-010';
      setSorted({ name, label: card ? 'a card' : 'a loan', change: { label: card ? "It's a loan" : "It's a card", choice, asCard: !card } });
    } else {
      setSorted({ name, label: choice.label });
    }
  };

  // Any category (3 Dec 2026 review): the picker, with what the payee was in
  // place of the transfer categories, since those are payee rules here.
  // `picking`: a payee's name, or SMALL for the small payees all at once.
  const [picking, setPicking] = useState<string | null>(null);
  const kinds: readonly PickItem[] = choices
    .filter(c => IN_ANSWERS.has(c.id))
    .map(c => ({ id: `kind:${c.id}`, label: c.label, icon: c.icon }));
  const pickFor = (name: string, id: string) => {
    setPicking(null);
    if (name === SMALL) { if (!id.startsWith('kind:')) fileSmall(id); return; }
    const choice = choices.find(c => `kind:${c.id}` === id);
    if (choice) { choose(name, choice); return; }
    tick();
    savePayeeRules([{ match: name, ...ruleForField(id, out) }]);
    const f = book.chart.get(id);
    setSorted({ name, label: f ? fieldLabel(f) : 'sorted' });
  };

  const meta = (p: ReviewPayee): string => {
    const bits = [
      `${p.count} ${out ? (p.count === 1 ? 'payment' : 'payments') : (p.count === 1 ? 'credit' : 'credits')}`,
      p.count === 1 ? dayLabel(p.last) : aged ? `since ${dayLabel(p.first)}` : `last ${dayLabel(p.last)}`,
    ];
    const trail = trails.get(p.match);
    if (trail?.accounts.length) bits.push(`${accountName(trail.accounts[0])}${trail.accounts.length > 1 ? ` +${trail.accounts.length - 1}` : ''}`);
    if (trail?.channels.length) bits.push(trail.channels.slice(0, 2).map(c => CHANNEL_SHORT[c]).join(' / '));
    return bits.join(' · ');
  };

  const card = (p: ReviewPayee) => (
    <li key={p.match} className="bg-white p-4 rounded-3xl border border-black/[0.02] shadow-soft">
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-premium-charcoal font-semibold text-[15px] truncate" title={p.name}>{p.name}</p>
        <p className="text-premium-charcoal text-[13px] font-semibold tabular-nums shrink-0">{formatAmountCompact(out ? p.out : p.in)} {out ? 'out' : 'in'}</p>
      </div>
      <p className="text-muted-taupe text-[11px] mt-0.5">
        {meta(p)}
        {out && p.in > 0 && <> · {formatAmountCompact(p.in)} came back</>}
      </p>
      <div className="flex flex-wrap gap-2 mt-3" role="group" aria-label={out ? `What were the payments to ${p.name}?` : `What was the money from ${p.name}?`}>
        {[...(out ? GUESS_CHOICES.filter(g => g.id === p.suggestion && !choices.some(c => c.id === g.id)) : []), ...choices].map(choice => {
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
              aria-describedby={suggested ? `suggested-${direction}-${p.match.replace(/\s+/g, '-')}` : undefined}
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
          Other category…
        </button>
      </div>
      {p.suggestion && (choices.some(c => c.id === p.suggestion) || (out && GUESS_CHOICES.some(c => c.id === p.suggestion))) && (
        <p id={`suggested-${direction}-${p.match.replace(/\s+/g, '-')}`} className="mt-2 text-[11px] text-muted-taupe">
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
  // Money in to sort shows only when there is some (and what was just saved, until the next).
  if (!out && empty && !sorted) return null;
  return (
    <div className={className}>
      {title && <h3 className="text-muted-taupe text-[11px] font-bold uppercase tracking-[0.2em] mb-1 pl-1">{title}</h3>}
      {note && <p className="text-muted-taupe text-[12px] mb-3 pl-1">{note}</p>}
      {sorted && (
        <p className="mb-3 px-1 text-[12px] text-muted-taupe" role="status">
          Saved: {out ? 'payments to' : 'money from'} <span className="font-semibold text-premium-charcoal">{sorted.name}</span> {out ? 'are' : 'is'} {sorted.label}. Change it any time in Review's rules.
          {sorted.change && (
            <>
              {' '}
              <button
                type="button"
                onClick={() => { const c = sorted.change!; choose(sorted.name, c.choice, c.asCard); }}
                className="font-semibold text-sage underline underline-offset-2"
              >
                {sorted.change.label}
              </button>
            </>
          )}
        </p>
      )}
      {empty ? (
        <p className="px-1 text-[13px] text-muted-taupe">{out ? 'Nothing left to review.' : 'Nothing else to sort.'}</p>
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
                Up to ₹1,000 to a payee in all, to people and shops Wall-ette can't name. File them under one category at once, or sort any of them.
              </p>
              <div className="flex flex-wrap gap-2 mt-3">
                <button
                  type="button"
                  onClick={() => { tick(); setPicking(SMALL); }}
                  className="inline-flex items-center gap-1.5 rounded-full bg-sage text-white px-4 py-2 text-[12px] font-semibold shadow-soft active:scale-95 transition-transform"
                >
                  <span className="material-symbols-outlined text-[16px]" aria-hidden="true">done_all</span>
                  {small.length === 1 ? 'File it under a category' : `File all ${small.length} under one category`}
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
          title={picking === SMALL ? `What were the ${small.length} small payees?` : out ? `What were the payments to ${picking}?` : `What was the money from ${picking}?`}
          business={business}
          out={out}
          own={ownFields}
          onAddOwn={addOwnField}
          heads={picking === SMALL ? ['spend'] : undefined}
          extra={picking === SMALL ? undefined : { label: 'What the payee was', items: kinds }}
          onPick={id => pickFor(picking, id)}
          onClose={() => setPicking(null)}
        />
      )}
    </div>
  );
};

export default ReviewPayees;
