/**
 * Lenders' documents (from 1.15.0): a loan's statement or repayment
 * schedule, and the year's interest certificate, from HDFC Bank, SBI, ICICI
 * Bank and LIC Housing Finance (the owner's list; any other lender's read
 * the same way), from their public layouts until samples arrive.
 *
 * What they give the ledger: each EMI's principal and interest (evidence
 * for the EMIs waiting in Clearing: Loan Payments), what's still owed on a
 * day (the lender's balance), and a year's interest and principal (the
 * framework's yearly reconciliation: "reconcile yearly").
 *
 * A statement prints its rows one of two ways:
 *   - a schedule: each EMI with its principal and interest (and what's
 *     left after it), so one of a row's amounts is the sum of two others;
 *   - an account: interest charged to the loan, and payments into it, with
 *     a running balance; each payment pays the interest charged since the
 *     one before first, the rest principal.
 *
 * Pure, so scripts/check-documents.mjs runs it in Node.
 */
import { readDateText } from '../statementValues';
import { BANKS } from '../accounts';
import { linesOf, maskedLast4, readFields, rupees, type Label } from './read';

export interface LoanRow {
  date: string;
  /** What was paid: principal + interest. */
  emi: number;
  principal: number;
  interest: number;
  /** What was owed after it, when printed. */
  balance?: number;
}

export interface LenderDocument {
  kind: 'statement' | 'certificate';
  lender: string;
  /** The loan account number's last four digits. */
  last4: string | null;
  rows: LoanRow[];
  /** What's owed, and on what day (the statement's end, or the certificate's). */
  outstanding: number | null;
  outstandingOn: string | null;
  /** The yearly rate, in %, and the EMI, when printed. */
  rate: number | null;
  emi: number | null;
  /** A certificate's year (2025-26) and its totals. */
  year: string | null;
  interest: number | null;
  principal: number | null;
  /** The loan's kind as the ledger names it ('homeLoan'), from the lender's words; null when they don't say. */
  loanType: string | null;
}

/** The kind of loan, from the lender's words (a housing finance company's is a home loan). */
const KINDS: readonly [string, RegExp][] = [
  ['propertyLoan', /Loan\s*Against\s*Property|\bLAP\b|Mortgage\s*Loan/i],
  ['homeLoan', /Home\s*Loan|Housing\s*Loan|Housing\s*Finance|\bHFL\b/i],
  ['vehicleLoan', /(?:Vehicle|Car|Auto|Two[-\s]?Wheeler)\s*Loan/i],
  ['educationLoan', /Education\s*Loan/i],
  ['goldLoan', /Gold\s*Loan/i],
  ['investmentLoan', /Loan\s*Against\s*(?:Securities|Shares|Mutual\s*Funds?)/i],
  ['personalLoan', /Personal\s*Loan/i],
  ['consumerLoan', /Consumer\s*(?:Durable\s*)?Loan/i],
];
const loanTypeOf = (text: string): string | null => KINDS.find(([, re]) => re.test(text))?.[0] ?? null;

const LENDERS: readonly { lender: string; re: RegExp }[] = [
  { lender: 'LIC Housing Finance', re: /LIC\s*Housing\s*Finance|LIC\s*HFL/i },
  { lender: 'HDFC Bank', re: /\bHDFC\b/i },
  { lender: 'State Bank of India', re: /State\s*Bank\s*of\s*India|\bSBI\b/i },
  { lender: 'ICICI Bank', re: /\bICICI\b/i },
];

