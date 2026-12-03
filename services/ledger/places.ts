// ═══════════════════════════════════════════════════════════════
// PLACES — every account the ledger holds, for Account › Accounts (1.15.0)
// ═══════════════════════════════════════════════════════════════
//
// The owner's Account page: "Accounts: Banks, cards, cash, wallets,
// holdings, loans". Banks, Cash and Other entries are the wallet's own
// accounts (services/accounts.ts lists those with their entries); the rest
// of what the ledger holds is grouped here: accounts of yours with no
// statement yet (what your transfers put there: Provisional), digital
// wallets, cards, investments and deposits, things you own, what's owed to
// you, and loans. Each with what it holds, or for a card or a loan what's
// owed, and its own name.
//
// No React or Firebase imports: scripts/check-ledger-wallet.mjs runs it.

import { IN_NET_WORTH, type AccountClass, type LedgerAccount } from './accounts';

export type PlaceGroup = 'own' | 'wallet' | 'card' | 'holding' | 'owned' | 'lent' | 'loan';

export interface LedgerPlace {
  key: string;
  group: PlaceGroup;
  label: string;
  /** Rupees: what it holds; for a card or a loan, what's owed (positive while owed). */
  amount: number;
}

/** The groups, in the Account page's order ("Banks, cards, cash, wallets, holdings, loans"). */
export const PLACE_GROUPS: readonly { group: PlaceGroup; title: string }[] = [
  { group: 'own', title: 'Your accounts with no statement yet' },
  { group: 'card', title: 'Cards' },
  { group: 'wallet', title: 'Wallets' },
  { group: 'holding', title: 'Investments and deposits' },
  { group: 'owned', title: 'Things you own' },
  { group: 'lent', title: 'Owed to you' },
  { group: 'loan', title: 'Loans' },
];

/** Which group an account is in; null for the wallet's own accounts (banks, Cash, Other entries) and the rest. */
export function placeGroupOf(key: string, cls: AccountClass): PlaceGroup | null {
  if (cls === 'liquid') {
    if (key.startsWith('liquid:own:')) return 'own';
    if (key === 'liquid:wallet' || key.startsWith('liquid:wallet:')) return 'wallet';
    // Money waiting with a broker is invested money.
    if (key === 'liquid:broker' || key.startsWith('liquid:broker:')) return 'holding';
    return null;
  }
  if (cls === 'asset') return key.startsWith('asset:holding:') ? 'holding' : key.startsWith('asset:owned:') ? 'owned' : 'lent';
  if (cls === 'liability') return key === 'liability:card' || key.startsWith('liability:card:') ? 'card' : 'loan';
  return null;
}

/** An account's own name ("HDFC home loan", "Paytm"), or the sheet's ("Bank FD"). */
export const placeLabel = (a: Pick<LedgerAccount, 'name' | 'label'>): string =>
  (a.label ?? a.name.replace(/^(Holding|Asset|Receivable|Liability): /, '')).replace(/\s*\(no statement yet\)$/, '');

/**
 * What the ledger holds outside the wallet's own accounts, by group and then
 * the biggest first. `held`: balances in paise (Dr − Cr), by key; `keep`:
 * accounts to list at zero too (a wallet counted empty).
 */
export function ledgerPlaces(
  held: ReadonlyMap<string, number>,
  accounts: ReadonlyMap<string, LedgerAccount>,
  keep: ReadonlySet<string> = new Set(),
): LedgerPlace[] {
  const order = new Map(PLACE_GROUPS.map((g, i) => [g.group, i]));
  const out: LedgerPlace[] = [];
  for (const key of new Set([...held.keys(), ...keep])) {
    const paise = held.get(key) ?? 0;
    if (!paise && !keep.has(key)) continue;
    const a = accounts.get(key);
    if (!a) continue;
    const group = placeGroupOf(key, a.cls);
    if (!group) continue;
    out.push({ key, group, label: placeLabel(a), amount: (a.cls === 'liability' ? -paise : paise) / 100 });
  }
  return out.sort((x, y) => order.get(x.group)! - order.get(y.group)! || Math.abs(y.amount) - Math.abs(x.amount) || (x.label < y.label ? -1 : 1));
}

/** Net worth from balances (paise): what's owned, held and awaiting evidence, less what's owed. */
export function worthOf(held: ReadonlyMap<string, number>, accounts: ReadonlyMap<string, LedgerAccount>): number {
  let paise = 0;
  for (const [key, v] of held) {
    const a = accounts.get(key);
    if (a && IN_NET_WORTH.has(a.cls)) paise += v;
  }
  return paise / 100;
}
