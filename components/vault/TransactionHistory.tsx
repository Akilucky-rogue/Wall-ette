import React, { useCallback, useState, useMemo } from 'react';
import { AppScreen, Transaction, TransactionType } from '../../types';
import CategoryPicker from '../home/CategoryPicker';
import { categoryIcon } from '../../utils/categoryIcon';
import { chartWith } from '../../services/ledger/ownFields';
import { fieldLabel } from '../../services/ledger/fields';
import { clearingDetail, entryStatus, periodTotals, type StatusTone } from '../../services/ledger/entryView';
import { isUnsorted } from '../../services/ledger/wallet';
import { tdsKindOfField } from '../../services/ledger/tds';
import { takeSection } from '../../utils/screenSection';
import { useWallet } from '../../context/WalletContext';
import { getSymbol, inputDigits, toBase, toShown } from '../../utils/currencyUtils';
import { addDays, byNewest, isDay, localDay, parseDay, toDay } from '../../utils/dates';
import { MOVED_LABELS } from '../../services/spend';
import { bankWords } from '../../services/narration';
import { Mascot } from '../ui/Brand';
import { prettyMerchant } from '../../services/analyticsService';
import { paymentRail } from '../../utils/names';
import DuplicateEntries from './DuplicateEntries';
import WalletArriving from '../app/WalletArriving';
import { removed } from '../../utils/haptics';
import { useBackHandler } from '../../utils/backStack';
import { CASH_KEY, accountLabel, accountShortLabel, accountSummaries, cardKeys, entryAccount, legacyAccount, OTHER_ENTRIES } from '../../services/accounts';
import AccountPicker from '../home/AccountPicker';
import { useLimits } from '../../services/plan';
import { editable } from '../../services/planRules';
import { openPlans } from '../../services/planSheet';
import { takeVaultAccount } from '../../utils/vaultAccount';
import { moneyInPayer, viaName } from '../../services/paymentAlerts';
import { bankReference } from '../../services/statementImport';
import Garden from '../ui/Garden';
import { useAuth } from '../../context/AuthContext';
import { groupTitle } from '../../services/hub';
import { hubById, linkState, shareOf } from '../../services/hubLedger';
import { useHub } from '../hub/useHub';
import SplitEntrySheet from '../hub/SplitEntrySheet';
import { canSplit } from '../../services/planRules';
import { IS_WEB } from '../../utils/platform';
import { TopBarRow } from '../home/HomeBar';
import { VaultScopeSwitch, VaultTabs } from './VaultTabs';
import OwnOnly from './OwnOnly';
import { useVaultScope } from './vaultScope';
import { useVaultMonth } from './vaultMonth';
import { useShared } from '../../context/SharedContext';
import { QuestionsSheet } from '../shared/SharedSheets';
import type { Share, ShareQuestion } from '../../services/shareStore';
import { useProfiles } from '../../context/ProfilesContext';

/**
 * A name for money in from a payment app that the app saved without one
 * (1.6.0 left cashback unnamed): "Google Pay cashback" rather than
 * "Unknown payee". Anything else without a name stays unknown.
 */
const KIND_OF: Record<string, 'cashback' | 'refund' | 'interest'> = { Bonus: 'cashback', Refunds: 'refund', 'Interest Income': 'interest' };
function unnamedPayer(t: Transaction): string | null {
  const kind = KIND_OF[t.category];
  if (!t.via || !kind || t.type !== TransactionType.INCOME) return null;
  return moneyInPayer({ app: t.via, kind }) ?? null;
}

// The list draws this many entries at a time, and the next lot on request:
// thousands of rows at once made Vault slow to open and to scroll. The
// totals, the count and the CSV export still cover every match.
const PAGE = 100;

// How a transfer reads in a row: shorter than its field's name (1.15.0).
const TRANSFER_WORDS: Readonly<Record<string, string>> = { 'TR-002': 'To Cash', 'TR-003': 'From Cash', 'TR-010': 'Card bill' };

// Where an entry stands, as its mark and icon (the owner's design, 1.15.0). Static class strings: Tailwind keeps only those it sees.
const TONE: Readonly<Record<StatusTone, { pill: string; tint: string; icon?: string }>> = {
  review: { pill: 'bg-premium-charcoal text-white', tint: 'bg-gray-100 text-muted-taupe', icon: 'help' },
  waiting: { pill: 'bg-sand-light text-sand', tint: 'bg-sand-light text-sand', icon: 'hourglass_top' },
  moved: { pill: 'bg-lavender-light text-lavender', tint: 'bg-lavender-light text-lavender', icon: 'swap_horiz' },
  done: { pill: 'bg-sage-light text-sage', tint: '' },
  estimate: { pill: 'bg-gray-100 text-muted-taupe', tint: '' },
};

interface TransactionHistoryProps {
  onNavigate: (screen: AppScreen) => void;
}

