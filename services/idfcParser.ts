// ═══════════════════════════════════════════════════════════════
// STATEMENT PDF PARSER - RULE-BASED (NO AI)
// IDFC FIRST here; Kotak, Saraswat, Union Bank and SBI through
// bankPdfLayouts.ts; anything else through the generic fallback.
// Fast, accurate, deterministic parsing with balance validation
// ═══════════════════════════════════════════════════════════════

import { log } from '../utils/log';
import { categorizeNarration, cleanNarration } from './categorize';
import { detectBank, parseBankStatement, type BankRow } from './bankPdfLayouts';
import { headerLast4 } from './accounts';
import { monthNumber, plainAmount, rowDay } from './statementValues';
import { ImportProblem } from './importErrors';
import { readCardStatement, cardRowField, type CardStatement } from './documents/cardStatement';
import { isLenderPaper, readLenderDocument } from './documents/lenderStatement';
import { readCas } from './documents/casStatement';
import { readAis } from './documents/aisStatement';
import type { OtherDocument } from './documents/changes';
import { categoryOfField } from './ledger/legacy';

type TransactionNature = 
    | 'CONSUMPTION'
    | 'TRANSFER'
    | 'CASH_OUT'
    | 'INVESTMENT_INFLOW'
    | 'INVESTMENT_OUTFLOW'
    | 'INVESTMENT_RETURN'
    | 'PASSIVE_INCOME'
    | 'SALARY'
    | 'UNCATEGORIZED';

type IncomeSource = 
    | 'Salary'
    | 'Choice'
    | 'Interest'
    | 'Dividends'
    | 'Freelance'
    | 'Rental'
    | 'MF_Redemption'
    | 'Refund'
    | 'Transfer'
    | 'Other';

interface RawTransaction {
    date: string;
    /** The field the reader knows it books to (from 1.15.0: card payments, fees and interest). */
    field?: string;
    merchant: string;
    amount: number;
    type: "INCOME" | "EXPENSE";
    mode?: string;
    nature?: TransactionNature;
    category?: string;
    incomeSource?: IncomeSource;
    note?: string;
    balance?: number;
    isDuplicate?: boolean;
    duplicateOf?: string;
}

interface StatementHeader {
    bankName?: string;
    /** A credit card's statement (from 1.15.0): bankName is its issuer, accountLast4 the card's. */
    kind?: 'card';
    accountNumber?: string;
    /** The account number's last four digits (services/accounts.ts), when printed. */
    accountLast4?: string | null;
    statementPeriod?: { from: string; to: string };
    openingBalance: number;
    closingBalance: number;
    /** Whether the statement gave these figures (0 is also a real balance). */
    openingKnown?: boolean;
    closingKnown?: boolean;
    totalDebit: number;
    totalCredit: number;
}

export interface ParsedStatement {
    header: StatementHeader;
    transactions: RawTransaction[];
    validationPassed: boolean;
    errors: string[];
}

// ═══════════════════════════════════════════════════════════════
// PDF TEXT EXTRACTION
// ═══════════════════════════════════════════════════════════════

interface PdfItem { text: string; x: number; y: number; w: number }

/**
 * The PDF is locked with a password (common for statements sent by email).
 * `wrong` when a password was given and didn't open it.
 */
export class StatementLockedError extends Error {
    constructor(readonly wrong: boolean) {
        super(wrong ? "That password didn't open the PDF." : 'This PDF is locked with a password.');
        this.name = 'StatementLockedError';
    }
}

/**
 * A PDF from a bank with no layout here (from 1.11.0): Import sets it up as
 * your own bank from its positioned text (services/pdfGrid.ts), or, when it
 * has no table to set up, falls back to the generic line reader.
 */
export class UnknownPdfError extends Error {
    constructor(
        readonly pages: PdfItem[][],
        readonly text: string,
        /** The generic line reader's result, or null when it finds no rows. */
        readonly generic: () => ParsedStatement | null,
    ) {
        super("This PDF is from a bank Wall·ette can't read yet.");
        this.name = 'UnknownPdfError';
    }
}

/**
 * A document that isn't a statement of entries (from 1.15.0): a lender's
 * statement or interest certificate, a CAS or the AIS. Import shows what
 * it gives the books instead of rows to add.
 */
export class OtherDocumentFound extends Error {
    constructor(readonly document: OtherDocument) {
        super('This is a document, not a statement of entries.');
        this.name = 'OtherDocumentFound';
    }
}

/** IDFC FIRST's own statements: its IFSC or its name. */
const IDFC_TEXT = /\bIDFB0[A-Z0-9]{6}\b|IDFC\s*FIRST/i;

/** A PDF's text, and each page's pieces with where they sit. */
export const readPdfPages = (base64Data: string, password?: string) => extractFromPDF(base64Data, password);

