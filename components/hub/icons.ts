import { categoryIcon as anyCategory } from '../../utils/categoryIcon';

/** Icons for what people usually split; the app's own for the rest. */
const SPLIT_ICONS: Record<string, string> = {
  Dining: 'restaurant', 'Food Delivery': 'takeout_dining', Coffee: 'local_cafe', Groceries: 'shopping_cart',
  'Taxi & Cab': 'local_taxi', Transport: 'commute', Fuel: 'local_gas_station', Flights: 'flight', Train: 'train',
  Hotel: 'hotel', Travel: 'luggage', Vacation: 'beach_access', Rent: 'home', Electricity: 'bolt', Utilities: 'bolt',
  'Phone & Internet': 'wifi', Movies: 'movie', Entertainment: 'celebration', Shopping: 'shopping_bag', Gifts: 'redeem',
};

/** An expense's icon in Splitz: by its category, a receipt when it has none. */
export const categoryIcon = (category?: string): string =>
  category ? SPLIT_ICONS[category] ?? anyCategory(category) : 'receipt_long';
