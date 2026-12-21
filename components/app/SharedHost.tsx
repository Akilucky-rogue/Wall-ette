import { useEffect, useMemo, useRef } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useProfiles } from '../../context/ProfilesContext';
import { isLive, useShared } from '../../context/SharedContext';
import { useWallet } from '../../context/WalletContext';
import type { AccountAnchors } from '../../services/accounts';
import { insidePairs, type InsidePairs } from '../../services/cashflow';
import { db } from '../../services/firebase';
import { buildCopy, copyPlan, copySignature, indiaDay, sharePayee, shareAccountNames } from '../../services/sharedCopy';
import { copyDocs, deleteCopyDoc, writeCopyDoc, type Share } from '../../services/shareStore';
import type { Level, ShareWallet } from '../../services/shareTypes';
import type { FlowInfo } from '../../services/spend';
import type { Transaction } from '../../types';
import { log } from '../../utils/log';
import { accountKey } from '../../services/accounts';
import { liquidKeyOf } from '../../services/ledger/wallet';
import { monthState, monthNumbers } from '../../services/ledger/budget';
import { periodWaits } from '../../services/ledger/reviewQueue';
import { monthStatements, type MonthStatements } from '../../services/ledger/snapshots';
import { ledgerTaxPack, type EventText } from '../../services/ledger/taxYear';
import type { TaxPack } from '../../services/taxPack';
import { usePlan } from '../../services/plan';
import { opens } from '../../services/planRules';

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
  /** From 1.15.0: a month's statements at a level, and a year's tax pack, from the ledger. */
  statements: (month: string, level: Level) => MonthStatements | null;
  taxPack: (fyStart: string, months: readonly string[]) => TaxPack | null;
  /** The tax pack for a CA is Plus's (services/planRules.ts). */
  taxPackOpen: boolean;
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
  const {
    ledger, counted, flowOf, accounts, unassignedOpening, cashMoves, ownPairs, reversedPairs, walletLoaded,
    book, budgetPlan, monthMarks, statementsReach, transactions, bookingOf, importReceipts, ledgerSettings,
  } = useWallet();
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
  const taxPackOpen = opens(usePlan().access, 'tax-pack');

  // The shares of the wallet that's open, still running (one past its end waits for the server to end it).
  const shares = useMemo(() => owned.filter(s => s.ownerUid === uid && (s.profile ?? null) === (profileOpen ?? null) && isLive(s)), [owned, uid, profileOpen]);
  const pairs = useMemo(() => insidePairs(cashMoves, ownPairs, reversedPairs), [cashMoves, ownPairs, reversedPairs]);

  // From 1.15.0: the statements and tax pack a share of every account carries, from the ledger,
  // each worked out once for every share that asks (a month at a level; a year over some months).
  const statements = useMemo(() => {
    const today = indiaDay();
    const stmts = importReceipts
      .filter(r => r.bank && r.last4 && typeof r.closing === 'number' && r.kind !== 'card')
      .map(r => ({ account: liquidKeyOf(accountKey(r.bank!, r.last4!)), to: r.to, closing: r.closing as number }));
    const names = shareAccountNames(Object.keys(accounts), accounts);
    const byLiquid = new Map([...names].map(([k, n]) => [liquidKeyOf(k), n]));
    const memo = new Map<string, MonthStatements | null>();
    return (month: string, level: Level): MonthStatements | null => {
      const id = `${month}|${level}`;
      if (!memo.has(id)) {
        memo.set(id, monthStatements({
          book, plan: budgetPlan, month, today, level,
          status: monthState(month, statementsReach, monthMarks, monthNumbers(book, month)),
          waitsOf: (from, to) => periodWaits(transactions, bookingOf, from, to),
          statements: stmts,
          nameOf: key => byLiquid.get(key) ?? null,
        }));
      }
      return memo.get(id)!;
    };
  }, [book, budgetPlan, monthMarks, statementsReach, transactions, bookingOf, importReceipts, accounts]);
  const taxPack = useMemo(() => {
    const byId = new Map(ledger.map(t => [t.id, t]));
    // A clearing shows the entry it cleared: its own record's, or the id it was made from.
    const cleared = new Map(ledgerSettings.clearings.map(c => [c.id, c.entries[0]]));
    const names = shareAccountNames(Object.keys(accounts), accounts);
    const describe = (id: string): EventText | null => {
      if (id.startsWith('tds:')) return { payee: 'TDS for the year' };
      if (id.startsWith('year:')) return { payee: "Lender's interest certificate" };
      const entryId = cleared.get(id) ?? id.replace(/^(sched|cert)-/, '');
      const t = byId.get(entryId);
      if (!t) return null;
      const account = t.account ? names.get(t.account) : undefined;
      return { payee: sharePayee(t), ...(account ? { account } : {}) };
    };
    const memo = new Map<string, TaxPack>();
    return (fyStart: string, months: readonly string[]): TaxPack | null => {
      const id = `${fyStart}|${months.join(',')}`;
      if (!memo.has(id)) memo.set(id, ledgerTaxPack({ postings: book.postings, chart: book.chart, fyStart, months, tds: ledgerSettings.tds, describe }));
      return memo.get(id)!;
    };
  }, [book, ledger, ledgerSettings, accounts]);

  // What this device knows each share's copy holds: doc → signature, per share as it last changed.
  const written = useRef(new Map<string, { version: string; docs: Map<string, string> }>());
  const latest = useRef<Inputs | null>(null);
  const running = useRef(false);
  const again = useRef(false);

  useEffect(() => {
    if (!uid || !walletLoaded || !keysLoaded || shares.length === 0) { latest.current = null; return; }
    latest.current = { shares, keys, ledger, counted, flowOf, anchors: accounts, unassignedOpening, pairs, wallet, statements, taxPack, taxPackOpen };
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
  }, [uid, walletLoaded, keysLoaded, shares, keys, ledger, counted, flowOf, accounts, unassignedOpening, pairs, wallet, statements, taxPack, taxPackOpen]);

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
        statements: i.statements,
        taxPack: i.taxPack,
        taxPackOpen: i.taxPackOpen,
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