async function extractFromPDF(base64Data: string, password?: string): Promise<{ text: string; pages: PdfItem[][] }> {
    // Worker is bundled by Vite (?url emits it as a local asset) instead of
    // being fetched from unpkg at runtime — works offline and on native
    // Android, and removes the CDN supply-chain dependency (audit Phase 3.4).
    // The legacy build ships polyfills (Uint8Array.toHex, Promise.try and
    // others), so PDF import also works on Android WebView < 140 and iOS < 18.2.
    const [pdfjsLib, worker] = await Promise.all([
        import('pdfjs-dist/legacy/build/pdf.mjs'),
        import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url')
    ]);
    pdfjsLib.GlobalWorkerOptions.workerSrc = worker.default;

    const binaryString = atob(base64Data);
    const bytes = new Uint8Array(binaryString.length);
    for (let i = 0; i < binaryString.length; i++) {
        bytes[i] = binaryString.charCodeAt(i);
    }

    let pdf;
    try {
        pdf = await pdfjsLib.getDocument({ data: bytes, password }).promise;
    } catch (err: any) {
        // pdf.js: PasswordException, code 1 = needs one, 2 = wrong one.
        if (err?.name === 'PasswordException') throw new StatementLockedError(err.code === 2);
        throw err;
    }
    let fullText = '';
    const pages: PdfItem[][] = [];
    try {
        // Every page asked for at once: pdf.js's worker reads them one after
        // another without waiting for this side in between (a quarter faster
        // on a 40-page statement, with the CPU slowed like a phone's).
        const contents = await Promise.all(
            Array.from({ length: pdf.numPages }, (_, i) => pdf.getPage(i + 1).then(page => page.getTextContent())),
        );
        for (const textContent of contents) {
            // Positioned items — the column-aware table parser needs x/y/width.
            const items: PdfItem[] = (textContent.items as any[])
                .filter((it: any) => typeof it.str === 'string' && it.str.trim().length > 0)
                .map((it: any) => ({
                    text: it.str.trim(),
                    x: it.transform[4],
                    y: it.transform[5],
                    w: it.width || 0,
                }));
            pages.push(items);

            // Legacy flat text (header regexes + generic fallback parser).
            const sorted = [...items].sort((a, b) => {
                if (Math.abs(a.y - b.y) > 5) return b.y - a.y; // Top to bottom
                return a.x - b.x; // Left to right
            });
            let currentY = sorted[0]?.y;
            let line = '';
            for (const item of sorted) {
                if (Math.abs(item.y - currentY) > 5) {
                    fullText += line + '\n';
                    line = item.text;
                    currentY = item.y;
                } else {
                    line += (line ? ' ' : '') + item.text;
                }
            }
            fullText += line + '\n';
        }
    } finally {
        // Ends the document and its worker: until 1.13.0 every PDF import
        // left a worker running, holding the file in memory.
        void pdf.destroy();
    }

    return { text: fullText, pages };
}

// ═══════════════════════════════════════════════════════════════
// COLUMN-AWARE TABLE PARSER (primary PDF path)
// IDFC PDFs wrap each description onto a second line and only the
// x-position distinguishes Debit from Credit — line-based splitting
// cannot parse them. This rebuilds the table from item coordinates:
// column boundaries come from the header row ("Debit"/"Credit"/
// "Balance" midpoints), wrapped description lines are re-attached to
// their row, and INCOME/EXPENSE is verified against the running
// balance column. Validated row-for-row against the bank's own Excel
// exports of the same statements.
// ═══════════════════════════════════════════════════════════════

const DATE_TOKEN = /^(\d{1,2})-([A-Za-z]{3})-(\d{4})$/;
const AMT_TOKEN = /^-?[\d,]+\.\d{2}$/;
// Characters per line in IDFC's Particulars column; longer narrations wrap.
const NARRATION_WIDTH = 30;

interface TableRow { date: string; desc: string; deb: number | null; cre: number | null; bal: number | null; lastLine: string }
interface TableResult {
    rows: TableRow[];
    summary: { opening: number; totDeb: number; totCre: number; closing: number } | null;
}

