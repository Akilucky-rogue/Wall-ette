/**
 * Consolidated Account Statements (from 1.15.0): the mutual funds' CAS from
 * CAMS and KFintech, and the depositories' from NSDL and CDSL (the owner's
 * list), read from their public layouts until samples arrive.
 *
 * What they give the ledger: what each holding was worth on the statement's
 * day: a mutual fund scheme's units and NAV, a share's or a bond's quantity
 * and price. Holdings of a kind together become that kind's value (Mutual
 * funds, Shares and ETFs, Bonds, Sovereign gold bonds), and each holding is
 * kept with its units, for prices to move later.
 *
 *   - CAMS and KFintech print each scheme's block: its name with "ISIN:",
 *     then, after its transactions, "Closing Unit Balance", "NAV on <day>",
 *     "Total Cost Value" and "Market Value on <day>".
 *   - NSDL and CDSL (and the CAS's summary form) print a row per holding:
 *     its ISIN, its name, then numbers of which one is the quantity, one the
 *     price and one their product, the value; which is which is found by
 *     that product, so the columns' order doesn't matter.
 *
 * Only holdings are read: no names, PAN, folio, DP or client numbers.
 * Pure, so scripts/check-documents.mjs runs it in Node.
 */
import type { UnitsFrom } from '../ledger/holdings';
import { readDateText } from '../statementValues';
import { linesOf } from './read';

/** The kinds of holding a CAS values (the ledger's holding kinds). */
export type CasKind = 'mutualFund' | 'shares' | 'bond' | 'sgb';

export interface CasItem {
  isin: string | null;
  name: string;
  kind: CasKind;
  /** Held in a demat account, or in a mutual fund's own folio (statement of account). */
  held: 'demat' | 'soa';
  units: number;
  /** The NAV or price it's valued at, and what it's worth (rupees). */
  price: number;
  value: number;
  /** What it cost, when printed (a mutual fund's Total Cost Value). */
  cost?: number;
  /** The day it's valued on. */
  asOf: string;
  /**
   * Units held after each of the statement's transactions, from its first
   * day's opening balance (CAMS and KFintech print them): what was held at
   * each month's end, for past prices to value (services/prices).
   */
  history?: UnitsFrom[];
}

export interface CasDocument {
  source: 'CAMS and KFintech' | 'NSDL' | 'CDSL';
  /** The statement's day: its holdings' latest. */
  asOf: string;
  items: CasItem[];
}

const ISIN = /\b(IN[A-Z0-9]{9}\d)\b/;
const DAY_TEXT = /\d{1,2}[-/ ](?:[A-Za-z]{3,9}|\d{1,2})[-/ ,]+\d{4}|[A-Za-z]{3,9}\s+\d{1,2},\s*\d{4}/;
const num = (s: string) => Number(s.replace(/,/g, ''));

/** A CAS: the words, and a holding's marks (an ISIN, a folio or a demat account). */
export const isCas = (text: string): boolean =>
  /Consolidated\s+Account\s+Statement|\bCAS\b/i.test(text.slice(0, 3000))
  && ISIN.test(text)
  && (/Folio\s*No/i.test(text) || /\b(?:NSDL|CDSL)\b/.test(text) || /DP\s*Id|Client\s*Id|Demat/i.test(text));

/** What kind of holding an ISIN and its name are. */
export function kindOf(isin: string | null, name: string, held: 'demat' | 'soa'): CasKind {
  if (/S(?:OVEREIGN)?\s*G(?:OLD)?\s*B(?:OND)?\b|\bSGB/i.test(name)) return 'sgb';
  if (isin?.startsWith('INF')) return held === 'demat' && /\bETF\b|BEES\b|EXCHANGE\s+TRADED/i.test(name) ? 'shares' : 'mutualFund';
  if (isin && /^IN[0-9]/.test(isin)) return 'bond';
  if (/\bNCD\b|DEBENTURE|\bBONDS?\b|\d+(?:\.\d+)?\s*%/i.test(name)) return 'bond';
  return 'shares';
}

/** A scheme's or a security's name as printed: without a registrar's code, the demat mark or the dash before the ISIN. */
const cleanName = (s: string) => s
  .replace(/\(\s*(?:Non-?\s*)?Demat\s*\)/gi, '')
  .replace(/^[A-Z0-9]{1,10}-(?=[A-Za-z])/, '')
  .replace(/[\s-]+$/, '')
  .replace(/\s+/g, ' ')
  .trim()
  .slice(0, 80);

const TX_DAY = /^(\d{2}-[A-Za-z]{3}-\d{4})\b/;
const TX_NUMBER = /\(?-?(?:\d{1,3}(?:,\d{2,3})+|\d+)(?:\.\d+)?\)?/g;