// The time an entry was added, when it was added on the day it is dated.
// Imported rows and back-dated entries have no time of their own.
const entryTime = (t: Transaction): string | null =>
  t.createdAt && toDay(t.createdAt) === t.date
    ? new Date(t.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : null;

/** Entries typed in or read from an app can change account; a statement's rows stay in its account. */
/** Worked out, never saved: Cash's side of a withdrawal, what a count of Cash found (1.15.0). */
const workedOut = (t: Transaction): boolean => !!t.cashOf || !!t.countOf;
const accountEditable = (t: Transaction | null): boolean => !!t && !workedOut(t) && (!!t.createdAt || !!t.via) && !t.id.startsWith('import-');

const TransactionHistory: React.FC<TransactionHistoryProps> = ({ onNavigate }) => {
  // A business's wallet offers its own categories first (from 1.13.0).
  const business = useProfiles().activeProfile?.type === 'business';
  const { transactions, counted, flowOf, bookingOf, ledgerSettings, removeClearing, ownFields, addOwnField, deleteTransaction, editTransaction, formatAmount, formatAmountCompact, formatWhole, formatEntry, shownRate, shownCurrency, walletLoaded, isOnline, accounts, unassignedOpening, refresh, cashMoves, ownPairs, refusePair } = useWallet();
  const scope = useVaultScope();
  // Clearings by id: an entry a clearing explained shows its parts (1.15.0).
  const clearingById = useMemo(() => new Map(ledgerSettings.clearings.map(c => [c.id, c])), [ledgerSettings]);
  const chart = useMemo(() => chartWith(ownFields), [ownFields]);
  // A saved amount as the edit box and the amount filter see it: as typed
  // when typed in the currency shown, else converted, to the decimals that
  // currency can hold.
  const shownOf = (t: Transaction): number =>
    t.typedCurrency === shownCurrency && typeof t.typedAmount === 'number'
      ? t.typedAmount
      : toShown(t.amount, shownRate, inputDigits(shownCurrency, shownRate));
  // Amounts typed here (filters, edits) are in the currency shown; saved amounts are rupees.
  const symbol = getSymbol(shownCurrency);
  // All, money in, money out, or (the web app, after 1.9.0) transfers: money
  // moved between your accounts, to family or investments, and transfers
  // still to sort.
  // 1.15.0 (the owner's design): All, Money in, Spending, Moved, and what's still to review.
  const [activeType, setActiveType] = useState<'ALL' | 'IN' | 'SPEND' | 'MOVED' | 'REVIEW'>('ALL');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  // Shared: questions someone you share with asked about an entry (its
  // part lent in Split, or Cash's side of it, is the same entry here).
  const { owned, questions } = useShared();
  const askedAbout = useMemo(() => {
    const m = new Map<string, { share: Share; q: ShareQuestion }[]>();
    for (const share of owned) for (const q of questions[share.id] ?? []) {
      const id = q.entryId.replace(/~lent$/, '').replace(/^cash-/, '');
      const list = m.get(id);
      if (list) list.push({ share, q }); else m.set(id, [{ share, q }]);
    }
    return m;
  }, [owned, questions]);
  const [answering, setAnswering] = useState<Share | null>(null);
  
  // Filter States
  const [showFilters, setShowFilters] = useState(false);
  // A month at a time by default (the owner's design), stepped from the header; or all time, or the last N days.
  const [dateFilter, setDateFilter] = useState<'ALL' | '7_DAYS' | '30_DAYS' | '90_DAYS' | 'MONTH'>('MONTH');
  // The month every Vault view shows (components/vault/vaultMonth.ts): until stepped, the newest
  // statement's (1.15.0), so a statement imported on the 3rd opens on the month it covers.
  const [month, stepVaultMonth] = useVaultMonth(transactions);
  // Opened from Review: what's still to sort, every month.
  React.useLayoutEffect(() => {
    if (takeSection('toReview')) { setActiveType('REVIEW'); setDateFilter('ALL'); }
  }, []);
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  // One bank account's entries (services/accounts.ts), or 'ALL'.
  const [accountFilter, setAccountFilter] = useState<string>('ALL');
  // Opened from Accounts: just that account's entries.
  React.useEffect(() => {
    const key = takeVaultAccount();
    if (key) setAccountFilter(key);
  }, []);
  // The accounts to filter by, once there's more than one place entries are.
  const accountChoices = useMemo(() => {
    const { accounts: list, other } = accountSummaries([...transactions, ...cashMoves], accounts, unassignedOpening);
    // Cards (1.15.0) aren't among the balances, but their entries are filtered the same way.
    const cards = cardKeys(accounts).map(key => {
      const a = accounts[key];
      return { key, label: accountLabel(a), short: accountShortLabel(a), balance: 0, entries: 0, latest: null };
    });
    const all = [...list, ...cards, ...(other ? [other] : [])];
    return all.length > 1 || accountFilter !== 'ALL' ? all : [];
  }, [transactions, cashMoves, accounts, unassignedOpening, accountFilter]);
  // Which account an entry is in, by name, once there's more than one place.
  const placeOf = (t: Transaction): string | null => {
    if (accountChoices.length < 2 || accountFilter !== 'ALL') return null;
    const key = entryAccount(t, legacy);
    return key === OTHER_ENTRIES ? null : accountChoices.find(a => a.key === key)?.short ?? null;
  };
  const byId = useMemo(() => new Map(transactions.map(t => [t.id, t])), [transactions]);
  const legacy = useMemo(() => legacyAccount(accounts), [accounts]);
  // Essential's limits: older than its 12 months, or in a second bank
  // account, reads but doesn't change (services/planRules.ts).
  const limits = useLimits(accounts);
  const canEdit = (t: Transaction) => !workedOut(t) && editable(limits, { date: t.date, account: entryAccount(t, legacy) }, OTHER_ENTRIES);
  // A statement's row (no time it was typed, not read from an app): its amount, date and text are the bank's.
  const sourceLocked = (t: Transaction) => !t.createdAt && !t.via;
  // Hub (from 1.7.0): a payment split with friends, or money paid back.
  const { user } = useAuth();
  const hub = useHub(user?.uid);
  const [splitting, setSplitting] = useState<Transaction | null>(null);
  const hubViews = useMemo(() => hubById(hub.groups), [hub.groups]);
  const hubPlace = (groupId: string): string | null => {
    const g = hub.groups.find(x => x.group.id === groupId)?.group;
    return g && user ? groupTitle(g, user.uid) : null;
  };
  const [sortBy, setSortBy] = useState<'DATE_DESC' | 'DATE_ASC' | 'AMOUNT_DESC' | 'AMOUNT_ASC'>('DATE_DESC');
  const [minAmount, setMinAmount] = useState<string>('');
  const [maxAmount, setMaxAmount] = useState<string>('');
  const [debouncedSearch, setDebouncedSearch] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState<string>('');

  // Delete Confirmation State
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [showToast, setShowToast] = useState(false);
  const [toastMsg, setToastMsg] = useState('Transaction updated');
  
  // Clear All Confirmation

  // Edit Transaction State
  const [editingTransaction, setEditingTransaction] = useState<Transaction | null>(null);
  // The category picker over the edit sheet.
  const [catPicker, setCatPicker] = useState(false);
  const [editForm, setEditForm] = useState({
    merchant: '',
    amount: '',
    category: '',
    // The field (1.15.0) as booked now, and whether it was picked here.
    field: '',
    fieldPicked: false,
    date: '',
    note: '',
    type: TransactionType.EXPENSE as TransactionType,
    account: '',
    // TDS taken off income before it reached you (1.15.0), in rupees: the income counts in full.
    tds: '',
  });
  const [editSaving, setEditSaving] = useState(false);

  const categories = useMemo(() => {
    const cats = new Set(transactions.map(t => t.category));
    return ['ALL', ...Array.from(cats).sort()];
  }, [transactions]);

  // Get category stats for filter badges
  const categoryStats = useMemo(() => {
    const stats: Record<string, { count: number; total: number }> = {};
    transactions.forEach(t => {
      if (!stats[t.category]) stats[t.category] = { count: 0, total: 0 };
      stats[t.category].count++;
      stats[t.category].total += t.amount;
    });
    return stats;
  }, [transactions]);

  const filteredTransactions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const today = localDay();
    // Cash's own view shows the cash that came from withdrawals too.
    const source = accountFilter === CASH_KEY ? [...transactions, ...cashMoves] : transactions;
    const filtered = source.filter(t => {
      // Search filter
      if (q) {
        const inMerchant = (t.merchant || '').toLowerCase().includes(q);
        const inCategory = t.category.toLowerCase().includes(q);
        const inNote = (t.note || '').toLowerCase().includes(q);
        const inAmount = String(t.amount).includes(q) || String(shownOf(t)).includes(q);
        if (!inMerchant && !inCategory && !inNote && !inAmount) return false;
      }
      // Type: what the ledger made of it (services/ledger/counting.ts)
      if (activeType !== 'ALL') {
        const b = bookingOf(t);
        const review = !!b && isUnsorted(b.field);
        const info = flowOf(t);
        if (activeType === 'REVIEW' && !review) return false;
        if (activeType === 'IN' && info.flow !== 'income') return false;
        if (activeType === 'SPEND' && info.flow !== 'spend') return false;
        if (activeType === 'MOVED' && (info.flow !== 'moved' || review)) return false;
      }
      
      // Category Filter
      if (categoryFilter !== 'ALL' && t.category !== categoryFilter) return false;

      // Account Filter
      if (accountFilter !== 'ALL' && entryAccount(t, legacy) !== accountFilter) return false;

      // Date: the month shown, or the last N days counting today. A search looks through every month.
      if (q) { /* all time */ } else if (dateFilter === 'MONTH') {
        if (t.date.slice(0, 7) !== month) return false;
      } else if (dateFilter !== 'ALL') {
        const days = dateFilter === '7_DAYS' ? 7 : dateFilter === '30_DAYS' ? 30 : 90;
        if (t.date < addDays(today, 1 - days)) return false;
      }

      // Amount Range Filter
      const minAmt = parseFloat(minAmount);
      const maxAmt = parseFloat(maxAmount);
      const shown = shownOf(t);
      if (!isNaN(minAmt) && shown < minAmt) return false;
      if (!isNaN(maxAmt) && shown > maxAmt) return false;

      return true;
    });
    // Apply sorting. Dates are local days, so they sort as strings.
    if (sortBy === 'AMOUNT_DESC') return filtered.sort((a, b) => b.amount - a.amount);
    if (sortBy === 'AMOUNT_ASC') return filtered.sort((a, b) => a.amount - b.amount);
    return filtered.sort(sortBy === 'DATE_ASC' ? (a, b) => byNewest(b, a) : byNewest);
  }, [transactions, cashMoves, activeType, flowOf, bookingOf, dateFilter, month, categoryFilter, accountFilter, legacy, sortBy, minAmount, maxAmount, searchQuery, shownRate]);

  // One group per day, newest first, with the day's net; sorted by amount,
  // one group in that order instead.
  const groupedTransactions = useMemo(() => {
    if (sortBy === 'AMOUNT_DESC' || sortBy === 'AMOUNT_ASC') {
      return filteredTransactions.length
        ? [{ key: 'amount', label: sortBy === 'AMOUNT_DESC' ? 'Largest first' : 'Smallest first', net: null as number | null, items: filteredTransactions }]
        : [];
    }
    const todayKey = localDay();
    const yesterdayKey = addDays(todayKey, -1);
    const thisYear = new Date().getFullYear();
    const groups: { key: string; label: string; net: number | null; items: Transaction[] }[] = [];
    const byDay = new Map<string, (typeof groups)[number]>();
    for (const t of filteredTransactions) {
      const key = isDay(t.date) ? t.date : localDay(parseDay(t.date));
      let g = byDay.get(key);
      if (!g) {
        const d = parseDay(key);
        const label = key === todayKey ? 'Today'
          : key === yesterdayKey ? 'Yesterday'
          : d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', ...(d.getFullYear() === thisYear ? {} : { year: 'numeric' }) });
        g = { key, label, net: 0, items: [] };
        byDay.set(key, g);
        groups.push(g);
      }
      g.items.push(t);
      g.net = (g.net ?? 0) + (t.type === TransactionType.INCOME ? t.amount : -t.amount);
    }
    return groups;
  }, [filteredTransactions, sortBy]);

  // How far down the list is drawn. A new search, filter or order starts
  // again from the first page.
  const pageKey = [activeType, dateFilter, month, categoryFilter, accountFilter, sortBy, minAmount, maxAmount, searchQuery].join('|');
  const [paging, setPaging] = useState({ key: pageKey, count: PAGE });
  const shownCount = paging.key === pageKey ? paging.count : PAGE;
  const showMore = () => setPaging({ key: pageKey, count: shownCount + PAGE });

  // The first `shownCount` entries, in their groups. A day cut short keeps
  // its whole day's net, and the rest of the day follows under it.
  const shownGroups = useMemo(() => {
    let left = shownCount;
    const shown: typeof groupedTransactions = [];
    for (const g of groupedTransactions) {
      if (left <= 0) break;
      shown.push(g.items.length <= left ? g : { ...g, items: g.items.slice(0, left) });
      left -= g.items.length;
    }
    return shown;
  }, [groupedTransactions, shownCount]);
  const hiddenCount = Math.max(0, filteredTransactions.length - shownCount);

  // Exact amounts in the ledger, without ".00".
  const exact = (t: Transaction) => { const s = formatEntry(t); return s.endsWith('.00') ? s.slice(0, -3) : s; };

  // The period's totals (the owner's design): money in and spending from the
  // ledger, money moved, and how many entries are still to review.
  const inPeriod = useCallback((day: string) => {
    if (dateFilter === 'MONTH') return day.slice(0, 7) === month;
    if (dateFilter === 'ALL') return true;
    const days = dateFilter === '7_DAYS' ? 7 : dateFilter === '30_DAYS' ? 30 : 90;
    return day >= addDays(localDay(), 1 - days);
  }, [dateFilter, month]);
  const periodSums = useMemo(() => {
    const accountOk = (t: Transaction) => accountFilter === 'ALL' || entryAccount(t, legacy) === accountFilter;
    const list = transactions.filter(accountOk);
    const totals = periodTotals(list, counted.filter(accountOk), bookingOf, flowOf, inPeriod);
    let toReviewCount = 0;
    for (const t of list) { const b = bookingOf(t); if (b && isUnsorted(b.field) && inPeriod(t.date.slice(0, 10))) toReviewCount++; }
    return { ...totals, toReviewCount };
  }, [transactions, counted, bookingOf, flowOf, inPeriod, accountFilter, legacy]);
  const monthName = (m: string) => parseDay(`${m}-01`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
  const stepMonth = stepVaultMonth;
  const periodName = dateFilter === 'MONTH' ? parseDay(`${month}-01`).toLocaleDateString('en-GB', { month: 'long' })
    : dateFilter === 'ALL' ? 'all' : dateFilter === '7_DAYS' ? 'the last 7 days' : dateFilter === '30_DAYS' ? 'the last 30 days' : 'the last 90 days';

  // Count active filters
  const activeFilterCount = useMemo(() => {
    let count = 0;
    if (dateFilter !== 'ALL' && dateFilter !== 'MONTH') count++;
    if (categoryFilter !== 'ALL') count++;
    if (accountFilter !== 'ALL') count++;
    if (minAmount || maxAmount) count++;
    if (sortBy !== 'DATE_DESC') count++;
    return count;
  }, [dateFilter, categoryFilter, accountFilter, minAmount, maxAmount, sortBy]);

  // Debounce: update searchQuery 250ms after debouncedSearch changes
  React.useEffect(() => {
    const t = setTimeout(() => setSearchQuery(debouncedSearch), 250);
    return () => clearTimeout(t);
  }, [debouncedSearch]);

  const toggleExpand = (id: string) => {
    setExpandedId(prev => prev === id ? null : id);
  };

  const clearFilters = () => {
    setActiveType('ALL');
    setDateFilter('MONTH');
    setCategoryFilter('ALL');
    setAccountFilter('ALL');
    setSortBy('DATE_DESC');
    setMinAmount('');
    setMaxAmount('');
    setDebouncedSearch('');
    setSearchQuery('');
    setShowFilters(false);
  }

  const requestDelete = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setDeleteId(id);
  }

  const confirmDelete = () => {
    if (deleteId) {
        deleteTransaction(deleteId);
        removed();
        setDeleteId(null);
        setToastMsg('Entry deleted');
        setShowToast(true);
        setTimeout(() => setShowToast(false), 3000);
    }
  }
  
  const handleExportCSV = () => {
    const headers = ["Date", "Merchant", "Category", "Amount", "Type", "Note"];
    const csvContent = [
        headers.join(","),
        ...filteredTransactions.map(t => {
            const date = parseDay(t.date).toLocaleDateString('en-GB');
            const merchant = `"${(t.merchant || "").replace(/"/g, '""')}"`;
            const category = `"${t.category.replace(/"/g, '""')}"`;
            const amount = t.amount.toFixed(2);
            // Inflow or Outflow (from 1.13.0; the stored INCOME or EXPENSE until then).
            const type = t.type === TransactionType.INCOME ? 'Inflow' : 'Outflow';
            const note = `"${(t.note || "").replace(/"/g, '""')}"`;
            return [date, merchant, category, amount, type, note].join(",");
        })
    ].join("\n");

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement("a");
    if (link.download !== undefined) {
        const url = URL.createObjectURL(blob);
        link.setAttribute("href", url);
        link.setAttribute("download", `transactions_${localDay()}.csv`);
        link.style.visibility = 'hidden';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
    }
  };

  // Edit Transaction Handlers
  const openEditModal = (transaction: Transaction, e: React.MouseEvent) => {
    e.stopPropagation();
    setEditingTransaction(transaction);
    setEditForm({
      merchant: transaction.merchant || '',
      amount: String(shownOf(transaction)),
      category: transaction.category || 'Uncategorized',
      field: bookingOf(transaction)?.field ?? '',
      fieldPicked: false,
      date: toDay(transaction.date),
      note: transaction.note || '',
      type: transaction.type,
      account: transaction.account ?? '',
      tds: transaction.parts?.tds ? String(transaction.parts.tds) : '',
    });
  };

  const closeEditModal = () => {
    setEditingTransaction(null);
    setEditForm({
      merchant: '',
      amount: '',
      category: '',
      field: '',
      fieldPicked: false,
      date: '',
      note: '',
      type: TransactionType.EXPENSE,
      account: '',
      tds: '',
    });
  };

  // Back closes the filters and these dialogs first (utils/backStack.ts).
  useBackHandler(showFilters, () => setShowFilters(false));
  useBackHandler(!!deleteId, () => setDeleteId(null));
  useBackHandler(!!editingTransaction, () => { if (!editSaving) closeEditModal(); });

  const handleEditSubmit = async () => {
    if (!editingTransaction) return;
    
    const typed = parseFloat(editForm.amount);
    if (isNaN(typed) || typed <= 0) return;
    // Unchanged, the saved rupees stay exactly as they were; changed, the
    // amount typed in the currency shown is saved in rupees, and kept as
    // typed when that isn't rupees.
    const unchanged = editForm.amount === String(shownOf(editingTransaction));
    const amount = unchanged ? editingTransaction.amount : toBase(typed, shownRate);
    if (amount <= 0) return;
    const typedFields: Pick<Transaction, 'typedAmount' | 'typedCurrency'> = unchanged
      ? { typedAmount: editingTransaction.typedAmount, typedCurrency: editingTransaction.typedCurrency }
      : shownCurrency === 'INR'
        ? { typedAmount: undefined, typedCurrency: undefined }
        : { typedAmount: Math.round(typed * 100) / 100, typedCurrency: shownCurrency };
    
    // TDS on income: kept with the entry's other parts; taken off when cleared or when it isn't income with TDS.
    const tdsTyped = Math.round((parseFloat(editForm.tds) || 0) * 100) / 100;
    const keepsTds = editForm.type === TransactionType.INCOME && !!tdsKindOfField(editForm.field) && tdsTyped > 0;
    const { tds: _oldTds, ...otherParts } = editingTransaction.parts ?? {};
    const nextParts = keepsTds ? { ...otherParts, tds: tdsTyped } : otherParts;
    const partsChange: Partial<Transaction> = (editingTransaction.parts?.tds ?? 0) === (keepsTds ? tdsTyped : 0)
      ? {}
      : { parts: Object.keys(nextParts).length ? nextParts : undefined };

    setEditSaving(true);
    try {
      const locked = sourceLocked(editingTransaction);
      const updates: Partial<Transaction> = locked ? {
        ...(editForm.fieldPicked && editForm.field ? { field: editForm.field } : {}),
        note: editForm.note.trim(),
        ...partsChange,
      } : {
        ...partsChange,
        merchant: editForm.merchant.trim(),
        amount: amount,
        // A field picked here is saved (with the old name for earlier versions); otherwise the stored one stays.
        ...(editForm.fieldPicked && editForm.field ? { field: editForm.field } : {}),
        // The day as picked: no UTC round trip (audit H4)
        // (and on Essential, not before its 12 months)
        date: isDay(editForm.date) && !(limits.access === 'essential' && editForm.date < limits.from) ? editForm.date : editingTransaction.date,
        note: editForm.note.trim(),
        type: editForm.type,
        ...typedFields,
        // Typed-in and app entries can move account; a statement's rows stay in its own.
        ...(accountEditable(editingTransaction) ? { account: accounts[editForm.account] ? editForm.account : undefined } : {}),
      };
      
      await editTransaction(editingTransaction.id, updates);
      closeEditModal();
      setToastMsg('Transaction updated');
      setShowToast(true);
      setTimeout(() => setShowToast(false), 3000);
    } catch (error) {
      console.error('Failed to edit transaction:', error);
    } finally {
      setEditSaving(false);
    }
  };

  // Export and filters (Clear all history is Account's from 1.15.0): by the title in the Android app; in the
  // web app (after 1.9.0) at the end of the row of type filters on desktops,
  // so the top bar is the same as Home's (by the title on phones and tablets).
  const tools = (
    <div className="flex items-center gap-0.5 -mr-2 shrink-0">
       <button
          onClick={handleExportCSV}
          className="w-10 h-10 flex items-center justify-center rounded-full text-muted-taupe hover:text-sage transition-colors"
          title="Export CSV"
          aria-label="Export CSV"
       >
          <span className="material-symbols-outlined text-[22px]" aria-hidden="true">download</span>
       </button>
       <button 
          aria-label="Filters"
          onClick={() => setShowFilters(true)}
          className={`relative w-10 h-10 flex items-center justify-center rounded-full transition-colors ${activeFilterCount > 0 ? 'bg-sage text-white' : 'text-muted-taupe hover:text-sage hover:bg-sage-light/30'}`}
       >
          <span className="material-symbols-outlined text-[22px]">tune</span>
          {activeFilterCount > 0 && (
              <span className="absolute -top-1 -right-1 w-5 h-5 bg-rose text-white text-[10px] font-bold rounded-full flex items-center justify-center">
                {activeFilterCount}
              </span>
          )}
       </button>
    </div>
  );
  // All, Inflow, Outflow and Transfers. On phones, short and without icons,
  // so all four fit the row (from 1.10.0, when Transfers came to the Android
  // app). Inflow and Outflow were Income and Expenses until 1.13.0: they
  // filter every credit and debit, which is more than income and spending.
  const TYPE_CHIPS: { type: typeof activeType; label: string; short?: string; icon: string; on: string }[] = [
    { type: 'ALL', label: 'All', icon: 'apps', on: 'bg-sage text-white shadow-sm' },
    { type: 'IN', label: 'Money in', icon: 'arrow_downward', on: 'bg-sage text-white shadow-sm' },
    { type: 'SPEND', label: 'Spending', icon: 'arrow_upward', on: 'bg-rose/90 text-white shadow-sm' },
    { type: 'MOVED', label: 'Moved', icon: 'swap_horiz', on: 'bg-sage text-white shadow-sm' },
    { type: 'REVIEW', label: periodSums.toReviewCount > 0 ? `To review · ${periodSums.toReviewCount}` : 'To review', icon: 'help', on: 'bg-premium-charcoal text-white shadow-sm' },
  ];
  const typeChips = (
    <>
      {TYPE_CHIPS.map(c => (
        <button
          key={c.type}
          onClick={() => setActiveType(c.type)}
          aria-pressed={activeType === c.type}
          className={`px-3 min-[380px]:px-3.5 min-[480px]:px-5 py-2 rounded-full text-xs font-semibold whitespace-nowrap transition-all flex items-center gap-1.5 ${activeType === c.type ? c.on : 'bg-white border border-premium-charcoal/[0.08] text-muted-taupe hover:bg-white/80'}`}
        >
          <span className="hidden min-[480px]:inline-flex" aria-hidden="true"><span className="material-symbols-outlined text-[16px]">{c.icon}</span></span>
          {c.short ? <><span className="min-[480px]:hidden">{c.short}</span><span className="hidden min-[480px]:inline">{c.label}</span></> : c.label}
        </button>
      ))}
    </>
  );

  // Vault › Family or Shared: entries are each person's own (vault/OwnOnly.tsx).
  if (scope.kind !== 'personal') return <OwnOnly view="entries" onNavigate={onNavigate} />;

  return (
    <div className={`relative flex min-h-page w-full flex-col max-w-[430px] md:max-w-2xl ${IS_WEB ? 'lg:max-w-6xl' : 'lg:max-w-4xl'} mx-auto overflow-x-hidden pb-28 lg:pb-12 bg-zen-bg`}>
      <Garden />
      {/* Header: Vault's title and the top bar, the pill of its views, then
          the entries' type, search and tools (3 Dec 2026 review: the tools sit
          by the search, so the bar keeps Ask Wall-ette, the bell and Account). */}
      <header className="page-head sticky top-0 z-40 bg-zen-bg/90 backdrop-blur-xl px-6 pt-6 pb-4 border-b border-sage-border/20 lg:px-8">
        <TopBarRow
          className="mb-3"
          switcher={<VaultScopeSwitch />}
          onNavigate={onNavigate}
          lead={<h1 className="text-premium-charcoal text-[22px] lg:text-[26px] font-display font-bold tracking-tight leading-tight">Vault</h1>}
        />

        {/* Entries, Cash flow, Budget, Net worth and Review */}
        <VaultTabs view="entries" onNavigate={onNavigate} className="mb-4" />

        {/* All, Inflow, Outflow and Transfers */}
        <div className="flex gap-2 overflow-x-auto pb-2 no-scrollbar">
          {typeChips}
        </div>

        {/* Search, with the tools beside it */}
        <div className="flex items-center gap-1.5 mt-3">
          <div className="relative flex-1 min-w-0">
            <span className="material-symbols-outlined absolute left-4 top-1/2 -translate-y-1/2 text-[18px] text-muted-taupe pointer-events-none">search</span>
            <input
              type="text"
              value={debouncedSearch}
              onChange={e => setDebouncedSearch(e.target.value)}
              placeholder="Search payee, category, note…"
              aria-label="Search entries"
              className="w-full pl-11 pr-10 py-2.5 bg-white border border-black/[0.06] rounded-2xl text-[13px] text-premium-charcoal placeholder:text-muted-taupe focus:outline-none focus:ring-2 focus:ring-sage/30 shadow-sm"
            />
            {debouncedSearch && (
              <button
                onClick={() => { setDebouncedSearch(''); setSearchQuery(''); }}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-taupe hover:text-rose transition-colors"
                aria-label="Clear the search"
              >
                <span className="material-symbols-outlined text-[18px]">close</span>
              </button>
            )}
          </div>
          {tools}
        </div>

        {/* Active Filters Summary */}
        {activeFilterCount > 0 && (
          <div className="flex items-center gap-2 pt-2 overflow-x-auto no-scrollbar">
            <span className="text-[10px] text-muted-taupe uppercase tracking-wider flex-shrink-0">Active:</span>
            {dateFilter !== 'ALL' && dateFilter !== 'MONTH' && (
              <span className="px-2 py-1 bg-sage/10 text-sage text-[10px] font-medium rounded-full flex items-center gap-1">
                <span className="material-symbols-outlined text-[12px]">calendar_today</span>
                {dateFilter === '7_DAYS' ? '7 days' : dateFilter === '30_DAYS' ? '30 days' : '90 days'}
              </span>
            )}
            {categoryFilter !== 'ALL' && (
              <span className="px-2 py-1 bg-lavender/10 text-lavender text-[10px] font-medium rounded-full flex items-center gap-1 max-w-[100px] truncate">
                <span className="material-symbols-outlined text-[12px]">category</span>
                {categoryFilter}
              </span>
            )}
            {accountFilter !== 'ALL' && (
              <span className="px-2 py-1 bg-sage/10 text-sage text-[10px] font-medium rounded-full flex items-center gap-1 max-w-[180px] truncate">
                <span className="material-symbols-outlined text-[12px]" aria-hidden="true">{accountFilter === CASH_KEY ? 'payments' : accountFilter === OTHER_ENTRIES ? 'edit_note' : accountFilter.startsWith('card:') ? 'credit_card' : 'account_balance'}</span>
                {accountChoices.find(a => a.key === accountFilter)?.short ?? 'One account'}
              </span>
            )}
            {(minAmount || maxAmount) && (
              <span className="px-2 py-1 bg-ocean/10 text-ocean text-[10px] font-medium rounded-full flex items-center gap-1">
                <span className="material-symbols-outlined text-[12px]">payments</span>
                {minAmount && maxAmount ? `${symbol}${minAmount}-${maxAmount}` : minAmount ? `≥${symbol}${minAmount}` : `≤${symbol}${maxAmount}`}
              </span>
            )}
            {sortBy !== 'DATE_DESC' && (
              <span className="px-2 py-1 bg-rose/10 text-rose text-[10px] font-medium rounded-full flex items-center gap-1">
                <span className="material-symbols-outlined text-[12px]">sort</span>
                {sortBy === 'DATE_ASC' ? 'Oldest' : sortBy === 'AMOUNT_DESC' ? 'Highest' : 'Lowest'}
              </span>
            )}
            <button onClick={clearFilters} className="text-[10px] text-rose font-bold ml-auto flex-shrink-0">Clear</button>
          </div>
        )}
      </header>

      {/* Filter Modal/Drawer */}
      {showFilters && (
        <>
            <div className="fixed inset-0 bg-premium-charcoal/30 z-50 backdrop-blur-sm" onClick={() => setShowFilters(false)}></div>
            <div className="fixed bottom-0 left-0 right-0 lg:left-[240px] z-50 bg-white rounded-t-[32px] shadow-float max-w-[430px] mx-auto animate-slide-up max-h-[85vh] overflow-hidden flex flex-col pb-[var(--sab)]">
                {/* Header */}
                <div className="flex justify-between items-center p-6 pb-4 border-b border-premium-charcoal/[0.08]">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-full bg-sage-light text-sage flex items-center justify-center" aria-hidden="true">
                        <span className="material-symbols-outlined text-[20px]">tune</span>
                      </div>
                      <div>
                        <h3 className="font-display text-lg font-bold text-premium-charcoal">Filter and sort</h3>
                        <p className="text-[10px] text-muted-taupe">{filteredTransactions.length.toLocaleString('en-IN')} {filteredTransactions.length === 1 ? 'transaction matches' : 'transactions match'}</p>
                      </div>
                    </div>
                    <button 
                      onClick={clearFilters} 
                      className="flex items-center gap-1 px-3 py-1.5 text-xs font-bold text-rose uppercase tracking-wider hover:bg-rose-light/20 rounded-full transition-colors"
                    >
                      <span className="material-symbols-outlined text-[14px]">restart_alt</span>
                      Reset
                    </button>
                </div>
                
                {/* Scrollable Content */}
                <div className="flex-1 overflow-y-auto p-6 space-y-6">
                    {/* Time Period */}
                    <div>
                        <div className="flex items-center gap-2 mb-3">
                          <span className="material-symbols-outlined text-sage text-[18px]">calendar_month</span>
                          <p className="text-[11px] font-bold text-muted-taupe uppercase tracking-widest">Time Period</p>
                        </div>
                        <div className="grid grid-cols-3 gap-2">
                            {[
                              { value: 'ALL', label: 'All time', icon: 'all_inclusive' },
                              { value: 'MONTH', label: 'By month', icon: 'today' },
                              { value: '7_DAYS', label: '7 days', icon: 'date_range' },
                              { value: '30_DAYS', label: '30 days', icon: 'calendar_view_month' },
                              { value: '90_DAYS', label: '90 days', icon: 'calendar_view_week' },
                            ].map((opt) => (
                                <button
                                    key={opt.value}
                                    onClick={() => setDateFilter(opt.value as any)}
                                    className={`flex flex-col items-center gap-1 p-3 rounded-2xl text-xs font-medium border transition-all ${
                                      dateFilter === opt.value 
                                        ? 'bg-sage text-white border-sage shadow-md' 
                                        : 'bg-zen-bg text-premium-charcoal border-transparent hover:border-sage/30'
                                    }`}
                                >
                                    <span className="material-symbols-outlined text-[20px]">{opt.icon}</span>
                                    <span className="text-[10px]">{opt.label}</span>
                                </button>
                            ))}
                        </div>
                    </div>

                    {/* Sort By */}
                    <div>
                        <div className="flex items-center gap-2 mb-3">
                          <span className="material-symbols-outlined text-lavender text-[18px]">sort</span>
                          <p className="text-[11px] font-bold text-muted-taupe uppercase tracking-widest">Sort By</p>
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                            {[
                              { value: 'DATE_DESC', label: 'Newest first', icon: 'arrow_downward' },
                              { value: 'DATE_ASC', label: 'Oldest first', icon: 'arrow_upward' },
                              { value: 'AMOUNT_DESC', label: 'Highest amount', icon: 'trending_up' },
                              { value: 'AMOUNT_ASC', label: 'Lowest amount', icon: 'trending_down' },
                            ].map((opt) => (
                                <button
                                    key={opt.value}
                                    onClick={() => setSortBy(opt.value as any)}
                                    className={`flex items-center gap-2 p-3 rounded-2xl text-xs font-medium border transition-all ${
                                      sortBy === opt.value 
                                        ? 'bg-lavender text-white border-lavender shadow-md' 
                                        : 'bg-zen-bg text-premium-charcoal border-transparent hover:border-lavender/30'
                                    }`}
                                >
                                    <span className="material-symbols-outlined text-[18px]">{opt.icon}</span>
                                    <span>{opt.label}</span>
                                </button>
                            ))}
                        </div>
                    </div>

                    {/* Amount Range */}
                    <div>
                        <div className="flex items-center gap-2 mb-3">
                          <span className="material-symbols-outlined text-ocean text-[18px]">payments</span>
                          <p className="text-[11px] font-bold text-muted-taupe uppercase tracking-widest">Amount Range</p>
                        </div>
                        <div className="flex gap-3">
                            <div className="flex-1">
                              <label className="text-[10px] text-muted-taupe mb-1 block">Min amount</label>
                              <div className="relative">
                                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-taupe text-sm">{symbol}</span>
                                <input
                                    type="number"
                                    placeholder="0"
                                    value={minAmount}
                                    onChange={(e) => setMinAmount(e.target.value)}
                                    className="w-full bg-zen-bg rounded-xl pl-7 pr-3 py-3 text-sm text-premium-charcoal outline-none focus:ring-1 focus:ring-ocean border border-transparent focus:border-ocean/30"
                                />
                              </div>
                            </div>
                            <div className="flex items-end pb-3 text-muted-taupe">—</div>
                            <div className="flex-1">
                              <label className="text-[10px] text-muted-taupe mb-1 block">Max amount</label>
                              <div className="relative">
                                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-taupe text-sm">{symbol}</span>
                                <input
                                    type="number"
                                    placeholder="∞"
                                    value={maxAmount}
                                    onChange={(e) => setMaxAmount(e.target.value)}
                                    className="w-full bg-zen-bg rounded-xl pl-7 pr-3 py-3 text-sm text-premium-charcoal outline-none focus:ring-1 focus:ring-ocean border border-transparent focus:border-ocean/30"
                                />
                              </div>
                            </div>
                        </div>
                    </div>

                    {/* Account */}
                    {accountChoices.length > 0 && (
                      <div>
                        <div className="flex items-center gap-2 mb-3">
                          <span className="material-symbols-outlined text-sage text-[18px]">account_balance</span>
                          <p className="text-[11px] font-bold text-muted-taupe uppercase tracking-widest">Account</p>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {[{ key: 'ALL', label: 'All accounts', entries: transactions.length }, ...accountChoices].map(a => (
                            <button
                              key={a.key}
                              onClick={() => setAccountFilter(a.key)}
                              className={`px-3 py-2 rounded-2xl text-xs font-medium border transition-all flex items-center gap-1.5 ${
                                accountFilter === a.key
                                  ? 'bg-sage text-white border-sage shadow-md'
                                  : 'bg-zen-bg text-premium-charcoal border-transparent hover:border-sage/30'
                              }`}
                            >
                              <span>{a.label}</span>
                              <span className={`text-[9px] px-1.5 py-0.5 rounded-full ${accountFilter === a.key ? 'bg-white/20' : 'bg-black/5'}`}>
                                {a.entries}
                              </span>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Category */}
                    <div>
                        <div className="flex items-center justify-between mb-3">
                          <div className="flex items-center gap-2">
                            <span className="material-symbols-outlined text-rose text-[18px]">category</span>
                            <p className="text-[11px] font-bold text-muted-taupe uppercase tracking-widest">Category</p>
                          </div>
                          <span className="text-[10px] text-muted-taupe">{categories.length - 1} categories</span>
                        </div>
                        <div className="flex flex-wrap gap-2 max-h-[150px] overflow-y-auto">
                            {categories.map((cat) => {
                                const stats = categoryStats[cat];
                                return (
                                  <button
                                      key={cat}
                                      onClick={() => setCategoryFilter(cat)}
                                      className={`px-3 py-2 rounded-2xl text-xs font-medium border transition-all flex items-center gap-1.5 ${
                                        categoryFilter === cat 
                                          ? 'bg-rose text-white border-rose shadow-md' 
                                          : 'bg-zen-bg text-premium-charcoal border-transparent hover:border-rose/30'
                                      }`}
                                  >
                                      {cat === 'ALL' ? (
                                        <span className="material-symbols-outlined text-[14px]">select_all</span>
                                      ) : null}
                                      <span>{cat === 'ALL' ? 'All categories' : cat}</span>
                                      {cat !== 'ALL' && stats && (
                                        <span className={`text-[9px] px-1.5 py-0.5 rounded-full ${
                                          categoryFilter === cat ? 'bg-white/20' : 'bg-black/5'
                                        }`}>
                                          {stats.count}
                                        </span>
                                      )}
                                  </button>
                                );
                            })}
                        </div>
                    </div>
                </div>

                {/* Footer */}
                <div className="p-6 pt-4 border-t border-premium-charcoal/[0.08] bg-white">
                    <button 
                        onClick={() => setShowFilters(false)}
                        className="w-full bg-premium-charcoal text-white py-4 rounded-3xl text-lg font-semibold active:scale-95 transition-transform flex items-center justify-center gap-2"
                    >
                        <span className="material-symbols-outlined text-[20px]">check</span>
                        Show {filteredTransactions.length.toLocaleString('en-IN')} {filteredTransactions.length === 1 ? 'Result' : 'Results'}
                    </button>
                </div>
            </div>
        </>
      )}

      {/* Entries imported twice: remove the extra copies (components/vault/DuplicateEntries.tsx) */}
      <DuplicateEntries className={IS_WEB ? 'px-6 lg:px-8 mt-4' : 'px-6 mt-4'} />

      {/* List: one card per day, slim rows; tap a row for details */}
      <main className={`px-6 space-y-5 mt-4${IS_WEB ? ' lg:px-8' : ''}`}>
        {/* The month (stepped here), and what came in, was spent and moved in it, from the ledger */}
        {!searchQuery && dateFilter === 'MONTH' && (
          <div className="flex items-center justify-between gap-2 px-1">
            <button onClick={() => stepMonth(-1)} aria-label="The month before" className="w-9 h-9 rounded-full flex items-center justify-center text-muted-taupe hover:text-sage">
              <span className="material-symbols-outlined text-[20px]" aria-hidden="true">chevron_left</span>
            </button>
            <h2 className="text-[15px] font-display font-bold text-premium-charcoal">{monthName(month)}</h2>
            <button onClick={() => stepMonth(1)} disabled={month >= localDay().slice(0, 7)} aria-label="The month after" className="w-9 h-9 rounded-full flex items-center justify-center text-muted-taupe hover:text-sage disabled:opacity-30">
              <span className="material-symbols-outlined text-[20px]" aria-hidden="true">chevron_right</span>
            </button>
          </div>
        )}
        {!searchQuery && periodSums.entries > 0 && (
          <div className="bg-white rounded-3xl shadow-soft border border-black/[0.02] px-4 py-3">
            <p className="text-[11px] text-muted-taupe mb-2">
              {periodSums.entries.toLocaleString('en-IN')} {periodSums.entries === 1 ? 'entry' : 'entries'} {dateFilter === 'ALL' ? 'in all' : `in ${periodName}`}
            </p>
            <div className="grid grid-cols-3 gap-2 tabular-nums">
              <div>
                <p className="text-[11px] text-muted-taupe">Money in</p>
                <p className="text-[15px] font-semibold text-sage">{formatWhole(periodSums.moneyIn)}</p>
              </div>
              <div>
                <p className="text-[11px] text-muted-taupe">Spending</p>
                <p className="text-[15px] font-semibold text-premium-charcoal">{formatWhole(periodSums.spending)}</p>
              </div>
              <div>
                <p className="text-[11px] text-muted-taupe">Moved</p>
                <p className="text-[15px] font-semibold text-lavender">{formatWhole(periodSums.moved)}</p>
              </div>
            </div>
          </div>
        )}
        {searchQuery && filteredTransactions.length > 0 && (
          <p className="px-1 text-[12px] text-muted-taupe">
            {filteredTransactions.length.toLocaleString('en-IN')} {filteredTransactions.length === 1 ? 'entry matches' : 'entries match'}, in every month
          </p>
        )}
        {groupedTransactions.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16">
                {transactions.length === 0 && !walletLoaded ? (
                  <WalletArriving isOnline={isOnline} onRetry={refresh} />
                ) : transactions.length === 0 ? (
                  <>
                    <Mascot pose="welcome" height={120} />
                    <p className="mt-4 font-display text-lg font-bold text-premium-charcoal">No entries yet</p>
                    <p className="mt-1 text-muted-taupe text-sm text-center max-w-[280px] leading-relaxed">
                      Every entry you add or import shows up here, newest first.
                    </p>
                    <div className="flex gap-2.5 mt-5">
                      <button
                        onClick={() => onNavigate(AppScreen.IMPORT)}
                        className="px-4 py-2.5 rounded-full bg-sage text-white text-[13px] font-semibold shadow-soft active:scale-95 transition-transform"
                      >
                        Import a statement
                      </button>
                      <button
                        onClick={() => onNavigate(AppScreen.NEW_ENTRY)}
                        className="px-4 py-2.5 rounded-full bg-white border border-sage/30 text-sage text-[13px] font-semibold shadow-soft active:scale-95 transition-transform"
                      >
                        Add an entry
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <Mascot pose="think" height={104} />
                    <p className="mt-4 text-premium-charcoal text-sm font-semibold">
                      {searchQuery ? `Nothing matches “${searchQuery}”` : 'No entries match these filters'}
                    </p>
                    <p className="mt-1 text-muted-taupe text-[13px]">
                      {transactions.length.toLocaleString('en-IN')} {transactions.length === 1 ? 'entry is' : 'entries are'} in your wallet.
                    </p>
                    <button
                      onClick={clearFilters}
                      className="mt-3 text-sage text-xs font-semibold hover:underline"
                    >
                      {searchQuery ? 'Clear the search and filters' : 'Clear all filters'}
                    </button>
                  </>
                )}
            </div>
        ) : (
            shownGroups.map(group => (
            <section key={group.key} aria-label={group.label}>
                <div className="flex items-baseline justify-between px-1 mb-2">
                  <h3 className="text-[12px] font-semibold text-muted-taupe">{group.label}</h3>
                  {group.net !== null && (
                    <span className={`text-[11px] font-semibold tabular-nums ${group.net >= 0 ? 'text-sage' : 'text-muted-taupe'}`}>
                      {group.net >= 0 ? '+' : '−'}{formatAmountCompact(Math.abs(group.net))}
                    </span>
                  )}
                </div>
                <ul className="bg-white rounded-3xl shadow-soft border border-black/[0.02] overflow-hidden divide-y divide-premium-charcoal/[0.06]">
                {group.items.map(t => {
                    const expanded = expandedId === t.id;
                    const isExpense = t.type === TransactionType.EXPENSE;
                    const name = t.merchant && t.merchant.trim() ? prettyMerchant(t.merchant) : unnamedPayer(t);
                    const waiting = (askedAbout.get(t.id) ?? []).filter(x => !x.q.answer);
                    // What the ledger made of it (1.15.0): its field, where it stands, and a clearing's parts.
                    const booking = bookingOf(t);
                    const status = workedOut(t) ? null : entryStatus(booking, flowOf(t));
                    const cleared = booking?.cleared ? clearingById.get(booking.cleared) : undefined;
                    const what = cleared ? clearingDetail(cleared, formatWhole)
                      : booking && isUnsorted(booking.field) ? null
                      : booking?.field.startsWith('TR-') ? (TRANSFER_WORDS[booking.field] ?? 'Transfer')
                      : t.category && t.category.trim() ? t.category : 'Uncategorized';
                    const sub = [
                      waiting.length ? `${waiting[0].share.viewerName ?? waiting[0].share.label} asked` : null,
                      placeOf(t),
                      paymentRail(t.merchant),
                      what,
                      t.via ? viaName(t.via) : null,
                      group.net === null ? parseDay(t.date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: '2-digit' }) : null,
                    ].filter(Boolean).join(' · ');
                    const chip = status ? TONE[status.tone] : null;
                    return (
                    <li key={t.id}>
                        <button
                            type="button"
                            onClick={() => toggleExpand(t.id)}
                            aria-expanded={expanded}
                            className={`w-full flex items-center gap-3 px-4 py-3 text-left transition-colors ${expanded ? 'bg-zen-cream' : 'active:bg-zen-cream'}`}
                        >
                            <span className={`shrink-0 w-9 h-9 rounded-2xl flex items-center justify-center ${chip?.icon ? chip.tint : isExpense ? 'bg-rose-light text-rose' : 'bg-sage-light text-sage'}`}>
                                <span className="material-symbols-outlined icon-fill text-[18px]" aria-hidden="true">{chip?.icon ?? getIconForCategory(t.category)}</span>
                            </span>
                            <span className="min-w-0 flex-1">
                                <span className="block text-[14px] font-semibold text-premium-charcoal truncate" title={t.merchant || undefined}>
                                    {name ?? <span className="italic text-muted-taupe font-normal">Unknown payee</span>}
                                </span>
                                <span className="flex items-center gap-1.5 min-w-0">
                                    {sub && <span className="text-[11px] text-muted-taupe truncate">{sub}</span>}
                                    {status && chip && <span className={`shrink-0 px-1.5 py-px rounded-full text-[10px] font-semibold ${chip.pill}`}>{status.label}</span>}
                                </span>
                            </span>
                            <span className={`shrink-0 text-[14px] font-semibold tabular-nums whitespace-nowrap ${isExpense ? 'text-premium-charcoal' : 'text-sage'}`}>
                                {isExpense ? '−' : '+'}{t.amount >= 100000 ? formatAmountCompact(t.amount) : exact(t)}
                            </span>
                        </button>

                        {/* Details */}
                        {expanded && (
                            <div className="px-4 pb-4 pt-1 bg-zen-cream space-y-3">
                                {(() => {
                                    // The bank's narration in full, and the entry's own note (services/narration.ts).
                                    const { narration, note } = bankWords(t.merchant, t.note);
                                    return (
                                        <>
                                            {t.via ? (
                                                <div>
                                                    <p className="text-[11px] text-muted-taupe mb-0.5">Added by Wall-ette</p>
                                                    <p className="text-[12px] text-premium-charcoal leading-snug">
                                                        {t.via === 'share' ? 'From text you shared' : `From ${viaName(t.via) ?? 'an app'}'s notification`}
                                                        {(() => { const ref = bankReference(t.merchant); return ref ? ` · reference ${ref.slice(4)}` : ''; })()}.
                                                        {' '}A statement with this payment takes its place when you import it.
                                                    </p>
                                                </div>
                                            ) : narration && narration !== name && (
                                                <div>
                                                    <p className="text-[11px] text-muted-taupe mb-0.5">From the bank</p>
                                                    <p className="text-[12px] text-premium-charcoal break-all leading-snug">{narration}</p>
                                                </div>
                                            )}
                                            {note && (
                                                <div>
                                                    <p className="text-[11px] text-muted-taupe mb-0.5">Note</p>
                                                    <p className="text-[13px] text-premium-charcoal">{note}</p>
                                                </div>
                                            )}
                                            {(askedAbout.get(t.id) ?? []).map(({ share, q }) => (
                                                <div key={q.id} className="rounded-2xl bg-white border border-sage-border px-3 py-2.5">
                                                    <p className="text-[11px] text-muted-taupe mb-0.5">{share.viewerName ?? share.label} asked</p>
                                                    <p className="text-[13px] text-premium-charcoal">"{q.text}"</p>
                                                    {q.answer
                                                        ? <p className="text-[12px] text-muted-taupe mt-1">You answered: {q.answer}</p>
                                                        : <button onClick={() => setAnswering(share)} className="mt-1.5 text-[12px] font-semibold text-sage">Answer</button>}
                                                </div>
                                            ))}
                                        </>
                                    );
                                })()}
                                {t.hub?.kind === 'expense' && (() => {
                                    // Split in Hub: your share is spending, the rest is owed to you.
                                    const link = linkState(t, hubViews);
                                    const share = link.state === 'live' && user ? shareOf(link.group, link.item, user.uid) ?? t.hub.share : t.hub.share;
                                    const where = hubPlace(t.hub.group);
                                    if (link.state === 'gone') return (
                                        <p className="flex items-start gap-1.5 text-[12px] text-muted-taupe font-semibold">
                                            <span className="material-symbols-outlined text-[16px]" aria-hidden="true">link_off</span>
                                            <span className="flex-1">
                                                Its expense was deleted in Split, so all of it counts again.
                                                {' '}
                                                <button onClick={(e) => { e.stopPropagation(); void editTransaction(t.id, { hub: undefined }); }} className="underline underline-offset-2">Unlink</button>
                                            </span>
                                        </p>
                                    );
                                    return (
                                        <div className="flex items-start gap-1.5 text-[12px] text-sage font-semibold">
                                            <span className="material-symbols-outlined text-[16px]" aria-hidden="true">call_split</span>
                                            <span className="flex-1">
                                                Split{where ? ` in ${where}` : ' with friends'}
                                                {share !== undefined && share < t.amount && <> · your share {formatAmount(share)} counts as spending; the rest is owed to you</>}
                                                {' '}
                                                <button onClick={(e) => { e.stopPropagation(); onNavigate(AppScreen.HUB); }} className="underline underline-offset-2">Open Hub</button>
                                                {' · '}
                                                <button onClick={(e) => { e.stopPropagation(); void editTransaction(t.id, { hub: undefined }); }} className="underline underline-offset-2 text-muted-taupe">Unlink</button>
                                            </span>
                                        </div>
                                    );
                                })()}
                                {t.countOf && (
                                    // What a count of Cash found (1.15.0): kept with the ledger, changed by counting again.
                                    <p className="flex items-start gap-1.5 text-[12px] text-lavender font-semibold">
                                        <span className="material-symbols-outlined text-[16px]" aria-hidden="true">calculate</span>
                                        <span className="flex-1">
                                            {t.countOf.startsWith('opening:')
                                                ? 'Part of what was in hand the day Cash was added, so neither spending nor income.'
                                                : t.type === TransactionType.EXPENSE
                                                    ? "From counting your cash: what's gone since the count before counts as cash spending, not itemised. Count again to change it."
                                                    : "From counting your cash: more in hand than logged. It doesn't count as income."}
                                        </span>
                                    </p>
                                )}
                                {t.cashOf && (() => {
                                    // Cash's side of a withdrawal: worked out from the bank's row.
                                    const from = byId.get(t.cashOf);
                                    const bank = from?.account ? accountChoices.find(a => a.key === from.account)?.label : null;
                                    return (
                                        <p className="flex items-start gap-1.5 text-[12px] text-lavender font-semibold">
                                            <span className="material-symbols-outlined text-[16px]" aria-hidden="true">payments</span>
                                            <span className="flex-1">
                                                {t.type === TransactionType.INCOME ? 'Withdrawn' : 'Paid in'}{bank ? ` ${t.type === TransactionType.INCOME ? 'from' : 'to'} ${bank}` : ''}: money moved, not {t.type === TransactionType.INCOME ? 'income' : 'spending'}. Change or delete that entry to change this one.
                                            </span>
                                        </p>
                                    );
                                })()}
                                {(() => {
                                    // Half of a transfer between your accounts, paired with the other half.
                                    const otherId = ownPairs.get(t.id);
                                    const info = flowOf(t);
                                    if (!otherId || info.moved !== 'mine' || info.rule) return null;
                                    const other = byId.get(otherId);
                                    const where = other?.account ? accountChoices.find(a => a.key === other.account)?.label : null;
                                    return (
                                        <div className="flex items-start gap-1.5 text-[12px] text-lavender font-semibold">
                                            <span className="material-symbols-outlined text-[16px]" aria-hidden="true">sync_alt</span>
                                            <span className="flex-1">
                                                Between your accounts{where ? `: ${t.type === TransactionType.INCOME ? 'from' : 'to'} ${where}` : ''}{other ? `, ${parseDay(other.date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}` : ''}. Money moved, not {t.type === TransactionType.INCOME ? 'income' : 'spending'}.
                                                {' '}
                                                <button onClick={(e) => { e.stopPropagation(); refusePair(t.id); }} className="underline underline-offset-2 text-muted-taupe">Not a transfer between my accounts</button>
                                            </span>
                                        </div>
                                    );
                                })()}
                                {(() => {
                                    // Money moved isn't spending or income (audit H3): say why
                                    const info = flowOf(t);
                                    if (info.flow !== 'moved' || !info.moved) return null;
                                    if (workedOut(t) || (ownPairs.has(t.id) && info.moved === 'mine' && !info.rule)) return null;
                                    // Split from a document, part of it counts (an EMI's interest): the split says how.
                                    if (cleared) return null;
                                    if (info.moved === 'reversal') return (
                                        <p className="flex items-center gap-1.5 text-[12px] text-lavender font-semibold">
                                            <span className="material-symbols-outlined text-[16px]" aria-hidden="true">undo</span>
                                            {t.type === TransactionType.INCOME
                                              ? 'The bank sent back a payment of the same amount: both are left out of spending and income'
                                              : 'Reversed by the bank: this and the money that came back are left out of spending and income'}
                                        </p>
                                    );
                                    return (
                                        <button
                                            onClick={(e) => { e.stopPropagation(); onNavigate(info.moved === 'hub' ? AppScreen.HUB : AppScreen.MONEY_MOVED); }}
                                            className="flex items-center gap-1.5 text-[12px] text-lavender font-semibold"
                                        >
                                            <span className="material-symbols-outlined text-[16px]" aria-hidden="true">swap_horiz</span>
                                            Money moved · {MOVED_LABELS[info.moved]} · not counted as {t.type === TransactionType.INCOME ? 'income' : 'spending'}
                                        </button>
                                    );
                                })()}
                                {cleared && (
                                    // Split from a document's numbers, or estimated (1.15.0): what it was, and the way back.
                                    <p className="flex items-start gap-1.5 text-[12px] text-muted-taupe font-semibold">
                                        <span className="material-symbols-outlined text-[16px]" aria-hidden="true">{cleared.by === 'evidence' ? 'task_alt' : 'calculate'}</span>
                                        <span className="flex-1">
                                            {cleared.by === 'evidence' ? 'Split' : 'Estimated'}{cleared.note ? ` · ${cleared.note}` : ''}: {clearingDetail(cleared, formatWhole)}.
                                            {' '}
                                            <button onClick={(e) => { e.stopPropagation(); removeClearing(cleared.id); }} className="underline underline-offset-2">Undo the split</button>
                                        </span>
                                    </p>
                                )}
                                <div className="flex justify-between items-end gap-3">
                                    <div>
                                        <p className="text-[11px] text-muted-taupe mb-0.5">{entryTime(t) ? 'Time' : 'Date'}</p>
                                        <p className="text-[13px] text-premium-charcoal">{entryTime(t) ?? parseDay(t.date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}</p>
                                    </div>
                                    <div className="flex items-center gap-2">
                                        {workedOut(t) ? null : canEdit(t) ? (
                                        <button
                                            onClick={(e) => openEditModal(t, e)}
                                            className="text-[12px] bg-white text-sage px-4 py-1.5 rounded-full font-semibold shadow-soft"
                                        >
                                            Edit
                                        </button>
                                        ) : (
                                        <button
                                            onClick={(e) => { e.stopPropagation(); openPlans(limits.access === 'none' ? 'add' : 'read-only'); }}
                                            aria-label={limits.access === 'none' ? 'Read-only without a plan. See plans' : 'Read-only on Essential. See Plus'}
                                            className="text-[12px] text-muted-taupe px-2 py-1.5 flex items-center gap-1 whitespace-nowrap"
                                        >
                                            <span className="material-symbols-outlined text-[15px]" aria-hidden="true">lock</span>
                                            Read-only
                                        </button>
                                        )}
                                        {canEdit(t) && t.type === TransactionType.EXPENSE && !t.hub && (
                                        <button
                                            onClick={(e) => { e.stopPropagation(); if (canSplit(limits.access)) setSplitting(t); else openPlans('hub'); }}
                                            className="text-[12px] bg-white text-sage px-4 py-1.5 rounded-full font-semibold shadow-soft flex items-center gap-1"
                                        >
                                            <span className="material-symbols-outlined text-[15px]" aria-hidden="true">call_split</span>
                                            Split
                                        </button>
                                        )}
                                        {!workedOut(t) && (
                                        <button
                                            onClick={(e) => requestDelete(t.id, e)}
                                            className="text-[12px] bg-white text-rose px-4 py-1.5 rounded-full font-semibold shadow-soft"
                                        >
                                            Delete
                                        </button>
                                        )}
                                    </div>
                                </div>
                            </div>
                        )}
                    </li>
                    );
                })}
                </ul>
            </section>
            ))
        )}
        {hiddenCount > 0 && (
          <div className="flex flex-col items-center gap-1.5 pt-1">
            <button
              type="button"
              onClick={showMore}
              className="px-5 py-2.5 rounded-full bg-white border border-sage/30 text-sage text-[13px] font-semibold shadow-soft active:scale-95 transition-transform"
            >
              Show {Math.min(PAGE, hiddenCount).toLocaleString('en-IN')} more
            </button>
            <p className="text-[11px] text-muted-taupe tabular-nums">
              {shownCount.toLocaleString('en-IN')} of {filteredTransactions.length.toLocaleString('en-IN')} shown
            </p>
          </div>
        )}
      </main>

      {splitting && (
        <SplitEntrySheet
          entry={splitting}
          onClose={() => setSplitting(null)}
          onOpenHub={() => { setSplitting(null); onNavigate(AppScreen.HUB); }}
          onSplit={(where) => {
            setSplitting(null);
            setToastMsg(`Split in ${where}: only your share counts as spending`);
            setShowToast(true);
            setTimeout(() => setShowToast(false), 3000);
          }}
        />
      )}

      {/* Delete Confirmation Modal */}
      {deleteId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center px-4 pt-[calc(1rem_+_var(--sat))] pb-[calc(1rem_+_var(--sab))] bg-premium-charcoal/20 backdrop-blur-sm" onClick={() => setDeleteId(null)}>
            <div className="bg-white rounded-[32px] p-6 w-full max-w-[320px] shadow-2xl border border-white/50 animate-slide-up" onClick={e => e.stopPropagation()}>
                <div className="flex flex-col items-center text-center">
                    <div className="w-12 h-12 bg-rose-light text-rose rounded-full flex items-center justify-center mb-4">
                        <span className="material-symbols-outlined text-[24px]">delete</span>
                    </div>
                    <h3 className="text-premium-charcoal font-display text-xl font-bold mb-2">Delete this entry?</h3>
                    <p className="text-muted-taupe text-xs mb-6 leading-relaxed">
                        This action cannot be undone. The transaction will be permanently removed.
                    </p>
                    <div className="flex gap-3 w-full">
                        <button 
                            onClick={() => setDeleteId(null)}
                            className="flex-1 py-3 rounded-2xl text-[13px] font-semibold bg-white border border-premium-charcoal/[0.08] text-premium-charcoal hover:bg-gray-50 transition-colors"
                        >
                            Cancel
                        </button>
                        <button 
                            onClick={confirmDelete}
                            className="flex-1 py-3 rounded-2xl text-[13px] font-semibold bg-rose text-white shadow-soft hover:bg-rose/90 transition-colors"
                        >
                            Delete
                        </button>
                    </div>
                </div>
            </div>
        </div>
      )}
      
      {/* Edit Transaction Modal */}
      {editingTransaction && (
        <div className="fixed inset-0 z-50 flex items-center justify-center px-4 pt-[calc(1rem_+_var(--sat))] pb-[calc(1rem_+_var(--sab))] bg-premium-charcoal/20 backdrop-blur-sm" onClick={closeEditModal}>
            <div className="bg-white rounded-[32px] p-6 w-full max-w-[380px] shadow-2xl border border-white/50 animate-slide-up max-h-[85vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
                <div className="flex flex-col">
                    <div className="flex items-center justify-between mb-6">
                        <div className="flex items-center gap-3">
                            <div className="w-12 h-12 bg-sage-light text-sage rounded-full flex items-center justify-center">
                                <span className="material-symbols-outlined text-[24px]">edit</span>
                            </div>
                            <h3 className="text-premium-charcoal font-display text-xl font-bold">Edit entry</h3>
                        </div>
                        <button onClick={closeEditModal} className="text-muted-taupe hover:text-premium-charcoal">
                            <span className="material-symbols-outlined">close</span>
                        </button>
                    </div>

                    {/* A statement's row keeps the bank's amount, date and text (the framework's A4, 1.15.0) */}
                    {sourceLocked(editingTransaction) && (
                        <div className="mb-4 rounded-2xl bg-zen-cream px-4 py-3">
                            <p className="flex items-center gap-1.5 text-[11px] text-muted-taupe mb-1">
                                <span className="material-symbols-outlined text-[14px]" aria-hidden="true">lock</span>
                                From the bank's statement
                            </p>
                            <p className="text-[14px] font-semibold text-premium-charcoal break-words">{editingTransaction.merchant || 'No description'}</p>
                            <p className="text-[13px] text-premium-charcoal tabular-nums mt-0.5">
                                {editingTransaction.type === TransactionType.EXPENSE ? 'Paid' : 'Received'} {formatAmount(editingTransaction.amount)} · {parseDay(editingTransaction.date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}
                            </p>
                            <p className="text-[11px] text-muted-taupe mt-1.5 leading-snug">Imported rows keep the bank's amount, date and text; you can change the category, payee type, note and, on income, the TDS taken off.</p>
                        </div>
                    )}

                    {/* Transaction Type Toggle */}
                    {!sourceLocked(editingTransaction) && <>
                    <div className="mb-4">
                        <label className="text-[11px] text-muted-taupe font-bold uppercase tracking-wider mb-2 block">Type</label>
                        <div className="flex gap-2">
                            <button
                                type="button"
                                onClick={() => setEditForm(prev => ({ ...prev, type: TransactionType.EXPENSE }))}
                                className={`flex-1 py-3 rounded-2xl text-[13px] font-semibold transition-all ${
                                    editForm.type === TransactionType.EXPENSE 
                                        ? 'bg-rose text-white' 
                                        : 'bg-white border border-premium-charcoal/[0.08] text-muted-taupe hover:bg-gray-50'
                                }`}
                            >
                                Outflow
                            </button>
                            <button
                                type="button"
                                onClick={() => setEditForm(prev => ({ ...prev, type: TransactionType.INCOME }))}
                                className={`flex-1 py-3 rounded-2xl text-[13px] font-semibold transition-all ${
                                    editForm.type === TransactionType.INCOME 
                                        ? 'bg-sage text-white' 
                                        : 'bg-white border border-premium-charcoal/[0.08] text-muted-taupe hover:bg-gray-50'
                                }`}
                            >
                                Inflow
                            </button>
                        </div>
                    </div>

                    {/* Merchant */}
                    <div className="mb-4">
                        <label className="text-[11px] text-muted-taupe font-bold uppercase tracking-wider mb-2 block">Merchant / Description</label>
                        <input
                            type="text"
                            value={editForm.merchant}
                            onChange={(e) => setEditForm(prev => ({ ...prev, merchant: e.target.value }))}
                            placeholder="Enter merchant name"
                            className="w-full px-4 py-3 rounded-2xl border border-premium-charcoal/[0.08] bg-white text-[14px] text-premium-charcoal placeholder:text-muted-taupe focus:outline-none focus:ring-2 focus:ring-sage/30"
                        />
                    </div>

                    {/* Amount */}
                    <div className="mb-4">
                        <label className="text-[11px] text-muted-taupe font-bold uppercase tracking-wider mb-2 block">Amount, {shownCurrency}</label>
                        <input
                            type="number"
                            step="0.01"
                            min="0"
                            value={editForm.amount}
                            onChange={(e) => setEditForm(prev => ({ ...prev, amount: e.target.value }))}
                            placeholder="0.00"
                            className="w-full px-4 py-3 rounded-2xl border border-premium-charcoal/[0.08] bg-white text-[14px] text-premium-charcoal placeholder:text-muted-taupe focus:outline-none focus:ring-2 focus:ring-sage/30"
                        />
                    </div>

                    </>}

                    {/* Category */}
                    <div className="mb-4">
                        <span id="edit-category-label" className="text-[11px] text-muted-taupe font-bold uppercase tracking-wider mb-2 block">Category</span>
                        {/* The picker: Income, Expense and Transfer, A to Z, with search (3 Dec 2026 review) */}
                        <button
                            type="button"
                            onClick={() => setCatPicker(true)}
                            aria-labelledby="edit-category-label"
                            aria-describedby="edit-category-value"
                            className="w-full flex items-center gap-2.5 px-4 py-3 rounded-2xl border border-premium-charcoal/[0.08] bg-white text-left text-[14px] text-premium-charcoal focus:outline-none focus:ring-2 focus:ring-sage/30"
                        >
                            <span className="material-symbols-outlined text-[18px] text-sage" aria-hidden="true">{categoryIcon(editForm.category)}</span>
                            <span id="edit-category-value" className="flex-1 min-w-0 truncate">{editForm.category || 'Choose a category'}</span>
                            <span className="material-symbols-outlined text-[20px] text-muted-taupe" aria-hidden="true">expand_more</span>
                        </button>
                        {catPicker && (
                            <CategoryPicker
                                value={editForm.field}
                                business={business}
                                out={editForm.type === TransactionType.EXPENSE}
                                own={ownFields}
                                onAddOwn={addOwnField}
                                onPick={code => {
                                    const f = chart.get(code);
                                    setEditForm(prev => ({ ...prev, field: code, fieldPicked: true, category: f ? fieldLabel(f) : prev.category }));
                                    setCatPicker(false);
                                }}
                                onClose={() => setCatPicker(false)}
                            />
                        )}
                    </div>

                    {/* TDS: income with tax taken off before it reached you (1.15.0) */}
                    {editForm.type === TransactionType.INCOME && tdsKindOfField(editForm.field) && (
                        <div className="mb-4">
                            <label htmlFor="edit-tds" className="text-[11px] text-muted-taupe font-bold uppercase tracking-wider mb-2 block">TDS deducted, ₹</label>
                            <input
                                id="edit-tds"
                                type="number"
                                step="0.01"
                                min="0"
                                value={editForm.tds}
                                onChange={(e) => setEditForm(prev => ({ ...prev, tds: e.target.value }))}
                                placeholder="None"
                                className="w-full px-4 py-3 rounded-2xl border border-premium-charcoal/[0.08] bg-white text-[14px] text-premium-charcoal placeholder:text-muted-taupe focus:outline-none focus:ring-2 focus:ring-sage/30"
                            />
                            <p className="text-[11px] text-muted-taupe mt-1.5 leading-snug">Taken off before it reached you: the income counts in full, the TDS as tax to claim.</p>
                        </div>
                    )}

                    {/* Account: for entries typed in or read from an app */}
                    {accountEditable(editingTransaction) && Object.keys(accounts).length > 0 && (
                        <AccountPicker
                            anchors={accounts}
                            value={editForm.account}
                            onChange={(key) => setEditForm(prev => ({ ...prev, account: key }))}
                            label={editForm.type === TransactionType.EXPENSE ? 'Paid from' : 'Into'}
                            className="mb-4"
                        />
                    )}

                    {/* Date */}
                    {!sourceLocked(editingTransaction) && <div className="mb-4">
                        <label className="text-[11px] text-muted-taupe font-bold uppercase tracking-wider mb-2 block">Date</label>
                        <input
                            type="date"
                            value={editForm.date}
                            min={limits.access === 'essential' ? limits.from : undefined}
                            onChange={(e) => setEditForm(prev => ({ ...prev, date: e.target.value }))}
                            className="w-full px-4 py-3 rounded-2xl border border-premium-charcoal/[0.08] bg-white text-[14px] text-premium-charcoal focus:outline-none focus:ring-2 focus:ring-sage/30"
                            title="Date"
                            aria-label="Date"
                          />
                    </div>}

                    {/* Note */}
                    <div className="mb-6">
                        <label className="text-[11px] text-muted-taupe font-bold uppercase tracking-wider mb-2 block">Note</label>
                        <textarea
                            value={editForm.note}
                            onChange={(e) => setEditForm(prev => ({ ...prev, note: e.target.value }))}
                            placeholder="Add a note (optional)"
                            rows={2}
                            className="w-full px-4 py-3 rounded-2xl border border-premium-charcoal/[0.08] bg-white text-[14px] text-premium-charcoal placeholder:text-muted-taupe focus:outline-none focus:ring-2 focus:ring-sage/30 resize-none"
                        />
                    </div>

                    {/* Action Buttons */}
                    <div className="flex gap-3">
                        <button 
                            onClick={closeEditModal}
                            className="flex-1 py-3 rounded-2xl text-[13px] font-semibold bg-white border border-premium-charcoal/[0.08] text-premium-charcoal hover:bg-gray-50 transition-colors"
                        >
                            Cancel
                        </button>
                        <button 
                            onClick={handleEditSubmit}
                            disabled={editSaving || !editForm.amount || parseFloat(editForm.amount) <= 0}
                            className="flex-1 py-3 rounded-2xl text-[13px] font-semibold bg-sage text-white shadow-soft hover:bg-sage/90 transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
                        >
                            {editSaving ? (
                                <>
                                    <span className="material-symbols-outlined animate-spin text-[18px]">progress_activity</span>
                                    Saving...
                                </>
                            ) : (
                                'Save Changes'
                            )}
                        </button>
                    </div>
                </div>
            </div>
        </div>
      )}

      {answering && <QuestionsSheet share={answering} questions={questions[answering.id] ?? []} onClose={() => setAnswering(null)} />}

      {/* Success Toast */}
      {showToast && (
          <div className="fixed bottom-[calc(var(--nav-bottom)_+_4.5rem)] left-1/2 -translate-x-1/2 bg-premium-charcoal text-white px-6 py-3 rounded-full shadow-xl z-50 animate-slide-up flex items-center gap-2">
              <span className="material-symbols-outlined text-sage text-[20px]">check_circle</span>
              <span className="text-[13px] font-medium">{toastMsg}</span>
          </div>
      )}
    </div>
  );
};

const getIconForCategory = (category: string) => {
    const normalize = category.toLowerCase().trim();

    // Standard Application Categories
    if (normalize === 'groceries') return 'shopping_basket';
    if (normalize === 'transport') return 'commute';
    if (normalize === 'housing') return 'home';
    if (normalize === 'dining') return 'restaurant';
    if (normalize === 'health') return 'medical_services';
    if (normalize === 'entertainment') return 'movie';
    if (normalize === 'salary') return 'work';
    if (normalize === 'freelance') return 'laptop_mac';
    if (normalize === 'investment') return 'trending_up';
    
    // Derived/Broad Categories (for imported/inferred data)
    if (normalize.includes('shop') || normalize.includes('store')) return 'shopping_bag';
    if (normalize.includes('food') || normalize.includes('eat')) return 'fastfood';
    if (normalize.includes('coffee') || normalize.includes('cafe')) return 'coffee';
    if (normalize.includes('bill') || normalize.includes('utility') || normalize.includes('electric')) return 'receipt';
    if (normalize.includes('school') || normalize.includes('edu')) return 'school';
    if (normalize.includes('gym') || normalize.includes('fitness')) return 'fitness_center';
    if (normalize.includes('travel') || normalize.includes('flight')) return 'flight';
    if (normalize.includes('car') || normalize.includes('fuel')) return 'directions_car';
    if (normalize.includes('tech') || normalize.includes('app')) return 'smartphone';
    if (normalize.includes('pet')) return 'pets';
    if (normalize.includes('gift')) return 'card_giftcard';

    return 'category'; // Default fallback
}

export default TransactionHistory;