import React, { useId } from 'react';
import { AppScreen } from '../../types';
import { openAt, type ScreenSection } from '../../utils/screenSection';
import { IS_IOS } from '../../utils/platform';

export interface AccountLink {
  id: string;
  title: string;
  sub: string;
  icon: string;
  tint: string;
  /** Danger zone: the title in rose. */
  danger?: boolean;
  onClick: () => void;
}
export interface AccountSection { title: string; links: AccountLink[] }

/**
 * Account's pages, grouped as the 1.15.0 designs have them: Your data,
 * Settings and Help. Account's own page adds its Danger zone; the menu from
 * the top bar shows these three. `subs` replaces a row's line under the
 * title (Membership's plan, say).
 */
export function accountSections(
  onNavigate: (screen: AppScreen) => void,
  subs: Partial<Record<string, string>> = {},
): AccountSection[] {
  const open = (screen: AppScreen, section?: ScreenSection) => () => {
    if (section) openAt(section);
    onNavigate(screen);
  };
  const link = (l: Omit<AccountLink, 'onClick'>, onClick: () => void): AccountLink => ({ ...l, sub: subs[l.id] ?? l.sub, onClick });
  return [
    {
      title: 'Your data',
      links: [
        link({ id: 'accounts', title: 'Accounts', sub: 'Banks, cards, cash, wallets, holdings, loans', icon: 'account_balance', tint: 'bg-sage-light text-sage' }, open(AppScreen.BANK_ACCOUNTS)),
        // Payments from your apps is Android's; iPhones keep other apps' notifications private.
        link({ id: 'import', title: 'Import', sub: IS_IOS ? 'Statements and CAS' : 'Statements, CAS and payments from your apps', icon: 'upload_file', tint: 'bg-sage-light text-sage' }, open(AppScreen.IMPORT)),
        link({ id: 'export', title: 'Export and reports', sub: 'Statement reports (print or PDF), CSV, full backup', icon: 'description', tint: 'bg-blue-zen-light text-blue-zen' }, open(AppScreen.EXPORT)),
        link({ id: 'restore', title: 'Restore from a backup', sub: 'Adds entries; never deletes', icon: 'settings_backup_restore', tint: 'bg-lavender-light text-lavender' }, open(AppScreen.EXPORT, 'restore')),
      ],
    },
    {
      title: 'Settings',
      links: [
        link({ id: 'account', title: 'Account and security', sub: 'Password, unlock, sign-in', icon: 'shield_person', tint: 'bg-sage-light text-sage' }, open(AppScreen.SELF_ACCOUNT)),
        link({ id: 'alerts', title: 'Alerts', sub: 'Budget alerts, reminders, review nudges', icon: 'notifications', tint: 'bg-rose-light text-rose' }, open(AppScreen.SELF_ALERTS)),
        link({ id: 'appearance', title: 'Appearance', sub: 'Theme and currency', icon: 'palette', tint: 'bg-ocean-light text-ocean' }, open(AppScreen.SELF_APPEARANCE)),
        link({ id: 'plan', title: 'Membership', sub: 'Free while paid plans are set up', icon: 'workspace_premium', tint: 'bg-sand-light text-sand-ink' }, open(AppScreen.SELF_PLAN)),
      ],
    },
    {
      title: 'Help',
      links: [
        // The website's guides, in the app (1.13.0); the calculators are Home → Calculate.
        link({ id: 'resources', title: 'Resources', sub: 'Statement guides and money terms', icon: 'menu_book', tint: 'bg-blue-zen-light text-blue-zen' }, open(AppScreen.SELF_RESOURCES)),
        link({ id: 'about', title: 'About', sub: `Version ${__APP_VERSION__}`, icon: 'info', tint: 'bg-sand-light text-sand-ink' }, open(AppScreen.SELF_ABOUT)),
      ],
    },
  ];
}

/**
 * The sections as lists under small headings: Account's page (`compact`
 * off, with chevrons, each line in full) or the menu from the top bar
 * (`compact`, one line each).
 */
const AccountLinks: React.FC<{ sections: AccountSection[]; label: string; compact?: boolean }> = ({ sections, label, compact = false }) => {
  const id = useId();
  return (
    <nav aria-label={label} className={compact ? 'space-y-4' : 'space-y-5'}>
      {sections.map((s, i) => (
        <section key={s.title} aria-labelledby={`${id}-${i}`}>
          <h3 id={`${id}-${i}`} className="px-1 mb-2 text-[11px] font-bold text-muted-taupe uppercase tracking-widest">{s.title}</h3>
          <ul className="bg-white rounded-3xl shadow-soft border border-black/[0.02] overflow-hidden divide-y divide-premium-charcoal/[0.06]">
            {s.links.map(l => (
              <li key={l.id}>
                <button
                  type="button"
                  onClick={l.onClick}
                  className={`w-full flex items-center gap-3 px-4 text-left active:bg-zen-cream transition-colors ${compact ? 'py-3 hover:bg-zen-cream/60' : 'py-3.5'}`}
                >
                  <span className={`${compact ? 'w-9 h-9' : 'w-10 h-10'} rounded-2xl flex items-center justify-center shrink-0 ${l.tint}`}>
                    <span className={`material-symbols-outlined icon-fill ${compact ? 'text-[18px]' : 'text-[20px]'}`} aria-hidden="true">{l.icon}</span>
                  </span>
                  <span className="flex-1 min-w-0">
                    <span className={`block text-[14px] font-semibold ${l.danger ? 'text-rose' : 'text-premium-charcoal'}`}>{l.title}</span>
                    <span className={`block text-[12px] text-muted-taupe ${compact ? 'truncate' : 'leading-snug'}`}>{l.sub}</span>
                  </span>
                  {!compact && <span className="material-symbols-outlined text-muted-taupe/60 text-[20px]" aria-hidden="true">chevron_right</span>}
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </nav>
  );
};

export default AccountLinks;
