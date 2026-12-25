/**
 * The public web address (Firebase Hosting, custom domain): the website
 * (site/) with the web app at /app; wall-e-7a113.web.app serves the same.
 * The policy pages are the website's; /privacy.html and /terms.html, where
 * they used to be, redirect to them (firebase.json).
 */
export const SITE_HOST = 'wall-ette.com';
export const SITE_URL = `https://${SITE_HOST}`;
export const PRIVACY_URL = `${SITE_URL}/privacy`;
export const TERMS_URL = `${SITE_URL}/terms`;
/** Referrals, student access and gifts (wall-ette.com/spread). */
export const SPREAD_URL = `${SITE_URL}/spread`;

/**
 * Who makes Wall·ette, who backs it and how to reach them (Account → About).
 * The website has the same (site/src/lib/site.ts); scripts/check-who-we-are.mjs
 * compares them. Support and bank requests go to the email address.
 */
export const MAKER = 'Akshat Vora';
export const SUPPORT_EMAIL = 'akshatbvora@gmail.com';
export const SUPPORT_PHONE = '+91 88504 90510';
export const SUPPORT_PHONE_URL = 'tel:+918850490510';
export const SUPPORT_HOURS = 'Monday to Friday, 10:00 to 18:00 IST';
/** The office: SERNET's, which takes in post for Wall·ette. */
export const OFFICE_ADDRESS = 'B/201, Hemu Classic Premises CS Ltd, 67, S V Road, Opp. New Era Cinema, Malad (West), Mumbai, Maharashtra 400064, India';
/** What "Backed by SERNET" means: SERNET's full legal name, what it does and what it doesn't. */
export const BACKER_ROLE = "SERNET Financial Services Private Limited publishes Wall·ette's iPhone app. It doesn't advise on, approve or guarantee anything in it.";

/**
 * Sender of the password-reset email (Firebase's default for this project).
 * Update it if the Firebase email templates get a custom domain.
 */
export const ACCOUNT_EMAIL_FROM = 'noreply@wall-e-7a113.firebaseapp.com';

/** Wall-ette on Google Play. */
export const PLAY_STORE_URL = 'https://play.google.com/store/apps/details?id=com.wallette.app';

/** Each store's own page for changing or cancelling a plan it bills, for a member who isn't on that phone. */
export const playPlanUrl = (product: string): string =>
  `https://play.google.com/store/account/subscriptions?sku=${product}&package=com.wallette.app`;
export const APPLE_PLANS_URL = 'https://account.apple.com/account/manage/section/subscriptions';

/**
 * Whether the Play listing is public. Until it is, the website's "Get the
 * Android app" banner stays hidden: the old APK download is retired, since a
 * new one would be com.wallette.app signed with the old key, which blocks
 * installing the Play version. Set to true when Production is live, then
 * deploy the website (docs/PLAY_SUBMISSION.md).
 */
export const PLAY_LISTING_PUBLIC = false;
