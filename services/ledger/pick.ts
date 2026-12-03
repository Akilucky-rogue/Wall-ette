// ═══════════════════════════════════════════════════════════════
// PICKING A FIELD — the chart as the category picker offers it (1.15.0)
// ═══════════════════════════════════════════════════════════════
//
// The framework's fields, the way an entry can use them, in the sheet's
// groups and order (the owner's choice: the list exactly, plus your own under
// a group). Money out offers Spending and Moved (investments, loans, lending,
// your own accounts, clearing); money in offers Money in, Refunds (a refund
// reduces what was spent: any spending field, or the sheet's refunds) and
// Moved. A business's fields only in a business's wallet; adjustments never.
//
// No React or Firebase imports: scripts/check-ledger-wallet.mjs runs it.

import { FIELDS, type Field } from './fields';
import { ownFieldDef, type OwnField } from './ownFields';

export type PickHead = 'spend' | 'in' | 'refund' | 'moved';

export const PICK_HEAD_LABEL: Readonly<Record<PickHead, string>> = {
  spend: 'Spending',
  in: 'Money in',
  refund: 'Refunds',
  moved: 'Moved',
};

export interface PickGroup {
  group: string;
  fields: Field[];
  /** People can add their own under it. */
  canAdd: boolean;
}

export interface PickSection {
  head: PickHead;
  label: string;
  groups: PickGroup[];
}

/** Which head a field sits under for money going this way; null when it isn't offered. */
export function headOf(f: Field, out: boolean): PickHead | null {
  if (f.kind === 'adj') return null;
  if (f.kind === 'tr') return 'moved';
  if (out) {
    if (f.kind !== 'out') return null;
    return f.nature === 'expense' ? 'spend' : 'moved';
  }
  if (f.kind === 'out') return f.nature === 'expense' ? 'refund' : null;
  if (f.nature === 'income') return 'in';
  if (f.nature === 'contra') return 'refund';
  return 'moved';
}

/** The picker's sections for money out (`out`) or in, with the person's own fields in their groups. */
export function pickSections(out: boolean, business = false, own: readonly OwnField[] = []): PickSection[] {
  const heads: PickHead[] = out ? ['spend', 'moved'] : ['in', 'refund', 'moved'];
  const sections = new Map<PickHead, Map<string, PickGroup>>(heads.map(h => [h, new Map()]));
  const ownByGroup = new Map<string, Field[]>();
  for (const o of own) {
    const def = ownFieldDef(o);
    if (!def) continue;
    const list = ownByGroup.get(o.group);
    if (list) list.push(def); else ownByGroup.set(o.group, [def]);
  }
  const addable = (f: Field) => f.nature === 'expense' || f.nature === 'income';
  for (const f of FIELDS) {
    if (f.business && !business) continue;
    const head = headOf(f, out);
    if (!head) continue;
    const groups = sections.get(head)!;
    let g = groups.get(f.group);
    if (!g) groups.set(f.group, (g = { group: f.group, fields: [], canAdd: false }));
    g.fields.push(f);
  }
  for (const [head, groups] of sections) {
    for (const g of groups.values()) {
      // Your own under spending groups (and as refunds of them) and income groups.
      g.canAdd = (head === 'spend' || head === 'in') && g.fields.every(addable);
      const mine = ownByGroup.get(g.group);
      if (mine && (head === 'spend' || head === 'in' || head === 'refund') && g.fields.every(addable)) g.fields.push(...mine);
    }
  }
  return heads.map(head => ({ head, label: PICK_HEAD_LABEL[head], groups: [...sections.get(head)!.values()] }));
}

/** The head a picker opens on for an entry: where its field sits, or the first for its direction. */
export function startHead(field: Field | undefined, out: boolean): PickHead {
  return (field && headOf(field, out)) || (out ? 'spend' : 'in');
}