function parseIDFCTable(pages: PdfItem[][]): TableResult {
    const rows: TableRow[] = [];
    let summary: TableResult['summary'] = null;
    let bounds: { chqD: number; dc: number; cb: number; partX: number } | null = null;
    // Set at IDFC's closing line, "------- End of the statement -------".
    let tableEnded = false;

    for (const items of pages) {
        // Bucket into visual lines (~4pt tolerance); pdf.js y grows upward,
        // so larger y = higher on the page.
        const buckets = new Map<number, PdfItem[]>();
        for (const it of items) {
            const key = Math.round(it.y / 4);
            const b = buckets.get(key);
            if (b) b.push(it); else buckets.set(key, [it]);
        }
        const keys = [...buckets.keys()].sort((a, b) => b - a);
        const lines = keys.map(k => buckets.get(k)!.sort((a, b) => a.x - b.x));

        for (let i = 0; i < lines.length; i++) {
            const ln = lines[i];
            const texts = ln.map(it => it.text);

            // Summary block: label line, values on the NEXT line. Match the
            // joined line: pdf.js 5.x returns 'Opening Balance' as ONE item, so
            // testing for separate 'Opening' and 'Balance' items never matched.
            const joined = texts.join(' ');
            if (!summary && /Opening\s*Balance/i.test(joined) && /Total\s*Debit/i.test(joined)) {
                const next = lines[i + 1];
                const nums = next ? next.filter(it => AMT_TOKEN.test(it.text)).map(it => plainAmount(it.text)) : [];
                if (nums.length === 4) {
                    summary = { opening: nums[0], totDeb: nums[1], totCre: nums[2], closing: nums[3] };
                }
                continue;
            }

            // Header row → derive column boundaries from label midpoints.
            if (texts.includes('Particulars') && texts.includes('Debit') && texts.includes('Credit')) {
                const cx: Record<string, number> = {};
                for (const it of ln) {
                    if (['Debit', 'Credit', 'Balance', 'Particulars', 'Cheque'].includes(it.text)) {
                        cx[it.text] = it.x + it.w / 2;
                    }
                }
                if (cx.Debit !== undefined && cx.Credit !== undefined && cx.Balance !== undefined) {
                    bounds = {
                        dc: (cx.Debit + cx.Credit) / 2,
                        cb: (cx.Credit + cx.Balance) / 2,
                        chqD: ((cx.Cheque ?? cx.Debit - 70) + cx.Debit) / 2,
                        partX: (cx.Particulars ?? 200) - 60,
                    };
                }
                continue;
            }
            if (!bounds) continue;

            // The closing line sits in the Particulars column, so it used to be
            // glued onto the last row's narration, which then no longer
            // matched the Excel export's (audit L3). No rows follow it.
            if (/end\s+of\s+(the\s+)?statement/i.test(joined)) {
                tableEnded = true;
                continue;
            }
            if (tableEnded) continue;

            const m = DATE_TOKEN.exec(texts[0]);
            const month = m ? monthNumber(m[2]) : undefined;
            if (m && month) {
                // An impossible day (31-Feb) stays as printed, so Import
                // counts the row as unreadable (statementValues.ts rowDay).
                const date = rowDay(+m[3], month, +m[1]) ?? texts[0];
                let deb: number | null = null, cre: number | null = null, bal: number | null = null;
                const desc: string[] = [];
                for (let j = 1; j < ln.length; j++) {
                    const it = ln[j];
                    const center = it.x + it.w / 2;
                    if (DATE_TOKEN.test(it.text) && center < bounds.partX) continue; // value-date column
                    if (AMT_TOKEN.test(it.text) && center > bounds.chqD) {
                        const v = plainAmount(it.text);
                        if (center < bounds.dc) deb = v;
                        else if (center < bounds.cb) cre = v;
                        else bal = v;
                    } else {
                        desc.push(it.text);
                    }
                }
                const first = desc.join(' ');
                rows.push({ date, desc: first, deb, cre, bal, lastLine: first });
            } else if (
                rows.length > 0 &&
                ln.every(it => it.x >= bounds!.partX - 25 && it.x < bounds!.chqD)
            ) {
                // Wrapped description line — glue back onto the open row.
                // A line shorter than NARRATION_WIDTH, or a full one that
                // contains a space, broke at a space the PDF doesn't draw;
                // a full line with no space was cut mid-word. Without the
                // space, 'Jio Prep' read as 'JioPrep' and missed its category.
                const open = rows[rows.length - 1];
                const line = texts.join('');
                const brokeAtSpace = open.lastLine.length < NARRATION_WIDTH || open.lastLine.includes(' ');
                open.desc += (brokeAtSpace && open.desc ? ' ' : '') + line;
                open.lastLine = line;
            }
            // Anything else (footers, page numbers, in-table "Opening Balance"
            // marker) falls through harmlessly.
        }
    }

    return { rows, summary };
}

function tableToTransactions(table: TableResult): RawTransaction[] {
    const out: RawTransaction[] = [];
    let prev: number | null = table.summary ? table.summary.opening : null;

    for (const r of table.rows) {
        const amount = r.deb ?? r.cre;
        if (amount === null || amount <= 0) {
            if (r.bal !== null) prev = r.bal;
            continue;
        }
        // Column position decides the type; the running balance verifies it.
        let type: 'INCOME' | 'EXPENSE' = r.deb !== null ? 'EXPENSE' : 'INCOME';
        if (prev !== null && r.bal !== null) {
            const delta = r.bal - prev;
            if (Math.abs(Math.abs(delta) - amount) <= 0.01) {
                type = delta > 0 ? 'INCOME' : 'EXPENSE';
            }
        }
        if (r.bal !== null) prev = r.bal;

        const c = classifyTransaction(r.desc, type === 'INCOME');
        out.push({
            date: r.date,
            // Full narration, same as the Excel path — keeps dedup and
            // merchant grouping identical across both import formats.
            merchant: r.desc.substring(0, 100) || c.merchant,
            amount,
            type,
            nature: c.nature,
            category: categorizeNarration(cleanNarration(r.desc), type === 'INCOME' ? 'income' : 'expense'),
            incomeSource: c.incomeSource,
            balance: r.bal ?? undefined,
            note: r.desc,
        });
    }
    return out;
}

/** Rows from bankPdfLayouts.ts, categorised the same way as IDFC's. */
function bankRowsToTransactions(rows: BankRow[]): RawTransaction[] {
    return rows.map(r => {
        const income = r.type === 'INCOME';
        const c = classifyTransaction(r.narration, income);
        return {
            date: r.date,
            merchant: r.narration.substring(0, 100) || c.merchant,
            amount: r.amount,
            type: r.type,
            nature: c.nature,
            category: categorizeNarration(cleanNarration(r.narration), income ? 'income' : 'expense'),
            incomeSource: c.incomeSource,
            balance: r.balance,
            note: r.narration,
        };
    });
}

// ═══════════════════════════════════════════════════════════════
// IDFC-SPECIFIC PATTERNS
// ═══════════════════════════════════════════════════════════════

// IDFC transaction line patterns:
// Date | Description | Chq/Ref No | Value Date | Withdrawal | Deposit | Balance
// 01 Jan 24 | UPI-MERCHANT NAME | 123456789 | 01 Jan 24 | 1,234.56 | | 10,234.56

