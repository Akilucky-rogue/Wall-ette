/**
 * Profile types (from 1.13.0; docs: "Plan Shared, profiles and money terms"
 * §4). A profile you manage is a family member's wallet, a business's or a
 * Hindu Undivided Family's, each with a few details of its own. Profiles
 * made before 1.13.0 have no type: they're family.
 *
 *   users/{uid}/profiles/{pid}: name, createdAt, updatedAt, type, and
 *     family: relation?, allowance? (paise a month)
 *     business: does, form, gstin?, invoices
 *     huf: karta?
 *
 * No React or Firebase imports, so the checks run it in Node; firestore.rules
 * (PROFILES) holds the same shapes.
 */

export type ProfileType = 'family' | 'business' | 'huf';
export type Relation = 'child' | 'parent' | 'spouse' | 'sibling' | 'other';
/** What a business does, which decides whether it tracks invoices to begin with. */
export type BusinessDoes = 'freelance' | 'professional' | 'agency' | 'shop' | 'other';
/** How a business is set up in law. */
export type BusinessForm = 'proprietorship' | 'partnership' | 'llp';

export const PROFILE_LIMITS = { profiles: 5, name: 40, karta: 40, allowance: 100_000_000 } as const;

export interface Profile {
  id: string;
  name: string;
  createdAt: string;
  type: ProfileType;
  /** Family: who they are to you. */
  relation?: Relation;
  /** Family: a monthly allowance, in paise. */
  allowance?: number;
  /** Business: what it does. */
  does?: BusinessDoes;
  /** Business: how it's set up. */
  form?: BusinessForm;
  /** Business: its GST number, if it has one. */
  gstin?: string;
  /** Business: whether it keeps invoices and what clients owe. */
  invoices?: boolean;
  /** HUF: its karta's name. */
  karta?: string;
}

/** The details a profile's type has, without its id and dates. */
export type ProfileDetails = Omit<Profile, 'id' | 'createdAt'>;

export const TYPES: readonly ProfileType[] = ['family', 'business', 'huf'];
export const TYPE_NAMES: Record<ProfileType, string> = { family: 'Family', business: 'Business', huf: 'HUF' };
export const TYPE_ICONS: Record<ProfileType, string> = { family: 'family_restroom', business: 'storefront', huf: 'account_balance' };
export const TYPE_DETAIL: Record<ProfileType, string> = {
  family: "For someone who doesn't use Wall·ette: a child, a parent. Their own accounts, entries and budgets.",
  business: 'Your freelance work, practice, shop or firm, kept apart from your own money, with its books by financial year.',
  huf: "A Hindu Undivided Family's own accounts, income and investments, kept apart and by financial year.",
};

export const RELATIONS: readonly Relation[] = ['child', 'parent', 'spouse', 'sibling', 'other'];
export const RELATION_NAMES: Record<Relation, string> = { child: 'Child', parent: 'Parent', spouse: 'Spouse', sibling: 'Sibling', other: 'Someone else' };

export const DOES: readonly BusinessDoes[] = ['freelance', 'professional', 'agency', 'shop', 'other'];
export const DOES_NAMES: Record<BusinessDoes, string> = {
  freelance: 'Freelance or consulting',
  professional: 'A professional practice',
  agency: 'An agency or services firm',
  shop: 'A shop, café or trade',
  other: 'Something else',
};
/** What a business does, in a word or two, for lists. */
export const DOES_SHORT: Record<BusinessDoes, string> = { freelance: 'Freelance', professional: 'Practice', agency: 'Agency', shop: 'Shop', other: 'Business' };
export const DOES_DETAIL: Record<BusinessDoes, string> = {
  freelance: 'Clients pay after an invoice',
  professional: 'A CA, doctor, lawyer or architect',
  agency: 'Clients pay after an invoice',
  shop: 'Customers pay on the spot',
  other: '',
};

export const FORMS: readonly BusinessForm[] = ['proprietorship', 'partnership', 'llp'];
export const FORM_NAMES: Record<BusinessForm, string> = { proprietorship: 'Proprietorship', partnership: 'Partnership', llp: 'LLP' };
export const FORM_DETAIL: Record<BusinessForm, string> = {
  proprietorship: 'Just you, under your PAN',
  partnership: 'A firm with partners',
  llp: 'A limited liability partnership',
};

/** Businesses that bill clients and are paid later keep invoices to begin with; shops don't. Either can change. */
export const invoicesByDefault = (does: BusinessDoes): boolean => does === 'freelance' || does === 'professional' || does === 'agency';

// ── GST numbers ─────────────────────────────────────────────────────────────

const GSTIN_SHAPE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const BASE36 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';

