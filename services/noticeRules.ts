/**
 * Telling members that paid plans are about to start, and asking them to
 * accept new terms. The owner sets two days in the Firestore document
 * config/app, as text like "2027-01-15" (docs/PLAY_SUBMISSION.md):
 *   - plansStartOn: the day paid plans start. Until then each member is told
 *     once: their three months of Plus at ₹0, what stays free, what changes,
 *     the prices, and how to take a copy of their records.
 *   - termsVersion: the day of the Terms and Privacy Policy on wall-ette.com.
 *     From that day on, a member who accepted earlier ones is asked for these.
 * With neither set, or something that isn't a day, nothing is shown.
 *
 * And a message from Wall·ette itself, when something has happened that
 * members should know (scripts/emergency.mjs tell, docs/DATA_LEAK.md): for
 * everyone in config/message, or for one member in their own record.
 *
 * Pure, so scripts/check-notices.mjs tests it in Node; services/notices.ts
 * reads and writes, components/account/NoticeSheets.tsx shows it.
 */
import { addMonths, EARLY_MONTHS } from './planRules';

/**
 * The terms this app was built with, recorded with each sign-up as the
 * version agreed to: the date at the top of the website's policies. Change
 * both when they change; the website's sign-up records the same
 * (site/src/lib/auth-rules.ts). Members who signed up before are asked only
 * when config/app names a version (termsDue).
 */
export const TERMS_VERSION = '2026-12-25';

/** What is kept about a member's agreement, in users/{uid}. */
export interface MemberRecord {
  termsVersion?: string;
  termsAcceptedAt?: unknown;
  /** 'child': a parent or guardian handed this account's wallet over, with their consent. */
  ageConfirmed?: string;
  /** The notice this member was shown: the day it named, and when. */
  plansNotice?: { startsOn?: string };
  /** A message for this member alone, written by the owner. */
  message?: unknown;
  /** The messages this member has been shown, by their id, and when. */
  messageSeen?: Record<string, unknown>;
}

/** A message from Wall·ette. Its paragraphs have an empty line between them. */
export interface Message {
  id: string;
  title: string;
  text: string;
  /** When it was sent, in milliseconds. */
  at: number;
}

const words = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);

/** A message as Firestore has it, or null for anything less than a whole one. */
export function messageOf(data: unknown): Message | null {
  const { id, title, text, at } = (data ?? {}) as { id?: unknown; title?: unknown; text?: unknown; at?: { toDate?: () => Date } };
  const sent = at?.toDate?.().getTime() ?? NaN;
  const [i, t, x] = [id, title, text].map(words);
  return i && t && x && !Number.isNaN(sent) ? { id: i, title: t, text: x, at: sent } : null;
}

/** The messages for this member: their own first, then the one for everyone who had joined when it was sent. */
export function messagesFor(o: { own: Message | null; everyone: Message | null; joinedAt: string | null | undefined }): Message[] {
  const joined = new Date(o.joinedAt ?? NaN).getTime();
  const everyone = o.everyone && !(joined >= o.everyone.at) ? o.everyone : null;
  return [o.own, everyone].filter(m => m !== null);
}

/** Wall·ette is closed for now (scripts/emergency.mjs close), with what the owner has written about it so far. */
export interface Closed {
  title: string | null;
  text: string | null;
}
export function closedFor(data: unknown): Closed | null {
  const { closed, title, text } = (data ?? {}) as { closed?: unknown; title?: unknown; text?: unknown };
  return closed === true ? { title: words(title), text: words(text) } : null;
}

/** A real 'YYYY-MM-DD' day typed in the console, or null. */
export function configDay(value: unknown): string | null {
  const day = typeof value === 'string' ? value.trim() : '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const d = new Date(`${day}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === day ? day : null;
}

/** The day paid plans start, while it's ahead (or today, until they're switched on). */
export const upcomingStart = (o: { plansStartOn: string | null; plansLive: boolean; today: string }): string | null =>
  !o.plansLive && o.plansStartOn && o.today <= o.plansStartOn ? o.plansStartOn : null;

/** The day of a moment by India's calendar, 'YYYY-MM-DD', wherever this phone is: the server counts by it (functions/src/grants.ts). */
export function indiaDay(at: string | null | undefined): string | null {
  const moment = new Date(at ?? NaN);
  return Number.isNaN(moment.getTime()) ? null : moment.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
}

/**
 * The last day of Plus at ₹0 for a member who joined before the day paid
 * plans start; null for anyone else, and when the join date isn't known.
 */
export const earlyUntil = (o: { plansStartOn: string | null; joinedOn: string | null }): string | null =>
  o.plansStartOn && o.joinedOn && o.joinedOn < o.plansStartOn ? addMonths(o.plansStartOn, EARLY_MONTHS) : null;

/** New terms are in force, and this member accepted earlier ones, or none on record. */
export const termsDue = (o: { termsVersion: string | null; accepted: string | null; today: string }): boolean =>
  o.termsVersion !== null && o.termsVersion <= o.today && (o.accepted ?? '') < o.termsVersion;

/** The version a sign-up accepts: the website's, when it changed after this app was built. */
export const termsInForce = (o: { built: string; live: string | null; today: string }): string =>
  o.live !== null && o.live > o.built && o.live <= o.today ? o.live : o.built;

/** Paid plans started after the terms this member accepted, so the new ones bring them. */
export const plansStartedSince = (o: { plansLive: boolean; plansStartOn: string | null; termsVersion: string | null; accepted: string | null }): boolean =>
  o.plansLive && (o.accepted ?? '') < (o.plansStartOn ?? o.termsVersion ?? '');

const inWords = (day: string, options: Intl.DateTimeFormatOptions): string =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString('en-GB', { ...options, timeZone: 'UTC' });
/** "15 January 2027". */
export const longDay = (day: string): string => inWords(day, { day: 'numeric', month: 'long', year: 'numeric' });
/** "15 January". */
export const shortDay = (day: string): string => inWords(day, { day: 'numeric', month: 'long' });
