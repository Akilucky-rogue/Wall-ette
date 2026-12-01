/**
 * Import a statement: its state and what each step does (from 1.10.0 in a
 * file of its own; components/ImportStatement.tsx and the steps in this
 * folder show it). Reading the file with the built-in readers or your own
 * bank's set-up, the review's balance check and categories, and the import.
 */
import { useState, useRef, useEffect, useMemo, useSyncExternalStore } from 'react';
import { Transaction, TransactionType } from '../../types';
import { parseStatementPdf, StatementLockedError, UnknownPdfError } from '../../services/idfcParser';
import { guessPdfHeading, matchPdfProfile, pdfGrid, pdfLines } from '../../services/pdfGrid';
import IDFCBankParser, { NoTableError, isCsvFile } from '../../services/IDFCBankParser';
import { headingSignature, matchProfile, readStatement, statementFacts, toStatementRows, BANK_PROFILE_LIMITS, type BankLayout, type BankProfile, type Grid, type StatementRead } from '../../services/bankProfile';
import { listBankProfiles, saveBankProfile } from '../../services/bankProfileStore';
import { useAuth } from '../../context/AuthContext';
import { db } from '../../services/firebase';
import type { SetupDone, SetupStart } from './BankSetup';
import { written } from '../hub/common';
import { accountView, bridgeAdjustment, findDuplicates, fromExcel, importTally, mergeImport, staleAdjustments, suggestLegacy, tallyTone as tallyToneOf, toTransactions, unreadableRows, type StatementAccount, type StatementRow, type WalletLedger } from '../../services/statementImport';
import { accountChoices, accountKey, accountLabel } from '../../services/accounts';
import { useWallet } from '../../context/WalletContext';
import { log } from '../../utils/log';
import { useBackHandler } from '../../utils/backStack';
import { reviewPayees, shownCategory, TO_REVIEW } from '../../services/review';
import { type ImportReceipt } from '../../services/importReceipt';
import { capturedRows, carryOver, isCaptured } from '../../services/captured';
import { useLimits } from '../../services/plan';
import { takesAccount } from '../../services/planRules';
import { ITEMS_PER_PAGE, showDay, type EditingTransaction } from './parts';
import { incomingStatement, onIncomingStatement, takeIncomingStatement } from '../../services/incomingStatement';

