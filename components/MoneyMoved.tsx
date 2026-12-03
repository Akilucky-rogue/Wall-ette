import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AppScreen, PayeeKind, TransactionType } from '../types';
import { useWallet } from '../context/WalletContext';
import { flowClassifier, matchText, MIN_MATCH, payeeName, suggestPayees } from '../services/spend';
import { checkProgress, matchedPairs, ownAccountsCheck, type MatchedPair } from '../services/reconcile';
import { accountShortLabel, CASH_KEY } from '../services/accounts';
import { prettyMerchant } from '../services/analyticsService';
import { parseDay } from '../utils/dates';
import { takeSection } from '../utils/screenSection';
import ReviewPayees from './ReviewPayees';
import CategoryPicker, { type PickItem } from './CategoryPicker';
import Garden from './ui/Garden';
import { VaultHeader } from './VaultTabs';
import { IS_WEB } from '../utils/platform';
import { useProfiles } from '../context/ProfilesContext';

interface MoneyMovedProps {
  onNavigate: (screen: AppScreen) => void;
}

// Static class strings: dynamic Tailwind names are purged at build time.
const KINDS_PERSONAL: Record<PayeeKind, { label: string; icon: string; cls: string }> = {
  mine:       { label: 'My account',  icon: 'account_balance', cls: 'bg-sage-light text-sage' },
  family:     { label: 'Family',      icon: 'diversity_3',     cls: 'bg-lavender-light text-lavender' },
  investment: { label: 'Investments', icon: 'trending_up',     cls: 'bg-ocean-light text-ocean' },
  loan:       { label: 'Loan or card', icon: 'credit_card',    cls: 'bg-blue-zen-light text-blue-zen' },
  ignore:     { label: 'Not counted', icon: 'visibility_off',  cls: 'bg-gray-100 text-muted-taupe' },
  counts:     { label: 'Counts',      icon: 'payments',        cls: 'bg-rose-light text-rose' },
  salary:     { label: 'My pay',      icon: 'work',            cls: 'bg-sand-light text-sand' },
};

// What a suggestion's buttons set, left to right; the last one keeps it counted.
const SORT_KINDS: PayeeKind[] = ['mine', 'family', 'investment', 'loan'];
const SHORT_PERSONAL: Partial<Record<PayeeKind, string>> = { mine: 'Mine', family: 'Family', investment: 'Invest', loan: 'Loan' };
// A business's (from 1.13.0): its owner instead of "my account".
const KINDS_BUSINESS: Record<PayeeKind, { label: string; icon: string; cls: string }> = {
  ...KINDS_PERSONAL,
  mine: { label: 'The owner', icon: 'person', cls: KINDS_PERSONAL.mine.cls },
};
const SHORT_BUSINESS: Partial<Record<PayeeKind, string>> = { ...SHORT_PERSONAL, mine: 'Owner' };
const RULE_KINDS: PayeeKind[] = ['mine', 'family', 'investment', 'loan', 'ignore', 'counts', 'salary'];

const SHOW_FIRST = 6;
const PAIRS_FIRST = 3;

/**
 * Money moved (from 1.13.0 a view of Vault; Account → Your data until then):
 * which payments were money moved rather than spending or income, sorted by
 * payee. From 1.13.0 it checks payments the way a bank reconciliation does
 * (services/reconcile.ts): how much is checked, what's still to review
 * oldest first, the pairs found on both sides, and transfers to your own
 * accounts whose other side is missing. Back (App.tsx) returns to wherever
 * it was opened from.
 */
