import React, { useMemo, useState } from 'react';
import { useWallet } from '../../context/WalletContext';
import { TransactionType, type Transaction } from '../../types';
import { linkCandidates } from '../../services/hubLedger';
import { prettyMerchant } from '../../services/analyticsService';
import { db } from '../../services/firebase';
import { memberOf, type HubItem } from '../../services/hub';
import { confirmSettlement, deleteItem, type HubGroupState } from '../../services/hubStore';
import { done, removed, tick } from '../../utils/haptics';
import { Label, Sheet, dayLabel, money, onDay, primaryButton, secondaryButton, who, whoLower, writeError, written } from './common';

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

  // The payment in your wallet, when it was yours to make or to get: linked,
  // it's money paid back, neither spending nor income.
  const { storedTransactions, editTransaction, formatEntry, hubSharesOn } = useWallet();
  const mine = item.paidBy === me ? 'paid' : to === me ? 'got' : null;
  const linked = useMemo(
    () => storedTransactions.find(t => t.hub?.kind === 'settle' && t.hub.item === item.id && t.hub.group === group.id) ?? null,
    [storedTransactions, item.id, group.id],
  );
  const candidates = useMemo(() => (mine && !linked && !item.deleted
    ? linkCandidates(storedTransactions, { amount: item.amount / 100, date: item.date, type: mine === 'paid' ? TransactionType.EXPENSE : TransactionType.INCOME }).slice(0, 3)
    : []), [mine, linked, item, storedTransactions]);
  const link = (t: Transaction | null) => {
    tick();
    if (t) void editTransaction(t.id, { hub: { group: group.id, item: item.id, kind: 'settle' } });
    else if (linked) void editTransaction(linked.id, { hub: undefined });
  };
  const why = mine === 'got'
    ? "so it isn't counted as income"
    : hubSharesOn ? "so it isn't counted as spending again: your shares already are" : "so it's marked as paying a friend back";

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
      {mine && (linked || candidates.length > 0) && (
        <div className="mb-5">
          <Label>In your wallet</Label>
          {linked ? (
            <div className="flex items-center gap-3 bg-zen-bg rounded-2xl px-4 py-3">
              <span className="material-symbols-outlined text-sage text-[22px]" aria-hidden="true">link</span>
              <span className="flex-1 min-w-0 text-[13px] text-premium-charcoal">
                Linked to {linked.merchant ? `${prettyMerchant(linked.merchant)}, ` : ''}{formatEntry(linked)} {onDay(linked.date.slice(0, 10))}, {why}.
              </span>
              <button onClick={() => link(null)} className="text-[13px] font-semibold text-rose shrink-0">Unlink</button>
            </div>
          ) : (
            <>
              <ul className="space-y-2">
                {candidates.map(t => (
                  <li key={t.id} className="flex items-center gap-3 bg-zen-bg rounded-2xl px-4 py-3">
                    <span className="flex-1 min-w-0 text-[13px] text-premium-charcoal">
                      {t.merchant ? `${prettyMerchant(t.merchant)}, ` : ''}{formatEntry(t)} {onDay(t.date.slice(0, 10))}
                    </span>
                    <button onClick={() => link(t)} className="text-[13px] font-semibold text-sage shrink-0">Link it</button>
                  </li>
                ))}
              </ul>
              <p className="mt-1.5 text-[12px] text-muted-taupe">Is one of these this payment? Link it {why}.</p>
            </>
          )}
        </div>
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
