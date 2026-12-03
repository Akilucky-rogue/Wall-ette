import { useMemo } from 'react';
import { useScopeStatements } from './vaultScope';
import { useWallet } from '../../context/WalletContext';
import { useProfiles } from '../../context/ProfilesContext';
import { getSymbol, localeFor } from '../../utils/currencyUtils';
import type { CurrencyCode } from '../../types';
import { exportFile } from '../../utils/exportFile';
import { IS_WEB } from '../../utils/platform';
import { TransactionType, type Transaction } from '../../types';
import { isUnsorted, type EntryBooking } from '../../services/ledger/wallet';
import { WAITING_KIND, type WaitingKind } from '../../services/ledger/reviewQueue';
import { payeeName } from '../../services/spend';
import { prettyMerchant } from '../../services/analyticsService';
import type { Formatting, StatementMeta } from '../../services/ledger/statements';
import { dayName } from './vaultMonth';

/**
 * Printing Vault's statements (services/ledger/statements.ts): on the web a
 * new tab with the print dialog (Save as PDF there); on phones the page as
 * a file to share or save, then print from where it's opened.
 */
export async function printStatement(html: string, file: string): Promise<string> {
  if (IS_WEB) {
    const printing = html.replace('</body>', '<script>addEventListener("load",()=>setTimeout(()=>print(),400))</script></body>');
    const url = URL.createObjectURL(new Blob([printing], { type: 'text/html' }));
    const tab = window.open(url, '_blank');
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    if (tab) return 'In the print window, choose Save as PDF.';
    await exportFile(`${file}.html`, 'text/html;charset=utf-8;', html);
    return 'Statement downloaded: open it, then print it to save a PDF.';
  }
  await exportFile(`${file}.html`, 'text/html;charset=utf-8;', html);
  return 'Open the statement from where you saved it, then print it to save a PDF.';
}

/** Whose statements these are, and the numbers as they print: whole, grouped, in the currency shown. */
export function useStatementSetup(): { who: string; view: string; f: Formatting; generated: () => string } {
  const { profileName, shownCurrency, shownRate } = useWallet();
  const { activeProfile } = useProfiles();
  // Vault › Family or Shared: the household's, or the person's who shares.
  const other = useScopeStatements();
  return useMemo(() => {
    const code = shownCurrency as CurrencyCode;
    const grouped = new Intl.NumberFormat(localeFor(code), { maximumFractionDigits: 0 });
    const num = (n: number) => {
      const v = Math.round(n * shownRate);
      return `${v < 0 ? '−' : ''}${grouped.format(Math.abs(v))}`;
    };
    const symbol = getSymbol(code);
    const view = activeProfile ? (activeProfile.type === 'business' ? 'Business' : activeProfile.type === 'huf' ? 'HUF' : 'Family member') : 'Personal';
    return {
      who: other ? other.who : activeProfile?.name || profileName || 'Your wallet',
      view: other ? (other.kind === 'family' ? 'Family' : 'Shared') : view,
      f: { num, symbol, money: (n: number) => `${n < 0 ? '−' : ''}${symbol}${num(Math.abs(n))}` },
      generated: () => new Date().toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }),
    };
  }, [profileName, shownCurrency, shownRate, activeProfile, other]);
}

const AWAITED: Readonly<Record<WaitingKind, string>> = {
  emi: "lender's split awaited", fd: "bank's advice awaited", bond: 'advice awaited', insurance: "insurer's letter awaited", card: 'card statement awaited',
};

/** Note A: each entry from `from` to `to` that awaits a sort or a document, in the statement's words. */
export function awaitingNotes(
  entries: readonly Transaction[],
  bookingOf: (t: Transaction) => EntryBooking | undefined,
  from: string,
  to: string,
  money: (n: number) => string,
): string[] {
  const out: { day: string; text: string }[] = [];
  for (const t of entries) {
    const day = t.date.slice(0, 10);
    if (day < from || day > to) continue;
    const b = bookingOf(t);
    if (!b || !b.posts || b.status !== 'pending') continue;
    const name = prettyMerchant(payeeName(t.merchant) ?? t.merchant ?? '') || (t.type === TransactionType.INCOME ? 'A credit' : 'A payment');
    const what = isUnsorted(b.field)
      ? (t.type === TransactionType.INCOME ? 'unsorted credit' : 'unsorted payment')
      : WAITING_KIND[b.field] ? AWAITED[WAITING_KIND[b.field]] : 'awaiting evidence';
    out.push({ day, text: `${name} ${money(t.amount)} on ${dayName(day, false)} (${what})` });
  }
  return out.sort((a, b) => (a.day < b.day ? -1 : 1)).map(x => x.text);
}

export type { StatementMeta };