/** A lender's document: a loan's account and EMIs, principal or interest. */
export const isLenderDocument = (text: string): boolean =>
  /Loan\s*(?:Account|A\/c|Acc?t)?\s*(?:No\.?|Number|#)|Loan\s*No\b/i.test(text)
  && (/\bEMI\b|Instal+ment/i.test(text) || /Interest\s*Certificate/i.test(text))
  && /Principal|Interest/i.test(text);

/**
 * A lender's own paper, not a bank statement with a loan in its rows: its
 * first lines name the loan account and say what the paper is, and say
 * nothing of a savings or current account.
 */
export const isLenderPaper = (text: string): boolean => {
  const head = text.slice(0, 1500);
  return isLenderDocument(text)
    && /Loan\s*(?:Account|A\/c|Acc?t)?\s*(?:No\.?|Number|#)|Loan\s*No\b/i.test(head)
    && /Loan\s*(?:Account\s*)?Statement|Statement\s*of\s*(?:Loan\s*)?Account|Repayment\s*Schedule|Amorti[sz]ation\s*Schedule|Interest\s*Certificate|(?:Home|Housing|Vehicle|Car|Personal|Education|Gold)\s*Loan|Housing\s*Finance/i.test(head)
    && !/Savings|\bSB\s*A\/?c\b|Current\s*Account|Withdrawals?\b|Deposits?\b/i.test(head);
};

/** What's still owed, as printed: the last such line wins (a schedule's heading names the column too). */
const OUTSTANDING = /(?:Principal\s*Outstanding|Outstanding\s*Principal|Balance\s*Principal|Principal\s*O\/S|Outstanding\s*(?:Balance|Amount)|Closing\s*Balance)\b/i;
const A_DAY = /\d{1,2}[/\-.]\d{1,2}[/\-.]\d{2,4}|\d{1,2}[\s\-][A-Za-z]{3,9}[\s\-,]*\d{4}/;

function printedOutstanding(lines: readonly string[]): { amount: number; on: string | null } | null {
  let found: { amount: number; on: string | null } | null = null;
  for (const l of lines) {
    const m = OUTSTANDING.exec(l);
    if (!m) continue;
    const after = l.slice(m.index + m[0].length);
    const day = A_DAY.exec(after);
    const amount = /(\d{1,3}(?:,\d{2,3})+\.\d{2}|\d+\.\d{2})/.exec(after.replace(new RegExp(A_DAY.source, 'g'), ' '));
    if (amount) found = { amount: Number(amount[1].replace(/,/g, '')), on: day ? readDateText(day[0]) : null };
  }
  return found;
}

const LABELS: readonly Label[] = [
  { key: 'rate', re: /(?:Rate\s*of\s*Interest|Interest\s*Rate|ROI)\b/i },
  { key: 'emi', re: /\bEMI\s*(?:Amount)?\b(?!\s*(?:Date|Due|No))/i },
  { key: 'interest', re: /(?:Interest\s*(?:Amount\s*)?(?:Paid|Component|Repaid|Charged)|Total\s*Interest)\b/i },
  { key: 'principal', re: /(?:Principal\s*(?:Amount\s*)?(?:Paid|Repaid|Component|Recovered)|Total\s*Principal)\b/i },
];

/** A loan account number's last four digits: masked, or the end of a long number. */
function loanLast4(text: string): string | null {
  const line = /Loan\s*(?:Account|A\/c|Acc?t)?\s*(?:No\.?|Number|#)\s*[:.-]?\s*([A-Z0-9Xx* -]{6,30})/i.exec(text)?.[1] ?? '';
  const digits = /(\d{4})(?!.*\d)/.exec(line.replace(/\s+/g, ''))?.[1];
  return digits ?? maskedLast4(text);
}

/** The financial year a certificate is for: "2025-26", from "FY 2025-26", "Financial Year 2025-2026" or its period. */
function yearOf(text: string): string | null {
  const m = /(?:F\.?\s*Y\.?|Financial\s*Year|Year)\s*[:-]?\s*(20\d{2})\s*[-–/]\s*(?:20)?(\d{2})\b/i.exec(text);
  if (m) return `${m[1]}-${m[2]}`;
  const p = /0?1[/\-.]0?4[/\-.](20\d{2})\s*(?:to|-|–)\s*31[/\-.]0?3[/\-.](20\d{2})/i.exec(text) ?? /01\s*Apr\w*\s*(20\d{2})\s*(?:to|-|–)\s*31\s*Mar\w*\s*(20\d{2})/i.exec(text);
  return p ? `${p[1]}-${p[2].slice(2)}` : null;
}

const DATE_AT_START = /^(\d{1,2}[/\-.]\d{1,2}[/\-.]\d{2,4}|\d{1,2}[\s\-][A-Za-z]{3,9}[\s\-,]*\d{2,4})\b/;
const AMOUNTS = /(\d{1,3}(?:,\d{2,3})+\.\d{2}|\d+\.\d{2})(\s*(?:Cr|CR|Dr|DR))?/g;

const cents = (s: string) => Math.round(Number(s.replace(/,/g, '')) * 100);

/** A row's amounts, in paise, in order. */
function amountsIn(text: string): number[] {
  const out: number[] = [];
  for (const m of text.matchAll(AMOUNTS)) out.push(cents(m[1]));
  return out;
}

/** Whether principal comes before interest in the table's heading (most schedules: yes). */
function principalFirst(lines: readonly string[]): boolean {
  for (const l of lines) {
    const p = l.search(/Principal/i), i = l.search(/Interest/i);
    if (p >= 0 && i >= 0 && !/Rate\s*of\s*Interest|Certificate/i.test(l)) return p < i;
  }
  return true;
}

/** Schedule rows: a day, and amounts of which one is the sum of the next two (EMI = principal + interest). */
function scheduleRows(lines: readonly string[]): LoanRow[] {
  const pFirst = principalFirst(lines);
  const rows: LoanRow[] = [];
  for (const line of lines) {
    const d = DATE_AT_START.exec(line);
    if (!d) continue;
    const date = readDateText(d[1]);
    if (!date) continue;
    const a = amountsIn(line.slice(d[0].length));
    for (let k = 0; k + 2 < a.length; k++) {
      if (a[k] <= 0 || Math.abs(a[k] - a[k + 1] - a[k + 2]) > 100) continue;
      const [principal, interest] = pFirst ? [a[k + 1], a[k + 2]] : [a[k + 2], a[k + 1]];
      rows.push({
        date, emi: a[k] / 100, principal: principal / 100, interest: interest / 100,
        ...(k + 3 < a.length ? { balance: a[k + 3] / 100 } : {}),
      });
      break;
    }
  }
  return rows;
}

/** Account rows: interest charged and payments in, each payment paying the interest charged since the one before first. */
function accountRows(lines: readonly string[]): LoanRow[] {
  const rows: LoanRow[] = [];
  let charged = 0;
  for (const line of lines) {
    const d = DATE_AT_START.exec(line);
    if (!d) continue;
    const date = readDateText(d[1]);
    if (!date) continue;
    const rest = line.slice(d[0].length);
    const a = amountsIn(rest);
    if (!a.length) continue;
    // The row's own amount is the first; a running balance follows it.
    const amount = a[0];
    const balance = a.length > 1 ? a[a.length - 1] : undefined;
    if (/INTEREST|INT\.?\s*(?:DEBIT|APPLIED|CHARGED)|\bINT\b/i.test(rest) && !/PAYMENT|EMI|INSTAL|REPAY|RECEIVED|BY\s*TRANSFER|NACH|ECS|SI\b/i.test(rest)) {
      charged += amount;
      continue;
    }
    if (/EMI|INSTAL+MENT|REPAY|PAYMENT|RECEIVED|BY\s*(?:TRANSFER|CLEARING|CASH)|NACH|ECS|STANDING|\bSI\b|PRE[-\s]?PAY|PART\s*PAY/i.test(rest)) {
      const interest = Math.min(amount, charged);
      charged -= interest;
      rows.push({ date, emi: amount / 100, principal: (amount - interest) / 100, interest: interest / 100, ...(balance !== undefined ? { balance: balance / 100 } : {}) });
    }
  }
  return rows;
}

/** A lender's statement or interest certificate, or null when the text isn't one. */
export function readLenderDocument(text: string): LenderDocument | null {
  if (!isLenderDocument(text)) return null;
  const lender = LENDERS.find(l => l.re.test(text))?.lender
    ?? BANKS.find(b => text.toLowerCase().includes(b.toLowerCase()))
    ?? /([A-Z][A-Za-z&.]+(?:\s+[A-Z][A-Za-z&.]+){0,3}\s+(?:Finance|Housing|Bank)(?:\s+(?:Ltd|Limited))?)/.exec(text)?.[1]
    ?? 'Lender';
  const lines = linesOf(text);
  const fields = readFields(lines, LABELS);
  const certificate = /Interest\s*Certificate/i.test(text);
  const schedule = scheduleRows(lines);
  const rows = certificate ? [] : schedule.length ? schedule : accountRows(lines);
  const amount = (key: string) => {
    const v = fields.get(key);
    return v && Number.isFinite(v.amount) ? Math.abs(v.amount) : null;
  };
  const rateText = /(?:Rate\s*of\s*Interest|Interest\s*Rate|ROI)\s*[:(]?\s*(?:p\.?\s*a\.?\s*\)?)?\s*[:-]?\s*(\d{1,2}(?:\.\d{1,3})?)\s*%/i.exec(text);
  const last = rows[rows.length - 1];
  const printed = printedOutstanding(lines);
  const outstanding = printed?.amount ?? (last?.balance !== undefined ? Math.abs(last.balance) : null);
  const year = yearOf(text);
  const yearEnd = year ? `${Number(year.slice(0, 4)) + 1}-03-31` : null;
  if (!rows.length && !certificate && outstanding === null) return null;
  return {
    kind: certificate ? 'certificate' : 'statement',
    lender,
    last4: loanLast4(text),
    rows,
    outstanding: outstanding !== null ? rupees(outstanding) : null,
    // The day it's owed on: the one printed with it, else the last row's (a certificate's: its year's end).
    outstandingOn: outstanding === null ? null : printed?.on ?? (certificate ? yearEnd : last?.date ?? null),
    rate: rateText ? Number(rateText[1]) : null,
    emi: amount('emi'),
    year: certificate ? year : null,
    interest: certificate ? amount('interest') : null,
    principal: certificate ? amount('principal') : null,
    loanType: loanTypeOf(text),
  };
}
