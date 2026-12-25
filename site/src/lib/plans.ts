/**
 * Free, Essential and Plus (the owner's decisions of 21 Dec 2026, "Plan Free,
 * Essential and Plus"). The app's services/planRules.ts and the server's
 * functions/src/plans.ts hold the same prices and limits; scripts/check-plans.mjs
 * keeps them equal.
 */

/** Free needs no purchase and never ends. */
export const FREE_PLAN = {
  id: "free",
  name: "Free",
  note: "1 bank account · the last 3 months in Pulse",
} as const;

/**
 * The paid plans, at the prices of paid plans' first year. `laterMonthly` is
 * Essential's monthly price after a member's first 12 paid months, and from
 * the first one for people who start later; `equivalent` is the yearly price
 * over twelve, rounded, not a monthly charge.
 */
export const PLANS = [
  { id: "essential", name: "Essential", monthly: 49, yearly: 699, equivalent: 58, laterMonthly: 69, note: "2 bank accounts, 2 cards, 2 wallets · 12 months", trialDays: 30, requiresPaymentMethod: true },
  { id: "plus", name: "Plus", monthly: 79, yearly: 899, equivalent: 75, laterMonthly: 79, note: "Every account, card and month", trialDays: 30, requiresPaymentMethod: true },
] as const;

export type PlanId = (typeof PLANS)[number]["id"];
export type BillingCycle = "monthly" | "yearly";

/** Rupees a yearly plan saves against twelve monthly payments; 0 when it saves nothing. */
export const yearlySaving = (plan: (typeof PLANS)[number]): number => Math.max(0, plan.monthly * 12 - plan.yearly);

/** The line pages repeat: Free for ever, then what each paid plan costs, Essential's later price too. */
export const PRICE_LINE = `Free for ever. Essential ₹${PLANS[0].monthly}/month (₹${PLANS[0].laterMonthly} after 12 months) or ₹${PLANS[0].yearly}/year; Plus ₹${PLANS[1].monthly}/month or ₹${PLANS[1].yearly}/year`;

/** Plan-change and restart rules shown across pricing, FAQ, legal and signup copy. */
export const PLAN_RULES = {
  upgradeAnytime: true,
  downgradeAnytime: true,
  freeMonthForNewMembersOnly: true,
  /** Paid months at Essential's first monthly price, for people who start it in paid plans' first year. */
  firstPriceMonths: 12,
  /** People who joined before paid plans started have this plan at ₹0 for so many months from that day. */
  earlyPlan: "plus",
  earlyMonths: 3,
  restartCountsAsMonthOne: true,
  firstChargeDay: 31,
  /**
   * Monthly to yearly, or a move up that also changes period (Google Play's
   * CHARGE_FULL_PRICE): the new plan's full price is charged that day and the
   * unused time of the old period is added on. The App Store refunds the
   * unused part instead (an upgrade within the subscription group).
   */
  cycleUpChargesFullPriceAddsUnusedTime: true,
  /** Moving down (Plus → Essential, yearly → monthly) starts at the next renewal. */
  moveDownAtRenewal: true,
  /** A plan ending or moving down never deletes records; only the member does. */
  recordsKeptAfterPlanEnds: true,
  /** When a paid plan ends, the member is on Free. */
  endsOnFree: true,
} as const;

/** One-line subscription terms reused by signup, pricing, FAQ and legal copy. */
export const SUBSCRIPTION_TERMS = {
  free: "Free needs no card and never ends: one bank account's statements with the balance check, Cash and payments from your apps, a monthly budget, Splitz, and Pulse for the last 3 months.",
  trial: "New members get 30 days at ₹0 on either paid plan. Card or UPI/bank payment details are required to start.",
  firstCharge: "The first charge is taken on day 31 at the price of the plan and billing period you chose; cancel before then and you pay nothing, and stay on Free.",
  renewal: "Paid plans renew automatically each month or year until you cancel. Cancel any time before a renewal: it stops the next charge, you keep your plan until the paid period ends, and then you're on Free. Nothing is deleted.",
  planSwitch: "Move up from Essential to Plus at any time: Plus starts straight away, and you pay the price difference for the rest of your current period. Moving up and changing between monthly and yearly at the same time charges Plus's full price for the new period that day, and the unused part of your current period is added on. On the App Store, Apple handles a move up its own way: it refunds the unused part of your current period and Plus starts a new period that day. Move down from Plus to Essential at any time too: it starts at your next renewal, and you keep Plus until then.",
  cycleSwitch: "Monthly to yearly starts straight away: you pay the full yearly price that day, and the unused part of your month is added on to your year (on the App Store, Apple refunds the unused part instead). Yearly to monthly starts when your paid year ends; until then you keep the year you paid for.",
  afterDowngrade: "Nothing is deleted when you move down or a plan ends. What's beyond your plan (other accounts and cards, older months, profiles) stays saved and readable, and adding to it needs the bigger plan again.",
  dataAccess: "Export and deletion stay available on every plan, Free included.",
  records: "Your records are kept when a subscription ends or expires. They are deleted only when you delete them yourself or ask us to.",
  restart: "A restarted subscription counts from the restart day as month one; the free month is for new memberships only.",
  launchPrice: `Essential's ₹${PLANS[0].monthly} a month is for your first 12 paid months; after that it is ₹${PLANS[0].laterMonthly} a month. People who start it after paid plans' first year pay ₹${PLANS[0].laterMonthly} from their first paid month. Its yearly price stays ₹${PLANS[0].yearly}.`,
  early: "If you join before paid plans start, Plus is free for you for three months from that day. It needs no payment details and doesn't renew. After it you're on Free, unless you choose a plan, and nothing is deleted.",
} as const;

