/**
 * Set-up for new members (from 1.8.0), and Home's Getting started list.
 *
 * A new member gets a short set-up after creating their account, and so does
 * anyone who signs in to an empty wallet that has never had it. It's saved in
 * settings as `onboarding`, so it shows once per account on any device.
 * Members from before 1.8.0 don't get the steps: their wallet isn't empty, so
 * they're recorded as `existing`, and Home offers what's new to them instead.
 *
 * Home's list is worked out from the wallet each time (an item is done when
 * the wallet shows it's done), so it never asks for something already done;
 * it goes when everything is done or the member dismisses it.
 *
 * No React, no Firebase: scripts/check-onboarding.mjs runs it in Node.
 */

export const ONBOARDING_VERSION = 1;

export interface OnboardingRecord {
  version: number;
  /** Set-up finished (or skipped): Home's list takes over. */
  done: boolean;
  /** When it was recorded, ISO. */
  at: string;
  /** A member from before set-up existed: Home offers what's new instead. */
  existing?: boolean;
  /** Home's list was dismissed. */
  listDismissed?: boolean;
}

/** A saved record made safe, or null when there's none (or it's malformed). */
export function asOnboarding(raw: unknown): OnboardingRecord | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.version !== 'number' || !Number.isFinite(r.version) || typeof r.done !== 'boolean') return null;
  return {
    version: Math.max(1, Math.round(r.version)),
    done: r.done,
    at: typeof r.at === 'string' ? r.at.slice(0, 40) : '',
    ...(r.existing === true ? { existing: true } : {}),
    ...(r.listDismissed === true ? { listDismissed: true } : {}),
  };
}

export interface WalletSnapshot {
  entries: number;
  accounts: number;
  budgets: number;
  savingsGoal: number;
  payeeRules: number;
}

/** Nothing in it yet: no entries, accounts, budgets, savings goal or rules. */
export const walletIsEmpty = (w: WalletSnapshot): boolean =>
  w.entries === 0 && w.accounts === 0 && w.budgets === 0 && w.savingsGoal <= 0 && w.payeeRules === 0;

export type OnboardingDecision =
  /** Not known yet: the settings or the wallet are still on their way. */
  | 'wait'
  /** Show the set-up. */
  | 'steps'
  /** A member from before 1.8.0: record it, show what's new on Home. */
  | 'existing'
  /** Set-up was done (or skipped) already. */
  | 'done';

/**
 * Whether to show the set-up: only once the settings (from the server) and
 * the wallet have arrived, so a member signing in on a new phone isn't
 * mistaken for a new one.
 */
export function decide(record: OnboardingRecord | null, known: boolean, walletLoaded: boolean, wallet: WalletSnapshot): OnboardingDecision {
  if (!known || !walletLoaded) return 'wait';
  if (record) return 'done';
  return walletIsEmpty(wallet) ? 'steps' : 'existing';
}

// ── Home's list ─────────────────────────────────────────────────────────────

export type ChecklistId = 'accounts' | 'cash' | 'entries' | 'month' | 'lock' | 'twoFactor' | 'hub' | 'family';

export interface ChecklistItem {
  id: ChecklistId;
  title: string;
  detail: string;
  done: boolean;
}

export interface ChecklistInput {
  record: OnboardingRecord | null;
  entries: number;
  /** Bank accounts (not Cash). */
  bankAccounts: number;
  hasCash: boolean;
  /** Any account with a name. */
  namedAccount: boolean;
  budgets: number;
  savingsGoal: number;
  /** The app lock with fingerprint or face is on (Android). */
  lockOn: boolean;
  /** This build can lock with fingerprint or face. */
  canLock: boolean;
  twoFactorOn: boolean;
  /** In a Hub group with someone. */
  inHub: boolean;
  /** In a family, started or joined (from 1.9.0). */
  inFamily: boolean;
}

/**
 * Getting started (new members) or New in Wall·ette (members from before
 * 1.8.0): the items, done or not. Empty when there's nothing to show: no
 * record yet, dismissed, or everything done.
 */
