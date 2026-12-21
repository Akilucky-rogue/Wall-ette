import React, { useId, useMemo, useState } from 'react';
import { useWallet } from '../../context/WalletContext';
import { useProfiles } from '../../context/ProfilesContext';
import { budgetLines, roundLimit, type BudgetPlan } from '../../services/ledger/budget';
import { budgetActuals, lastMonths, monthRange, prevMonth, spendingLine } from '../../services/ledger/reports';
import { fieldLabel, type Field } from '../../services/ledger/fields';
import { getSymbol, inputDigits } from '../../utils/currencyUtils';
import { Sheet, primaryButton } from '../hub/common';
import { monthShort } from './vaultMonth';
import { usePlan } from '../../services/plan';
import { limitsOf, opens } from '../../services/planRules';
import { openPlans } from '../../services/planSheet';

interface Draft {
  lines: Record<string, { limit: string; fixed: boolean }>;
  fields: Record<string, string>;
}

/**
 * Edit limits (Vault › Budget): a limit for each spending group, typed in
 * the currency amounts are shown in; a group paid once a month (rent, staff,
 * family support) marked fixed; and, under a group, limits for single
 * categories. Beside each: what was spent this month and the middle of the
 * last three months, as a guide. Saved together.
 *
 * Free sets 3 limits, groups and categories together, and no fixed items;
 * Essential's budget plan sets every one (services/planRules.ts). Limits set
 * on a bigger plan stay, and can be changed or cleared.
 */