/** A GSTIN's last character, from its first 14 (GSTN's check digit, base 36). */
export function gstinCheckChar(first14: string): string {
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const v = BASE36.indexOf(first14[i]) * (i % 2 === 0 ? 1 : 2);
    sum += Math.floor(v / 36) + (v % 36);
  }
  return BASE36[(36 - (sum % 36)) % 36];
}

/** A GSTIN as typed, in capitals with no spaces. */
export const cleanGstin = (s: string): string => s.replace(/[\s-]/g, '').toUpperCase();

/** Why a GSTIN won't do, or null if it's a real one (its shape and its check digit). */
export function gstinProblem(s: string): string | null {
  const g = cleanGstin(s);
  if (g.length !== 15) return 'A GSTIN has 15 letters and numbers.';
  if (!GSTIN_SHAPE.test(g)) return "That isn't a GSTIN's shape: two digits, a PAN, then three more.";
  const state = Number(g.slice(0, 2));
  if (!((state >= 1 && state <= 38) || state === 97 || state === 99)) return "Its first two digits aren't a state's code.";
  if (gstinCheckChar(g.slice(0, 14)) !== g[14]) return 'Its last character is wrong: check it against your GST certificate.';
  return null;
}

// ── Reading and checking ────────────────────────────────────────────────────

const pick = <T extends string>(v: unknown, list: readonly T[]): T | undefined =>
  typeof v === 'string' && (list as readonly string[]).includes(v) ? (v as T) : undefined;

export const cutName = (s: string, max: number): string => s.replace(/\s+/g, ' ').trim().slice(0, max).trim();

/** A profile as stored, read leniently: an unknown or missing type is family. */
export function asProfile(id: string, d: Record<string, unknown>): Profile {
  const type = pick(d.type, TYPES) ?? 'family';
  const p: Profile = { id, name: String(d.name ?? ''), createdAt: String(d.createdAt ?? ''), type };
  if (type === 'family') {
    const relation = pick(d.relation, RELATIONS);
    if (relation) p.relation = relation;
    if (typeof d.allowance === 'number' && Number.isInteger(d.allowance) && d.allowance > 0) p.allowance = d.allowance;
  } else if (type === 'business') {
    p.does = pick(d.does, DOES) ?? 'other';
    p.form = pick(d.form, FORMS) ?? 'proprietorship';
    if (typeof d.gstin === 'string' && d.gstin) p.gstin = d.gstin;
    p.invoices = typeof d.invoices === 'boolean' ? d.invoices : invoicesByDefault(p.does);
  } else {
    if (typeof d.karta === 'string' && d.karta.trim()) p.karta = d.karta;
  }
  return p;
}

/**
 * What to store for a profile's details: only its type's fields, cleaned and
 * checked. Throws, with words for the person, when something won't do.
 */
export function detailsToStore(d: ProfileDetails): Record<string, string | number | boolean> {
  const name = cutName(d.name, PROFILE_LIMITS.name);
  if (!name) throw new Error('A profile needs a name.');
  const out: Record<string, string | number | boolean> = { name, type: d.type };
  if (d.type === 'family') {
    if (d.relation) out.relation = d.relation;
    if (d.allowance !== undefined && d.allowance !== 0) {
      if (!Number.isInteger(d.allowance) || d.allowance < 0 || d.allowance > PROFILE_LIMITS.allowance) throw new Error('An allowance is up to ₹10,00,000 a month.');
      out.allowance = d.allowance;
    }
  } else if (d.type === 'business') {
    out.does = d.does ?? 'other';
    out.form = d.form ?? 'proprietorship';
    out.invoices = d.invoices ?? invoicesByDefault(d.does ?? 'other');
    if (d.gstin && cleanGstin(d.gstin)) {
      const problem = gstinProblem(d.gstin);
      if (problem) throw new Error(problem);
      out.gstin = cleanGstin(d.gstin);
    }
  } else {
    const karta = cutName(d.karta ?? '', PROFILE_LIMITS.karta);
    if (karta) out.karta = karta;
  }
  return out;
}

/** One line under a profile's name: its type and what it is. */
export function profileLine(p: Profile): string {
  if (p.type === 'business') {
    return `${DOES_SHORT[p.does ?? 'other']} · ${FORM_NAMES[p.form ?? 'proprietorship']}${p.gstin ? ' · GST' : ''}`;
  }
  if (p.type === 'huf') return p.karta ? `HUF · Karta ${p.karta}` : 'Hindu Undivided Family';
  return p.relation && p.relation !== 'other' ? `Family · ${RELATION_NAMES[p.relation]}` : 'Family';
}

/** Business and HUF wallets keep books by financial year. */
export const keepsBooks = (p: Pick<Profile, 'type'> | null | undefined): boolean => p?.type === 'business' || p?.type === 'huf';
