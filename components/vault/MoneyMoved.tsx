import React, { useLayoutEffect, useMemo, useState } from 'react';
import { AppScreen, type PayeeKind } from '../../types';
import { useWallet } from '../../context/WalletContext';
import { latestMonth, reviewQueue } from '../../services/ledger/reviewQueue';
import { localDay } from '../../utils/dates';
import { openAt, takeSection } from '../../utils/screenSection';
import ReviewPayees from './ReviewPayees';
import StillToSort from '../review/StillToSort';
import AwaitingEvidence from '../review/AwaitingEvidence';
import PayeeQuestions from '../review/PayeeQuestions';
import BetweenAccounts from '../review/BetweenAccounts';
import MatchedPairs from '../review/MatchedPairs';
import PayeeRules from '../review/PayeeRules';
import Garden from '../ui/Garden';
import { VaultHeader } from './VaultTabs';
import OwnOnly from './OwnOnly';
import { useVaultScope } from './vaultScope';
import { IS_WEB } from '../../utils/platform';

interface MoneyMovedProps {
  onNavigate: (screen: AppScreen) => void;
}

/**
 * Vault › Review (Money moved until 1.13.0; the owner's design from 1.15.0):
 * - Still to sort: unsorted money and money waiting for a document, and how
 *   much of the newest month is sorted; reports stay Provisional until it's
 *   all sorted (services/ledger/reviewQueue.ts).
 * - Payments out and credits in: one card per payee, one answer each.
 * - Awaiting evidence: an EMI, an FD's or bond's maturity, an insurer's
 *   credit or a card bill, each with its question.
 * - One question each for payees 1.14 left half-sorted.
 * - Between your accounts, Matched automatically (undo any), Your rules.
 * Back (App.tsx) returns to wherever it was opened from.
 */
const MoneyMoved: React.FC<MoneyMovedProps> = ({ onNavigate }) => {
  const scope = useVaultScope();
  const { transactions, bookingOf, payeeRules, formatWhole } = useWallet();
  // Pulse's "Sent to family" opens on the Family payees (from 1.8.0).
  const [only, setOnly] = useState<PayeeKind | null>(null);
  useLayoutEffect(() => { if (takeSection('family')) setOnly('family'); }, []);

  const month = useMemo(() => latestMonth(transactions, localDay().slice(0, 7)), [transactions]);
  const queue = useMemo(() => reviewQueue(transactions, bookingOf, payeeRules, month), [transactions, bookingOf, payeeRules, month]);
  // Unsorted entries that name no payee: Entries, on To review, every month.
  const openUnnamed = () => { openAt('toReview'); onNavigate(AppScreen.HISTORY); };
  const summary = <StillToSort queue={queue} formatWhole={formatWhole} onOpenUnnamed={openUnnamed} />;

  // Vault › Family or Shared: Review's questions are about your own entries (vault/OwnOnly.tsx).
  if (scope.kind !== 'personal') return <OwnOnly view="review" onNavigate={onNavigate} />;
  return (
    <div className={`relative flex h-auto min-h-page w-full flex-col max-w-[430px] md:max-w-2xl ${IS_WEB ? 'lg:max-w-6xl' : 'lg:max-w-4xl'} mx-auto overflow-x-hidden pb-32 lg:pb-12 bg-zen-bg`}>
      <Garden />
      <VaultHeader view="review" onNavigate={onNavigate} />
      {/* A computer (lg): what to decide on the left, the tally, matches and rules beside it. */}
      <div className={`max-w-2xl lg:max-w-none lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)] xl:grid-cols-[minmax(0,1fr)_minmax(0,25rem)] lg:items-start${IS_WEB ? ' lg:px-2' : ''}`}>
        <div className="min-w-0">
          <div className="px-6 pt-6 pb-4">
            <h1 className="text-premium-charcoal font-display font-bold text-[28px] leading-tight mb-3">Review your payments</h1>
            <p className="text-muted-taupe text-[14px] leading-relaxed">
              Say once what a payee is, and every payment to or from it follows. Until then its money waits apart, neither spending nor
              income. Your balance counts everything either way.
            </p>
            <div className="mt-4 lg:hidden">{summary}</div>
          </div>

          {/* Payments out to payees no rule covers yet, oldest first (services/review.ts, reconcile.ts) */}
          <ReviewPayees
            aged
            first={4}
            title="Payments out"
            note="Oldest first. One answer covers every payment to the payee."
            className="px-6 pb-2"
          />
          {/* Credits in from payees nothing goes out to */}
          <ReviewPayees
            direction="in"
            first={6}
            title="Credits in"
            note="One answer covers every credit from the payee."
            className="px-6 pt-4 pb-2"
          />
          <AwaitingEvidence items={queue.waiting} onNavigate={onNavigate} />
          <PayeeQuestions loanOrCard={queue.loanOrCard} insurers={queue.insurers} />
        </div>

        {/* The side column on a computer; below the list on a phone. */}
        <div className="min-w-0 lg:pt-6">
          <div className="hidden lg:block px-6">{summary}</div>
          <BetweenAccounts onNavigate={onNavigate} />
          <MatchedPairs month={month} />
          <PayeeRules only={only} onShowAll={() => setOnly(null)} />
        </div>
      </div>
    </div>
  );
};

export default MoneyMoved;
