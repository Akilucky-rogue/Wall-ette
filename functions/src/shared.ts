/**
 * Shared: letting someone see part of your money (docs: "Plan Shared,
 * profiles and money terms", §3). The decisions the share functions make,
 * with no Firestore in them, so scripts/check-shared.mjs can test them.
 *
 * shares/{shareId} (written by the server only; read by its owner and its
 *   viewer): ownerUid, ownerName, label (who it's for, as the owner calls
 *   them), profile? (a wallet the owner manages), viewerUid? and viewerName?
 *   (once the link is opened), level, allAccounts, accountNames, period,
 *   from, to?, notes, until? (a Timestamp: the end of untilDay in India),
 *   untilDay?, createdAt, acceptedAt?, updatedAt.
 * shares/{shareId}/data/{doc}: the copy the owner's device writes, cut to the
 *   level and period (services/sharedCopy.ts): balances, m_YYYY-MM (a month's
 *   summary), e_YYYY-MM_N (a month's entries, in parts).
 * shares/{shareId}/questions/{id}: a viewer's question on an entry, and the
 *   owner's answer.
 * users/{uid}/shareKeys/accounts: which accounts each share covers, by
 *   key ({shareId: keys}), for the owner's device only: keys carry an
 *   account's last four digits, which viewers never see.
 * users/{uid}/shareLog/{id}: what was shared with whom, changed and stopped
 *   (the owner's record of consent); written here only.
 * shareInvites/{CODE} (server only): shareId, createdBy, createdAt,
 *   expiresAt, revoked?
 *
 * Invite codes, their 14 days and the reuse of a link with a week or more
 * left are Hub's (functions/src/hub.ts).
 */
import { DAY_MS, SHARE_LIMITS } from './plans.js';
import { cleanName, INVITE_REUSE_DAYS, inviteState } from './hub.js';

/** People one account shares with, free (decided 2 December 2026). */
export const MAX_FREE_SHARES = 3;
/** How far back a share may start: this month and the 35 before it (three financial years). */
export const MONTHS_BACK_MAX = 36;
/** How far ahead a share may end. */
export const UNTIL_DAYS_MAX = 731;
/** Accounts a share may pick. */
export const MAX_ACCOUNTS = 20;
/** India: the day a share ends is India's. */
const IST_MS = 330 * 60 * 1000;

export type Level = 'balances' | 'summary' | 'entries';
export const LEVELS: readonly Level[] = ['balances', 'summary', 'entries'];
export const LEVEL_NAMES: Record<Level, string> = { balances: 'Balances', summary: 'Summary', entries: 'Every entry' };

export type Period = 'last12' | 'from' | 'fy';

export interface ShareDoc {
  ownerUid: string;
  ownerName: string;
  label: string;
  profile?: string;
  viewerUid?: string;
  viewerName?: string;
  level: Level;
  allAccounts: boolean;
  accountNames: string[];
  period: Period;
  /** The first month shared, YYYY-MM. */
  from: string;
  /** The last month shared (a financial year), YYYY-MM. */
  to?: string;
  /** Entries' notes too (Every entry only). */
  notes: boolean;
  /** When sharing ends: the end of untilDay in India. A Timestamp in Firestore. */
  until?: Date;
  untilDay?: string;
  createdAt: string;
  acceptedAt?: string;
  updatedAt: string;
}

export interface ShareInviteDoc {
  shareId: string;
  createdBy: string;
  createdAt: string;
  expiresAt: string;
  revoked?: boolean;
  /** Who opened the share with it: the link then only takes them back to it. */
  usedBy?: string;
}

export type ShareRefusal =
  | 'malformed' | 'not-found' | 'revoked' | 'expired' | 'gone' | 'own' | 'taken' | 'no-name'
  | 'no-label' | 'limit' | 'bad-level' | 'bad-period' | 'bad-until' | 'bad-accounts' | 'bad-profile' | 'child';