const PATTERNS = {
    // Date: DD MMM YY or DD-MMM-YY or DD/MM/YY
    date: /(\d{1,2}[\s\-\/](Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[\s\-\/]\d{2,4})/i,
    
    // Amount: handles Indian format with commas (1,23,456.78)
    amount: /(\d{1,3}(?:,\d{2,3})*(?:\.\d{2})?)/,
    
    // Account number
    accountNum: /Account\s*No[:\s]+(\d+)/i,
    
    // Statement period — named-month or ISO ("2026-06-01 TO 2026-06-11")
    period: /(?:Statement\s*Period|From)[:\s]+(\d{1,2}[\s\-\/]\w{3}[\s\-\/]\d{2,4})\s*(?:to|To|-)\s*(\d{1,2}[\s\-\/]\w{3}[\s\-\/]\d{2,4})/i,
    periodIso: /(?:Statement\s*Period)[:\s]+(\d{4}-\d{2}-\d{2})\s*(?:to|TO)\s*(\d{4}-\d{2}-\d{2})/i,
    
    // Opening balance
    openingBalance: /Opening\s*Balance[:\s]+([\d,]+\.?\d*)/i,
    
    // Closing balance
    closingBalance: /Closing\s*Balance[:\s]+([\d,]+\.?\d*)/i,
    
    // Total debit/credit
    totalDebit: /Total\s*(?:Debit|Withdrawals?)[:\s]+([\d,]+\.?\d*)/i,
    totalCredit: /Total\s*(?:Credit|Deposits?)[:\s]+([\d,]+\.?\d*)/i,

    // IDFC summary block: four labels on one line, their values on the next.
    summaryBlock: /Opening\s*Balance\s+Total\s*Debit\s+Total\s*Credit\s+Closing\s*Balance\s+([\d,]+\.\d{2})\s+([\d,]+\.\d{2})\s+([\d,]+\.\d{2})\s+([\d,]+\.\d{2})/i,
};

// ═══════════════════════════════════════════════════════════════
// MERCHANT & CATEGORY CLASSIFICATION
// ═══════════════════════════════════════════════════════════════

const CATEGORY_RULES = {
    // UPI patterns
    UPI: {
        pattern: /UPI[\/\-\s]+(.*?)(?:\s*REF|$)/i,
        category: 'CONSUMPTION',
        extractMerchant: (desc: string) => {
            const match = desc.match(/UPI[\/\-\s]+(.*?)(?:\s*REF|$)/i);
            return match ? match[1].trim() : 'UPI Payment';
        }
    },
    
    // Salary
    SALARY: {
        pattern: /salary|payroll|wages/i,
        category: 'SALARY',
        type: 'INCOME' as const,
        incomeSource: 'Salary' as const
    },
    
    // Interest
    INTEREST: {
        pattern: /int\.?\s*(?:paid|cr)|interest\s*(?:credit|paid)/i,
        category: 'PASSIVE_INCOME',
        type: 'INCOME' as const,
        incomeSource: 'Interest' as const
    },
    
    // ATM
    ATM: {
        pattern: /ATM\s*WDL|ATM\s*WD|CASH\s*WITHDRAWAL/i,
        category: 'CASH_OUT'
    },
    
    // Transfer
    TRANSFER: {
        pattern: /NEFT|IMPS|RTGS|TRANSFER|TRF/i,
        category: 'TRANSFER'
    },
    
    // Investment
    INVESTMENT: {
        pattern: /MUTUAL\s*FUND|MF|SIP|STOCK|EQUITY|DEMAT/i,
        category: 'INVESTMENT_OUTFLOW',
        categoryIn: 'INVESTMENT_INFLOW'
    },
    
    // Bill payments
    BILLS: {
        pattern: /ELECTRICITY|WATER|GAS|MOBILE|RECHARGE|BROADBAND|DTH/i,
        category: 'CONSUMPTION'
    },
    
    // Refund
    REFUND: {
        pattern: /REFUND|REVERSAL|CHARGEBACK/i,
        type: 'INCOME' as const,
        incomeSource: 'Refund' as const
    }
};

function classifyTransaction(description: string, isCredit: boolean): {
    merchant: string;
    nature: TransactionNature;
    type: 'INCOME' | 'EXPENSE';
    incomeSource?: IncomeSource;
} {
    // Check each rule
    for (const rule of Object.values(CATEGORY_RULES)) {
        if (rule.pattern.test(description)) {
            // Extract merchant - use extractMerchant if available, otherwise use default logic
            const merchant = ('extractMerchant' in rule && typeof rule.extractMerchant === 'function')
                ? rule.extractMerchant(description)
                : description.split(/REF|CHQ|TXNID/i)[0].trim();
            
            // Get nature/category
            const nature = (isCredit && 'categoryIn' in rule && rule.categoryIn) 
                ? rule.categoryIn as TransactionNature
                : ('category' in rule ? rule.category as TransactionNature : 'UNCATEGORIZED');
            
            return {
                merchant: merchant || description.substring(0, 50),
                nature: nature || 'UNCATEGORIZED',
                type: ('type' in rule ? rule.type : (isCredit ? 'INCOME' : 'EXPENSE')) as 'INCOME' | 'EXPENSE',
                incomeSource: 'incomeSource' in rule ? rule.incomeSource : undefined
            };
        }
    }
    
    // Default classification
    return {
        merchant: description.substring(0, 50),
        nature: 'UNCATEGORIZED',
        type: isCredit ? 'INCOME' : 'EXPENSE'
    };
}

// ═══════════════════════════════════════════════════════════════
// DATES IN THE TEXT (amounts: statementValues.ts plainAmount)
// ═══════════════════════════════════════════════════════════════

/**
 * A day as a PDF's text prints it ("01 Oct 26", "01-Oct-2026", found inside
 * the text given) as YYYY-MM-DD, through the month names and day rules every
 * reader shares (statementValues.ts). Text that isn't a day comes back as it
 * is, so Import counts its row as unreadable rather than losing it.
 */
function parseDate(dateStr: string): string {
    const m = dateStr.match(/(\d{1,2})[\s\-\/](\w{3})[\s\-\/](\d{2,4})/i);
    const month = m ? monthNumber(m[2]) : undefined;
    return (m && month && rowDay(+m[3], month, +m[1])) || dateStr;
}

// ═══════════════════════════════════════════════════════════════
// TRANSACTION TABLE PARSER
// ═══════════════════════════════════════════════════════════════

function parseTransactionLines(text: string): RawTransaction[] {
    const transactions: RawTransaction[] = [];
    const lines = text.split('\n');
    
    // IDFC format: Date | Description | Chq/Ref | Value Date | Withdrawal/Debit | Deposit/Credit | Balance
    // First, find the header line to identify column positions
    let headerFound = false;
    let debitColIndex = -1;
    let creditColIndex = -1;
    
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i].trim();

        // Look for header row with column names
        if (/debit|withdrawal/i.test(line) && /credit|deposit/i.test(line)) {
            // Split by multiple spaces to identify columns
            const headerParts = line.split(/\s{2,}|\t+/);

            // Find column indices
            for (let j = 0; j < headerParts.length; j++) {
                const col = headerParts[j].toLowerCase();
                if (/debit|withdrawal/i.test(col)) {
                    debitColIndex = j;
                }
                if (/credit|deposit/i.test(col)) {
                    creditColIndex = j;
                }
            }

            headerFound = true;
            break;
        }
    }

    if (!headerFound) {
        log.warn('IDFC PDF: no table header found, using default column positions');
        debitColIndex = -3;  // 3rd from end
        creditColIndex = -2; // 2nd from end
    }

    for (let i = 0; i < lines.length; i++) {
        const line = lines[i].trim();
        
        // Skip empty lines and headers
        if (!line || /^(Date|Transaction|S\.?No|Chq|Debit|Credit|Balance|Withdrawal|Deposit)/i.test(line)) continue;
        
        // Match transaction line - starts with date
        const dateMatch = line.match(/^(\d{1,2}[\s\-\/]\w{3}[\s\-\/]\d{2,4})/i);
        if (!dateMatch) continue;
        
        try {
            // Split by multiple spaces or tabs
            const parts = line.split(/\s{2,}|\t+/).filter(p => p.trim());
            
            if (parts.length < 4) continue; // Need at least date, desc, and amounts
            
            const date = parseDate(parts[0]);
            const description = parts[1] || 'Unknown';
            
            // Extract amounts using detected column indices
            let withdrawal = 0;
            let deposit = 0;
            let balance = 0;
            
            if (debitColIndex >= 0 && creditColIndex >= 0) {
                // Use absolute indices
                withdrawal = plainAmount(parts[debitColIndex] || '0');
                deposit = plainAmount(parts[creditColIndex] || '0');
                balance = plainAmount(parts[parts.length - 1] || '0'); // Balance is usually last
            } else {
                // Use relative indices (from end)
                withdrawal = plainAmount(parts[parts.length + debitColIndex] || '0');
                deposit = plainAmount(parts[parts.length + creditColIndex] || '0');
                balance = plainAmount(parts[parts.length - 1] || '0');
            }
            
            const amount = withdrawal > 0 ? withdrawal : deposit;
            const isCredit = deposit > 0 && withdrawal === 0;
            
            if (amount === 0) continue;
            
            const classification = classifyTransaction(description, isCredit);

            transactions.push({
                date,
                merchant: classification.merchant,
                amount,
                type: classification.type,
                nature: classification.nature,
                category: categorizeNarration(cleanNarration(description), classification.type === 'INCOME' ? 'income' : 'expense'),
                incomeSource: classification.incomeSource,
                balance,
                note: description
            });
        } catch (error) {
            // Do not log line content — statement lines contain PII.
            log.warn('IDFC PDF: failed to parse a statement line');
        }
    }

    return transactions;
}

