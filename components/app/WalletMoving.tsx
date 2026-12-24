import React, { useEffect } from 'react';
import type { Waiting } from '../../services/moveHome';
import { Mascot } from '../ui/Brand';

/**
 * In place of the app on a phone's first start after the wallet moved to
 * Mumbai (services/moveHome.ts), when it can't open yet. Without it the phone
 * would show an empty wallet. It opens by itself once there's a connection.
 */
const COPY: Record<Waiting, { title: string; text: string }> = {
  offline: {
    title: 'Connect once to open your wallet',
    text: 'From this version your wallet is kept in Mumbai. It opens here as soon as you’re online. Your entries are safe.',
  },
  'on its way': {
    title: 'Your wallet is on its way',
    text: 'It’s moving to Mumbai. Try again in a few minutes. Your entries are safe.',
  },
};

const WalletMoving: React.FC<{ why: Waiting; onRetry: () => void }> = ({ why, onRetry }) => {
  useEffect(() => {
    window.addEventListener('online', onRetry);
    return () => window.removeEventListener('online', onRetry);
  }, [onRetry]);

  return (
    <div role="alert" className="min-h-page bg-zen-bg flex justify-center pt-[var(--sat)] pb-[var(--sab)]">
      <div className="w-full max-w-[360px] flex flex-col items-center justify-center px-6 text-center">
        <Mascot pose="review" height={128} />
        <h1 className="mt-5 font-display font-bold text-[22px] text-premium-charcoal">{COPY[why].title}</h1>
        <p className="mt-2 mb-7 text-[14px] leading-relaxed text-muted-taupe">{COPY[why].text}</p>
        <button
          type="button"
          onClick={onRetry}
          className="w-full bg-sage text-white py-3.5 rounded-2xl font-semibold shadow-soft active:scale-[0.98] transition-all"
        >
          Try again
        </button>
      </div>
    </div>
  );
};

export default WalletMoving;
