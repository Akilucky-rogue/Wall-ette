/**
 * Shops, apps and billers Wall-ette knows by name (from 1.10.0): the name to
 * show for a payment to them and the category it goes in.
 *
 * They're found in a statement's narration even when the bank cut the name
 * short: IDFC FIRST keeps 8 letters of a UPI payee's name and 7 of its UPI
 * ID ("UPI/DR/…/MC DONAL/HDFC/mcdonal/…", "…/BIGTREE /UTIB/bookmys/…"), and
 * some payments name the company behind the brand (Hardcastle Restaurants
 * runs McDonald's in the west and south, BigTree Entertainment is
 * BookMyShow). services/categorize.ts files a row by them when no rule of its
 * own did; services/analyticsService.ts shows the brand's name.
 *
 * Only public brands: never a person's name. Keys are lower-case letters and
 * digits. No imports beyond types, so the check scripts can run it in Node.
 */
import type { Category } from '../types';

export interface Brand {
  /** As people know it. */
  name: string;
  /** Null for a payment app or wallet: it names how someone paid, not what for. */
  category: Category | null;
  /** The brand's names, the companies behind it and its UPI IDs, as letters and digits. */
  keys: readonly string[];
}

const B = (name: string, category: Category | null, ...keys: string[]): Brand => ({ name, category, keys });

