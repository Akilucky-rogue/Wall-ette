/**
 * What a Consolidated Account Statement does to the wallet (from 1.15.0):
 * each kind of investment it lists (mutual funds, shares and ETFs, bonds,
 * sovereign gold bonds) is valued on its day as a whole, from the
 * statement (Read from a statement): the difference from what the entries
 * put in is a change in value, never income. The holdings are kept with
 * their units, by kind and way of holding (services/ledger/holdings.ts).
 *
 * Numbers only: the document isn't kept, and nothing that names the person
 * or their folios is read. Pure, so scripts/check-documents.mjs runs it.
 */
import type { Valuation } from '../ledger/ledgerSettings';
import type { HoldingSnapshot, HoldingSnapshotKind } from '../ledger/holdings';
import { steadyId } from './applyLender';
import type { CasDocument } from './casStatement';

export interface CasKindLine {
  kind: HoldingSnapshotKind;
  /** Holdings this statement lists of the kind, and what they're worth (and cost, when printed for all). */
  count: number;
  value: number;
  cost?: number;
}

export interface CasPlan {
  source: CasDocument['source'];
  asOf: string;
  kinds: CasKindLine[];
  holdings: HoldingSnapshot[];
  valuations: Valuation[];
}

/** Clearings, values and lists a CAS reading made start so: reading it again replaces them. */
export const CAS_ID = 'cas-';

/** Each kind's name as Accounts shows it. */
export const CAS_KIND_NAME: Readonly<Record<HoldingSnapshotKind, string>> = {
  mutualFund: 'Mutual funds', shares: 'Shares and ETFs', bond: 'Bonds', sgb: 'Sovereign gold bonds',
};

const ORDER: readonly HoldingSnapshotKind[] = ['mutualFund', 'shares', 'bond', 'sgb'];
const paise = (r: number) => Math.round(r * 100);

/**
 * Plan what a CAS changes, given the holdings kept already: a kind's value
 * on the statement's day is what it lists, plus the other way of holding's
 * list kept from an earlier statement (a mutual funds' CAS lists folios
 * only, a depository's demat holdings and folios both).
 */
export function planCas(doc: CasDocument, had: readonly HoldingSnapshot[]): CasPlan {
  const holdings: HoldingSnapshot[] = [];
  const kinds: CasKindLine[] = [];
  const valuations: Valuation[] = [];
  for (const kind of ORDER) {
    const items = doc.items.filter(i => i.kind === kind);
    if (!items.length) continue;
    const helds = [...new Set(items.map(i => i.held))];
    for (const held of helds) {
      holdings.push({
        kind, held, asOf: doc.asOf, source: doc.source,
        items: items.filter(i => i.held === held).map(i => ({
          name: i.name, units: i.units, price: i.price, value: i.value,
          ...(i.isin ? { isin: i.isin } : {}), ...(i.cost !== undefined ? { cost: i.cost } : {}), ...(i.history ? { history: i.history } : {}),
        })),
      });
    }
    let worth = items.reduce((s, i) => s + paise(i.value), 0);
    for (const s of had) {
      if (s.kind !== kind || helds.includes(s.held) || s.asOf > doc.asOf) continue;
      worth += s.items.reduce((x, i) => x + paise(i.value), 0);
    }
    const costs = items.map(i => i.cost);
    kinds.push({
      kind, count: items.length, value: items.reduce((s, i) => s + paise(i.value), 0) / 100,
      ...(costs.every((c): c is number => c !== undefined) ? { cost: costs.reduce((s, c) => s + paise(c), 0) / 100 } : {}),
    });
    valuations.push({
      id: steadyId(CAS_ID, `${kind}|${doc.asOf}`), account: `asset:holding:${kind}`,
      value: worth / 100, date: doc.asOf, basis: 'statement', group: true,
    });
  }
  return { source: doc.source, asOf: doc.asOf, kinds, holdings, valuations };
}
