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
    versionCode: 32,
    version: '1.15.2',
    items: [
      'Your wallet is now kept in Mumbai, India.',
      'Splitz: a new group shows its balance straight away.',
      "Vault: each entry has its category's icon, and all five tabs fit on most phones.",
      'Net worth: adding loans or savings you already had no longer looks like a change.',
      { text: "Shares now keep your CAS's value; funds update daily.", only: ['android', 'ios'] },
      "Left to spend names payments you haven't sorted, with Sort now beside them.",
      { text: 'Crash reports are off unless you turn them on.', only: ['android', 'ios'] },
      { text: "If a screen can't open, try again; the rest of the app keeps working.", only: ['web'] },
      { text: 'Screenshots and the recent-apps view no longer show your wallet.', only: ['android'] },
      { text: 'Wall·ette asks if the computer is your own. On a shared one, nothing of your wallet stays once you close the tab.', only: ['web'] },
      { text: 'Once the web app locks itself after 15 minutes, refreshing the page no longer opens it.', only: ['web'] },
      { text: 'The Privacy Policy and the Cookies page now say what the web app keeps in your browser.', only: ['web'] },
    ],
  },
  {
    versionCode: 31,
    version: '1.15.1',
    items: [
      'Vault: Personal, Family and Shared are now inside Cash flow, Budget and Net worth; Entries and Review always show your own.',
      'Pulse shows your own money, without the Personal, Family and Shared switch.',
      'Tap your name in the account menu or on Account to switch wallets or add a profile.',
      'Clear all history and Delete account are in the account menu too.',
      'The Terms and Privacy Policy now cover App Store billing on iPhone.',
    ],
  },
  {
    versionCode: 30,
    version: '1.15.0',
    items: [
      // Android: Play's notes fit 500 characters, so its lines are shorter.
      { text: 'Vault: Entries, Cash flow, Budget, Net worth and Review, from one set of books, with statements to print.', only: ['android'] },
      { text: 'Budgets by group, with limits, fixed bills and alerts; your savings goal and daily limit are in Budget.', only: ['android'] },
      { text: 'Import reads card and loan statements, interest certificates, your CAS and your AIS.', only: ['android'] },
      { text: 'Funds and shares at their latest prices, and your net worth over 12 months.', only: ['android'] },
      { text: "Vault shows your family's statements, or a sharer's. Story is in Pulse.", only: ['android'] },
      { text: 'Account is grouped: Your data, Settings, Help.', only: ['android'] },
      { text: 'Vault is now Entries, Cash flow, Budget, Net worth and Review, all from one set of books. A month closes once your statements cover it, and the Cash Flow, Budget and Net Worth statements print or save as PDF.', only: ['ios', 'web'] },
      { text: 'Budgets work by group, with category limits if you want them, fixed bills marked Paid or Due, alerts and suggestions for next month. Your savings goal and daily limit are now in Vault › Budget.', only: ['ios', 'web'] },
      { text: 'Import reads credit card statements (HDFC Bank, ICICI Bank, SBI Card, Axis Bank), loan statements and interest certificates, your CAS (CAMS, KFintech, NSDL, CDSL) and your AIS.', only: ['ios', 'web'] },
      { text: 'Accounts lists your cards, wallets, investments, deposits, loans and the things you own, and Cash can be counted.', only: ['ios', 'web'] },
      { text: 'Funds and shares are valued at their latest prices, and Net worth shows the last 12 months.', only: ['ios'] },
      { text: 'Funds are valued at their latest NAV, and Net worth shows the last 12 months. Shares are priced in the Android and iPhone apps.', only: ['web'] },
      { text: "In a family, Vault shows the household's statements, with money moved between you taken out. Your net worth joins the household's only if you turn it on.", only: ['ios', 'web'] },
      { text: 'When someone shares with you, Vault shows their statements; at Every entry, their tax pack comes from their books.', only: ['ios', 'web'] },
      { text: "Account is grouped into Your data, Settings and Help, with Clear all history and Delete account at the end. Story is now one of Pulse's pages.", only: ['ios', 'web'] },
    ],
  },
  {
    versionCode: 29,
    version: '1.14.1',
    items: [
      "A parent or guardian can now hand a child's wallet to the child's own account, with their consent.",
      'The Terms and Privacy Policy now cover children\'s accounts.',
    ],
  },
  {
    versionCode: 28,
    version: '1.14.0',
    items: [
      // Android: Play's notes fit 500 characters, so its lines are shorter.
      { text: 'Split is now Splitz: itemised bills, monthly costs, reminders to settle up, and a summary to export.', only: ['android'] },
      { text: 'Vault: Flow, Review (was Money moved), Story and Goals.', only: ['android'] },
      { text: 'Categories by Income, Expense and Transfer, A to Z, with search.', only: ['android'] },
      { text: 'Ask Wall·ette (coming soon), the bell and your account menu are at the top.', only: ['android'] },
      { text: 'Fingerprint unlock is offered as soon as the app opens. Home leads with your accounts.', only: ['android'] },
      { text: 'Shops are told apart from people, and small payees filed in one tap.', only: ['android'] },
      { text: 'Split is now Splitz, with a fresh look: itemised bills shared by who had what, costs that repeat every month, reminders to settle up, and a summary to export as a spreadsheet or PDF.', only: ['ios', 'web'] },
      { text: 'Vault puts Flow (your entries), Review (was Money moved), Story and Goals side by side.', only: ['ios', 'web'] },
      { text: 'Pick categories under Income, Expense and Transfer, A to Z, with search; Review takes any category.', only: ['ios', 'web'] },
      { text: 'Ask Wall·ette (coming soon), the bell and your account menu are at the top; the bottom bar is Home, Vault, Pulse and Splitz.', only: ['ios'] },
      { text: 'On a phone, Ask Wall·ette (coming soon), the bell and your account menu are at the top.', only: ['web'] },
      { text: 'Face ID or Touch ID is offered as soon as Wall·ette opens locked.', only: ['ios'] },
      { text: 'Home leads with your accounts, then Quick services and Recent.', only: ['ios', 'web'] },
      { text: 'Shops are told apart from people, and small payees can be filed in one tap.', only: ['ios', 'web'] },
      { text: 'Screens no longer get cut off on the right after typing in a field.', only: ['ios'] },
      { text: "On a computer, New entry takes a typed amount and Enter, and Family, Shared and Review use the screen's width.", only: ['web'] },
    ],
  },
  {
    versionCode: 27,
    version: '1.13.0',
    items: [
      // Android: Play's notes fit 500 characters, so its lines are shorter.
      { text: "New: Shared. Let your CA, an adviser or family see part of your money, view-only, with a tax pack and a business's books.", only: ['android'] },
      { text: "A profile can be a business, with books, presumptive income and invoices, or an HUF. Hand a family member's wallet to their own account.", only: ['android'] },
      { text: "Home's cards say Inflow and Outflow. Vault has Flow and Money moved. Split has its own tab.", only: ['android'] },
      { text: 'New payee type: Loan or card. Account has Resources.', only: ['android'] },
      { text: 'Open statements from Files, email or WhatsApp. Clearer errors, faster PDFs.', only: ['android'] },
      { text: 'New: Shared. Let your CA, an adviser or family see part of your money: balances, a monthly summary or every entry, for the accounts and months you choose. Up to 3 people, view-only; they need a free Wall·ette account.', only: ['ios', 'web'] },
      { text: "With every entry, your CA also gets a tax pack for the year, and a business's books.", only: ['ios', 'web'] },
      { text: 'A profile can now be someone in your family, a business or an HUF. A business gets its own categories, books by financial year, presumptive income and invoices, and Pulse in its words; an HUF gets books and its tax pack.', only: ['ios', 'web'] },
      { text: "Hand a family member's wallet over to their own account when they're ready.", only: ['ios', 'web'] },
      { text: "Home's cards say Inflow and Outflow: all money in and out, moves between your accounts left out.", only: ['ios', 'web'] },
      { text: 'Vault has Flow and Money moved, which checks payments oldest first. Split has its own tab.', only: ['ios'] },
      { text: 'Vault has Flow and Money moved, which checks payments oldest first. Split has its own page.', only: ['web'] },
      { text: "New payee type, Loan or card: borrowing and repayments aren't income or spending.", only: ['ios', 'web'] },
      { text: 'New in Account: Resources, with bank statement guides, payment codes, money terms and a budget sheet.', only: ['ios', 'web'] },
      { text: 'Open a statement in Wall·ette from Files, Mail or WhatsApp.', only: ['ios'] },
      { text: 'Split, family, Shared and hand-over links open the app.', only: ['ios'] },
      { text: 'Wall·ette tells you when an update is on the App Store.', only: ['ios'] },
      { text: "The app switcher shows Wall·ette's splash screen instead of your wallet.", only: ['ios'] },
      { text: 'Clearer messages for unreadable statements, and faster PDFs.', only: ['ios', 'web'] },
    ],
  },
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
