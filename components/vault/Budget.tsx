import React, { useMemo, useState } from 'react';
import { AppScreen } from '../../types';
import { useWallet } from '../../context/WalletContext';
import { applySuggestion, type BudgetAlert, type BudgetRow, type BudgetSuggestion } from '../../services/ledger/budget';
import { leftInMonth, leftInWords } from '../../services/ledger/left';
import { leftFigure, periodLabel, shortDay, useLeftToSpend } from '../home/LeftToSpendCard';
import { Card } from '../ui/Paper';
import { Denim, DenimFigure, DenimLabel } from '../ui/Denim';
import { Empty } from './CashFlow';
import EditLimits from './EditLimits';
import GoalsAndLimits from './GoalsAndLimits';
import {
  CardHead, MonthStatusLine, MonthStepper, PrintButton, SandNote, ScopeNote, VaultFrame, ViewButton, ViewTitle, monthBadge, monthStateWords,
  scopeMissing,
} from './parts';
import { useBudget, useMonthStatus } from './useReports';
import { scopeEntries, useScopeStatements } from './vaultScope';
import { dayName, monthName, monthShort, stepMonth, useVaultMonth } from './vaultMonth';
import { printStatement, useStatementSetup } from './printStatement';
import { budgetReportHtml } from '../../services/ledger/statements';
import { usePlan } from '../../services/plan';
import { opens } from '../../services/planRules';

/**
 * Vault › Budget (the owner's 1.15.0 design; Goals until then): the month's
 * spending against limits by group (Family Support on its own line), with
 * optional limits for one category; fixed items show Paid or Due. Over
 * first. What's left: this month, Home's Left to spend, the same figure (from
 * 26 Dec 2026); a month that's over, what was left of it. The month's alerts;
 * suggestions for next month. The savings goal, the daily limit and how Left
 * to spend counts are set here too.
 */
