import React, { useMemo, useState } from 'react';
import { useWallet } from '../../context/WalletContext';
import { matchedPairs, type MatchedPair } from '../../services/reconcile';
import { accountShortLabel, CASH_KEY } from '../../services/accounts';
import { payeeName } from '../../services/spend';
import { prettyMerchant } from '../../services/analyticsService';
import { parseDay } from '../../utils/dates';
import { tick } from '../../utils/haptics';

const PAIRS_FIRST = 3;

/**
 * Matched automatically (the owner's design, 1.15.0): moves found on both
 * sides, so they cancel out: transfers between two of your accounts, and
 * payments the bank sent back. How many the month had, then each pair,
 * newest first; tapping one offers to undo the match, and its two sides are
 * then booked on their own (and never paired again).
 */
const MatchedPairs: React.FC<{ month: string }> = ({ month }) => {
  const { transactions, ownPairs, reversedPairs, flowOf, accounts, formatAmountCompact, refusePair } = useWallet();
  const [all, setAll] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [undone, setUndone] = useState<string | null>(null);
  const pairs = useMemo(() => matchedPairs(transactions, ownPairs, reversedPairs, flowOf), [transactions, ownPairs, reversedPairs, flowOf]);
  const inMonth = pairs.filter(p => p.out.date.slice(0, 7) === month || p.in.date.slice(0, 7) === month);
  const own = inMonth.filter(p => p.kind === 'own').length;
  const back = inMonth.length - own;
  if (pairs.length === 0 && !undone) return null;

  const thisYear = new Date().getFullYear();
  const shortDay = (day: string) => {
    const d = parseDay(day);
    return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(d.getFullYear() === thisYear ? {} : { year: 'numeric' }) });
  };
  const accountName = (key?: string) => {
    const a = key ? accounts[key] : undefined;
    return a ? accountShortLabel(a) : key === CASH_KEY ? 'Cash' : 'Another account';
  };
  const title = (p: MatchedPair) => p.kind === 'own'
    ? `${accountName(p.out.account)} → ${accountName(p.in.account)}`
    : prettyMerchant(payeeName(p.out.merchant) ?? p.out.merchant ?? 'A payment');
  const days = (p: MatchedPair) => {
    const out = p.out.date.slice(0, 10), inn = p.in.date.slice(0, 10);
    if (p.kind === 'own') return out === inn ? `Out and in ${shortDay(out)}` : `Out ${shortDay(out)} · in ${shortDay(inn)}`;
    return out === inn ? `Paid and sent back ${shortDay(out)}` : `Paid ${shortDay(out)} · sent back ${shortDay(inn)}`;
  };
  const keyOf = (p: MatchedPair) => `${p.out.id}-${p.in.id}`;
  const undo = (p: MatchedPair) => {
    tick();
    refusePair(p.out.id);
    refusePair(p.in.id);
    setOpen(null);
    setUndone(title(p));
  };
  const monthName = parseDay(`${month}-01`).toLocaleDateString('en-GB', { month: 'long' });
  const counted = [
    own > 0 ? `${own} ${own === 1 ? 'transfer pair' : 'transfer pairs'}` : '',
    back > 0 ? `${back} ${back === 1 ? 'reversal' : 'reversals'}` : '',
  ].filter(Boolean).join(' and ');

  return (
    <section className="px-6 pt-6" aria-labelledby="matched-pairs">
      <div className="flex items-baseline justify-between gap-3 mb-1 pl-1">
        <h3 id="matched-pairs" className="text-muted-taupe text-[11px] font-bold uppercase tracking-[0.2em]">Matched automatically</h3>
        <span className="text-[11px] text-muted-taupe tabular-nums">{pairs.length} {pairs.length === 1 ? 'pair' : 'pairs'}</span>
      </div>
      <p className="text-muted-taupe text-[12px] mb-3 pl-1">
        {counted ? `${counted} in ${monthName}` : `None in ${monthName}`}, found on both sides by amount, date and reference, so they cancel out. Tap one to undo it.
      </p>
      {undone && (
        <p className="mb-3 px-1 text-[12px] text-muted-taupe" role="status">
          Undone: <span className="font-semibold text-premium-charcoal">{undone}</span>. Its two sides now count on their own; sort them in Review if they need it.
        </p>
      )}
      {pairs.length > 0 && (
        <ul className="bg-white rounded-3xl border border-black/[0.02] shadow-soft divide-y divide-premium-charcoal/[0.06]">
          {(all ? pairs : pairs.slice(0, PAIRS_FIRST)).map(p => {
            const key = keyOf(p);
            const expanded = open === key;
            return (
              <li key={key}>
                <button
                  type="button"
                  onClick={() => setOpen(expanded ? null : key)}
                  aria-expanded={expanded}
                  className="w-full flex items-start gap-3 p-4 text-left"
                >
                  <div className={`${p.kind === 'own' ? 'bg-sage-light text-sage' : 'bg-gray-100 text-muted-taupe'} p-2 rounded-2xl shrink-0`}>
                    <span className="material-symbols-outlined text-[20px]" aria-hidden="true">{p.kind === 'own' ? 'sync_alt' : 'undo'}</span>
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-3">
                      <p className="text-premium-charcoal font-semibold text-[14px] truncate" title={title(p)}>{title(p)}</p>
                      <p className="text-premium-charcoal text-[13px] font-semibold tabular-nums shrink-0">{formatAmountCompact(p.out.amount)}</p>
                    </div>
                    <p className="text-muted-taupe text-[11px] mt-0.5">
                      {days(p)}
                      {p.reference && <> · ref <span className="tabular-nums">{p.reference}</span></>}
                    </p>
                  </div>
                </button>
                {expanded && (
                  <div className="px-4 pb-4 -mt-1 flex flex-wrap items-center gap-x-3 gap-y-2">
                    <p className="text-[12px] text-muted-taupe flex-1 min-w-[12rem]">
                      {p.kind === 'own' ? 'Not a transfer between your accounts?' : 'Not a payment and its reversal?'}
                    </p>
                    <button
                      type="button"
                      onClick={() => undo(p)}
                      className="inline-flex items-center gap-1.5 rounded-full bg-white border border-premium-charcoal/[0.08] text-premium-charcoal px-4 py-2 text-[12px] font-semibold active:scale-95 transition-transform"
                    >
                      <span className="material-symbols-outlined text-[16px]" aria-hidden="true">link_off</span>
                      Undo this match
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {pairs.length > PAIRS_FIRST && (
        <button onClick={() => setAll(v => !v)} className="w-full mt-3 text-[11px] font-semibold text-sage uppercase tracking-wider py-2">
          {all ? 'Show fewer' : `Show all ${pairs.length}`}
        </button>
      )}
    </section>
  );
};

export default MatchedPairs;
