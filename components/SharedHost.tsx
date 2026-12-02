import { useEffect, useMemo, useRef } from 'react';
import { useAuth } from '../context/AuthContext';
import { useProfiles } from '../context/ProfilesContext';
import { isLive, useShared } from '../context/SharedContext';
import { useWallet } from '../context/WalletContext';
import type { AccountAnchors } from '../services/accounts';
import { insidePairs, type InsidePairs } from '../services/cashflow';
import { db } from '../services/firebase';
import { buildCopy, copyPlan, copySignature, indiaDay } from '../services/sharedCopy';
import { copyDocs, deleteCopyDoc, writeCopyDoc, type Share } from '../services/shareStore';
import type { ShareWallet } from '../services/shareTypes';
import type { FlowInfo } from '../services/spend';
import type { Transaction } from '../types';
import { log } from '../utils/log';

/** Changes settle this long before the copies are written again. */
const SETTLE_MS = 3000;

interface Inputs {
  shares: Share[];
  keys: Readonly<Record<string, string[]>>;
  ledger: Transaction[];
  counted: Transaction[];
  flowOf: (t: Transaction) => FlowInfo;
  anchors: AccountAnchors;
  unassignedOpening: number;
  pairs: InsidePairs;
  /** A business's or an HUF's wallet (from 1.13.0): its owner's money is capital and drawings, and the person sees its Books. */
  wallet: ShareWallet | undefined;
}

/**
 * Keeps what this account shares up to date (docs: "Plan Shared, profiles
 * and money terms" §3): for each share of the wallet that's open, the copy
 * its level, accounts and months allow (services/sharedCopy.ts), written from
 * this device. A document is written only when it changed, and one the share
 * no longer covers is deleted. Nothing is written until the wallet has
 * arrived, so a half-loaded wallet never reaches anyone; and a share of some
 * accounts writes nothing until it knows which (fails closed). A share of a
 * profile you manage is kept up to date while that profile is open.
 */
const SharedHost: React.FC = () => {
  const { user } = useAuth();
  const { owned, keys, keysLoaded } = useShared();
  const { ledger, counted, flowOf, accounts, unassignedOpening, cashMoves, ownPairs, reversedPairs, walletLoaded } = useWallet();
  const { active: profileOpen, activeProfile } = useProfiles();
  const type = activeProfile?.type;
  const does = activeProfile?.does;
  const form = activeProfile?.form;
  const gst = !!activeProfile?.gstin;
  const wallet = useMemo<ShareWallet | undefined>(
    () => (type === 'business' ? { type, does, form, gst } : type === 'huf' ? { type } : undefined),
    [type, does, form, gst],
  );
  const uid = user?.uid ?? null;

  // The shares of the wallet that's open, still running (one past its end waits for the server to end it).
  const shares = useMemo(() => owned.filter(s => s.ownerUid === uid && (s.profile ?? null) === (profileOpen ?? null) && isLive(s)), [owned, uid, profileOpen]);
  const pairs = useMemo(() => insidePairs(cashMoves, ownPairs, reversedPairs), [cashMoves, ownPairs, reversedPairs]);

  // What this device knows each share's copy holds: doc → signature, per share as it last changed.
  const written = useRef(new Map<string, { version: string; docs: Map<string, string> }>());
  const latest = useRef<Inputs | null>(null);
  const running = useRef(false);
  const again = useRef(false);

  useEffect(() => {
    if (!uid || !walletLoaded || !keysLoaded || shares.length === 0) { latest.current = null; return; }
    latest.current = { shares, keys, ledger, counted, flowOf, anchors: accounts, unassignedOpening, pairs, wallet };
    const timer = window.setTimeout(() => { void sync(); }, SETTLE_MS);
    return () => window.clearTimeout(timer);

    async function sync(): Promise<void> {
      if (running.current) { again.current = true; return; }
      running.current = true;
      try {
        do {
          again.current = false;
          const i = latest.current;
          if (i) for (const share of i.shares) await syncShare(share, i);
        } while (again.current);
      } finally {
        running.current = false;
      }
    }
  }, [uid, walletLoaded, keysLoaded, shares, keys, ledger, counted, flowOf, accounts, unassignedOpening, pairs, wallet]);

  async function syncShare(share: Share, i: Inputs): Promise<void> {
    // A share of some accounts: none written until this device knows which.
    const chosen = share.allAccounts ? null : i.keys[share.id];
    if (!share.allAccounts && !chosen?.length) return;
    // The server changes a share (and deletes what it no longer covers): read back what it has then.
    const version = `${share.updatedAt}|${share.level}|${share.period}|${share.from}|${share.to ?? ''}`;
    try {
      let known = written.current.get(share.id);
      if (!known || known.version !== version) {
        const docs = await copyDocs(db, share.id);
        known = { version, docs: new Map([...docs].map(([id, d]) => [id, copySignature(d)])) };
        written.current.set(share.id, known);
      }
      const want = buildCopy({
        share: { level: share.level, period: share.period, from: share.from, to: share.to, notes: share.notes, allAccounts: share.allAccounts },
        keys: chosen ?? null,
        entries: i.ledger,
        counted: i.counted,
        flowOf: i.flowOf,
        anchors: i.anchors,
        unassignedOpening: i.unassignedOpening,
        pairs: i.pairs,
        wallet: i.wallet,
        today: indiaDay(),
        updatedAt: new Date().toISOString(),
      });
      const plan = copyPlan(want, known.docs);
      for (const id of plan.write) {
        const d = want.get(id)!;
        await writeCopyDoc(db, share.id, id, d);
        known.docs.set(id, copySignature(d));
      }
      for (const id of plan.remove) {
        await deleteCopyDoc(db, share.id, id);
        known.docs.delete(id);
      }
      if (plan.write.length || plan.remove.length) log.info('Shared copy:', { wrote: plan.write.length, removed: plan.remove.length });
    } catch (e) {
      // Tried again at the next change, reading back what the server has.
      log.warn('Sharing:', (e as { code?: string })?.code || (e as Error)?.message);
      written.current.delete(share.id);
    }
  }

  return null;
};

export default SharedHost;