const Budget: React.FC<{ onNavigate: (screen: AppScreen) => void }> = ({ onNavigate }) => {
  const { transactions, book, formatWhole, budgetPlan, saveBudgetPlan, savingsGoal } = useWallet();
  // Vault › Family or Shared: their budget against their spending, read only (vaultScope.ts).
  const other = useScopeStatements();
  // Free and Essential keep a budget; next month's suggestions are the budget
  // plan's (Essential) and the printable Budget statement is Plus's.
  const { access } = usePlan();
  const planOpen = opens(access, 'budget-plan');
  const printOpen = !!other || opens(access, 'statements');
  const [month, step] = useVaultMonth(other ? scopeEntries(other) : transactions);
  const b = useBudget(month);
  const status = useMonthStatus(month);
  const [editing, setEditing] = useState(false);
  const money = formatWhole;
  const r = b.report;
  const planned = r.count > 0;
  const now = useLeftToSpend();
  const left = useMemo(() => (b.running ? now : leftInMonth(book, month, savingsGoal)), [b.running, now, book, month, savingsGoal]);
  // What it covers: this month, or since the last pay when that's how it counts (GoalsAndLimits).
  const leftTitle = b.running && now ? `Left to spend ${periodLabel(now)}` : 'Left at month end';
  const since = b.running && now && now.basis !== 'month' ? shortDay(now.from) : undefined;
  const apply = (s: BudgetSuggestion) => saveBudgetPlan(applySuggestion(budgetPlan, s));
  const setup = useStatementSetup();
  // The Budget Report (the owner's print design).
  const print = () => printStatement(budgetReportHtml({
    report: r, spending: b.cf.spending.total, left: left && !other ? { title: leftTitle, sum: left, since } : null,
    alerts: b.alerts, unsorted: { count: b.waits.unsorted.count, amount: b.waits.unsorted.amount }, monthName: monthShort(month), over: b.over,
  }, {
    who: setup.who, view: setup.view, period: monthName(month), through: `Data through ${dayName(b.asOf)}`,
    generated: setup.generated(), monthState: monthStateWords(status, b.running),
  }, setup.f), `wall-ette-budget-${month}`);

  if (other && !b.shown) {
    return (
      <VaultFrame view="budget" onNavigate={onNavigate} scope>
        <ViewTitle title="Budget" subtitle={other.who} />
        <MonthStepper month={month} onStep={step} />
        <ScopeNote>{scopeMissing(other, 'budget', month)}</ScopeNote>
      </VaultFrame>
    );
  }
  if (!other && transactions.length === 0 && !planned) {
    return (
      <VaultFrame view="budget" onNavigate={onNavigate} scope>
        <ViewTitle title="Budget"><ViewButton icon="tune" onClick={() => setEditing(true)}>Set limits</ViewButton></ViewTitle>
        <Empty onNavigate={onNavigate} what="Budget holds each month's spending against the limits you set, group by group." />
        <GoalsAndLimits month={month} saved={0} left={null} />
        {editing && <EditLimits month={month} onClose={() => setEditing(false)} />}
      </VaultFrame>
    );
  }

  const overBy = Math.max(0, r.spent - r.budgeted);
  const unsorted = b.waits.unsorted;
  return (
    <VaultFrame view="budget" onNavigate={onNavigate} scope>
      <ViewTitle title="Budget" subtitle={other?.who}>
        {!other && <ViewButton icon="tune" onClick={() => setEditing(true)}>{planned ? 'Edit limits' : 'Set limits'}</ViewButton>}
        {printOpen && <PrintButton make={print} />}
      </ViewTitle>
      <MonthStepper month={month} onStep={step} badge={monthBadge(status)} />
      <MonthStatusLine month={month} status={status} asOf={b.asOf} />
      {unsorted.count > 0 && (
        <SandNote className="mb-4" action={other ? undefined : { label: 'Sort', onClick: () => onNavigate(AppScreen.MONEY_MOVED) }}>
          {money(unsorted.amount)} not sorted, so not in any budget yet.
        </SandNote>
      )}

      <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)] lg:gap-5 lg:items-start space-y-4 lg:space-y-0">
        <div className="space-y-4 min-w-0">
          {planned ? (
            <Denim aria-label="Spent against budget">
              <DenimLabel className="tracking-wide">Spent against budget</DenimLabel>
              <div className="flex items-baseline gap-2 mt-3 min-w-0">
                <DenimFigure>{money(r.spent)}</DenimFigure>
                <span className="text-[13px] font-medium text-denim-mut whitespace-nowrap">of {money(r.budgeted)}</span>
              </div>
              <DenimBar used={r.budgeted > 0 ? r.spent / r.budgeted : 0} over={overBy > 0} />
              <div className="mt-2 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 text-[12px] font-medium">
                <span className={overBy > 0 ? 'text-denim-ink font-semibold' : 'text-denim-mut'}>
                  {overBy > 0 ? `Over by ${money(overBy)}` : `${money(r.budgeted - r.spent)} left`}
                </span>
                <span className="text-denim-mut">{r.within} of {r.count} {r.count === 1 ? 'group' : 'groups'} within limit</span>
              </div>
            </Denim>
          ) : (
            <Denim aria-label={`Spent in ${monthShort(month)}`}>
              <DenimLabel className="tracking-wide">Spent in {monthShort(month)}</DenimLabel>
              <DenimFigure className="mt-3">{money(b.cf.spending.total)}</DenimFigure>
              <p className="mt-3 text-[12px] font-medium text-denim-mut">{other ? (other.kind === 'family' ? 'No household budgets yet: the family\'s owner sets them in Family settings.' : 'No limits set.') : 'No limits yet. Set one for each group you want to keep to.'}</p>
            </Denim>
          )}

          {planned ? (
            <Card>
              {r.rows.length > 0 && r.rows.map(row => <GroupRow key={row.key} row={row} money={money} running={b.running} />)}
              {r.fixed.length > 0 && <FixedRows rows={r.fixed} money={money} first={r.rows.length === 0} />}
            </Card>
          ) : (
            <Card>
              <CardHead title={`Spending by group in ${monthShort(month)}`} />
              {r.notBudgeted.length === 0
                ? <p className="text-[13px] text-muted-taupe py-2">Nothing spent yet.</p>
                : r.notBudgeted.map(n => (
                  <div key={n.key} className="flex items-baseline justify-between gap-3 py-2.5 border-t border-premium-charcoal/[0.06] first:border-t-0">
                    <span className="text-[14px] text-premium-charcoal">{n.label}</span>
                    <span className="text-[14px] tabular-nums text-premium-charcoal">{money(n.amount)}</span>
                  </div>
                ))}
              {!other && (
                <button type="button" onClick={() => setEditing(true)} className="mt-3 w-full py-3 rounded-2xl bg-sage text-white text-[14px] font-semibold shadow-soft active:scale-[0.98] transition-transform">
                  Set limits
                </button>
              )}
            </Card>
          )}
          {planned && (
            <p className="text-[11px] text-muted-taupe leading-relaxed px-1">
              Groups over their limit are listed first. The dark line on each bar is the limit
              {b.running ? '; the light one, where spending would be by today' : ''}.
              {r.notBudgeted.length > 0 && <> Not budgeted: {r.notBudgeted.slice(0, 3).map(n => `${n.label} ${money(n.amount)}`).join(', ')}{r.notBudgeted.length > 3 ? `, and ${r.notBudgeted.length - 3} more` : ''}.</>}
            </p>
          )}
        </div>

        <div className="space-y-4 min-w-0">
          {!other && <Card className="!bg-sage-light/60">
            <p className="text-[12px] font-semibold text-premium-charcoal">{left ? leftTitle : 'Left to spend'}</p>
            {left ? (
              <>
                <p className={`mt-1 font-display font-bold text-[28px] leading-tight tabular-nums ${left.left < 0 ? 'text-rose' : 'text-premium-charcoal'}`}>{leftFigure(left.left, money)}</p>
                <p className="mt-1.5 text-[12px] text-muted-taupe leading-snug">
                  {leftInWords(left, money, since)}. An estimate from entries, not a bank balance.
                  {b.running && <>{' '}<button type="button" onClick={() => onNavigate(AppScreen.LEFT_TO_SPEND)} className="font-semibold text-sage hover:underline">See the bills to come</button></>}
                </p>
              </>
            ) : (
              <p className="mt-1.5 text-[12px] text-muted-taupe leading-snug">Nothing has come in yet. Once your pay or other money does, this shows what you can still spend after bills and your savings goal.</p>
            )}
          </Card>}
          {b.alerts.length > 0 && <Alerts alerts={b.alerts} money={money} />}
          {!other && planOpen && b.suggestions.length > 0 && (
            <Suggestions suggestions={b.suggestions} next={b.over ? stepMonth(month, 1) : month} money={money} onApply={apply} onEdit={() => setEditing(true)} />
          )}
          {!other && <GoalsAndLimits month={month} saved={b.cf.surplus} left={now?.left ?? null} />}
          <Card>
            <CardHead title="How status works" />
            <p className="text-[12px] text-muted-taupe leading-relaxed">
              During the month a light line shows where spending would be by today. On track: under 90% of that.
              Watch: 90 to 110%. Over: above 110%, or past the limit. Once the month is over, each group is Within or Over.
              Fixed items show Paid or Due. Spending is the same as Cash flow's: card purchases count on the day you swipe,
              refunds reduce their group, and unsorted money is in no budget.
            </p>
          </Card>
        </div>
      </div>
      {editing && <EditLimits month={month} onClose={() => setEditing(false)} />}
    </VaultFrame>
  );
};

