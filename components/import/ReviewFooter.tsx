import React from 'react';
import type { ImportModel } from './useImport';

/** The review's foot: the pages of rows, and Continue or Import. */
const ReviewFooter: React.FC<{ m: ImportModel }> = ({ m }) => {
  const { accountPlan, canUpdate, confirmImport, currentPage, nothingToAdd, reviewStep, secondAccount, selectedIds, setCurrentPage, setReviewStep, totalPages } = m;
  return (
    <>
      {/* The page shows solid behind the pager and the button, fading
          out only above them, so rows scrolling underneath don't
          show through between the page numbers. */}
      <div className="fixed bottom-0 left-0 right-0 lg:left-[240px] px-6 pt-10 pb-[calc(1.5rem_+_var(--sab))] bg-gradient-to-t from-zen-bg via-zen-bg via-75% to-transparent z-50 max-w-[430px] md:max-w-2xl mx-auto">
          {/* Pagination controls */}
          {reviewStep === 'categories' && totalPages > 1 && (
              <div className="flex items-center justify-center gap-3 mb-4">
                  <button
                      onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                      disabled={currentPage === 1}
                      className="w-10 h-10 rounded-full bg-white border border-gray-200 flex items-center justify-center disabled:opacity-40 disabled:cursor-not-allowed shadow-sm"
                  >
                      <span className="material-symbols-outlined text-[18px] text-premium-charcoal">chevron_left</span>
                  </button>

                  <div className="flex items-center gap-1">
                      {Array.from({ length: Math.min(5, totalPages) }, (_, i) => {
                          let pageNum: number;
                          if (totalPages <= 5) {
                              pageNum = i + 1;
                          } else if (currentPage <= 3) {
                              pageNum = i + 1;
                          } else if (currentPage >= totalPages - 2) {
                              pageNum = totalPages - 4 + i;
                          } else {
                              pageNum = currentPage - 2 + i;
                          }
                          return (
                              <button
                                  key={pageNum}
                                  onClick={() => setCurrentPage(pageNum)}
                                  className={`w-8 h-8 rounded-full text-sm font-semibold transition-all ${currentPage === pageNum ? 'bg-sage text-white' : 'bg-white text-muted-taupe hover:bg-gray-100'}`}
                              >
                                  {pageNum}
                              </button>
                          );
                      })}
                  </div>

                  <button
                      onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                      disabled={currentPage === totalPages}
                      className="w-10 h-10 rounded-full bg-white border border-gray-200 flex items-center justify-center disabled:opacity-40 disabled:cursor-not-allowed shadow-sm"
                  >
                      <span className="material-symbols-outlined text-[18px] text-premium-charcoal">chevron_right</span>
                  </button>
              </div>
          )}

          {reviewStep === 'balance' ? (
          <button
              onClick={() => { setReviewStep('categories'); window.scrollTo(0, 0); }}
              disabled={secondAccount}
              className="w-full bg-sage text-white font-semibold py-4 rounded-[24px] shadow-soft active:scale-[0.99] transition-transform flex items-center justify-center gap-2 hover:bg-sage/90 disabled:opacity-50 disabled:cursor-not-allowed"
          >
              Continue to categories
              <span className="material-symbols-outlined text-[20px]" aria-hidden="true">arrow_forward</span>
          </button>
          ) : (
          <button 
              onClick={confirmImport}
              disabled={nothingToAdd && !canUpdate}
              className="w-full bg-sage text-white font-semibold py-4 rounded-[24px] shadow-soft active:scale-[0.99] transition-transform flex items-center justify-center gap-2 hover:bg-sage/90 disabled:opacity-50 disabled:cursor-not-allowed"
          >
              <span className="material-symbols-outlined text-[20px]" aria-hidden="true">check</span>
              {!nothingToAdd
                  ? `Import ${selectedIds.size} Transactions`
                  : accountPlan?.next
                      ? "Set this account's opening balance"
                      : canUpdate
                          ? `Mark ${accountPlan!.marks} ${accountPlan!.marks === 1 ? 'entry' : 'entries'} as this account's`
                          : 'Import 0 Transactions'}
          </button>
          )}
      </div>
    </>
  );
};

export default ReviewFooter;