export const BRANDS: readonly Brand[] = [
  // Payment apps and wallets: how someone paid, not a shop. They're here so a
  // cut-short name ("googlep", "amazonp") isn't taken for a shop.
  B('Google Pay', null, 'googlepay', 'gpay'),
  B('PhonePe', null, 'phonepe'),
  B('Paytm', null, 'paytm', 'paytmqr', 'one97'),
  B('Amazon Pay', null, 'amazonpay', 'amazonpayindia'),
  B('BHIM', null, 'bhimupi'),
  B('MobiKwik', null, 'mobikwik', 'onemobikwik'),
  B('BharatPe', null, 'bharatpe'),

  // Food delivery
  B('Zomato', 'Food Delivery', 'zomato', 'zomatoltd'),
  B('Swiggy', 'Food Delivery', 'swiggy', 'bundltechnologies'),
  B('McDelivery', 'Food Delivery', 'mcdelivery'),
  B('EatSure', 'Food Delivery', 'eatsure', 'rebelfoods', 'faasos', 'behrouz', 'ovenstory'),
  B('Box8', 'Food Delivery', 'box8'),
  B('magicpin', 'Food Delivery', 'magicpin'),

  // Dining
  B("McDonald's", 'Dining', 'mcdonalds', 'mcdonald', 'hardcastle', 'hardcastlerestaurants', 'connaughtplazarestaurants'),
  B("Domino's", 'Dining', 'dominos', 'jubilantfoodworks', 'jubilantfood'),
  B('KFC', 'Dining', 'kfc', 'devyaniinternational'),
  B('Pizza Hut', 'Dining', 'pizzahut'),
  B('Burger King', 'Dining', 'burgerking', 'restaurantbrandsasia'),
  B('Subway', 'Dining', 'subway'),
  B("Haldiram's", 'Dining', 'haldiram', 'haldirams'),
  B('Barbeque Nation', 'Dining', 'barbequenation'),
  B('Wow! Momo', 'Dining', 'wowmomo'),
  B('Jumbo King', 'Dining', 'jumboking'),
  B('Burger Singh', 'Dining', 'burgersingh'),
  B('Taco Bell', 'Dining', 'tacobell'),
  B('Theobroma', 'Dining', 'theobroma'),
  B('Keventers', 'Dining', 'keventers'),
  B('Baskin-Robbins', 'Dining', 'baskinrobbins'),
  B('Krispy Kreme', 'Dining', 'krispykreme'),
  B('Mad Over Donuts', 'Dining', 'madoverdonuts'),
  B('Biryani By Kilo', 'Dining', 'biryanibykilo'),
  B('Daalchini', 'Dining', 'daalchini'),

  // Coffee and tea
  B('Starbucks', 'Coffee', 'starbucks', 'tatastarbucks'),
  B('Café Coffee Day', 'Coffee', 'cafecoffeeday', 'coffeeday'),
  B('Third Wave Coffee', 'Coffee', 'thirdwavecoffee', 'thirdwave'),
  B('Blue Tokai', 'Coffee', 'bluetokai'),
  B('Chaayos', 'Coffee', 'chaayos', 'sunshineteahouse'),
  B('Chai Point', 'Coffee', 'chaipoint'),
  B('Tim Hortons', 'Coffee', 'timhortons'),
  B('Costa Coffee', 'Coffee', 'costacoffee'),

  // Groceries
  B('Blinkit', 'Groceries', 'blinkit', 'grofers', 'blinkcommerce'),
  B('Zepto', 'Groceries', 'zepto', 'kiranakart', 'zeptonow'),
  B('BigBasket', 'Groceries', 'bigbasket', 'supermarketgrocery', 'innovativeretail'),
  B('Swiggy Instamart', 'Groceries', 'instamart'),
  B('JioMart', 'Groceries', 'jiomart'),
  B('DMart', 'Groceries', 'dmart', 'avenuesupermarts'),
  B('Reliance Smart', 'Groceries', 'reliancesmart', 'reliancefresh', 'smartbazaar'),
  B('More', 'Groceries', 'moresupermarket', 'moreretail'),
  B("Nature's Basket", 'Groceries', 'naturesbasket'),
  B("Spencer's", 'Groceries', 'spencers'),
  B('Star Bazaar', 'Groceries', 'starbazaar'),
  B('Licious', 'Groceries', 'licious', 'delightfulgourmet'),
  B('FreshToHome', 'Groceries', 'freshtohome'),
  B('Country Delight', 'Groceries', 'countrydelight'),
  B('Milkbasket', 'Groceries', 'milkbasket'),

  // Getting around
  B('Uber', 'Taxi & Cab', 'uber', 'uberindia', 'ubertrip'),
  B('Ola', 'Taxi & Cab', 'olacabs', 'anitechnologies', 'olamoney'),
  B('Rapido', 'Taxi & Cab', 'rapido', 'roppen', 'roppentransportation'),
  B('BluSmart', 'Taxi & Cab', 'blusmart'),
  B('Meru', 'Taxi & Cab', 'merucabs'),
  B('Mumbai Metro', 'Metro', 'mumbaimetro', 'mumbaimetroone', 'mmopl', 'mml3', 'mml3afc', 'mahamumbaimetro', 'mmmocl', 'mmrda'),
  B('Delhi Metro', 'Metro', 'delhimetro', 'dmrc'),
  B('Namma Metro', 'Metro', 'nammametro', 'bmrcl'),
  B('Hyderabad Metro', 'Metro', 'hyderabadmetro', 'ltmetro', 'hmrl'),
  B('Chennai Metro', 'Metro', 'chennaimetro', 'cmrl'),
  B('Pune Metro', 'Metro', 'punemetro', 'mahametro'),
  B('Kochi Metro', 'Metro', 'kochimetro', 'kmrl'),
  B('IRCTC', 'Train', 'irctc', 'irctcltd'),
  B('UTS', 'Train', 'utsonmobile'),
  B('IndiGo', 'Flights', 'indigo', 'interglobeaviation', 'goindigo'),
  B('Air India', 'Flights', 'airindia', 'airindiaexpress'),
  B('SpiceJet', 'Flights', 'spicejet'),
  B('Akasa Air', 'Flights', 'akasaair', 'snvaviation'),
  B('MakeMyTrip', 'Travel', 'makemytrip'),
  B('Goibibo', 'Travel', 'goibibo', 'ibibogroup'),
  B('Cleartrip', 'Travel', 'cleartrip'),
  B('EaseMyTrip', 'Travel', 'easemytrip'),
  B('Yatra', 'Travel', 'yatraonline'),
  B('ixigo', 'Travel', 'ixigo', 'letravenues'),
  B('redBus', 'Transport', 'redbus'),
  B('AbhiBus', 'Transport', 'abhibus'),
  B('OYO', 'Hotel', 'oyorooms', 'oravelstays', 'oravel'),
  B('Airbnb', 'Hotel', 'airbnb'),
  B('Booking.com', 'Hotel', 'bookingcom'),
  B('Indian Oil', 'Fuel', 'indianoil', 'iocl'),
  B('HP Petrol', 'Fuel', 'hpcl', 'hindustanpetroleum'),
  B('Bharat Petroleum', 'Fuel', 'bpcl', 'bharatpetroleum'),
  B('Nayara', 'Fuel', 'nayaraenergy', 'nayara'),
  B('Jio-bp', 'Fuel', 'jiobp'),
  B('Shell', 'Fuel', 'shellindia'),

  // Shopping
  B('Amazon', 'Online Shopping', 'amazon', 'amazonin', 'amazonseller', 'amazonretail'),
  B('Flipkart', 'Online Shopping', 'flipkart', 'flipkartinternet'),
  B('Myntra', 'Online Shopping', 'myntra', 'myntradesigns'),
  B('Ajio', 'Online Shopping', 'ajio'),
  B('Meesho', 'Online Shopping', 'meesho', 'fashnear'),
  B('Nykaa', 'Online Shopping', 'nykaa', 'fsnecommerce'),
  B('Tata CLiQ', 'Online Shopping', 'tatacliq'),
  B('Snapdeal', 'Online Shopping', 'snapdeal'),
  B('FirstCry', 'Online Shopping', 'firstcry', 'brainbees'),
  B('Lenskart', 'Shopping', 'lenskart'),
  B('Decathlon', 'Shopping', 'decathlon'),
  B('Zudio', 'Clothing', 'zudio'),
  B('Westside', 'Clothing', 'westside', 'trentlimited', 'trentltd'),
  B('Max Fashion', 'Clothing', 'maxfashion'),
  B('Pantaloons', 'Clothing', 'pantaloons'),
  B('Shoppers Stop', 'Clothing', 'shoppersstop'),
  B('Lifestyle', 'Clothing', 'lifestylestores'),
  B('Fabindia', 'Clothing', 'fabindia'),
  B('Manyavar', 'Clothing', 'manyavar', 'vedantfashions'),
  B('Uniqlo', 'Clothing', 'uniqlo'),
  B('Croma', 'Electronics', 'croma', 'infinitiretail'),
  B('Vijay Sales', 'Electronics', 'vijaysales'),
  B('Reliance Digital', 'Electronics', 'reliancedigital'),
  B('boAt', 'Electronics', 'boatlifestyle', 'imaginemarketing'),
  B('IKEA', 'Furniture', 'ikea'),
  B('Pepperfry', 'Furniture', 'pepperfry'),
  B('Urban Ladder', 'Furniture', 'urbanladder'),
  B('Tanishq', 'Shopping', 'tanishqjewellery', 'tanishqjewel', 'titancompany'),
  B('CaratLane', 'Shopping', 'caratlane'),
  B('Kalyan Jewellers', 'Shopping', 'kalyanjewellers'),
  B('Malabar Gold', 'Shopping', 'malabargold'),
  B('Joyalukkas', 'Shopping', 'joyalukkas'),
  B('Senco Gold', 'Shopping', 'sencogold'),

  // Entertainment and subscriptions
  B('BookMyShow', 'Movies', 'bookmyshow', 'bigtree', 'bigtreeentertainment'),
  B('PVR INOX', 'Movies', 'pvrinox', 'pvrcinemas', 'pvrltd', 'inoxleisure', 'inoxmovies'),
  B('Cinépolis', 'Movies', 'cinepolis'),
  B('Netflix', 'Streaming', 'netflix', 'netflixcom'),
  B('JioHotstar', 'Streaming', 'jiohotstar', 'hotstar', 'novidigital', 'jiocinema'),
  B('Prime Video', 'Streaming', 'primevideo', 'amazonprime'),
  B('ZEE5', 'Streaming', 'zee5'),
  B('SonyLIV', 'Streaming', 'sonyliv'),
  B('Tata Play', 'Bills', 'tataplay', 'tatasky'),
  B('Spotify', 'Music', 'spotify'),
  B('YouTube Premium', 'Music', 'youtubepremium'),
  B('JioSaavn', 'Music', 'jiosaavn'),
  B('Google Play', 'Subscriptions', 'googleplay', 'playstore', 'playstoreapp'),
  B('Apple', 'Subscriptions', 'applecombill', 'itunes', 'appleservices', 'appstore'),
  B('LinkedIn', 'Subscriptions', 'linkedin'),
  B('Bumble', 'Subscriptions', 'bumble', 'bumbledating'),
  B('Tinder', 'Subscriptions', 'tinder'),
  B('Times Prime', 'Subscriptions', 'timesprime'),

  // Software and online services
  B('Lovable', 'Software', 'lovable', 'lovabledev'),
  B('OpenAI', 'Software', 'openai', 'chatgpt'),
  B('Anthropic', 'Software', 'anthropic', 'claudeai'),
  B('GitHub', 'Software', 'github'),
  B('Notion', 'Software', 'notion', 'notionso'),
  B('Figma', 'Software', 'figma'),
  B('Canva', 'Software', 'canva'),
  B('Adobe', 'Software', 'adobe'),
  B('Microsoft', 'Software', 'microsoft', 'msft'),
  B('Google Workspace', 'Software', 'googleworkspace', 'gsuite'),
  B('Google Cloud', 'Software', 'googlecloud'),
  B('Amazon Web Services', 'Software', 'amazonwebservices', 'awsindia'),
  B('Vercel', 'Software', 'vercel'),
  B('Netlify', 'Software', 'netlify'),
  B('Replit', 'Software', 'replit'),
  B('DigitalOcean', 'Software', 'digitalocean'),
  B('GoDaddy', 'Software', 'godaddy'),
  B('Hostinger', 'Software', 'hostinger'),
  B('Namecheap', 'Software', 'namecheap'),
  B('Zoom', 'Software', 'zoomvideo', 'zoomus'),
  B('Dropbox', 'Software', 'dropbox'),

  // Phone, internet and home
  B('Airtel', 'Phone & Internet', 'airtel', 'bhartiairtel'),
  B('Jio', 'Phone & Internet', 'reliancejio', 'jioinfocomm', 'myjio'),
  B('Vi', 'Phone & Internet', 'vodafoneidea', 'vodafone'),
  B('BSNL', 'Phone & Internet', 'bsnl'),
  B('ACT Fibernet', 'Phone & Internet', 'actfibernet', 'atriaconvergence'),
  B('Hathway', 'Phone & Internet', 'hathway'),
  B('Excitel', 'Phone & Internet', 'excitel'),
  B('Tata Power', 'Utilities', 'tatapower'),
  B('Adani Electricity', 'Utilities', 'adanielectricity', 'adanielec'),
  B('MSEDCL', 'Utilities', 'mahadiscom', 'msedcl'),
  B('BEST', 'Utilities', 'bestundertaking'),
  B('Torrent Power', 'Utilities', 'torrentpower'),
  B('BESCOM', 'Utilities', 'bescom'),
  B('TNEB', 'Utilities', 'tangedco', 'tneb'),
  B('CESC', 'Utilities', 'cesc', 'cesclimited'),
  B('Mahanagar Gas', 'Utilities', 'mahanagargas'),
  B('Adani Total Gas', 'Utilities', 'adanigas', 'adanitotalgas'),
  B('IGL', 'Utilities', 'indraprasthagas'),
  B('Gujarat Gas', 'Utilities', 'gujaratgas'),
  B('Indane', 'Utilities', 'indane', 'indanegas'),
  B('HP Gas', 'Utilities', 'hpgas'),
  B('Bharatgas', 'Utilities', 'bharatgas'),

  // Health
  B('PharmEasy', 'Pharmacy', 'pharmeasy'),
  B('Tata 1mg', 'Pharmacy', 'tata1mg', '1mg'),
  B('Netmeds', 'Pharmacy', 'netmeds'),
  B('Apollo Pharmacy', 'Pharmacy', 'apollopharmacy', 'apollo247'),
  B('MedPlus', 'Pharmacy', 'medplus'),
  B('Wellness Forever', 'Pharmacy', 'wellnessforever'),
  B('Truemeds', 'Pharmacy', 'truemeds'),
  B('Practo', 'Doctor & Hospital', 'practo'),
  B('Apollo Hospitals', 'Doctor & Hospital', 'apollohospitals'),
  B('Fortis', 'Doctor & Hospital', 'fortishealthcare', 'fortis'),
  B('Thyrocare', 'Healthcare', 'thyrocare'),
  B('Dr Lal PathLabs', 'Healthcare', 'lalpathlabs', 'drlalpathlabs'),
  B('Metropolis', 'Healthcare', 'metropolis', 'metropolishealthcare'),
  B('Redcliffe Labs', 'Healthcare', 'redcliffe'),
  B('Healthians', 'Healthcare', 'healthians'),
  B('Cult.fit', 'Gym', 'cultfit', 'curefit'),
  B('Urban Company', 'Personal Care', 'urbancompany', 'urbanclap'),

  // Money
  B('Star Health', 'Insurance', 'starhealth'),
  B('Care Health', 'Insurance', 'carehealth'),
  B('Niva Bupa', 'Insurance', 'nivabupa'),
  B('Acko', 'Insurance', 'acko'),
  B('Digit Insurance', 'Insurance', 'godigit'),
  B('Policybazaar', 'Insurance', 'policybazaar'),
  B('Zerodha', 'Investment', 'zerodha'),
  B('Groww', 'Investment', 'groww', 'nextbillion'),
  B('Upstox', 'Investment', 'upstox', 'rksv'),
  B('Angel One', 'Investment', 'angelone', 'angelbroking'),
  B('Kuvera', 'Investment', 'kuvera'),
  B('ET Money', 'Investment', 'etmoney'),
  B('INDmoney', 'Investment', 'indmoney'),
  B('Cybrilla', 'Investment', 'cybrilla'),
  B('CAMS', 'Investment', 'camsonline', 'computerage'),
  B('KFintech', 'Investment', 'kfintech', 'karvy'),
  B('MF Central', 'Investment', 'mfcentral'),
  B('Bajaj Finance', 'Loan & EMI', 'bajajfinance', 'bajajfinserv'),
  B('Home Credit', 'Loan & EMI', 'homecredit'),
  B('LazyPay', 'Loan & EMI', 'lazypay'),
  B('CRED', 'Credit Card', 'cred', 'dreamplug'),

  // Learning and giving
  B("BYJU'S", 'Education', 'byjus', 'thinkandlearn'),
  B('Unacademy', 'Education', 'unacademy', 'sortinghat'),
  B('Physics Wallah', 'Education', 'physicswallah'),
  B('Coursera', 'Courses', 'coursera'),
  B('Udemy', 'Courses', 'udemy'),
  B('upGrad', 'Courses', 'upgrad'),
  B('Duolingo', 'Courses', 'duolingo'),
  B('Kindle', 'Books', 'kindle'),
  B('Crossword', 'Books', 'crossword'),
  B('GiveIndia', 'Charity', 'giveindia'),
  B('Ketto', 'Charity', 'ketto'),
  B('Milaap', 'Charity', 'milaap'),
  B('Supertails', 'Pets', 'supertails'),
  B('Heads Up For Tails', 'Pets', 'headsupfortails'),
  B('Ferns N Petals', 'Gifts', 'fernsnpetals'),
];

