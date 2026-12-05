import React from 'react';
import { AppScreen } from '../../types';
import { IS_WEB } from '../../utils/platform';
import { BrandIcon, Wordmark } from '../ui/Brand';
import { PillSwitch } from '../ui/PillSwitch';
import NotificationCenter from './NotificationCenter';
import AccountMenu from '../account/AccountMenu';
import { AskButton } from './AskWallette';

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
 * modes, so picking one opens it there. Vault has its own switch (1.15.0),
 * and Pulse none: it looks at your own money only (the owner, 6 Dec 2026).
 * Split was the third mode until 1.13.0, when it became a tab of its own.
 */
export const ModeSwitch: React.FC<{ mode: HomeMode; onNavigate: (screen: AppScreen) => void; className?: string }> = ({ mode, onNavigate, className = '' }) => (
  <PillSwitch
    group="home-mode"
    kind="radio"
    label="Whose money: your own, your family's, or shared"
    choices={MODES.map(m => ({ key: m.mode, label: m.label }))}
    value={mode}
    onPick={key => onNavigate(MODES.find(m => m.mode === key)!.screen)}
    className={`shrink-0 ${className}`}
    itemClassName="md:flex-none px-3.5 text-[13px] md:text-[12px] min-h-[36px] md:min-h-[32px]"
  />
);

/**
 * The top bar's row, on every tab and every platform: what the screen leads
 * with (the brand, a title, whose wallet), then Ask Wall-ette, the bell and
 * the Account menu, and the switch. Phones put the switch on a row of its own
 * under the others; from tablets up (md) they share one row. Desktops (lg)
 * have Ask Wall-ette and Account in the rail, so the bar keeps the bell.
 * (Until the 3 Dec 2026 review the phone apps showed the bell on Home only.)
 */
export const TopBarRow: React.FC<{
  lead: React.ReactNode;
  /** Whose money the screen shows; without it (Splitz) there's no switch. */
  mode?: HomeMode;
  /** Show the switch only from this width up (Vault has its own pill on phones). */
  modeFrom?: 'lg';
  onNavigate: (screen: AppScreen) => void;
  /** Before Ask Wall-ette, on the first row (a screen's own tools). */
  extra?: React.ReactNode;
  /** In the switch's place: Vault's own Personal | Family | Shared (1.15.0), which changes what Vault shows. */
  switcher?: React.ReactNode;
  className?: string;
}> = ({ lead, mode, modeFrom, onNavigate, extra, switcher, className = '' }) => (
  <div className={`flex flex-wrap items-center gap-x-2 gap-y-3 ${className}`}>
    <div className="flex items-center gap-2.5 min-w-0 mr-auto">{lead}</div>
    {extra}
    <div className="flex items-center gap-1.5 md:order-last">
      <AskButton onNavigate={onNavigate} className="lg:hidden" />
      <NotificationCenter onNavigate={onNavigate} />
      <AccountMenu onNavigate={onNavigate} className="lg:hidden" />
    </div>
    {switcher}
    {!switcher && mode && (
      <ModeSwitch
        mode={mode}
        onNavigate={onNavigate}
        className={modeFrom === 'lg' ? 'hidden lg:flex' : 'basis-full md:basis-auto'}
      />
    )}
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
