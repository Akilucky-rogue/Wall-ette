import { useCallback, useEffect, useRef, useState } from 'react';
import { doc, onSnapshot, setDoc } from 'firebase/firestore';
import { auth, db } from '../services/firebase';
import { sendToCloud } from '../services/cloudSaves';
import { personal } from '../services/thisComputer';
import { asLedgerSettings, EMPTY_LEDGER, type LedgerSettings } from '../services/ledger/ledgerSettings';
import { log } from '../utils/log';

/**
 * The wallet's ledger settings (1.15.0, services/ledger/ledgerSettings.ts):
 * this device's copy at once, then the cloud's, kept in step. `path` is the
 * wallet's settings folder ("users/<uid>/settings" or a profile's); `tag`
 * tells a profile's copy on this device from the account's.
 */
export function useLedgerSettings(uid: string | null, path: string | null, tag: string, live: boolean) {
  const [ledger, setLedger] = useState<LedgerSettings>(EMPTY_LEDGER);
  // The cloud's copy has been read (or there's none to read): changes made without being asked, like carrying
  // 1.14's budgets over, wait for it, so they never write over what another device saved.
  const [loaded, setLoaded] = useState(false);
  const ref = useRef<LedgerSettings>(EMPTY_LEDGER);
  const key = uid ? `ledger${tag}_${uid}` : null;

  const keep = useCallback((next: LedgerSettings) => {
    ref.current = next;
    setLedger(next);
    if (!key || !uid || auth.currentUser?.uid !== uid) return;
    try { personal().setItem(key, JSON.stringify(next)); } catch { /* full or private: the cloud has it */ }
  }, [key, uid]);

  useEffect(() => {
    ref.current = EMPTY_LEDGER;
    setLedger(EMPTY_LEDGER);
    setLoaded(false);
    if (!key) return;
    try {
      const saved = personal().getItem(key);
      if (saved) { const s = asLedgerSettings(JSON.parse(saved)); ref.current = s; setLedger(s); }
    } catch { /* unreadable: the cloud's copy follows */ }
    if (!path || !live) return;
    // Metadata changes too: the cloud confirming this device's copy changes nothing but fromCache.
    return onSnapshot(doc(db, `${path}/ledger`), { includeMetadataChanges: true }, snap => {
      if (snap.metadata.hasPendingWrites) return;
      if (!snap.metadata.fromCache) setLoaded(true);
      if (snap.exists()) {
        const next = asLedgerSettings(snap.data());
        if (JSON.stringify(next) !== JSON.stringify(ref.current)) keep(next);
      }
    }, e => log.warn('Ledger settings listener:', (e as { code?: string }).code || e.message));
  }, [key, path, live, keep]);

  /** Changes the settings: `change` gets the newest and returns the next; saved here and to the cloud. */
  const saveLedger = useCallback((change: (s: LedgerSettings) => LedgerSettings) => {
    const next = asLedgerSettings(change(ref.current));
    keep(next);
    if (!path || !uid) return;
    void sendToCloud('settings:ledger', 1, () => setDoc(doc(db, `${path}/ledger`), { ...next, updatedAt: new Date().toISOString() }));
  }, [keep, path, uid]);

  return { ledger, saveLedger, loaded };
}
