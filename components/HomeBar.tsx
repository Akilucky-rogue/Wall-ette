import React from 'react';
import { AppScreen } from '../types';
import { tick } from '../utils/haptics';
import { BrandIcon, Wordmark } from './ui/Brand';
import NotificationCenter from './NotificationCenter';

export type HomeMode = 'personal' | 'family' | 'hub';

const MODES: readonly { mode: HomeMode; label: string; screen: AppScreen }[] = [
  { mode: 'personal', label: 'Personal', screen: AppScreen.DASHBOARD },
  { mode: 'family', label: 'Family', screen: AppScreen.FAMILY },
  { mode: 'hub', label: 'Hub', screen: AppScreen.HUB },
];

/**
 * Home's top bar: the brand, the switch between your own money (Personal),
 * your household's (Family, from 1.9.0) and what you share with friends
 * (Hub), and the notification bell. The same bar sits on all three, so
 * switching keeps you on Home. Currency is chosen
 * in Self → Appearance.
 */
const HomeBar: React.FC<{ mode: HomeMode; onNavigate: (screen: AppScreen) => void }> = ({ mode, onNavigate }) => (
  <div className="flex items-center gap-2 bg-zen-bg/80 backdrop-blur-md p-6 lg:px-8 pb-2 sticky top-0 z-30">
    <div className="flex items-center gap-3 min-w-0">
      <BrandIcon size={36} />
      {/* Phones keep the icon and make room for the switch's three modes. */}
      <span className="hidden min-[440px]:inline-flex">
        <Wordmark height={17} />
      </span>
    </div>
    <div className="relative flex items-center ml-auto min-w-0 gap-2">
      <div
        role="radiogroup"
        aria-label="Home: your own money, your family's or Hub"
        className="bg-premium-charcoal/[0.06] shadow-pressed rounded-full p-1 flex shrink-0"
      >
        {MODES.map(m => {
          const on = m.mode === mode;
          return (
            <button
              key={m.mode}
              role="radio"
              aria-checked={on}
              onClick={() => { if (!on) { tick(); onNavigate(m.screen); } }}
              className={`px-3 min-[390px]:px-3.5 py-1.5 rounded-full text-[12px] font-semibold transition-all min-h-[32px] ${
                on ? 'bg-white shadow-soft text-premium-charcoal' : 'text-muted-taupe hover:text-premium-charcoal'
              }`}
            >
              {m.label}
            </button>
          );
        })}
      </div>
      <NotificationCenter onNavigate={onNavigate} />
    </div>
  </div>
);

export default HomeBar;