/** A scheme block's units after each transaction, from the period's opening balance. */
function unitHistory(lines: readonly string[], start: string | null): UnitsFrom[] {
  const out: UnitsFrom[] = [];
  const opening = lines.map(l => /Opening\s+Unit\s+Balance\s*:?\s*([\d,]+(?:\.\d+)?)/i.exec(l)).find(Boolean);
  if (opening && start) out.push({ on: start, units: num(opening[1]) });
  for (const l of lines) {
    const d = TX_DAY.exec(l);
    if (!d) continue;
    const day = readDateText(d[1]);
    const nums = [...l.slice(d[0].length).matchAll(TX_NUMBER)].map(m => m[0]);
    // Amount, units, NAV and the balance after it; a stamp duty's row has only its amount.
    if (!day || nums.length < 4) continue;
    const last = nums[nums.length - 1];
    if (last.startsWith('(') || last.startsWith('-')) continue;
    out.push({ on: day, units: num(last) });
  }
  return out.slice(-80);
}

/** CAMS and KFintech: each scheme's closing lines. */
function schemeBlocks(text: string, end: string | null, start: string | null): CasItem[] {
  const lines = linesOf(text);
  // A scheme's line has "ISIN:" and its ISIN, or the ISIN starts the next line (a wrapped line).
  const starts: number[] = [];
  lines.forEach((l, i) => { if (/ISIN\s*:/i.test(l) && (/ISIN\s*:\s*IN[A-Z0-9]{9}\d/i.test(l) || /^IN[A-Z0-9]{9}\d\b/.test(lines[i + 1] ?? ''))) starts.push(i); });
  const out: CasItem[] = [];
  starts.forEach((at, n) => {
    const blockLines = lines.slice(at, n + 1 < starts.length ? starts[n + 1] : lines.length);
    const block = blockLines.join('\n');
    const isin = /ISIN\s*:\s*(IN[A-Z0-9]{9}\d)/i.exec(lines[at])?.[1] ?? /^(IN[A-Z0-9]{9}\d)\b/.exec(lines[at + 1] ?? '')?.[1] ?? null;
    const before = lines[at].split(/[-\s]*ISIN\s*:/i)[0];
    const name = cleanName(before || lines[at - 1] || '');
    const units = /Closing\s+Unit\s+Balance\s*:?\s*([\d,]+\.\d+|[\d,]+)/i.exec(block);
    const nav = /NAV\s+on\s+(\S+(?:\s\S+)?)\s*:\s*(?:INR|Rs\.?|₹)?\s*([\d,]+\.\d+)/i.exec(block);
    const cost = /Total\s+Cost\s+Value\s*:?\s*(?:INR|Rs\.?|₹)?\s*([\d,]+\.\d+)/i.exec(block);
    const value = /(?:Market\s+Value|Valuation)\s+on\s+(\S+(?:\s\S+)?)\s*:\s*(?:INR|Rs\.?|₹)?\s*([\d,]+\.\d+)/i.exec(block);
    if (!units || !name) return;
    const u = num(units[1]);
    const price = nav ? num(nav[2]) : 0;
    const worth = value ? num(value[2]) : Math.round(u * price * 100) / 100;
    if (u <= 0 || worth <= 0) return;
    const day = (value && readDateText(value[1])) ?? (nav && readDateText(nav[1])) ?? end;
    if (!day) return;
    const history = unitHistory(blockLines, start);
    out.push({
      isin, name, kind: kindOf(isin, name, 'soa'), held: 'soa', units: u, price: price || Math.round((worth / u) * 10000) / 10000, value: worth,
      ...(cost ? { cost: num(cost[1]) } : {}), asOf: day, ...(history.length ? { history } : {}),
    });
  });
  return out;
}

/** A row's numbers, leaving out dates, ISINs and numbers joined to letters or slashes (folios, codes). */
function rowNumbers(text: string): number[] {
  const clean = text.replace(new RegExp(DAY_TEXT.source, 'g'), ' ').replace(/\bIN[A-Z0-9]{9}\d\b/g, ' ');
  const out: number[] = [];
  for (const m of clean.matchAll(/(?<![\w/.\-])(\d{1,3}(?:,\d{2,3})+(?:\.\d+)?|\d+(?:\.\d+)?)(?![\w/\-%])/g)) out.push(num(m[1]));
  return out;
}

/** Of a row's numbers, the quantity, price and value: the latest value that is two earlier numbers' product. */
export function unitsPriceValue(nums: readonly number[]): { units: number; price: number; value: number } | null {
  for (let k = nums.length - 1; k >= 2; k--) {
    const v = nums[k];
    if (v <= 0) continue;
    for (let j = k - 1; j >= 1; j--) {
      for (let i = j - 1; i >= 0; i--) {
        const [u, p] = [nums[i], nums[j]];
        // Units are printed to 3 places and prices to 4 (or 2), the value to the paisa or the rupee.
        const tolerance = Math.max(0.51, p * 0.0006 + u * 0.0001 + 0.02, v * 0.0001);
        if (u > 0 && p > 0 && Math.abs(u * p - v) <= tolerance) {
          // The quantity is the first of the two as printed (No. of shares or units, then the price).
          return { units: nums[i], price: nums[j], value: v };
        }
      }
    }
  }
  return null;
}