const EditLimits: React.FC<{ month: string; onClose: () => void }> = ({ month, onClose }) => {
  const { book, budgetPlan, saveBudgetPlan, formatWhole, shownRate, shownCurrency } = useWallet();
  const { activeProfile } = useProfiles();
  const business = activeProfile?.type === 'business';
  const id = useId();
  const digits = inputDigits(shownCurrency, shownRate);
  const symbol = getSymbol(shownCurrency);
  const shown = (rupees: number) => String(Math.round(rupees * shownRate * 10 ** digits) / 10 ** digits);
  const toRupees = (typed: string): number => {
    const n = parseFloat(typed);
    return typed.trim() === '' || !Number.isFinite(n) || n <= 0 ? 0 : Math.round((n / shownRate) * 100) / 100;
  };

  // Each group, the categories in it, this month's spending and the last three months' middle.
  const groups = useMemo(() => {
    const chart = [...book.chart.values()];
    const lines = budgetLines(chart, business);
    const fieldsOf = new Map<string, Field[]>();
    for (const f of chart) {
      if (f.kind !== 'out' || f.nature !== 'expense' || (f.business && !business)) continue;
      if (f.budget !== 'yes' && f.budget !== 'own-line') continue;
      const key = spendingLine(f).key;
      fieldsOf.set(key, [...(fieldsOf.get(key) ?? []), f]);
    }
    const now = monthRange(month);
    const thisMonth = budgetActuals(book, now.from, now.to);
    const past = lastMonths(prevMonth(month), 3).map(m => { const r = monthRange(m); return budgetActuals(book, r.from, r.to); });
    const middle = (key: string) => {
      const xs = past.map(p => p.lines.find(l => l.key === key)?.actual ?? 0).sort((a, b) => a - b);
      return xs[1] ?? 0;
    };
    return lines.map(l => ({
      ...l,
      spent: thisMonth.lines.find(x => x.key === l.key)?.actual ?? 0,
      usual: middle(l.key),
      // A group of one category (Family Support) has none to limit apart.
      fields: (fieldsOf.get(l.key) ?? []).length > 1 ? fieldsOf.get(l.key)! : [],
    }));
  }, [book, business, month]);

  const [draft, setDraft] = useState<Draft>(() => ({
    lines: Object.fromEntries(groups.map(g => [g.key, { limit: budgetPlan.lines[g.key] ? shown(budgetPlan.lines[g.key].limit) : '', fixed: !!budgetPlan.lines[g.key]?.fixed }])),
    fields: Object.fromEntries(Object.entries(budgetPlan.fields).map(([code, v]) => [code, shown(v)])),
  }));
  const [open, setOpen] = useState<string | null>(null);
  // How many limits the plan sets: a new one only while there's room.
  const { access } = usePlan();
  const planOpen = opens(access, 'budget-plan');
  const most = limitsOf(access).categoryLimits;
  const filled = Object.values(draft.lines).filter(l => l.limit.trim() !== '').length
    + Object.values(draft.fields).filter(v => v.trim() !== '').length;
  const full = filled >= most;
  const setLine = (key: string, patch: Partial<Draft['lines'][string]>) =>
    setDraft(d => ({ ...d, lines: { ...d.lines, [key]: { ...(d.lines[key] ?? { limit: '', fixed: false }), ...patch } } }));
  const clean = (v: string) => { const x = v.replace(/[^\d.]/g, ''); return /^\d*\.?\d{0,2}$/.test(x) ? x : null; };

  const save = () => {
    const plan: BudgetPlan = { ...budgetPlan, lines: {}, fields: {} };
    for (const [key, l] of Object.entries(draft.lines)) {
      const limit = toRupees(l.limit);
      if (limit > 0) plan.lines[key] = { limit, ...(l.fixed ? { fixed: true } : {}) };
    }
    for (const [code, typed] of Object.entries(draft.fields)) {
      const limit = toRupees(typed);
      if (limit > 0) plan.fields[code] = limit;
    }
    saveBudgetPlan(plan);
    onClose();
  };

  const inputCls = 'w-full bg-zen-bg shadow-pressed border-none rounded-xl py-2 pl-7 pr-3 text-[14px] font-semibold text-premium-charcoal text-right tabular-nums outline-none focus:ring-1 focus:ring-sage';
  return (
    <Sheet title="Edit limits" icon="tune" onClose={onClose}>
      <p className="text-[13px] text-muted-taupe leading-snug -mt-2 mb-4">
        A monthly limit for each group you want to keep to; leave the rest empty.{planOpen ? ' Mark a group fixed when it\'s paid once a month, like rent or staff: it shows Paid or Due.' : ''}
      </p>
      {!planOpen && (
        <div className="mb-4 rounded-2xl bg-sand-light/70 px-4 py-3 text-[12px] text-premium-charcoal leading-relaxed">
          Free sets {most} limits, on groups or single categories. Essential sets every one, with fixed items and suggestions each month.{' '}
          <button type="button" onClick={() => { onClose(); openPlans('budget-plan'); }} className="font-semibold text-sage underline underline-offset-2">See Essential</button>
        </div>
      )}
      <ul className="space-y-1">
        {groups.map(g => {
          const l = draft.lines[g.key] ?? { limit: '', fixed: false };
          const fieldsOpen = open === g.key;
          const limitedFields = g.fields.filter(f => (draft.fields[f.code] ?? '') !== '').length;
          return (
            <li key={g.key} className="py-3 border-t border-premium-charcoal/[0.06] first:border-t-0">
              <div className="flex items-center gap-3">
                <label htmlFor={`${id}-${g.key}`} className="flex-1 min-w-0">
                  <span className="block text-[14px] font-semibold text-premium-charcoal truncate">{g.label}</span>
                  <span className="block text-[11px] text-muted-taupe tabular-nums">
                    {formatWhole(g.spent)} in {monthShort(month)}{g.usual > 0 ? ` · usually ${formatWhole(roundLimit(g.usual))}` : ''}
                  </span>
                </label>
                <span className="relative w-28 shrink-0">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-taupe text-[13px] pointer-events-none" aria-hidden="true">{symbol}</span>
                  <input
                    id={`${id}-${g.key}`}
                    type="text"
                    inputMode="decimal"
                    value={l.limit}
                    placeholder="None"
                    disabled={full && l.limit.trim() === ''}
                    onChange={e => { const v = clean(e.target.value); if (v !== null) setLine(g.key, { limit: v }); }}
                    className={`${inputCls} disabled:opacity-50`}
                  />
                </span>
              </div>
              <div className="flex items-center justify-between gap-3 mt-2">
                {planOpen ? (
                  <label className="inline-flex items-center gap-2 text-[12px] text-premium-charcoal">
                    <input type="checkbox" checked={l.fixed} onChange={e => setLine(g.key, { fixed: e.target.checked })} className="w-4 h-4 accent-[var(--sage)]" />
                    Fixed, paid once a month
                  </label>
                ) : <span />}
                {g.fields.length > 0 && (
                  <button type="button" onClick={() => setOpen(fieldsOpen ? null : g.key)} aria-expanded={fieldsOpen} className="text-[12px] font-semibold text-sage">
                    {fieldsOpen ? 'Hide categories' : limitedFields > 0 ? `Categories (${limitedFields})` : 'Categories'}
                  </button>
                )}
              </div>
              {fieldsOpen && (
                <ul className="mt-2 space-y-2 pl-3 border-l-2 border-sage-light">
                  {g.fields.map(f => (
                    <li key={f.code} className="flex items-center gap-3">
                      <label htmlFor={`${id}-${f.code}`} className="flex-1 min-w-0 text-[13px] text-premium-charcoal truncate">{fieldLabel(f)}</label>
                      <span className="relative w-28 shrink-0">
                        <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-taupe text-[13px] pointer-events-none" aria-hidden="true">{symbol}</span>
                        <input
                          id={`${id}-${f.code}`}
                          type="text"
                          inputMode="decimal"
                          value={draft.fields[f.code] ?? ''}
                          placeholder="None"
                          disabled={full && (draft.fields[f.code] ?? '').trim() === ''}
                          onChange={e => { const v = clean(e.target.value); if (v !== null) setDraft(d => ({ ...d, fields: { ...d.fields, [f.code]: v } })); }}
                          className={`${inputCls} disabled:opacity-50`}
                        />
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
      <button type="button" onClick={save} className={`${primaryButton} mt-4`}>Save limits</button>
    </Sheet>
  );
};

export default EditLimits;
