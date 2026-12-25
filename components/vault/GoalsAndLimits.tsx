import React, { useId } from 'react';
import { useWallet } from '../../context/WalletContext';
import { getSymbol, inputDigits } from '../../utils/currencyUtils';
import { Card, Segmented } from '../ui/Paper';
import { leftCountsFrom } from '../home/LeftToSpendCard';
import { CardHead, MoneyInput } from './parts';
import { monthShort, thisMonth } from './vaultMonth';

const ordinal = (n: number) => {
  const s = ['th', 'st', 'nd', 'rd'], v = n % 100;
  return `${n}${s[(v - 20) % 10] || s[v] || s[0]}`;
};

/**
 * What used to be Goals and the Account page's limit (the owner, 3 Dec
 * 2026: they move to Vault › Budget): the savings goal and how the month is
 * doing against it, the daily spending limit the bell warns about, and how
 * Left to spend counts: the calendar month, or from pay day.
 *
 * `saved` is what a month that's over kept (money in less spending). This
 * month isn't over: whether it will hold the goal is what's left to spend
 * once the goal is set aside (`left`, null with nothing in yet).
 */
const GoalsAndLimits: React.FC<{ month: string; saved: number; left: number | null }> = ({ month, saved, left }) => {
  const {
    savingsGoal, setSavingsGoal, dailyLimit, setDailyLimit, payDay, setPayDay, budgetPlan, saveBudgetPlan,
    formatWhole, shownRate, shownCurrency,
  } = useWallet();
  const id = useId();
  const money = formatWhole;
  const input = { rate: shownRate, digits: inputDigits(shownCurrency, shownRate), symbol: getSymbol(shownCurrency) };
  const from = leftCountsFrom(budgetPlan.leftFrom, payDay);
  const running = month === thisMonth();
  const kept = running ? (left === null ? 0 : savingsGoal + Math.min(0, left)) : saved;
  const share = savingsGoal > 0 ? Math.max(0, kept) / savingsGoal : 0;
  const when = `in ${monthShort(month)}`;
  const progress = running
    ? (left === null ? 'Nothing has come in yet.'
      : left >= 0 ? `On track: with it set aside, ${money(left)} is left to spend.`
      : `As things stand, ${money(Math.min(savingsGoal, -left))} short of it.`)
    : saved >= savingsGoal ? `${money(saved)} saved ${when}: the goal is met.`
      : saved > 0 ? `${money(saved)} saved ${when}, ${Math.floor(share * 100)}% of the goal.`
      : `Nothing saved ${when}: spending is at or over money in.`;

  return (
    <Card>
      <CardHead title="Goals and limits" />
      <div className="py-2.5">
        <div className="flex items-center justify-between gap-3">
          <label htmlFor={`${id}-goal`} className="text-[14px] text-premium-charcoal">Save each month</label>
          <MoneyInput id={`${id}-goal`} label="Savings goal each month" value={savingsGoal} onSave={setSavingsGoal} className="w-32 shrink-0" {...input} />
        </div>
        {savingsGoal > 0 && (
          <>
            <div className="mt-2 h-2 rounded-full bg-premium-charcoal/[0.07] overflow-hidden" aria-hidden="true">
              <div className={`h-full rounded-full ${share >= 1 ? 'bg-sage' : 'bg-sand'}`} style={{ width: `${Math.min(1, share) * 100}%` }} />
            </div>
            <p className="mt-1.5 text-[12px] text-muted-taupe">{progress}</p>
          </>
        )}
      </div>
      <div className="py-2.5 border-t border-premium-charcoal/[0.06]">
        <div className="flex items-center justify-between gap-3">
          <label htmlFor={`${id}-limit`} className="text-[14px] text-premium-charcoal">Daily spending limit</label>
          <MoneyInput id={`${id}-limit`} label="Daily spending limit" value={dailyLimit} onSave={setDailyLimit} className="w-32 shrink-0" {...input} />
        </div>
        <p className="mt-1 text-[12px] text-muted-taupe">The bell warns you when a day's spending goes past it.</p>
      </div>
      <div className="pt-2.5 border-t border-premium-charcoal/[0.06]">
        <p className="text-[14px] text-premium-charcoal mb-2">Left to spend counts</p>
        <Segmented
          label="Left to spend counts"
          value={from}
          onChange={v => saveBudgetPlan({ ...budgetPlan, leftFrom: v })}
          options={[{ value: 'month', label: 'Calendar month' }, { value: 'payday', label: 'From pay day' }]}
        />
        {from === 'payday' && (
          <label className="flex items-center justify-between gap-3 mt-2.5 text-[13px] text-premium-charcoal">
            <span>Your pay day</span>
            <select
              value={payDay ?? ''}
              onChange={e => setPayDay(e.target.value ? Number(e.target.value) : null)}
              className="bg-zen-bg shadow-pressed rounded-xl px-2.5 py-1.5 text-[13px] font-semibold text-premium-charcoal border-none"
              aria-label="The day of the month your pay comes"
            >
              <option value="">When it arrives</option>
              {Array.from({ length: 31 }, (_, i) => i + 1).map(d => <option key={d} value={d}>{ordinal(d)}</option>)}
            </select>
          </label>
        )}
        <p className="mt-1.5 text-[12px] text-muted-taupe leading-snug">
          {from === 'payday'
            ? `From your last pay to the next, as Wall·ette sees it in your entries${payDay ? `, or from the ${ordinal(payDay)} until it does` : ''}.`
            : 'From the 1st to the month’s last day.'}
        </p>
      </div>
    </Card>
  );
};

export default GoalsAndLimits;