/** NSDL, CDSL and a CAS's summary: a row per holding. */
function holdingRows(text: string, asOf: string): CasItem[] {
  const lines = linesOf(text);
  const out: CasItem[] = [];
  const seen = new Set<string>();
  let held: 'demat' | 'soa' = 'demat';
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (/Mutual\s+Fund\s+Folios|Statement\s+of\s+Account\s*\(SOA\)/i.test(l) && !ISIN.test(l)) held = 'soa';
    else if (/(?:NSDL|CDSL)\s+Demat\s+Account|Demat\s+Account\s+(?:Details|Holdings?)|Holding\s+Statement|DP\s*Id/i.test(l) && !ISIN.test(l)) held = 'demat';
    const m = ISIN.exec(l);
    if (!m) continue;
    // A row's numbers may wrap onto the next line or two.
    let row = l;
    let found = unitsPriceValue(rowNumbers(row.slice(m.index + m[0].length)));
    for (let k = 1; !found && k <= 2 && i + k < lines.length && !ISIN.test(lines[i + k]); k++) {
      row = `${row} ${lines[i + k]}`;
      found = unitsPriceValue(rowNumbers(row.slice(m.index + m[0].length)));
    }
    if (!found) continue;
    const isin = m[1];
    const key = `${isin}|${held}`;
    if (seen.has(key)) continue;
    seen.add(key);
    // The name: the words after the ISIN, before the row's last run of numbers (and folio numbers);
    // a code with digits in front of it (a UCC) and what follows a # (CDSL's "#EQUITY SHARES") left out.
    const words = l.slice(m.index + m[0].length).trim().split(/\s+/);
    let cut = words.length;
    while (cut > 0 && /^[\d,./]+$/.test(words[cut - 1])) cut--;
    const name = cleanName(words.slice(0, cut).join(' ').replace(/#.*$/, '').replace(/^[:-]+\s*/, '').replace(/^[A-Z]*\d[A-Z0-9]*\s+(?=[A-Za-z])/, '')) || isin;
    out.push({ isin, name, kind: kindOf(isin, name, held), held, units: found.units, price: found.price, value: found.value, asOf });
  }
  return out;
}

/** The first day of a CAS's period ("01-Apr-2026 To 30-Nov-2026"). */
function periodStart(text: string): string | null {
  const m = new RegExp(`(${DAY_TEXT.source})\\s+To\\s+(?:${DAY_TEXT.source})`, 'i').exec(text.slice(0, 4000));
  return m ? readDateText(m[1]) : null;
}

/** The statement's day: the end of its period, or the day it's "as on". */
function statementDay(text: string): string | null {
  const head = text.slice(0, 4000);
  const days: string[] = [];
  for (const m of head.matchAll(new RegExp(`(?:\\bTo\\b|as\\s+on|as\\s+of)\\s*:?\\s*(${DAY_TEXT.source})`, 'gi'))) {
    const d = readDateText(m[1]);
    if (d) days.push(d);
  }
  const month = /for\s+the\s+month\s+of\s+([A-Za-z]{3,9})[\s,-]+(\d{4})/i.exec(head);
  if (month) {
    const d = readDateText(`01 ${month[1]} ${month[2]}`);
    if (d) {
      const [y, mo] = d.split('-').map(Number);
      days.push(new Date(Date.UTC(y, mo, 0)).toISOString().slice(0, 10));
    }
  }
  return days.length ? days.sort()[days.length - 1] : null;
}

/** A Consolidated Account Statement's holdings, or null when the text isn't one or holds nothing. */
export function readCas(text: string): CasDocument | null {
  if (!isCas(text)) return null;
  const end = statementDay(text);
  const detailed = /Closing\s+Unit\s+Balance/i.test(text);
  const head = text.slice(0, 3000);
  const nsdl = head.search(/\bNSDL\b/), cdsl = head.search(/\bCDSL\b/);
  const source: CasDocument['source'] = detailed || (nsdl < 0 && cdsl < 0)
    ? 'CAMS and KFintech'
    : cdsl >= 0 && (nsdl < 0 || cdsl < nsdl) ? 'CDSL' : 'NSDL';
  const items = detailed ? schemeBlocks(text, end, periodStart(text)) : end ? holdingRows(text, end) : [];
  if (!items.length) return null;
  const asOf = items.map(x => x.asOf).sort()[items.length - 1];
  return { source, asOf, items };
}