/** What the app shows when a share can't be made, changed or opened. */
export const SHARE_REFUSALS: Record<ShareRefusal, string> = {
  malformed: "That doesn't look like a Wall·ette sharing link.",
  'not-found': "That sharing link doesn't work. Ask for a new one.",
  revoked: 'That sharing link was turned off. Ask for a new one.',
  expired: 'That sharing link has expired. Links last 14 days: ask for a new one.',
  gone: 'That share has been stopped.',
  own: "That's your own sharing link. Send it to the person you're sharing with.",
  taken: 'Someone else has already opened this link. Ask for a new one.',
  'no-name': 'Add your name, so they know who sees their money.',
  'no-label': 'Say who this is for, such as "My CA".',
  limit: `You share with ${MAX_FREE_SHARES} people, the most for now. Stop sharing with one of them to add someone else.`,
  'bad-level': 'Choose how much they see: Balances, Summary or Every entry.',
  'bad-period': 'Choose which months they see.',
  'bad-until': 'Choose a day after today, within two years, or no end date.',
  'bad-accounts': 'Choose at least one account, or all of them.',
  'bad-profile': "That wallet isn't one you manage.",
  child: "A child's account can't show its entries to anyone through Shared.",
};

export const cleanLevel = (raw: unknown): Level | null =>
  (LEVELS as readonly unknown[]).includes(raw) ? (raw as Level) : null;

// ── Months ──────────────────────────────────────────────────────────────────

const MONTH = /^(\d{4})-(0[1-9]|1[0-2])$/;
/** Year × 12 + month (January 0). */
const monthIndex = (m: string): number => Number(m.slice(0, 4)) * 12 + Number(m.slice(5, 7)) - 1;
const monthOf = (i: number): string => `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`;

/** Today in India, YYYY-MM-DD. */
export const indiaDay = (now: Date): string => new Date(now.getTime() + IST_MS).toISOString().slice(0, 10);
/** This month in India, YYYY-MM. */
export const indiaMonth = (now: Date): string => indiaDay(now).slice(0, 7);

/** The financial year a month falls in, by its first month: 2026-02 → 2025-04. */
export const fyStart = (month: string): string => {
  const i = monthIndex(month);
  const y = Math.floor(i / 12) - (i % 12 < 3 ? 1 : 0);
  return `${y}-04`;
};

/**
 * Which months a share covers, as chosen: the last 12 months (they roll on),
 * from a month to now, or one financial year (April to March). The first
 * month is at most MONTHS_BACK_MAX back; a financial year can't start in
 * the future. Null when the choice doesn't make sense.
 */
export function cleanPeriod(
  raw: { period?: unknown; from?: unknown },
  now: Date,
): { period: Period; from: string; to?: string } | null {
  const nowIndex = monthIndex(indiaMonth(now));
  const earliest = nowIndex - (MONTHS_BACK_MAX - 1);
  switch (raw.period) {
    case 'last12':
      return { period: 'last12', from: monthOf(nowIndex - 11) };
    case 'from': {
      if (typeof raw.from !== 'string' || !MONTH.test(raw.from)) return null;
      const i = monthIndex(raw.from);
      if (i > nowIndex) return null;
      return { period: 'from', from: monthOf(Math.max(i, earliest)) };
    }
    case 'fy': {
      if (typeof raw.from !== 'string' || !MONTH.test(raw.from)) return null;
      const start = monthIndex(fyStart(raw.from));
      if (start > nowIndex || start < earliest - 11) return null;
      return { period: 'fy', from: monthOf(start), to: monthOf(start + 11) };
    }
    default:
      return null;
  }
}

/**
 * The months to share now, oldest first: the period's, never after this
 * month, and for the last 12 months only those (the window rolls on from the
 * month it started).
 */
export function shareMonths(s: Pick<ShareDoc, 'period' | 'from' | 'to'>, now: Date): string[] {
  const nowIndex = monthIndex(indiaMonth(now));
  let first = monthIndex(s.from);
  if (s.period === 'last12') first = Math.max(first, nowIndex - 11);
  const last = Math.min(s.to ? monthIndex(s.to) : nowIndex, nowIndex);
  const out: string[] = [];
  for (let i = first; i <= last; i++) out.push(monthOf(i));
  return out;
}