/** Every rule a member needs before choosing, in the order they meet them (pricing page). */
export const PLAN_TERMS_AT_A_GLANCE: readonly { term: string; text: string }[] = [
  { term: "Trial", text: "30 days at ₹0 on either paid plan, for new members." },
  { term: "Payment details", text: "Card or UPI/bank payment details are needed to start the trial. Nothing is charged during it." },
  { term: "First charge", text: `Day 31, at the price of the plan and billing period you chose: Essential ₹${PLANS[0].monthly} a month (₹${PLANS[0].laterMonthly} after 12 months) or ₹${PLANS[0].yearly} a year, Plus ₹${PLANS[1].monthly} a month or ₹${PLANS[1].yearly} a year. Cancel before then and you pay nothing, and stay on Free.` },
  { term: "Renewal and cancelling", text: SUBSCRIPTION_TERMS.renewal },
  { term: "Essential and Plus", text: SUBSCRIPTION_TERMS.planSwitch },
  { term: "Monthly and yearly", text: SUBSCRIPTION_TERMS.cycleSwitch },
  { term: "After moving down", text: SUBSCRIPTION_TERMS.afterDowngrade },
  { term: "Your records", text: `${SUBSCRIPTION_TERMS.records} ${SUBSCRIPTION_TERMS.dataAccess}` },
];

/** What today's members get when paid plans start (the owner, 25 Dec 2026). */
export const EARLY_FAQ = { q: "What do people who join before paid plans get?", a: SUBSCRIPTION_TERMS.early } as const;

export const PLAN_CHANGE_FAQ = [
  { q: "Is there a free plan?", a: `Yes, for ever. ${SUBSCRIPTION_TERMS.free} ${SUBSCRIPTION_TERMS.dataAccess}` },
  { q: "Can I switch between Essential and Plus?", a: SUBSCRIPTION_TERMS.planSwitch },
  { q: "How do renewal and cancelling work?", a: SUBSCRIPTION_TERMS.renewal },
  { q: "Can I switch between monthly and yearly billing?", a: SUBSCRIPTION_TERMS.cycleSwitch },
  { q: "What happens to my records after I move down or my plan ends?", a: `${SUBSCRIPTION_TERMS.afterDowngrade} ${SUBSCRIPTION_TERMS.records} ${SUBSCRIPTION_TERMS.dataAccess}` },
  { q: "What happens if I pause or stop and later restart?", a: "A restarted subscription counts from the day you restart, as your new month one. The free first month is only for new memberships, so a restart is charged from day one." },
];

/** What a plan gives for a feature: included, not included, or a limit in words. */
export type PlanCell = true | false | string;
export interface FeatureRow { name: string; free: PlanCell; essential: PlanCell; plus: PlanCell; note?: string }

/**
 * Feature by feature, what each plan gives ("Plan Free, Essential and Plus",
 * the Features tab). Accuracy, your data and security are on every plan.
 */
