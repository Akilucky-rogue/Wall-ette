import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { useShared, isLive } from '../../context/SharedContext';
import { db } from '../../services/firebase';
import { listenCopy } from '../../services/shareStore';
import type { CopyDoc, Level, ShareStatements, ShareTaxPack } from '../../services/shareTypes';
import type { MonthStatements } from '../../services/ledger/snapshots';
import type { TaxPack } from '../../services/taxPack';
import { log } from '../../utils/log';
import { useHouseholdStatements } from './household';

/**
 * Whose statements Vault shows (the owner's 1.15.0 designs: Personal |
 * Family | Shared): your own, from your ledger; the household's (members
 * who share with the family; moves between them cancel out); or someone
 * who shares with you, from the copy their device keeps (Shared's
 * statements, services/ledger/snapshots.ts). One scope for every view, kept
 * while the app is open, as the month is (vaultMonth.ts).
 */
export type VaultScope = { kind: 'personal' } | { kind: 'family' } | { kind: 'shared'; shareId: string };

let scope: VaultScope = { kind: 'personal' };
const listeners = new Set<() => void>();
const subscribe = (on: () => void) => {
  listeners.add(on);
  return () => { listeners.delete(on); };
};
const current = () => scope;

export function setVaultScope(next: VaultScope): void {
  if (next.kind === scope.kind && (next.kind !== 'shared' || (scope.kind === 'shared' && scope.shareId === next.shareId))) return;
  scope = next;
  for (const on of listeners) on();
}

export const useVaultScope = (): VaultScope => useSyncExternalStore(subscribe, current, current);

// ── A share's copy, listened to once however many views read it ─────────────

interface CopyState { docs: Map<string, CopyDoc> | null; users: number; stop?: () => void }
const copies = new Map<string, CopyState>();
const copyListeners = new Set<() => void>();
const copyVersion = { n: 0 };
const bump = () => { copyVersion.n++; for (const on of copyListeners) on(); };

function useCopy(shareId: string | null): Map<string, CopyDoc> | null {
  useSyncExternalStore(
    on => { copyListeners.add(on); return () => { copyListeners.delete(on); }; },
    () => copyVersion.n,
    () => copyVersion.n,
  );
  useEffect(() => {
    if (!shareId) return;
    let s = copies.get(shareId);
    if (!s) { s = { docs: null, users: 0 }; copies.set(shareId, s); }
    s.users++;
    if (!s.stop) {
      const state = s;
      state.stop = listenCopy(db, shareId, docs => { state.docs = docs; bump(); },
        e => { log.warn('Shared copy:', (e as { code?: string }).code || e.message); state.docs = state.docs ?? new Map(); bump(); });
    }
    return () => {
      const st = copies.get(shareId);
      if (!st) return;
      st.users--;
      if (st.users <= 0) { st.stop?.(); copies.delete(shareId); }
    };
  }, [shareId]);
  return shareId ? copies.get(shareId)?.docs ?? null : null;
}

/** What Vault shows when it isn't your own: each month's statements, whose they are, and how far they go. */
export interface ScopeStatements {
  kind: 'family' | 'shared';
  /** "Asha" (shared), or the family's name. */
  who: string;
  /** A share's level (the household's are Summary). */
  level: Level;
  /** Each month the copy holds, by YYYY-MM. */
  months: ReadonlyMap<string, MonthStatements>;
  /** The copy has arrived (or failed). */
  loaded: boolean;
  /** Tax packs by financial year (April), at Every entry. */
  tax: ReadonlyMap<string, TaxPack>;
  /** Nothing in it is from 1.15.0's ledger yet: their app writes the older copy. */
  older: boolean;
}

/** The statements of the scope Vault shows; null for your own. */
export function useScopeStatements(): ScopeStatements | null {
  const s = useVaultScope();
  const { seen } = useShared();
  const share = s.kind === 'shared' ? seen.find(x => x.id === s.shareId && isLive(x)) ?? null : null;
  const docs = useCopy(share ? share.id : null);
  const household = useHouseholdStatements(s.kind === 'family');
  return useMemo(() => {
    if (s.kind === 'family') return household;
    if (s.kind !== 'shared') return null;
    const months = new Map<string, MonthStatements>();
    const tax = new Map<string, TaxPack>();
    for (const d of docs?.values() ?? []) {
      if (d.kind === 'statements') months.set((d as ShareStatements).month, (d as ShareStatements).st);
      if (d.kind === 'tax') tax.set((d as ShareTaxPack).fy, (d as ShareTaxPack).pack);
    }
    return {
      kind: 'shared', who: share?.ownerName ?? 'Shared', level: share?.level ?? 'balances', months, tax,
      loaded: docs !== null, older: docs !== null && docs.size > 0 && months.size === 0,
    };
  }, [s, share, docs, household]);
}

/** The months a scope holds, newest last; [] for your own. */
export const scopeMonths = (st: ScopeStatements | null): string[] => (st ? [...st.months.keys()].sort() : []);

/** The months a scope holds as entries' days, for the month Vault opens on (vaultMonth.ts). */
export const scopeEntries = (st: ScopeStatements): { date: string }[] => [...st.months.keys()].map(m => ({ date: `${m}-01` }));
