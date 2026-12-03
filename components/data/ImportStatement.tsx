import React from 'react';
import { AppScreen } from '../../types';
import Garden from '../ui/Garden';
import BankSetup from '../import/BankSetup';
import { ImportProcessing, ImportSteps } from '../import/parts';
import { useImport } from '../import/useImport';
import ChooseStatement from '../import/ChooseStatement';
import ImportSummary from '../import/ImportSummary';
import ReadDocument from '../import/ReadDocument';
import ReviewBalance from '../import/ReviewBalance';
import ReviewCategories from '../import/ReviewCategories';
import EditRow from '../import/EditRow';
import ReviewFooter from '../import/ReviewFooter';

interface ImportStatementProps {
    onNavigate: (screen: AppScreen) => void;
}

/**
 * Import a statement, in five steps: the format, the statement (or setting
 * up a bank Wall-ette can't read yet), the balance check, the categories,
 * and the summary. The state and what each step does are in
 * import/useImport.ts; each step's screen is in its own file there.
 */
const ImportStatement: React.FC<ImportStatementProps> = ({ onNavigate }) => {
  const m = useImport();
  const { stage, reviewStep, receipt, setup, setupRun, user, editingTx, loadingMessage, cancelSetup, finishSetup, formatAmount } = m;

  return (
    <div className="relative flex min-h-page w-full flex-col max-w-[430px] md:max-w-2xl mx-auto overflow-x-hidden pb-24 bg-zen-bg">
      <Garden />
      {/* Eco & Indian decorative elements */}

      <div className="flex items-center gap-2 bg-zen-bg/85 backdrop-blur-md px-5 pt-6 pb-3 page-head sticky top-0 z-30">
        <button
          onClick={() => onNavigate(AppScreen.DASHBOARD)}
          className="w-10 h-10 -ml-2 flex items-center justify-center rounded-full text-premium-charcoal hover:bg-white/70 transition-colors"
          aria-label="Back to Home"
        >
          <span className="material-symbols-outlined text-[24px]" aria-hidden="true">arrow_back</span>
        </button>
        <h2 className="text-premium-charcoal text-[22px] font-display font-bold tracking-tight leading-tight flex-1 truncate">Import a statement</h2>
      </div>

      <div className="flex flex-col px-6 py-6 flex-1">
        
        {stage === 'IDLE' && <ChooseStatement m={m} onNavigate={onNavigate} />}

        {stage === 'DONE' && receipt && <ImportSummary m={m} onNavigate={onNavigate} />}

        {stage === 'PROCESSING' && <ImportProcessing loadingMessage={loadingMessage} />}

        {stage === 'DOCUMENT' && <ReadDocument m={m} onNavigate={onNavigate} />}

        {stage === 'SETUP' && setup && (
            <div className="flex flex-col animate-slide-up">
                <ImportSteps current={1} />
                <BankSetup
                    key={setupRun}
                    start={setup}
                    canSave={!!user}
                    money={formatAmount}
                    onCancel={cancelSetup}
                    onDone={r => { void finishSetup(r); }}
                />
            </div>
        )}

        {stage === 'REVIEW' && (
            <div className="flex flex-col h-full animate-slide-up">
                <ImportSteps current={reviewStep === 'balance' ? 2 : 3} />
                {reviewStep === 'balance' ? <ReviewBalance m={m} /> : <ReviewCategories m={m} />}

                {/* Edit Modal */}
                {editingTx && <EditRow m={m} />}

                <ReviewFooter m={m} />
            </div>
        )}
      </div>
    </div>
  );
};

export default ImportStatement;
