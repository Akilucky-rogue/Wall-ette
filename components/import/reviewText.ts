/**
 * What the review says about a statement's balance (ReviewBalance.tsx): the
 * line under the account, the check's status, and the card's message. Worked
 * out from the import's own tally (services/statementImport.ts importTally),
 * so the words and the import can't disagree.
 *
 * Pure: amounts and days come formatted by the caller (the wallet's currency,
 * parts.tsx showDay), so scripts/check-import.mjs can check the words in Node.
 * From 1.13.0 in a file of its own; before, inside useImport.ts.
 */
import type { AccountAnchor } from '../../services/accounts';
import type { ImportTally, StatementAccount } from '../../services/statementImport';

/** How the review shows amounts and days. */
export interface ReviewFormat {
  money: (amount: number) => string;
  day: (isoDay: string) => string;
}

/** What the import does to the statement's account (useImport's accountPlan). */
export interface AccountPlan {
  /** The account as the wallet has it now, if it does. */
  known: AccountAnchor | null;
  /** Its opening balance after the import, when the import sets or moves it. */
  next: AccountAnchor | null;
}

/**
 * The line under the account on the review: whether it's new, and what
 * happens to its opening balance. `legacy` answers, for a wallet from before
 * 1.5.9, whether the opening balance it kept is this account's ('same') or
 * stays with the other entries; `asked` is whether Review asks that at all.
 */
export function accountNote(args: {
  account: StatementAccount | undefined;
  plan: AccountPlan | null;
  asked: boolean;
  legacy: 'same' | 'separate' | null;
  /** The wallet's opening balance from before 1.5.9. */
  unassignedOpening: number;
  format: ReviewFormat;
}): string {
  const { account, plan, asked, legacy, unassignedOpening, format: f } = args;
  if (!account || !plan) return '';
  const { known, next } = plan;
  const when = (asOf: string | null) => (asOf ? ` on ${f.day(asOf)}` : '');
  // A card (1.15.0): what was owed before its statement, not an opening balance; it isn't in your balance.
  if (account.kind === 'card') {
    const owed = (n: number) => (n <= 0 ? `${f.money(-n)} owed` : `${f.money(n)} of yours on it`);
    if (next && !known) return `New in your wallet: ${owed(next.opening)}${when(next.asOf)}, before this statement. What's owed on a card isn't in your balance; Accounts lists it with your cards.`;
    if (next) return `This statement starts before any other from this card, so what was owed before it becomes ${owed(next.opening)}${when(next.asOf)}.`;
    return known ? 'Already in your wallet.' : "New in your wallet. This statement doesn't show what was owed before it.";
  }
  const noOpening = "This statement doesn't show the balance it started with, so your balance counts only its entries.";
  // The answer to whose the opening balance from before 1.5.9 is.
  if (asked && legacy === 'same') {
    const earlier = next && next.opening !== unassignedOpening
      ? ` This statement starts earlier, so the account opens at ${f.money(next.opening)}${when(next.asOf)} instead.`
      : '';
    return `Then that balance, and the entries you imported before, are this account's.${earlier} The balance check below shows whether that adds up.`;
  }
  if (asked) {
    return next
      ? `Then this account gets its own opening balance, ${f.money(next.opening)}${when(next.asOf)}, and that one stays with your other entries.`
      : `Then that one stays with your other entries. ${noOpening}`;
  }
  if (next && !known) return `New in your wallet. Its opening balance, ${f.money(next.opening)}${when(next.asOf)}, is added to your balance.`;
  if (next) return `This statement starts before any other from this account in your wallet, so the account's opening balance becomes ${f.money(next.opening)}${when(next.asOf)}.`;
  if (known) return `Already in your wallet, with an opening balance of ${f.money(known.opening)}${when(known.asOf)}.`;
  return `New in your wallet. ${noOpening}`;
}

export type TallyTone = 'ok' | 'note' | 'off';

/** The balance check's status line, from the card's tone (statementImport.ts tallyTone). */
export function balanceStatus(tone: TallyTone | null, card = false): { tone: 'ok' | 'info' | 'warn' | 'muted'; text: string } {
  if (card) {
    return tone === 'ok' || tone === 'note' ? { tone: 'ok', text: "adds up to the card's total due." }
      : tone === 'off' ? { tone: 'warn', text: "doesn't match the card's total due yet." }
      : { tone: 'muted', text: 'this statement shows no total due to check against.' };
  }
  return tone === 'ok' ? { tone: 'ok', text: "matches the bank's closing balance." }
    : tone === 'note' ? { tone: 'info', text: 'the statement adds up row for row. Your wallet also holds other accounts, so its balance differs.' }
    : tone === 'off' ? { tone: 'warn', text: "doesn't match the bank's closing balance yet." }
    : { tone: 'muted', text: 'this statement shows no closing balance to check against.' };
}

/** The categories' status line: how many payments Wall-ette can't name yet. */
export function categoryStatus(toName: number): { tone: 'ok' | 'info'; text: string } {
  return toName > 0
    ? { tone: 'info', text: `${toName} ${toName === 1 ? 'payment is a transfer' : 'payments are transfers'} Wall-ette can't name yet. You can say what they were after importing.` }
    : { tone: 'ok', text: 'every row has a category.' };
}

/**
 * The balance card's message: what's wrong with the import itself first,
 * then how the wallet's total relates to this one account.
 */