const MoneyMoved: React.FC<MoneyMovedProps> = ({ onNavigate }) => {
  // In a business's wallet (from 1.13.0) money to or from "my account" is the owner's: capital or drawings.
  const business = useProfiles().activeProfile?.type === 'business';
  const KIND_INFO = business ? KINDS_BUSINESS : KINDS_PERSONAL;
  const SHORT_LABEL = business ? SHORT_BUSINESS : SHORT_PERSONAL;
  const {
    transactions, ledger, payeeRules, flowOf, savePayeeRule, deletePayeeRule, formatAmountCompact,
    accounts, ownPairs, reversedPairs,
  } = useWallet();
  const [showAll, setShowAll] = useState(false);
  // Money in: any income category, or what the payee was (3 Dec 2026 review).
  // Salary is "My pay", the rule Story's pay and Left to spend read.
  const [pickingIn, setPickingIn] = useState<string | null>(null);
  const inKinds: readonly PickItem[] = [
    { id: 'kind:mine', label: business ? 'The owner' : 'My own account', icon: business ? 'person' : 'account_balance' },
    ...(business ? [] : [{ id: 'kind:family', label: 'Family', icon: 'diversity_3' }]),
    { id: 'kind:investment', label: 'Investment', icon: 'trending_up' },
    { id: 'kind:loan', label: 'Loan or card', icon: 'credit_card' },
    { id: 'kind:ignore', label: 'Not counted', icon: 'block' },
  ];
  const pickIn = (name: string, id: string) => {
    setPickingIn(null);
    if (id.startsWith('kind:')) savePayeeRule(name, id.slice(5) as PayeeKind);
    else if (id === 'Salary') savePayeeRule(name, 'salary');
    else savePayeeRule(name, 'counts', id);
  };
  const [allPairs, setAllPairs] = useState(false);
  const [newMatch, setNewMatch] = useState('');
  const [newKind, setNewKind] = useState<PayeeKind>('family');
  // Pulse's "Sent to family" opens on the Family payees (from 1.8.0).
  const [only, setOnly] = useState<PayeeKind | null>(null);
  const rulesRef = useRef<HTMLElement>(null);
  useLayoutEffect(() => { if (takeSection('family')) setOnly('family'); }, []);
  useEffect(() => { if (only) rulesRef.current?.scrollIntoView({ block: 'start' }); }, [only]);

  // Payees only money comes in from, still counted as income (money out is reviewed above them)
  const incoming = useMemo(() => suggestPayees(transactions, flowOf).filter(s => s.out === 0), [transactions, flowOf]);

  // What each rule covers, and the total left out of spending and income
  const { perRule, movedOut, movedIn } = useMemo(() => {
    const perRule = new Map<string, { count: number; total: number }>();
    let movedOut = 0, movedIn = 0;
    // The ledger: the part of a payment split in Hub that friends owe you is money moved.
    for (const t of ledger) {
      const info = flowOf(t);
      if (info.rule) {
        const e = perRule.get(info.rule.id) ?? { count: 0, total: 0 };
        e.count++; e.total += t.amount;
        perRule.set(info.rule.id, e);
      }
      if (info.flow === 'moved') {
        if (t.type === TransactionType.INCOME) movedIn += t.amount; else movedOut += t.amount;
      }
    }
    return { perRule, movedOut, movedIn };
  }, [ledger, flowOf]);

  // Checking (services/reconcile.ts): progress in rupees, pairs found on both
  // sides, and money between your own accounts that doesn't net to zero.
  const progress = useMemo(() => checkProgress(transactions, flowOf), [transactions, flowOf]);
  const pairs = useMemo(() => matchedPairs(transactions, ownPairs, reversedPairs, flowOf), [transactions, ownPairs, reversedPairs, flowOf]);
  const own = useMemo(() => ownAccountsCheck(transactions, ownPairs, flowOf), [transactions, ownPairs, flowOf]);
  const checkedPct = progress.toReview > 0 ? Math.min(99, Math.floor(progress.share * 100)) : 100;
  const accountName = (key?: string) => {
    const a = key ? accounts[key] : undefined;
    return a ? accountShortLabel(a) : key === CASH_KEY ? 'Cash' : 'Another account';
  };
  const pairTitle = (p: MatchedPair) => p.kind === 'own'
    ? `${accountName(p.out.account)} → ${accountName(p.in.account)}`
    : prettyMerchant(payeeName(p.out.merchant) ?? p.out.merchant ?? 'A payment');
  // "10 Dec", with the year when it isn't this one.
  const shortDay = (day: string) => {
    const d = parseDay(day);
    return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(d.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }) });
  };
  const pairDays = (p: MatchedPair) => {
    const out = p.out.date.slice(0, 10), back = p.in.date.slice(0, 10);
    if (p.kind === 'own') return out === back ? `Out and in ${shortDay(out)}` : `Out ${shortDay(out)} · in ${shortDay(back)}`;
    return out === back ? `Paid and sent back ${shortDay(out)}` : `Paid ${shortDay(out)} · sent back ${shortDay(back)}`;
  };

  // Live preview for the rule being typed
  const preview = useMemo(() => {
    if (matchText(newMatch).length < MIN_MATCH) return null;
    const probe = flowClassifier([{ id: 'preview', match: newMatch, kind: newKind }]);
    let count = 0, total = 0;
    for (const t of transactions) {
      if (probe(t).rule) { count++; total += t.amount; }
    }
    return { count, total };
  }, [newMatch, newKind, transactions]);

  const rules = useMemo(
    () => [...payeeRules]
      .filter(r => !only || r.kind === only)
      .sort((a, b) => RULE_KINDS.indexOf(a.kind) - RULE_KINDS.indexOf(b.kind) || a.match.localeCompare(b.match)),
    [payeeRules, only]
  );

  const addRule = () => {
    if (!preview) return;
    savePayeeRule(newMatch, newKind);
    setNewMatch('');
  };

  // How much of what needs a decision has one, in rupees: under the heading on
  // a phone, at the top of the side column on a computer.
  const checkedCard = progress.checked + progress.toReview > 0 ? (
    <div className="bg-white rounded-2xl px-4 py-3.5 shadow-soft border border-black/[0.02]">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-[11px] uppercase tracking-wider text-muted-taupe font-bold">Checked</span>
        <span className="text-[13px] text-premium-charcoal font-semibold tabular-nums">{checkedPct}%</span>
      </div>
      <div
        className="mt-2 h-2 bg-gray-100 rounded-full overflow-hidden"
        role="progressbar" aria-label="Payments checked" aria-valuemin={0} aria-valuemax={100} aria-valuenow={checkedPct}
      >
        <div className="h-full bg-sage rounded-full" style={{ width: `${checkedPct}%` }} />
      </div>
      <p className="mt-2 text-[12px] text-muted-taupe tabular-nums">
        {formatAmountCompact(progress.checked)} sorted or matched · {progress.toReview > 0
          ? <><span className="font-semibold text-premium-charcoal">{formatAmountCompact(progress.toReview)}</span> to review</>
          : 'nothing to review'}
      </p>
      {(movedOut > 0 || movedIn > 0) && (
        <p className="mt-1 text-[12px] text-muted-taupe tabular-nums">
          Money moved: {formatAmountCompact(movedOut)} out · {formatAmountCompact(movedIn)} in
        </p>
      )}
    </div>
  ) : null;

  const shownIncoming = showAll ? incoming : incoming.slice(0, SHOW_FIRST);
  const dayLabel = (day: string) =>
    parseDay(day).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

  return (
    <div className={`relative flex h-auto min-h-page w-full flex-col max-w-[430px] md:max-w-2xl ${IS_WEB ? 'lg:max-w-6xl' : 'lg:max-w-4xl'} mx-auto overflow-x-hidden pb-32 lg:pb-12 bg-zen-bg`}>
      <Garden />
      <VaultHeader view="review" onNavigate={onNavigate} />
      {/* A computer (lg): what to decide on the left, the tally and your rules beside it. */}
      <div className={`max-w-2xl lg:max-w-none lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)] xl:grid-cols-[minmax(0,1fr)_minmax(0,25rem)] lg:items-start${IS_WEB ? ' lg:px-2' : ''}`}>
      <div className="min-w-0">

      <div className="px-6 pt-6 pb-4">
        <h1 className="text-premium-charcoal font-display font-bold text-[28px] leading-tight mb-3">Review your payments</h1>
        <p className="text-muted-taupe text-[14px] leading-relaxed">
          Say once what a payee is, and every payment to or from it follows: a category, or money that only moved. Money to your own accounts,
          family, investments or a loan isn't spending, and money from them isn't income. Your balance counts everything either way.
        </p>
        {checkedCard && <div className="mt-4 lg:hidden">{checkedCard}</div>}
      </div>


      {/* To review: payments to payees no rule covers yet, oldest first (services/review.ts, reconcile.ts) */}
      <section className="px-6 pb-2">
        <h3 className="text-muted-taupe text-[11px] font-bold uppercase tracking-[0.2em] mb-1 pl-1">To review</h3>
        <p className="text-muted-taupe text-[12px] mb-3 pl-1">
          Oldest first. These payments count as spending until you say what they were; one answer covers every payment to the payee.
        </p>
        <ReviewPayees aged first={4} />
      </section>

      {/* Money in from payees no rule covers yet, with nothing going out to them */}
      {incoming.length > 0 && (
        <section className="px-6 pt-4 pb-2">
          <h3 className="text-muted-taupe text-[11px] font-bold uppercase tracking-[0.2em] mb-1 pl-1">Money in to sort</h3>
          <p className="text-muted-taupe text-[12px] mb-3 pl-1">
            These transfers count as income until you sort them.
          </p>
          <div className="space-y-3">
            {shownIncoming.map(s => (
              <div key={s.match} className="bg-white p-4 rounded-3xl border border-black/[0.02] shadow-soft">
                <p className="text-premium-charcoal font-semibold text-[15px] truncate" title={s.name}>{s.name}</p>
                <p className="text-muted-taupe text-[11px] mt-0.5">
                  {formatAmountCompact(s.in)} in · {s.count} {s.count === 1 ? 'payment' : 'payments'} · last {dayLabel(s.last)}
                </p>
                <div className="grid grid-cols-5 gap-1.5 mt-3">
                  {SORT_KINDS.map(kind => (
                    <button
                      key={kind}
                      onClick={() => savePayeeRule(s.name, kind)}
                      className={`${KIND_INFO[kind].cls} py-2 rounded-xl text-[11px] font-bold active:scale-95 transition-transform`}
                    >
                      {SHORT_LABEL[kind]}
                    </button>
                  ))}
                  <button
                    onClick={() => savePayeeRule(s.name, 'counts')}
                    className="bg-gray-50 text-premium-charcoal border border-premium-charcoal/[0.08] py-2 rounded-xl text-[11px] font-bold active:scale-95 transition-transform"
                    title="Keep counting these as income"
                  >
                    Income
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => setPickingIn(s.name)}
                  className="mt-2 w-full inline-flex items-center justify-center gap-1.5 rounded-xl py-2 text-[12px] font-semibold border border-dashed border-sage/50 text-sage hover:bg-sage-light/40 active:scale-[0.98] transition-transform"
                >
                  <span className="material-symbols-outlined text-[16px]" aria-hidden="true">category</span>
                  Choose a category
                </button>
              </div>
            ))}
          </div>
          {incoming.length > SHOW_FIRST && (
            <button
              onClick={() => setShowAll(v => !v)}
              className="w-full mt-3 text-[11px] font-semibold text-sage uppercase tracking-wider py-2"
            >
              {showAll ? 'Show fewer' : `Show ${incoming.length - SHOW_FIRST} more`}
            </button>
          )}
        </section>
      )}

      </div>

      {/* The side column on a computer; below the list on a phone. */}
      <div className="min-w-0 lg:pt-6">
      {checkedCard && <div className="hidden lg:block px-6">{checkedCard}</div>}

      {/* Between your own accounts: out and in should net to zero; what doesn't, and why */}
      {own.unmatched.length > 0 && (
        <section className="px-6 pt-6">
          <h3 className="text-muted-taupe text-[11px] font-bold uppercase tracking-[0.2em] mb-3 pl-1">Between your accounts</h3>
          <div className="bg-white p-4 rounded-3xl border border-black/[0.02] shadow-soft">
            <div className="flex items-start gap-3">
              <div className="bg-sand-light text-sand-ink p-2 rounded-2xl shrink-0">
                <span className="material-symbols-outlined text-[20px]" aria-hidden="true">link_off</span>
              </div>
              <p className="text-[13px] text-premium-charcoal leading-snug">
                {own.unmatchedOut > 0 && <><b className="tabular-nums">{formatAmountCompact(own.unmatchedOut)}</b> went to your own accounts</>}
                {own.unmatchedOut > 0 && own.unmatchedIn > 0 && ' and '}
                {own.unmatchedIn > 0 && <><b className="tabular-nums">{formatAmountCompact(own.unmatchedIn)}</b> came from them</>}
                {' '}with no other side in Wall·ette, so money between your accounts doesn't add up to zero. Import the other account's statement to match them.
              </p>
            </div>
            <ul className="mt-3 divide-y divide-premium-charcoal/[0.06]">
              {own.unmatched.slice(0, 5).map(u => (
                <li key={u.name} className="flex items-baseline justify-between gap-3 py-2">
                  <span className="min-w-0">
                    <span className="block text-[13px] font-semibold text-premium-charcoal truncate" title={u.name}>{u.name}</span>
                    <span className="block text-[11px] text-muted-taupe">{u.count} {u.count === 1 ? 'payment' : 'payments'} · last {shortDay(u.last)}</span>
                  </span>
                  <span className="text-[12px] text-muted-taupe tabular-nums shrink-0">
                    {[u.out > 0 ? `${formatAmountCompact(u.out)} out` : '', u.in > 0 ? `${formatAmountCompact(u.in)} in` : ''].filter(Boolean).join(' · ')}
                  </span>
                </li>
              ))}
            </ul>
            {own.unmatched.length > 5 && (
              <p className="text-[11px] text-muted-taupe mt-1">And {own.unmatched.length - 5} more payees.</p>
            )}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 mt-3">
              <button
                onClick={() => onNavigate(AppScreen.IMPORT)}
                className="inline-flex items-center gap-1.5 rounded-full bg-sage text-white px-4 py-2 text-[12px] font-semibold active:scale-95 transition-transform"
              >
                <span className="material-symbols-outlined text-[16px]" aria-hidden="true">upload_file</span>
                Import a statement
              </button>
              {own.matched > 0 && (
                <span className="text-[11px] text-muted-taupe tabular-nums">{formatAmountCompact(own.matched)} already matched on both sides</span>
              )}
            </div>
          </div>
        </section>
      )}

      {/* Matched: moves found on both sides, so they cancel out */}
      {pairs.length > 0 && (
        <section className="px-6 pt-6">
          <div className="flex items-baseline justify-between gap-3 mb-1 pl-1">
            <h3 className="text-muted-taupe text-[11px] font-bold uppercase tracking-[0.2em]">Matched</h3>
            <span className="text-[11px] text-muted-taupe tabular-nums">{pairs.length} {pairs.length === 1 ? 'pair' : 'pairs'}</span>
          </div>
          <p className="text-muted-taupe text-[12px] mb-3 pl-1">
            Found on both sides, so they cancel out: transfers between two of your accounts, and payments the bank sent back.
          </p>
          <ul className="bg-white rounded-3xl border border-black/[0.02] shadow-soft divide-y divide-premium-charcoal/[0.06]">
            {(allPairs ? pairs : pairs.slice(0, PAIRS_FIRST)).map(p => (
              <li key={`${p.out.id}-${p.in.id}`} className="flex items-start gap-3 p-4">
                <div className={`${p.kind === 'own' ? 'bg-sage-light text-sage' : 'bg-gray-100 text-muted-taupe'} p-2 rounded-2xl shrink-0`}>
                  <span className="material-symbols-outlined text-[20px]" aria-hidden="true">{p.kind === 'own' ? 'sync_alt' : 'undo'}</span>
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-3">
                    <p className="text-premium-charcoal font-semibold text-[14px] truncate" title={pairTitle(p)}>{pairTitle(p)}</p>
                    <p className="text-premium-charcoal text-[13px] font-semibold tabular-nums shrink-0">{formatAmountCompact(p.out.amount)}</p>
                  </div>
                  <p className="text-muted-taupe text-[11px] mt-0.5">
                    {pairDays(p)}
                    {p.reference && <> · ref <span className="tabular-nums">{p.reference}</span></>}
                  </p>
                </div>
              </li>
            ))}
          </ul>
          {pairs.length > PAIRS_FIRST && (
            <button
              onClick={() => setAllPairs(v => !v)}
              className="w-full mt-3 text-[11px] font-semibold text-sage uppercase tracking-wider py-2"
            >
              {allPairs ? 'Show fewer' : `Show all ${pairs.length}`}
            </button>
          )}
        </section>
      )}

      {/* Your rules (or one kind's, opened from Pulse) */}
      <section ref={rulesRef} className="px-6 pt-6 scroll-mt-24">
        <div className="flex items-baseline justify-between gap-3 mb-3 pl-1">
          <h3 className="text-muted-taupe text-[11px] font-bold uppercase tracking-[0.2em]">{only ? `${KIND_INFO[only].label} payees` : 'Your rules'}</h3>
          {only && (
            <button onClick={() => setOnly(null)} className="text-[11px] text-sage font-semibold hover:underline">All rules</button>
          )}
        </div>
        {only === 'family' && (
          <p className="text-muted-taupe text-[12px] mb-3 pl-1">
            Money sent to these payees is money moved: Pulse shows it as Sent to family, out of your spending.
          </p>
        )}
        {rules.length === 0 ? (
          <p className="text-muted-taupe text-[13px] italic pl-1">
            {only === 'family'
              ? 'No Family payees yet. Sort a payee above as Family, or add a name below.'
              : 'No rules yet. Sort a payee above, or add a word that appears in its payments below.'}
          </p>
        ) : (
          <div className="bg-white rounded-3xl border border-black/[0.02] shadow-soft divide-y divide-premium-charcoal/[0.06]">
            {rules.map(rule => {
              const info = KIND_INFO[rule.kind];
              const stats = perRule.get(rule.id);
              return (
                <div key={rule.id} className="flex items-center gap-3 p-4">
                  <div className={`${info.cls} p-2 rounded-2xl shrink-0`}>
                    <span className="material-symbols-outlined text-[20px]">{info.icon}</span>
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-premium-charcoal font-semibold text-[14px] truncate" title={rule.match}>{rule.match}</p>
                    <p className="text-muted-taupe text-[10px]">
                      {rule.kind === 'counts' && rule.category && <>Shown as {rule.category} · </>}
                      {stats ? `${stats.count} ${stats.count === 1 ? 'payment' : 'payments'} · ${formatAmountCompact(stats.total)}` : 'No payments match yet'}
                    </p>
                  </div>
                  <select
                    value={rule.kind}
                    onChange={e => savePayeeRule(rule.match, e.target.value as PayeeKind, e.target.value === 'counts' ? rule.category : undefined)}
                    className="text-[11px] font-semibold text-premium-charcoal bg-gray-50 border border-premium-charcoal/[0.08] rounded-lg px-2 py-1.5"
                    aria-label={`How payments matching ${rule.match} count`}
                  >
                    {RULE_KINDS.map(k => <option key={k} value={k}>{KIND_INFO[k].label}</option>)}
                  </select>
                  <button
                    onClick={() => deletePayeeRule(rule.id)}
                    className="text-muted-taupe hover:text-rose p-1"
                    aria-label={`Delete the rule for ${rule.match}`}
                  >
                    <span className="material-symbols-outlined text-[18px]">close</span>
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Add a rule by hand */}
      <section className="px-6 pt-6">
        <h3 className="text-muted-taupe text-[11px] font-bold uppercase tracking-[0.2em] mb-3 pl-1">Add a rule</h3>
        <div className="bg-white p-4 rounded-3xl border border-black/[0.02] shadow-soft space-y-3">
          <input
            type="text"
            value={newMatch}
            onChange={e => setNewMatch(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter') addRule(); }}
            placeholder="A name or word in the payee, e.g. ravi"
            className="w-full px-4 py-2.5 rounded-xl border border-sage-border focus:outline-none focus:ring-2 focus:ring-sage text-premium-charcoal text-[14px] bg-white"
            aria-label="Name or word to match"
          />
          <div className="flex gap-2">
            <select
              value={newKind}
              onChange={e => setNewKind(e.target.value as PayeeKind)}
              className="flex-1 text-[13px] font-semibold text-premium-charcoal bg-gray-50 border border-premium-charcoal/[0.08] rounded-xl px-3 py-2.5"
              aria-label="How matching payments count"
            >
              {RULE_KINDS.map(k => <option key={k} value={k}>{KIND_INFO[k].label}</option>)}
            </select>
            <button
              onClick={addRule}
              disabled={!preview}
              className="bg-sage text-white px-5 rounded-xl text-[13px] font-bold disabled:opacity-40 active:scale-95 transition-transform"
            >
              Add
            </button>
          </div>
          <p className="text-[11px] text-muted-taupe min-h-[16px]">
            {preview
              ? preview.count > 0
                ? `Matches ${preview.count} ${preview.count === 1 ? 'payment' : 'payments'} · ${formatAmountCompact(preview.total)}`
                : 'Matches nothing yet; it will apply to future imports.'
              : 'Whole words only, so "dad" won\'t match "Dadar".'}
          </p>
        </div>
      </section>
      </div>
      </div>
      {pickingIn && (
        <CategoryPicker
          title={`What was the money from ${pickingIn}?`}
          business={business}
          heads={['income', 'transfer']}
          start="income"
          items={{ transfer: inKinds }}
          onPick={id => pickIn(pickingIn, id)}
          onClose={() => setPickingIn(null)}
        />
      )}
    </div>
  );
};

export default MoneyMoved;
