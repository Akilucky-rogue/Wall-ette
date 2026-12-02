import React from 'react';
import { AppScreen } from '../types';
import { tick } from '../utils/haptics';
import { IS_WEB } from '../utils/platform';
import { TopBarRow } from './HomeBar';

/**
 * Vault's three views (from 1.13.0): your entries, Flow (the story of your
 * money, with budgets; one of Home's quick services until then) and Money
 * moved (checking what payments were; in Account → Your data until then).
 * Each is its own screen, as Home's Personal and Family are, and the tabs
 * switch between them in place (App.tsx's VAULT_VIEWS).
 */
export type VaultView = 'entries' | 'flow' | 'moved';

export const VAULT_VIEWS: readonly { view: VaultView; label: string; screen: AppScreen }[] = [
  { view: 'entries', label: 'Entries', screen: AppScreen.HISTORY },
  { view: 'flow', label: 'Flow', screen: AppScreen.INCOME_INSIGHTS },
  { view: 'moved', label: 'Money moved', screen: AppScreen.MONEY_MOVED },
];

/** The views as tabs: a word each, the chosen one underlined. */
export const VaultTabs: React.FC<{ view: VaultView; onNavigate: (screen: AppScreen) => void; className?: string }> = ({ view, onNavigate, className = '' }) => (
  <div role="tablist" aria-label="Vault" className={`flex gap-5 border-b border-premium-charcoal/[0.08] ${className}`}>
    {VAULT_VIEWS.map(v => {
      const on = v.view === view;
      return (
        <button
          key={v.view}
          role="tab"
          aria-selected={on}
          onClick={() => { if (!on) { tick(); onNavigate(v.screen); } }}
          className={`relative -mb-px pb-2.5 pt-1 text-[14px] font-semibold transition-colors ${on ? 'text-premium-charcoal' : 'text-muted-taupe hover:text-premium-charcoal'}`}
        >
          {v.label}
          <span className={`absolute inset-x-0 bottom-0 h-[3px] rounded-full ${on ? 'bg-sage' : 'bg-transparent'}`} aria-hidden="true" />
        </button>
      );
    })}
  </div>
);

/**
 * The top of Flow and Money moved: Vault's title, as Entries has it (in the
 * web app with Personal and Family and the bell), then the views.
 */
export const VaultHeader: React.FC<{ view: VaultView; onNavigate: (screen: AppScreen) => void }> = ({ view, onNavigate }) => (
  <header className={`page-head sticky top-0 z-30 bg-zen-bg/90 backdrop-blur-xl px-6 pt-6${IS_WEB ? ' lg:px-8' : ''}`}>
    {IS_WEB ? (
      <TopBarRow
        className="mb-3"
        mode="personal"
        onNavigate={onNavigate}
        lead={<h1 className="text-premium-charcoal text-[22px] lg:text-[26px] font-display font-bold tracking-tight leading-tight">Vault</h1>}
      />
    ) : (
      <h1 className="text-premium-charcoal text-[22px] font-display font-bold tracking-tight leading-tight mb-3">Vault</h1>
    )}
    <VaultTabs view={view} onNavigate={onNavigate} />
  </header>
);
