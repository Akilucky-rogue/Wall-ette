// ═══════════════════════════════════════════════════════════════
// SHOPS IN UPI PAYMENTS — telling a shop from a person, and what a
// shop sells, when the importer couldn't name it (3 Dec 2026 review)
// ═══════════════════════════════════════════════════════════════
//
// The owner's review list held 155 payees and 192 payments, nearly all small
// UPI payments to shops and people whose names IDFC FIRST cuts to 8 letters
// ("BOMBAY S", "Bharat P"). Two things in a narration say more than that:
//   - the payee's UPI ID, whose start IDFC prints too ("q12345678",
//     "paytmqr", "bharatp"): a shop's QR code or a payment gateway's
//     merchant ID is a purchase, never a transfer to someone;
//   - words in the name ("…RESTAURANT", "…MEDICAL", "…KIRANA") say what the
//     shop sells.
// A payment to a shop that names nothing more reads as Other, not To review:
// it was spending either way, so totals don't change, only the label.
//
// Nothing here changes a stored entry: services/review.ts works the label out
// each time. No imports from React or Firebase, so the check scripts run it.

import { narrationFields } from './narration';

/**
 * The start of a UPI ID that belongs to a shop: PhonePe's merchant QR
 * ("Q123456789@ybl"), Paytm's QR and merchant IDs ("paytmqr…",
 * "paytm-12345@paytm", "paytm.s…@pty"), BharatPe, Google Pay for business
 * ("gpay-11…@okbizaxis"), HDFC SmartHub ("mab.…"), ICICI's eazypay and POS
 * ("eazypay.…", "ibkpos.…"), Yes Bank merchants ("yespay.…"), Vyapar, and
 * the gateways (Razorpay, PayU, Cashfree, Pine Labs, Mswipe, Ezetap,
 * Getepay). Written for the 7 to 9 letters IDFC shows as well as whole IDs.
 */
const MERCHANT_ID = /^(q\d{5,}|paytmqr|paytm-\d|paytm\.s|bharatp|gpay-\d|mab\.?\d|eazypay|ibkpos|yespay|vyapar|razorp|rzp\.?|payu|cashfree|cf\.\w|pinelab|mswipe|ezetap|getepay|phonepe\.?m)/i;

// Google Pay for business's handles ("…@okbizaxis", "…@okbizicici"): HDFC's
// narrations split "gpay-1122…@okbizaxis" at its dash, so the handle is read too.
const MERCHANT_HANDLE = /^okbiz/i;

/** A UPI ID of a shop in any field of the narration (before the "@", or its handle after it). */
export function paysAShop(narration: string | undefined): boolean {
  if (!narration) return false;
  for (const field of narrationFields(narration)) {
    const [id, handle] = field.split('@').map(x => x.trim());
    if (id && MERCHANT_ID.test(id)) return true;
    if (handle && MERCHANT_HANDLE.test(handle)) return true;
  }
  return false;
}

/**
 * What a shop sells, from words in its name, or null. Whole words only, and
 * words that only shops use: "hotel" isn't here (in India it's often a
 * restaurant, and sometimes a stay), nor "stores" or "traders" alone.
 */
const NAME_CATEGORIES: readonly [RegExp, string][] = [
  [/\b(restaurant|resto|dhaba|cafe|kitchen|biryani|pizza|pizzeria|burger|bakery|bakers|cake|sweets?|mithai|chaat|juice|tea ?stall|chai|canteen|caterers?|catering|tiffin|bhojanalay|thali|eatery|eats|culinary|food ?court|snacks?|ice ?cream|dosa|momos?|shawarma|bhel|vada ?pav|pav ?bhaji)\b/, 'Dining'],
  [/\b(medicals?|medicos?|chemists?|pharma|pharmacy|druggists?|drug ?house)\b/, 'Pharmacy'],
  [/\b(hospital|clinic|diagnostics?|dental|dentist|path ?labs?|pathology|nursing ?home|physio(therapy)?)\b/, 'Doctor & Hospital'],
  [/\b(kirana|provision|provisions|grocery|groceries|supermarket|super ?mart|hypermarket|vegetables?|sabzi|fruits?|dairy|milk|ration|general ?stores?)\b/, 'Groceries'],
  [/\b(petrol|petroleum|fuels?|filling ?station|service ?station|hp ?pump|cng)\b/, 'Fuel'],
  [/\b(salon|saloon|parlour|parlor|beauty|barber|hair|spa|unisex)\b/, 'Personal Care'],
  [/\b(garments?|textiles?|fashions?|boutique|tailors?|cloth|clothing|footwear|shoes?|apparel|saree|sarees)\b/, 'Clothing'],
  [/\b(electricals?|electronics?|mobiles?|computers?|laptops?)\b/, 'Electronics'],
  [/\b(stationery|stationers|xerox|book ?(store|depot|house)|printers?)\b/, 'Books'],
  [/\b(gym|fitness|yoga)\b/, 'Gym'],
  [/\b(timezone|arcade|fun ?zone|gaming|bowling|cinema|cinemas|multiplex)\b/, 'Entertainment'],
  [/\b(parking)\b/, 'Parking'],
  [/\b(travels|tours|holidays)\b/, 'Travel'],
  [/\b(cabs?|taxi|rickshaw|auto ?rickshaw)\b/, 'Taxi & Cab'],
  [/\b(laundry|dry ?clean(ers|ing)?|ironing)\b/, 'Personal Care'],
  [/\b(furniture|furnishings?)\b/, 'Furniture'],
  [/\b(jewell?ers?|jewell?ery)\b/, 'Shopping'],
];

export function categoryFromName(name: string | null | undefined): string | null {
  if (!name) return null;
  const text = name.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
  for (const [words, category] of NAME_CATEGORIES) if (words.test(text)) return category;
  return null;
}

/** Up to this in all, in this many payments at most: a small payee (Review's "Small payments"). */
export const SMALL_TOTAL = 1000;
export const SMALL_COUNT = 3;

export const isSmallPayee = (p: { out: number; in: number; count: number }): boolean =>
  p.in === 0 && p.out > 0 && p.out <= SMALL_TOTAL && p.count <= SMALL_COUNT;
