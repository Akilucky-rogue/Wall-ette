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
 *
 * Phones keep the name: the brand and the bell share the first row and the
 * switch takes the full width under them. All three sit in
 * one row from tablets up (md), where the bar has the room; below that
 * Home is a phone-width column.
 */
const HomeBar: React.FC<{ mode: HomeMode; onNavigate: (screen: AppScreen) => void }> = ({ mode, onNavigate }) => (
  <div className="flex flex-wrap items-center gap-x-2 gap-y-3 bg-zen-bg/80 backdrop-blur-md px-6 pt-5 md:pt-6 pb-2 lg:px-8 sticky top-0 z-30">
    <div className="flex items-center gap-2.5 min-w-0 mr-auto">
      <BrandIcon size={36} />
      <Wordmark height={17} />
    </div>
    <div className="md:order-last">
      <NotificationCenter onNavigate={onNavigate} />
    </div>
    <div
      role="radiogroup"
      aria-label="Home: your own money, your family's or Hub"
      className="basis-full md:basis-auto flex bg-premium-charcoal/[0.06] shadow-pressed rounded-full p-1 shrink-0"
    >
      {MODES.map(m => {
        const on = m.mode === mode;
        return (
          <button
            key={m.mode}
            role="radio"
            aria-checked={on}
            onClick={() => { if (!on) { tick(); onNavigate(m.screen); } }}
            className={`flex-1 md:flex-none px-3.5 py-1.5 rounded-full text-[13px] md:text-[12px] font-semibold transition-all min-h-[36px] md:min-h-[32px] ${
              on ? 'bg-white shadow-soft text-premium-charcoal' : 'text-muted-taupe hover:text-premium-charcoal'
            }`}
          >
            {m.label}
          </button>
        );
      })}
    </div>
  </div>
);

export default HomeBar;
