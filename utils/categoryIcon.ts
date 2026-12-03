/**
 * A category's icon (Material Symbols), shared by New entry and the category
 * picker (components/CategoryPicker.tsx).
 */
export const categoryIcon = (cat: string): string => {
  const l = cat.toLowerCase();
  if (l === 'sales') return 'storefront';
  if (l === 'fees received' || l === 'professional fees') return 'request_quote';
  if (l === 'purchases') return 'inventory_2';
  if (l.includes('wages')) return 'badge';
  if (l.includes('office')) return 'business_center';
  if (l === 'marketing') return 'campaign';
  if (l === 'bank charges') return 'account_balance';
  if (l === 'gst paid' || l === 'tds paid' || l === 'income tax') return 'receipt';
  if (l === 'capital introduced' || l === 'drawings') return 'savings';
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