// ── Until ───────────────────────────────────────────────────────────────────

/**
 * When sharing ends: none (null), or the end of a day in India, after today
 * and at most UNTIL_DAYS_MAX away. `undefined` when the day doesn't make sense.
 */
export function cleanUntil(raw: unknown, now: Date): { untilDay: string; until: Date } | null | undefined {
  if (raw === null || raw === undefined || raw === '') return null;
  if (typeof raw !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(raw)) return undefined;
  const start = Date.parse(`${raw}T00:00:00Z`);
  if (!Number.isFinite(start) || new Date(start).toISOString().slice(0, 10) !== raw) return undefined;
  if (raw <= indiaDay(now)) return undefined;
  // The day's end in India: midnight there, 18:30 UTC.
  const until = new Date(start + DAY_MS - IST_MS);
  if (until.getTime() - now.getTime() > UNTIL_DAYS_MAX * DAY_MS) return undefined;
  return { untilDay: raw, until };
}

// ── Accounts ────────────────────────────────────────────────────────────────

const ACCOUNT_KEY = /^(?:[a-z0-9]+(?:-[a-z0-9]+)*:\d{4}|cash|other)$/;

/**
 * Which accounts: all of them (an empty list, or none given), or the ones
 * picked, by key (for the owner's device) and by name (for the viewer; no
 * digits). Null when the pick doesn't make sense.
 */
export function cleanAccounts(
  keys: unknown,
  names: unknown,
): { allAccounts: true; keys: []; names: [] } | { allAccounts: false; keys: string[]; names: string[] } | null {
  if (keys === undefined || keys === null || (Array.isArray(keys) && keys.length === 0)) {
    return { allAccounts: true, keys: [], names: [] };
  }
  if (!Array.isArray(keys) || keys.length > MAX_ACCOUNTS || !keys.every(k => typeof k === 'string' && ACCOUNT_KEY.test(k))) return null;
  const unique = [...new Set(keys as string[])];
  const given = Array.isArray(names) ? names : [];
  const cleaned = unique.map((_, i) => cleanAccountName(given[i]) ?? `Account ${i + 1}`);
  return { allAccounts: false, keys: unique, names: cleaned };
}

/** An account's name as a viewer sees it: no run of digits, so no account number. */
export function cleanAccountName(raw: unknown): string | null {
  const name = cleanName(raw);
  if (!name) return null;
  const safe = name.replace(/[•*xX]*\d{3,}/g, '').replace(/\s+/g, ' ').trim();
  return safe || null;
}

// ── Making and changing a share ─────────────────────────────────────────────

export interface ShareChoice {
  label?: unknown;
  ownerName?: unknown;
  level?: unknown;
  period?: unknown;
  from?: unknown;
  notes?: unknown;
  untilDay?: unknown;
  accounts?: unknown;
  accountNames?: unknown;
  profile?: unknown;
}

export interface CleanShare {
  label: string;
  ownerName: string;
  level: Level;
  period: Period;
  from: string;
  to?: string;
  notes: boolean;
  untilDay?: string;
  until?: Date;
  allAccounts: boolean;
  accountNames: string[];
  /** For users/{uid}/shareKeys/accounts, never the share. */
  accountKeys: string[];
  profile?: string;
}

const isProfileId = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9]{1,40}$/.test(v);

