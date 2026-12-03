/**
 * Reading documents other than bank statements (from 1.15.0): card
 * statements, CAS, lenders' statements, the AIS. What they share: amounts
 * as Indian documents print them, days, the last four digits of a masked
 * number, and fields printed as a label with its value beside it or in the
 * row under a row of labels. Numbers only: nothing here keeps a document.
 *
 * Pure, so scripts/check-documents.mjs runs it in Node.
 */
import { readDateText } from '../statementValues';

/** An amount as printed: "1,23,456.78", "₹ 5,000.00", "Rs.250.00", "5,000.00 Cr". */
export const AMOUNT = /(?:₹|Rs\.?|INR|`)?\s*(\d{1,3}(?:,\d{2,3})+(?:\.\d{1,2})?|\d+\.\d{1,2}|\d+)(?:\s*(Cr|CR|Dr|DR)\b)?/;

/** A number from text with commas and a currency sign: "₹ 1,23,456.78" → 123456.78; NaN when there's none. */
export function amountOf(text: string): number {
  const m = /-?\d[\d,]*(?:\.\d+)?/.exec(text.replace(/[₹`]|Rs\.?|INR/g, ''));
  return m ? Number(m[0].replace(/,/g, '')) : NaN;
}

/** Rupees to the paisa. */
export const rupees = (n: number): number => Math.round(n * 100) / 100;

/** Days as documents print them: 12/11/2026, 12-11-26, 12 Nov 2026, 12-Nov-26, Nov 12, 2026. */
export const DAY = /(\d{1,2}[/\-.]\d{1,2}[/\-.]\d{2,4}|\d{1,2}[\s\-]?[A-Za-z]{3,9}[\s\-,]*\d{2,4}|[A-Za-z]{3,9}\s+\d{1,2},?\s+\d{4})/;

/** The day in some text, as YYYY-MM-DD (day first), or null. */
export const dayOf = (text: string): string | null => {
  const m = DAY.exec(text);
  return m ? readDateText(m[1]) : null;
};

/** The last four digits of a masked card or loan number: 4375 XXXX XXXX 1234, 5241********3456, XXXXXXXX1234. */
export function maskedLast4(text: string): string | null {
  const m = /(?:\b\d{4}|\b[Xx*]{4})[\s-]?(?:\d{2}[Xx*]{2}|[Xx*]{4}|\d{4})[\s-]?(?:[Xx*]{4}|\d{2}[Xx*]{2})[\s-]?(\d{4})\b/.exec(text)
    ?? /\b\d{0,6}[Xx*]{4,12}(\d{4})\b/.exec(text);
  return m ? m[1] : null;
}

/** The document's lines, trimmed, without empty ones. */
export const linesOf = (text: string): string[] => text.split(/\r?\n/).map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean);

export interface Label {
  key: string;
  re: RegExp;
  /** The value is a day (else an amount). */
  day?: boolean;
}

export interface FieldValue {
  /** An amount (signed: "Cr" after it makes it negative), or NaN for a day. */
  amount: number;
  day: string | null;
}

/** A day or an amount, starting at a digit or a letter (never at a space, which would split a day). */
const VALUE = new RegExp(`${DAY.source}|${/(\d{1,3}(?:,\d{2,3})+(?:\.\d{1,2})?|\d+\.\d{1,2}|\d+)(?:\s*(Cr|CR|Dr|DR)\b)?/.source}`, 'g');

/** Values in a stretch of text, in order: days and amounts ("Cr" after an amount makes it negative). */
function valuesIn(text: string): { at: number; value: FieldValue }[] {
  const out: { at: number; value: FieldValue }[] = [];
  const re = new RegExp(VALUE.source, 'g');
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    if (m[1]) {
      const day = readDateText(m[1]);
      if (day) { out.push({ at: m.index, value: { amount: NaN, day } }); continue; }
    }
    const digits = m[2];
    if (!digits || !/[.,]/.test(digits)) continue;
    const n = Number(digits.replace(/,/g, ''));
    if (!Number.isFinite(n)) continue;
    out.push({ at: m.index, value: { amount: /^cr$/i.test(m[3] ?? '') ? -n : n, day: null } });
  }
  return out;
}

/**
 * Fields printed as a label with its value after it on the line ("Total
 * Dues 5,000.00"), or as a row of labels with their values in the row under
 * it, in the same order ("Payment Due Date Total Dues Minimum Amount Due"
 * over "02/12/2026 5,000.00 250.00"). The first one found for each label.
 */
export function readFields(lines: readonly string[], labels: readonly Label[]): Map<string, FieldValue> {
  const found = new Map<string, FieldValue>();
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const hits = labels
      .map(l => ({ l, m: l.re.exec(line) }))
      .filter((h): h is { l: Label; m: RegExpExecArray } => !!h.m && !found.has(h.l.key))
      .sort((a, b) => a.m.index - b.m.index);
    if (!hits.length) continue;
    const fits = (l: Label, v: FieldValue) => (l.day ? !!v.day : !v.day);
    // Each label's value on its own line: what follows it, before the next label.
    let missing = 0;
    hits.forEach((h, k) => {
      const end = k + 1 < hits.length ? hits[k + 1].m.index : line.length;
      const v = valuesIn(line.slice(h.m.index + h.m[0].length, end)).find(x => fits(h.l, x.value));
      if (v) found.set(h.l.key, v.value); else missing++;
    });
    if (!missing) continue;
    // A row of labels: their values in the next line that has values. With a value for each label found,
    // in the same order; with more (columns no label here names), the one where the label's column starts.
    const next = lines.slice(i + 1, i + 3).map(valuesIn).find(v => v.length >= Math.min(2, hits.length));
    if (!next) continue;
    const left = hits.filter(h => !found.has(h.l.key));
    if (next.length === hits.length) {
      let j = 0;
      for (const h of hits) {
        while (j < next.length && !fits(h.l, next[j].value)) j++;
        if (j >= next.length) break;
        if (!found.has(h.l.key)) found.set(h.l.key, next[j].value);
        j++;
      }
    } else if (next.length > hits.length) {
      for (const h of left) {
        const k = Math.min(next.length - 1, Math.round((h.m.index / Math.max(1, line.length)) * next.length));
        const near = [k, k + 1, k - 1, k + 2, k - 2].find(x => x >= 0 && x < next.length && fits(h.l, next[x].value));
        if (near !== undefined) found.set(h.l.key, next[near].value);
      }
    }
  }
  return found;
}
