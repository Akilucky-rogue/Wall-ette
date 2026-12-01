import React, { useMemo, useState } from 'react';
import { TransactionType, type Transaction } from '../types';
import { useWallet } from '../context/WalletContext';
import { Sheet, fieldClass, pageFieldClass, primaryButton, secondaryButton, Label } from './hub/common';
import {
  ACCOUNT_NAME_MAX, BANKS, CASH_KEY, accountKey, accountLabel, accountPlainLabel, accountSummaries, bankKeys, cashAnchor,
  type AccountAnchor, type AccountSummary,
} from '../services/accounts';
import { getSymbol, toBase } from '../utils/currencyUtils';
import { localDay } from '../utils/dates';
import { useLimits } from '../services/plan';
import { openPlans } from '../services/planSheet';

const OTHER_BANK = '__other';

const newId = (now: Date): string =>
  `txn-${globalThis.crypto?.randomUUID?.() ?? `${now.getTime()}-${Math.random().toString(36).slice(2, 10)}`}`;

/** An amount typed in the currency shown: digits and one point; negative when it starts with "-" (an overdraft). */
const cleanAmount = (s: string, negative = false): string => {
  const minus = negative && s.trim().startsWith('-') ? '-' : '';
  const [whole, ...rest] = s.replace(/[^0-9.]/g, '').split('.');
  return minus + (rest.length ? `${whole}.${rest.join('').slice(0, 2)}` : whole);
};

export const AmountField: React.FC<{
  id: string; value: string; onChange: (v: string) => void; negative?: boolean;
  /** On the page rather than a sheet: a white field, so it stands out from the page. */
  onPage?: boolean;
}> = ({ id, value, onChange, negative = false, onPage = false }) => {
  const { shownCurrency } = useWallet();
  return (
    <div className="relative">
      <span className="absolute left-4 top-1/2 -translate-y-1/2 text-muted-taupe text-[15px]" aria-hidden="true">{getSymbol(shownCurrency)}</span>
      <input
        id={id}
        type="text"
        inputMode="decimal"
        enterKeyHint="done"
        value={value}
        onChange={e => onChange(cleanAmount(e.target.value, negative))}
        placeholder="0"
        className={`${onPage ? pageFieldClass : fieldClass} pl-9 tabular-nums`}
      />
    </div>
  );
};

/**
 * Adds a bank account by hand (bank, last four digits, a name, what it holds
 * today) or Cash (what's in your wallet now). An account added by hand and a
 * statement from it are one account: the statement's balance takes over
 * when it starts earlier.
 */