export function checklist(input: ChecklistInput): { title: string; items: ChecklistItem[] } {
  const r = input.record;
  if (!r || !r.done || r.listDismissed) return { title: '', items: [] };
  const items: ChecklistItem[] = r.existing
    ? [
        { id: 'accounts', title: 'Name your accounts', detail: 'Add a bank account by hand, give one a name, or archive an old one.', done: input.namedAccount },
        { id: 'cash', title: 'Count your cash', detail: "Count what's in your wallet, and withdrawals stop counting as spending.", done: input.hasCash },
        { id: 'twoFactor', title: 'Turn on two-factor sign-in', detail: 'A code from an authenticator app when you sign in.', done: input.twoFactorOn },
        { id: 'family', title: 'See your family’s money together', detail: 'Start a family, or open the link you were sent. Each of you chooses what to share.', done: input.inFamily },
      ]
    : [
        { id: 'accounts', title: 'Add your accounts', detail: 'Your bank accounts, and count your cash if you use it.', done: input.bankAccounts > 0 || input.hasCash },
        { id: 'entries', title: 'Bring in your money', detail: 'Import a statement, or add an entry.', done: input.entries > 0 },
        { id: 'month', title: 'Plan your month', detail: 'A savings goal, or a budget or two.', done: input.budgets > 0 || input.savingsGoal > 0 },
        ...(input.canLock ? [{ id: 'lock' as const, title: 'Lock the app', detail: 'Open it with your fingerprint or face.', done: input.lockOn }] : []),
        { id: 'twoFactor', title: 'Turn on two-factor sign-in', detail: 'A code from an authenticator app when you sign in.', done: input.twoFactorOn },
        { id: 'family', title: 'Start or join your family', detail: 'Your household’s money together; each of you chooses what to share.', done: input.inFamily },
        { id: 'hub', title: 'Split costs with a friend', detail: 'Start a group in Split and send the link.', done: input.inHub },
      ];
  if (items.every(i => i.done)) return { title: '', items: [] };
  return { title: r.existing ? 'New in Wall·ette' : 'Getting started', items };
}

// ── The steps ───────────────────────────────────────────────────────────────

export type StepId = 'welcome' | 'you' | 'money' | 'bring' | 'month' | 'safe' | 'friends' | 'done';

export const STEPS: readonly StepId[] = ['welcome', 'you', 'money', 'bring', 'month', 'safe', 'friends', 'done'];

/** Where set-up ends: the choice made on "Bring it in". */
export type FirstStop = 'import' | 'payments' | 'entry' | 'home';

/** The name to start with: the one saved, else Google's, else the email's first part ("asha.k" → "Asha K"). */
export function startingName(saved: string, displayName: string | null | undefined, email: string | null | undefined): string {
  if (saved.trim()) return saved.trim();
  if (displayName?.trim()) return displayName.trim().slice(0, 40);
  const local = (email ?? '').split('@')[0] ?? '';
  const words = local.replace(/[0-9]+/g, ' ').split(/[._\-+\s]+/).filter(w => w.length > 0);
  if (words.length === 0) return '';
  return words.map(w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(' ').slice(0, 40);
}

/**
 * Groups offered for a first budget, most used first (from 1.15.0 budgets
 * are by group: Vault › Budget's lines; Family Support has its own).
 */
export const BUDGET_STARTERS: readonly { key: string; label: string }[] = [
  { key: 'group:Food & Everyday Living', label: 'Food & Everyday Living' },
  { key: 'group:Shopping & Lifestyle', label: 'Shopping & Lifestyle' },
  { key: 'group:Transport & Travel', label: 'Transport & Travel' },
  { key: 'group:Housing & Utilities', label: 'Housing & Utilities' },
  { key: 'line:OUT-043', label: 'Family Support' },
  { key: 'group:Healthcare', label: 'Healthcare' },
];

/** A pay day from what was typed or chosen: 1 to 31, or null. */
export function cleanPayDay(value: unknown): number | null {
  const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : typeof value === 'number' ? value : NaN;
  return Number.isInteger(n) && n >= 1 && n <= 31 ? n : null;
}