// ═══════════════════════════════════════════════════════════════
// HEADER EXTRACTION
// ═══════════════════════════════════════════════════════════════

function extractHeader(text: string): StatementHeader {
    const header: StatementHeader = {
        openingBalance: 0,
        closingBalance: 0,
        totalDebit: 0,
        totalCredit: 0
    };
    
    // Extract account number (never logged — PII)
    const accMatch = text.match(PATTERNS.accountNum);
    if (accMatch) {
        header.accountNumber = accMatch[1];
    }

    // Extract period (named-month first, ISO format second)
    const periodMatch = text.match(PATTERNS.period);
    if (periodMatch) {
        header.statementPeriod = {
            from: parseDate(periodMatch[1]),
            to: parseDate(periodMatch[2])
        };
    } else {
        const iso = text.match(PATTERNS.periodIso);
        if (iso) header.statementPeriod = { from: iso[1], to: iso[2] };
    }

    // Extract balances
    const openingMatch = text.match(PATTERNS.openingBalance);
    if (openingMatch) {
        header.openingBalance = plainAmount(openingMatch[1]);
        header.openingKnown = true;
    }

    const closingMatch = text.match(PATTERNS.closingBalance);
    if (closingMatch) {
        header.closingBalance = plainAmount(closingMatch[1]);
        header.closingKnown = true;
    }

    // Extract totals
    const debitMatch = text.match(PATTERNS.totalDebit);
    if (debitMatch) {
        header.totalDebit = plainAmount(debitMatch[1]);
    }

    const creditMatch = text.match(PATTERNS.totalCredit);
    if (creditMatch) {
        header.totalCredit = plainAmount(creditMatch[1]);
    }

    // The single-label patterns above misread IDFC's layout in flat text:
    // 'Closing Balance' is followed by the OPENING figure, and both totals
    // by other labels. When the whole summary block is present, it wins.
    const block = text.match(PATTERNS.summaryBlock);
    if (block) {
        header.openingBalance = plainAmount(block[1]);
        header.totalDebit = plainAmount(block[2]);
        header.totalCredit = plainAmount(block[3]);
        header.closingBalance = plainAmount(block[4]);
        header.openingKnown = header.closingKnown = true;
    }

    header.bankName = 'IDFC FIRST Bank';
    
    return header;
}

