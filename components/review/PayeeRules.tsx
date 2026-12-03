import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { PayeeKind, PayeeRule } from '../../types';
import { useWallet } from '../../context/WalletContext';
import { useProfiles } from '../../context/ProfilesContext';
import { BUSINESS_REVIEW_CHOICES, REVIEW_CHOICES, ruleOfChoice, type RuleSave } from '../../services/review';
import { ruleForField } from '../../services/ledger/legacy';
import { fieldLabel } from '../../services/ledger/fields';
import { newRuleReach, ruleLabel, ruleReach, type RuleReach } from '../../services/ledger/rules';
import { matchText, MIN_MATCH } from '../../services/spend';
import { fieldIcon } from '../../utils/categoryIcon';
import { tick } from '../../utils/haptics';
import CategoryPicker, { type PickItem } from '../home/CategoryPicker';

// Static class strings: dynamic Tailwind names are purged at build time.
const KIND_ICON: Readonly<Record<PayeeKind, string>> = {
  mine: 'account_balance', family: 'diversity_3', investment: 'trending_up', loan: 'credit_card', ignore: 'visibility_off', counts: 'category', salary: 'work',
};
const KIND_TINT: Readonly<Record<PayeeKind, string>> = {
  mine: 'bg-sage-light text-sage', family: 'bg-lavender-light text-lavender', investment: 'bg-ocean-light text-ocean', loan: 'bg-blue-zen-light text-blue-zen',
  ignore: 'bg-gray-100 text-muted-taupe', counts: 'bg-rose-light text-rose', salary: 'bg-sand-light text-sand',
};
const KIND_ORDER: readonly PayeeKind[] = ['mine', 'family', 'investment', 'loan', 'ignore', 'counts', 'salary'];
const KIND_NAME: Readonly<Partial<Record<PayeeKind, string>>> = { family: 'Family', mine: 'My account', investment: 'Investment', loan: 'Loan or card' };

/** A change waiting for a yes, with what it moves: a rule changed, added or deleted. */
type Pending =
  | { mode: 'change'; rule: PayeeRule; save: RuleSave; to: string; reach: RuleReach }
  | { mode: 'add'; save: RuleSave; to: string; reach: RuleReach }
  | { mode: 'delete'; rule: PayeeRule; reach: RuleReach };

/**
 * Your rules (the owner's design, 1.15.0): every payee rule with its
 * category or type and the entries it books, behind one row with their
 * count. Changing, adding or deleting one first says how many past entries
 * it would move (services/ledger/rules.ts), and moves them only on a yes.
 * Opened from Pulse's "Sent to family", it shows the Family payees.
 */
