import React, { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Card, SectionTitle } from '../ui/Paper';
import { Denim, DenimFigure, DenimLabel, Pocket } from '../ui/Denim';
import { groupTitle, memberOf } from '../../services/hub';
import type { HubGroupState } from '../../services/hubStore';
import { dayText, groupCsv, groupSummary, groupSummaryHtml, leftMark, monthLabel } from '../../services/hubSummary';
import { exportFile } from '../../utils/exportFile';
import { IS_WEB } from '../../utils/platform';
import { localDay } from '../../utils/dates';
import { useBackHandler } from '../../utils/backStack';
import { done, tick } from '../../utils/haptics';
import { Avatar, money, moneyWhole, secondaryButton, who } from './common';
import { categoryIcon } from './icons';

/** A file name's safe part: "goa-trip". */
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'group';

/**
 * A group's summary (3 Dec 2026 review): what it spent, where each person
 * stands, by category and by month; exported as a spreadsheet, or as a page
 * to print or save as a PDF (services/hubSummary.ts).
 */
const GroupSummary: React.FC<{ uid: string; state: HubGroupState; onClose: () => void }> = ({ uid, state, onClose }) => {
  const { group, items } = state;
  const me = memberOf(group, uid);
  const s = useMemo(() => groupSummary(group, items, uid), [group, items, uid]);
  const mine = s.byPerson.find(p => p.you);
  const [busy, setBusy] = useState<null | 'csv' | 'pdf'>(null);
  const [note, setNote] = useState<string | null>(null);
  useBackHandler(true, onClose);

  const title = groupTitle(group, uid);
  const file = `splitz-${slug(title)}-${localDay()}`;
  const topCategory = Math.max(1, ...s.byCategory.map(c => c.amount));
  const topMonth = Math.max(1, ...s.byMonth.map(m => m.amount));

  const csv = async () => {
    tick();
    setBusy('csv');
    setNote(null);
    try {
      // The byte-order mark lets Excel read names in any script.
      const how = await exportFile(`${file}.csv`, 'text/csv;charset=utf-8;', `﻿${groupCsv(group, items)}`);
      done();
      setNote(how === 'shared' ? 'Pick where to save the spreadsheet.' : 'Spreadsheet downloaded.');
    } catch {
      setNote('That didn\'t export. Try again.');
    }
    setBusy(null);
  };

  const pdf = async () => {
    tick();
    setBusy('pdf');
    setNote(null);
    try {
      const html = groupSummaryHtml(group, items, uid);
      if (IS_WEB) {
        // The page opens in a new tab with the print dialog: Save as PDF there.
        const printing = html.replace('</body>', '<script>addEventListener("load",()=>setTimeout(()=>print(),400))</script></body>');
        const url = URL.createObjectURL(new Blob([printing], { type: 'text/html' }));
        const tab = window.open(url, '_blank');
        setTimeout(() => URL.revokeObjectURL(url), 60_000);
        if (!tab) {
          await exportFile(`${file}.html`, 'text/html;charset=utf-8;', html);
          setNote('Summary downloaded: open it, then print it to save a PDF.');
        } else {
          setNote('In the print window, choose Save as PDF.');
        }
      } else {
        await exportFile(`${file}.html`, 'text/html;charset=utf-8;', html);
        setNote('Open the summary from where you saved it, then print it to save a PDF.');
      }
      done();
    } catch {
      setNote('That didn\'t export. Try again.');
    }
    setBusy(null);
  };

  return createPortal(
    <div className="fixed inset-0 z-[90] bg-zen-bg overflow-y-auto" data-noswipe role="dialog" aria-modal="true" aria-labelledby="hub-summary-title">
      <div className="max-w-[430px] md:max-w-2xl lg:max-w-4xl mx-auto min-h-full">
        <div className="flex items-center gap-2 px-5 pt-[calc(1.5rem_+_var(--sat))] pb-3 sticky top-0 bg-zen-bg/90 backdrop-blur-md z-10">
          <button onClick={onClose} className="w-10 h-10 -ml-2 flex items-center justify-center rounded-full hover:bg-white/70" aria-label="Close the summary">
            <span className="material-symbols-outlined text-[24px] text-premium-charcoal" aria-hidden="true">arrow_back</span>
          </button>
          <div className="min-w-0 flex-1">
            <h2 id="hub-summary-title" className="font-display font-bold text-[22px] text-premium-charcoal truncate">Summary</h2>
            <p className="text-[12px] text-muted-taupe truncate">
              {title}{s.from && s.to ? ` · ${s.from === s.to ? dayText(s.from) : `${dayText(s.from)} to ${dayText(s.to)}`}` : ''}
            </p>
          </div>
        </div>

        <div className="px-5 pb-16 grid grid-cols-1 lg:grid-cols-12 gap-5 lg:items-start">
          <div className="lg:col-span-7 space-y-5 min-w-0">
            <Denim aria-label="What the group spent">
              <DenimLabel className="tracking-wide">The group spent</DenimLabel>
              <DenimFigure className="mt-4">{money(s.spent)}</DenimFigure>
              <div className="grid grid-cols-2 gap-2.5 mt-5">
                <Pocket label="Expenses" icon="receipt_long" value={String(s.expenses)} note={s.settled ? `${moneyWhole(s.settled)} settled up` : 'Nothing settled yet'} />
                <Pocket label="Your share" icon="person" value={moneyWhole(mine?.share ?? 0)} note={`You paid ${moneyWhole(mine?.paid ?? 0)}`} />
              </div>
            </Denim>

            <section aria-labelledby="sum-people">
              <SectionTitle as="h3"><span id="sum-people">Where each person stands</span></SectionTitle>
              <Card flush>
                <ul className="divide-y divide-black/[0.04]">
                  {s.byPerson.map(p => (
                    <li key={p.id} className="flex items-center gap-3 px-5 py-3.5">
                      <Avatar name={p.name} joined={!!group.members[p.id]?.uid} size={34} />
                      <span className="min-w-0 flex-1">
                        <span className="block text-[14px] font-semibold text-premium-charcoal truncate">{who(group, p.id, me)}{leftMark(p.name, p.left)}</span>
                        <span className="block text-[12px] text-muted-taupe tabular-nums truncate">
                          Paid {money(p.paid)} · share {money(p.share)}{p.sent ? ` · settled ${money(p.sent)}` : ''}
                        </span>
                      </span>
                      <span className={`text-[13px] font-semibold text-right tabular-nums shrink-0 ${p.net > 0 ? 'text-sage' : p.net < 0 ? 'text-rose' : 'text-muted-taupe'}`}>
                        {p.net > 0 ? <>is owed<span className="block text-[15px]">{money(p.net)}</span></> : p.net < 0 ? <>owes<span className="block text-[15px]">{money(p.net)}</span></> : 'settled'}
                      </span>
                    </li>
                  ))}
                </ul>
              </Card>
              {s.pending > 0 && (
                <p className="text-[12px] text-muted-taupe mt-2 px-1">
                  {s.pending} UPI {s.pending === 1 ? 'payment is' : 'payments are'} waiting to be confirmed, and not counted yet.
                </p>
              )}
            </section>
          </div>

          <div className="lg:col-span-5 space-y-5 min-w-0">
            <section aria-labelledby="sum-cats">
              <SectionTitle as="h3"><span id="sum-cats">By category</span></SectionTitle>
              <Card>
                {s.byCategory.length === 0 ? <p className="text-[14px] text-muted-taupe">No expenses yet.</p> : (
                  <ul className="space-y-3.5">
                    {s.byCategory.map(c => (
                      <li key={c.category}>
                        <div className="flex items-center gap-2.5">
                          <span className="material-symbols-outlined icon-fill text-[18px] text-sage" aria-hidden="true">{categoryIcon(c.category)}</span>
                          <span className="flex-1 min-w-0 text-[14px] font-semibold text-premium-charcoal truncate">{c.category}</span>
                          <span className="text-[13px] font-semibold tabular-nums text-premium-charcoal">{money(c.amount)}</span>
                        </div>
                        <div className="h-2 rounded-full bg-premium-charcoal/[0.06] mt-1.5 overflow-hidden" aria-hidden="true">
                          <div className="h-full rounded-full bg-sage/70" style={{ width: `${Math.max(2, Math.round((c.amount / topCategory) * 100))}%` }} />
                        </div>
                        <p className="text-[11px] text-muted-taupe mt-1">
                          {c.count} {c.count === 1 ? 'expense' : 'expenses'} · {s.spent ? Math.round((c.amount / s.spent) * 100) : 0}% of the total
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
            </section>

            {s.byMonth.length > 1 && (
              <section aria-labelledby="sum-months">
                <SectionTitle as="h3"><span id="sum-months">By month</span></SectionTitle>
                <Card>
                  <ul className="space-y-3">
                    {s.byMonth.map(m => (
                      <li key={m.month}>
                        <div className="flex items-baseline justify-between gap-3">
                          <span className="text-[14px] font-semibold text-premium-charcoal">{monthLabel(m.month)}</span>
                          <span className="text-[13px] font-semibold tabular-nums text-premium-charcoal">{money(m.amount)}</span>
                        </div>
                        <div className="h-2 rounded-full bg-premium-charcoal/[0.06] mt-1.5 overflow-hidden" aria-hidden="true">
                          <div className="h-full rounded-full bg-sand" style={{ width: `${Math.max(2, Math.round((m.amount / topMonth) * 100))}%` }} />
                        </div>
                      </li>
                    ))}
                  </ul>
                </Card>
              </section>
            )}

            <section aria-labelledby="sum-export">
              <SectionTitle as="h3"><span id="sum-export">Export</span></SectionTitle>
              <Card className="space-y-2.5">
                <p className="text-[13px] text-muted-taupe">For the group's records, or to send round: every expense and settlement with each person's share.</p>
                <button onClick={csv} disabled={busy !== null} className={secondaryButton}>
                  <span className="material-symbols-outlined text-[20px] text-sage" aria-hidden="true">table_view</span>
                  {busy === 'csv' ? 'Exporting…' : 'Spreadsheet (CSV)'}
                </button>
                <button onClick={pdf} disabled={busy !== null} className={secondaryButton}>
                  <span className="material-symbols-outlined text-[20px] text-sage" aria-hidden="true">picture_as_pdf</span>
                  {busy === 'pdf' ? 'Preparing…' : IS_WEB ? 'Print or save as PDF' : 'Summary to print or save as PDF'}
                </button>
                {note && <p className="text-[13px] text-sage font-semibold" role="status">{note}</p>}
              </Card>
            </section>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
};

export default GroupSummary;
