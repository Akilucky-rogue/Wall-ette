/**
 * The Annual Information Statement (AIS, from 1.15.0): the income-tax
 * department's statement of a financial year, read from its public layout
 * until a sample arrives. Only its Part B1, "Information relating to tax
 * deducted or collected at source", is read: each information code (TDS-192
 * for salary, TDS-194A for interest, TDS-194 for dividends…) with its rows
 * by quarter: the amount paid or credited, the TDS deducted and deposited.
 *
 * What it gives the ledger: the year's TDS by kind of income (services/
 * ledger/tds.ts), the owner's "typed plus the AIS file". Deductors' names,
 * TANs and the person's PAN aren't read.
 *
 * Pure, so scripts/check-documents.mjs runs it in Node.
 */
import { tdsKindOfCode, type TdsKind } from '../ledger/tds';
import { linesOf } from './read';

export interface AisItem {
  /** The information code, 'TDS-194A'; TCS codes ('TCS-206C') are tax collected, not deducted. */
  code: string;
  kind: TdsKind;
  /** What was paid or credited, and the TDS deducted (rupees), over the year's rows. */
  paid: number;
  tds: number;
}

export interface AisDocument {
  /** The financial year, '2025-26'. */
  year: string;
  /** By information code, in the order printed. */
  items: AisItem[];
}

/** An AIS: its name, and a TDS or TCS information code. */
export const isAis = (text: string): boolean =>
  /Annual\s+Information\s+Statement/i.test(text.slice(0, 5000)) && /\b(?:TDS|TCS)-\d{3}/.test(text);

/** The financial year: printed, or the assessment year's before it. */
function yearOf(text: string): string | null {
  const fy = /Financial\s+Year\s*[:-]?\s*(20\d{2})\s*[-–/]\s*(?:20)?(\d{2})\b/i.exec(text);
  if (fy) return `${fy[1]}-${fy[2]}`;
  const ay = /Assessment\s+Year\s*[:-]?\s*(20\d{2})\s*[-–/]\s*(?:20)?(\d{2})\b/i.exec(text);
  if (!ay) return null;
  const y = Number(ay[1]) - 1;
  return `${y}-${String((y + 1) % 100).padStart(2, '0')}`;
}

const CODE = /^(?:\d+\s+)?((?:TDS|TCS)-\d{3}[A-Z]{0,3}(?:\([a-zA-Z0-9]+\))?)/;
/** A row by quarter: Q1(Apr-Jun), the day paid or credited, then the amount paid, TDS deducted and deposited. */
const ROW = /\bQ[1-4]\s*(?:\(\s*[A-Za-z]{3}\s*-\s*[A-Za-z]{3}\s*\))?\s+(\d{1,2}[/-](?:\d{1,2}|[A-Za-z]{3})[/-]\d{4})\s+(-?[\d,]+(?:\.\d+)?)\s+(-?[\d,]+(?:\.\d+)?)\s+(-?[\d,]+(?:\.\d+)?)/;
const num = (s: string) => Number(s.replace(/,/g, ''));

/** An AIS's TDS by information code, or null when the text isn't one or lists none. */
export function readAis(text: string): AisDocument | null {
  if (!isAis(text)) return null;
  const year = yearOf(text);
  if (!year) return null;
  const by = new Map<string, AisItem>();
  let code: string | null = null;
  let inB1 = !/Part\s*B1/i.test(text);
  for (const line of linesOf(text)) {
    if (/Part\s*B1\b/i.test(line)) inB1 = true;
    else if (/Part\s*B[2-9]\b/i.test(line)) { inB1 = false; code = null; }
    if (!inB1) continue;
    const c = CODE.exec(line);
    if (c) { code = c[1].toUpperCase(); continue; }
    const r = code ? ROW.exec(line) : null;
    if (!r || !code) continue;
    const item = by.get(code) ?? { code, kind: tdsKindOfCode(code), paid: 0, tds: 0 };
    item.paid = Math.round((item.paid + num(r[2])) * 100) / 100;
    item.tds = Math.round((item.tds + num(r[3])) * 100) / 100;
    by.set(code, item);
  }
  const items = [...by.values()].filter(i => i.paid !== 0 || i.tds !== 0);
  return items.length ? { year, items } : null;
}
