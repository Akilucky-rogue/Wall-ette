/**
 * "What's new" notes, newest first.
 *
 * Add an entry for each release people should hear about, using the
 * versionCode and versionName from android/app/build.gradle: every release
 * goes to Android, the iPhone and the web together (docs/RELEASE.md). A change
 * on some of them only is written { text, only: [...] }. After an update, the
 * app shows the entries newer than the version this phone last showed (up to
 * three), once; Profile → What's new shows them any time. The same lines go
 * into Play Console's release notes and App Store Connect's What's New:
 * scripts/check-app-updates.mjs prints each.
 * Write for users: one short sentence per change, no internals.
 *
 * No imports, so scripts/check-app-updates.mjs can test it in Node.
 */

/** Capacitor's names for the three apps. */
export type NotePlatform = 'android' | 'ios' | 'web';

/** A change on some of the apps only. */
export interface PlatformItem {
  text: string;
  only: NotePlatform[];
}

/** A release as written below. */
export interface ReleaseEntry {
  versionCode: number;
  version: string;
  items: (string | PlatformItem)[];
}

/** A release as one app shows it: its own sentences. */
export interface ReleaseNote {
  versionCode: number;
  version: string;
  items: string[];
}

export const RELEASE_NOTES: ReleaseEntry[] = [
  {
    versionCode: 26,
    version: '1.12.0',
    items: [
      { text: 'Sign in with Apple or Google.', only: ['ios'] },
      { text: 'You can now sign in with Apple.', only: ['web'] },
    ],
  },
  {
    // 1.11.0 (versionCode 24) went to testers only, for a day; its lasting change is here.
    versionCode: 25,
    version: '1.11.1',
    items: [
      "Your own bank: set up its PDF statement once too, like Excel and CSV.",
    ],
  },
  {
    versionCode: 23,
    version: '1.10.0',
    items: [
      "Your own bank: set up any bank's Excel or CSV statement once.",
      'Imports name more shops and put more rows in the right category.',
      'Household budgets by category, for your whole family.',
      'Payments from your apps are added even while Wall-ette is closed, with a notification to undo or check them. More apps.',
      'Updates are now required, and your phone tells you when one is out.',
      'Calculate on Home. Hub is now Split; Self is now Account.',
      "Home's cards show 3, 6 or 12 months. Pulse stacks a card per account.",
    ],
  },
  {
    versionCode: 22,
    version: '1.9.0',
    items: [
      "Family, at the top of Home: see your household's money together.",
      'Each person chooses what the family sees: nothing, monthly totals or every entry, and can change it any time.',
      'Invite your family with a link you send. It opens the app.',
      "Profiles: keep a wallet for someone who doesn't use Wall·ette, like a child or a parent. Switch at the top of Home.",
      'Add a profile to your family to count it in the household.',
      'More than one account? Home stacks a card for each: swipe through them.',
    ],
  },
  {
    versionCode: 21,
    version: '1.8.0',
    items: [
      'Cash: withdrawals move into your Cash instead of counting as spending.',
      'Add and name your bank accounts, and pick one on each entry. Home shows what each holds.',
      'Transfers between your own accounts no longer count as spending.',
      'Pulse shows the money you send family, against last month.',
      'Two-factor sign-in with an authenticator app (Self → Account).',
      'Invite links open the app straight away.',
    ],
  },
  {
    versionCode: 20,
    version: '1.7.0',
    items: [
      'Hub, at the top of Home: split costs with friends, in a group or with one person, and see who owes whom in the fewest payments.',
      'Settle up by UPI: your UPI app opens with the amount; it counts once your friend confirms.',
      'Invite friends with a link you send. Wall·ette never reads your contacts.',
      'Split a payment from the Vault: only your share counts as spending.',
      'Choose how long Wall·ette waits to lock after you leave it, up to 5 minutes (Self → Account).',
      'Currency is now set in Self → Appearance.',
    ],
  },
  {
    versionCode: 19,
    version: '1.6.1',
    items: [
      'Wall·ette Wrapped plays as a story of your year, and ends on a card to share. Amounts stay off it unless you add them.',
      'Adding an entry fits on one screen.',
      'Self → Membership shows what is free now and what the plans will be, on the web too.',
      'A sharper logo, and the mascot redrawn with clean, even lines.',
      "Signing out warns you if some changes didn't save.",
      'Cashback says which app paid it, and coffee shops go under Coffee.',
    ],
  },
  {
    // 1.5.9 (versionCode 17) never went to Play: its changes ship here.
    versionCode: 18,
    version: '1.6.0',
    items: [
      "A new look: Wall·ette's own icon, logo and mascot, clearer type and a Teal theme.",
      'Sign in with Google.',
      'Payments from Google Pay, PhonePe, Paytm and bank apps are added for you. Turn it on in Self → Your data.',
      'Share a payment message to Wall·ette to add it.',
      'Each bank account keeps its own balance, and Equitas statements import.',
      'Importing goes step by step: format, statement, balance check, categories.',
      'Faster start-up and Vault, even with years of entries.',
    ],
  },
  {
    versionCode: 16,
    version: '1.5.8',
    items: [
      'Restore a Full backup in Data Studio: entries and settings come back, and nothing is deleted.',
      "Payments Wall-ette can't name show as To review, and after each import you can say what they were.",
      'A payment and its reversal cancel out, and fund redemptions no longer count as income.',
      'Each import leaves a receipt: rows added and skipped, and how the balance check read.',
      'Home says what Balance includes and how far your entries reach; new wallets start with a guide.',
      'Clearer text in the light themes.',
    ],
  },
  {
    versionCode: 15,
    version: '1.5.7',
    // Play allows 500 characters in all (scripts/check-app-updates.mjs).
    items: [
      "What's new opens properly from the bell, on phones and computers.",
      'Self → About can check Google Play for updates, and the bell shows when a new version is waiting.',
    ],
  },
  {
    versionCode: 14,
    version: '1.5.6',
    items: [
      'A new Pulse: money in and out, your spending pace, where it went and what stands out, with charts.',
      'Show amounts in any currency. They stay saved in rupees.',
      'Left to spend, on Home: what you can still spend before your next pay.',
      'Statement reports match Pulse to the rupee and look like the app.',
      'The bell and phone reminders flag budgets, bills due and price rises.',
      'Payees show by name, Vault is more compact, and Fee Hunter is gone.',
      'Statement import and New entry are exact to the paisa.',
    ],
  },
  {
    versionCode: 13,
    version: '1.5.5',
    items: [
      'Import statements from HDFC, SBI, Kotak, Union Bank and Saraswat Bank, as well as IDFC FIRST.',
      'Password-locked statement PDFs open once you enter their password.',
      'Forgot Password tells you when no account uses an email, and catches typos like gmial.com.',
      'Crash reports help fix problems. They never include your transactions, and you can turn them off in Profile.',
      'If Android stops the app to free memory, Wall-ette reopens instead of closing.',
    ],
  },
  {
    versionCode: 12,
    version: '1.5.4',
    items: [
      "Wall-ette tells you if a change didn't save to your account, and lets you try again.",
      'Re-imports match payments by bank reference, so same-day payments of the same amount are never mixed up.',
      'Entries imported twice, from both the PDF and the Excel of a statement, are found and can be removed.',
      'Signing out or deleting your account also clears your data from this phone.',
      'Screenshots and the recent-apps view no longer show your wallet, and phone backups leave it out.',
    ],
  },
  {
    versionCode: 11,
    version: '1.5.3',
    items: [
      'Wall-ette now tells you when an update is ready, so you can install it without leaving the app.',
      "After an update, you'll see what changed, like this.",
      'Find your app version and these notes at the bottom of Profile.',
    ],
  },
];

