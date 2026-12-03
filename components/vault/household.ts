import { useEffect, useMemo, useState } from 'react';
import { useFamily } from '../../context/FamilyContext';
import { db } from '../../services/firebase';
import { listenMonthsFrom, type FamilyMonth } from '../../services/familyStore';
import { planFromBudgets } from '../../services/ledger/budget';
import { householdMonth, type MemberStatements, type MonthStatements } from '../../services/ledger/snapshots';
import type { TaxPack } from '../../services/taxPack';
import { localDay } from '../../utils/dates';
import { log } from '../../utils/log';
import type { ScopeStatements } from './vaultScope';
import { stepMonth, thisMonth } from './vaultMonth';

const NO_TAX: ReadonlyMap<string, TaxPack> = new Map();

/**
 * Vault › Family: the household's statements, a month at a time, from the
 * months its members share (services/ledger/snapshots.ts householdMonth):
 * everyone's cash flow added up with what moved between them taken out,
 * the household's budgets (the family's, set by its owner) against it, and
 * net worth from the members who switched theirs on. Listened to only while
 * Vault shows the family (`on`).
 */
export function useHouseholdStatements(on: boolean): ScopeStatements | null {
  const { family, ready } = useFamily();
  const familyId = on && ready ? family?.id ?? null : null;
  const [docs, setDocs] = useState<FamilyMonth[] | null>(null);
  useEffect(() => {
    setDocs(null);
    if (!familyId) return;
    // A year back, for net worth's 12 months.
    return listenMonthsFrom(db, familyId, stepMonth(thisMonth(), -12), setDocs, e => {
      log.warn('Family months:', (e as { code?: string }).code || e.message);
      setDocs([]);
    });
  }, [familyId]);
  const budgets = family?.budgets;
  const name = family?.name;
  return useMemo(() => {
    if (!on || !familyId) return null;
    const byMonth = new Map<string, MemberStatements[]>();
    for (const d of docs ?? []) {
      if (!d.st) continue;
      const list = byMonth.get(d.month);
      if (list) list.push(d.st); else byMonth.set(d.month, [d.st]);
    }
    // The household's budgets are by category, in paise (1.10.0): read as the plan's lines.
    const plan = planFromBudgets(Object.fromEntries(Object.entries(budgets ?? {}).map(([k, v]) => [k, v / 100])));
    const today = localDay();
    const months = new Map<string, MonthStatements>();
    for (const [m, list] of byMonth) {
      const st = householdMonth(list, plan, m, today);
      if (st) months.set(m, st);
    }
    return {
      kind: 'family', who: name ?? 'Family', level: 'summary', months, tax: NO_TAX,
      loaded: docs !== null, older: docs !== null && docs.length > 0 && months.size === 0,
    };
  }, [on, familyId, docs, budgets, name]);
}
