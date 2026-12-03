import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useBackHandler } from '../../utils/backStack';

interface NotifyAskSheetProps {
  /** "Allow notifications": Android's own question follows. */
  onAllow: () => void;
  onLater: () => void;
}

const ASKED_KEY = 'walletteNotifyAsked';

/** Whether this phone has been asked already (it's asked once; Account → Alerts asks on request). */
export function askedToNotify(): boolean {
  try {
    return localStorage.getItem(ASKED_KEY) === '1';
  } catch {
    return true;
  }
}

export function markAskedToNotify(): void {
  try {
    localStorage.setItem(ASKED_KEY, '1');
  } catch { /* storage unavailable */ }
}

/**
 * Asks once whether the phone may show Wall-ette's notifications (Android
 * 13+, from 1.10.0). Every update is required, and the phone says when one
 * is out (UpdateCheckJob.java) and when a payment from your apps is added
 * while Wall-ette is closed (CaptureNotices.java). Shown after "What's new"
 * (components/app/AppUpdates.tsx), in the What's new sheet's style.
 */
const NotifyAskSheet: React.FC<NotifyAskSheetProps> = ({ onAllow, onLater }) => {
  useBackHandler(true, onLater);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onLater(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onLater]);

  return createPortal(
    <div className="fixed inset-0 bg-black/50 flex items-end md:items-center justify-center z-[100]" onClick={onLater}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="notify-ask-title"
        aria-describedby="notify-ask-text"
        className="bg-white w-full max-w-[430px] rounded-t-[32px] md:rounded-[32px] px-6 pt-6 pb-[calc(1.5rem_+_var(--sab))] animate-slide-up max-h-[90vh] overflow-y-auto"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 mb-4">
          <div className="w-10 h-10 rounded-2xl bg-sage-light flex items-center justify-center">
            <span className="material-symbols-outlined text-sage text-[22px]" aria-hidden="true">notifications_active</span>
          </div>
          <h3 id="notify-ask-title" className="text-lg font-display font-bold text-premium-charcoal">Know when to update</h3>
        </div>
        <div id="notify-ask-text" className="space-y-2.5 text-[13px] text-premium-charcoal leading-relaxed">
          <p>Wall-ette needs its latest version to keep working. Allow notifications and your phone tells you when an update is out.</p>
          <p className="text-muted-taupe">With Payments from your apps on, it also says when one is added while Wall-ette is closed.</p>
        </div>
        <button
          onClick={onAllow}
          className="mt-6 w-full bg-sage text-white py-3.5 rounded-2xl font-semibold shadow-soft active:scale-[0.98] transition-all"
        >
          Allow notifications
        </button>
        <button onClick={onLater} className="mt-2 w-full py-3 rounded-2xl text-[14px] font-semibold text-muted-taupe active:bg-gray-50">
          Not now
        </button>
      </div>
    </div>,
    document.body,
  );
};

export default NotifyAskSheet;