// ═══════════════════════════════════════════════════════════════
// BALANCE VALIDATION
// ═══════════════════════════════════════════════════════════════

function validateBalances(header: StatementHeader, transactions: RawTransaction[]): {
    passed: boolean;
    errors: string[];
} {
    const errors: string[] = [];
    
    // Validate running balance
    let runningBalance = header.openingBalance;
    
    for (let i = 0; i < transactions.length; i++) {
        const txn = transactions[i];
        
        if (txn.type === 'INCOME') {
            runningBalance += txn.amount;
        } else {
            runningBalance -= txn.amount;
        }
        
        // Check if calculated balance matches statement balance (within 0.01 tolerance)
        if (txn.balance && Math.abs(runningBalance - txn.balance) > 0.01) {
            errors.push(
                `Balance mismatch at transaction ${i + 1}: ` +
                `Expected ${runningBalance.toFixed(2)}, ` +
                `Found ${txn.balance.toFixed(2)}`
            );
        }
    }
    
    // Validate closing balance
    if (header.closingBalance && Math.abs(runningBalance - header.closingBalance) > 0.01) {
        errors.push(
            `Closing balance mismatch: ` +
            `Calculated ${runningBalance.toFixed(2)}, ` +
            `Statement shows ${header.closingBalance.toFixed(2)}`
        );
    }
    
    // Validate total credits and debits
    const totalCredits = transactions
        .filter(t => t.type === 'INCOME')
        .reduce((sum, t) => sum + t.amount, 0);
    
    const totalDebits = transactions
        .filter(t => t.type === 'EXPENSE')
        .reduce((sum, t) => sum + t.amount, 0);
    
    if (header.totalCredit && Math.abs(totalCredits - header.totalCredit) > 0.01) {
        errors.push(
            `Total credits mismatch: ` +
            `Calculated ${totalCredits.toFixed(2)}, ` +
            `Statement shows ${header.totalCredit.toFixed(2)}`
        );
    }
    
    if (header.totalDebit && Math.abs(totalDebits - header.totalDebit) > 0.01) {
        errors.push(
            `Total debits mismatch: ` +
            `Calculated ${totalDebits.toFixed(2)}, ` +
            `Statement shows ${header.totalDebit.toFixed(2)}`
        );
    }
    
    return {
        passed: errors.length === 0,
        errors
    };
}

// ═══════════════════════════════════════════════════════════════
// GENERIC BANK PDF FALLBACK
// Not every bank exports the IDFC table layout. This pass works for
// most Indian bank PDFs by reading each line as
//   <date> <description> [amount] [running balance]
// and inferring INCOME/EXPENSE from the running-balance delta —
// the most reliable signal across banks. Explicit Cr/Dr markers
// take priority when present.
// ═══════════════════════════════════════════════════════════════

// Amounts in statements carry 2 decimals; reference numbers don't —
// requiring the decimals keeps txn ids/refs out of the amount list.
const GENERIC_AMOUNT = /\d{1,3}(?:,\d{2,3})*\.\d{2}/g;
const GENERIC_DATE = /(\d{1,2}[\/\-\.]\d{1,2}[\/\-\.]\d{2,4})|(\d{1,2}[\s\-\/][A-Za-z]{3,9}[\s\-\/,]+\d{2,4})/;

function parseDateFlexible(str: string): string | null {
    // DD MMM YYYY (existing helper handles it)
    const named = parseDate(str);
    if (/^\d{4}-\d{2}-\d{2}$/.test(named)) return named;

    // Numeric DD/MM/YYYY or DD-MM-YY (Indian banks are day-first)
    const m = str.match(/(\d{1,2})[\/\-\.](\d{1,2})[\/\-\.](\d{2,4})/);
    return m ? rowDay(+m[3], +m[2], +m[1]) : null;
}

