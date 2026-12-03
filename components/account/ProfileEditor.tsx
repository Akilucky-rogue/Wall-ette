import React, { useId, useState } from 'react';
import {
  cleanGstin, DOES, DOES_DETAIL, DOES_NAMES, FORM_NAMES, FORMS, gstinProblem, invoicesByDefault, PROFILE_LIMITS,
  RELATION_NAMES, RELATIONS, TYPE_DETAIL, TYPE_ICONS, TYPE_NAMES, TYPES,
  type ProfileDetails, type ProfileType,
} from '../../services/profileTypes';
import { CheckRow, ChipChoice, RadioCard } from '../ui/Choice';
import { fieldClass, Label, primaryButton } from '../hub/common';

/**
 * A profile's type and details (from 1.13.0, services/profileTypes.ts), for
 * adding one or changing it: a family member's relation and allowance; a
 * business's work, form, GSTIN and invoices; an HUF's karta.
 */

/** Rupees as typed to paise, or null when it isn't an amount. */
const toPaise = (s: string): number | null => {
  const t = s.replace(/[,\s₹]/g, '');
  if (!t) return 0;
  if (!/^\d+(\.\d{0,2})?$/.test(t)) return null;
  return Math.round(Number(t) * 100);
};
const rupeesText = (paise: number | undefined): string => (paise ? String(paise % 100 ? (paise / 100).toFixed(2) : paise / 100) : '');

const PICK_NAMES: Record<ProfileType, string> = { family: 'Someone in your family', business: 'A business', huf: 'A Hindu Undivided Family (HUF)' };

/** The first step of adding: which kind of wallet. */
export const ProfileTypePicker: React.FC<{ onPick: (type: ProfileType) => void }> = ({ onPick }) => (
  <div className="space-y-2" role="list">
    {TYPES.map(t => (
      <button
        key={t}
        type="button"
        role="listitem"
        onClick={() => onPick(t)}
        className="w-full text-left flex items-start gap-3 rounded-2xl border border-black/[0.06] bg-zen-bg hover:bg-sage-light/30 px-4 py-3.5 transition-colors"
      >
        <span className="w-10 h-10 rounded-2xl bg-white border border-black/[0.04] flex items-center justify-center shrink-0">
          <span className="material-symbols-outlined text-sage text-[22px]" aria-hidden="true">{TYPE_ICONS[t]}</span>
        </span>
        <span className="flex-1 min-w-0">
          <span className="block font-semibold text-[15px] text-premium-charcoal">{PICK_NAMES[t]}</span>
          <span className="block text-[13px] text-muted-taupe mt-0.5">{TYPE_DETAIL[t]}</span>
        </span>
        <span className="material-symbols-outlined text-muted-taupe self-center" aria-hidden="true">chevron_right</span>
      </button>
    ))}
  </div>
);

