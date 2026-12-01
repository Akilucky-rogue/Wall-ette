/**
 * What Import says when a statement can't be read (components/import/useImport.ts),
 * from 1.13.0.
 *
 * A problem Import explains itself (a picture PDF, no transactions found) is
 * thrown as an ImportProblem and shown as it is. Anything else comes from the
 * PDF or spreadsheet library, or is a slip in the code, and becomes a sentence
 * that says what went wrong and what to try: never a library's own words, such
 * as "Invalid PDF structure" or "Excel parsing failed: Unsupported".
 *
 * Pure, with no imports, so scripts/check-import.mjs checks it in Node.
 */

/** A problem Import explains in its own words: the message is shown as it is. */
export class ImportProblem extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ImportProblem';
  }
}

export type StatementKind = 'PDF' | 'Excel' | 'CSV';

/** SheetJS: "File is password-protected", "Password is incorrect", "Unsupported ZIP encryption", … */
const LOCKED = /password|encrypt/i;
/** pdf.js: the file isn't a PDF, or is cut short or damaged. */
const BAD_PDF = /invalid pdf|pdf header|missing pdf|bad xref|xref|unexpected end/i;
/** SheetJS: not a spreadsheet at all, or a damaged one. */
const BAD_SHEET = /not a spreadsheet|invalid html|^unsupported|invalid workbook|cannot find (workbook|document)|bad input format|invalid offset|corrupted zip|end of data|header signature|zip file|unexpected end/i;

/**
 * The sentence Import shows for a statement it couldn't read. `kind` is how
 * the file was read: as a PDF, or as an Excel or CSV spreadsheet.
 */
export function importErrorText(kind: StatementKind, err: unknown): string {
  if (err instanceof ImportProblem || (err instanceof Error && err.name === 'ImportProblem')) return err.message;
  const name = err instanceof Error ? err.name : '';
  // The Excel reader puts its own label on the library's message.
  const message = (err instanceof Error ? err.message : typeof err === 'string' ? err : '')
    .replace(/^Excel parsing failed:\s*/i, '')
    .trim();

  if (kind === 'PDF') {
    if (name === 'InvalidPDFException' || name === 'MissingPDFException' || BAD_PDF.test(message)) {
      return "This PDF can't be opened: it may be damaged or not fully downloaded. Download the statement again and import the new copy.";
    }
    return "Couldn't read this PDF. Download it again from your bank and try once more; if it still won't read, import your bank's Excel or CSV download instead.";
  }

  const file = kind === 'CSV' ? 'CSV file' : 'Excel file';
  if (LOCKED.test(message)) {
    return `This ${file} is locked with a password, which Wall-ette can't open. Download the statement again without a password, or save a copy without one, and import that.`;
  }
  if (BAD_SHEET.test(message)) {
    return `This ${file} can't be opened: it may be damaged, or another kind of file. Download the statement again from your bank as Excel, CSV or PDF, and import that.`;
  }
  return `Couldn't read this ${file}. Download it again from your bank and try once more; if it still won't read, import the PDF instead.`;
}