export const AddAccountSheet: React.FC<{
  onClose: () => void;
  onAdded?: (key: string) => void;
  /** Start on Cash. */
  cash?: boolean;
}> = ({ onClose, onAdded, cash = false }) => {
  const { accounts, saveAccount, shownRate, formatAmount } = useWallet();
  const limits = useLimits(accounts);
  const hasCash = !!accounts[CASH_KEY];
  const [kind, setKind] = useState<'bank' | 'cash'>(cash && !hasCash ? 'cash' : 'bank');
  const [bank, setBank] = useState(BANKS[0]);
  const [otherBank, setOtherBank] = useState('');
  const [last4, setLast4] = useState('');
  const [name, setName] = useState('');
  const [amount, setAmount] = useState('');
  const [error, setError] = useState('');

  const bankName = bank === OTHER_BANK ? otherBank.replace(/\s+/g, ' ').trim() : bank;
  const key = kind === 'cash' ? CASH_KEY : bankName && /^\d{4}$/.test(last4) ? accountKey(bankName, last4) : null;
  const existing = key ? accounts[key] : undefined;
  // Essential holds one bank account (services/planRules.ts).
  const atLimit = kind === 'bank' && limits.access === 'essential' && bankKeys(accounts).length >= 1 && !existing;
  const value = toBase(parseFloat(amount || '0') || 0, shownRate);

  const add = () => {
    setError('');
    if (kind === 'bank') {
      if (!bankName) { setError('Name the bank.'); return; }
      if (!/^\d{4}$/.test(last4)) { setError('Type the last four digits of the account number.'); return; }
    }
    if (!key) return;
    if (existing && !existing.archived) { setError(`You already have ${accountLabel(existing)}.`); return; }
    if (existing?.archived) {
      // Bring it back as it was.
      saveAccount(key, { ...existing, archived: false });
      onAdded?.(key);
      onClose();
      return;
    }
    const today = localDay();
    const anchor: AccountAnchor = kind === 'cash'
      ? cashAnchor(value, today)
      : { bank: bankName.slice(0, 60), last4, opening: value, asOf: today, added: true, ...(name.trim() ? { name: name.trim().slice(0, ACCOUNT_NAME_MAX) } : {}) };
    saveAccount(key, anchor);
    onAdded?.(key);
    onClose();
  };

  const tab = (k: 'bank' | 'cash', label: string, icon: string, disabled = false) => (
    <button
      type="button"
      role="radio"
      aria-checked={kind === k}
      disabled={disabled}
      onClick={() => { setKind(k); setError(''); }}
      className={`flex-1 py-2 rounded-full text-[13px] font-semibold flex items-center justify-center gap-1.5 transition-all disabled:opacity-40 ${
        kind === k ? 'bg-white shadow-soft text-premium-charcoal' : 'text-muted-taupe'
      }`}
    >
      <span className="material-symbols-outlined text-[16px]" aria-hidden="true">{icon}</span>
      {label}
    </button>
  );

  return (
    <Sheet title="Add an account" icon="account_balance" onClose={onClose}>
      <div role="radiogroup" aria-label="Kind of account" className="bg-premium-charcoal/[0.06] shadow-pressed rounded-full p-1 flex gap-1 mb-5">
        {tab('bank', 'Bank account', 'account_balance')}
        {tab('cash', hasCash ? 'Cash (added)' : 'Cash', 'payments', hasCash)}
      </div>

      {error && <div role="alert" className="mb-4 p-3 bg-rose-light/40 border border-rose/20 rounded-xl text-rose text-[13px] font-medium">{error}</div>}

      {kind === 'bank' ? (
        atLimit ? (
          <div className="bg-sand-light/50 rounded-2xl px-4 py-4">
            <p className="text-[14px] font-semibold text-premium-charcoal">Essential holds one bank account</p>
            <p className="text-[13px] text-muted-taupe mt-1 leading-relaxed">Plus holds as many as you have. Cash is on every plan.</p>
            <button className={`${primaryButton} mt-4`} onClick={() => { onClose(); openPlans('second-account'); }}>See Plus</button>
          </div>
        ) : (
          <form onSubmit={e => { e.preventDefault(); add(); }} className="space-y-4">
            <div>
              <Label htmlFor="acc-bank">Bank</Label>
              <select id="acc-bank" value={bank} onChange={e => setBank(e.target.value)} className={`${fieldClass} appearance-none`}>
                {BANKS.map(b => <option key={b} value={b}>{b}</option>)}
                <option value={OTHER_BANK}>Another bank</option>
              </select>
              {bank === OTHER_BANK && (
                <input
                  aria-label="Bank's name"
                  value={otherBank}
                  onChange={e => setOtherBank(e.target.value)}
                  placeholder="The bank's name"
                  maxLength={60}
                  className={`${fieldClass} mt-2`}
                  autoFocus
                />
              )}
            </div>
            <div>
              <Label htmlFor="acc-last4">Last four digits of the account number</Label>
              <input
                id="acc-last4"
                type="text"
                inputMode="numeric"
                maxLength={4}
                value={last4}
                onChange={e => setLast4(e.target.value.replace(/\D/g, '').slice(0, 4))}
                placeholder="1234"
                className={`${fieldClass} tracking-[0.3em] tabular-nums`}
              />
              <p className="text-[12px] text-muted-taupe mt-1.5">On a statement, the passbook or the bank's app. Statements from this account join it.</p>
            </div>
            <div>
              <Label htmlFor="acc-name">Name (optional)</Label>
              <input id="acc-name" value={name} onChange={e => setName(e.target.value)} maxLength={ACCOUNT_NAME_MAX} placeholder="Salary, Savings, Joint…" className={fieldClass} />
            </div>
            <div>
              <Label htmlFor="acc-amount">What it holds today</Label>
              <AmountField id="acc-amount" value={amount} onChange={setAmount} negative />
              <p className="text-[12px] text-muted-taupe mt-1.5">
                From the bank's app. A statement you import later brings its own balance from the day it starts.
              </p>
            </div>
            <button type="submit" className={primaryButton}>
              {existing?.archived ? `Bring back ${accountLabel(existing)}` : 'Add account'}
            </button>
          </form>
        )
      ) : (
        <form onSubmit={e => { e.preventDefault(); add(); }} className="space-y-4">
          <div>
            <Label htmlFor="cash-amount">Cash in your wallet now</Label>
            <AmountField id="cash-amount" value={amount} onChange={setAmount} />
          </div>
          <p className="text-[13px] text-muted-taupe leading-relaxed">
            Withdrawals from today on aren't spending: today's are in this count, and later ones move into Cash. What
            you spend in cash is logged from Cash. Count your cash now and then, and the difference becomes one entry.
          </p>
          <button type="submit" className={primaryButton}>Add Cash{value > 0 ? ` with ${formatAmount(value)}` : ''}</button>
        </form>
      )}
    </Sheet>
  );
};

