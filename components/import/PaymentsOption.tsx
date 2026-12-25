import React, { useSyncExternalStore } from 'react';
import { AppScreen } from '../../types';
import { readerSupported } from '../../services/paymentAlertsBridge';
import { getInbox, subscribeInbox } from '../../services/paymentInbox';

/**
 * Import › Payments from your apps (1.15.0; Account › Your data's own page
 * until then), as one of Import's choices. On the web too, so people know
 * it's in the Android app. Not on iPhones: they keep other apps'
 * notifications private, and Apple allows no other platform's name in an
 * iPhone app (guideline 2.3.10).
 */
const PaymentsOption: React.FC<{ onNavigate: (screen: AppScreen) => void }> = ({ onNavigate }) => {
  const toCheck = useSyncExternalStore(subscribeInbox, getInbox).toCheck.length;
  const sub = !readerSupported()
    ? 'In the Android app: adds UPI and bank app payments'
    : toCheck > 0
      ? `${toCheck} ${toCheck === 1 ? 'payment' : 'payments'} to check`
      : 'Adds payments from Google Pay, PhonePe, Paytm and bank apps as they happen';
  return (
    <button
      onClick={() => onNavigate(AppScreen.PAYMENT_APPS)}
      className="w-full flex items-center gap-4 bg-white rounded-3xl px-5 py-4 text-left shadow-soft border border-black/[0.02] active:scale-[0.99] transition-transform"
    >
      <span className="w-11 h-11 rounded-2xl bg-ocean-light text-ocean flex items-center justify-center shrink-0">
        <span className="material-symbols-outlined text-[22px]" aria-hidden="true">bolt</span>
      </span>
      <span className="flex-1 min-w-0">
        <span className="block text-[15px] font-semibold text-premium-charcoal">Payments from your apps</span>
        <span className="block text-[12px] text-muted-taupe leading-snug mt-0.5">{sub}</span>
      </span>
      <span className="material-symbols-outlined text-[20px] text-muted-taupe" aria-hidden="true">chevron_right</span>
    </button>
  );
};

export default PaymentsOption;