const MAX_SHOWN = 3;

/** The releases as `platform` shows them: its sentences, and no release left without one. */
export function notesFor(platform: string, entries: ReleaseEntry[] = RELEASE_NOTES): ReleaseNote[] {
  return entries
    .map(e => ({
      versionCode: e.versionCode,
      version: e.version,
      items: e.items.flatMap(item => (typeof item === 'string' ? [item]
        : (item.only as string[]).includes(platform) ? [item.text] : [])),
    }))
    .filter(n => n.items.length > 0);
}

/** Notes newer than `seen` and no newer than `current`, newest first. */
export function notesSince(seen: number, current: number, notes: ReleaseNote[]): ReleaseNote[] {
  return notes
    .filter(n => n.versionCode > seen && n.versionCode <= current)
    .sort((a, b) => b.versionCode - a.versionCode)
    .slice(0, MAX_SHOWN);
}

/** The latest notes up to `current`, for Profile → What's new. */
export function latestNotes(current: number, notes: ReleaseNote[]): ReleaseNote[] {
  return notesSince(-Infinity, current, notes);
}

/**
 * The notes to show when the main screen appears. `seen` is the versionCode
 * stored the last time notes were shown or skipped (null if never). Without
 * it, signing in during this run means a new install, so there's nothing to
 * show; a saved session means an update from a build that didn't store it.
 */
export function notesToShow(
  seen: number | null,
  current: number,
  signedInThisRun: boolean,
  notes: ReleaseNote[],
): ReleaseNote[] {
  const baseline = seen ?? (signedInThisRun ? current : current - 1);
  return baseline >= current ? [] : notesSince(baseline, current, notes);
}

const SEEN_KEY = 'walletWhatsNewSeen';

export function readSeenVersion(): number | null {
  try {
    const raw = localStorage.getItem(SEEN_KEY);
    if (raw === null) return null;
    const n = Number(raw);
    return Number.isFinite(n) ? n : null;
  } catch {
    return null;
  }
}

export function markSeen(versionCode: number): void {
  try {
    localStorage.setItem(SEEN_KEY, String(versionCode));
  } catch { /* storage unavailable */ }
}