function parseGenericTransactionLines(text: string, openingBalance: number): RawTransaction[] {
    interface Row { date: string; desc: string; amounts: number[]; crdr: 'CR' | 'DR' | null; }
    const rows: Row[] = [];

    for (const rawLine of text.split('\n')) {
        const line = rawLine.trim();
        if (!line || line.length < 12) continue;
        if (/^(date|txn|transaction|particulars|narration|description|chq|debit|credit|withdrawal|deposit|balance|opening|closing|total|page \d)/i.test(line)) continue;

        const dateMatch = line.match(GENERIC_DATE);
        if (!dateMatch || line.indexOf(dateMatch[0]) > 20) continue; // date should lead the row
        const date = parseDateFlexible(dateMatch[0]);
        if (!date) continue;

        const amountMatches = [...line.matchAll(GENERIC_AMOUNT)].map(m => m[0]);
        if (amountMatches.length === 0) continue;
        const amounts = amountMatches.map(a => plainAmount(a)).filter(a => a > 0);
        if (amounts.length === 0) continue;

        // Explicit Cr/Dr marker (e.g., "1,234.00 Cr")
        const crdrMatch = line.match(/\d\s*\(?(cr|dr)\b\.?\)?/i);
        const crdr = crdrMatch ? (crdrMatch[1].toUpperCase() as 'CR' | 'DR') : null;

        // Description = the line minus date, amounts, and markers
        let desc = line.replace(dateMatch[0], '');
        for (const a of amountMatches) desc = desc.replace(a, '');
        desc = desc.replace(/\b(cr|dr)\b\.?/gi, '').replace(/\s{2,}/g, ' ').trim();

        rows.push({ date, desc: desc.substring(0, 100) || 'Unknown', amounts, crdr });
    }

    if (rows.length === 0) return [];

    // Decide whether the LAST amount per row is a running balance:
    // in balance mode, |balance[i] − balance[i−1]| equals the txn amount.
    let prev = openingBalance > 0 ? openingBalance : null;
    let matches = 0, comparable = 0;
    for (const r of rows) {
        if (r.amounts.length < 2 || prev === null) { prev = r.amounts[r.amounts.length - 1]; continue; }
        const bal = r.amounts[r.amounts.length - 1];
        const amt = r.amounts[r.amounts.length - 2];
        comparable++;
        if (Math.abs(Math.abs(bal - prev) - amt) <= 0.02) matches++;
        prev = bal;
    }
    const balanceMode = comparable >= 3 && matches / comparable > 0.6;

    const transactions: RawTransaction[] = [];
    let prevBal = openingBalance > 0 ? openingBalance : null;

    for (const r of rows) {
        let amount: number;
        let balance: number | undefined;
        let isCredit: boolean | null = r.crdr ? r.crdr === 'CR' : null;

        if (balanceMode && r.amounts.length >= 2) {
            balance = r.amounts[r.amounts.length - 1];
            amount = r.amounts[r.amounts.length - 2];
            if (isCredit === null && prevBal !== null) {
                isCredit = balance > prevBal;
            }
            prevBal = balance;
        } else {
            amount = r.amounts[0];
        }

        if (isCredit === null) {
            // Last resort: keyword heuristic
            isCredit = /credit|deposit|refund|reversal|salary|interest|cashback|received/i.test(r.desc);
        }

        const classification = classifyTransaction(r.desc, isCredit);
        transactions.push({
            date: r.date,
            merchant: classification.merchant,
            amount,
            // Balance-delta / Cr-Dr signal outranks keyword classification
            type: isCredit ? 'INCOME' : 'EXPENSE',
            nature: classification.nature,
            category: categorizeNarration(cleanNarration(r.desc), isCredit ? 'income' : 'expense'),
            incomeSource: classification.incomeSource,
            balance,
            note: r.desc
        });
    }

    log.debug(`Generic PDF: ${transactions.length} rows, balanceMode=${balanceMode}`);
    return transactions;
}

/** A card statement as Import reads a statement: the card as the account, what's owed below zero. */
function cardParsed(card: CardStatement): ParsedStatement {
    const debits = card.rows.filter(r => !r.credit).reduce((s, r) => s + r.amount, 0);
    const credits = card.rows.filter(r => r.credit).reduce((s, r) => s + r.amount, 0);
    return {
        header: {
            bankName: card.issuer,
            accountLast4: card.last4,
            kind: 'card',
            statementPeriod: { from: card.from, to: card.to },
            openingBalance: -card.previous,
            closingBalance: -card.totalDue,
            // The previous balance follows from the total due and the rows when it isn't printed.
            openingKnown: card.previousKnown || card.totalKnown,
            closingKnown: card.totalKnown,
            totalDebit: Math.round(debits * 100) / 100,
            totalCredit: Math.round(credits * 100) / 100,
        },
        transactions: card.rows.map(r => {
            const field = cardRowField(r);
            return {
                date: r.date,
                merchant: r.description.substring(0, 100),
                amount: r.amount,
                type: r.credit ? 'INCOME' : 'EXPENSE',
                category: field ? categoryOfField(field, !r.credit) : categorizeNarration(cleanNarration(r.description), r.credit ? 'income' : 'expense'),
                note: r.description,
                ...(field ? { field } : {}),
            } as RawTransaction;
        }),
        validationPassed: card.adds,
        errors: card.adds ? [] : ["The card's rows don't add up to its total due."],
    };
}

// ═══════════════════════════════════════════════════════════════
// MAIN PARSER FUNCTION
// ═══════════════════════════════════════════════════════════════

