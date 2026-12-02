import React from 'react';
import { tick } from '../../utils/haptics';

/**
 * Choices in a sheet (from Shared, 1.13.0): one of a few, each with a line
 * saying what it means (RadioCard, in a role="radiogroup"), or a yes or no
 * (CheckRow).
 */
export const RadioCard: React.FC<{ on: boolean; title: string; detail?: string; onPick: () => void }> = ({ on, title, detail, onPick }) => (
  <button
    type="button"
    role="radio"
    aria-checked={on}
    onClick={() => { tick(); onPick(); }}
    className={`w-full text-left rounded-2xl border px-4 py-3 transition-colors ${on ? 'border-sage bg-sage-light/40' : 'border-black/[0.06] bg-zen-bg hover:bg-sage-light/20'}`}
  >
    <span className="flex items-center gap-2 font-semibold text-[15px] text-premium-charcoal">
      <span className={`material-symbols-outlined text-[20px] ${on ? 'text-sage' : 'text-muted-taupe'}`} aria-hidden="true">{on ? 'radio_button_checked' : 'radio_button_unchecked'}</span>
      {title}
    </span>
    {detail && <span className="block text-[13px] text-muted-taupe mt-0.5 pl-7">{detail}</span>}
  </button>
);

export const CheckRow: React.FC<{ on: boolean; title: string; detail?: string; onToggle: () => void }> = ({ on, title, detail, onToggle }) => (
  <button
    type="button"
    role="checkbox"
    aria-checked={on}
    onClick={() => { tick(); onToggle(); }}
    className={`w-full text-left flex items-center gap-3 rounded-2xl px-4 py-3 border transition-colors ${on ? 'bg-sage-light/40 border-sage' : 'bg-zen-bg border-black/[0.06]'}`}
  >
    <span className="flex-1 min-w-0">
      <span className="block text-[14px] font-semibold text-premium-charcoal truncate">{title}</span>
      {detail && <span className="block text-[12px] text-muted-taupe truncate">{detail}</span>}
    </span>
    <span className={`material-symbols-outlined text-[22px] ${on ? 'text-sage icon-fill' : 'text-muted-taupe/40'}`} aria-hidden="true">{on ? 'check_box' : 'check_box_outline_blank'}</span>
  </button>
);

/** Small choices in a row: one of a few short words (a relation, a firm's form). */
export const ChipChoice = <T extends string>({ value, options, names, onPick, label }: {
  value: T | undefined;
  options: readonly T[];
  names: Record<T, string>;
  onPick: (v: T) => void;
  label: string;
}) => (
  <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-2">
    {options.map(o => {
      const on = value === o;
      return (
        <button
          key={o}
          type="button"
          role="radio"
          aria-checked={on}
          onClick={() => { tick(); onPick(o); }}
          className={`px-3.5 py-2 rounded-full text-[13px] font-semibold border transition-colors ${on ? 'bg-sage text-white border-sage' : 'bg-zen-bg text-premium-charcoal border-black/[0.06] hover:bg-sage-light/30'}`}
        >
          {names[o]}
        </button>
      );
    })}
  </div>
);