const letters = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]/g, '');

const BY_KEY = new Map<string, Brand>();
for (const b of BRANDS) for (const k of b.keys) BY_KEY.set(letters(k), b);
const KEYS = [...BY_KEY.keys()];

/**
 * The brand one narration field names, or null:
 *   - the field is a key, or starts with one of six letters or more
 *     ("ZOMATO LTD", "swiggy.stores"); shorter keys only match whole;
 *   - or, when `cut` says the bank cut this field short (IDFC FIRST: a payee
 *     filling all 8 characters, a UPI ID all 7), it's the start of a key, six
 *     letters or more ("MC DONAL", "bookmys"), and every key it could be the
 *     start of is the same brand.
 * A UPI ID counts by the part before "@", an app store's "Sold by …" by the
 * seller. A sure match wins over a cut-short one.
 */
export function brandOf(field: string, cut = false): Brand | null {
  const raw = (field.includes('@') ? field.slice(0, field.indexOf('@')) : field).replace(/^\s*sold by\s+/i, '');
  const f = letters(raw);
  if (f.length < 3) return null;
  const exact = BY_KEY.get(f);
  if (exact) return exact;
  // The longest key the field starts with ("amazonpayindia" over "amazon").
  let sure: Brand | null = null;
  let sureLength = 0;
  for (const k of KEYS) {
    if (k.length >= 6 && k.length > sureLength && f.startsWith(k)) { sure = BY_KEY.get(k)!; sureLength = k.length; }
  }
  if (sure || !cut || f.length < 6) return sure;
  let short: Brand | null = null;
  for (const k of KEYS) {
    if (k.length <= f.length || !k.startsWith(f)) continue;
    const b = BY_KEY.get(k)!;
    if (short && short !== b) return null; // could be either: say neither
    short = b;
  }
  return short;
}

