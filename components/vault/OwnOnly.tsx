import React from 'react';
import { AppScreen } from '../../types';
import { useShared } from '../../context/SharedContext';
import { ScopeNote, VaultFrame } from './parts';
import { setVaultScope, useScopeStatements, useVaultScope } from './vaultScope';
import type { VaultView } from './VaultTabs';

/**
 * Vault's Entries and Review in Family or Shared: entries are each member's
 * or the sharer's own (Home › Family and Home › Shared list them, as much
 * as they share), and Review's questions are about your own entries.
 */
const OwnOnly: React.FC<{ view: Extract<VaultView, 'entries' | 'review'>; onNavigate: (screen: AppScreen) => void }> = ({ view, onNavigate }) => {
  const scope = useVaultScope();
  const other = useScopeStatements();
  const { setViewing } = useShared();
  const who = other?.who ?? (scope.kind === 'family' ? 'The family' : 'They');
  if (view === 'review') {
    return (
      <VaultFrame view={view} onNavigate={onNavigate}>
        <ScopeNote action={{ label: 'Show mine', onClick: () => setVaultScope({ kind: 'personal' }) }}>
          Review's questions are about your own entries. {scope.kind === 'family' ? "The household's" : `${who}'s`} cash flow, budget and net worth are in the views beside it.
        </ScopeNote>
      </VaultFrame>
    );
  }
  const open = () => {
    if (scope.kind === 'shared') { setViewing(scope.shareId); onNavigate(AppScreen.SHARED); } else onNavigate(AppScreen.FAMILY);
  };
  return (
    <VaultFrame view={view} onNavigate={onNavigate}>
      <ScopeNote action={{ label: scope.kind === 'family' ? 'Open Home › Family' : `Open what ${who} shares`, onClick: open }}>
        {scope.kind === 'family'
          ? "Each member's entries, as much as they share, are on Home › Family."
          : other?.level === 'entries' ? `${who}'s entries are on Home › Shared, with their notes and your questions.` : `${who} doesn't share every entry.`}
      </ScopeNote>
    </VaultFrame>
  );
};

export default OwnOnly;
