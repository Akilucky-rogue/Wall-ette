import React from 'react';
import { TransactionType } from '../../types';
import { accountKey } from '../../services/accounts';
import PlanLock from '../account/PlanLock';
import { usePlan } from '../../services/plan';
import { showDay, StatusLine } from './parts';
import type { ImportModel } from './useImport';

/** The review, first: whether the statement adds up, its account, and what importing it does to your balance. */
const ReviewBalance: React.FC<{ m: ImportModel }> = ({ m }) => {
  const { account, accountNote, accounts, balanceStatus, bankChoices, bridgeGap, changeSetup, duplicateIds, extractedData, formatAmount, handleDiscard, labelOf, legacy, legacySuggestion, noAccountRead, olderRows, openingBalanceAsOf, ownBank, parsedClosingBalance, parsedOpeningBalance, parserUsed, replaces, reviewSummary, secondAccount, overLimit, selectedIds, setBridgeGap, setLegacyChoice, setSelectedIds, setShowDuplicateInfo, setStatementAccount, setupLine, showDuplicateInfo, statementAccount, tally, tallyMessage, tallyTone, unassignedOpening, unreadable } = m;
  // A credit card's statement (1.15.0): what's owed is a balance below zero, shown as owed.
  const isCard = statementAccount?.kind === 'card';
  const { access } = usePlan();
  return (
    <>
    <div className="flex items-start justify-between gap-3 mb-4">
        <div>
            <h3 className="text-premium-charcoal text-lg font-display font-bold">Review the balance check</h3>
            <p className="text-muted-taupe text-[13px] leading-relaxed mt-1">Whether the statement adds up, and what importing it does to your balance. Categories come next.</p>
        </div>
        <button onClick={handleDiscard} className="shrink-0 text-rose text-[13px] font-semibold pt-1">Discard</button>
    </div>
    <div className="mb-4"><StatusLine label="Balance check" tone={balanceStatus.tone} text={balanceStatus.text} /></div>
    {ownBank && (
        <div className="mb-4">
            <StatusLine
                label="Your bank"
                tone={ownBank.kept === 'failed' || ownBank.kept === 'full' ? 'warn' : 'ok'}
                text={setupLine()}
                action={<button onClick={changeSetup} className="shrink-0 text-[12px] font-semibold text-sage pt-0.5">Change set-up</button>}
            />
        </div>
    )}
    {overLimit && <div className="mb-4"><PlanLock reason={overLimit} compact /></div>}
    {!secondAccount && olderRows > 0 && (
        <p className="mb-4 text-xs text-premium-charcoal leading-relaxed p-3 rounded-2xl bg-sand-light/70" role="status">
            {olderRows === 1 ? 'One row is' : `${olderRows} rows are`} from before {access === 'free' ? "Free's 3 months" : "Essential's 12 months"}. {olderRows === 1 ? 'It is' : 'They are'} saved, and {access === 'free' ? 'Pulse shows them with Essential (12 months) or Plus (every month).' : 'Pulse shows them with Plus.'}
        </p>
    )}
    {/* Rows for payments read from your apps: the row takes the entry's place */}
    {replaces.length > 0 && (
        <div className="mb-4 p-4 rounded-2xl bg-ocean-light/60 border border-ocean/20 animate-slide-up" role="status">
            <div className="flex items-start gap-3">
                <span className="material-symbols-outlined text-ocean text-[20px] mt-0.5" aria-hidden="true">bolt</span>
                <p className="flex-1 text-xs text-premium-charcoal leading-relaxed">
                    {replaces.length === 1 ? 'One row is a payment' : `${replaces.length} rows are payments`} Wall-ette read from your apps.
                    Importing puts the statement's {replaces.length === 1 ? 'row' : 'rows'} in {replaces.length === 1 ? 'its' : 'their'} place, keeping the categories and notes you gave {replaces.length === 1 ? 'it' : 'them'}, so nothing counts twice.
                </p>
            </div>
        </div>
    )}
    {/* Duplicate detection notification */}
    {showDuplicateInfo && duplicateIds.size > 0 && (
        <div className="mb-4 p-4 rounded-2xl bg-blue-50 border border-blue-200 animate-slide-up">
            <div className="flex items-start gap-3">
                <span className="material-symbols-outlined text-blue-600 text-[20px] mt-0.5">content_copy</span>
                <div className="flex-1">
                    <p className="text-sm font-semibold text-blue-900 mb-1">
                        {duplicateIds.size} Duplicate{duplicateIds.size > 1 ? 's' : ''} Detected
                    </p>
                    <p className="text-xs text-blue-700 leading-relaxed">
                        These are already in your wallet: same date and amount, and the same bank reference (or payee, where the bank gives none). They've been deselected so nothing counts twice.
                    </p>
                    <div className="flex items-center gap-3 mt-3">
                        <button
                            onClick={() => {
                                // One tap here once silently double-counted six weeks of
                                // data — make the consequence explicit first.
                                let dupNet = 0;
                                for (const t of extractedData) {
                                    if (!duplicateIds.has(t.id)) continue;
                                    dupNet += t.type === TransactionType.INCOME ? t.amount : -t.amount;
                                }
                                const ok = window.confirm(
                                    `These ${duplicateIds.size} entries already exist in your wallet. ` +
                                    `Including them AGAIN will double-count them and shift your balance by ` +
                                    `${formatAmount(Math.abs(dupNet))}. Only do this if you're sure they are ` +
                                    `genuinely separate transactions.\n\nInclude them anyway?`
                                );
                                if (!ok) return;
                                const newSelected = new Set(selectedIds);
                                duplicateIds.forEach(id => newSelected.add(id));
                                setSelectedIds(newSelected);
                            }}
                            className="text-[10px] font-bold uppercase tracking-wider text-blue-600 hover:text-blue-800"
                        >
                            Include anyway
                        </button>
                        <button
                            onClick={() => setShowDuplicateInfo(false)}
                            className="text-[10px] font-bold uppercase tracking-wider text-blue-400 hover:text-blue-600"
                        >
                            Dismiss
                        </button>
                    </div>
                </div>
            </div>
        </div>
    )}

    {unreadable > 0 && (
        <div role="alert" className="mb-4 p-4 rounded-2xl caution border flex items-start gap-3">
            <span className="material-symbols-outlined caution-mark text-[20px] mt-0.5" aria-hidden="true">warning</span>
            <p className="text-xs caution-ink leading-relaxed">
                <b>{unreadable} row{unreadable > 1 ? 's' : ''} couldn't be read</b> (no date or no debit/credit side), so {unreadable > 1 ? "they aren't" : "it isn't"} in the list below. The balance check shows what that leaves out. Try your bank's Excel download for this period, or add {unreadable > 1 ? 'them' : 'it'} in New entry.
            </p>
        </div>
    )}

    {/* No account number on the statement: which of yours is it? */}
    {noAccountRead && bankChoices.length > 0 && (
        <fieldset className="mb-4 p-4 rounded-2xl bg-white/70 border border-sage/20 animate-slide-up">
            <legend className="sr-only">Which account is this statement from?</legend>
            <p className="text-[13px] font-semibold text-premium-charcoal" aria-hidden="true">Which account is this statement from?</p>
            <p className="text-[12px] text-muted-taupe mt-1 leading-relaxed">It doesn't show its account number. Pick one, and its rows and balance check go with that account.</p>
            <div className="flex flex-wrap gap-1.5 mt-3">
                {[...bankChoices.map(c => ({ key: c.key, label: c.label })), { key: '', label: 'None of these' }].map(c => {
                    const a = c.key ? accounts[c.key] : null;
                    const on = c.key ? !!statementAccount && accountKey(statementAccount.bank, statementAccount.last4) === c.key : !statementAccount;
                    return (
                        <label key={c.key || 'none'} className={`px-3 py-2 rounded-xl text-[12px] font-semibold cursor-pointer border transition-colors focus-within:ring-2 focus-within:ring-sage ${on ? 'bg-sage text-white border-sage' : 'bg-white text-premium-charcoal border-sage/20'}`}>
                            <input
                                type="radio"
                                name="statement-account"
                                checked={on}
                                onChange={() => { setStatementAccount(a ? { bank: a.bank, last4: a.last4 } : null); setLegacyChoice(null); }}
                                className="sr-only"
                            />
                            {c.label}
                        </label>
                    );
                })}
            </div>
        </fieldset>
    )}

    {/* The statement's account, and what the import does to it */}
    {statementAccount && (
        <div className="mb-4 p-4 rounded-2xl bg-white/70 border border-sage/20 animate-slide-up">
            <p className="text-[13px] font-semibold text-premium-charcoal flex items-center gap-2">
                <span className="material-symbols-outlined text-sage text-[18px]" aria-hidden="true">{isCard ? 'credit_card' : 'account_balance'}</span>
                {labelOf(statementAccount)}
            </p>
            {!legacySuggestion && <p className="text-[12px] text-muted-taupe mt-1 leading-relaxed">{accountNote()}</p>}
            {legacySuggestion && (
                <fieldset className="mt-3">
                    <legend className="text-[12px] text-premium-charcoal leading-relaxed mt-1">
                        Your wallet has an opening balance of {formatAmount(unassignedOpening)}{openingBalanceAsOf ? ` from ${showDay(openingBalanceAsOf)}` : ''}, saved before Wall·ette told accounts apart. Is it this account's?
                    </legend>
                    <div className="mt-2 grid grid-cols-2 gap-2">
                        {(['same', 'separate'] as const).map(v => (
                            <label
                                key={v}
                                className={`flex items-center justify-center gap-1.5 py-2.5 rounded-xl text-[12px] font-semibold cursor-pointer border transition-colors focus-within:ring-2 focus-within:ring-sage ${
                                    legacy === v ? 'bg-sage text-white border-sage' : 'bg-white text-premium-charcoal border-sage/20'
                                }`}
                            >
                                <input
                                    type="radio"
                                    name="legacy-opening"
                                    value={v}
                                    checked={legacy === v}
                                    onChange={() => setLegacyChoice(v)}
                                    className="sr-only"
                                />
                                {v === 'same' ? 'This account' : 'Another account'}
                            </label>
                        ))}
                    </div>
                    <p className="text-[12px] text-muted-taupe mt-2 leading-relaxed">{accountNote()}</p>
                </fieldset>
            )}
        </div>
    )}

    {/* Balance tally — statement closing vs wallet after import (a card's: what's owed, 1.15.0) */}
    {tally && (
        <div className={`mb-4 p-4 rounded-2xl border animate-slide-up ${
            tallyTone === 'ok' ? 'bg-sage-light/30 border-sage/20'
            : tallyTone === 'note' ? 'bg-white/70 border-sage/20'
            : 'caution'
        }`}>
            <div className="flex items-center gap-2 mb-3">
                <span className={`material-symbols-outlined text-[18px] ${
                    tallyTone === 'off' ? 'caution-mark' : 'text-sage'
                }`} aria-hidden="true">
                    {tallyTone === 'off' ? 'error' : 'task_alt'}
                </span>
                <p className="text-[11px] font-bold uppercase tracking-widest text-muted-taupe">Balance check</p>
            </div>
            <div className="flex items-center justify-between gap-3">
                <div>
                    <p className="text-[10px] text-muted-taupe uppercase tracking-wider">{isCard ? 'Total due' : 'Statement closing'}</p>
                    <p className="text-[15px] font-semibold text-premium-charcoal tabular-nums">{formatAmount(isCard ? -tally.closing : tally.closing)}</p>
                </div>
                <span className="material-symbols-outlined text-muted-taupe/40 text-[18px]">arrow_forward</span>
                <div className="text-right">
                    <p className="text-[10px] text-muted-taupe uppercase tracking-wider">
                        {isCard
                            ? (tally.hasNewer ? `Owed on ${showDay(tally.endDate)}` : 'Owed after import')
                            : account
                            ? (tally.hasNewer ? `This account on ${showDay(tally.endDate)}` : 'This account after import')
                            : (tally.hasNewer ? `Wallet on ${showDay(tally.endDate)}` : 'Wallet after import')}
                    </p>
                    <p className={`text-[15px] font-semibold tabular-nums ${
                        tallyTone === 'ok' ? 'text-sage' : tallyTone === 'note' ? 'text-premium-charcoal' : 'caution-ink'
                    }`}>{formatAmount(isCard ? -tally.projected : tally.projected)}</p>
                </div>
            </div>
            <p className={`text-[10px] mt-3 leading-relaxed ${
                tallyTone === 'ok' ? 'text-sage' : tallyTone === 'note' ? 'text-zen-charcoal' : 'caution-ink'
            }`}>
                {tallyMessage()}
            </p>
            {tally.gap && (
                <label className={`mt-3 flex items-start gap-2.5 p-3 rounded-xl bg-white/70 border cursor-pointer ${
                    tallyTone === 'off' ? 'border-[color:var(--amber-2)]' : 'border-sage/20'
                }`}>
                    <input
                        type="checkbox"
                        checked={bridgeGap}
                        onChange={e => setBridgeGap(e.target.checked)}
                        className="mt-0.5 w-4 h-4 accent-[var(--sage)] shrink-0"
                    />
                    <span className="text-[10px] leading-relaxed text-premium-charcoal">
                        {isCard
                            ? <><b>Can't get that statement?</b> Add one adjustment of {formatAmount(Math.abs(tally.gap.amount))} so what's owed on this card matches its statement.</>
                            : account
                            ? <><b>Can't get that statement?</b> Add one {tally.gap.amount >= 0 ? 'income' : 'expense'} adjustment of {formatAmount(Math.abs(tally.gap.amount))} so this account's balance matches the bank.</>
                            : <><b>Tracking only this account, and can't get that statement?</b> Add one {tally.gap.amount >= 0 ? 'income' : 'expense'} adjustment of {formatAmount(Math.abs(tally.gap.amount))} so your balance matches the bank. Leave this off if your wallet also holds other accounts or cash.</>}
                    </span>
                </label>
            )}
        </div>
    )}

    {/* What the statement holds */}
    <div className="mb-4 p-4 rounded-2xl bg-white/70 border border-black/[0.04]">
            {reviewSummary && (
                <div className="text-[12px] text-muted-taupe space-y-1">
                    <p>💰 {isCard ? 'Paid into the card' : 'Income'}: {formatAmount(reviewSummary.incomeSum)}</p>
                    <p>💸 {isCard ? 'Spent on the card' : 'Expense'}: {formatAmount(reviewSummary.expenseSum)}</p>
                    <p>📅 Covers: {showDay(reviewSummary.minDate)} to {showDay(reviewSummary.maxDate)}</p>
                    {parsedOpeningBalance !== undefined && (isCard
                        ? <p>💳 Owed before {formatAmount(-parsedOpeningBalance)}{parsedClosingBalance !== undefined ? ` → total due ${formatAmount(-parsedClosingBalance)}` : ''}</p>
                        : <p>🏦 Opens {formatAmount(parsedOpeningBalance)}{parsedClosingBalance !== undefined ? ` → closes ${formatAmount(parsedClosingBalance)}` : ''}</p>
                    )}
                    {duplicateIds.size > 0 && (
                        <p className="text-blue-500">🔄 Duplicates: {duplicateIds.size} (auto-skipped)</p>
                    )}
                    {parserUsed && (
                        <p className="text-sage font-semibold">✨ Parser: {parserUsed}</p>
                    )}
                </div>
            )}
    </div>
    </>
  );
};

export default ReviewBalance;
