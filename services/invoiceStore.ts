/**
 * A business's invoices in Firestore (from 1.13.0; services/invoices.ts has
 * what they are): users/{uid}/profiles/{pid}/invoices/{id}. firestore.rules
 * (invoiceShape) keeps them the account's own and in shape;
 * scripts/check-invoice-rules.mjs checks this store against them.
 */
import {
  collection, deleteDoc, deleteField, doc, onSnapshot, setDoc, updateDoc, type Firestore,
} from 'firebase/firestore';
import { asInvoice, draftToStore, type Invoice, type InvoiceDraft } from './invoices';

const invoicesOf = (db: Firestore, uid: string, pid: string) => collection(db, 'users', uid, 'profiles', pid, 'invoices');
const stamp = (): string => new Date().toISOString();

/** A business's invoices, newest first. */
export function listenInvoices(
  db: Firestore,
  uid: string,
  pid: string,
  onInvoices: (invoices: Invoice[]) => void,
  onError?: (e: Error) => void,
): () => void {
  return onSnapshot(
    invoicesOf(db, uid, pid),
    snap => onInvoices(
      snap.docs
        .map(d => asInvoice(d.id, d.data()))
        .filter((i): i is Invoice => i !== null)
        .sort((a, b) => b.issued.localeCompare(a.issued) || b.number.localeCompare(a.number)),
    ),
    e => onError?.(e),
  );
}

/** Adds an invoice, open. Returns its id. */
export async function addInvoice(db: Firestore, uid: string, pid: string, draft: InvoiceDraft): Promise<string> {
  const ref = doc(invoicesOf(db, uid, pid));
  const at = stamp();
  await setDoc(ref, { ...draftToStore(draft), status: 'open', createdAt: at, updatedAt: at });
  return ref.id;
}

/** Changes what an invoice says, keeping whether it's paid. */
export async function changeInvoice(db: Firestore, uid: string, pid: string, id: string, draft: InvoiceDraft): Promise<void> {
  const stored = draftToStore(draft);
  const gone = Object.fromEntries((['due', 'gst', 'tds', 'note'] as const).filter(f => !(f in stored)).map(f => [f, deleteField()]));
  await updateDoc(doc(invoicesOf(db, uid, pid), id), { ...stored, ...gone, updatedAt: stamp() });
}

/** Marks it paid on a day: by an entry (what arrived), or by hand with what arrived. */
export async function markPaid(
  db: Firestore,
  uid: string,
  pid: string,
  id: string,
  paid: { day: string; received: number; entry?: string },
): Promise<void> {
  await updateDoc(doc(invoicesOf(db, uid, pid), id), {
    status: 'paid',
    paid: paid.day,
    received: paid.received,
    entry: paid.entry ?? deleteField(),
    updatedAt: stamp(),
  });
}

/** Open again: not paid, or not cancelled. */
export async function reopenInvoice(db: Firestore, uid: string, pid: string, id: string): Promise<void> {
  await updateDoc(doc(invoicesOf(db, uid, pid), id), {
    status: 'open', paid: deleteField(), received: deleteField(), entry: deleteField(), updatedAt: stamp(),
  });
}

/** Cancelled: kept, but no longer owed. */
export async function cancelInvoice(db: Firestore, uid: string, pid: string, id: string): Promise<void> {
  await updateDoc(doc(invoicesOf(db, uid, pid), id), {
    status: 'cancelled', paid: deleteField(), received: deleteField(), entry: deleteField(), updatedAt: stamp(),
  });
}

export async function deleteInvoice(db: Firestore, uid: string, pid: string, id: string): Promise<void> {
  await deleteDoc(doc(invoicesOf(db, uid, pid), id));
}