/** A new share's choices, checked; or why they can't be used. */
export function cleanShareChoice(c: ShareChoice, now: Date): { ok: true; share: CleanShare } | { ok: false; reason: ShareRefusal } {
  const label = cleanName(c.label);
  if (!label) return { ok: false, reason: 'no-label' };
  const ownerName = cleanName(c.ownerName);
  if (!ownerName) return { ok: false, reason: 'no-name' };
  const level = cleanLevel(c.level);
  if (!level) return { ok: false, reason: 'bad-level' };
  const period = cleanPeriod({ period: c.period, from: c.from }, now);
  if (!period) return { ok: false, reason: 'bad-period' };
  const until = cleanUntil(c.untilDay, now);
  if (until === undefined) return { ok: false, reason: 'bad-until' };
  const accounts = cleanAccounts(c.accounts, c.accountNames);
  if (!accounts) return { ok: false, reason: 'bad-accounts' };
  if (c.profile !== undefined && c.profile !== null && !isProfileId(c.profile)) return { ok: false, reason: 'bad-profile' };
  return {
    ok: true,
    share: {
      label,
      ownerName,
      level,
      ...period,
      notes: level === 'entries' && c.notes === true,
      ...(until ? until : {}),
      allAccounts: accounts.allAccounts,
      accountNames: accounts.names,
      accountKeys: accounts.keys,
      ...(isProfileId(c.profile) ? { profile: c.profile } : {}),
    },
  };
}

/** Whether one more share can be made: the owner's shares, waiting or opened, against their plan's number. */
export const canMakeShare = (owned: number, limit: number = MAX_FREE_SHARES): boolean => owned < limit;

/** Why a share wasn't made at the limit: the most there can be, or a bigger plan's. */
export const shareLimitMessage = (limit: number): string => (limit >= SHARE_LIMITS.plus
  ? `You share with ${limit} people, the most there can be. Stop sharing with one of them to add someone else.`
  : `You share with ${limit} people, the most on your plan. Plus shares with up to ${SHARE_LIMITS.plus}, or stop sharing with one of them to add someone else.`);

/** The share's fields as the server writes them (Timestamps are the caller's). */
export function newShareDoc(uid: string, s: CleanShare, now: Date): ShareDoc {
  const at = now.toISOString();
  return {
    ownerUid: uid,
    ownerName: s.ownerName,
    label: s.label,
    ...(s.profile ? { profile: s.profile } : {}),
    level: s.level,
    allAccounts: s.allAccounts,
    accountNames: s.accountNames,
    period: s.period,
    from: s.from,
    ...(s.to ? { to: s.to } : {}),
    notes: s.notes,
    ...(s.until ? { until: s.until, untilDay: s.untilDay } : {}),
    createdAt: at,
    updatedAt: at,
  };
}

/**
 * A change to a share: only what's given changes; the wallet it shares and
 * who sees it never do. `untilDay: null` takes the end date away.
 */
export function applyChange(
  before: ShareDoc,
  c: ShareChoice,
  now: Date,
): { ok: true; after: ShareDoc; accountKeys: string[] | null; changes: string[] } | { ok: false; reason: ShareRefusal } {
  const merged: ShareChoice = {
    label: c.label ?? before.label,
    ownerName: c.ownerName ?? before.ownerName,
    level: c.level ?? before.level,
    period: c.period ?? before.period,
    from: c.from ?? before.from,
    notes: c.notes ?? before.notes,
    untilDay: 'untilDay' in c ? c.untilDay : before.untilDay ?? null,
  };
  // A last-12-months share keeps rolling from now, not from when it began.
  if (merged.period === 'last12') merged.from = undefined;
  const accountsGiven = c.accounts !== undefined;
  const checked = cleanShareChoice({ ...merged, accounts: accountsGiven ? c.accounts : [], accountNames: c.accountNames }, now);
  if (!checked.ok) return checked;
  const s = checked.share;
  const after: ShareDoc = {
    ...before,
    label: s.label,
    ownerName: s.ownerName,
    level: s.level,
    period: s.period,
    from: s.from,
    notes: s.notes,
    allAccounts: accountsGiven ? s.allAccounts : before.allAccounts,
    accountNames: accountsGiven ? s.accountNames : before.accountNames,
    updatedAt: now.toISOString(),
  };
  if (s.to) after.to = s.to; else delete after.to;
  if (s.until) { after.until = s.until; after.untilDay = s.untilDay; } else { delete after.until; delete after.untilDay; }
  return { ok: true, after, accountKeys: accountsGiven ? s.accountKeys : null, changes: describeChanges(before, after) };
}

