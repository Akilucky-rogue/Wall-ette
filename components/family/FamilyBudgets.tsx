import React, { useId, useMemo, useRef, useState } from 'react';
import { Card, SectionTitle, IconChip } from '../ui/Paper';
import { Label, Sheet, primaryButton, written, writeError } from '../hub/common';
import { useWallet } from '../../context/WalletContext';
import { db } from '../../services/firebase';
import { setFamilyBudgets, type Family } from '../../services/familyStore';
import {
  FAMILY_BUDGETS, budgetLines, budgetPaise, budgetSuggestions, budgetTotals, monthProgress, type BudgetLine,
} from '../../services/familyBudgets';
import { getSymbol, inputDigits, toBase, toShown } from '../../utils/currencyUtils';
import { localDay } from '../../utils/dates';
import { tick } from '../../utils/haptics';

/**
 * Household budgets (from 1.10.0, services/familyBudgets.ts): on the family
 * page, each budget against what the members who share spent in its
 * category; the owner sets them in a sheet of their own.
 */

const BAR: Record<BudgetLine['state'], string> = { ok: 'bg-sage', near: 'bg-sand', over: 'bg-rose' };

/** The family page's section: every member sees it; the owner can change it. */
export const HouseholdBudgets: React.FC<{
  family: Family;
  month: string;
  monthName: string;
  /** The household's spending by category this month, paise. */
  spentBy: ReadonlyMap<string, number>;
  /** Of the members, how many shared the month, out of how many. */
  sharedCount: number;
  memberCount: number;
  isOwner: boolean;
  ownerName: string;
  onEdit: () => void;
}> = ({ family, month, monthName, spentBy, sharedCount, memberCount, isOwner, ownerName, onEdit }) => {
  const { formatWhole } = useWallet();
  const money = (paise: number) => formatWhole(paise / 100);
  const budgets = family.budgets ?? {};
  const lines = useMemo(() => budgetLines(budgets, spentBy), [budgets, spentBy]);
  const totals = budgetTotals(lines);
  const progress = monthProgress(month, localDay(new Date()));

  if (lines.length === 0) {
    if (!isOwner) return null;
    return (
      <Card className="flex items-start gap-3">
        <IconChip icon="savings" tint="bg-sage-light text-sage" />
        <div className="min-w-0 flex-1">
          <p className="text-[14px] font-semibold text-premium-charcoal">Household budgets</p>
          <p className="text-[13px] text-muted-taupe mt-0.5">
            A monthly limit for groceries, rent, bills or anything else, for what the family shares. Everyone in it sees them.
          </p>
          <button onClick={() => { tick(); onEdit(); }} className="mt-3 px-3.5 py-2 rounded-full bg-sage text-white text-[13px] font-semibold shadow-soft">
            Set budgets
          </button>
        </div>
      </Card>
    );
  }

  const summary = totals.over > 0
    ? `${totals.over} over budget`
    : totals.near > 0 ? `${totals.near} nearly used up` : 'All within budget';

  return (
    <section aria-label="Household budgets">
      <SectionTitle as="h2" action={isOwner ? { label: 'Change', onClick: () => { tick(); onEdit(); } } : undefined}>Household budgets</SectionTitle>
      <Card>
        <div className="flex items-baseline justify-between gap-3">
          <p className="text-[14px] text-premium-charcoal">
            <b className="tabular-nums">{money(totals.spent)}</b> <span className="text-muted-taupe">of {money(totals.budget)}</span>
          </p>
          <p className={`text-[12px] font-semibold ${totals.over > 0 ? 'text-rose' : totals.near > 0 ? 'text-sand-ink' : 'text-sage'}`}>{summary}</p>
        </div>
        <ul className="mt-4 space-y-4">
          {lines.map(l => (
            <li key={l.category}>
              <div className="flex justify-between gap-3 text-[14px]">
                <span className="text-premium-charcoal truncate">{l.category}</span>
                <span className="shrink-0 tabular-nums">
                  <b className="text-premium-charcoal">{money(l.spent)}</b> <span className="text-muted-taupe">of {money(l.budget)}</span>
                </span>
              </div>
              <div className="relative h-2 rounded-full bg-black/[0.05] mt-1.5 overflow-hidden" aria-hidden="true">
                <div className={`h-full rounded-full ${BAR[l.state]}`} style={{ width: `${Math.min(100, Math.max(l.spent > 0 ? 2 : 0, l.used * 100))}%` }} />
                {progress !== null && progress < 1 && (
                  <div className="absolute top-0 bottom-0 w-0.5 bg-premium-charcoal/40" style={{ left: `${progress * 100}%` }} />
                )}
              </div>
              <p className={`text-[12px] mt-1 ${l.state === 'over' ? 'text-rose font-semibold' : 'text-muted-taupe'}`}>
                {l.state === 'over' ? `Over by ${money(-l.left)}` : l.left === 0 ? 'Used up' : `${money(l.left)} left`}
              </p>
            </li>
          ))}
        </ul>
        <p className="text-[12px] text-muted-taupe mt-4 leading-snug">
          {sharedCount < memberCount ? `From the ${sharedCount} of ${memberCount} who shared ${monthName}. ` : ''}
          {progress !== null && progress < 1 ? `The mark is where spending would be if it went evenly through ${monthName.split(' ')[0]}. ` : ''}
          {isOwner ? 'Only you can change them.' : `Set by ${ownerName}.`}
        </p>
      </Card>
    </section>
  );
};

