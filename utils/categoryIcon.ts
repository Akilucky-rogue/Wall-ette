import { FIELDS, type Field } from '../services/ledger/fields';

/**
 * A field's icon (Material Symbols), for the category picker and every list
 * that shows an entry's field (from 1.15.0 a category is a field of the
 * booking framework). By field where it says more than its group, else by
 * group.
 */
const BY_FIELD: Readonly<Record<string, string>> = {
  'OUT-001': 'local_grocery_store', 'OUT-003': 'delivery_dining', 'OUT-004': 'cleaning_services',
  'OUT-008': 'bolt', 'OUT-009': 'local_fire_department', 'OUT-010': 'water_drop', 'OUT-011': 'wifi', 'OUT-012': 'smartphone',
  'OUT-013': 'cleaning_services', 'OUT-014': 'directions_car', 'OUT-015': 'local_gas_station', 'OUT-016': 'local_taxi',
  'OUT-017': 'directions_bus', 'OUT-018': 'car_repair', 'OUT-019': 'local_parking', 'OUT-020': 'flight', 'OUT-021': 'hotel',
  'OUT-022': 'local_hospital', 'OUT-024': 'biotech', 'OUT-033': 'child_care', 'OUT-034': 'elderly', 'OUT-035': 'pets',
  'OUT-036': 'checkroom', 'OUT-037': 'spa', 'OUT-038': 'devices', 'OUT-039': 'movie', 'OUT-040': 'subscriptions',
  'OUT-041': 'fitness_center', 'OUT-042': 'redeem', 'OUT-043': 'family_restroom', 'OUT-064': 'directions_car',
  'OUT-086': 'terminal', 'OUT-088': 'flight', 'X-FURN': 'chair', 'X-TRVB': 'luggage', 'X-CASH': 'payments',
  'TR-002': 'atm', 'TR-003': 'atm', 'IN-016': 'redeem', 'IN-017': 'family_restroom', 'IN-046': 'undo',
  'B-FEE': 'request_quote', 'B-WAG': 'badge', 'B-OFF': 'business_center', 'B-MKT': 'campaign', 'OUT-071': 'hourglass_top',
  'OUT-072': 'hourglass_top', 'OUT-090': 'help', 'IN-053': 'help',
};

const BY_GROUP: Readonly<Record<string, string>> = {
  'Earned Income': 'work', 'Interest & Distributions': 'trending_up', 'Rental Income': 'real_estate_agent',
  'Gifts & Support Received': 'redeem', 'Investment Proceeds': 'trending_up', 'Clearing (awaiting evidence)': 'hourglass_top',
  'Property & Other Asset Sale': 'real_estate_agent', Borrowing: 'account_balance', 'Lending Recoveries': 'handshake',
  'Refunds & Reversals': 'undo', 'Insurance Receipts': 'health_and_safety', 'Needs Review': 'help',
  'Food & Everyday Living': 'restaurant', 'Housing & Utilities': 'home', 'Transport & Travel': 'commute',
  Healthcare: 'medication', Insurance: 'health_and_safety', Education: 'school', 'Family Care': 'family_restroom',
  'Shopping & Lifestyle': 'shopping_bag', 'Gifts Support & Donations': 'volunteer_activism', Taxes: 'receipt',
  'Fees & Charges': 'account_balance', 'Investment Purchases': 'trending_up', 'Property & Other Asset Purchases': 'real_estate_agent',
  'Lending & Recoverable Payments': 'handshake', 'Debt Principal Repayments': 'credit_score', 'Interest & Financing Costs': 'percent',
  'Work & Business Expenses': 'business_center', 'Own Liquid Accounts': 'swap_horiz', 'Card Settlement': 'credit_card',
  'Cash & Wallets': 'payments', 'Business Receipts': 'storefront', "Owner's Money": 'savings', 'Business Costs': 'inventory_2',
};

/** A field's icon. */
export const fieldIcon = (f: Pick<Field, 'code' | 'group'>): string => BY_FIELD[f.code] ?? BY_GROUP[f.group] ?? 'category';

// Field names (and the names entries show, without "– Split Pending") to fields.
const BY_NAME = new Map<string, Field>();
for (const f of FIELDS) {
  BY_NAME.set(f.name.toLowerCase(), f);
  BY_NAME.set(f.name.replace(/\s+[–-]\s+(Split|Allocation) Pending$/, '').toLowerCase(), f);
}

/**
 * The icon for a category as an entry shows it: a field's name ("Dining
 * Out"), "To review", or a name from before 1.15 that an older version
 * saved (Hub's categories among them).
 */
export const categoryIcon = (cat: string): string => {
  const f = BY_NAME.get(cat.toLowerCase());
  if (f) return fieldIcon(f);
  const l = cat.toLowerCase();
  if (l === 'to review') return 'help';
  if (l.includes('food') || l.includes('dining')) return 'restaurant';
  if (l.includes('grocer')) return 'local_grocery_store';
  if (l.includes('coffee')) return 'coffee';
  if (l.includes('transport') || l.includes('taxi') || l.includes('metro') || l.includes('flight') || l.includes('fuel') || l.includes('parking')) return 'commute';
  if (l.includes('shop') || l.includes('cloth') || l.includes('electronic') || l.includes('furniture')) return 'shopping_bag';
  if (l.includes('entertain') || l.includes('movie') || l.includes('stream') || l.includes('game')) return 'movie';
  if (l.includes('bill') || l.includes('utilit') || l.includes('electric') || l.includes('water') || l.includes('gas') || l.includes('internet') || l.includes('phone')) return 'receipt_long';
  if (l.includes('rent') || l.includes('emi') || l.includes('loan') || l.includes('credit')) return 'home';
  if (l.includes('health') || l.includes('pharma') || l.includes('doctor') || l.includes('insurance')) return 'medication';
  if (l.includes('educat') || l.includes('book') || l.includes('course')) return 'school';
  if (l.includes('salary') || l.includes('freelance') || l.includes('bonus')) return 'work';
  if (l.includes('invest') || l.includes('dividend') || l.includes('interest')) return 'trending_up';
  if (l.includes('transfer')) return 'swap_horiz';
  if (l.includes('cash') || l.includes('atm')) return 'atm';
  if (l.includes('subscri') || l.includes('gym')) return 'subscriptions';
  if (l.includes('travel') || l.includes('hotel') || l.includes('vacation')) return 'flight';
  if (l.includes('personal') || l.includes('beauty')) return 'spa';
  if (l.includes('charity')) return 'volunteer_activism';
  return 'category';
};
