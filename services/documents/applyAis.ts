/**
 * What an AIS does to the wallet (from 1.15.0): the year's TDS by kind of
 * income becomes the AIS's (services/ledger/tds.ts). What the entries hold
 * already counts towards it; the rest is a tax credit to claim, and the
 * income counts in full (TDS Credit from 26AS or AIS, ADJ-007, on the
 * year's last day). TDS and TCS on anything else is kept for the tax pack
 * but not booked: it isn't on income the books know.
 *
 * Numbers only: the document isn't kept. Pure, so scripts/check-documents.mjs runs it.
 */
import { heldTds, type TdsKind, type TdsYear } from '../ledger/tds';
import { yearDays } from '../ledger/terms';
import { steadyId } from './applyLender';
import type { AisDocument } from './aisStatement';

export interface AisLine {
  kind: TdsKind;
  /** TDS the AIS lists, on what was paid or credited (rupees). */
  tds: number;
  paid: number;
  /** TDS the entries hold already, and what the AIS adds (rupees). */
  held: number;
  added: number;
}

export interface AisPlan {
  year: string;
  lines: AisLine[];
  /** TDS and TCS not on income the books know (rupees): kept, not booked. */
  other: number;
  tds: TdsYear[];
}

/** AIS readings' ids start so: reading it again replaces them. */
export const AIS_ID = 'ais-';

const ORDER: readonly TdsKind[] = ['salary', 'interest', 'dividend', 'rent', 'fees'];

export function planAis(doc: AisDocument, postings: Parameters<typeof heldTds>[0]): AisPlan {
  const days = yearDays(doc.year);
  const sum = (kind: TdsKind, k: 'tds' | 'paid') => Math.round(doc.items.filter(i => i.kind === kind).reduce((s, i) => s + i[k] * 100, 0));
  const lines: AisLine[] = [];
  const tds: TdsYear[] = [];
  for (const kind of [...ORDER, 'other' as const]) {
    const t = sum(kind, 'tds'), paid = sum(kind, 'paid');
    if (t === 0 && paid === 0) continue;
    tds.push({ id: steadyId(AIS_ID, `${doc.year}|${kind}`), year: doc.year, kind, tds: t / 100, paid: paid / 100, source: 'ais' });
    if (kind === 'other') continue;
    const held = heldTds(postings, doc.year, kind, days);
    lines.push({ kind, tds: t / 100, paid: paid / 100, held: held / 100, added: Math.max(0, t - held) / 100 });
  }
  return { year: doc.year, lines, other: sum('other', 'tds') / 100, tds };
}
