/**
 * Import a statement: its state and what each step does (from 1.10.0 in a
 * file of its own; components/data/ImportStatement.tsx and the steps in this
 * folder show it). Reading the file with the built-in readers or your own
 * bank's set-up (useBankSetup.ts, from 1.13.0), the review's balance check
 * and categories, and the import.
 */
import { useState, useRef, useEffect, useMemo, useCallback, useSyncExternalStore } from 'react';
import { Transaction, TransactionType } from '../../types';
import { OtherDocumentFound, parseStatementPdf, StatementLockedError, UnknownPdfError } from '../../services/idfcParser';
import { isLoanKey, planLenderDocument, type LenderPlan } from '../../services/documents/applyLender';
import { planCas, type CasPlan } from '../../services/documents/applyCas';
import { planAis, type AisPlan } from '../../services/documents/applyAis';
import { aisChanges, casChanges, lenderChanges, type OtherDocument } from '../../services/documents/changes';

/** What a document read at Import does to this wallet, by its kind. */
export type DocumentPlan = { kind: 'lender'; plan: LenderPlan } | { kind: 'cas'; plan: CasPlan } | { kind: 'ais'; plan: AisPlan };
import IDFCBankParser, { NoTableError, isCsvFile } from '../../services/IDFCBankParser';
import { useAuth } from '../../context/AuthContext';
import { useBankSetup } from './useBankSetup';
import { accountView, bridgeAdjustment, findDuplicates, fromExcel, importTally, mergeImport, staleAdjustments, statementKey, suggestLegacy, tallyTone as tallyToneOf, toTransactions, unreadableRows, type StatementAccount, type StatementRow, type WalletLedger } from '../../services/statementImport';
import { accountChoices, accountLabel } from '../../services/accounts';
import { useWallet } from '../../context/WalletContext';
import { log } from '../../utils/log';
import { useBackHandler } from '../../utils/backStack';
import { reviewPayees } from '../../services/review';
import { isUnsorted } from '../../services/ledger/wallet';
import { fieldLabel } from '../../services/ledger/fields';
import { categoryOfField } from '../../services/ledger/legacy';
import { type ImportReceipt } from '../../services/importReceipt';
import { capturedRows, carryOver, isCaptured } from '../../services/captured';
import { useLimits } from '../../services/plan';
import { takesAccount } from '../../services/planRules';
import { ITEMS_PER_PAGE, showDay, type EditingTransaction } from './parts';
import { accountNote as accountNoteText, balanceStatus as balanceStatusOf, categoryStatus as categoryStatusOf, tallyMessage as tallyMessageText } from './reviewText';
import { incomingStatement, onIncomingStatement, takeIncomingStatement } from '../../services/incomingStatement';
import { ImportProblem, importErrorText } from '../../services/importErrors';

