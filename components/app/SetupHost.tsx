import React, { Suspense, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { AppScreen } from '../../types';
import { useWallet } from '../../context/WalletContext';
import { decide, ONBOARDING_VERSION, type FirstStop } from '../../services/onboarding';
import { onPendingHandover, pendingHandover } from '../../services/handover';
import { lazyScreen } from './lazyScreen';

const Onboarding = lazyScreen(() => import('./Onboarding'));

const STOP: Record<FirstStop | 'hub' | 'family', AppScreen> = {
  import: AppScreen.IMPORT,
  payments: AppScreen.PAYMENT_APPS,
  entry: AppScreen.NEW_ENTRY,
  home: AppScreen.DASHBOARD,
  hub: AppScreen.HUB,
  family: AppScreen.FAMILY,
};

/**
 * Decides once, when the settings and the wallet have arrived, whether this
 * member gets set-up (services/onboarding.ts): a new, empty wallet does; a
 * wallet from before 1.8.0 is recorded as existing, and Home offers what's
 * new. Set-up stays open until it's finished, whatever it adds meanwhile.
 */
const SetupHost: React.FC<{ onNavigate: (screen: AppScreen) => void }> = ({ onNavigate }) => {
  const {
    onboarding, onboardingKnown, walletLoaded, storedTransactions, accounts, budgets, budgetPlan, savingsGoal, payeeRules, saveOnboarding,
  } = useWallet();
  const [open, setOpen] = useState(false);
  const decided = useRef(false);
  // A wallet handed over by link (from 1.13.0) comes set up: wait for the person to take it or not.
  const handover = useSyncExternalStore(onPendingHandover, pendingHandover);
  const decision = decide(onboarding, onboardingKnown, walletLoaded, {
    entries: storedTransactions.length,
    accounts: Object.keys(accounts).length,
    // Limits by group (1.15.0), or 1.14's by category not carried over yet.
    budgets: Math.max(Object.keys(budgetPlan.lines).length, Object.values(budgets).filter(v => v > 0).length),
    savingsGoal,
    payeeRules: payeeRules.length,
  });

  useEffect(() => {
    if (decided.current || decision === 'wait' || handover) return;
    decided.current = true;
    if (decision === 'steps') setOpen(true);
    else if (decision === 'existing') {
      saveOnboarding({ version: ONBOARDING_VERSION, done: true, at: new Date().toISOString(), existing: true });
    }
  }, [decision, saveOnboarding, handover]);

  if (!open) return null;
  return (
    <Suspense fallback={null}>
      <Onboarding onFinish={stop => { setOpen(false); onNavigate(STOP[stop]); }} />
    </Suspense>
  );
};

export default SetupHost;
