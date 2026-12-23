import React, { useState } from 'react';
import AndroidInstallBanner from './AndroidInstallBanner';
import { keepOnThisComputer } from '../../services/session';
import { deviceWord, KEEPING, saidShared, shouldAsk } from '../../services/thisComputer';

/**
 * "Is this your own computer?", once signed in to the web app (24 Dec 2026).
 * Yes: they stay signed in, with a copy of the wallet so it opens faster. No,
 * or no answer: nothing of the wallet stays once the tab closes. Never in the
 * phone apps, which are always their own. services/thisComputer.ts has the
 * rules. The Android app's banner takes the same spot, once this is answered.
 */
const OwnComputer: React.FC = () => {
  const [asking, setAsking] = useState(() => shouldAsk(KEEPING, localStorage, sessionStorage));
  if (!asking) return <AndroidInstallBanner />;

  const thing = deviceWord(navigator.userAgent);
  const answer = (yes: boolean) => {
    setAsking(false);
    if (yes) void keepOnThisComputer();
    else saidShared(sessionStorage);
  };

  return (
    <section
      aria-labelledby="own-computer"
      className="fixed inset-x-4 bottom-[calc(6rem_+_var(--sab))] z-[60] mx-auto max-w-[398px] rounded-3xl bg-premium-charcoal p-5 text-white shadow-2xl motion-safe:animate-slide-up lg:inset-x-auto lg:bottom-6 lg:right-6 lg:w-[398px]"
    >
      <h2 id="own-computer" className="text-[15px] font-semibold leading-tight">Is this your own {thing}?</h2>
      <p className="mt-1.5 text-[13px] leading-snug text-white/75">
        Yes keeps you signed in, with a copy of your wallet here so it opens faster. No leaves nothing of it behind when you close this tab.
      </p>
      <div className="mt-4 flex gap-2">
        <button type="button" onClick={() => answer(true)} className="min-h-[44px] flex-1 rounded-2xl bg-sage px-3 text-[13px] font-bold text-white transition-transform active:scale-95">
          Yes, it’s mine
        </button>
        <button type="button" onClick={() => answer(false)} className="min-h-[44px] flex-1 rounded-2xl bg-white/10 px-3 text-[13px] font-bold text-white transition-transform hover:bg-white/20 active:scale-95">
          No, it’s shared
        </button>
      </div>
    </section>
  );
};

export default OwnComputer;
