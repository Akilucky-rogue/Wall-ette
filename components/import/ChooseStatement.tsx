import React from 'react';
import { AppScreen } from '../../types';
import { Mascot } from '../ui/Brand';
import { ReceiptCard, ImportSteps } from './parts';
import type { ImportModel } from './useImport';
import PaymentsOption from './PaymentsOption';
import BankSetups from '../data/BankSetups';
import { IS_IOS } from '../../utils/platform';

/**
 * The first two steps: the format, then the statement (with a locked PDF's
 * password, and what earlier imports did). The formats come with Payments
 * from your apps and, once there is one, the banks set up for statements
 * Wall-ette can't read yet (both Account › Your data's until 1.15.0).
 */
const ChooseStatement: React.FC<{ m: ImportModel; onNavigate: (screen: AppScreen) => void }> = ({ m, onNavigate }) => {
  const { chooseFormat, error, fileInputRef, format, formatAmount, handleDropAreaClick, handleFileSelect, importReceipts, locked, pdfPassword, reimportHint, setFormat, setPdfPassword, unlockPdf } = m;
  return (
    <>
        {/* Import / Export slider (matches Data Studio) */}
        <div className="bg-white rounded-2xl p-1 flex shadow-sm border border-premium-charcoal/[0.08] mb-6">
            <button
                className="flex-1 py-2.5 rounded-xl text-[11px] font-bold uppercase tracking-wider transition-all flex items-center justify-center gap-2 bg-sage/10 text-sage shadow-sm"
            >
                <span className="material-symbols-outlined text-[16px]">download</span>
                Import
            </button>
            <button
                onClick={() => onNavigate(AppScreen.EXPORT)}
                className="flex-1 py-2.5 rounded-xl text-[11px] font-bold uppercase tracking-wider transition-all flex items-center justify-center gap-2 text-muted-taupe hover:text-premium-charcoal"
            >
                <span className="material-symbols-outlined text-[16px]">upload</span>
                Export
            </button>
        </div>

        <ImportSteps current={format ? 1 : 0} />

        {!format ? (
            <>
                <h3 className="text-premium-charcoal text-lg font-display font-bold mb-1">Choose a supported format</h3>
                <p className="text-muted-taupe text-[13px] leading-relaxed mb-5">
                    The statement your bank gives you, from IDFC FIRST, HDFC, SBI, Kotak, Union Bank, Saraswat Bank or Equitas. Another bank's statement, PDF, Excel or CSV, can be set up once. Processed on this device, without AI; the file is never uploaded.
                </p>
                <div className="space-y-3 mb-2">
                    {([
                        ['PDF', 'picture_as_pdf', 'PDF statement', "The one your bank emails or lets you download, a credit card's, a loan's statement or interest certificate, or your CAS. Password-locked PDFs are fine. A bank Wall·ette doesn't know yet is set up once."],
                        ['Excel', 'table_view', 'Excel or CSV statement', "An .xlsx, .xls or .csv file from your net banking. A bank Wall·ette doesn't know yet is set up once."],
                    ] as const).map(([f, icon, title, sub]) => (
                        <button
                            key={f}
                            onClick={() => chooseFormat(f)}
                            className="w-full flex items-center gap-4 bg-white rounded-3xl px-5 py-4 text-left shadow-soft border border-black/[0.02] active:scale-[0.99] transition-transform"
                        >
                            <span className="w-11 h-11 rounded-2xl bg-sage-light text-sage flex items-center justify-center shrink-0">
                                <span className="material-symbols-outlined text-[22px]" aria-hidden="true">{icon}</span>
                            </span>
                            <span className="flex-1 min-w-0">
                                <span className="block text-[15px] font-semibold text-premium-charcoal">{title}</span>
                                <span className="block text-[12px] text-muted-taupe leading-snug mt-0.5">{sub}</span>
                            </span>
                            <span className="material-symbols-outlined text-[20px] text-muted-taupe" aria-hidden="true">chevron_right</span>
                        </button>
                    ))}
                    {!IS_IOS && <PaymentsOption onNavigate={onNavigate} />}
                </div>
            </>
        ) : (
        <>
        <div className="flex items-start justify-between gap-3 mb-6">
            <div>
                <h3 className="text-premium-charcoal text-lg font-display font-bold mb-1">Choose statement</h3>
                <p className="text-muted-taupe text-[13px] leading-relaxed">
                    {format === 'PDF' ? 'A PDF statement from your bank.' : 'An Excel or CSV statement (.xlsx, .xls or .csv) from your bank.'} Processed on this device, without AI; the file is never uploaded.
                </p>
            </div>
            <button onClick={() => setFormat(null)} className="shrink-0 text-[13px] font-semibold text-sage pt-1">Change format</button>
        </div>

        {reimportHint && (
            <div className="mb-6 p-4 rounded-2xl bg-white/70 border border-sage/20 flex items-start gap-3">
                <span className="material-symbols-outlined text-sage text-[20px] mt-0.5" aria-hidden="true">account_balance</span>
                <p className="text-[12px] text-premium-charcoal leading-relaxed">
                    <b>Statements from more than one bank?</b> Wall·ette now keeps each account's own opening balance. Import each account's statement again so your balance counts every one. Rows already in your wallet aren't added twice.
                </p>
            </div>
        )}

        <div
            onClick={handleDropAreaClick}
            onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); handleDropAreaClick(); } }}
            role="button"
            tabIndex={0}
            aria-label="Choose a statement file"
            className={`relative w-full aspect-[4/3] rounded-4xl flex flex-col items-center justify-center gap-4 bg-white/30 border-2 border-dashed border-sage/20 hover:border-sage/40 transition-all active:scale-[0.98] cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sage`}
        >
            <Mascot pose="review" height={116} />
            <div className="text-center px-6">
                <p className="text-premium-charcoal font-display text-lg font-bold inline-flex items-center gap-1.5">
                    <span className="material-symbols-outlined text-sage text-[20px]" aria-hidden="true">folder_open</span>
                    Choose statement
                </p>
                <p className="text-muted-taupe text-xs mt-1">{format === 'PDF' ? 'PDF' : 'Excel or CSV (.xlsx, .xls, .csv)'}</p>
            </div>
        </div>

        {locked && (
            <form onSubmit={unlockPdf} className="mt-6 p-4 bg-white/60 border border-sage/20 rounded-2xl animate-slide-up">
                <p className="text-premium-charcoal text-sm font-semibold flex items-center gap-2">
                    <span className="material-symbols-outlined text-sage text-[18px]">lock</span>
                    This PDF is locked
                </p>
                <p className="text-muted-taupe text-xs mt-1 leading-relaxed">
                    {locked.wrong
                        ? "That password didn't open it. The email the statement came with usually says what to use, often your customer ID or date of birth; a CAS's is usually your PAN."
                        : 'Enter the password it came with. Wall-ette uses it only to open this file and never saves it.'}
                </p>
                <div className="flex gap-2 mt-3">
                    <input
                        type="password"
                        autoComplete="off"
                        value={pdfPassword}
                        onChange={e => setPdfPassword(e.target.value)}
                        className="flex-1 min-w-0 bg-zen-bg rounded-xl px-4 py-2.5 text-premium-charcoal text-sm outline-none focus:ring-1 focus:ring-sage"
                        placeholder="PDF password"
                        aria-label="PDF password"
                        autoFocus
                    />
                    <button
                        type="submit"
                        disabled={!pdfPassword}
                        className="px-4 py-2.5 rounded-xl bg-sage text-white text-sm font-semibold disabled:opacity-50"
                    >
                        Open
                    </button>
                </div>
            </form>
        )}

        </>
        )}

        <input
            ref={fileInputRef}
            accept={format === 'Excel' ? '.xlsx,.xls,.csv' : format === 'PDF' ? '.pdf' : '.pdf,.xlsx,.xls,.csv'}
            className="hidden"
            type="file"
            onChange={handleFileSelect}
            title="Choose a bank statement file"
            aria-label="Choose a bank statement file"
        />

        {error && (
            <div className="mt-6 p-4 bg-rose-light/30 border border-rose/20 rounded-2xl flex gap-3 items-center animate-slide-up">
                <span className="material-symbols-outlined text-rose">error</span>
                <p className="text-rose text-xs font-medium">{error}</p>
            </div>
        )}

        {/* What earlier imports did */}
        {importReceipts.length > 0 && (
            <section className="mt-8" aria-labelledby="recent-imports">
                <h3 id="recent-imports" className="text-muted-taupe text-[11px] font-bold uppercase tracking-[0.2em] mb-3 pl-1">Recent imports</h3>
                <div className="space-y-3">
                    {importReceipts.slice(0, 3).map(r => <ReceiptCard key={r.id} receipt={r} money={formatAmount} showWhen />)}
                </div>
            </section>
        )}

        {!format && <BankSetups className="mt-8" />}
    </>
  );
};

export default ChooseStatement;
