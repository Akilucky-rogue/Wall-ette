import { useMemo } from 'react';
import { useWallet } from '../../context/WalletContext';
import { reviewQuestions, reviewQueue } from '../../services/ledger/reviewQueue';

export interface ReviewSummary {
  /** Payees to sort and the one-time questions: the Review tab's badge. */
  questions: number;
  payees: number;
  /** Money still to sort, every month's, in rupees. */
  stillToSort: number;
  /** Entries waiting for evidence. */
  waiting: number;
}

/**
 * What Vault › Review is waiting on (services/ledger/reviewQueue.ts): the
 * Review tab's badge, the bell's weekly nudge and the phone's.
 */
export function useReviewSummary(): ReviewSummary {
  const { transactions, bookingOf, payeeRules } = useWallet();
  return useMemo(() => {
    const q = reviewQueue(transactions, bookingOf, payeeRules, '');
    return { questions: reviewQuestions(q), payees: q.payees, stillToSort: q.stillToSort, waiting: q.waiting.length };
  }, [transactions, bookingOf, payeeRules]);
}