/** The owner's editor: a monthly amount for each category, twenty at most. */
export const FamilyBudgetsSheet: React.FC<{
  family: Family;
  spentBy: ReadonlyMap<string, number>;
  onClose: () => void;
}> = ({ family, spentBy, onClose }) => {
  const id = useId();
  const { formatWhole, shownCurrency, shownRate } = useWallet();
  const digits = inputDigits(shownCurrency, shownRate);
  const symbol = getSymbol(shownCurrency);
  const shown = (paise: number) => String(toShown(paise / 100, shownRate, digits));
  // Rows as typed, in the currency shown; saved in rupees' paise.
  const [rows, setRows] = useState<{ category: string; value: string }[]>(() =>
    Object.entries(family.budgets ?? {}).map(([category, paise]) => ({ category, value: shown(paise) })));
  const [adding, setAdding] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const inputs = useRef(new Map<string, HTMLInputElement | null>());

  const taken = Object.fromEntries(rows.map(r => [r.category, 1]));
  const suggestions = budgetSuggestions(taken, spentBy);
  const full = rows.length >= FAMILY_BUDGETS.categories;

  const add = (category: string) => {
    if (!category || taken[category] || full) return;
    setRows(r => [...r, { category, value: '' }]);
    setAdding('');
    setNote(null);
    requestAnimationFrame(() => inputs.current.get(category)?.focus());
  };

  const budgets = (): Record<string, number> => {
    const out: Record<string, number> = {};
    for (const r of rows) {
      const paise = budgetPaise(toBase(parseFloat(r.value), shownRate));
      if (paise > 0) out[r.category] = paise;
    }
    return out;
  };
  const before = JSON.stringify(family.budgets ?? {});
  const changed = JSON.stringify(budgets()) !== before;

  const save = async () => {
    setBusy(true);
    setNote(null);
    try {
      const kept = await written(setFamilyBudgets(db, family.id, budgets()));
      setBusy(false);
      if (kept === 'queued') setNote("Saved here. The family sees it once you're back online.");
      else onClose();
    } catch (e) {
      setBusy(false);
      setNote(writeError(e));
    }
  };

  return (
    <Sheet title="Household budgets" icon="savings" onClose={onClose} busy={busy}>
      <div className="space-y-5">
        <p className="text-[14px] text-premium-charcoal leading-relaxed">
          A monthly limit for each category, against the family's shared spending. Everyone in {family.name} sees them; only you can change them.
        </p>

        {rows.length > 0 && (
          <ul className="space-y-2.5">
            {rows.map(r => {
              const spent = spentBy.get(r.category) ?? 0;
              const key = `${id}-${r.category.replace(/[^A-Za-z0-9]/g, '')}`;
              return (
                <li key={r.category} className="flex items-center gap-2.5">
                  <span className="min-w-0 flex-1">
                    <label htmlFor={key} className="block text-[14px] font-semibold text-premium-charcoal truncate">{r.category}</label>
                    <span id={`${key}-hint`} className="block text-[12px] text-muted-taupe truncate">{spent > 0 ? `${formatWhole(spent / 100)} this month` : 'Nothing this month'}</span>
                  </span>
                  <div className="relative w-32 shrink-0">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-[14px] text-muted-taupe" aria-hidden="true">{symbol}</span>
                    <input
                      id={key}
                      aria-describedby={`${key}-hint`}
                      ref={el => { inputs.current.set(r.category, el); }}
                      type="number"
                      inputMode="decimal"
                      min="0"
                      value={r.value}
                      onChange={e => { const v = e.target.value; setRows(all => all.map(x => (x.category === r.category ? { ...x, value: v } : x))); }}
                      placeholder="A month"
                      className="w-full bg-zen-bg border border-black/[0.06] rounded-2xl pl-8 pr-3 py-2.5 text-[15px] text-premium-charcoal text-right tabular-nums placeholder:text-muted-taupe/70 focus:outline-none focus:ring-2 focus:ring-sage/30"
                    />
                  </div>
                  <button
                    onClick={() => setRows(all => all.filter(x => x.category !== r.category))}
                    aria-label={`Remove the ${r.category} budget`}
                    className="w-9 h-9 rounded-full flex items-center justify-center text-muted-taupe hover:bg-rose-light/40 hover:text-rose shrink-0"
                  >
                    <span className="material-symbols-outlined text-[20px]" aria-hidden="true">close</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}

        {!full ? (
          <div>
            <Label htmlFor={`${id}-add`}>{rows.length ? 'Add another' : 'Add a budget'}</Label>
            <select
              id={`${id}-add`}
              value={adding}
              onChange={e => add(e.target.value)}
              className="w-full bg-zen-bg border border-black/[0.06] rounded-2xl px-4 py-3 text-[15px] text-premium-charcoal focus:outline-none focus:ring-2 focus:ring-sage/30 appearance-none"
            >
              <option value="">Choose a category</option>
              {suggestions.map(c => {
                const spent = spentBy.get(c) ?? 0;
                return <option key={c} value={c}>{spent > 0 ? `${c} · ${formatWhole(spent / 100)} this month` : c}</option>;
              })}
            </select>
          </div>
        ) : (
          <p className="text-[13px] text-muted-taupe">That's {FAMILY_BUDGETS.categories}, the most a family keeps. Remove one to add another.</p>
        )}

        {note && <p role="status" className="text-[13px] text-muted-taupe">{note}</p>}
        <button onClick={() => { void save(); }} disabled={busy || !changed} className={primaryButton}>
          {busy ? 'Saving…' : 'Save budgets'}
        </button>
      </div>
    </Sheet>
  );
};