export async function parseStatementPdf(base64Data: string, password?: string): Promise<ParsedStatement> {
    const startTime = Date.now();

    try {
        // Extract positioned items + flat text from the PDF
        const { text, pages } = await extractFromPDF(base64Data, password);

        // "Microsoft Print to PDF", scanners and screenshots save a picture
        // of the statement: no text for any app to read.
        if (pages.every(items => items.length === 0)) {
            throw new ImportProblem(
                "This PDF is a picture of a statement, with no text in it (Print to PDF, a scan or a screenshot makes these). " +
                "Download the statement from your bank's app or net banking as a PDF or Excel file, and import that."
            );
        }

        // A credit card's statement (from 1.15.0): HDFC Bank, ICICI Bank, SBI
        // Card, Axis Bank. What's owed is a balance below zero, so the
        // previous balance and the rows add up to the total due as a bank's
        // opening and rows add up to its closing.
        const card = readCardStatement(text);
        if (card) return cardParsed(card);

        // A lender's statement or interest certificate (from 1.15.0): evidence for the EMIs, not entries.
        const lender = isLenderPaper(text) ? readLenderDocument(text) : null;
        if (lender) throw new OtherDocumentFound({ kind: 'lender', doc: lender });

        // A Consolidated Account Statement (CAMS and KFintech, NSDL, CDSL): what investments are worth.
        const cas = readCas(text);
        if (cas) throw new OtherDocumentFound({ kind: 'cas', doc: cas });

        // The Annual Information Statement: the year's TDS by kind of income.
        const ais = readAis(text);
        if (ais) throw new OtherDocumentFound({ kind: 'ais', doc: ais });

        // Kotak, Saraswat, Union Bank, SBI: their own table layouts, with
        // every row checked against the running balance.
        const bank = detectBank(text);
        if (bank) {
            const statement = parseBankStatement(bank, pages);
            log.debug(`${statement.bankName} PDF: parsed ${statement.rows.length} transactions in ${Date.now() - startTime}ms`);
            if (statement.errors.length) log.warn(`${statement.bankName} PDF: ${statement.errors.length} check(s) failed`);
            return {
                header: {
                    bankName: statement.bankName,
                    accountLast4: headerLast4(text),
                    openingBalance: statement.opening,
                    closingBalance: statement.closing,
                    openingKnown: true,
                    closingKnown: true,
                    totalDebit: statement.totalDebit,
                    totalCredit: statement.totalCredit,
                },
                transactions: bankRowsToTransactions(statement.rows),
                validationPassed: statement.errors.length === 0,
                errors: statement.errors,
            };
        }

        // Extract header info from flat text (period, account no, …)
        const header = extractHeader(text);
        header.accountLast4 = headerLast4(text);

        // 1) Column-aware IDFC table parser (coordinates — handles wrapped
        //    descriptions and x-position Debit/Credit columns exactly).
        // 2) Legacy line parser. 3) Generic bank fallback.
        let transactions: RawTransaction[];
        const table = parseIDFCTable(pages);
        if (table.rows.length > 0) {
            if (table.summary) {
                header.openingBalance = table.summary.opening;
                header.totalDebit = table.summary.totDeb;
                header.totalCredit = table.summary.totCre;
                header.closingBalance = table.summary.closing;
                header.openingKnown = header.closingKnown = true;
            }
            transactions = tableToTransactions(table);
        } else {
            // IDFC FIRST's older text layout; any other bank is set up as
            // your own bank, with the generic reader as the last resort.
            const idfc = IDFC_TEXT.test(text);
            transactions = idfc ? parseTransactionLines(text) : [];
            if (transactions.length === 0) {
                const generic = (): ParsedStatement | null => {
                    const rows = parseGenericTransactionLines(text, header.openingBalance);
                    if (rows.length === 0) return null;
                    const h = { ...header, bankName: 'Generic (auto-detected)' };
                    const v = validateBalances(h, rows);
                    return { header: h, transactions: rows, validationPassed: v.passed, errors: v.errors };
                };
                if (!idfc) throw new UnknownPdfError(pages, text, generic);
                transactions = parseGenericTransactionLines(text, header.openingBalance);
                if (transactions.length > 0) header.bankName = 'Generic (auto-detected)';
            }
        }

        // Validate mathematical accuracy
        const validation = validateBalances(header, transactions);

        log.debug(`IDFC PDF: parsed ${transactions.length} transactions in ${Date.now() - startTime}ms`);
        if (!validation.passed) {
            log.warn(`IDFC PDF: balance validation reported ${validation.errors.length} issue(s)`);
        }

        return {
            header,
            transactions,
            validationPassed: validation.passed,
            errors: validation.errors
        };

    } catch (error) {
        // A locked PDF is expected: Import asks for its password.
        // An unknown bank's is expected too: Import sets it up.
        if (!(error instanceof StatementLockedError) && !(error instanceof UnknownPdfError) && !(error instanceof OtherDocumentFound)) log.error('Statement PDF parser error'); // no payload — may contain statement content
        throw error;
    }
}

/** The PDF entry point under its old name (scripts use it). */
export const parseIDFCStatement = parseStatementPdf;

// ═══════════════════════════════════════════════════════════════
// EXPORT
// ═══════════════════════════════════════════════════════════════

export default { parseStatementPdf, parseIDFCStatement };
