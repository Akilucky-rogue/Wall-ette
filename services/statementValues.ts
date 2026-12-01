/**
 * Days and amounts as bank statements print them, read the same way by every
 * statement reader: IDFC FIRST's Excel and CSV (IDFCBankParser.ts) and PDF
 * (idfcParser.ts), the other banks' PDFs (bankPdfLayouts.ts) and Your own
 * bank (bankProfile.ts, pdfGrid.ts). From 1.13.0; before, each reader kept
 * its own month table and date code.
 *
 * Indian statements put the day first: 01/02/26 is 1 February 2026.
 * Pure, with no imports, so the checks run it in Node.
 */

const MONTHS = [
  'january', 'february', 'march', 'april', 'may', 'june',
  'july', 'august', 'september', 'october', 'november', 'december',
];

/**
 * 1 to 12 for a month's name or its start, three letters or more ("Oct",
 * "Sept", "October"), in any case; undefined for anything else, including
 * words that only start like one ("Mayor").
 */
export function monthNumber(word: string): number | undefined {
  const w = word.toLowerCase();
  if (w.length < 3) return undefined;
  const i = MONTHS.findIndex(m => m.startsWith(w));
  return i >= 0 ? i + 1 : undefined;
}

const pad = (n: number) => String(n).padStart(2, '0');

/**
 * A real day as YYYY-MM-DD: two-digit years are 2000s, and years run from
 * 1990 to 2099. Null for anything else (31 February, month 13, year 1066).
 */
export function isoDay(year: number, month: number, day: number): string | null {
  const y = year < 100 ? 2000 + year : year;
  if (!Number.isInteger(y) || !Number.isInteger(month) || !Number.isInteger(day)) return null;
  if (y < 1990 || y > 2099 || month < 1 || month > 12 || day < 1) return null;
  const probe = new Date(y, month - 1, day);
  if (probe.getFullYear() !== y || probe.getMonth() !== month - 1 || probe.getDate() !== day) return null;
  return `${y}-${pad(month)}-${pad(day)}`;
}

/**
 * A row's day as YYYY-MM-DD from the numbers a PDF printed, checking only
 * that the month is 1 to 12 and the day 1 to 31. An impossible day (31
 * February) still comes out, so its row is kept and Import counts it as
 * unreadable (statementImport.ts importable) rather than the reader losing
 * it. Two-digit years are 2000s. Null when the month or day is out of range.
 */
export function rowDay(year: number, month: number, day: number): string | null {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return null;
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const y = year < 100 ? 2000 + year : year;
  return `${y}-${pad(month)}-${pad(day)}`;
}

/** Which way round numeric dates are: day first (India), or month first. */
export type DateOrder = 'dmy' | 'mdy';

const END = '(?:$|[\\sT,])';
const YEAR_FIRST = new RegExp(`^(\\d{4})[-/.](\\d{1,2})[-/.](\\d{1,2})${END}`);
const DAY_NAMED = new RegExp(`^(\\d{1,2})[\\s\\-/.,]*([A-Za-z]{3,9})\\.?[\\s\\-/.,]*(\\d{4}|\\d{2})${END}`);
const NAMED_DAY = new RegExp(`^([A-Za-z]{3,9})\\.?[\\s\\-/.]*(\\d{1,2})(?:st|nd|rd|th)?,?[\\s\\-/.]*(\\d{4}|\\d{2})${END}`);
/** A numeric date, either way round: 01/10/2026, 1-10-26, 01.10.2026. */
export const NUMERIC_DATE = new RegExp(`^(\\d{1,2})[-/.](\\d{1,2})[-/.](\\d{4}|\\d{2})${END}`);

/**
 * A real day from a date as text, as YYYY-MM-DD. With a month's name it reads
 * either way round ("01 Oct 2026", "1-Oct-26", "Oct 1, 2026"); year-first text
 * too ("2026-10-01"); other numeric text in the order given. A time after the
 * date is ignored. Null for anything else.
 */
export function readDateText(text: string, order: DateOrder = 'dmy'): string | null {
  const s = text.replace(/\s+/g, ' ').trim();
  if (!s) return null;
  let m = YEAR_FIRST.exec(s);
  if (m) return isoDay(+m[1], +m[2], +m[3]);
  m = DAY_NAMED.exec(s);
  if (m) { const mon = monthNumber(m[2]); return mon ? isoDay(+m[3], mon, +m[1]) : null; }
  m = NAMED_DAY.exec(s);
  if (m) { const mon = monthNumber(m[1]); return mon ? isoDay(+m[3], mon, +m[2]) : null; }
  m = NUMERIC_DATE.exec(s);
  if (m) return order === 'mdy' ? isoDay(+m[3], +m[1], +m[2]) : isoDay(+m[3], +m[2], +m[1]);
  return null;
}

/**
 * An amount from a debit, credit or balance column that prints plain numbers
 * ("1,23,456.78"): the number, or 0 for an empty cell or anything that isn't
 * one. IDFC FIRST's Excel and PDF readers use it; Your own bank reads more
 * ways of writing money (bankProfile.ts readAmount).
 */
export function plainAmount(value: unknown): number {
  if (!value) return 0;
  return parseFloat(String(value).replace(/,/g, '').trim()) || 0;
}
