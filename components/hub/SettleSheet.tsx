import React, { useState } from 'react';
import { Segmented } from '../ui/Paper';
import { db } from '../../services/firebase';
import { activeMembers, memberOf, toPaise, upiPayLink, type MemberId } from '../../services/hub';
import { recordSettlement, type HubGroupState } from '../../services/hubStore';
import { skipLockOnce } from '../../utils/externalFlow';
import { localDay } from '../../utils/dates';
import { done, tick } from '../../utils/haptics';
import { Avatar, Label, Sheet, fieldClass, money, primaryButton, who, writeError, written } from './common';

export interface SettleStart { from?: MemberId; to?: MemberId; amount?: number }

type Method = 'upi' | 'cash' | 'other';

/**
 * Settling up: one member pays another. Paying by UPI opens your UPI app with
 * the friend's UPI ID and the amount; it counts once they confirm the money
 * arrived. Cash and other payments count at once.
 */
const SettleSheet: React.FC<{
  uid: string;
  state: HubGroupState;
  start: SettleStart;
  onClose: () => void;
}> = ({ uid, state, start, onClose }) => {
  const { group } = state;
  const me = memberOf(group, uid);
  const people = activeMembers(group);
  const [from, setFrom] = useState<MemberId>(start.from ?? me ?? people[0]);
  const [to, setTo] = useState<MemberId>(start.to ?? people.find(id => id !== (start.from ?? me)) ?? people[1]);
  const [amountText, setAmountText] = useState(start.amount ? ((start.amount % 100 ? (start.amount / 100).toFixed(2) : String(start.amount / 100))) : '');
  const payee = group.members[to];
  const canUpi = from === me && !!payee?.upi;
  const [method, setMethod] = useState<Method>(canUpi ? 'upi' : 'cash');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const amount = toPaise(amountText);
  const valid = amount !== null && amount > 0 && from !== to;
  const useMethod: Method = method === 'upi' && !canUpi ? 'cash' : method;

  const swap = () => { tick(); setFrom(to); setTo(from); };

  const record = async () => {
    if (!valid || amount === null) return;
    setBusy(true);
    setError(null);
    try {
      // A UPI payment you make waits for them; one made to you (or cash) counts now.
      const status = useMethod === 'upi' && to !== me ? 'pending' : 'confirmed';
      const saving = recordSettlement(db, uid, group.id, { amount, date: localDay(), paidBy: from, to, method: useMethod, status });
      if (useMethod === 'upi' && payee?.upi) {
        skipLockOnce();
        window.open(upiPayLink({ name: payee.name, upi: payee.upi }, amount, `Wall·ette: ${group.name}`), '_blank');
      }
      await written(saving);
      done();
      onClose();
    } catch (e) {
      setError(writeError(e));
      setBusy(false);
    }
  };

  const pick = (label: string, value: MemberId, onPick: (id: MemberId) => void, not: MemberId) => (
    <div>
      <Label>{label}</Label>
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={label}>
        {people.filter(id => id !== not).map(id => (
          <button
            key={id}
            role="radio"
            aria-checked={value === id}
            onClick={() => { tick(); onPick(id); }}
            className={`flex items-center gap-2 pl-1.5 pr-3.5 py-1.5 rounded-full border text-[14px] font-semibold transition-colors ${
              value === id ? 'bg-sage text-white border-sage' : 'bg-white border-black/[0.08] text-premium-charcoal'
            }`}
          >
            <Avatar name={group.members[id].name} joined={!!group.members[id].uid} size={26} />
            {who(group, id, me)}
          </button>
        ))}
      </div>
    </div>
  );

  return (
    <Sheet title="Settle up" icon="handshake" onClose={onClose} busy={busy}>
      <div className="space-y-4">
        {pick('Who paid', from, (id) => { setFrom(id); if (id === to) setTo(people.find(p => p !== id) ?? to); }, '')}
        <div className="flex justify-center">
          <button onClick={swap} className="w-9 h-9 rounded-full bg-sage-light text-sage flex items-center justify-center" aria-label="Swap who paid and who was paid">
            <span className="material-symbols-outlined text-[20px]" aria-hidden="true">swap_vert</span>
          </button>
        </div>
        {pick('Paid to', to, setTo, from)}
        <div>
          <Label htmlFor="hub-settle-amount">Amount</Label>
          <div className="relative">
            <span className="absolute left-4 top-1/2 -translate-y-1/2 text-muted-taupe text-[15px]" aria-hidden="true">₹</span>
            <input id="hub-settle-amount" inputMode="decimal" value={amountText} onChange={e => setAmountText(e.target.value.replace(/[^\d.,]/g, ''))} placeholder="0" className={`${fieldClass} pl-8 font-semibold tabular-nums`} />
          </div>
        </div>
        <div>
          <Label>How</Label>
          <Segmented
            options={[{ value: 'upi', label: 'UPI' }, { value: 'cash', label: 'Cash' }, { value: 'other', label: 'Other' }] as const}
            value={useMethod}
            onChange={(m) => { tick(); setMethod(m); }}
            label="How it was paid"
          />
          {method === 'upi' && !canUpi && (
            <p className="mt-2 text-[12px] text-muted-taupe">
              {from !== me
                ? 'Only the person paying can pay by UPI from here. Record it as Cash or Other.'
                : `${payee?.name ?? 'They'} hasn't added a UPI ID yet.`}
            </p>
          )}
          {useMethod === 'upi' && (
            <p className="mt-2 text-[12px] text-muted-taupe">
              Opens your UPI app to pay {payee?.name} at {payee?.upi}. It counts once they confirm the money arrived.
            </p>
          )}
        </div>
        {error && <p className="text-[13px] text-rose font-semibold" role="alert">{error}</p>}
        <button onClick={record} disabled={!valid || busy} className={primaryButton}>
          {busy ? 'Saving…' : useMethod === 'upi' ? `Pay ${amount ? money(amount) : ''} by UPI` : 'Record payment'}
        </button>
      </div>
    </Sheet>
  );
};

export default SettleSheet;
