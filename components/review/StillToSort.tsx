import React from 'react';
import { sortedPercent, type ReviewQueue } from '../../services/ledger/reviewQueue';
import { parseDay } from '../../utils/dates';

/**
 * The top of Review (the owner's design, 1.15.0): what's still to sort, in
 * rupees (unsorted money, and money waiting in Clearing for a document),
 * how much of the newest month is sorted, and that reports stay Provisional
 * until it's all sorted. Unsorted entries that name no payee have no card
 * to answer them on, so they're a tap away in Entries.
 */
const StillToSort: React.FC<{
  queue: ReviewQueue;
  formatWhole: (n: number) => string;
  onOpenUnnamed: () => void;
}> = ({ queue: q, formatWhole, onOpenUnnamed }) => {
  const pct = sortedPercent(q.sortedShare);
  const monthName = parseDay(`${q.month}-01`).toLocaleDateString('en-GB', { month: 'long' });
  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  const sides = [
    q.outCount > 0 ? `${plural(q.outCount, 'payment', 'payments')} out (${formatWhole(q.outAmount)})` : '',
    q.inCount > 0 ? `${plural(q.inCount, 'credit', 'credits')} in (${formatWhole(q.inAmount)})` : '',
  ].filter(Boolean).join(' · ');
  const left = q.stillToSort > 0;

  return (
    <div className="bg-white rounded-2xl px-4 py-3.5 shadow-soft border border-black/[0.02]">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-[11px] uppercase tracking-wider text-muted-taupe font-bold">Still to sort</span>
        <span className="text-[13px] text-premium-charcoal font-semibold tabular-nums">{pct}%</span>
      </div>
      <p className="mt-1 text-premium-charcoal font-display font-bold text-[26px] leading-tight tabular-nums">{formatWhole(q.stillToSort)}</p>
      {sides && <p className="mt-0.5 text-[12px] text-muted-taupe tabular-nums">{sides}</p>}
      <div
        className="mt-2.5 h-2 bg-gray-100 rounded-full overflow-hidden"
        role="progressbar" aria-label={`${monthName} sorted`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}
      >
        <div className="h-full bg-sage rounded-full" style={{ width: `${pct}%` }} />
      </div>
      <p className="mt-2 text-[12px] text-muted-taupe leading-snug">
        {!left
          ? 'Everything is sorted: every entry has its category, and nothing is waiting for a document.'
          : pct === 100
            ? `All of ${monthName} is sorted; earlier months aren't yet. Their reports stay Provisional until this reaches zero.`
            : `${pct}% of ${monthName} sorted. Reports stay Provisional until this reaches zero.`}
      </p>
      {q.nameless.count > 0 && (
        <p className="mt-2 text-[12px] text-muted-taupe leading-snug">
          {plural(q.nameless.count, 'entry names', 'entries name')} no payee ({formatWhole(q.nameless.amount)}), so {q.nameless.count === 1 ? 'it has' : 'they have'} no card here.{' '}
          <button type="button" onClick={onOpenUnnamed} className="font-semibold text-sage underline underline-offset-2">
            Sort {q.nameless.count === 1 ? 'it' : 'them'} in Entries
          </button>
        </p>
      )}
    </div>
  );
};

export default StillToSort;