export function tallyMessage(args: {
  tally: ImportTally | null;
  tone: TallyTone | null;
  /** The gap is bridged with an adjustment entry, and that makes it match. */
  bridged: boolean;
  account: StatementAccount | undefined;
  /** The account as the wallet names it. */
  label: (account: StatementAccount) => string;
  /** The statement adds up on its own: opening + rows = closing, each row once. */
  statementChecks: boolean;
  opening: number | undefined;
  legacy: 'same' | 'separate' | null;
  format: ReviewFormat;
}): string {
  const { tally, tone, account, label, format: f } = args;
  if (!tally) return '';
  // A card's statement (1.15.0): its total due, not a bank's balance; it isn't in your wallet's balance.
  if (account?.kind === 'card') {
    if (tone === 'ok' || tone === 'note') {
      return `✓ ${label(account)} adds up to its statement's total due${tally.hasNewer ? ` as of ${f.day(tally.endDate)}` : ''}. Owed after import: ${f.money(Math.max(0, -tally.projected))}${tally.projected > 0 ? ` (${f.money(tally.projected)} of yours on it)` : ''}.`;
    }
    return bankMessage(args)
      .replace(/the bank's closing balance/g, "the card's total due")
      .replace(/with the bank/g, 'with its statement')
      .replace(/the bank opened this statement at/g, 'the statement opened at');
  }
  return bankMessage(args);
}

function bankMessage(args: Parameters<typeof tallyMessage>[0]): string {
  const { tally: t, tone, bridged, account, label, statementChecks, opening, legacy, format: f } = args;
  const tally = t!;
  const amount = (n: number) => f.money(Math.abs(n));
  const st = tally.statement;
  if (tone === 'ok') {
    if (bridged) return '✓ Bridged: with the adjustment entry, your balance will match the bank.';
    if (account) {
      return `✓ ${label(account)} tallies with the bank${tally.hasNewer ? ` as of ${f.day(tally.endDate)}` : ''}. Your wallet's balance after import: ${f.money(tally.projectedFinal)}.`;
    }
    if (tally.hasNewer) return `✓ Tallies with the bank as of ${f.day(tally.endDate)}. Final balance after import: ${f.money(tally.projectedFinal)}.`;
    return '✓ Tallies with the statement. Your balance will be accurate after import.';
  }
  if (st && !st.addsUp) {
    return `The rows read don't add up to the bank's closing balance: ${amount(st.unexplained)} is unaccounted for. If money in and out look swapped, try Flip types; if rows are missing, try your bank's Excel download.`;
  }
  if (st && st.twice.count > 0) {
    const n = st.twice.count;
    return `${n === 1 ? '1 row your wallet already has is' : `${n} rows your wallet already has are`} ticked again and would count twice (${amount(st.twice.net)}). Untick ${n === 1 ? "it unless it's a separate payment" : "them unless they're separate payments"}.`;
  }
  if (st && st.leftOut.count > 0) {
    const n = st.leftOut.count;
    return `${n === 1 ? '1 unticked row' : `${n} unticked rows`} (${amount(st.leftOut.net)}) won't be imported, so your wallet will miss ${n === 1 ? 'it' : 'them'}.`;
  }
  const checked = statementChecks ? "✓ Every row adds up to the bank's closing balance, to the paisa. " : '';
  if (account && tally.gap) {
    // Checked on this account's own entries: other accounts and entries
    // typed in don't count, so a gap is this account's.
    const g = tally.gap;
    const name = label(account);
    if (g.direction === 'after') {
      return `${checked}${name} stands at ${f.money(opening! - g.amount)} in your wallet on ${f.day(g.from)}, but the bank opened this statement at ${f.money(opening!)}. ${amount(g.amount)} of this account's activity between ${f.day(g.from)} and ${f.day(g.to)} hasn't been imported: import that period's statement (any order works).`;
    }
    return `${checked}This statement ends ${f.day(g.from)} at ${f.money(tally.closing)}, and ${name}'s entries in your wallet resume ${f.day(g.to)} from ${f.money(tally.closing + g.amount)}. ${amount(g.amount)} in between hasn't been imported: import that statement (any order works).`;
  }
  const others = "That's expected if your wallet also tracks other accounts or cash.";
  if (tally.gap && tally.gap.direction === 'after') {
    return `${checked}Your wallet stands at ${f.money(opening! - tally.gap.amount)}, but this account opened the period at ${f.money(opening!)}. ${others} If it tracks only this account, ${amount(tally.gap.amount)} of activity between ${f.day(tally.gap.from)} and ${f.day(tally.gap.to)} hasn't been imported: import that period's statement (any order works).`;
  }
  if (tally.gap) {
    return `${checked}This statement ends ${f.day(tally.gap.from)} at ${f.money(tally.closing)}, and your records resume ${f.day(tally.gap.to)} from ${f.money(tally.closing + tally.gap.amount)}. ${others} If it tracks only this account, ${amount(tally.gap.amount)} in between hasn't been imported: import that statement (any order works).`;
  }
  const side = tally.diff > 0 ? 'higher' : 'lower';
  if (account) {
    const why = legacy === 'same'
      ? " It counts the entries imported before 1.5.9 as this account's: if some are another account's, choose \"Another account\" above."
      : ' Check the rows left unticked, or import the statements on either side of this one.';
    return `${checked}On ${f.day(tally.endDate)}, ${label(account)} will read ${amount(tally.diff)} ${side} in your wallet than the bank's closing balance.${why}`;
  }
  if (statementChecks) {
    // No gap, so the difference can't be a missing stretch of this account:
    // it's money in the wallet from outside this statement.
    return `${checked}On ${f.day(tally.endDate)} your wallet will be ${amount(tally.diff)} ${side} than this account, because it also holds money from outside this statement: other accounts, cash, or entries you added yourself.`;
  }
  return `Your wallet will be ${amount(tally.diff)} ${side} than the statement's closing on ${f.day(tally.endDate)}. ${others} If it tracks only this account, check unticked rows or try Flip types.`;
}
