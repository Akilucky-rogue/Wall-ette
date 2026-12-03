import React, { useMemo, useState } from 'react';
import { TransactionType } from '../../types';
import { useWallet } from '../../context/WalletContext';
import { localDay } from '../../utils/dates';
import { cashFlow, insidePairs, monthsPeriod } from '../../services/cashflow';
import { onCard } from '../../services/accounts';

interface BalanceTrendProps {
  /** Any day in the last month shown; the chart covers it and the 11 before. */
  endMonth: Date;
  className?: string;
}

/**
 * The balance at the end of each of 12 months, as a line; tap a month for
 * its inflow and outflow (Flow's Story), as Home's All accounts card counts
 * them (from 1.13.0, services/cashflow.ts): every entry, money moved
 * included, except what only moved inside the wallet (between your
 * accounts, to and from Cash, sent back by the bank), so each month's end is
 * the month before's plus its inflow less its outflow.
 */
const BalanceTrend: React.FC<BalanceTrendProps> = ({ endMonth, className = '' }) => {
  const { transactions, cashMoves, ownPairs, reversedPairs, openingBalance, formatWhole, formatAmountCompact } = useWallet();
  const money = formatWhole;
  const pairs = useMemo(() => insidePairs(cashMoves, ownPairs, reversedPairs), [cashMoves, ownPairs, reversedPairs]);

  const months = useMemo(() => {
    const endYear = endMonth.getFullYear();
    const endM = endMonth.getMonth();
    const keyOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const first = keyOf(new Date(endYear, endM - 11, 1));
    // A card's entries are what's owed on it, not money in your accounts (1.15.0).
    const every = [...transactions, ...cashMoves].filter(t => !onCard(t));
    // The balance before the window: the opening and every entry before it.
    let running = openingBalance;
    for (const t of every) if (t.date.slice(0, 7) < first) running += t.type === TransactionType.INCOME ? t.amount : -t.amount;
    const today = localDay();
    return Array.from({ length: 12 }, (_, i) => {
      const d = new Date(endYear, endM - (11 - i), 1);
      const f = cashFlow(every, monthsPeriod(keyOf(d)), today, pairs);
      running += f.inflow - f.outflow;
      return {
        label: d.toLocaleString('en-GB', { month: 'short' }),
        fullLabel: d.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }),
        value: running,
        income: f.inflow,
        expense: f.outflow,
        net: f.inflow - f.outflow,
      };
    });
  }, [transactions, cashMoves, pairs, openingBalance, endMonth]);

  // The newest month with activity, until one is tapped.
  const [picked, setPicked] = useState<number | null>(null);
  const latestActive = useMemo(() => {
    for (let i = months.length - 1; i >= 0; i--) if (months[i].income > 0 || months[i].expense > 0) return i;
    return months.length - 1;
  }, [months]);

  const vals = months.map(m => m.value);
  const min = Math.min(...vals);
  const max = Math.max(...vals);
  const mid = (max + min) / 2;
  const range = max - min || 1;
  const w = 100 / (vals.length - 1);
  // y within 8..92% so points never clip at the edges
  const ys = vals.map(v => 92 - ((v - min) / range) * 84);
  const line = ys.map((y, i) => `${i * w},${y}`).join(' ');
  const selIdx = picked ?? latestActive;
  const sel = months[selIdx];
  const quiet = sel.income === 0 && sel.expense === 0;

  return (
    <div className={`bg-white rounded-3xl p-5 shadow-soft border border-black/[0.02] ${className}`}>
      <div className="flex justify-between items-baseline mb-3 gap-3">
        <p className="text-[13px] font-semibold text-premium-charcoal">Your balance, 12 months</p>
        <p className="text-[11px] text-muted-taupe">Tap a month</p>
      </div>
      <div className="flex gap-2">
        {/* Balance at the top, middle and bottom gridlines */}
        <div className="relative h-24 w-10 shrink-0" aria-hidden="true">
          <span className="absolute right-0 top-[8%] -translate-y-1/2 text-[9px] text-muted-taupe tabular-nums">{formatAmountCompact(max)}</span>
          <span className="absolute right-0 top-1/2 -translate-y-1/2 text-[9px] text-muted-taupe tabular-nums">{formatAmountCompact(mid)}</span>
          <span className="absolute right-0 top-[92%] -translate-y-1/2 text-[9px] text-muted-taupe tabular-nums">{formatAmountCompact(min)}</span>
        </div>
        <div className="relative h-24 flex-1">
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 w-full h-full" aria-hidden="true">
            <defs>
              <linearGradient id="balTrendFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--sage)" stopOpacity="0.28" />
                <stop offset="100%" stopColor="var(--sage)" stopOpacity="0" />
              </linearGradient>
            </defs>
            {[8, 50, 92].map(y => (
              <line key={y} x1="0" y1={y} x2="100" y2={y} stroke="var(--line-2)" strokeWidth="1" vectorEffect="non-scaling-stroke" />
            ))}
            <polygon points={`0,100 ${line} 100,100`} fill="url(#balTrendFill)" />
            <polyline points={line} fill="none" stroke="var(--sage)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
          </svg>
          {/* Points as HTML so they stay round and get 28px tap targets */}
          {months.map((m, i) => (
            <button
              key={i}
              onClick={() => setPicked(picked === i ? null : i)}
              className="absolute -translate-x-1/2 -translate-y-1/2 w-7 h-7 flex items-center justify-center"
              style={{ left: `${i * w}%`, top: `${ys[i]}%` }}
              aria-label={`${m.fullLabel}: ${money(m.value)}`}
              aria-pressed={i === selIdx}
            >
              <span className={`rounded-full border-2 border-sage transition-all ${i === selIdx ? 'w-3.5 h-3.5 bg-sage shadow-sm' : 'w-2 h-2 bg-white'}`} />
            </button>
          ))}
        </div>
      </div>
      <div className="flex justify-between mt-1 ml-12 mr-1.5" aria-hidden="true">
        {months.filter((_, i) => i % 3 === 0 || i === months.length - 1).map((m, i) => (
          <span key={i} className="text-[10px] text-muted-taupe">{m.label}</span>
        ))}
      </div>
      {/* The month picked: its end balance and what moved it, inflow and outflow */}
      <div className="mt-3 pt-3 border-t border-premium-charcoal/[0.08]">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[11px] text-muted-taupe">End of {sel.fullLabel}</p>
            <p className="text-[15px] font-semibold text-premium-charcoal tabular-nums">{money(sel.value)}</p>
          </div>
          {quiet ? (
            <p className="text-[11px] text-muted-taupe text-right">No inflow or outflow</p>
          ) : (
            <div className={`text-[12px] font-semibold px-3 py-1.5 rounded-full shrink-0 tabular-nums ${sel.net >= 0 ? 'bg-sage-light text-sage' : 'bg-rose-light text-rose'}`}>
              {sel.net >= 0 ? '+' : '−'}{money(Math.abs(sel.net))}
            </div>
          )}
        </div>
        {!quiet && (
          <dl className="mt-2 grid grid-cols-2 gap-3 text-[11px]">
            <div className="min-w-0">
              <dt className="text-muted-taupe">Inflow</dt>
              <dd className="font-semibold tabular-nums text-sage truncate">+{money(sel.income)}</dd>
            </div>
            <div className="min-w-0">
              <dt className="text-muted-taupe">Outflow</dt>
              <dd className="font-semibold tabular-nums text-rose truncate">−{money(sel.expense)}</dd>
            </div>
          </dl>
        )}
      </div>
    </div>
  );
};

export default BalanceTrend;
