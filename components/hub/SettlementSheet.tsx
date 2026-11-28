import React, { useState } from 'react';
import { db } from '../../services/firebase';
import { memberOf, type HubItem } from '../../services/hub';
import { confirmSettlement, deleteItem, type HubGroupState } from '../../services/hubStore';
import { done, removed } from '../../utils/haptics';
import { Sheet, dayLabel, money, primaryButton, secondaryButton, who, whoLower, writeError, written } from './common';

/**
 * One settlement: who paid whom, how and when. A UPI payment waiting for the
 * person paid can be confirmed by them (or, if they haven't joined, by
 * whoever recorded it). Anyone in the group can delete or restore it.
 */
const SettlementSheet: React.FC<{
  uid: string;
  state: HubGroupState;
  item: HubItem;
  onClose: () => void;
}> = ({ uid, state, item, onClose }) => {
  const { group } = state;
  const me = memberOf(group, uid);
  const to = item.to ?? '';
  const payee = group.members[to];
  const pending = item.status === 'pending' && !item.deleted;
  const canConfirm = pending && (payee?.uid === uid || (!payee?.uid && item.createdBy === uid));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const act = async (p: Promise<unknown>, ok: () => void) => {
    setBusy(true);
    setError(null);
    try {
      await written(p);
      ok();
      onClose();
    } catch (e) {
      setError(writeError(e));
      setBusy(false);
    }
  };

  return (
    <Sheet title={item.deleted ? 'Deleted payment' : pending ? 'Waiting to be confirmed' : 'Payment'} icon={item.method === 'upi' ? 'qr_code_2' : 'payments'} onClose={onClose} busy={busy}>
      <p className={`text-[16px] text-premium-charcoal ${item.deleted ? 'line-through text-muted-taupe' : ''}`}>
        <span className="font-semibold">{who(group, item.paidBy, me)}</span> paid <span className="font-semibold">{whoLower(group, to, me)}</span>
      </p>
      <p className="font-display font-bold text-[30px] tabular-nums text-premium-charcoal">{money(item.amount)}</p>
      <p className="text-[13px] text-muted-taupe mb-5">
        {dayLabel(item.date)} · {item.method === 'upi' ? 'by UPI' : item.method === 'cash' ? 'in cash' : 'another way'}
        {item.note ? ` · ${item.note}` : ''}
      </p>
      {pending && !canConfirm && (
        <p className="text-[13px] text-muted-taupe mb-4">It counts once {whoLower(group, to, me)} {to === me ? 'confirm' : 'confirms'} the money arrived.</p>
      )}
      {error && <p className="text-[13px] text-rose font-semibold mb-3" role="alert">{error}</p>}
      <div className="space-y-3">
        {canConfirm && (
          <button onClick={() => act(confirmSettlement(db, uid, group.id, item), done)} disabled={busy} className={primaryButton}>
            <span className="material-symbols-outlined text-[20px]" aria-hidden="true">check</span>
            {to === me ? 'I got it' : 'Confirm it arrived'}
          </button>
        )}
        <button onClick={() => act(deleteItem(db, uid, group.id, item, !item.deleted), removed)} disabled={busy} className={secondaryButton}>
          {item.deleted ? 'Restore payment' : 'Delete payment'}
        </button>
      </div>
    </Sheet>
  );
};

export default SettlementSheet;
