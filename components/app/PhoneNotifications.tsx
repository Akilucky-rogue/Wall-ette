import { useEffect, useSyncExternalStore } from 'react';
import { useWallet } from '../../context/WalletContext';
import { useAuth } from '../../context/AuthContext';
import {
  billReminders, currentAlerts, loadShown, markShown, newAlerts, phoneNotificationsOn, planReminders, saveShown, subscribePhoneSwitch,
} from '../../services/phoneNotifications';
import { postPhoneNotes, postPlanReminders } from '../../services/phoneNotifier';
import { useBudgetLines } from '../vault/useReports';
import { useReviewSummary } from '../review/useReviewSummary';
import { usePlan } from '../../services/plan';
import { opens } from '../../services/planRules';

/** How long the wallet has to sit still before the phone's notes are planned again (imports change it many times). */
const SETTLE_MS = 2500;

/**
 * Keeps the phone's bill reminders, budget alerts and reminders (count your
 * cash, Review's questions) in step with the wallet
 * (services/phoneNotifications.ts), while phone notifications are switched
 * on; and the reminder before the store's next charge in step with the plan,
 * whenever the phone allows it. Renders nothing.
 */
const PhoneNotifications: React.FC = () => {
  const { counted, transactions, accounts, cashMoves, dailyLimit, formatWhole } = useWallet();
  const budgetLines = useBudgetLines();
  const review = useReviewSummary();
  const uid = useAuth().user?.uid ?? null;
  const on = useSyncExternalStore(subscribePhoneSwitch, () => (uid ? phoneNotificationsOn(uid) : false));
  const { access, entitlement, preview } = usePlan();
  // Bill reminders the evening before: Essential and Plus, or before plans start.
  const recurring = opens(access, 'bill-reminders');

  useEffect(() => {
    if (!uid || !on) return;
    const timer = setTimeout(() => {
      const now = new Date();
      const money = formatWhole;
      const bills = recurring ? billReminders(counted, now, money) : [];
      const fresh = newAlerts(currentAlerts({ counted, budgetLines, dailyLimit, now, money, transactions, accounts, cashMoves, review }), loadShown(uid));
      void postPhoneNotes(bills, fresh).then(posted => {
        if (posted && fresh.length) saveShown(uid, markShown(loadShown(uid), fresh.map(a => a.key), Date.now()));
      });
    }, SETTLE_MS);
    return () => clearTimeout(timer);
  }, [uid, on, counted, transactions, accounts, cashMoves, review, budgetLines, dailyLimit, formatWhole, recurring]);

  // Not known yet, or offline: what's planned stays planned.
  useEffect(() => {
    if (uid && entitlement && !preview) void postPlanReminders(planReminders(entitlement, new Date()));
  }, [uid, entitlement, preview]);

  return null;
};

export default PhoneNotifications;
