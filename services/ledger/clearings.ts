// ═══════════════════════════════════════════════════════════════
// CLEARINGS — what money awaiting evidence turned out to be (1.15.0)
// ═══════════════════════════════════════════════════════════════
//
// An EMI, an FD's or a bond's maturity, an insurer's credit and a card bill
// paid before its statement wait in a Clearing account (the framework's
// "Awaiting evidence"). A clearing explains one or more of them: by evidence
// (the lender's statement, the insurer's letter: Clear with Evidence,
// ADJ-005, Reconciled) or by an estimate (the loan's schedule, the FD's
// terms: Clear with Estimate, ADJ-006, Estimated). Its parts add up to what
// the entries moved (I-6); numbers only, the evidence itself isn't kept.
//
// Saved with the wallet's ledger settings (services/ledger/ledgerSettings.ts).
// No React or Firebase imports: the check scripts run it in Node.

import type { ClearingCode } from './accounts';

export interface ClearingPart {
  /**
   * A ledger account's key: 'expense:OUT-080' (interest), 'liability:homeLoan:…'
   * (principal), 'asset:holding:corporateFd:…', 'income:IN-008', 'gain:realised',
   * 'asset:owned:policy:…'.
   */
  key: string;
  /** Rupees, to the paisa: the usual way for the clearing (principal, interest); negative the other way (a fee kept, a loss). */
  amount: number;
  /** The account's own name, when the key's type isn't enough ("HDFC home loan"). */
  label?: string;
}

export interface Clearing {
  id: string;
  /** The entries it explains: waiting in the same Clearing account. */
  entries: string[];
  /** Evidence (Reconciled) or an estimate from a schedule or terms (Estimated). */
  by: 'evidence' | 'estimate';
  parts: ClearingPart[];
  /** The day it was cleared: the evidence's, or the entries' last. */
  date: string;
  /** What the evidence was, in a few words ("Insurer's letter, 16 Nov"). */
  note?: string;
}

/** The Clearing account a field waits in (the sheet's Clearing column), or null. */
export const CLEARING_OF_FIELD: Readonly<Record<string, ClearingCode>> = {
  'IN-028': 'CL-FDM', 'IN-029': 'CL-FDM', 'IN-030': 'CL-BND', 'IN-031': 'CL-BND', 'IN-032': 'CL-INS',
  'OUT-071': 'CL-LOAN', 'OUT-072': 'CL-LOAN', 'IN-053': 'CL-UIN', 'OUT-090': 'CL-UOUT', 'IN-046': 'CL-REV',
};

const KEY = /^(liquid|asset|liability|clearing|income|expense|gain|equity):[A-Za-z0-9:_-]{1,120}$/;
const ID = /^[A-Za-z0-9_-]{1,64}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const MAX = 1e12;

/** Clearings read back from settings or a backup; anything malformed is left out. */
export function asClearings(raw: unknown): Clearing[] {
  if (!Array.isArray(raw)) return [];
  const out: Clearing[] = [];
  const ids = new Set<string>();
  for (const v of raw.slice(0, 5000)) {
    if (!v || typeof v !== 'object') continue;
    const r = v as Record<string, unknown>;
    if (typeof r.id !== 'string' || !ID.test(r.id) || ids.has(r.id)) continue;
    if (r.by !== 'evidence' && r.by !== 'estimate') continue;
    if (typeof r.date !== 'string' || !DAY.test(r.date)) continue;
    if (!Array.isArray(r.entries) || r.entries.length === 0) continue;
    const entries = r.entries.filter((e): e is string => typeof e === 'string' && e.length > 0 && e.length <= 700).slice(0, 200);
    if (entries.length === 0) continue;
    if (!Array.isArray(r.parts) || r.parts.length === 0) continue;
    const parts: ClearingPart[] = [];
    for (const p of r.parts.slice(0, 20)) {
      if (!p || typeof p !== 'object') continue;
      const q = p as Record<string, unknown>;
      if (typeof q.key !== 'string' || !KEY.test(q.key)) continue;
      if (typeof q.amount !== 'number' || !Number.isFinite(q.amount) || Math.abs(q.amount) > MAX) continue;
      const label = typeof q.label === 'string' ? q.label.replace(/\s+/g, ' ').trim().slice(0, 40) : '';
      parts.push({ key: q.key, amount: Math.round(q.amount * 100) / 100, ...(label ? { label } : {}) });
    }
    if (parts.length === 0) continue;
    const note = typeof r.note === 'string' ? r.note.replace(/\s+/g, ' ').trim().slice(0, 120) : '';
    ids.add(r.id);
    out.push({ id: r.id, entries, by: r.by, parts, date: r.date, ...(note ? { note } : {}) });
  }
  return out;
}

/** The parts' total in paise. */
export const partsTotal = (parts: readonly ClearingPart[]): number => parts.reduce((s, p) => s + Math.round(p.amount * 100), 0);