/**
 * One account: its balance and entries, a name, archive or bring back,
 * remove (added by hand, with no entries), and for Cash, Count your cash.
 */
export const AccountSheet: React.FC<{
  summary: AccountSummary;
  onClose: () => void;
  onShowEntries: (key: string) => void;
}> = ({ summary, onClose, onShowEntries }) => {
  const { accounts, cashMoves, saveAccount, removeAccount, addTransaction, formatAmount, shownRate } = useWallet();
  const anchor = accounts[summary.key];
  const [name, setName] = useState(anchor?.name ?? '');
  const [counting, setCounting] = useState(false);
  const [counted, setCounted] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const isCash = summary.key === CASH_KEY;
  const plain = anchor ? accountPlainLabel(anchor) : summary.label;

  const saveName = () => {
    if (!anchor) return;
    const next = name.trim();
    if ((anchor.name ?? '') === next) return;
    saveAccount(summary.key, { ...anchor, name: next || undefined });
  };

  // What counting found: the gap between Wall·ette's Cash and what's in hand.
  const inHand = toBase(parseFloat(counted || '0') || 0, shownRate);
  const gap = Math.round((summary.balance - inHand) * 100) / 100;

  // The day it was counted, so the bell's reminder starts over.
  const markCounted = (day: string) => { if (anchor) saveAccount(CASH_KEY, { ...anchor, counted: day }); };

  const saveCount = async () => {
    if (!counted || busy) return;
    const now = new Date();
    if (gap === 0) { markCounted(localDay(now)); setNote("It matches. Nothing to add."); setCounting(false); setCounted(''); return; }
    setBusy(true);
    const entry: Transaction = gap > 0
      ? { id: newId(now), amount: gap, type: TransactionType.EXPENSE, category: 'Other', merchant: 'Cash spent, not logged', note: 'From counting your cash', date: localDay(now), createdAt: now.toISOString(), account: CASH_KEY }
      : { id: newId(now), amount: -gap, type: TransactionType.INCOME, category: 'Adjustment', merchant: 'Cash count', note: 'More cash than logged', date: localDay(now), createdAt: now.toISOString(), account: CASH_KEY };
    const ok = await addTransaction(entry);
    setBusy(false);
    if (ok) {
      markCounted(localDay(now));
      setNote(gap > 0 ? `Added ${formatAmount(gap)} as cash spent, not logged.` : `Added ${formatAmount(-gap)} to Cash. It doesn't count as income.`);
      setCounting(false);
      setCounted('');
    }
  };

  const archived = !!anchor?.archived;
  // Entries of its own: Cash's side of withdrawals goes when Cash does.
  const ownEntries = summary.entries - (isCash ? cashMoves.length : 0);
  const removable = !!anchor?.added && ownEntries === 0;

  return (
    <Sheet title={summary.label} icon={isCash ? 'payments' : 'account_balance'} onClose={() => { saveName(); onClose(); }} busy={busy}>
      <div className="flex items-end justify-between gap-3">
        <div>
          <p className="text-[12px] text-muted-taupe">{isCash ? 'In your wallet, as logged' : 'Balance'}</p>
          <p className={`text-[28px] font-display font-bold tabular-nums leading-tight ${summary.balance < 0 ? 'text-rose' : 'text-premium-charcoal'}`}>{formatAmount(summary.balance)}</p>
        </div>
        <p className="text-[12px] text-muted-taupe pb-1.5">{summary.entries.toLocaleString('en-IN')} {summary.entries === 1 ? 'entry' : 'entries'}</p>
      </div>
      {!isCash && anchor && <p className="text-[12px] text-muted-taupe mt-1">{plain}{anchor.added ? ' · added by hand' : ''}</p>}

      {note && <p role="status" className="mt-4 p-3 rounded-xl bg-sage-light/50 text-[13px] text-premium-charcoal">{note}</p>}

      {isCash && (
        counting ? (
          <form onSubmit={e => { e.preventDefault(); void saveCount(); }} className="mt-5 space-y-3">
            <Label htmlFor="cash-count">How much is in your wallet now?</Label>
            <AmountField id="cash-count" value={counted} onChange={setCounted} />
            {counted && gap !== 0 && (
              <p className="text-[12px] text-muted-taupe leading-relaxed">
                {gap > 0
                  ? `${formatAmount(gap)} less than logged: it's added as cash spent, not logged.`
                  : `${formatAmount(-gap)} more than logged: Cash goes up, without counting as income.`}
              </p>
            )}
            <button type="submit" className={primaryButton} disabled={!counted || busy}>{busy ? 'Saving…' : 'Save the count'}</button>
          </form>
        ) : (
          <button className={`${primaryButton} mt-5`} onClick={() => { setNote(''); setCounting(true); }}>
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">calculate</span>
            Count your cash
          </button>
        )
      )}

      {!isCash && anchor && (
        <div className="mt-5">
          <Label htmlFor="acc-rename">Name</Label>
          <input id="acc-rename" value={name} onChange={e => setName(e.target.value)} onBlur={saveName} maxLength={ACCOUNT_NAME_MAX} placeholder={plain} className={fieldClass} enterKeyHint="done" />
        </div>
      )}

      <div className="flex flex-col gap-2.5 mt-5">
        <button className={secondaryButton} onClick={() => { saveName(); onShowEntries(summary.key); }}>
          <span className="material-symbols-outlined text-[18px]" aria-hidden="true">list</span>
          See its entries in Vault
        </button>
        {anchor && !isCash && (
          <button className={secondaryButton} onClick={() => { saveAccount(summary.key, { ...anchor, name: name.trim() || undefined, archived: !archived }); onClose(); }}>
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">{archived ? 'unarchive' : 'archive'}</span>
            {archived ? 'Bring it back' : 'Archive'}
          </button>
        )}
        {removable && (
          <button
            className="w-full py-3 rounded-2xl text-[15px] font-semibold text-rose border border-rose/30 bg-white active:scale-[0.98] transition-all"
            onClick={() => { removeAccount(summary.key); onClose(); }}
          >
            Remove {isCash ? 'Cash' : 'this account'}
          </button>
        )}
      </div>
      {isCash && removable && cashMoves.length > 0 && (
        <p className="text-[12px] text-muted-taupe mt-3 leading-relaxed">Without Cash, withdrawals count as spending again.</p>
      )}
      {!isCash && archived && (
        <p className="text-[12px] text-muted-taupe mt-3 leading-relaxed">Archived: kept with its entries and balance, and left out of New entry and Home.</p>
      )}
      {!isCash && !archived && !removable && (
        <p className="text-[12px] text-muted-taupe mt-3 leading-relaxed">Archiving keeps its entries and balance, and leaves it out of New entry and Home.</p>
      )}
    </Sheet>
  );
};

/**
 * Where your money is: each account (Cash last; archived ones left out) with
 * its balance, Cash's side of withdrawals included, and the total.
 */
export function useAccountPlaces(): { places: AccountSummary[]; total: number } {
  const { transactions, cashMoves, accounts, unassignedOpening } = useWallet();
  return useMemo(() => {
    const { accounts: list, total } = accountSummaries([...transactions, ...cashMoves], accounts, unassignedOpening);
    return { places: list.filter(s => !s.archived), total };
  }, [transactions, cashMoves, accounts, unassignedOpening]);
}
