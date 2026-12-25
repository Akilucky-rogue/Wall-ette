import React from 'react';
import { AppScreen } from '../../types';
import { useWallet } from '../../context/WalletContext';
import { prettyMerchant } from '../../services/analyticsService';
import { movedWords, otherInWords } from '../../services/ledger/left';
import { addDays, localDay, ordinal, parseDay } from '../../utils/dates';
import { leftCountsFrom, leftFigure, shortDay, UsageBar, useLeftToSpend } from './LeftToSpendCard';
import Garden from '../ui/Garden';

const dueLabel = (day: string) => {
  const today = localDay();
  if (day <= today) return 'Due today';
  if (day === addDays(today, 1)) return 'Due tomorrow';
  return `Due ${parseDay(day).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })}`;
};

interface LeftToSpendProps {
  onNavigate: (screen: AppScreen) => void;
}

/** The page: the figure, how it adds up, and the bills still to come. */
const LeftToSpendPage: React.FC<LeftToSpendProps> = ({ onNavigate }) => {
  const { formatWhole, savingsGoal, payDay, setPayDay, budgetPlan } = useWallet();
  const left = useLeftToSpend();
  // The calendar month or from pay day, as set in Vault › Budget (1.15.0).
  const counting = leftCountsFrom(budgetPlan.leftFrom, payDay);
  const money = formatWhole;
  // What left the account without being spent, named by what it was: until
  // 24 Dec 2026 payments nobody had sorted yet were called "sent to family".
  const movedLabel = left ? movedWords(left) : '';
  // The goal is met by what's invested, and by the investments among the bills to come.
  const covered = left ? savingsGoal - left.toSetAside : 0;
  const invested = Math.min(covered, left?.movedBy.investment ?? 0);
  const goals = () => onNavigate(AppScreen.GOALS);
  // Payments, or money in, that nobody has said what they were: how much of the line it is, and the way to say.
  const sort = (unsorted: number | undefined, of: number) => !!unsorted && (
    <span className="block text-[12px] mt-0.5">
      {unsorted < of && <>{money(unsorted)} still to sort. </>}
      <button onClick={() => onNavigate(AppScreen.MONEY_MOVED)} className="text-sage font-semibold hover:underline">Sort now</button>
    </span>
  );

  return (
    <div className="relative flex min-h-page w-full flex-col max-w-[430px] md:max-w-2xl mx-auto overflow-x-hidden pb-32 lg:pb-12 bg-zen-bg">
      <Garden />
      <div className="flex items-center gap-2 bg-zen-bg/85 backdrop-blur-md px-5 pt-6 pb-3 page-head sticky top-0 z-30">
        <button
          onClick={() => onNavigate(AppScreen.DASHBOARD)}
          className="w-10 h-10 -ml-2 flex items-center justify-center rounded-full text-premium-charcoal hover:bg-white/70 transition-colors"
          aria-label="Back to Home"
        >
          <span className="material-symbols-outlined text-[24px]" aria-hidden="true">arrow_back</span>
        </button>
        <div className="min-w-0">
          <h2 className="text-premium-charcoal text-[22px] font-display font-bold tracking-tight leading-tight">Left to spend</h2>
          {left && (
            <p className="text-[12px] text-muted-taupe">
              {left.basis !== 'month' ? `Pay to pay · ${shortDay(left.from)} to ${shortDay(left.until)}` : `${parseDay(left.from).toLocaleDateString('en-GB', { month: 'long' })}`}
            </p>
          )}
        </div>
      </div>

      {!left ? (
        <div className="px-6 pt-6">
          <div className="bg-white rounded-3xl p-6 shadow-soft border border-black/[0.02] text-center">
            <span className="material-symbols-outlined icon-fill text-sage text-[30px]" aria-hidden="true">account_balance_wallet</span>
            <p className="font-display text-[17px] font-bold text-premium-charcoal mt-2">Nothing has come in yet</p>
            <p className="text-[12px] text-muted-taupe mt-1 leading-relaxed">
              Once your pay or other money comes in, this shows what you can still spend after bills and your savings goal.
            </p>
            <button onClick={() => onNavigate(AppScreen.IMPORT)} className="mt-4 px-5 py-2.5 rounded-full bg-sage text-white text-[13px] font-semibold shadow-raised">
              Import a statement
            </button>
          </div>
        </div>
      ) : (
        <div className="px-6 pt-3 space-y-4">
          {/* The figure */}
          <div className="bg-white rounded-[28px] p-6 shadow-raised border border-black/[0.02]">
            {left.left >= 0 ? (
              <>
                <p className="font-semibold text-[44px] leading-none text-premium-charcoal tabular-nums">{money(left.left)}</p>
                <p className="text-[13px] text-muted-taupe mt-2">
                  About <span className="text-premium-charcoal font-semibold">{money(left.perDay)} a day</span>
                  {left.daysLeft === 1 ? ' for today' : ` for the next ${left.daysLeft} days`}.
                </p>
              </>
            ) : (
              <>
                <p className="font-semibold text-[44px] leading-none text-rose tabular-nums">{leftFigure(left.left, money)}</p>
                <p className="text-[13px] text-muted-taupe mt-2 leading-relaxed">
                  What has gone out, the bills to come and your savings goal are more than came in {left.basis !== 'month' ? 'since your last pay' : 'this month'}.
                </p>
              </>
            )}
            <div className="mt-5"><UsageBar left={left} /></div>
            <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-muted-taupe">
              <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-rose" />Spent</span>
              {left.moved > 0 && <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-lavender" />{movedLabel}</span>}
              {left.billsTotal > 0 && <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-sand" />Bills to come</span>}
              {left.toSetAside > 0 && <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-sage" />Savings goal</span>}
            </div>
          </div>

          {(left.behind || left.payLate || left.basis !== 'pay') && (
            <div className="rounded-2xl bg-sand-light px-4 py-3 text-[12px] text-premium-charcoal leading-relaxed space-y-1.5">
              {left.payLate && <p>Your pay usually arrives by now and isn't in yet. This counts today only.</p>}
              {left.behind && (
                <p>
                  Worked out from entries up to {shortDay(left.newest)}.{' '}
                  <button onClick={() => onNavigate(AppScreen.IMPORT)} className="font-semibold text-sage underline-offset-2 hover:underline">Import your latest statement</button>
                  {' '}for an up-to-date figure.
                </p>
              )}
              {left.basis === 'month' && counting === 'month' && (
                <p>
                  Counted over the calendar month.{' '}
                  <button onClick={goals} className="font-semibold text-sage underline-offset-2 hover:underline">Count from pay day instead</button>
                  {' '}in Vault › Budget.
                </p>
              )}
              {left.basis === 'month' && counting === 'payday' && (
                <p>
                  Wall-ette doesn't know your pay yet, so this covers the calendar month.{' '}
                  <button onClick={() => onNavigate(AppScreen.INCOME_INSIGHTS)} className="font-semibold text-sage underline-offset-2 hover:underline">Confirm your pay in Story</button>
                  {' '}or give your pay day below to count from pay day to pay day.
                </p>
              )}
              {left.basis === 'payday' && payDay && (
                <p>
                  Counted from your pay day, the {ordinal(payDay)}, until Wall-ette sees your pay in your entries.
                </p>
              )}
              {left.basis !== 'pay' && counting === 'payday' && (
                <label className="flex items-center justify-between gap-3 pt-1">
                  <span className="font-semibold">Your pay day</span>
                  <select
                    value={payDay ?? ''}
                    onChange={e => setPayDay(e.target.value ? Number(e.target.value) : null)}
                    className="bg-white rounded-xl border border-premium-charcoal/[0.1] px-2.5 py-1.5 text-[12px] font-semibold text-premium-charcoal"
                    aria-label="The day of the month your pay comes"
                  >
                    <option value="">Not set</option>
                    {Array.from({ length: 31 }, (_, i) => i + 1).map(d => <option key={d} value={d}>{ordinal(d)}</option>)}
                  </select>
                </label>
              )}
            </div>
          )}

          {/* How it adds up, on a receipt with a torn edge (styles.css) */}
          <div className="receipt-lift">
          <div className="receipt rounded-t-3xl px-5 pt-5">
            <p className="text-[13px] font-semibold text-premium-charcoal mb-3">How it adds up</p>
            <dl className="space-y-2.5 text-[13px]">
              <div className="flex justify-between gap-3">
                <dt className="text-muted-taupe">{left.basis !== 'month' ? `Money in since ${shortDay(left.from)}` : 'Money in this month'}</dt>
                <dd className="whitespace-nowrap tabular-nums text-sage font-semibold">+{money(left.moneyIn)}</dd>
              </div>
              {left.otherIn > 0 && (
                <div className="flex justify-between gap-3">
                  <dt className="text-muted-taupe min-w-0">
                    <span className="block">{otherInWords(left)}</span>
                    {sort(left.otherInBy.unsorted, left.otherIn)}
                  </dt>
                  <dd className="whitespace-nowrap tabular-nums text-sage font-semibold">+{money(left.otherIn)}</dd>
                </div>
              )}
              <div className="flex justify-between gap-3">
                <dt className="text-muted-taupe">{left.spent < 0 ? 'Refunds, more than spent' : 'Spent'}</dt>
                <dd className="whitespace-nowrap tabular-nums text-premium-charcoal">{left.spent < 0 ? '+' : '−'}{money(Math.abs(left.spent))}</dd>
              </div>
              {left.moved > 0 && (
                <div className="flex justify-between gap-3">
                  <dt className="text-muted-taupe min-w-0">
                    <span className="block">{movedLabel}</span>
                    {sort(left.movedBy.unsorted, left.moved)}
                  </dt>
                  <dd className="whitespace-nowrap tabular-nums text-premium-charcoal">−{money(left.moved)}</dd>
                </div>
              )}
              <div className="flex justify-between gap-3">
                <dt className="text-muted-taupe">Bills still to come</dt>
                <dd className="whitespace-nowrap tabular-nums text-premium-charcoal">−{money(left.billsTotal)}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-muted-taupe min-w-0">
                  <span className="block">Savings goal to set aside</span>
                  <span className="block text-[11px] mt-0.5">
                    {covered > 0 && <>{money(savingsGoal)} goal, less {money(covered)} {invested === 0 ? 'due to be invested' : invested < covered ? 'invested or due to be' : 'invested'}. </>}
                    <button onClick={goals} className="text-sage font-semibold hover:underline">{savingsGoal > 0 ? 'Change goal' : 'Set a goal'}</button>
                  </span>
                </dt>
                <dd className="whitespace-nowrap tabular-nums text-premium-charcoal">−{money(left.toSetAside)}</dd>
              </div>
              <div className="flex justify-between gap-3 pt-3 border-t border-dashed border-premium-charcoal/15">
                <dt className="font-semibold text-premium-charcoal">Left to spend</dt>
                <dd className={`whitespace-nowrap tabular-nums font-semibold ${left.left < 0 ? 'text-rose' : 'text-premium-charcoal'}`}>
                  {left.left < 0 ? '−' : ''}{money(Math.abs(left.left))}
                </dd>
              </div>
            </dl>
          </div>
          </div>

          {/* Bills still to come */}
          <div className="bg-white rounded-3xl shadow-soft border border-black/[0.02] overflow-hidden">
            <p className="px-5 pt-5 pb-2 text-[13px] font-semibold text-premium-charcoal">
              Bills before {left.payLate ? 'your pay' : shortDay(left.until)}
            </p>
            {left.bills.length === 0 ? (
              <p className="px-5 pb-5 text-[12px] text-muted-taupe">No regular bills are due before then.</p>
            ) : (
              <ul className="divide-y divide-premium-charcoal/[0.06]">
                {left.bills.map((b, i) => (
                  <li key={i} className="flex items-center gap-3 px-5 py-3">
                    <span className="w-9 h-9 rounded-2xl bg-sand-light text-sand-ink flex items-center justify-center shrink-0">
                      <span className="material-symbols-outlined icon-fill text-[18px]" aria-hidden="true">event</span>
                    </span>
                    <span className="flex-1 min-w-0">
                      <span className="block text-[14px] font-semibold text-premium-charcoal truncate" title={b.name}>{b.due ? prettyMerchant(b.name) : b.name}</span>
                      <span className="block text-[11px] text-muted-taupe">
                        {b.wasDue ? `Was due ${shortDay(b.wasDue)}` : b.due ? dueLabel(b.due) : 'Fixed in your budget, not paid yet'}
                      </span>
                    </span>
                    <span className="text-[14px] font-semibold text-premium-charcoal tabular-nums shrink-0">{money(b.amount)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <p className="text-[11px] text-muted-taupe leading-relaxed px-1">
            Money between your own accounts isn't counted, and neither is a loan paid out to you: it's borrowed, not pay. A card purchase counts on the day you swipe, so paying the card's bill
            doesn't count again. Bills are the payments that repeat in your history, EMIs among them, and what the fixed lines of your budget still need. Vault › Budget shows the same figure.
            Processed on this device.
          </p>
        </div>
      )}
    </div>
  );
};

export default LeftToSpendPage;