/** What changed, in words, for the owner's record. */
export function describeChanges(before: ShareDoc, after: ShareDoc): string[] {
  const out: string[] = [];
  if (before.level !== after.level) out.push(`Level: ${LEVEL_NAMES[before.level]} to ${LEVEL_NAMES[after.level]}`);
  if (periodText(before) !== periodText(after)) out.push(`Months: ${periodText(before)} to ${periodText(after)}`);
  if (before.allAccounts !== after.allAccounts || before.accountNames.join('|') !== after.accountNames.join('|')) {
    out.push(`Accounts: ${accountsText(before)} to ${accountsText(after)}`);
  }
  if ((before.untilDay ?? '') !== (after.untilDay ?? '')) out.push(`Until: ${untilText(before)} to ${untilText(after)}`);
  if (before.notes !== after.notes) out.push(after.notes ? 'Notes: shared' : 'Notes: not shared');
  if (before.label !== after.label) out.push(`Who: ${before.label} to ${after.label}`);
  if (before.ownerName !== after.ownerName) out.push(`Your name: ${before.ownerName} to ${after.ownerName}`);
  return out;
}

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const monthText = (m: string): string => `${MONTH_SHORT[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;

/** "The last 12 months", "From Apr 2025", "FY 2025–26". */
export function periodText(s: Pick<ShareDoc, 'period' | 'from' | 'to'>): string {
  if (s.period === 'last12') return 'The last 12 months';
  if (s.period === 'fy') return `FY ${s.from.slice(0, 4)}–${String(Number(s.from.slice(0, 4)) + 1).slice(2)}`;
  return `From ${monthText(s.from)}`;
}

export const accountsText = (s: Pick<ShareDoc, 'allAccounts' | 'accountNames'>): string =>
  s.allAccounts ? 'All accounts' : s.accountNames.join(', ') || 'No accounts';

export const untilText = (s: Pick<ShareDoc, 'untilDay'>): string => {
  if (!s.untilDay) return 'Until you stop it';
  const [y, m, d] = s.untilDay.split('-').map(Number);
  return `${d} ${MONTH_SHORT[m - 1]} ${y}`;
};

// ── Opening a link ──────────────────────────────────────────────────────────

export type AcceptPlan = { kind: 'accept' } | { kind: 'already' } | { kind: 'refuse'; reason: 'own' | 'taken' };

/** What opening a share's link does for this account. */
export function planAccept(share: Pick<ShareDoc, 'ownerUid' | 'viewerUid'>, uid: string): AcceptPlan {
  if (share.ownerUid === uid) return { kind: 'refuse', reason: 'own' };
  if (share.viewerUid === uid) return { kind: 'already' };
  if (share.viewerUid) return { kind: 'refuse', reason: 'taken' };
  return { kind: 'accept' };
}

/** What someone who opened a link is told about the share, before they open it. */
export function sharePeek(share: ShareDoc, uid: string) {
  const plan = planAccept(share, uid);
  return {
    ownerName: share.ownerName,
    level: share.level,
    levelName: LEVEL_NAMES[share.level],
    period: periodText(share),
    accounts: accountsText(share),
    until: untilText(share),
    notes: share.notes,
    already: plan.kind === 'already',
    own: plan.kind === 'refuse' && plan.reason === 'own',
    taken: plan.kind === 'refuse' && plan.reason === 'taken',
  };
}

/**
 * What a sharing link does for this account: open the share (`used` false),
 * take them back to the one it opened for them (`used`: true, however old
 * the link), or nothing, and why.
 */
export function shareInviteState(
  invite: ShareInviteDoc | null,
  uid: string,
  now: Date,
): { ok: true; used: boolean } | { ok: false; reason: 'not-found' | 'revoked' | 'expired' | 'taken' } {
  if (invite?.usedBy) return invite.usedBy === uid ? { ok: true, used: true } : { ok: false, reason: 'taken' };
  const state = inviteState(invite, now);
  return state.ok ? { ok: true, used: false } : state;
}

/** Who is stopping a share: its owner, its viewer, or someone it isn't theirs to stop. */
export function stopper(share: Pick<ShareDoc, 'ownerUid' | 'viewerUid'>, uid: string): 'owner' | 'viewer' | null {
  if (share.ownerUid === uid) return 'owner';
  if (share.viewerUid && share.viewerUid === uid) return 'viewer';
  return null;
}

// ── The copy ────────────────────────────────────────────────────────────────

/** "m_2026-04" → "2026-04"; "e_2026-04_2" → "2026-04"; anything else null. */
export const monthOfDoc = (docId: string): string | null => {
  const m = /^(?:m|e)_(\d{4}-(?:0[1-9]|1[0-2]))(?:_\d{1,2})?$/.exec(docId);
  return m ? m[1] : null;
};

/**
 * Whether a document of the copy still belongs to the share: the balances
 * always; a month's summary from Summary up, its entries at Every entry,
 * only within the period. Narrowing a share deletes the rest at once.
 */
export function docAllowed(share: Pick<ShareDoc, 'level' | 'from' | 'to'>, docId: string): boolean {
  if (docId === 'balances') return true;
  const month = monthOfDoc(docId);
  if (!month) return false;
  if (month < share.from || (share.to && month > share.to)) return false;
  if (docId.startsWith('m_')) return share.level !== 'balances' && /^m_\d{4}-\d{2}$/.test(docId);
  return share.level === 'entries' && /^e_\d{4}-\d{2}_\d{1,2}$/.test(docId);
}

/**
 * Whether a document of the copy belongs to the share today: as docAllowed,
 * and for a month, one of the months it covers now, so a last-12-months
 * share lets its oldest month go as each new one begins.
 */
export function docAllowedNow(share: Pick<ShareDoc, 'level' | 'period' | 'from' | 'to'>, docId: string, now: Date): boolean {
  if (!docAllowed(share, docId)) return false;
  const month = monthOfDoc(docId);
  return !month || shareMonths(share, now).includes(month);
}

/** A link to share again instead of making another: working, unused, with a week or more left. */
export function reusableShareInvite(invites: readonly (ShareInviteDoc & { code: string })[], now: Date): string | null {
  const until = now.getTime() + INVITE_REUSE_DAYS * DAY_MS;
  const fit = invites
    .filter(i => !i.revoked && !i.usedBy && Date.parse(i.expiresAt) > until)
    .sort((a, b) => b.expiresAt.localeCompare(a.expiresAt));
  return fit[0]?.code ?? null;
}

/** Whether a share's end has passed. */
export const ended = (share: Pick<ShareDoc, 'until'>, now: Date): boolean =>
  !!share.until && share.until.getTime() <= now.getTime();

// ── The owner's record ──────────────────────────────────────────────────────

export type LogEvent = 'created' | 'changed' | 'opened' | 'stopped' | 'left' | 'ended';

export interface LogEntry {
  at: string;
  event: LogEvent;
  shareId: string;
  label: string;
  viewerName?: string;
  level: Level;
  period: string;
  accounts: string;
  until: string;
  notes: boolean;
  changes?: string[];
}

/** One line of the owner's record of what they shared, with whom, and how it changed. */
export function logEntry(event: LogEvent, shareId: string, s: ShareDoc, now: Date, changes?: string[]): LogEntry {
  return {
    at: now.toISOString(),
    event,
    shareId,
    label: s.label,
    ...(s.viewerName ? { viewerName: s.viewerName } : {}),
    level: s.level,
    period: periodText(s),
    accounts: accountsText(s),
    until: untilText(s),
    notes: s.notes,
    ...(changes && changes.length ? { changes } : {}),
  };
}
