import React from 'react';
import { AppScreen } from '../types';
import { IS_WEB } from '../utils/platform';
import { TopBarRow } from './HomeBar';
import { PillSwitch } from './ui/PillSwitch';

/**
 * Vault's four views, as a pill like Home's Personal | Family | Shared (from
 * the 3 Dec 2026 review):
 * - Flow: your entries (Entries until then);
 * - Review: what payments were, oldest first (Money moved until then);
 * - Story: the month told (half of the old Flow);
 * - Goals: the savings goal and budgets (the old Flow's other half).
 * Each is its own screen, as Home's modes are, and the pill switches between
 * them in place (App.tsx's VAULT_VIEWS).
 */
export type VaultView = 'flow' | 'review' | 'story' | 'goals';

export const VAULT_VIEWS: readonly { view: VaultView; label: string; screen: AppScreen }[] = [
  { view: 'flow', label: 'Flow', screen: AppScreen.HISTORY },
  { view: 'review', label: 'Review', screen: AppScreen.MONEY_MOVED },
  { view: 'story', label: 'Story', screen: AppScreen.INCOME_INSIGHTS },
  { view: 'goals', label: 'Goals', screen: AppScreen.GOALS },
];

export const VaultTabs: React.FC<{ view: VaultView; onNavigate: (screen: AppScreen) => void; className?: string }> = ({ view, onNavigate, className = '' }) => (
  <PillSwitch
    group="vault"
    label="Vault"
    choices={VAULT_VIEWS.map(v => ({ key: v.view, label: v.label }))}
    value={view}
    onPick={key => onNavigate(VAULT_VIEWS.find(v => v.view === key)!.screen)}
    className={`w-full md:max-w-md ${className}`}
  />
);

/**
 * The top of Vault's views: the title with Ask Wall-ette, the bell and
 * Account (on desktops, the web app's Personal | Family | Shared and the
 * bell), then the pill.
 */
export const VaultHeader: React.FC<{ view: VaultView; onNavigate: (screen: AppScreen) => void; children?: React.ReactNode }> = ({ view, onNavigate, children }) => (
  <header className="page-head sticky top-0 z-30 bg-zen-bg/90 backdrop-blur-xl px-6 pt-6 pb-3 lg:px-8">
    <TopBarRow
      className="mb-3"
      mode={IS_WEB ? 'personal' : undefined}
      modeFrom="lg"
      onNavigate={onNavigate}
      lead={<h1 className="text-premium-charcoal text-[22px] lg:text-[26px] font-display font-bold tracking-tight leading-tight">Vault</h1>}
    />
    <VaultTabs view={view} onNavigate={onNavigate} />
    {children}
  </header>
);