export const ProfileEditor: React.FC<{
  initial: ProfileDetails;
  /** Words on the save button. */
  saveText: string;
  busyText: string;
  busy: boolean;
  /** Whether the type can change here (editing a profile; adding picks it first). */
  typeChangeable?: boolean;
  onSave: (details: ProfileDetails) => void;
}> = ({ initial, saveText, busyText, busy, typeChangeable = false, onSave }) => {
  const id = useId();
  const [d, setD] = useState<ProfileDetails>(initial);
  const [allowanceText, setAllowanceText] = useState(rupeesText(initial.allowance));
  const [gstinText, setGstinText] = useState(initial.gstin ?? '');
  // Invoices follow what the business does until chosen by hand.
  const [invoicesSet, setInvoicesSet] = useState(initial.invoices !== undefined);
  const [problem, setProblem] = useState<string | null>(null);
  const set = (change: Partial<ProfileDetails>) => { setD(x => ({ ...x, ...change })); setProblem(null); };

  const setType = (type: ProfileType) => {
    if (type === d.type) return;
    set(type === 'business'
      ? { type, does: d.does ?? 'freelance', form: d.form ?? 'proprietorship', invoices: d.invoices ?? invoicesByDefault(d.does ?? 'freelance') }
      : { type });
  };

  const save = () => {
    const out: ProfileDetails = { name: d.name, type: d.type };
    if (d.type === 'family') {
      const allowance = toPaise(allowanceText);
      if (allowance === null) { setProblem('Type the allowance in rupees, like 2000.'); return; }
      if (allowance > PROFILE_LIMITS.allowance) { setProblem('An allowance is up to ₹10,00,000 a month.'); return; }
      if (d.relation) out.relation = d.relation;
      if (allowance) out.allowance = allowance;
    } else if (d.type === 'business') {
      const gstin = cleanGstin(gstinText);
      if (gstin) {
        const why = gstinProblem(gstin);
        if (why) { setProblem(why); return; }
      }
      out.does = d.does ?? 'other';
      out.form = d.form ?? 'proprietorship';
      out.invoices = invoicesSet ? !!d.invoices : invoicesByDefault(out.does);
      if (gstin) out.gstin = gstin;
    } else if (d.karta?.trim()) {
      out.karta = d.karta;
    }
    if (!out.name.trim()) { setProblem('Give it a name.'); return; }
    onSave(out);
  };

  const nameLabel = d.type === 'business' ? 'Business name' : d.type === 'huf' ? "The HUF's name" : 'Their name';
  const namePlaceholder = d.type === 'business' ? 'Northwind Studio' : d.type === 'huf' ? 'Rao HUF' : 'Amma, Riya';

  return (
    <div className="space-y-4">
      {typeChangeable && (
        <div>
          <p className="block text-[10px] uppercase tracking-widest text-muted-taupe font-bold mb-1.5">Kind of wallet</p>
          <ChipChoice value={d.type} options={TYPES} names={TYPE_NAMES} onPick={setType} label="Kind of wallet" />
        </div>
      )}

      <div>
        <Label htmlFor={`${id}-name`}>{nameLabel}</Label>
        <input id={`${id}-name`} value={d.name} onChange={e => set({ name: e.target.value })} maxLength={PROFILE_LIMITS.name} placeholder={namePlaceholder} className={fieldClass} />
      </div>

      {d.type === 'family' && (
        <>
          <div>
            <p className="block text-[10px] uppercase tracking-widest text-muted-taupe font-bold mb-1.5">Who they are to you</p>
            <ChipChoice value={d.relation} options={RELATIONS} names={RELATION_NAMES} onPick={relation => set({ relation })} label="Who they are to you" />
          </div>
          <div>
            <Label htmlFor={`${id}-allowance`}>Monthly allowance, if any</Label>
            <div className="relative">
              <span className="absolute left-4 top-1/2 -translate-y-1/2 text-[15px] text-muted-taupe" aria-hidden="true">₹</span>
              <input
                id={`${id}-allowance`}
                inputMode="decimal"
                value={allowanceText}
                onChange={e => { setAllowanceText(e.target.value); setProblem(null); }}
                placeholder="None"
                aria-describedby={`${id}-allowance-hint`}
                className={`${fieldClass} pl-8 tabular-nums`}
              />
            </div>
            <p id={`${id}-allowance-hint`} className="text-[12px] text-muted-taupe mt-1.5">Their wallet's Home shows how much is left of it each month.</p>
          </div>
        </>
      )}

      {d.type === 'business' && (
        <>
          <fieldset>
            <legend className="block text-[10px] uppercase tracking-widest text-muted-taupe font-bold mb-1.5">What it does</legend>
            <div role="radiogroup" className="space-y-2">
              {DOES.map(does => (
                <RadioCard key={does} on={d.does === does} title={DOES_NAMES[does]} detail={DOES_DETAIL[does] || undefined} onPick={() => set(invoicesSet ? { does } : { does, invoices: invoicesByDefault(does) })} />
              ))}
            </div>
          </fieldset>
          <div>
            <p className="block text-[10px] uppercase tracking-widest text-muted-taupe font-bold mb-1.5">How it's set up</p>
            <ChipChoice value={d.form} options={FORMS} names={FORM_NAMES} onPick={form => set({ form })} label="How it's set up" />
          </div>
          <div>
            <Label htmlFor={`${id}-gstin`}>GSTIN, if it has one</Label>
            <input
              id={`${id}-gstin`}
              value={gstinText}
              onChange={e => { setGstinText(e.target.value.toUpperCase()); setProblem(null); }}
              onBlur={() => { const g = cleanGstin(gstinText); if (g) setProblem(gstinProblem(g)); }}
              maxLength={20}
              autoCapitalize="characters"
              spellCheck={false}
              placeholder="27ABCDE1234F1Z5"
              className={`${fieldClass} font-mono tracking-wide`}
            />
          </div>
          <CheckRow
            on={invoicesSet ? !!d.invoices : invoicesByDefault(d.does ?? 'other')}
            title="Keep invoices"
            detail="What clients were billed, and what they still owe"
            onToggle={() => { const on = invoicesSet ? !!d.invoices : invoicesByDefault(d.does ?? 'other'); setInvoicesSet(true); set({ invoices: !on }); }}
          />
        </>
      )}

      {d.type === 'huf' && (
        <div>
          <Label htmlFor={`${id}-karta`}>The karta's name, if you like</Label>
          <input id={`${id}-karta`} value={d.karta ?? ''} onChange={e => set({ karta: e.target.value })} maxLength={PROFILE_LIMITS.karta} placeholder="Who runs it" className={fieldClass} />
        </div>
      )}

      {problem && <p role="alert" className="text-[13px] text-rose">{problem}</p>}
      <button type="button" onClick={save} disabled={busy || !d.name.trim()} className={primaryButton}>
        {busy ? busyText : saveText}
      </button>
    </div>
  );
};