export const FEATURE_MAP: readonly { area: string; rows: readonly FeatureRow[] }[] = [
  { area: "Adding money", rows: [
    { name: "Typed entries", free: true, essential: true, plus: true },
    { name: "Cash: spending from cash, ATM withdrawals, the monthly cash count", free: true, essential: true, plus: true },
    { name: "Payments from your apps' notifications (Android)", free: true, essential: true, plus: true },
    { name: "Share to Wall·ette (Android)", free: true, essential: true, plus: true },
    { name: "Bank statements (PDF, Excel, CSV), with the balance check", free: "1 bank account", essential: "2 bank accounts", plus: "Every bank account" },
    { name: "Your own bank: set up a bank Wall·ette doesn't read yet", free: true, essential: true, plus: true },
    { name: "Wallets as accounts", free: false, essential: "Up to 2", plus: "Every wallet" },
    { name: "Card statements (HDFC Bank, ICICI Bank, SBI Card, Axis Bank)", free: false, essential: "Up to 2 cards", plus: "Every card", note: "On Free, a card bill paid from your bank counts as one line of card spending." },
    { name: "Investment statements: CAS from CAMS, KFintech, NSDL and CDSL", free: false, essential: false, plus: true },
    { name: "Lender statements", free: false, essential: false, plus: true },
    { name: "AIS (Annual Information Statement)", free: false, essential: false, plus: true },
  ] },
  { area: "Sorting", rows: [
    { name: "Categories, with search", free: true, essential: true, plus: true },
    { name: "Review: still to sort, payee questions, your own transfers, matched pairs", free: true, essential: true, plus: true },
    { name: "Payee rules: say once what a payee is", free: true, essential: true, plus: true },
    { name: "Duplicate entries clean-up", free: true, essential: true, plus: true },
    { name: "Card bills matched to the card's statement", free: false, essential: true, plus: true },
    { name: "Edit, split or add a note to any entry", free: true, essential: true, plus: true },
  ] },
  { area: "Home", rows: [
    { name: "Balances on Home", free: "1 bank account and Cash", essential: "2 bank accounts, 2 cards, 2 wallets and Cash", plus: "Every account, card, investment and loan" },
    { name: "Money in and out this month", free: true, essential: true, plus: true },
    { name: "Left to spend before your next pay", free: true, essential: true, plus: true },
    { name: "Daily limit and its alert", free: true, essential: true, plus: true },
    { name: "Balance trend", free: false, essential: "12 months", plus: "All years" },
    { name: "Notifications: budgets, daily limit, cash count, Review's questions", free: true, essential: true, plus: true },
    { name: "Bill reminders the evening before", free: false, essential: true, plus: true },
  ] },
  { area: "Budgets", rows: [
    { name: "A monthly budget", free: true, essential: true, plus: true },
    { name: "Category limits", free: "Up to 3", essential: "Every category", plus: "Every category" },
    { name: "Budget plan: groups, fixed items, suggestions each month", free: false, essential: true, plus: true },
    { name: "Savings goal", free: true, essential: true, plus: true },
    { name: "Household budgets", free: false, essential: false, plus: true },
  ] },
  { area: "Pulse", rows: [
    { name: "Overview, categories and top payees", free: "Last 3 months", essential: "12 months", plus: "All years" },
    { name: "Trends, month by month", free: false, essential: "12 months", plus: "All years" },
    { name: "Recurring: subscriptions, bills, price rises", free: "How many, and their total", essential: true, plus: true },
    { name: "Story of the month", free: false, essential: false, plus: true },
    { name: "Rewind", free: false, essential: false, plus: true },
    { name: "Wall·ette Wrapped, your year to share", free: true, essential: true, plus: true },
  ] },
  { area: "Vault", rows: [
    { name: "Every entry, with search and filters", free: true, essential: true, plus: true },
    { name: "Money moved between your own accounts", free: true, essential: true, plus: true },
    { name: "Flow: where money came from and went", free: false, essential: "12 months", plus: "All years" },
    { name: "Cash flow, Budget and Net worth statements, printable", free: false, essential: false, plus: true },
    { name: "Investments with daily prices; loans and EMIs; FDs; things you own or owe", free: false, essential: false, plus: true },
    { name: "TDS for the year", free: false, essential: false, plus: true },
  ] },
  { area: "Your data", rows: [
    { name: "Transactions spreadsheet and statement report", free: true, essential: true, plus: true },
    { name: "Full backup and restore", free: true, essential: true, plus: true },
    { name: "Clear history; delete account", free: true, essential: true, plus: true },
  ] },
  { area: "Splitz", rows: [
    { name: "Groups and invites by link; splits; settling up in cash or by UPI", free: true, essential: true, plus: true },
    { name: "Itemised bills, recurring group costs, settle-up reminders, a group's summary and export", free: false, essential: true, plus: true },
  ] },
  { area: "Family and sharing", rows: [
    { name: "Join a household and share your month", free: true, essential: true, plus: true },
    { name: "Start a household: the family's view, with moves between members cancelled out", free: false, essential: false, plus: true },
    { name: "Profiles you manage: a family member, a business or an HUF", free: false, essential: false, plus: "Up to 5" },
    { name: "Hand a family profile over to its own account", free: false, essential: false, plus: true },
    { name: "Shared: read-only views for a CA, adviser or partner", free: "Up to 3 people", essential: "Up to 3 people", plus: "Up to 10 people" },
    { name: "Tax pack for a CA (one financial year)", free: false, essential: false, plus: true },
    { name: "Opening what someone shares with you", free: true, essential: true, plus: true },
  ] },
  { area: "Tools", rows: [
    { name: "Ask Wall·ette: questions about your money, on your phone", free: false, essential: false, plus: "When it ships" },
    { name: "Calculators: EMI, savings goal, emergency fund, 50/30/20, salary in hand and more", free: true, essential: true, plus: true },
  ] },
  { area: "Account and app", rows: [
    { name: "Sign in with Google, Apple or email; two-factor sign-in; app lock", free: true, essential: true, plus: true },
    { name: "Sync between phone and web; works offline", free: true, essential: true, plus: true },
    { name: "Show amounts in another currency at live rates", free: false, essential: true, plus: true },
    { name: "Light and dark, matching your phone", free: true, essential: true, plus: true },
    { name: "Your own accent colour", free: false, essential: true, plus: true },
    { name: "Help pages and email support", free: true, essential: true, plus: true },
    { name: "Priority replies", free: false, essential: false, plus: true },
    { name: "No ads", free: true, essential: true, plus: true },
  ] },
];
