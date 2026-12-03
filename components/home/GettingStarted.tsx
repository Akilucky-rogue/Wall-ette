import React, { useEffect, useState } from 'react';
import { AppScreen } from '../../types';
import { useAuth } from '../../context/AuthContext';
import { useWallet } from '../../context/WalletContext';
import { useFamily } from '../../context/FamilyContext';
import { useHub } from '../hub/useHub';
import { CASH_KEY } from '../../services/accounts';
import { isTotpEnrolled } from '../../services/mfa';
import { checklist, type ChecklistId, type ChecklistInput } from '../../services/onboarding';
import { isBiometricAvailable, isBiometricEnabled, isNative } from '../../utils/biometric';
import { openAt } from '../../utils/screenSection';
import { tick } from '../../utils/haptics';

/**
 * Home's Getting started list after set-up (services/onboarding.ts), or New
 * in Wall·ette for members from before it. Each item is done when the wallet
 * shows it; the list goes when all are done, or on Hide.
 */

const ICON: Record<ChecklistId, string> = {
  accounts: 'account_balance', cash: 'payments', entries: 'upload_file', month: 'flag',
  lock: 'fingerprint', twoFactor: 'verified_user', hub: 'group_add', family: 'family_restroom',
};

type Navigate = (screen: AppScreen) => void;

const open = (id: ChecklistId, onNavigate: Navigate) => {
  tick();
  switch (id) {
    case 'accounts': onNavigate(AppScreen.BANK_ACCOUNTS); return;
    case 'cash': openAt('cash'); onNavigate(AppScreen.BANK_ACCOUNTS); return;
    case 'entries': onNavigate(AppScreen.IMPORT); return;
    case 'month': onNavigate(AppScreen.GOALS); return;
    case 'lock': onNavigate(AppScreen.SELF_ACCOUNT); return;
    case 'twoFactor': openAt('twoFactor'); onNavigate(AppScreen.SELF_ACCOUNT); return;
    case 'hub': onNavigate(AppScreen.HUB); return;
    case 'family': onNavigate(AppScreen.FAMILY); return;
  }
};

/** What the list needs besides Hub: the wallet, this device's lock, two-factor, the family. */
function useListInput(): Omit<ChecklistInput, 'inHub'> {
  const { user } = useAuth();
  const { family } = useFamily();
  const { onboarding, storedTransactions, accounts, budgets, budgetPlan, savingsGoal } = useWallet();
  const [canLock, setCanLock] = useState(false);
  useEffect(() => {
    let live = true;
    if (isNative()) void isBiometricAvailable().then(ok => { if (live) setCanLock(ok); });
    return () => { live = false; };
  }, []);
  const keys = Object.keys(accounts);
  return {
    record: onboarding,
    entries: storedTransactions.length,
    bankAccounts: keys.filter(k => k !== CASH_KEY).length,
    hasCash: !!accounts[CASH_KEY],
    namedAccount: Object.values(accounts).some(a => !!a.name || !!a.added || !!a.archived),
    // Limits by group (1.15.0), or 1.14's by category not carried over yet.
    budgets: Math.max(Object.keys(budgetPlan.lines).length, Object.values(budgets).filter(v => v > 0).length),
    savingsGoal,
    lockOn: user ? isBiometricEnabled(user.uid) : false,
    canLock,
    twoFactorOn: user ? isTotpEnrolled(user) : false,
    inFamily: !!family,
  };
}

const List: React.FC<{ input: ChecklistInput; onNavigate: Navigate; className: string }> = ({ input, onNavigate, className }) => {
  const { onboarding, saveOnboarding } = useWallet();
  const { title, items } = checklist(input);
  if (items.length === 0) return null;
  const done = items.filter(i => i.done).length;
  const hide = () => { if (onboarding) saveOnboarding({ ...onboarding, listDismissed: true }); };
  return (
    <section className={className} aria-labelledby="getting-started-title">
      <div className="bg-white rounded-3xl p-5 shadow-soft border border-black/[0.02]">
        <div className="flex items-baseline justify-between gap-3 mb-1">
          <h2 id="getting-started-title" className="text-[10px] uppercase tracking-widest text-muted-taupe font-bold">{title}</h2>
          <button onClick={hide} className="text-[11px] font-semibold text-muted-taupe hover:text-sage">Hide</button>
        </div>
        <p className="text-[13px] text-premium-charcoal font-semibold">{done} of {items.length} done</p>
        <div className="mt-2 h-1.5 rounded-full bg-premium-charcoal/[0.06] overflow-hidden" aria-hidden="true">
          <div className="h-full rounded-full bg-sage transition-all" style={{ width: `${(done / items.length) * 100}%` }} />
        </div>
        <ul className="mt-3 -mx-2">
          {items.map(item => (
            <li key={item.id}>
              <button
                onClick={() => open(item.id, onNavigate)}
                className="w-full flex items-center gap-3 px-2 py-2.5 rounded-2xl text-left hover:bg-zen-cream/60 active:bg-zen-cream"
              >
                <span className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${item.done ? 'bg-sage text-white' : 'bg-sage-light text-sage'}`}>
                  <span className={`material-symbols-outlined text-[18px] ${item.done ? 'icon-fill' : ''}`} aria-hidden="true">{item.done ? 'check' : ICON[item.id]}</span>
                </span>
                <span className="flex-1 min-w-0">
                  <span className={`block text-[14px] font-semibold ${item.done ? 'text-muted-taupe' : 'text-premium-charcoal'}`}>
                    {item.title}
                    {item.done && <span className="sr-only"> (done)</span>}
                  </span>
                  {!item.done && <span className="block text-[12px] text-muted-taupe leading-snug">{item.detail}</span>}
                </span>
                {!item.done && <span className="material-symbols-outlined text-muted-taupe/60 text-[20px] shrink-0" aria-hidden="true">chevron_right</span>}
              </button>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
};

/** New members' list: Hub is one of its items. */
const NewMemberList: React.FC<{ onNavigate: Navigate; className: string }> = ({ onNavigate, className }) => {
  const { user } = useAuth();
  const base = useListInput();
  const hub = useHub(user?.uid);
  // Done once you're in a group or a pair, started or joined.
  const inHub = hub.groups.length > 0;
  return <List input={{ ...base, inHub }} onNavigate={onNavigate} className={className} />;
};

const ExistingMemberList: React.FC<{ onNavigate: Navigate; className: string }> = ({ onNavigate, className }) => {
  const base = useListInput();
  return <List input={{ ...base, inHub: false }} onNavigate={onNavigate} className={className} />;
};

const GettingStarted: React.FC<{ onNavigate: Navigate; className?: string }> = ({ onNavigate, className = '' }) => {
  const { onboarding } = useWallet();
  if (!onboarding?.done || onboarding.listDismissed) return null;
  return onboarding.existing
    ? <ExistingMemberList onNavigate={onNavigate} className={className} />
    : <NewMemberList onNavigate={onNavigate} className={className} />;
};

export default GettingStarted;
