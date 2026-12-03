import React, { useMemo } from 'react';
import { AppScreen } from '../../types';
import { useWallet } from '../../context/WalletContext';
import { ownAccountsCheck } from '../../services/reconcile';
import { parseDay } from '../../utils/dates';

/**
 * Between your own accounts (from 1.13.0): money out and in between them
 * should net to zero; what doesn't, by payee, and the statement that would
 * match it.
 */
const BetweenAccounts: React.FC<{ onNavigate: (screen: AppScreen) => void }> = ({ onNavigate }) => {
  const { transactions, ownPairs, flowOf, formatAmountCompact } = useWallet();
  const own = useMemo(() => ownAccountsCheck(transactions, ownPairs, flowOf), [transactions, ownPairs, flowOf]);
  if (own.unmatched.length === 0) return null;
  const thisYear = new Date().getFullYear();
  const shortDay = (day: string) => {
    const d = parseDay(day);
    return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(d.getFullYear() === thisYear ? {} : { year: 'numeric' }) });
  };

  return (
    <section className="px-6 pt-6" aria-labelledby="between-accounts">
      <h3 id="between-accounts" className="text-muted-taupe text-[11px] font-bold uppercase tracking-[0.2em] mb-3 pl-1">Between your accounts</h3>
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
        {own.unmatched.length > 5 && <p className="text-[11px] text-muted-taupe mt-1">And {own.unmatched.length - 5} more payees.</p>}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 mt-3">
          <button
            onClick={() => onNavigate(AppScreen.IMPORT)}
            className="inline-flex items-center gap-1.5 rounded-full bg-sage text-white px-4 py-2 text-[12px] font-semibold active:scale-95 transition-transform"
          >
            <span className="material-symbols-outlined text-[16px]" aria-hidden="true">upload_file</span>
            Import a statement
          </button>
          {own.matched > 0 && <span className="text-[11px] text-muted-taupe tabular-nums">{formatAmountCompact(own.matched)} already matched on both sides</span>}
        </div>
      </div>
    </section>
  );
};

export default BetweenAccounts;