/** Spending against the whole budget, on denim: the limit where three quarters of the track ends. */
const DenimBar: React.FC<{ used: number; over: boolean }> = ({ used, over }) => (
  <div className="relative mt-3 h-2.5 rounded-full denim-track" aria-hidden="true">
    <div className={`absolute inset-y-0 left-0 rounded-full ${over ? 'bg-rose' : 'bg-[var(--wallet-ink)]'}`} style={{ width: `${(Math.min(used, SCALE) / SCALE) * 100}%` }} />
    <div className="absolute -top-1 -bottom-1 w-[2px] rounded bg-[var(--wallet-ink)]" style={{ left: `${(1 / SCALE) * 100}%` }} />
  </div>
);

/** A bar's length is spending against 125% of the limit, so going over shows. */
const SCALE = 1.25;

const STATE_WORDS: Readonly<Record<BudgetRow['state'], { text: (row: BudgetRow, money: (n: number) => string) => string; cls: string; fill: string }>> = {
  'over': { text: (r, m) => `Over by ${m(r.over)}`, cls: 'text-rose font-semibold', fill: 'bg-rose' },
  'watch': { text: r => `Watch · ${Math.round(r.used * 100)}%`, cls: 'text-sand-ink font-semibold', fill: 'bg-sand' },
  'on-track': { text: r => `On track · ${Math.round(r.used * 100)}%`, cls: 'text-sage', fill: 'bg-sage' },
  'within': { text: r => `Within · ${Math.round(r.used * 100)}%`, cls: 'text-sage', fill: 'bg-sage' },
  'paid': { text: () => 'Paid', cls: 'text-sage', fill: 'bg-sage/60' },
  'due': { text: () => 'Due', cls: 'text-sand-ink font-semibold', fill: 'bg-sand' },
};