const PayeeRules: React.FC<{ only: PayeeKind | null; onShowAll: () => void }> = ({ only, onShowAll }) => {
  const {
    payeeRules, savePayeeRules, deletePayeeRule, transactions, bookingOf, book, formatAmountCompact, ownFields, addOwnField,
  } = useWallet();
  const business = useProfiles().activeProfile?.type === 'business';
  const choices = business ? BUSINESS_REVIEW_CHOICES : REVIEW_CHOICES;
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [picking, setPicking] = useState<{ rule?: PayeeRule; words: string; out: boolean } | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [words, setWords] = useState('');
  const [done, setDone] = useState<string | null>(null);
  const top = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!only) return;
    setOpen(true);
    top.current?.scrollIntoView({ block: 'start' });
  }, [only]);

  const reach = useMemo(() => ruleReach(transactions, bookingOf), [transactions, bookingOf]);
  const rules = useMemo(
    () => [...payeeRules]
      .filter(r => !only || r.kind === only)
      .sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) || a.match.localeCompare(b.match)),
    [payeeRules, only],
  );
  const preview = useMemo(
    () => (matchText(words).length >= MIN_MATCH ? newRuleReach(words, payeeRules, transactions, bookingOf) : null),
    [words, payeeRules, transactions, bookingOf],
  );

  const labelOf = (r: PayeeRule) => ruleLabel(r, book.chart, business);
  const iconOf = (r: PayeeRule) => {
    const f = (r.kind === 'counts' || r.kind === 'investment') && (r.out ?? r.in) ? book.chart.get((r.out ?? r.in)!) : undefined;
    return f ? fieldIcon(f) : KIND_ICON[r.kind];
  };
  const entries = (n: number) => `${n} past ${n === 1 ? 'entry' : 'entries'}`;
  const kinds: readonly PickItem[] = [
    ...choices.filter(c => c.id === 'mine' || c.id === 'family' || c.id === 'investment' || c.id === 'loan')
      .map(c => ({ id: `kind:${c.id}`, label: c.label, icon: c.icon })),
    { id: 'kind:ignore', label: 'Not counted (paid for someone, paid back)', icon: 'visibility_off' },
  ];

  // What a pick in the picker saves, in words.
  const answerFor = (id: string, match: string, out: boolean): { save: RuleSave; to: string } | null => {
    if (id === 'kind:ignore') return { save: { match, kind: 'ignore' }, to: 'Not counted' };
    const choice = choices.find(c => `kind:${c.id}` === id);
    if (choice) {
      const save = ruleOfChoice(choice, match);
      return { save, to: ruleLabel({ id: '', ...save }, book.chart, business) };
    }
    const f = book.chart.get(id);
    return f ? { save: { match, ...ruleForField(id, out) }, to: fieldLabel(f) } : null;
  };
  const picked = (id: string) => {
    const p = picking;
    setPicking(null);
    if (!p) return;
    const a = answerFor(id, p.rule?.match ?? p.words, p.out);
    if (!a) return;
    if (p.rule) setPending({ mode: 'change', rule: p.rule, ...a, reach: reach.get(p.rule.id) ?? { count: 0, total: 0, out: false } });
    else setPending({ mode: 'add', ...a, reach: preview ?? { count: 0, total: 0, out: false } });
  };
  const confirm = () => {
    const p = pending;
    if (!p) return;
    tick();
    if (p.mode === 'delete') {
      deletePayeeRule(p.rule.id);
      setDone(`The rule for ${p.rule.match} is deleted.`);
    } else {
      savePayeeRules([p.save]);
      setDone(p.mode === 'add' ? `Added: ${p.save.match} is ${p.to}.` : `${p.rule.match} is now ${p.to}.`);
      if (p.mode === 'add') setWords('');
    }
    setPending(null);
    setEditing(null);
  };

  // What a change would move, and the yes or no.
  const confirmPanel = (p: Pending) => {
    const n = p.reach.count;
    const text = p.mode === 'delete'
      ? n > 0
        ? `${entries(n)} (${formatAmountCompact(p.reach.total)}) stop being ${labelOf(p.rule)}: they go back to what the statement said, or to Review.`
        : 'No past entries follow it.'
      : p.mode === 'change'
        ? n > 0
          ? `Moves ${entries(n)} (${formatAmountCompact(p.reach.total)}) from ${labelOf(p.rule)} to ${p.to}.`
          : `No past entries move; future ones will be ${p.to}.`
        : n > 0
          ? `Books ${entries(n)} (${formatAmountCompact(p.reach.total)}) as ${p.to}, and every future one.`
          : `Matches nothing yet; future entries will be ${p.to}.`;
    return (
      <div className="rounded-2xl bg-zen-bg p-3 mt-2" role="status">
        <p className="text-[12px] text-premium-charcoal leading-snug">{text}</p>
        <div className="flex flex-wrap gap-2 mt-2.5">
          <button
            type="button"
            onClick={confirm}
            className={`inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-[12px] font-semibold text-white active:scale-95 transition-transform ${p.mode === 'delete' ? 'bg-rose' : 'bg-sage'}`}
          >
            {p.mode === 'delete' ? 'Delete the rule' : p.mode === 'add' ? 'Add the rule' : n > 0 ? 'Move them' : 'Change it'}
          </button>
          <button
            type="button"
            onClick={() => setPending(null)}
            className="inline-flex items-center rounded-full bg-white border border-premium-charcoal/[0.08] text-premium-charcoal px-4 py-2 text-[12px] font-semibold active:scale-95 transition-transform"
          >
            Cancel
          </button>
        </div>
      </div>
    );
  };

  return (
    <section ref={top} className="px-6 pt-6 scroll-mt-24" aria-labelledby="your-rules">
      <button
        type="button"
        onClick={() => setOpen(v => !v)}
        aria-expanded={open}
        className="w-full bg-white p-4 rounded-3xl border border-black/[0.02] shadow-soft text-left flex items-center gap-3"
      >
        <div className="min-w-0 flex-1">
          <h3 id="your-rules" className="text-premium-charcoal font-semibold text-[15px]">
            {only ? `${KIND_NAME[only] ?? 'These'} payees` : 'Your rules'} · <span className="tabular-nums">{rules.length}</span>
          </h3>
          <p className="text-muted-taupe text-[12px] mt-0.5 leading-snug">
            {only === 'family'
              ? 'Money sent to these payees is Family Support: Pulse shows it as Sent to family.'
              : 'Payee rules with their category or type. Edit a rule to see how many past entries would move.'}
          </p>
        </div>
        <span className="material-symbols-outlined text-muted-taupe text-[22px] shrink-0" aria-hidden="true">{open ? 'expand_less' : 'expand_more'}</span>
      </button>

      {open && (
        <div className="mt-3">
          {only && (
            <button type="button" onClick={onShowAll} className="mb-3 pl-1 text-[12px] text-sage font-semibold hover:underline">Show all rules</button>
          )}
          {done && <p className="mb-3 px-1 text-[12px] text-muted-taupe" role="status">Saved: {done}</p>}
          {rules.length === 0 ? (
            <p className="text-muted-taupe text-[13px] italic pl-1">
              {only === 'family' ? 'No Family payees yet. Sort a payee above as Family, or add a name below.' : 'No rules yet. Sort a payee above, or add a word that appears in its payments below.'}
            </p>
          ) : (
            <ul className="bg-white rounded-3xl border border-black/[0.02] shadow-soft divide-y divide-premium-charcoal/[0.06]">
              {rules.map(rule => {
                const r = reach.get(rule.id);
                const editingThis = editing === rule.id;
                return (
                  <li key={rule.id}>
                    <button
                      type="button"
                      onClick={() => { setEditing(editingThis ? null : rule.id); setPending(null); }}
                      aria-expanded={editingThis}
                      className="w-full flex items-center gap-3 p-4 text-left"
                    >
                      <div className={`${KIND_TINT[rule.kind]} p-2 rounded-2xl shrink-0`}>
                        <span className="material-symbols-outlined text-[20px]" aria-hidden="true">{iconOf(rule)}</span>
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-premium-charcoal font-semibold text-[14px] truncate" title={rule.match}>{rule.match}</p>
                        <p className="text-muted-taupe text-[11px] truncate">
                          {labelOf(rule)} · {r ? `${r.count} ${r.count === 1 ? 'entry' : 'entries'} · ${formatAmountCompact(r.total)}` : 'no entries yet'}
                        </p>
                      </div>
                      <span className="material-symbols-outlined text-muted-taupe text-[18px] shrink-0" aria-hidden="true">{editingThis ? 'expand_less' : 'edit'}</span>
                    </button>
                    {editingThis && (
                      <div className="px-4 pb-4 -mt-1">
                        {pending && pending.mode !== 'add' && pending.rule.id === rule.id ? confirmPanel(pending) : (
                          <div className="flex flex-wrap gap-2">
                            <button
                              type="button"
                              onClick={() => { tick(); setPicking({ rule, words: rule.match, out: r ? r.out : rule.in === undefined }); }}
                              className="inline-flex items-center gap-1.5 rounded-full bg-sage text-white px-4 py-2 text-[12px] font-semibold active:scale-95 transition-transform"
                            >
                              <span className="material-symbols-outlined text-[16px]" aria-hidden="true">category</span>
                              Change what it is
                            </button>
                            <button
                              type="button"
                              onClick={() => setPending({ mode: 'delete', rule, reach: r ?? { count: 0, total: 0, out: false } })}
                              className="inline-flex items-center gap-1.5 rounded-full bg-white border border-premium-charcoal/[0.08] text-premium-charcoal px-4 py-2 text-[12px] font-semibold active:scale-95 transition-transform"
                            >
                              <span className="material-symbols-outlined text-[16px]" aria-hidden="true">delete</span>
                              Delete the rule
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}

          {/* Add a rule by hand: words in the payee, then what it is. */}
          <div className="bg-white p-4 rounded-3xl border border-black/[0.02] shadow-soft mt-3 space-y-3">
            <label htmlFor="new-rule-words" className="block text-premium-charcoal font-semibold text-[14px]">Add a rule</label>
            <input
              id="new-rule-words"
              type="text"
              value={words}
              onChange={e => { setWords(e.target.value); if (pending?.mode === 'add') setPending(null); }}
              placeholder="A name or word in the payee, e.g. ravi"
              className="w-full px-4 py-2.5 rounded-xl border border-sage-border focus:outline-none focus:ring-2 focus:ring-sage text-premium-charcoal text-[14px] bg-white"
            />
            <p className="text-[11px] text-muted-taupe min-h-[16px]">
              {preview
                ? preview.count > 0
                  ? `Matches ${entries(preview.count)} · ${formatAmountCompact(preview.total)}`
                  : 'Matches nothing yet; it will apply to future imports.'
                : 'Whole words only, so "dad" won\'t match "Dadar".'}
            </p>
            {pending?.mode === 'add' ? confirmPanel(pending) : (
              <button
                type="button"
                disabled={!preview}
                onClick={() => { tick(); setPicking({ words: words.trim(), out: preview ? preview.out || preview.count === 0 : true }); }}
                className="inline-flex items-center gap-1.5 rounded-full bg-sage text-white px-4 py-2 text-[12px] font-semibold disabled:opacity-40 active:scale-95 transition-transform"
              >
                <span className="material-symbols-outlined text-[16px]" aria-hidden="true">category</span>
                Choose what it is
              </button>
            )}
          </div>
        </div>
      )}

      {picking && (
        <CategoryPicker
          title={picking.rule ? `What is ${picking.rule.match}?` : `What is ${picking.words}?`}
          value={picking.rule ? (picking.out ? picking.rule.out : picking.rule.in) : undefined}
          business={business}
          out={picking.out}
          own={ownFields}
          onAddOwn={addOwnField}
          extra={{ label: 'What the payee is', items: kinds }}
          onPick={picked}
          onClose={() => setPicking(null)}
        />
      )}
    </section>
  );
};

export default PayeeRules;