// What a payee field can't be: the payment's rail and words the bank adds.
const NOT_A_NAME = /^(?:upi|mob|dr|cr|rev|neft|imps|rtgs|ift|nach|ach|pos|ecom|visa|mastercard|rupay|pay|payment|collect|mandate|generat\w*)$/i;
// A bank's code ("UTIB", "YESB"): the field after it is the payee's UPI ID (IDFC FIRST).
const BANK_CODE = /^[A-Z]{4}$/;

const isName = (field: string): boolean => {
  const f = field.trim();
  return !NOT_A_NAME.test(f) && !BANK_CODE.test(f) && !f.includes('@') && (f.match(/[a-z]/gi) || []).length >= 3
    && !/^[A-Z]{4}0[A-Z0-9]{6}$/i.test(f) && !/\d{5,}/.test(f);
};

/**
 * The brand a narration's payee or UPI ID names, for its category or its
 * name: the first field that is a name, and the UPI ID (after "@"'s owner,
 * or after the payee's bank code). A note typed after them isn't read, so
 * "…/RAVI SHAH/HDFC/ravi/zomato split" names no shop. A cut-short UPI ID is
 * only read when the payee was cut short too: a whole name that isn't a
 * shop ("…/TANISHQ /HDFC/tanishq/…") is a person, whatever their UPI ID
 * starts with. A payment app on its own ("…/Google P/…/googlep/…") names no
 * shop: null.
 */
export function brandIn(fields: readonly string[]): Brand | null {
  const rest = fields.slice(1);
  const name = rest.find(isName);
  const nameCut = name !== undefined && name.length === 8;
  const read: { field: string; cut: boolean }[] = [];
  if (name) read.push({ field: name, cut: nameCut });
  rest.forEach((f, i) => {
    if (f.includes('@')) read.push({ field: f, cut: false });
    else if (i > 0 && BANK_CODE.test(rest[i - 1].trim())) read.push({ field: f, cut: f.length === 7 && (!name || nameCut) });
  });
  for (const { field, cut } of read) {
    const b = brandOf(field, cut);
    if (b?.category) return b;
  }
  return null;
}
