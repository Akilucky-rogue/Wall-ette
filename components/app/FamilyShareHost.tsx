import { useEffect, useMemo, useRef } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useFamily } from '../../context/FamilyContext';
import { useProfiles } from '../../context/ProfilesContext';
import { useWallet } from '../../context/WalletContext';
import { db } from '../../services/firebase';
import { deleteMonth, myMonthDocs, profileKey, writeMonth, type FamilyMember } from '../../services/familyStore';
import { isHousehold, monthShare, sharePlan, shareSignature } from '../../services/familyShare';
import type { FlowInfo } from '../../services/spend';
import { TransactionType, type Transaction } from '../../types';
import { localDay } from '../../utils/dates';
import { log } from '../../utils/log';
import { monthNumbers, monthState } from '../../services/ledger/budget';
import { periodWaits } from '../../services/ledger/reviewQueue';
import { memberStatements, type MemberStatements } from '../../services/ledger/snapshots';

/** Changes settle this long before the months are written again. */
const SETTLE_MS = 2500;

interface Inputs {
  /** Whose months: the account's uid, or a profile's key ({uid}~{pid}). */
  member: string;
  familyId: string;
  me: FamilyMember;
  counted: Transaction[];
  ledger: Transaction[];
  flowOf: (t: Transaction) => FlowInfo;
  household: string[];
  /** From 1.15.0: the month's statements from the ledger, for Vault › Family. */
  statements: (month: string) => MemberStatements;
}

/**
 * Keeps what this member shares with their family up to date (from 1.9.0,
 * docs/PLAN_1.9.0.md): their own months, from the month they chose and at
 * the level they chose, written from this device (services/familyShare.ts).
 * A month is written only when it changed; choosing Nothing, or a later
 * first month, deletes what's no longer shared. Nothing is written until the
 * wallet has arrived, so a half-loaded wallet never reaches the family.
 * While a profile you manage is open, it's that profile's months, under its
 * own member, if you've added it to the family; never as yours.
 */
const FamilyShareHost: React.FC = () => {
  const { user } = useAuth();
  const { family, members } = useFamily();
  const { counted, ledger, flowOf, walletLoaded, book, transactions, bookingOf, statementsReach, monthMarks } = useWallet();
  // The wallet open: yours, or a profile you manage, shared as itself.
  const { active: profileOpen } = useProfiles();
  const uid = user?.uid ?? null;
  const familyId = family?.id ?? null;
  const memberKey = uid ? (profileOpen ? profileKey(uid, profileOpen) : uid) : null;
  const me = useMemo(() => members.find(m => m.uid === memberKey) ?? null, [members, memberKey]);

  // The household's other members, by their names in the family.
  const household = useMemo(() => members.filter(m => m.uid !== memberKey).map(m => m.name), [members, memberKey]);

  // From 1.15.0: each month's statements from the ledger, with what moved between
  // this member and the household's others (Family Support either way), and
  // net worth when the member's family net worth switch is on.
  const worth = !!me?.worth;
  const statements = useMemo(() => {
    const memo = new Map<string, MemberStatements>();
    const today = localDay();
    return (month: string): MemberStatements => {
      const have = memo.get(month);
      if (have) return have;
      let toHousehold = 0, fromHousehold = 0;
      for (const t of transactions) {
        if (typeof t.date !== 'string' || t.date.slice(0, 7) !== month) continue;
        const field = bookingOf(t)?.field;
        const payee = t.merchant ?? '';
        if (field === 'OUT-043' && t.type !== TransactionType.INCOME && isHousehold(payee, household)) toHousehold += t.amount;
        if ((field === 'IN-016' || field === 'IN-017' || field === 'IN-018') && t.type === TransactionType.INCOME && isHousehold(payee, household)) fromHousehold += t.amount;
      }
      const st = memberStatements({
        book, month, today, worth,
        status: monthState(month, statementsReach, monthMarks, monthNumbers(book, month)),
        waitsOf: (from, to) => periodWaits(transactions, bookingOf, from, to),
        toHousehold: Math.round(toHousehold * 100) / 100, fromHousehold: Math.round(fromHousehold * 100) / 100,
      });
      memo.set(month, st);
      return st;
    };
  }, [book, transactions, bookingOf, statementsReach, monthMarks, household, worth]);

  // What this device knows is shared: month → signature, per family and account.
  const written = useRef<{ key: string; months: Map<string, string> } | null>(null);
  const latest = useRef<Inputs | null>(null);
  const running = useRef(false);
  const again = useRef(false);

  useEffect(() => {
    if (!memberKey || !familyId || !me || !walletLoaded) { latest.current = null; return; }
    latest.current = { member: memberKey, familyId, me, counted, ledger, flowOf, household, statements };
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
  }, [memberKey, familyId, me, walletLoaded, counted, ledger, flowOf, household, statements]);

  async function syncOnce(i: Inputs): Promise<void> {
    const key = `${i.familyId}/${i.member}`;
    try {
      // The first time for this family and member: what the server already has.
      if (written.current?.key !== key) {
        const docs = await myMonthDocs(db, i.familyId, i.member);
        written.current = { key, months: new Map(docs.map(d => [d.month, shareSignature(d)])) };
      }
      const known = written.current.months;
      const plan = sharePlan({ share: i.me.share, shareFrom: i.me.shareFrom, today: localDay(), shared: [...known.keys()] });
      for (const month of plan.remove) {
        await deleteMonth(db, i.familyId, i.member, month);
        known.delete(month);
      }
      if (i.me.share === 'none') return;
      const updatedAt = new Date().toISOString();
      for (const month of plan.write) {
        const m = monthShare({
          member: i.member, month, level: i.me.share, counted: i.counted, ledger: i.ledger, flowOf: i.flowOf,
          household: i.household, updatedAt,
        });
        m.st = JSON.parse(JSON.stringify(i.statements(month))) as MemberStatements;
        const signature = shareSignature(m);
        if (known.get(month) === signature) continue;
        await writeMonth(db, i.familyId, i.member, m);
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