/** One group: spent and limit, its bar with the limit (and by today), how it's going, and its categories with limits. */
const GroupRow: React.FC<{ row: BudgetRow; money: (n: number) => string; running: boolean }> = ({ row, money, running }) => {
  const w = STATE_WORDS[row.state];
  // Over the pace but not yet past the limit says how far ahead of the pace it is.
  const words = row.state === 'over' && row.over === 0 && row.expected !== null
    ? `Over the pace by ${money(row.actual - row.expected)}`
    : w.text(row, money);
  const limited = row.fields.filter(f => f.limit !== null);
  return (
    <div className="py-3 border-t border-premium-charcoal/[0.06] first:border-t-0 first:pt-0">
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-[14px] text-premium-charcoal min-w-0 truncate">{row.label}</p>
        <p className="text-[13px] tabular-nums text-premium-charcoal shrink-0">{money(row.actual)} <span className="text-muted-taupe">/ {money(row.limit)}</span></p>
      </div>
      <div
        className="relative mt-2 h-2 rounded-full bg-premium-charcoal/[0.07]"
        role="meter" aria-label={`${row.label}: ${money(row.actual)} of ${money(row.limit)}`}
        aria-valuemin={0} aria-valuemax={Math.round(row.limit)} aria-valuenow={Math.round(row.actual)}
      >
        <div className={`absolute inset-y-0 left-0 rounded-full ${w.fill}`} style={{ width: `${(Math.min(row.used, SCALE) / SCALE) * 100}%` }} />
        {running && row.expected !== null && row.limit > 0 && (
          <div className="absolute -top-0.5 -bottom-0.5 w-[2px] rounded bg-muted-taupe/50" style={{ left: `${(Math.min(row.expected / row.limit, SCALE) / SCALE) * 100}%` }} />
        )}
        <div className="absolute -top-1 -bottom-1 w-[2px] rounded bg-premium-charcoal" style={{ left: `${(1 / SCALE) * 100}%` }} />
      </div>
      <p className={`mt-1.5 text-[11px] ${w.cls}`}>{words}</p>
      {limited.length > 0 && (
        <ul className="mt-1.5 space-y-0.5">
          {limited.map(f => (
            <li key={f.code} className="flex items-baseline justify-between gap-3 text-[12px]">
              <span className="text-muted-taupe truncate">{f.label}</span>
              <span className={`tabular-nums shrink-0 ${f.over > 0 ? 'text-rose font-semibold' : 'text-muted-taupe'}`}>
                {money(f.actual)} / {money(f.limit!)}{f.over > 0 ? ` · over by ${money(f.over)}` : ''}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

/** Fixed items (rent, staff, family support): Paid or Due. */
const FixedRows: React.FC<{ rows: BudgetRow[]; money: (n: number) => string; first: boolean }> = ({ rows, money, first }) => {
  const due = rows.filter(r => r.state === 'due').length;
  const over = rows.filter(r => r.state === 'over').length;
  return (
    <div className={first ? '' : 'pt-3 mt-1 border-t border-premium-charcoal/[0.06]'}>
      <p className="text-[12px] font-semibold text-premium-charcoal mb-1.5">
        Fixed · {due === 0 && over === 0 ? 'all paid' : [due ? `${due} due` : '', over ? `${over} over` : ''].filter(Boolean).join(', ')}
      </p>
      <ul className="space-y-1">
        {rows.map(r => (
          <li key={r.key} className="flex items-baseline justify-between gap-3 text-[14px]">
            <span className="text-premium-charcoal min-w-0 truncate">{r.label}</span>
            <span className="shrink-0 tabular-nums">
              <span className={`text-[11px] mr-2 ${STATE_WORDS[r.state].cls}`}>{r.state === 'over' ? `Over by ${money(r.over)}` : STATE_WORDS[r.state].text(r, money)}</span>
              <span className="text-premium-charcoal">{money(r.state === 'due' ? r.limit : r.actual)}</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
};

/** When each group reached 90% of its limit, and when it went past it. */
const Alerts: React.FC<{ alerts: BudgetAlert[]; money: (n: number) => string }> = ({ alerts, money }) => (
  <Card>
    <CardHead title="Alerts this month" />
    <ul className="space-y-2">
      {alerts.slice(-6).reverse().map(a => (
        <li key={`${a.key}:${a.kind}`} className="text-[13px] text-premium-charcoal leading-snug">
          <span className="font-semibold">{dayName(a.date, false)}</span> · {a.kind === 'over'
            ? `${a.label} went over its ${money(a.limit)} limit.`
            : `${a.label} reached 90% with ${a.daysLeft} ${a.daysLeft === 1 ? 'day' : 'days'} left.`}
        </li>
      ))}
    </ul>
  </Card>
);

/** Suggestions for the month ahead, from the last three months: each a tap to take. */
const Suggestions: React.FC<{
  suggestions: BudgetSuggestion[];
  next: string;
  money: (n: number) => string;
  onApply: (s: BudgetSuggestion) => void;
  onEdit: () => void;
}> = ({ suggestions, next, money, onApply, onEdit }) => (
  <Card>
    <CardHead title={`${monthShort(next)}'s limits`} />
    <p className="text-[12px] text-muted-taupe leading-snug mb-2">Limits carry over month to month. From the last three months, the middle one:</p>
    <ul>
      {suggestions.slice(0, 5).map(s => (
        <li key={`${s.key}:${s.kind}`} className="flex items-center justify-between gap-3 py-2 border-t border-premium-charcoal/[0.06] first:border-t-0">
          <span className="text-[13px] text-premium-charcoal leading-snug min-w-0">
            {s.kind === 'change' && <>{s.label}: {money(s.from!)} → <span className="font-semibold">{money(s.to)}</span></>}
            {s.kind === 'new' && <>{s.label}: spent every month; a limit of <span className="font-semibold">{money(s.to)}</span>?</>}
            {s.kind === 'fixed' && <>{s.label}: about {money(s.to)} every month. Mark it fixed?</>}
          </span>
          <button type="button" onClick={() => onApply(s)} className="shrink-0 px-3 py-1.5 rounded-full bg-sage-light text-sage text-[12px] font-semibold">
            {s.kind === 'fixed' ? 'Mark fixed' : 'Use'}
          </button>
        </li>
      ))}
    </ul>
    <button type="button" onClick={onEdit} className="mt-2 text-[13px] font-semibold text-sage underline underline-offset-2">Edit all limits</button>
  </Card>
);

export default Budget;
