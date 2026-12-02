import React from 'react';
import { AppScreen } from '../types';
import { tick } from '../utils/haptics';
import { IS_WEB } from '../utils/platform';
import { BrandIcon, Wordmark } from './ui/Brand';
import NotificationCenter from './NotificationCenter';

export type HomeMode = 'personal' | 'family' | 'shared';

const MODES: readonly { mode: HomeMode; label: string; screen: AppScreen }[] = [
  { mode: 'personal', label: 'Personal', screen: AppScreen.DASHBOARD },
  { mode: 'family', label: 'Family', screen: AppScreen.FAMILY },
  { mode: 'shared', label: 'Shared', screen: AppScreen.SHARED },
];

/**
 * Whose money: your own (Personal), your household's (Family, from 1.9.0),
 * or shared (what people share with you, and what you share; docs: Plan
 * Shared, profiles and money terms). Family and Shared are Home's other
 * modes, so picking one opens it there. The web app shows the switch on
 * Vault and Pulse too, where they stay your own. Split was the third mode
 * until 1.13.0, when it became a tab of its own.
 */
export const ModeSwitch: React.FC<{ mode: HomeMode; onNavigate: (screen: AppScreen) => void; className?: string }> = ({ mode, onNavigate, className = '' }) => (
  <div
    role="radiogroup"
    aria-label="Whose money: your own, your family's, or shared"
    className={`flex bg-premium-charcoal/[0.06] shadow-pressed rounded-full p-1 shrink-0 ${className}`}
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
);

/**
 * The top bar's row: what the screen leads with (the brand, a title, whose
 * wallet), the bell, and the switch. Phones put the switch on a row of its
 * own under the other two; from tablets up (md) all three share one row.
 * In the web app every tab uses it, so the bar sits the same on each.
 */
export const TopBarRow: React.FC<{
  lead: React.ReactNode;
  /** Whose money the screen shows; without it (Split) there's no switch. */
  mode?: HomeMode;
  onNavigate: (screen: AppScreen) => void;
  /** Before the bell, on the first row (a screen's own tools on phones). */
  extra?: React.ReactNode;
  className?: string;
}> = ({ lead, mode, onNavigate, extra, className = '' }) => (
  <div className={`flex flex-wrap items-center gap-x-2 gap-y-3 ${className}`}>
    <div className="flex items-center gap-2.5 min-w-0 mr-auto">{lead}</div>
    {extra}
    <div className="md:order-last">
      <NotificationCenter onNavigate={onNavigate} />
    </div>
    {mode && <ModeSwitch mode={mode} onNavigate={onNavigate} className="basis-full md:basis-auto" />}
  </div>
);

/**
 * Home's top bar: the brand, the switch between Personal, Family and Shared, and
 * the notification bell. The same bar sits on both, so switching keeps you
 * on Home. Currency is chosen in Account → Appearance.
 *
 * Phones keep the name: the brand and the bell share the first row and the
 * switch takes the full width under them. All three sit in one row from
 * tablets up (md), where the bar has the room; below that Home is a
 * phone-width column. On desktops the web app's rail carries the brand, so
 * the bar leads with `desktopLead` there instead (whose wallet, on Home).
 */
const HomeBar: React.FC<{ mode: HomeMode; onNavigate: (screen: AppScreen) => void; desktopLead?: React.ReactNode }> = ({ mode, onNavigate, desktopLead }) => (
  <div className="bg-zen-bg/80 backdrop-blur-md px-6 pt-5 md:pt-6 pb-2 lg:px-8 page-head sticky top-0 z-30">
    <TopBarRow
      mode={mode}
      onNavigate={onNavigate}
      lead={IS_WEB ? (
        <>
          <span className="flex items-center gap-2.5 min-w-0 lg:hidden">
            <BrandIcon size={36} />
            <Wordmark height={17} />
          </span>
          {desktopLead && <span className="hidden lg:flex items-center min-w-0">{desktopLead}</span>}
        </>
      ) : (
        <>
          <BrandIcon size={36} />
          <Wordmark height={17} />
        </>
      )}
    />
  </div>
);

export default HomeBar;