export function useImport() {
  const {
      importTransactions, transactions: existingTransactions, storedTransactions,
      unassignedOpening, openingBalanceAsOf, accounts, formatAmount,
      flowOf, importReceipts, saveImportReceipt,
  } = useWallet();
  // An account as the wallet names it (its name, if it has one).
  const labelOf = (a: { bank: string; last4: string }): string => {
    const known = accounts[accountKey(a.bank, a.last4)];
    return known ? accountLabel(known) : accountLabel(a);
  };
  // Bank accounts a statement without a number could be from.
  const bankChoices = useMemo(() => accountChoices(accounts).filter(c => !c.cash), [accounts]);
  // Essential's limits (services/planRules.ts): one bank account, and rows
  // older than its 12 months saved read-only. Open everything until paid
  // plans are switched on.
  const limits = useLimits(accounts);

  // Stages: IDLE (choose a file), PROCESSING (reading it), REVIEW (the rows),
  // DONE (the receipt, and the payments to review)
  const [stage, setStage] = useState<'IDLE' | 'PROCESSING' | 'SETUP' | 'REVIEW' | 'DONE'>('IDLE');
  // The five steps the person sees (ImportSteps): the format, then the
  // statement (IDLE), the balance check and the categories (REVIEW, each with
  // its own status), then the summary (DONE).
  const [format, setFormat] = useState<'PDF' | 'Excel' | null>(null);
  const [reviewStep, setReviewStep] = useState<'balance' | 'categories'>('balance');
  // The bank the reader recognised and the file's format, for the receipt.
  const [source, setSource] = useState<{ bank: string | null; format: 'PDF' | 'Excel' | 'CSV' }>({ bank: null, format: 'PDF' });
  // Your own bank (from 1.10.0, services/bankProfile.ts): a statement the
  // built-in readers can't read is set up once (SETUP), then read with the
  // set-up. `ownBank` is the statement being read that way, for Change set-up.
  const { user } = useAuth();
  const [setup, setSetup] = useState<SetupStart | null>(null);
  const [ownBank, setOwnBank] = useState<{
    grid: Grid; header: number; layout: BankLayout; bank: string; kind: 'Excel' | 'CSV' | 'PDF';
    /** A PDF's sheet for another heading row (services/pdfGrid.ts). */
    regrid?: (header: number) => Grid;
    profile?: BankProfile;
    /** How the set-up was kept: an existing one matched, saved, waiting to sync, not saved, or no room. */
    kept: 'matched' | 'saved' | 'queued' | 'failed' | 'off' | 'full';
  } | null>(null);
  const setupKind = useRef<'Excel' | 'CSV' | 'PDF'>('Excel');
  const setupRegrid = useRef<((header: number) => Grid) | undefined>(undefined);
  const bankProfiles = useRef<BankProfile[]>([]);
  const [receipt, setReceipt] = useState<ImportReceipt | null>(null);
  const [importedIds, setImportedIds] = useState<ReadonlySet<string>>(new Set());
  const toReviewAfter = useMemo(
    () => (stage === 'DONE' ? reviewPayees(existingTransactions, flowOf, importedIds) : []),
    [stage, existingTransactions, flowOf, importedIds],
  );
  const [loadingMessage, setLoadingMessage] = useState('Initializing...');
  
  const [extractedData, setExtractedData] = useState<Transaction[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [duplicateIds, setDuplicateIds] = useState<Set<string>>(new Set());
  // Rows that stand for payments read from your apps: row id → that entry's id
  // (services/captured.ts). Ticked, each takes its entry's place.
  const [replacing, setReplacing] = useState<ReadonlyMap<string, string>>(new Map());
  const replaces = useMemo(
    () => [...replacing].filter(([row]) => selectedIds.has(row)).map(([, entry]) => entry),
    [replacing, selectedIds],
  );
  const [showDuplicateInfo, setShowDuplicateInfo] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [parsedOpeningBalance, setParsedOpeningBalance] = useState<number | undefined>(undefined);
  const [parsedClosingBalance, setParsedClosingBalance] = useState<number | undefined>(undefined);
  // The account the statement is from (its bank and the last four digits of
  // its number), when it shows the number. Each account keeps its own
  // opening balance, so a wallet with several tallies each one.
  const [statementAccount, setStatementAccount] = useState<{ bank: string; last4: string } | null>(null);
  // The statement didn't show its account number: Review asks which account it's from.
  const [noAccountRead, setNoAccountRead] = useState(false);
  // Whether the opening balance the wallet kept from before 1.5.9 is this
  // account's; null goes by the suggestion.
  const [legacyChoice, setLegacyChoice] = useState<'same' | 'separate' | null>(null);
  // Rows with money on them the statement reader couldn't place (no day or
  // direction). Not imported; the review says how many.
  const [unreadable, setUnreadable] = useState(0);
  const fileInputRef = useRef<HTMLInputElement>(null);
  
  // Edit modal state
  const [editingTx, setEditingTx] = useState<EditingTransaction | null>(null);
  
  // Pagination state
  const [currentPage, setCurrentPage] = useState(1);

  // Bridge a detected coverage gap with a single adjustment entry
  const [bridgeGap, setBridgeGap] = useState(false);
  
  // Parser tracking
  const [parserUsed, setParserUsed] = useState<string>('');

  // A password-locked PDF waiting for its password (kept only in memory).
  const [locked, setLocked] = useState<{ base64: string; wrong: boolean } | null>(null);
  const [pdfPassword, setPdfPassword] = useState('');

  // Flip all types (in case AI got it wrong)
  const flipAllTypes = () => {
    setExtractedData(prev => prev.map(t => ({
      ...t,
      type: t.type === TransactionType.INCOME ? TransactionType.EXPENSE : TransactionType.INCOME
    })));
  };

  // Calculate paginated data
  const totalPages = Math.ceil(extractedData.length / ITEMS_PER_PAGE);
  const paginatedData = useMemo(() => {
    const start = (currentPage - 1) * ITEMS_PER_PAGE;
    return extractedData.slice(start, start + ITEMS_PER_PAGE);
  }, [extractedData, currentPage]);

  // Review header summary in one pass — the previous version called
  // extractedData.sort() inline in JSX, mutating state on every render
  // (audit Phase 1.1).
  const reviewSummary = useMemo(() => {
    if (extractedData.length === 0) return null;
    let incomeSum = 0, expenseSum = 0;
    let minDate = extractedData[0].date, maxDate = extractedData[0].date;
    for (const t of extractedData) {
      if (t.type === TransactionType.INCOME) incomeSum += t.amount;
      else expenseSum += t.amount;
      if (t.date < minDate) minDate = t.date;
      if (t.date > maxDate) maxDate = t.date;
    }
    return { incomeSum, expenseSum, minDate, maxDate };
  }, [extractedData]);

  // Reset page when data changes
  useEffect(() => {
    setCurrentPage(1);
  }, [extractedData]);

  // ── Balance tally (issue: imported data must reconcile) ──────────────────
  // The wallet as this import will leave it (services/statementImport.ts
  // works it out with the same merge the import runs) against the bank's
  // closing balance, both on the statement's last day, to the paisa. Also
  // finds a stretch with no statement on either side of the wallet's entries,
  // and checks the statement on its own: opening + rows = closing, with every
  // row in the wallet once. A wallet that also holds other accounts or cash
  // can't equal one account's closing, so that check is what proves its import.
  const wallet = useMemo<WalletLedger>(
    () => ({ transactions: existingTransactions, openingBalance: unassignedOpening, openingBalanceAsOf, accounts }),
    [existingTransactions, unassignedOpening, openingBalanceAsOf, accounts],
  );
  // For an account the wallet doesn't know yet, in a wallet that kept an
  // opening balance from before 1.5.9: whether that balance is this
  // account's (services/statementImport.ts suggestLegacy). Review asks.
  const legacySuggestion = useMemo(() => {
    if (!statementAccount || !reviewSummary) return null;
    return suggestLegacy({
      wallet, account: statementAccount, rows: extractedData,
      minDate: reviewSummary.minDate, maxDate: reviewSummary.maxDate,
      opening: parsedOpeningBalance, closing: parsedClosingBalance,
    });
  }, [wallet, statementAccount, reviewSummary, extractedData, parsedOpeningBalance, parsedClosingBalance]);
  const legacy = legacySuggestion ? (legacyChoice ?? legacySuggestion) : null;
  const account = useMemo<StatementAccount | undefined>(
    () => (statementAccount ? { ...statementAccount, ...(legacy ? { legacy } : {}) } : undefined),
    [statementAccount, legacy],
  );
  const rowIds = useMemo(() => new Set(extractedData.map(t => t.id)), [extractedData]);

  const tally = useMemo(() => {
    if (!reviewSummary) return null;
    return importTally({
      wallet,
      selected: extractedData.filter(t => selectedIds.has(t.id)),
      rows: extractedData,
      duplicates: duplicateIds,
      minDate: reviewSummary.minDate,
      maxDate: reviewSummary.maxDate,
      opening: parsedOpeningBalance,
      closing: parsedClosingBalance,
      bridge: bridgeGap,
      account,
      replaces,
    });
  }, [parsedClosingBalance, parsedOpeningBalance, reviewSummary, extractedData, selectedIds, duplicateIds,
      wallet, bridgeGap, account, replaces]);
  // What the import does to the account itself: its opening balance (set,
  // moved to an earlier statement, or kept) and the entries from before
  // 1.5.9 it marks as the account's. Worked out with the import's own merge.
  const accountPlan = useMemo(() => {
    if (!account || !reviewSummary) return null;
    const key = accountKey(account.bank, account.last4);
    const r = mergeImport(wallet, [], { opening: parsedOpeningBalance, statementStart: reviewSummary.minDate, account, rowIds });
    return { known: wallet.accounts?.[key] ?? null, next: r.account?.anchor ?? null, marks: r.retagged.length };
  }, [account, reviewSummary, wallet, parsedOpeningBalance, rowIds]);
  // Importing a statement again, with every row already in the wallet,
  // still sets the account's opening balance or marks its entries.
  const nothingToAdd = selectedIds.size === 0;
  // Essential: a statement of a second bank account isn't taken; rows older
  // than its 12 months are taken, read-only (planRules.ts editable).
  const secondAccount = limits.access === 'essential' && !takesAccount(limits, statementAccount ? accountKey(statementAccount.bank, statementAccount.last4) : null);
  const olderRows = limits.access === 'essential'
    ? extractedData.filter(t => selectedIds.has(t.id) && t.date.slice(0, 10) < limits.from).length
    : 0;
  const canUpdate = !!accountPlan && (!!accountPlan.next || accountPlan.marks > 0);
  const accountNote = (): string => {
    if (!account || !accountPlan) return '';
    const { known, next } = accountPlan;
    const when = (asOf: string | null) => (asOf ? ` on ${showDay(asOf)}` : '');
    const noOpening = "This statement doesn't show the balance it started with, so your balance counts only its entries.";
    // The answer to whose the opening balance from before 1.5.9 is.
    if (legacySuggestion && legacy === 'same') {
      const earlier = next && next.opening !== unassignedOpening
        ? ` This statement starts earlier, so the account opens at ${formatAmount(next.opening)}${when(next.asOf)} instead.`
        : '';
      return `Then that balance, and the entries you imported before, are this account's.${earlier} The balance check below shows whether that adds up.`;
    }
    if (legacySuggestion) {
      return next
        ? `Then this account gets its own opening balance, ${formatAmount(next.opening)}${when(next.asOf)}, and that one stays with your other entries.`
        : `Then that one stays with your other entries. ${noOpening}`;
    }
    if (next && !known) return `New in your wallet. Its opening balance, ${formatAmount(next.opening)}${when(next.asOf)}, is added to your balance.`;
    if (next) return `This statement starts before any other from this account in your wallet, so the account's opening balance becomes ${formatAmount(next.opening)}${when(next.asOf)}.`;
    if (known) return `Already in your wallet, with an opening balance of ${formatAmount(known.opening)}${when(known.asOf)}.`;
    return `New in your wallet. ${noOpening}`;
  };

  // Card tone (services/statementImport.ts tallyTone): 'ok' when the wallet
  // will match the bank; 'note' when the statement checks out row for row but
  // the wallet's total covers more than this account; 'off' when the import
  // itself is short.
  const tallyBridged = !!(tally?.gap && bridgeGap && tally.matched);
  const statementChecks = tally?.statement?.complete === true;
  const tallyTone = tally ? tallyToneOf(tally, bridgeGap) : null;

  // The card's words: what's wrong with the import itself first, then how
  // the wallet's total relates to this one account.
  // The two statuses of a review, kept apart: does the statement add up
  // (the balance check), and what's still to name (the categories).
  const balanceStatus: { tone: 'ok' | 'info' | 'warn' | 'muted'; text: string } =
    tallyTone === 'ok' ? { tone: 'ok', text: "matches the bank's closing balance." }
    : tallyTone === 'note' ? { tone: 'info', text: 'the statement adds up row for row. Your wallet also holds other accounts, so its balance differs.' }
    : tallyTone === 'off' ? { tone: 'warn', text: "doesn't match the bank's closing balance yet." }
    : { tone: 'muted', text: "this statement shows no closing balance to check against." };
  const toNameCount = useMemo(
    () => extractedData.filter(t => selectedIds.has(t.id) && t.type === TransactionType.EXPENSE && shownCategory(t, flowOf(t)) === TO_REVIEW).length,
    [extractedData, selectedIds, flowOf],
  );
  const categoryStatus: { tone: 'ok' | 'info'; text: string } = toNameCount > 0
    ? { tone: 'info', text: `${toNameCount} ${toNameCount === 1 ? 'payment is a transfer' : 'payments are transfers'} Wall-ette can't name yet. You can say what they were after importing.` }
    : { tone: 'ok', text: 'every row has a category.' };

  const tallyMessage = (): string => {
    if (!tally) return '';
    const amount = (n: number) => formatAmount(Math.abs(n));
    const st = tally.statement;
    if (tallyTone === 'ok') {
      if (tallyBridged) return '✓ Bridged: with the adjustment entry, your balance will match the bank.';
      if (account) {
        return `✓ ${labelOf(account)} tallies with the bank${tally.hasNewer ? ` as of ${showDay(tally.endDate)}` : ''}. Your wallet's balance after import: ${formatAmount(tally.projectedFinal)}.`;
      }
      if (tally.hasNewer) return `✓ Tallies with the bank as of ${showDay(tally.endDate)}. Final balance after import: ${formatAmount(tally.projectedFinal)}.`;
      return '✓ Tallies with the statement. Your balance will be accurate after import.';
    }
    if (st && !st.addsUp) {
      return `The rows read don't add up to the bank's closing balance: ${amount(st.unexplained)} is unaccounted for. If money in and out look swapped, try Flip types; if rows are missing, try your bank's Excel download.`;
    }
    if (st && st.twice.count > 0) {
      const n = st.twice.count;
      return `${n === 1 ? '1 row your wallet already has is' : `${n} rows your wallet already has are`} ticked again and would count twice (${amount(st.twice.net)}). Untick ${n === 1 ? "it unless it's a separate payment" : "them unless they're separate payments"}.`;
    }
    if (st && st.leftOut.count > 0) {
      const n = st.leftOut.count;
      return `${n === 1 ? '1 unticked row' : `${n} unticked rows`} (${amount(st.leftOut.net)}) won't be imported, so your wallet will miss ${n === 1 ? 'it' : 'them'}.`;
    }
    const checked = statementChecks ? "✓ Every row adds up to the bank's closing balance, to the paisa. " : '';
    if (account && tally.gap) {
      // Checked on this account's own entries: other accounts and entries
      // typed in don't count, so a gap is this account's.
      const g = tally.gap;
      const label = labelOf(account);
      if (g.direction === 'after') {
        return `${checked}${label} stands at ${formatAmount(parsedOpeningBalance! - g.amount)} in your wallet on ${showDay(g.from)}, but the bank opened this statement at ${formatAmount(parsedOpeningBalance!)}. ${amount(g.amount)} of this account's activity between ${showDay(g.from)} and ${showDay(g.to)} hasn't been imported: import that period's statement (any order works).`;
      }
      return `${checked}This statement ends ${showDay(g.from)} at ${formatAmount(tally.closing)}, and ${label}'s entries in your wallet resume ${showDay(g.to)} from ${formatAmount(tally.closing + g.amount)}. ${amount(g.amount)} in between hasn't been imported: import that statement (any order works).`;
    }
    const others = "That's expected if your wallet also tracks other accounts or cash.";
    if (tally.gap && tally.gap.direction === 'after') {
      return `${checked}Your wallet stands at ${formatAmount(parsedOpeningBalance! - tally.gap.amount)}, but this account opened the period at ${formatAmount(parsedOpeningBalance!)}. ${others} If it tracks only this account, ${amount(tally.gap.amount)} of activity between ${showDay(tally.gap.from)} and ${showDay(tally.gap.to)} hasn't been imported: import that period's statement (any order works).`;
    }
    if (tally.gap) {
      return `${checked}This statement ends ${showDay(tally.gap.from)} at ${formatAmount(tally.closing)}, and your records resume ${showDay(tally.gap.to)} from ${formatAmount(tally.closing + tally.gap.amount)}. ${others} If it tracks only this account, ${amount(tally.gap.amount)} in between hasn't been imported: import that statement (any order works).`;
    }
    const side = tally.diff > 0 ? 'higher' : 'lower';
    if (account) {
      const label = labelOf(account);
      const why = legacy === 'same'
        ? " It counts the entries imported before 1.5.9 as this account's: if some are another account's, choose \"Another account\" above."
        : ' Check the rows left unticked, or import the statements on either side of this one.';
      return `${checked}On ${showDay(tally.endDate)}, ${label} will read ${amount(tally.diff)} ${side} in your wallet than the bank's closing balance.${why}`;
    }
    if (statementChecks) {
      // No gap, so the difference can't be a missing stretch of this account:
      // it's money in the wallet from outside this statement.
      return `${checked}On ${showDay(tally.endDate)} your wallet will be ${amount(tally.diff)} ${side} than this account, because it also holds money from outside this statement: other accounts, cash, or entries you added yourself.`;
    }
    return `Your wallet will be ${amount(tally.diff)} ${side} than the statement's closing on ${showDay(tally.endDate)}. ${others} If it tracks only this account, check unticked rows or try Flip types.`;
  };

  // A wallet from before 1.5.9 with statements from more than one bank:
  // importing each again gives every account its own opening balance.
  const reimportHint = useMemo(
    () => Object.keys(accounts).length === 0
      && new Set(importReceipts.map(r => r.bank ?? '')).size > 1
      && existingTransactions.some(t => t.id.startsWith('import-') && !t.account),
    [accounts, importReceipts, existingTransactions],
  );

  // Helper to update loading messages
  const updateProgress = (msg: string) => setLoadingMessage(msg);

  // Open edit modal for a transaction
  const openEditModal = (tx: Transaction, e: React.MouseEvent) => {
    e.stopPropagation(); // Prevent toggle selection
    setEditingTx({
      id: tx.id,
      merchant: tx.merchant || '',
      category: tx.category,
      amount: tx.amount,
      type: tx.type,
      date: tx.date,
    });
  };

  // Save edited transaction
  const saveEdit = () => {
    if (!editingTx) return;
    setExtractedData(prev => prev.map(t => 
      t.id === editingTx.id 
        ? { ...t, merchant: editingTx.merchant, category: editingTx.category, amount: editingTx.amount, type: editingTx.type, date: editingTx.date }
        : t
    ));
    setEditingTx(null);
  };

  // Cancel edit
  const cancelEdit = () => setEditingTx(null);
  useBackHandler(!!editingTx, cancelEdit);

  // Shared staging: map raw parser output -> validate -> detect duplicates ->
  // populate the review screen. Used by both Excel and PDF paths
  // (audit Phases 1.5 + 2.7 — was duplicated inline three times).
  const stageForReview = async (raw: StatementRow[], parserLabel: string) => {
      const mappedTransactions = await toTransactions(raw);
      setUnreadable(unreadableRows(raw));
      if (mappedTransactions.length === 0) {
          throw new Error('No transactions found in this statement. Check it lists transactions with dates and amounts.');
      }

      // Payments read from your apps aren't duplicates: the statement's row
      // takes the place of each (services/captured.ts).
      const foundDuplicates = findDuplicates(mappedTransactions, existingTransactions.filter(t => !isCaptured(t)));
      const standsFor = capturedRows(mappedTransactions.filter(t => !foundDuplicates.has(t.id)), existingTransactions);
      setReplacing(standsFor);
      // A row that takes an app entry's place keeps the category and note it
      // was given from here on: the review shows them, and a change made in
      // the review is the one that's saved.
      const stored = new Map(storedTransactions.map(t => [t.id, t]));
      const staged = mappedTransactions.map(t => {
          const entry = stored.get(standsFor.get(t.id) ?? '');
          return entry ? carryOver(t, entry) : t;
      });

      log.debug(`Import staged: ${staged.length} transactions, ${foundDuplicates.size} duplicates (${parserLabel})`);

      setParserUsed(parserLabel);
      setDuplicateIds(foundDuplicates);
      setExtractedData(staged);
      // Select all EXCEPT duplicates by default
      setSelectedIds(new Set(staged.filter(t => !foundDuplicates.has(t.id)).map(t => t.id)));
      setShowDuplicateInfo(foundDuplicates.size > 0);
      setReviewStep('balance');
      setStage('REVIEW');
  };

  // Remember the statement's opening/closing balances for the tally card and
  // for confirmImport. The context decides whether the opening actually
  // applies (it anchors to the earliest statement ever imported).
  const storeStatementMeta = (opening: number | undefined, closing: number | undefined) => {
      setParsedOpeningBalance(opening);
      setParsedClosingBalance(closing);
  };

  // PDF path: the bank's own layout where Wall-ette knows it (IDFC FIRST,
  // Kotak, Saraswat, Union Bank, SBI), else your own bank's set-up (from
  // 1.11.0), and the generic reader for a PDF with no table to set up.
  const processPdf = async (base64: string, password?: string) => {
    try {
        updateProgress('Parsing PDF statement...');
        const result = await parseStatementPdf(base64, password);
        setLocked(null);
        setPdfPassword('');

        if (result.transactions.length === 0) {
            throw new Error("Couldn't find transactions in this PDF. If your bank's net banking offers the statement as Excel or CSV, import that instead.");
        }

        // 0 is a real balance (a new account); unknown is undefined.
        storeStatementMeta(
            result.header.openingKnown ? result.header.openingBalance : undefined,
            result.header.closingKnown ? result.header.closingBalance : undefined
        );
        updateProgress(result.validationPassed
            ? `Verified ${result.transactions.length} transactions with balance validation ✓`
            : `Found ${result.transactions.length} transactions`);

        const bank = result.header.bankName;
        const known = bank && bank !== 'Generic (auto-detected)' ? bank : null;
        setSource({ bank: known, format: 'PDF' });
        setStatementAccount(known && result.header.accountLast4 ? { bank: known, last4: result.header.accountLast4 } : null);
        setNoAccountRead(!(known && result.header.accountLast4));
        await stageForReview(result.transactions,
            bank === 'Generic (auto-detected)'
                ? 'Generic PDF parser (verify amounts)'
                : `${bank ?? 'Bank'} PDF${result.validationPassed ? ' · every row matches the balance' : ' (verify amounts)'}`);
    } catch (err: any) {
        if (err instanceof StatementLockedError) {
            // Ask for the PDF's password, then read it again.
            setLocked({ base64, wrong: err.wrong });
            setError(null);
            setStage('IDLE');
            return;
        }
        if (err instanceof UnknownPdfError) {
            setLocked(null);
            setPdfPassword('');
            try {
                await readOwnPdf(err);
            } catch (e: any) {
                log.warn('PDF set-up failed:', e?.message);
                setError(e?.message || "Could not read this PDF.");
                setStage('IDLE');
            }
            return;
        }
        log.warn('PDF import failed:', err?.message);
        setError(err.message || "Could not parse the statement. Please ensure it's a valid bank statement.");
        setStage('IDLE');
    }
  };

  const unlockPdf = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!locked || !pdfPassword) return;
    setStage('PROCESSING');
    setError(null);
    await processPdf(locked.base64, pdfPassword);
  };

  // Excel and CSV path: the built-in readers (IDFC FIRST, HDFC, Equitas and
  // tables like theirs), else your own bank's set-up.
  const processExcel = async (file: File) => {
    const kind = isCsvFile(file) ? 'CSV' : 'Excel';
    try {
        updateProgress(`Parsing ${kind} statement...`);
        if (!file.arrayBuffer) throw new Error('File API arrayBuffer not supported in this environment.');

        let result: Awaited<ReturnType<typeof IDFCBankParser.parseExcel>>;
        try {
            result = await IDFCBankParser.parseExcel(file);
        } catch (err) {
            if (!(err instanceof NoTableError)) throw err;
            await readOwnBank(file, kind);
            return;
        }
        if (result.transactions.length === 0) {
            throw new Error(`No transactions found in this ${kind} file.`);
        }

        setOwnBank(null);
        storeStatementMeta(
            result.summary.openingKnown ? result.summary.openingBalance : undefined,
            result.summary.closingKnown ? result.summary.closingBalance : undefined
        );
        setSource({ bank: result.bank || null, format: kind });
        setStatementAccount(result.bank && result.account ? { bank: result.bank, last4: result.account } : null);
        setNoAccountRead(!(result.bank && result.account));
        await stageForReview(fromExcel(result.transactions),
            `${result.bank} ${kind}${!result.validation.isValid ? ' (verify amounts)' : result.balancesFrom === 'rows' ? ' · every row matches its balance' : ' · totals match the bank'}`);
    } catch (err: any) {
        log.warn(`${kind} import failed:`, err?.message);
        setError(`Failed to read the ${kind} file: ` + (err.message || 'Unknown error'));
        setStage('IDLE');
    }
  };

  // ── Your own bank ──
  // A statement with no table the built-in readers know: read it with the
  // set-up saved for its heading row, or set it up (BankSetup).
  const readOwnBank = async (file: File, kind: 'Excel' | 'CSV') => {
    updateProgress('Looking for your set-up...');
    const grid = await IDFCBankParser.readGrid(file);
    setupKind.current = kind;
    setupRegrid.current = undefined;
    const saved = user ? await listBankProfiles(db, user.uid).catch(e => { log.warn('Bank set-ups not read:', e?.message); return [] as BankProfile[]; }) : [];
    bankProfiles.current = saved;
    const found = matchProfile(grid, saved);
    if (found) {
      const read = readStatement(grid, found.header, found.profile);
      if (read.proof.status === 'proved' || read.proof.status === 'confirm') {
        await stageOwnBank({ grid, header: found.header, layout: found.profile, bank: found.profile.bank, kind, profile: found.profile, kept: 'matched' }, read, statementFacts(grid, found.header).last4);
        return;
      }
      openSetup({
        grid, header: found.header, layout: found.profile, bank: found.profile.bank, profile: found.profile,
        note: `This statement doesn't add up with your ${found.profile.name} set-up. Check the columns below; the change is saved to it.`,
      });
      return;
    }
    openSetup({ grid });
  };

  // A PDF from a bank with no layout here (from 1.11.0): its lines as a
  // sheet (services/pdfGrid.ts), read with the set-up saved for its heading
  // row, or set up. A PDF with no table falls back to the generic reader.
  const readOwnPdf = async (err: UnknownPdfError) => {
    updateProgress('Looking for your set-up...');
    const lines = pdfLines(err.pages);
    const regrid = (header: number) => pdfGrid(lines, header);
    setupKind.current = 'PDF';
    setupRegrid.current = regrid;
    const saved = user ? await listBankProfiles(db, user.uid).catch(e => { log.warn('Bank set-ups not read:', e?.message); return [] as BankProfile[]; }) : [];
    bankProfiles.current = saved;
    const found = matchPdfProfile(lines, saved);
    if (found) {
      const grid = regrid(found.header);
      const read = readStatement(grid, found.header, found.profile);
      if (read.proof.status === 'proved' || read.proof.status === 'confirm') {
        await stageOwnBank({ grid, header: found.header, layout: found.profile, bank: found.profile.bank, kind: 'PDF', regrid, profile: found.profile, kept: 'matched' }, read, statementFacts(grid, found.header).last4);
        return;
      }
      openSetup({
        grid, header: found.header, layout: found.profile, bank: found.profile.bank, profile: found.profile, regrid,
        note: `This statement doesn't add up with your ${found.profile.name} set-up. Check the columns below; the change is saved to it.`,
      });
      return;
    }
    const header = guessPdfHeading(lines);
    if (header !== -1) {
      openSetup({ grid: regrid(header), header, regrid });
      return;
    }
    // No table to set up: the generic reader, whose rows say to check them.
    const result = err.generic();
    if (!result || result.transactions.length === 0) {
      throw new Error("Couldn't find a table of transactions in this PDF. If your bank's net banking offers the statement as Excel or CSV, import that instead.");
    }
    storeStatementMeta(
      result.header.openingKnown ? result.header.openingBalance : undefined,
      result.header.closingKnown ? result.header.closingBalance : undefined
    );
    setSource({ bank: null, format: 'PDF' });
    setStatementAccount(null);
    setNoAccountRead(true);
    await stageForReview(result.transactions, 'Generic PDF parser (verify amounts)');
  };

  const [setupRun, setSetupRun] = useState(0);
  const openSetup = (start: SetupStart) => {
    setSetup(start);
    setSetupRun(n => n + 1);
    setError(null);
    setStage('SETUP');
    window.scrollTo(0, 0);
  };

  /** The statement read with a set-up, into the review. */
  const stageOwnBank = async (s: NonNullable<typeof ownBank>, read: StatementRead, last4: string | null) => {
    const p = read.proof;
    storeStatementMeta(p.opening ?? undefined, p.closing ?? undefined);
    setSource({ bank: s.bank, format: s.kind });
    setStatementAccount(last4 ? { bank: s.bank, last4 } : null);
    setNoAccountRead(!last4);
    setLegacyChoice(null);
    setOwnBank(s);
    await stageForReview(toStatementRows(read.rows),
      `Your ${s.profile?.name ?? s.bank} set-up${p.status === 'proved' ? ' · every row matches its balance' : ' (totals confirmed)'}`);
    setUnreadable(read.unreadable.length);
  };

  // Use this set-up: save it (when asked) and read the statement with it.
  const finishSetup = async (r: SetupDone) => {
    if (!setup) return;
    // The sheet the set-up was made on: a PDF's is cut for its heading row.
    const { grid } = r;
    const signature = headingSignature(grid[r.header]);
    // The set-up being changed, or one already saved for this heading row.
    const existing = setup.profile ?? bankProfiles.current.find(p => p.signature === signature);
    let kept: NonNullable<typeof ownBank>['kept'] = 'off';
    let profile: BankProfile | undefined;
    if (r.remember && user) {
      if (!existing && bankProfiles.current.length >= BANK_PROFILE_LIMITS.profiles) kept = 'full';
      else {
        try {
          const saved = saveBankProfile(db, user.uid, {
            ...(existing ? { id: existing.id, createdAt: existing.createdAt } : {}),
            name: existing && existing.bank === r.bank ? existing.name : r.bank,
            bank: r.bank,
            signature,
            ...r.layout,
          });
          profile = saved.profile;
          kept = await written(saved.done).catch(() => 'failed' as const);
          bankProfiles.current = [saved.profile, ...bankProfiles.current.filter(p => p.id !== saved.profile.id)];
        } catch (e: any) {
          log.warn('Bank set-up not saved:', e?.message);
          kept = 'failed';
        }
      }
    }
    setSetup(null);
    setStage('PROCESSING');
    updateProgress('Reading with your set-up...');
    try {
      await stageOwnBank({ grid, header: r.header, layout: r.layout, bank: r.bank, kind: setupKind.current, regrid: setupRegrid.current, profile, kept }, r.read, r.last4);
    } catch (err: any) {
      setError(err?.message || 'Could not read the statement with this set-up.');
      setStage('IDLE');
    }
  };

  const cancelSetup = () => {
    setSetup(null);
    setStage('IDLE');
    setError(null);
  };

  // Change set-up, from the review: the same statement, the set-up's choices to start from.
  const changeSetup = () => {
    if (!ownBank) return;
    setupKind.current = ownBank.kind;
    setupRegrid.current = ownBank.regrid;
    openSetup({ grid: ownBank.grid, header: ownBank.header, layout: ownBank.layout, bank: ownBank.bank, profile: ownBank.profile, regrid: ownBank.regrid });
  };

  /** How the review names the set-up the statement was read with. */
  const setupLine = (): string => {
    if (!ownBank) return '';
    const name = ownBank.profile?.name ?? ownBank.bank;
    switch (ownBank.kept) {
      case 'matched': return `read with your ${name} set-up.`;
      case 'saved': return `read with your ${name} set-up, kept for its next statements.`;
      case 'queued': return `read with your ${name} set-up. It's kept once you're back online.`;
      case 'failed': return "read with this set-up. It couldn't be kept, so the next statement asks again.";
      case 'full': return `read with this set-up. You keep ${BANK_PROFILE_LIMITS.profiles} already: delete one in Your data to keep this one.`;
      default: return 'read with this set-up, not kept.';
    }
  };

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) {
            setError('No file found in input!');
            return;
        }
        await startWithFile(file);
  };

  // A statement chosen here, or opened in Wall-ette from another app.
  const startWithFile = async (file: File) => {
        setStage('PROCESSING');
        setError(null);
        setLocked(null);
        setPdfPassword('');
        setExtractedData([]);
        setStatementAccount(null);
        setNoAccountRead(false);
        setLegacyChoice(null);
        updateProgress('Reading file...');

        const isExcel = /\.(xlsx|xls|csv)$/i.test(file.name)
            || file.type.includes('sheet') || file.type.includes('excel') || isCsvFile(file);
        // Shown as the format step's choice, whichever way the file came.
        setFormat(isExcel ? 'Excel' : 'PDF');

        if (isExcel) {
            await processExcel(file);
            return;
        }

        // PDF path — read as base64 for pdf.js
        try {
            const base64 = await new Promise<string>((resolve, reject) => {
                const reader = new FileReader();
                reader.onload = () => {
                    try {
                        const result = reader.result as string;
                        resolve(result.split(',')[1]);
                    } catch (readerErr) {
                        reject(readerErr);
                    }
                };
                reader.onerror = () => reject(new Error('Could not read the selected file.'));
                reader.readAsDataURL(file);
            });
            await processPdf(base64);
        } catch (err) {
            let errorMsg = 'Failed to read file: Unknown error';
            if (typeof err === 'string') errorMsg = err;
            else if (err && typeof err === 'object' && 'message' in err) {
                errorMsg = (err as { message?: string }).message || errorMsg;
            }
            setError(errorMsg);
            setStage('IDLE');
        }
  };

  // A statement opened in Wall-ette from another app (services/incomingStatement.ts):
  // taken when the screen is free, as if it had been chosen here.
  const incoming = useSyncExternalStore(onIncomingStatement, incomingStatement);
  const taking = useRef(false);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => {
    if (!incoming || stage !== 'IDLE' || taking.current) return;
    taking.current = true;
    takeIncomingStatement()
      .then(file => { if (file && mounted.current) void startWithFile(file); })
      .catch((e: unknown) => { if (mounted.current) setError(e instanceof Error ? e.message : "Couldn't open that statement."); })
      .finally(() => { taking.current = false; });
    // startWithFile reads the latest state when it runs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [incoming, stage]);

  const handleDropAreaClick = () => {
    if (stage === 'IDLE') {
        fileInputRef.current?.click();
    }
  };

  // Step 1: the format picked opens the file picker for it straight away.
  const chooseFormat = (f: 'PDF' | 'Excel') => {
    setFormat(f);
    setError(null);
    const input = fileInputRef.current;
    if (input) {
      input.accept = f === 'Excel' ? '.xlsx,.xls,.csv' : '.pdf';
      input.click();
    }
  };

  const toggleSelection = (id: string) => {
      const newSet = new Set(selectedIds);
      if (newSet.has(id)) newSet.delete(id);
      else newSet.add(id);
      setSelectedIds(newSet);
  };

  const toggleAll = () => {
      if (selectedIds.size === extractedData.length) {
          setSelectedIds(new Set());
      } else {
          setSelectedIds(new Set(extractedData.map(t => t.id)));
      }
  };

  const confirmImport = () => {
      if (secondAccount) return;
      // Rows that take an app entry's place got its category and note when
      // staged (stageForReview); what the review shows is what's saved.
      const toImport = extractedData.filter(t => selectedIds.has(t.id));
      if (!reviewSummary || (toImport.length === 0 && !canUpdate)) return;

      // One adjustment entry that stands in for a missing statement window,
      // so the running balance matches the bank to the paisa.
      if (bridgeGap && tally?.gap) toImport.unshift(bridgeAdjustment(tally.gap));

      // Adjustments that stood in for a period this statement covers come out
      // in the same step, so its real rows don't count on top of them (with
      // the account known, only the account's own).
      const stale = tally
        ? tally.stale
        : staleAdjustments(accountView(wallet, account, { rows: extractedData, from: reviewSummary.minDate, to: reviewSummary.maxDate }).transactions, reviewSummary.minDate, reviewSummary.maxDate);

      log.debug(`Importing ${toImport.length} of ${extractedData.length} reviewed transactions, replacing ${stale.length} adjustment(s)`);
      // Opening balance + statement start let the context anchor each
      // account's balance to its earliest statement, so statements tally in
      // any order; every row read lets it mark the account's earlier entries.
      const result = importTransactions(toImport, {
          opening: parsedOpeningBalance,
          statementStart: reviewSummary.minDate,
          removeIds: [...stale, ...replaces],
          account,
          rowIds: extractedData.map(t => t.id),
      });

      // The receipt: what this import did, kept with the account's settings.
      const toReview = toImport
        .filter(t => t.type === TransactionType.EXPENSE && shownCategory(t, flowOf(t)) === TO_REVIEW)
        .reduce((sum, t) => sum + t.amount, 0);
      const done: ImportReceipt = {
          id: `receipt-${globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`}`,
          at: new Date().toISOString(),
          bank: source.bank,
          ...(statementAccount ? { last4: statementAccount.last4 } : {}),
          format: source.format,
          from: reviewSummary.minDate.slice(0, 10),
          to: reviewSummary.maxDate.slice(0, 10),
          rows: extractedData.length,
          added: result.added,
          duplicates: extractedData.filter(t => duplicateIds.has(t.id) && !selectedIds.has(t.id)).length,
          leftOut: extractedData.filter(t => !duplicateIds.has(t.id) && !selectedIds.has(t.id)).length,
          unreadable,
          replaced: Math.max(0, result.removed - replaces.length),
          bridged: !!(bridgeGap && tally?.gap),
          check: tally ? tallyToneOf(tally, bridgeGap) : null,
          ...(tally ? { closing: tally.closing, difference: tally.diff } : {}),
          ...(toReview > 0 ? { toReview: Math.round(toReview * 100) / 100 } : {}),
          ...(result.openingSet && accountPlan?.next ? { opening: accountPlan.next.opening } : {}),
          ...(result.retagged > 0 ? { marked: result.retagged } : {}),
          ...(replaces.length > 0 ? { fromApps: replaces.length } : {}),
      };
      saveImportReceipt(done);
      setReceipt(done);
      setImportedIds(new Set(toImport.map(t => t.id)));
      setStage('DONE');
      window.scrollTo(0, 0);
  }

  const handleDiscard = () => {
      setOwnBank(null);
      setSetup(null);
      setReceipt(null);
      setImportedIds(new Set());
      setUnreadable(0);
      setExtractedData([]);
      setSelectedIds(new Set());
      setParsedOpeningBalance(undefined);
      setParsedClosingBalance(undefined);
      setStatementAccount(null);
      setLegacyChoice(null);
      setBridgeGap(false);
      setStage('IDLE');
  }


  return {
    account,
    accountNote,
    accountPlan,
    accounts,
    balanceStatus,
    bankChoices,
    bridgeGap,
    canUpdate,
    cancelEdit,
    cancelSetup,
    categoryStatus,
    changeSetup,
    chooseFormat,
    confirmImport,
    currentPage,
    duplicateIds,
    editingTx,
    error,
    extractedData,
    fileInputRef,
    finishSetup,
    flipAllTypes,
    format,
    formatAmount,
    handleDiscard,
    handleDropAreaClick,
    handleFileSelect,
    importReceipts,
    importedIds,
    labelOf,
    legacy,
    legacySuggestion,
    loadingMessage,
    locked,
    noAccountRead,
    nothingToAdd,
    olderRows,
    openEditModal,
    openingBalanceAsOf,
    ownBank,
    paginatedData,
    parsedClosingBalance,
    parsedOpeningBalance,
    parserUsed,
    pdfPassword,
    receipt,
    reimportHint,
    replaces,
    reviewStep,
    reviewSummary,
    saveEdit,
    secondAccount,
    selectedIds,
    setBridgeGap,
    setCurrentPage,
    setEditingTx,
    setFormat,
    setLegacyChoice,
    setPdfPassword,
    setReviewStep,
    setSelectedIds,
    setShowDuplicateInfo,
    setStatementAccount,
    setup,
    setupLine,
    setupRun,
    showDuplicateInfo,
    stage,
    statementAccount,
    tally,
    tallyMessage,
    tallyTone,
    toReviewAfter,
    toggleAll,
    toggleSelection,
    totalPages,
    unassignedOpening,
    unlockPdf,
    unreadable,
    user,
  };
}

/** Everything a step of the import shows or does. */
export type ImportModel = ReturnType<typeof useImport>;
