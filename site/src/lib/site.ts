/** The office: SERNET's, which takes in post for Wall·ette. */
const OFFICE = {
  street: ["B/201, Hemu Classic Premises CS Ltd", "67, S V Road, Opp. New Era Cinema", "Malad (West)"],
  city: "Mumbai",
  state: "Maharashtra",
  pin: "400064",
} as const;

/** The app has the same contact details and the same words about SERNET (utils/site.ts); scripts/check-who-we-are.mjs compares them. */
export const COMPANY = {
  brand: "Wall·ette",
  /** Who runs Wall·ette and answers for it: its developer, as an individual. */
  legalName: "Akshat Vora",
  operatorRelationship: "Wall·ette is built and run by Akshat Vora, an independent developer in Mumbai, and backed by SERNET.",
  endorsement: "Backed by SERNET",
  /** What that means: SERNET's full legal name, what it does and what it doesn't. At the foot of every page. */
  backerRole: "SERNET Financial Services Private Limited publishes Wall·ette's iPhone app. It doesn't advise on, approve or guarantee anything in it.",
  descriptor: "Money Tracking & Budgeting",
  founder: "Akshat",
  grievanceOfficer: "Akshat Vora",
  grievanceTitle: "Grievance Officer",
  supportEmail: "akshatbvora@gmail.com",
  phone: "+91 88504 90510",
  phoneUrl: "tel:+918850490510",
  hours: "Monday to Friday, 10:00 to 18:00 IST",
  dataAccessNote: "SERNET has no access to your account or your financial records.",
  nonAdvisory: "Wall·ette helps you organise recorded transactions and manage your own budgets. It does not recommend investments or provide personalised investment advice.",
  privacyProcessing: "The original statement is processed on your device. Extracted transaction records are stored in your private account to support synchronisation.",
  office: OFFICE,
  address: `${OFFICE.street.join(", ")}, ${OFFICE.city}, ${OFFICE.state} ${OFFICE.pin}, India`,
  addressLines: [OFFICE.street[0], OFFICE.street[1], `${OFFICE.street[2]}, ${OFFICE.city}`, `${OFFICE.state} ${OFFICE.pin}, India`],
  siteUrl: "https://wall-ette.com",
  appUrl: "/app",
  tagline: "Your personal finance companion",
  promise: "Import your statement, check the numbers and understand your spending, transfers and commitments - all in one place.",
} as const;

export const FEATURE_SECTIONS = [
  { id: "import", title: "Import statements" },
  { id: "expenses", title: "Expense tracker" },
  { id: "flow", title: "Money flow" },
  { id: "left-to-spend", title: "Left to spend" },
] as const;

/** Named, never drawn: a bank's logo is its own, and a row of them looks like a list of partners. */
export const BANKS = [
  { name: "IDFC FIRST", formats: ["PDF", "Excel"] },
  { name: "HDFC", formats: ["Excel"] },
  { name: "SBI", formats: ["PDF"] },
  { name: "Kotak Mahindra", formats: ["PDF"] },
  { name: "Union Bank of India", formats: ["PDF"] },
  { name: "Saraswat Bank", formats: ["PDF"] },
] as const;
