import { useEffect, useMemo, useRef } from 'react';
import { useAuth } from '../context/AuthContext';
import { useFamily } from '../context/FamilyContext';
import { useProfiles } from '../context/ProfilesContext';
import { useWallet } from '../context/WalletContext';
import { db } from '../services/firebase';
import { deleteMonth, myMonthDocs, writeMonth, type FamilyMember } from '../services/familyStore';
import { monthShare, sharePlan, shareSignature } from '../services/familyShare';
import type { FlowInfo } from '../services/spend';
import type { Transaction } from '../types';
import { localDay } from '../utils/dates';
import { log } from '../utils/log';

/** Changes settle this long before the months are written again. */
const SETTLE_MS = 2500;

interface Inputs {
  uid: string;
  familyId: string;
  me: FamilyMember;
  counted: Transaction[];
  ledger: Transaction[];
  flowOf: (t: Transaction) => FlowInfo;
  household: string[];
}

/**
 * Keeps what this member shares with their family up to date (from 1.9.0,
 * docs/PLAN_1.9.0.md): their own months, from the month they chose and at
 * the level they chose, written from this device (services/familyShare.ts).
 * A month is written only when it changed; choosing Nothing, or a later
 * first month, deletes what's no longer shared. Nothing is written until the
 * wallet has arrived, so a half-loaded wallet never reaches the family.
 */
const FamilyShareHost: React.FC = () => {
  const { user } = useAuth();
  const { family, me, members } = useFamily();
  const { counted, ledger, flowOf, walletLoaded } = useWallet();
  // A profile you manage is open: its numbers aren't yours to share as yours.
  const { active: profileOpen } = useProfiles();
  const uid = user?.uid ?? null;
  const familyId = family?.id ?? null;

  // The household's other members, by their names in the family.
  const household = useMemo(() => members.filter(m => m.uid !== uid).map(m => m.name), [members, uid]);

  // What this device knows is shared: month → signature, per family and account.
  const written = useRef<{ key: string; months: Map<string, string> } | null>(null);
  const latest = useRef<Inputs | null>(null);
  const running = useRef(false);
  const again = useRef(false);

  useEffect(() => {
    if (!uid || !familyId || !me || !walletLoaded || profileOpen) { latest.current = null; return; }
    latest.current = { uid, familyId, me, counted, ledger, flowOf, household };
    const timer = window.setTimeout(() => { void sync(); }, SETTLE_MS);
    return () => window.clearTimeout(timer);

    async function sync(): Promise<void> {
      if (running.current) { again.current = true; return; }
      running.current = true;
      try {
        do {
          again.current = false;
          const i = latest.current;
          if (i) await syncOnce(i);
        } while (again.current);
      } finally {
        running.current = false;
      }
    }
  }, [uid, familyId, me, walletLoaded, profileOpen, counted, ledger, flowOf, household]);

  async function syncOnce(i: Inputs): Promise<void> {
    const key = `${i.familyId}/${i.uid}`;
    try {
      // The first time for this family: what the server already has.
      if (written.current?.key !== key) {
        const docs = await myMonthDocs(db, i.familyId, i.uid);
        written.current = { key, months: new Map(docs.map(d => [d.month, shareSignature(d)])) };
      }
      const known = written.current.months;
      const plan = sharePlan({ share: i.me.share, shareFrom: i.me.shareFrom, today: localDay(), shared: [...known.keys()] });
      for (const month of plan.remove) {
        await deleteMonth(db, i.familyId, i.uid, month);
        known.delete(month);
      }
      if (i.me.share === 'none') return;
      const updatedAt = new Date().toISOString();
      for (const month of plan.write) {
        const m = monthShare({
          member: i.uid, month, level: i.me.share, counted: i.counted, ledger: i.ledger, flowOf: i.flowOf,
          household: i.household, updatedAt,
        });
        const signature = shareSignature(m);
        if (known.get(month) === signature) continue;
        await writeMonth(db, i.familyId, i.uid, m);
        known.set(month, signature);
      }
    } catch (e) {
      // Tried again at the next change, reading back what the server has.
      log.warn('Sharing with the family:', (e as { code?: string })?.code || (e as Error)?.message);
      written.current = null;
    }
  }

  return null;
};

export default FamilyShareHost;
