import React, { useState } from 'react';
import { db } from '../../services/firebase';
import { cleanUpi, type HubGroup } from '../../services/hub';
import { setYourUpi, yourUpi } from '../../services/hubStore';
import { done, tick } from '../../utils/haptics';
import { Label, Sheet, fieldClass, primaryButton, secondaryButton, writeError, written } from './common';

/**
 * Your UPI ID, so friends can pay you back from their UPI app. It's shown to
 * the people in your groups only, and only you can change it.
 */
const UpiSheet: React.FC<{ uid: string; groups: HubGroup[]; onClose: () => void }> = ({ uid, groups, onClose }) => {
  const current = yourUpi(groups, uid);
  const [text, setText] = useState(current ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const upi = cleanUpi(text);
  const changed = (upi ?? '') !== (current ?? '');

  const save = async (value: string | null) => {
    setBusy(true);
    setError(null);
    try {
      await written(setYourUpi(db, uid, groups, value));
      done();
      onClose();
    } catch (e) {
      setError(writeError(e));
      setBusy(false);
    }
  };

  return (
    <Sheet title="Your UPI ID" icon="qr_code_2" onClose={onClose} busy={busy}>
      <div className="space-y-4">
        <div>
          <Label htmlFor="hub-upi">UPI ID</Label>
          <input
            id="hub-upi"
            value={text}
            onChange={e => setText(e.target.value)}
            placeholder="yourname@okbank"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            inputMode="email"
            className={fieldClass}
            aria-invalid={text.trim() !== '' && !upi}
            aria-describedby="hub-upi-help"
          />
          {text.trim() !== '' && !upi && <p className="mt-1.5 text-[12px] text-rose font-semibold">That doesn't look like a UPI ID (name@bank).</p>}
        </div>
        <p id="hub-upi-help" className="text-[12px] text-muted-taupe">
          Friends in your groups see it, so "Settle up" can open their UPI app to pay you. Nobody else sees it, and only you can change it.
        </p>
        {error && <p className="text-[13px] text-rose font-semibold" role="alert">{error}</p>}
        <button onClick={() => upi && save(upi)} disabled={!upi || !changed || busy} className={primaryButton}>
          {busy ? 'Saving…' : 'Save'}
        </button>
        {current && (
          <button onClick={() => { tick(); save(null); }} disabled={busy} className={secondaryButton}>
            Remove it
          </button>
        )}
      </div>
    </Sheet>
  );
};

export default UpiSheet;
