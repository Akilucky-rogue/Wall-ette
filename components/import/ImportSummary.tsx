import React from 'react';
import { AppScreen } from '../../types';
import ReviewPayees from '../vault/ReviewPayees';
import { ReceiptCard, ImportSteps } from './parts';
import type { ImportModel } from './useImport';

/** The last step: what the import did, and the payments it leaves to name. */
const ImportSummary: React.FC<{ m: ImportModel; onNavigate: (screen: AppScreen) => void }> = ({ m, onNavigate }) => {
  const { formatAmount, handleDiscard, importedIds, receipt, toReviewAfter } = m;
  if (!receipt) return null;
  return (
    <div className="space-y-6 animate-slide-up">
        <ImportSteps current={4} />
        <ReceiptCard receipt={receipt} money={formatAmount} heading={receipt.added > 0 ? 'Imported' : receipt.opening !== undefined ? 'Opening balance set' : receipt.marked ? 'Entries updated' : 'Nothing new to add'} />

        {/* The payments this statement leaves to review */}
        {toReviewAfter.length > 0 && (
            <section aria-labelledby="review-title">
                <h3 id="review-title" className="font-display text-[20px] font-bold text-premium-charcoal px-1">What were these payments?</h3>
                <p className="text-muted-taupe text-[13px] leading-relaxed mt-1 mb-4 px-1">
                    {toReviewAfter.length === 1 ? 'One payee' : `${toReviewAfter.length} payees`} in this statement {toReviewAfter.length === 1 ? 'is a transfer' : 'are transfers'} Wall-ette can't name. Until you say what they were, they wait apart, neither spending nor income; your answer covers every payment to that payee, now and in later statements.
                </p>
                <ReviewPayees onlyIds={importedIds} first={5} />
            </section>
        )}
        {/* Credits from payees nothing goes to (1.15.0): neither income nor spending until sorted */}
        <ReviewPayees
            direction="in"
            onlyIds={importedIds}
            first={5}
            title="Money in to sort"
            note="Credits from payees Wall-ette can't name. One answer covers every credit from the payee."
        />

        <div className="flex gap-3">
            <button
                onClick={() => onNavigate(AppScreen.DASHBOARD)}
                className="flex-1 bg-sage text-white font-semibold py-3.5 rounded-full shadow-soft active:scale-[0.99] transition-transform"
            >
                Done
            </button>
            <button
                onClick={handleDiscard}
                className="flex-1 bg-white text-sage border border-sage/30 font-semibold py-3.5 rounded-full shadow-soft active:scale-[0.99] transition-transform"
            >
                Import another
            </button>
        </div>
    </div>
  );
};

export default ImportSummary;