export function useImport() {
  const {
      importTransactions, transactions: existingTransactions, storedTransactions,
      unassignedOpening, openingBalanceAsOf, accounts, formatAmount,
      flowOf, bookingOf, book, importReceipts, saveImportReceipt, ledgerSettings, applyDocument,
  } = useWallet();
  // What a row shows as its category: its field's name, or "To review" while unsorted (1.15.0).
  const categoryOf = useCallback((t: Transaction): string => {
      const b = bookingOf(t);
      if (!b) return t.category;
      if (isUnsorted(b.field)) return 'To review';
      const f = book.chart.get(b.field);
      return f ? fieldLabel(f) : t.category;
  }, [bookingOf, book]);
  // A row Review will ask about: one the ledger can't book yet (Unsorted).
  const isToReview = useCallback((t: Transaction) => {
      const b = bookingOf(t);
      return !!b && isUnsorted(b.field);
  }, [bookingOf]);
  // An account as the wallet names it (its name, if it has one).
  const labelOf = (a: { bank: string; last4: string; kind?: 'card' }): string => {
    const known = accounts[statementKey(a)];
    return known ? accountLabel(known) : accountLabel(a);
  };
  // Bank accounts a statement without a number could be from.
  const bankChoices = useMemo(() => accountChoices(accounts).filter(c => !c.cash), [accounts]);
  // The plan's limits (services/planRules.ts): Free takes one bank account's
  // statements and Essential two (and two cards); every row is saved, and
  // Pulse shows the plan's months. Open everything until paid plans are on.
  const limits = useLimits(accounts);

  // Stages: IDLE (choose a file), PROCESSING (reading it), REVIEW (the rows),
  // DONE (the receipt, and the payments to review); DOCUMENT (from 1.15.0) a
  // lender's statement or certificate: what it gives the books, to apply.
  const [stage, setStage] = useState<'IDLE' | 'PROCESSING' | 'SETUP' | 'REVIEW' | 'DONE' | 'DOCUMENT'>('IDLE');
  const [document, setDocument] = useState<OtherDocument | null>(null);
  const [documentApplied, setDocumentApplied] = useState<DocumentPlan | null>(null);
  // What the document does to this wallet: the EMIs it splits, what's owed, a certificate's year; a CAS's values.
  const documentPlan = useMemo((): DocumentPlan | null => {
      if (document?.kind === 'cas') return { kind: 'cas', plan: planCas(document.doc, ledgerSettings.holdings) };
      if (document?.kind === 'ais') return { kind: 'ais', plan: planAis(document.doc, book.postings) };
      if (document?.kind !== 'lender') return null;
      const loans = new Map<string, { key: string; label?: string }>();
      for (const a of book.accounts.values()) if (isLoanKey(a.key)) loans.set(a.key, { key: a.key, ...(a.label ? { label: a.label } : {}) });
      for (const l of ledgerSettings.loans) loans.set(l.account, { key: l.account, ...(l.label ? { label: l.label } : {}) });
      const plan = planLenderDocument(document.doc, { entries: existingTransactions, booked: book.entries, loans: [...loans.values()] });
      return plan ? { kind: 'lender', plan } : null;
  }, [document, book, ledgerSettings.loans, ledgerSettings.holdings, existingTransactions]);
  const applyReadDocument = () => {
      if (!documentPlan || documentApplied) return;
      applyDocument(documentPlan.kind === 'cas' ? casChanges(documentPlan.plan) : documentPlan.kind === 'ais' ? aisChanges(documentPlan.plan) : lenderChanges(documentPlan.plan));
      setDocumentApplied(documentPlan);
      window.scrollTo(0, 0);
  };
  // The five steps the person sees (ImportSteps): the format, then the
  // statement (IDLE), the balance check and the categories (REVIEW, each with
  // its own status), then the summary (DONE).
  const [format, setFormat] = useState<'PDF' | 'Excel' | null>(null);
  const [reviewStep, setReviewStep] = useState<'balance' | 'categories'>('balance');
  // The bank the reader recognised and the file's format, for the receipt.
  const [source, setSource] = useState<{ bank: string | null; format: 'PDF' | 'Excel' | 'CSV' }>({ bank: null, format: 'PDF' });
  const { user } = useAuth();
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
  const [statementAccount, setStatementAccount] = useState<{ bank: string; last4: string; kind?: 'card' } | null>(null);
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
    const key = statementKey(account);
    const r = mergeImport(wallet, [], { opening: parsedOpeningBalance, statementStart: reviewSummary.minDate, account, rowIds });
    return { known: wallet.accounts?.[key] ?? null, next: r.account?.anchor ?? null, marks: r.retagged.length };
  }, [account, reviewSummary, wallet, parsedOpeningBalance, rowIds]);
  // Importing a statement again, with every row already in the wallet,
  // still sets the account's opening balance or marks its entries.
  const nothingToAdd = selectedIds.size === 0;
  // A statement of a bank account or card past the plan's limit isn't taken
  // (planRules.ts takesAccount): which lock it shows. Rows older than the
  // plan's months are taken; Pulse and the reports show them with a plan
  // that has more months.
  const statementKeyNow = statementAccount ? statementKey(statementAccount) : null;
  const overLimit: 'bank-account' | 'card' | null = takesAccount(limits, statementKeyNow) ? null
    : statementAccount?.kind === 'card' ? 'card' : 'bank-account';
  const secondAccount = overLimit !== null;
  const from = limits.from;
  const olderRows = from
    ? extractedData.filter(t => selectedIds.has(t.id) && t.date.slice(0, 10) < from).length
    : 0;
  const canUpdate = !!accountPlan && (!!accountPlan.next || accountPlan.marks > 0);
  const reviewFormat = { money: formatAmount, day: showDay };
  const accountNote = (): string => accountNoteText({
    account, plan: accountPlan, asked: !!legacySuggestion, legacy, unassignedOpening, format: reviewFormat,
  });

  // Card tone (services/statementImport.ts tallyTone): 'ok' when the wallet
  // will match the bank; 'note' when the statement checks out row for row but
  // the wallet's total covers more than this account; 'off' when the import
  // itself is short.
  const tallyBridged = !!(tally?.gap && bridgeGap && tally.matched);
  const statementChecks = tally?.statement?.complete === true;
  const tallyTone = tally ? tallyToneOf(tally, bridgeGap) : null;

  // The two statuses of a review, kept apart: does the statement add up
  // (the balance check), and what's still to name (the categories). The
  // words are in reviewText.ts.
  const balanceStatus = balanceStatusOf(tallyTone, statementAccount?.kind === 'card');
  const toNameCount = useMemo(
    () => extractedData.filter(t => selectedIds.has(t.id) && t.type === TransactionType.EXPENSE && isToReview(t)).length,
    [extractedData, selectedIds, isToReview],
  );
  const categoryStatus = categoryStatusOf(toNameCount);

  // The card's words: what's wrong with the import itself first, then how
  // the wallet's total relates to this one account.
  const tallyMessage = (): string => tallyMessageText({
    tally, tone: tallyTone, bridged: tallyBridged, account, label: labelOf, statementChecks,
    opening: parsedOpeningBalance, legacy, format: reviewFormat,
  });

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
      category: categoryOf(tx),
      field: bookingOf(tx)?.field ?? '',
      fieldPicked: false,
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
        ? {
            ...t, merchant: editingTx.merchant, amount: editingTx.amount, type: editingTx.type, date: editingTx.date,
            // A field picked here is saved with the old name that counts the same way, for earlier versions.
            ...(editingTx.fieldPicked && editingTx.field
              ? { field: editingTx.field, category: categoryOfField(editingTx.field, editingTx.type === TransactionType.EXPENSE) }
              : {}),
          }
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
          throw new ImportProblem('No transactions found in this statement. Check it lists transactions with dates and amounts.');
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

  // Your own bank (useBankSetup.ts): a statement the built-in readers can't
  // read is set up once (SETUP), then read with the set-up.
  const bank = useBankSetup({
    setStage, setError, progress: msg => updateProgress(msg), storeStatementMeta, setSource,
    setStatementAccount, setNoAccountRead, setLegacyChoice, setUnreadable, stageForReview,
  });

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
            throw new ImportProblem("Couldn't find transactions in this PDF. If your bank's net banking offers the statement as Excel or CSV, import that instead.");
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
        setStatementAccount(known && result.header.accountLast4
            ? { bank: known, last4: result.header.accountLast4, ...(result.header.kind === 'card' ? { kind: 'card' as const } : {}) }
            : null);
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
        if (err instanceof OtherDocumentFound) {
            // A lender's statement or certificate: evidence for the books, not entries to add.
            setLocked(null);
            setPdfPassword('');
            setSource({ bank: err.document.kind === 'lender' ? err.document.doc.lender : err.document.kind === 'cas' ? err.document.doc.source : 'AIS', format: 'PDF' });
            setDocument(err.document);
            setDocumentApplied(null);
            setStage('DOCUMENT');
            return;
        }
        if (err instanceof UnknownPdfError) {
            setLocked(null);
            setPdfPassword('');
            try {
                await bank.readOwnPdf(err);
            } catch (e: any) {
                log.warn('PDF set-up failed:', e?.message);
                setError(importErrorText('PDF', e));
                setStage('IDLE');
            }
            return;
        }
        log.warn('PDF import failed:', err?.message);
        setError(importErrorText('PDF', err));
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

        let result: Awaited<ReturnType<typeof IDFCBankParser.parseExcel>>;
        try {
            result = await IDFCBankParser.parseExcel(file);
        } catch (err) {
            if (!(err instanceof NoTableError)) throw err;
            await bank.readOwnBank(file, kind);
            return;
        }
        if (result.transactions.length === 0) {
            throw new ImportProblem(`No transactions found in this ${kind} file. Check it's the statement itself, with a row for each payment.`);
        }

        bank.forget();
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
        setError(importErrorText(kind, err));
        setStage('IDLE');
    }
  };

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
        // No file: the picker was closed without one. Nothing to say.
        const file = e.target.files?.[0];
        if (!file) return;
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
                // The phone couldn't hand the file over (gone, or in a cloud
                // that's offline).
                reader.onerror = () => reject(new ImportProblem("Couldn't open this file. Check it's still on your phone, then choose it again."));
                reader.readAsDataURL(file);
            });
            await processPdf(base64);
        } catch (err) {
            log.warn('PDF not read:', err instanceof Error ? err.message : err);
            setError(importErrorText('PDF', err));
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
        .filter(t => t.type === TransactionType.EXPENSE && isToReview(t))
        .reduce((sum, t) => sum + t.amount, 0);
      const done: ImportReceipt = {
          id: `receipt-${globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`}`,
          at: new Date().toISOString(),
          bank: source.bank,
          ...(statementAccount ? { last4: statementAccount.last4, ...(statementAccount.kind === 'card' ? { kind: 'card' as const } : {}) } : {}),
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
      bank.clear();
      setDocument(null);
      setDocumentApplied(null);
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
    applyReadDocument,
    balanceStatus,
    bankChoices,
    bridgeGap,
    canUpdate,
    cancelEdit,
    cancelSetup: bank.cancelSetup,
    categoryStatus,
    changeSetup: bank.changeSetup,
    chooseFormat,
    confirmImport,
    currentPage,
    document,
    documentApplied,
    documentPlan,
    duplicateIds,
    editingTx,
    categoryOf,
    error,
    extractedData,
    fileInputRef,
    finishSetup: bank.finishSetup,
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
    ownBank: bank.ownBank,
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
    overLimit,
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
    setup: bank.setup,
    setupLine: bank.setupLine,
    setupRun: bank.setupRun,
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
