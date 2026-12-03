import React, { useState } from 'react';
import { Card, SectionTitle } from '../ui/Paper';
import { dayLabel, money } from '../hub/common';
import { TAX_GROUPS, type TaxKey, type TaxPack } from '../../services/taxPack';
import { tick } from '../../utils/haptics';

/**
 * A year's tax pack, line by line in its groups (services/taxPack.ts): each
 * line's section, how many entries were found and their total; a line opens
 * to its note and its entries. For the person a share is for (Shared's Tax
 * pack) and, from 1.13.0, an HUF's own Books.
 */
export const TaxPackLines: React.FC<{ pack: TaxPack }> = ({ pack }) => {
  const [open, setOpen] = useState<TaxKey | null>(null);
  return (
    <>
      {TAX_GROUPS.map(g => {
        const lines = pack.lines.filter(l => l.group === g.group);
        // A pack read from entries has no TDS lines; one from the ledger, only the kinds with some.
        if (lines.length === 0) return null;
        return (
          <section key={g.group} aria-label={g.title}>
            <SectionTitle as="h3">{g.title}</SectionTitle>
            {g.note && <p className="text-[12px] text-muted-taupe -mt-2 mb-2">{g.note}</p>}
            <Card flush>
              <ul>
                {lines.map(l => {
                  const expanded = open === l.key;
                  const found = l.entries.length;
                  return (
                    <li key={l.key} className="border-b border-black/[0.04] last:border-0">
                      <button
                        onClick={() => { tick(); setOpen(expanded ? null : l.key); }}
                        aria-expanded={expanded}
                        className="w-full text-left px-5 py-3 flex items-start gap-3 hover:bg-black/[0.015]"
                      >
                        <span className="min-w-0 flex-1">
                          <span className={`block text-[14px] font-semibold ${found ? 'text-premium-charcoal' : 'text-muted-taupe'}`}>{l.title}</span>
                          <span className="block text-[12px] text-muted-taupe">
                            {l.section ? `${l.section} · ` : ''}{found ? `${found} ${found === 1 ? 'entry' : 'entries'}` : 'None found'}
                          </span>
                        </span>
                        <span className={`text-[14px] font-semibold tabular-nums shrink-0 ${found ? 'text-premium-charcoal' : 'text-muted-taupe'}`}>{found ? money(l.total) : '—'}</span>
                        <span className="material-symbols-outlined text-[20px] text-muted-taupe shrink-0" aria-hidden="true">{expanded ? 'expand_less' : 'expand_more'}</span>
                      </button>
                      {expanded && (
                        <div className="px-5 pb-4 space-y-2">
                          <p className="text-[12px] text-muted-taupe">{l.note}</p>
                          {found > 0 && (
                            <ul className="rounded-2xl bg-zen-bg border border-black/[0.05] divide-y divide-black/[0.05]">
                              {l.entries.map(({ e, why }) => (
                                <li key={`${l.key}-${e.id}`} className="px-3 py-2 flex items-baseline justify-between gap-3">
                                  <span className="min-w-0">
                                    <span className="block text-[13px] text-premium-charcoal truncate">{e.p}</span>
                                    <span className="block text-[11px] text-muted-taupe">{dayLabel(e.d)} · {why ?? e.c}{e.ac ? ` · ${e.ac}` : ''}</span>
                                  </span>
                                  <span className="text-[13px] tabular-nums text-premium-charcoal shrink-0">{money(e.a)}</span>
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </Card>
          </section>
        );
      })}
    </>
  );
};
