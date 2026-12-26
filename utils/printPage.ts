/**
 * The web app's way to print, or save as a PDF: a page of its own in a new
 * tab, with the print dialog open (Vault's statements, a Splitz group's
 * summary). On phones the page is a file to share or save instead
 * (utils/exportFile.ts).
 */

/**
 * The only script a page we write has. The new tab lives by the web app's
 * rules, which allow this one by its fingerprint: scripts/page-rules.mjs reads
 * it from here, so it stays on one line, in single quotes.
 */
export const PRINT_SCRIPT = 'addEventListener("load",()=>setTimeout(()=>print(),400))';

/** Opens a page to print. False when the browser blocked the new tab. */
export function openToPrint(html: string): boolean {
  const printing = html.replace('</body>', `<script>${PRINT_SCRIPT}</script></body>`);
  const url = URL.createObjectURL(new Blob([printing], { type: 'text/html' }));
  const tab = window.open(url, '_blank');
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return !!tab;
}
