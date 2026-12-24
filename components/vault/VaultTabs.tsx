import React, { useEffect, useId } from 'react';
import { AppScreen } from '../../types';
import { useReviewSummary } from '../review/useReviewSummary';
import { TopBarRow } from '../home/HomeBar';
import { PillSwitch } from '../ui/PillSwitch';
import { useFamily } from '../../context/FamilyContext';
import { isLive, useShared } from '../../context/SharedContext';
import { LEVEL_NAMES } from '../../services/shareTypes';
import { setVaultScope, useVaultScope } from './vaultScope';
import { tick } from '../../utils/haptics';

/**
 * Vault's views, as a pill like Home's Personal | Family | Shared (the
 * owner's 1.15.0 designs):
 * - Entries: your entries, a month at a time;
 * - Cash flow: money in, spending, and where the surplus went;
 * - Budget: spending against limits by group, the savings goal and Left to
 *   spend (Goals until 1.15.0);
 * - Net worth: what you own and owe, and how it changed;
 * - Review: what payments were, and what's waiting for evidence, with a
 *   count of the questions waiting.
 * Each is its own screen, as Home's modes are, and the pill switches between
 * them in place (App.tsx's VAULT_VIEWS). All five fit a phone from 353px, with
 * Review's count (24 Dec 2026; until then the count, and on the narrowest
 * phones Review itself, was past the edge up to 412px). On narrower ones, and
 * with large text, the pill scrolls, its edge fading where there's more.
 * Story moved to Pulse.
 */
export type VaultView = 'entries' | 'cashflow' | 'budget' | 'networth' | 'review';

export const VAULT_VIEWS: readonly { view: VaultView; label: string; screen: AppScreen }[] = [
  { view: 'entries', label: 'Entries', screen: AppScreen.HISTORY },
  { view: 'cashflow', label: 'Cash flow', screen: AppScreen.CASH_FLOW },
  { view: 'budget', label: 'Budget', screen: AppScreen.GOALS },
  { view: 'networth', label: 'Net worth', screen: AppScreen.NET_WORTH },
  { view: 'review', label: 'Review', screen: AppScreen.MONEY_MOVED },
];

export const VaultTabs: React.FC<{ view: VaultView; onNavigate: (screen: AppScreen) => void; className?: string }> = ({ view, onNavigate, className = '' }) => {
  // Review's questions: a payee to sort, a "Loan or card", an insurer's kind (services/ledger/reviewQueue.ts).
  const waiting = useReviewSummary().questions;
  return (
    <PillSwitch
      group="vault"
      label="Vault"
      choices={VAULT_VIEWS.map(v => ({ key: v.view, label: v.label, ...(v.view === 'review' ? { badge: waiting } : {}) }))}
      value={view}
      onPick={key => onNavigate(VAULT_VIEWS.find(v => v.view === key)!.screen)}
      scroll
      // A phone: 8px past the page's edges and the least room each choice can
      // do with, so all five fit from 353px, Review's count too; wider
      // phones share out what's spare.
      className={`-mx-2 w-[calc(100%+1rem)] md:mx-0 md:w-full md:max-w-xl ${className}`}
      itemClassName="px-1 text-[12px] leading-5 min-[375px]:text-[13px] min-h-[36px]"
    />
  );
};

/**
 * Whose statements Vault shows (the owner's 1.15.0 designs): Personal, your
 * own; Family, the household's; Shared, someone who shares with you (with
 * how many, and which, when there's more than one). Only the ones you have:
 * with neither a family nor a share, no switch. It changes what Vault's
 * statements show (vault/vaultScope.ts), so from 1.15.1 it sits at the top
 * of Cash flow, Budget and Net worth (VaultFrame's `scope`), not in the top
 * bar: Vault's top is the same for everyone, and Entries and Review, which
 * are always your own, have no switch to lead nowhere (the owner, 6 Dec).
 */
export const VaultScopeSwitch: React.FC = () => {
  const scope = useVaultScope();
  const { family } = useFamily();
  const { seen, loaded } = useShared();
  const id = useId();
  const live = seen.filter(s => isLive(s));
  // A family left, or a share ended or stopped: back to your own.
  useEffect(() => {
    if (scope.kind === 'family' && !family) setVaultScope({ kind: 'personal' });
    if (scope.kind === 'shared' && loaded && !live.some(s => s.id === scope.shareId)) setVaultScope({ kind: 'personal' });
  }, [scope, family, loaded, live]);
  const choices = [
    { key: 'personal', label: 'Personal' },
    ...(family ? [{ key: 'family', label: 'Family' }] : []),
    ...(live.length ? [{ key: 'shared', label: 'Shared', ...(live.length > 1 ? { badge: live.length } : {}) }] : []),
  ];
  if (choices.length < 2) return null;
  return (
    <div className="flex flex-wrap items-center gap-2 min-w-0 mb-4">
      <PillSwitch
        group="vault-scope"
        kind="radio"
        label="Whose statements: your own, your family's, or someone who shares with you"
        choices={choices}
        value={scope.kind}
        onPick={key => setVaultScope(key === 'shared' ? { kind: 'shared', shareId: live[0].id } : { kind: key as 'personal' | 'family' })}
        className="shrink-0"
        itemClassName="md:flex-none px-3.5 text-[13px] md:text-[12px] min-h-[36px] md:min-h-[32px]"
      />
      {scope.kind === 'shared' && live.length > 1 && (
        <>
          <label htmlFor={`${id}-share`} className="sr-only">Whose statements</label>
          <select
            id={`${id}-share`}
            value={scope.shareId}
            onChange={e => { tick(); setVaultScope({ kind: 'shared', shareId: e.target.value }); }}
            className="min-w-0 max-w-[14rem] bg-white border border-premium-charcoal/[0.08] rounded-full px-3 py-1.5 text-[12px] font-semibold text-premium-charcoal"
          >
            {live.map(s => <option key={s.id} value={s.id}>{s.ownerName} · {LEVEL_NAMES[s.level]}</option>)}
          </select>
        </>
      )}
    </div>
  );
};

/**
 * The top of Vault's views, the same for everyone: the title with Ask
 * Wall-ette, the bell and Account, then the pill.
 */
export const VaultHeader: React.FC<{ view: VaultView; onNavigate: (screen: AppScreen) => void; children?: React.ReactNode }> = ({ view, onNavigate, children }) => (
  <header className="page-head sticky top-0 z-30 bg-zen-bg/90 backdrop-blur-xl px-6 pt-6 pb-3 lg:px-8">
    <TopBarRow
      className="mb-3"
      onNavigate={onNavigate}
      lead={<h1 className="text-premium-charcoal text-[22px] lg:text-[26px] font-display font-bold tracking-tight leading-tight">Vault</h1>}
    />
    <VaultTabs view={view} onNavigate={onNavigate} />
    {children}
  </header>
);
