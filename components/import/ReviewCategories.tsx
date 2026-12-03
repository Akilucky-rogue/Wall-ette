import React from 'react';
import { TransactionType } from '../../types';
import { rowName, StatusLine } from './parts';
import type { ImportModel } from './useImport';

/** The review, then: the rows to import and their categories. */
const ReviewCategories: React.FC<{ m: ImportModel }> = ({ m }) => {
  const { balanceStatus, categoryStatus, currentPage, duplicateIds, extractedData, flipAllTypes, handleDiscard, openEditModal, paginatedData, selectedIds, setReviewStep, toggleAll, toggleSelection, totalPages } = m;
  return (
    <>
    <div className="mb-4 space-y-2">
        <StatusLine label="Categories" tone={categoryStatus.tone} text={categoryStatus.text} />
        <StatusLine label="Balance check" tone={balanceStatus.tone} text={balanceStatus.text}
            action={<button onClick={() => setReviewStep('balance')} className="shrink-0 text-[12px] font-semibold text-sage">Review</button>} />
    </div>
    <div className="flex justify-between items-end mb-6 px-2">
        <div>
            <h3 className="text-premium-charcoal text-lg font-display font-bold">Review categories</h3>
            <p className="text-muted-taupe text-xs mt-1">
                {selectedIds.size} of {extractedData.length} rows ticked to import. Tap a row to change its category.
            </p>
        </div>
        <button onClick={handleDiscard} className="text-rose text-[13px] font-semibold pb-1">Discard</button>
    </div>
    <div className="flex items-center justify-between mb-4 px-2">
         <div className="flex items-center gap-4">
             <button 
                onClick={toggleAll}
                className="text-[10px] font-bold uppercase tracking-wider text-sage hover:text-sage/80"
             >
                {selectedIds.size === extractedData.length ? 'Deselect All' : 'Select All'}
             </button>
             <button 
                onClick={flipAllTypes}
                className="text-[10px] font-bold uppercase tracking-wider text-blue-500 hover:text-blue-600 flex items-center gap-1"
                title="If balance looks wrong, flip Income/Expense types"
             >
                <span className="material-symbols-outlined text-[12px]">swap_vert</span>
                Flip types
             </button>
         </div>

         {/* Pagination indicator */}
         {totalPages > 1 && (
             <span className="text-[10px] text-muted-taupe">
                 Page {currentPage} of {totalPages}
             </span>
         )}
    </div>

    <div className="space-y-3 pb-40">
        {paginatedData.map((t) => {
            const isDuplicate = duplicateIds.has(t.id);
            return (
            <div 
                key={t.id} 
                onClick={() => toggleSelection(t.id)}
                className={`p-4 rounded-3xl border flex items-center justify-between transition-all cursor-pointer relative ${
                    isDuplicate 
                        ? (selectedIds.has(t.id) ? 'bg-blue-50 border-blue-300 shadow-soft' : 'bg-blue-50/50 border-blue-200 opacity-70')
                        : (selectedIds.has(t.id) ? 'bg-white border-sage/30 shadow-soft' : 'bg-gray-50 border-transparent opacity-60')
                }`}
            >
                {/* Duplicate badge */}
                {isDuplicate && (
                    <div className="absolute -top-2 -right-2 bg-blue-500 text-white text-[9px] font-bold px-2 py-0.5 rounded-full uppercase tracking-wider shadow-sm">
                        Duplicate
                    </div>
                )}

                <div className="flex items-center gap-3 overflow-hidden">
                    <button
                        type="button"
                        role="checkbox"
                        aria-checked={selectedIds.has(t.id)}
                        aria-label={`Import ${rowName(t)}`}
                        onClick={(e) => { e.stopPropagation(); toggleSelection(t.id); }}
                        className={`shrink-0 w-6 h-6 rounded-full border flex items-center justify-center transition-colors ${
                        selectedIds.has(t.id) 
                            ? (isDuplicate ? 'bg-blue-500 border-blue-500' : 'bg-sage border-sage')
                            : 'bg-transparent border-gray-300'
                    }`}>
                        {selectedIds.has(t.id) && <span className="material-symbols-outlined text-white text-[14px]" aria-hidden="true">check</span>}
                    </button>

                    <div className={`shrink-0 w-10 h-10 rounded-2xl flex items-center justify-center ${t.type === TransactionType.EXPENSE ? 'bg-rose-light text-rose' : 'bg-sage-light text-sage'}`}>
                        <span className="material-symbols-outlined text-[20px]">
                            {t.type === TransactionType.EXPENSE ? 'arrow_downward' : 'arrow_upward'}
                        </span>
                    </div>
                    <div className="min-w-0">
                        <p className="text-premium-charcoal font-semibold text-[14px] truncate">{t.merchant}</p>
                        <div className="flex items-center gap-2">
                            <span className="text-[10px] bg-gray-100 text-muted-taupe px-2 py-0.5 rounded-full uppercase tracking-wide">{m.categoryOf(t)}</span>
                            <span className="text-[10px] text-muted-taupe">{t.date}</span>
                        </div>
                    </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                    <button
                        type="button"
                        onClick={(e) => openEditModal(t, e)}
                        className="w-8 h-8 rounded-full bg-gray-100 hover:bg-gray-200 flex items-center justify-center transition-colors"
                        aria-label={`Edit ${rowName(t)}`}
                        title="Edit transaction"
                    >
                        <span className="material-symbols-outlined text-[16px] text-muted-taupe" aria-hidden="true">edit</span>
                    </button>
                    <div className="text-right">
                        <p className={`font-semibold tabular-nums ${t.type === TransactionType.EXPENSE ? 'text-rose' : 'text-sage'}`}>
                            {t.type === TransactionType.EXPENSE ? '-' : '+'}₹{t.amount.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </p>
                    </div>
                </div>
            </div>
        )})}
    </div>

    </>
  );
};

export default ReviewCategories;
