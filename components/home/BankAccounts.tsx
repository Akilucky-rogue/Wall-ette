import React, { useLayoutEffect, useMemo, useState } from 'react';
import { AppScreen } from '../../types';
import { useWallet } from '../../context/WalletContext';
import { CASH_KEY, accountSummaries, cardKeys, type AccountSummary } from '../../services/accounts';
import { liquidKeyOf } from '../../services/ledger/wallet';
import { PLACE_GROUPS, ledgerPlaces, worthOf, type LedgerPlace, type PlaceGroup } from '../../services/ledger/places';
import { AccountSheet, AddAccountSheet, NoStatementSheet, WalletSheet } from './AccountSheets';
import UpdateValues from '../vault/UpdateValues';
import { showAccountInVault } from '../../utils/vaultAccount';
import { parseDay } from '../../utils/dates';
import { takeSection } from '../../utils/screenSection';
import { useLimits } from '../../services/plan';
import { opens } from '../../services/planRules';
import { openPlans } from '../../services/planSheet';
import PlanLock, { type LockReason } from '../account/PlanLock';
import Garden from '../ui/Garden';
import { SELF_NAME } from '../../utils/platform';

interface BankAccountsProps {
  onNavigate: (screen: AppScreen) => void;
}

// "24 Nov", or "24 Nov 2025" for an earlier year.
const shortDay = (day: string): string => {
  const d = parseDay(day);
  const thisYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleDateString('en-IN', thisYear ? { day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short', year: 'numeric' });
};

/** What net worth holds beyond the wallet's own accounts and cards: Plus's (services/planRules.ts 'net-worth'). */
const WORTH_GROUPS: ReadonlySet<PlaceGroup> = new Set<PlaceGroup>(['holding', 'owned', 'lent', 'loan']);

/** Cash before its first count (1.15.0: Cash for everyone). */
const UNCOUNTED_CASH: AccountSummary = { key: CASH_KEY, label: 'Cash', short: 'Cash', balance: 0, entries: 0, latest: null };

const entriesLine = (s: AccountSummary): string =>
  `${s.entries.toLocaleString('en-IN')} ${s.entries === 1 ? 'entry' : 'entries'}${s.latest ? ` · latest ${shortDay(s.latest)}` : ''}`;

/** How each group's rows look, and what's under a row's balance. */
const GROUP_LOOK: Readonly<Record<PlaceGroup, { icon: string; cls: string }>> = {
  own: { icon: 'account_balance', cls: 'bg-sage-light text-sage' },
  card: { icon: 'credit_card', cls: 'bg-rose-light text-rose' },
  wallet: { icon: 'account_balance_wallet', cls: 'bg-sand-light text-sand' },
  holding: { icon: 'trending_up', cls: 'bg-ocean-light text-ocean' },
  owned: { icon: 'home', cls: 'bg-lavender-light text-lavender' },
  lent: { icon: 'handshake', cls: 'bg-sage-light text-sage' },
  loan: { icon: 'request_quote', cls: 'bg-rose-light text-rose' },
};

/**
 * Account › Accounts: each bank account and Cash with its balance
 * (its opening balance plus its entries, Cash's side of withdrawals and what
 * its counts found included: services/accounts.ts), and what no account
 * claims. Tapping one opens it: a name, archive, Count your cash, its
 * entries in Vault. Add an account by hand, or Cash. From 1.15.0 (the
 * owner's Account page: "Banks, cards, cash, wallets, holdings, loans"),
 * everything else the ledger holds follows (services/ledger/places.ts):
 * accounts with no statement yet (Provisional), cards, wallets (counted like
 * Cash), investments and deposits, things owned, what's owed to you, and
 * loans; a tap updates a value or a loan's or deposit's details. Net worth
 * closes the page.
 */
const BankAccounts: React.FC<BankAccountsProps> = ({ onNavigate }) => {
  const { transactions, cashMoves, accounts, unassignedOpening, formatAmount, book, held, ledgerSettings, importReceipts } = useWallet();
  const { accounts: all, other, total } = useMemo(
    () => accountSummaries([...transactions, ...cashMoves], accounts, unassignedOpening),
    [transactions, cashMoves, accounts, unassignedOpening],
  );
  const list = all.filter(s => !s.archived);
  const archived = all.filter(s => s.archived);
  // Free keeps one bank account to add to and edit, Essential two (and two
  // cards); the rest stay, read-only (services/planRules.ts).
  const limits = useLimits(accounts);
  const keptOf = (key: string): boolean => {
    if (key === CASH_KEY) return true;
    const kept = key.startsWith('card:') ? limits.cards : limits.banks;
    return kept === null || kept.includes(key);
  };
  const readOnly = (s: AccountSummary) => !keptOf(s.key);
  const keptLabels = list.filter(s => s.key !== CASH_KEY && !s.key.startsWith('card:') && keptOf(s.key)).map(s => s.label);
  const planName = limits.access === 'free' ? 'Free' : 'Essential';
  // Net worth, investments, loans and things you own: Plus's. Wallets: as
  // many as the plan lists (none on Free, two on Essential).
  const worthOpen = opens(limits.access, 'net-worth');
  const [adding, setAdding] = useState(false);
  const [openKey, setOpenKey] = useState<string | null>(null);
  // The bell's "Count your cash" opens on Cash.
  useLayoutEffect(() => { if (takeSection('cash')) setOpenKey(CASH_KEY); }, []);
  // Cash is there for everyone (1.15.0): before it's counted, tapping it counts it.
  const opened = all.find(s => s.key === openKey) ?? (openKey === CASH_KEY ? UNCOUNTED_CASH : null);

  const showEntries = (key: string) => {
    setOpenKey(null);
    showAccountInVault(key);
    onNavigate(AppScreen.HISTORY);
  };

  // Everything else the ledger holds, by group (wallets counted empty stay listed), and net worth.
  const counted = useMemo(() => {
    const last = new Map<string, string>();
    for (const c of ledgerSettings.counts) if (c.account !== CASH_KEY && (last.get(c.account) ?? '') < c.date) last.set(c.account, c.date.slice(0, 10));
    return last;
  }, [ledgerSettings.counts]);
  const places = useMemo(() => ledgerPlaces(held, book.accounts, new Set(counted.keys())), [held, book, counted]);
  const firstWorthGroup = PLACE_GROUPS.find(g => WORTH_GROUPS.has(g.group) && places.some(p => p.group === g.group))?.group ?? null;
  const worth = useMemo(() => worthOf(held, book.accounts), [held, book]);
  const lastValue = useMemo(() => {
    const m = new Map<string, { date: string; statement: boolean }>();
    for (const v of ledgerSettings.valuations) m.set(v.account, { date: v.date, statement: v.basis === 'statement' });
    return m;
  }, [ledgerSettings.valuations]);
  const withTerms = useMemo(() => new Set([...ledgerSettings.loans, ...ledgerSettings.deposits].map(t => t.account)), [ledgerSettings.loans, ledgerSettings.deposits]);
  // Investments moved by this phone's prices since a CAS (services/prices): the day of the latest prices.
  const priced = useMemo(() => {
    const m = new Map<string, string>();
    for (const p of book.postings) if (p.event.startsWith('price:')) m.set(p.account.key, p.date);
    return m;
  }, [book]);
  // Each card (1.15.0) by its ledger key: the card's own key, and the last day its statements reach.
  const cards = useMemo(() => {
    const m = new Map<string, { key: string; to: string | null }>();
    for (const key of cardKeys(accounts)) {
      const a = accounts[key];
      const to = importReceipts.filter(r => r.kind === 'card' && r.bank === a.bank && r.last4 === a.last4).map(r => r.to).sort().pop() ?? null;
      m.set(liquidKeyOf(key), { key, to });
    }
    return m;
  }, [accounts, importReceipts]);
  const [place, setPlace] = useState<LedgerPlace | null>(null);
  const [valuing, setValuing] = useState<string | null | false>(false);
  // What's under a row's figure: how it's known.
  const placeSub = (p: LedgerPlace): string => {
    const v = lastValue.get(p.key);
    const valued = v ? `${v.statement ? 'From a statement' : 'Your value'}, ${shortDay(v.date)}` : '';
    switch (p.group) {
      case 'own': return 'No statement yet · Provisional';
      case 'wallet': return counted.get(p.key) ? `Counted ${shortDay(counted.get(p.key)!)}` : 'Not counted yet';
      case 'card': return cards.get(p.key)?.to ? `From its statement to ${shortDay(cards.get(p.key)!.to!)}` : valued || 'Owed on the card';
      case 'holding': {
        const at = priced.get(p.key);
        const known = at && (!v || at >= v.date) ? `At prices of ${shortDay(at)}` : valued || 'At cost';
        return [known, withTerms.has(p.key) ? 'interest added monthly' : ''].filter(Boolean).join(' · ');
      }
      case 'owned': return valued || 'At cost';
      case 'lent': return 'Owed to you';
      case 'loan': return [valued || 'Left to repay', withTerms.has(p.key) ? 'with its schedule' : ''].filter(Boolean).join(' · ');
    }
  };
  const openPlace = (p: LedgerPlace) => {
    // A card from its statements: its entries in Vault, as an account's.
    const card = p.group === 'card' ? cards.get(p.key) : undefined;
    if (card) showEntries(card.key);
    else if (p.group === 'own' || p.group === 'wallet') setPlace(p);
    else if (p.group !== 'lent') setValuing(p.key);
  };

  // The name gets the whole width, then the balance, then its entries.
  const row = (s: Pick<AccountSummary, 'key' | 'label' | 'balance'>, icon: string, iconCls: string, sub: string, onClick?: () => void) => {
    const inside = (
      <>
        <span className={`w-10 h-10 shrink-0 rounded-full flex items-center justify-center ${iconCls}`} aria-hidden="true">
          <span className="material-symbols-outlined text-[20px]">{icon}</span>
        </span>
        <span className="flex-1 min-w-0">
          <span className="block text-[14px] font-semibold text-premium-charcoal leading-snug break-words">{s.label}</span>
          <span className={`block mt-0.5 text-[18px] font-display font-bold tabular-nums ${s.balance < 0 ? 'text-rose' : 'text-premium-charcoal'}`}>
            {formatAmount(s.balance)}
          </span>
          <span className="block mt-0.5 text-[12px] text-muted-taupe">{sub}</span>
        </span>
      </>
    );
    return onClick ? (
      <button
        key={s.key}
        type="button"
        onClick={onClick}
        className="w-full flex items-center gap-3 px-4 py-4 text-left hover:bg-sage-light/20 transition-colors"
      >
        {inside}
        <span className="material-symbols-outlined text-[20px] text-muted-taupe shrink-0" aria-hidden="true">chevron_right</span>
      </button>
    ) : (
      <div key={s.key} className="w-full flex items-center gap-3 px-4 py-4 text-left">{inside}</div>
    );
  };
  const accountRow = (s: AccountSummary) => {
    const cash = s.key === CASH_KEY;
    const sub = [s.plain, entriesLine(s), readOnly(s) ? 'read-only' : ''].filter(Boolean).join(' · ');
    return row(s, readOnly(s) ? 'lock' : cash ? 'payments' : 'account_balance', cash ? 'bg-sand-light text-sand' : 'bg-sage-light text-sage', sub, () => setOpenKey(s.key));
  };

  return (
    <div className="relative flex h-auto min-h-page w-full flex-col max-w-[430px] md:max-w-2xl mx-auto overflow-x-hidden pb-32 lg:pb-12 bg-zen-bg">
      <Garden />
      <div className="flex items-center gap-2 bg-zen-bg/85 backdrop-blur-md px-5 pt-6 pb-3 page-head sticky top-0 z-30">
        <button
          onClick={() => onNavigate(AppScreen.SELF)}
          className="w-10 h-10 -ml-2 flex items-center justify-center rounded-full text-premium-charcoal hover:bg-white/70 transition-colors"
          aria-label={`Back to ${SELF_NAME}`}
        >
          <span className="material-symbols-outlined text-[24px]" aria-hidden="true">arrow_back</span>
        </button>
        <h2 className="text-premium-charcoal text-[22px] font-display font-bold tracking-tight leading-tight flex-1">Accounts</h2>
        <button
          type="button"
          onClick={() => setAdding(true)}
          className="inline-flex items-center gap-1 px-3.5 py-2 rounded-full bg-sage text-white text-[13px] font-semibold shadow-soft"
        >
          <span className="material-symbols-outlined text-[18px]" aria-hidden="true">add</span>
          Add
        </button>
      </div>

      <div className="px-6 pt-6 pb-4">
        <h1 className="text-premium-charcoal font-display font-bold text-[28px] leading-tight mb-3">Where your money is</h1>
        <p className="text-muted-taupe text-[14px] leading-relaxed">
          Each account's balance is what it held before its first statement here, or when you added it, plus every entry since. Tap one to name it, archive it or see its entries.
        </p>
      </div>

      {list.length === 0 && !other ? (
        <section className="px-6">
          <div className="bg-white rounded-2xl shadow-soft border border-black/[0.02] px-5 py-6">
            <p className="text-premium-charcoal text-[15px] font-semibold mb-1">No accounts yet</p>
            <p className="text-muted-taupe text-[13px] leading-relaxed mb-4">
              Add your bank accounts and Cash, or import a statement that shows its account number and the account appears here with its balance.
            </p>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => setAdding(true)} className="px-4 py-2.5 rounded-xl bg-sage text-white text-[14px] font-semibold shadow-soft">
                Add an account
              </button>
              <button type="button" onClick={() => onNavigate(AppScreen.IMPORT)} className="px-4 py-2.5 rounded-xl bg-white border border-sage/30 text-sage text-[14px] font-semibold">
                Import a statement
              </button>
            </div>
          </div>
        </section>
      ) : (
        <section className="px-6 space-y-3">
          {list.length > 0 && (
            <div className="bg-white rounded-2xl shadow-soft border border-black/[0.02] divide-y divide-black/[0.04] overflow-hidden">
              {list.map(accountRow)}
            </div>
          )}
          {list.some(readOnly) && (
            <p className="text-muted-taupe text-[12px] leading-relaxed px-1">
              {planName} holds {keptLabels.length === 1 ? `one bank account: ${keptLabels[0]}` : `${keptLabels.length} bank accounts: ${keptLabels.join(' and ')}`}. The others stay saved and read-only.{' '}
              <button type="button" onClick={() => openPlans('read-only')} className="text-sage font-semibold hover:underline">See plans</button>
            </p>
          )}
          {!accounts[CASH_KEY] && (
            <button
              type="button"
              onClick={() => setOpenKey(CASH_KEY)}
              className="w-full flex items-center gap-3 px-4 py-3.5 rounded-2xl border border-dashed border-sage/40 text-left text-[13px] text-muted-taupe hover:bg-white/60"
            >
              <span className="material-symbols-outlined text-[20px] text-sand" aria-hidden="true">payments</span>
              <span><b className="text-premium-charcoal font-semibold">Cash, not counted yet.</b> Count what's in your wallet, and withdrawals move into Cash instead of counting as spending.</span>
            </button>
          )}
          {other && (
            <>
              <div className="bg-white rounded-2xl shadow-soft border border-black/[0.02] overflow-hidden">
                {row(other, 'edit_note', 'bg-lavender-light text-lavender', entriesLine(other), () => showEntries(other.key))}
              </div>
              <p className="text-muted-taupe text-[12px] leading-relaxed px-1">
                Other entries are ones typed in without an account, payments read from your apps until a statement brings them, and rows from statements that don't show an account number.
              </p>
            </>
          )}
          <div className="flex items-center justify-between px-1 pt-1">
            <span className="text-muted-taupe text-[13px]">Together, your balance on Home</span>
            <span className="text-premium-charcoal text-[15px] font-semibold tabular-nums">{formatAmount(total)}</span>
          </div>
          {archived.length > 0 && (
            <>
              <p className="text-[11px] uppercase tracking-widest text-muted-taupe font-bold px-1 pt-4">Archived</p>
              <div className="bg-white/70 rounded-2xl border border-black/[0.02] divide-y divide-black/[0.04] overflow-hidden">
                {archived.map(accountRow)}
              </div>
            </>
          )}
        </section>
      )}

      {/* Everything else the ledger holds (1.15.0), then net worth. */}
      <section className="px-6 space-y-3 pt-1">
        {PLACE_GROUPS.map(({ group, title }) => {
          const all = places.filter(p => p.group === group);
          if (!all.length) return null;
          // What the plan lists of the group, and a lock for the rest: wallets
          // past the plan's number; investments, things owned, owed and loans
          // without Plus (shown once, under the first of them).
          const worthGroup = WORTH_GROUPS.has(group);
          const shown = worthGroup ? (worthOpen ? all : []) : group === 'wallet' ? all.slice(0, limits.plan.wallets) : all;
          const lock: LockReason | null = group === 'wallet' && shown.length < all.length ? 'wallet'
            : worthGroup && !worthOpen && group === firstWorthGroup ? 'net-worth' : null;
          if (!shown.length && !lock) return null;
          return (
            <React.Fragment key={group}>
              <p className="text-[11px] uppercase tracking-widest text-muted-taupe font-bold px-1 pt-4">{worthGroup && !worthOpen ? 'Investments, things you own and loans' : title}</p>
              {shown.length > 0 && (
                <div className="bg-white rounded-2xl shadow-soft border border-black/[0.02] divide-y divide-black/[0.04] overflow-hidden">
                  {shown.map(p => row(
                    { key: p.key, label: p.label, balance: p.group === 'card' || p.group === 'loan' ? -p.amount : p.amount },
                    GROUP_LOOK[p.group].icon, GROUP_LOOK[p.group].cls, placeSub(p),
                    p.group === 'lent' ? undefined : () => openPlace(p),
                  ))}
                </div>
              )}
              {lock && <PlanLock reason={lock} compact />}
            </React.Fragment>
          );
        })}
        {worthOpen ? (
          <>
            <button
              type="button"
              onClick={() => setValuing(null)}
              className="w-full flex items-center gap-3 px-4 py-3.5 mt-4 rounded-2xl border border-dashed border-sage/40 text-left text-[13px] text-muted-taupe hover:bg-white/60"
            >
              <span className="material-symbols-outlined text-[20px] text-sage" aria-hidden="true">add_circle</span>
              <span><b className="text-premium-charcoal font-semibold">Something you own or owe?</b> A flat, gold, a fixed deposit or a loan, with what it's worth.</span>
            </button>
            <div className="flex items-center justify-between gap-3 px-1 pt-2">
              <span className="text-muted-taupe text-[13px]">Net worth, everything together</span>
              <button type="button" onClick={() => onNavigate(AppScreen.NET_WORTH)} className="text-premium-charcoal text-[15px] font-semibold tabular-nums hover:underline underline-offset-2">
                {formatAmount(worth)}
              </button>
            </div>
          </>
        ) : !firstWorthGroup && <PlanLock reason="net-worth" compact className="mt-4" />}
      </section>

      {adding && <AddAccountSheet onClose={() => setAdding(false)} />}
      {opened && <AccountSheet summary={opened} onClose={() => setOpenKey(null)} onShowEntries={showEntries} />}
      {place?.group === 'wallet' && <WalletSheet place={places.find(p => p.key === place.key) ?? place} onClose={() => setPlace(null)} />}
      {place?.group === 'own' && <NoStatementSheet place={place} onClose={() => setPlace(null)} onImport={() => { setPlace(null); onNavigate(AppScreen.IMPORT); }} />}
      {valuing !== false && <UpdateValues focus={valuing} onClose={() => setValuing(false)} />}
    </div>
  );
};

export default BankAccounts;
