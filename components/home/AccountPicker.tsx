import React, { useEffect, useRef } from 'react';
import { accountChoices, type AccountAnchors } from '../../services/accounts';

/**
 * Which account an entry's money left or came into: chips for each bank
 * account and Cash (archived ones only when the entry is in one), and None.
 * Nothing shows while the wallet has no accounts.
 */
const AccountPicker: React.FC<{
  anchors: AccountAnchors;
  value: string;
  onChange: (key: string) => void;
  label: string;
  /** Chips in one row that scrolls sideways (New entry), or wrapping. */
  row?: boolean;
  className?: string;
}> = ({ anchors, value, onChange, label, row = false, className = '' }) => {
  const choices = accountChoices(anchors, value);
  const rowRef = useRef<HTMLDivElement>(null);
  // In one row, the chosen chip can sit past the edge: bring it into view.
  useEffect(() => {
    if (!row) return;
    const box = rowRef.current;
    const on = box?.querySelector<HTMLElement>('[aria-checked="true"]');
    if (!box || !on) return;
    const left = on.offsetLeft - box.offsetLeft;
    const right = left + on.offsetWidth;
    if (left < box.scrollLeft) box.scrollLeft = Math.max(0, left - 16);
    else if (right > box.scrollLeft + box.clientWidth) box.scrollLeft = right - box.clientWidth + 16;
  }, [row, value, choices.length]);
  if (choices.length === 0) return null;
  const chip = (key: string, text: string, icon: string, full = text) => {
    const on = value === key;
    return (
      <button
        key={key || 'none'}
        type="button"
        role="radio"
        aria-checked={on}
        aria-label={full}
        title={full !== text ? full : undefined}
        onClick={() => onChange(key)}
        className={`px-2.5 py-1.5 rounded-xl text-[12px] font-medium border whitespace-nowrap shrink-0 transition-all flex items-center gap-1 max-w-[220px] ${
          on ? 'bg-sage text-white border-sage shadow-sm' : 'bg-zen-bg text-premium-charcoal border-transparent hover:border-premium-charcoal/[0.12]'
        }`}
      >
        <span className="material-symbols-outlined text-[14px]" aria-hidden="true">{icon}</span>
        <span className="truncate">{text}</span>
      </button>
    );
  };
  return (
    <div className={className}>
      <p className="text-[11px] text-muted-taupe font-semibold mb-2" id="account-picker-label">{label}</p>
      <div
        ref={rowRef}
        role="radiogroup"
        aria-labelledby="account-picker-label"
        className={row ? 'flex gap-1.5 overflow-x-auto no-scrollbar -mx-4 px-4' : 'flex flex-wrap gap-1.5'}
      >
        {choices.map(c => chip(c.key, c.short, c.cash ? 'payments' : 'account_balance', c.label))}
        {chip('', 'None', 'remove')}
      </div>
    </div>
  );
};

export default AccountPicker;
