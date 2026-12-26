import type { ComparisonApp } from "./compare-model";

/**
 * Facts from each app's own pages, in our words; what we couldn't confirm is said to be unverified.
 * `checked`: move a day only after reading that app's own page again.
 */
export const COMPARISON_PEERS: ComparisonApp[] = [
  {
    "id": "fold",
    "name": "Fold",
    "kind": "Automatic personal-finance tracker for India.",
    "origin": "India · Lunchbrake Classic Private Limited, Bengaluru, founded in 2019. It says it is a SEBI-registered Investment Adviser.",
    "countries": "Indian bank accounts; its FAQ counts 26 banks in December 2026. No joint, company or LLP accounts. Works from India and six other countries, including the US, UK and UAE.",
    "india": "Built for India, on RBI's Account Aggregator framework.",
    "tracking": "Banks connect through an Account Aggregator (Finvu or CAMS Finserv); it says it doesn't read SMS. Credit cards are read from card emails and statements in a connected Gmail account, or in mail you forward. Mutual funds and shares can be linked; PPF and fixed deposits are added by hand.",
    "storage": "Not local-only. It says data is encrypted, kept in AWS data centres in India and never sold. Account Aggregators can't read what they pass on. How long data is kept wasn't verified.",
    "platforms": "iPhone and Android; the web app comes with Fold Plus.",
    "price": "Fold Lite: free. Fold Plus: ₹999/year, with no monthly plan. Fold Believer: ₹24,999 once, for life.",
    "trial": "7 days of Fold Plus free for new members. There is a student discount.",
    "features": "Free: spending, net worth, investments, a credit score and shared Spaces. Plus adds more cards and mailboxes, a full credit report, an AI chat (beta), CSV export and larger Spaces.",
    "fit": "Someone with accounts at supported Indian banks who wants automatic tracking without SMS permissions.",
    "caveat": "Card tracking needs a connected Gmail account or forwarded card emails. Check your exact bank before subscribing.",
    "checked": {
      "price": "2026-12-26",
      "details": "2026-12-26"
    },
    "sources": [
      {
        "label": "Official FAQ: plans, banks, cards and storage",
        "url": "https://fold.money/faq"
      },
      {
        "label": "Supported banks",
        "url": "https://help.fold.money/hc/en-us/articles/17395285542290-Supported-Banks"
      },
      {
        "label": "What an Account Aggregator can see",
        "url": "https://help.fold.money/hc/en-us/articles/17258458172690-Can-the-Account-Aggregator-view-my-data-How-is-my-data-kept-secure"
      }
    ]
  },
  {
    "id": "axio",
    "name": "axio",
    "kind": "SMS money manager within a financial-products and lending app.",
    "origin": "India · run by Axio Digital Private Limited, owned by CapFloat Financial Services, which Amazon bought in 2025.",
    "countries": "India-focused; exact supported bank/message-format list not verified. SMS detection is not bank connectivity.",
    "india": "Tracks Indian bank, UPI, credit-card and wallet transactional messages, subject to message recognition.",
    "tracking": "Reads business, service and transactional SMS once you allow it; its guide says personal messages and OTPs aren't read. Account Aggregator and file-import support not verified.",
    "storage": "Not local-only. Its guide says SMS data stays on the phone; its privacy policy allows encrypted backups to servers in India, without personal SMS or OTPs, and says personal data isn't sold. Loan data is kept by CapFloat or a lending partner.",
    "platforms": "Android. Its site also names the App Store, but we couldn't confirm an iPhone version of the tracker. Web dashboard not verified.",
    "price": "No price for the tracker on its site or its Google Play listing. Loan interest and other financial-product charges are separate.",
    "trial": "None found: no paid tracker plan is shown.",
    "features": "Automatic categorisation, daily/monthly summaries, category budgets, spending alerts, bill reminders, notes, tags and receipts; loans and fixed deposits in the same app.",
    "fit": "An Indian Android user who receives transaction SMS and wants automatic tracking without linking a bank.",
    "caveat": "Requires SMS permissions and is also a credit-products platform.",
    "checked": {
      "price": "2026-12-26",
      "details": "2026-12-26"
    },
    "sources": [
      {
        "label": "Official site",
        "url": "https://www.axio.co.in/"
      },
      {
        "label": "Official tracking guide",
        "url": "https://www.axio.co.in/blogs/managing-money-with-axio"
      },
      {
        "label": "Operator and privacy policy",
        "url": "https://www.axio.co.in/axio-digital-privacy-policy"
      },
      {
        "label": "Official Android listing",
        "url": "https://play.google.com/store/apps/details?id=com.daamitt.walnut.app&hl=en_IN"
      },
      {
        "label": "Amazon's purchase of axio",
        "url": "https://www.aboutamazon.in/news/company-news/amazon-acquires-axio"
      }
    ]
  },
  {
    "id": "mojek",
    "name": "Mojek",
    "kind": "Account-connected personal-finance tracker.",
    "origin": "Mojek Solutions Private Limited, incorporated in India; financial-data services involve Shreem Datatech Solutions Private Limited.",
    "countries": "Indian bank accounts only; official help says downloads available in India, USA and Canada, but registration requires an Indian mobile number.",
    "india": "Its site counts 26 banks; its help centre names SBI, HDFC, ICICI, Axis, Kotak and Yes Bank among those it supports.",
    "tracking": "Banks connect through the Account Aggregator Finvu; it says it doesn't read SMS. Card spending is read from card emails and statements in Gmail or Outlook. Shares, mutual funds and deposits can be linked. Manual entry and file imports not verified.",
    "storage": "Not local-only: its terms say financial data is kept on Shreem Datatech servers. It says it never sells data or shows ads. Server location not verified.",
    "platforms": "Android, on Google Play. Its site also mentions iOS but links to no App Store page, and shows no web app.",
    "price": "Free today, with no paid plan named on its site. Its help centre has said it will charge once its beta ends.",
    "trial": "None needed while everything is free.",
    "features": "Accounts in one place, budgets, bills, subscriptions, goals and net worth; merchant search, notes, statement downloads and an AI assistant.",
    "fit": "Someone with accounts at supported Indian banks who wants automatic tracking and can accept that later prices aren't known.",
    "caveat": "Card tracking needs access to your mailbox. Downloading it abroad does not mean banks abroad are supported.",
    "checked": {
      "price": "2026-12-26",
      "details": "2026-11-26"
    },
    "sources": [
      {
        "label": "Official site: banks, cards and price",
        "url": "https://www.mojek.money/"
      },
      {
        "label": "Where to download it",
        "url": "https://www.mojek.money/download"
      },
      {
        "label": "Operator and server storage",
        "url": "https://www.mojek.money/terms-conditions"
      },
      {
        "label": "Supported banks",
        "url": "https://mojekmoney.help.center/article/1019-supported-banks"
      },
      {
        "label": "Countries and registration requirements",
        "url": "https://mojekmoney.help.center/article/1036-can-i-download-mojek-as-an-nri"
      },
      {
        "label": "Pricing after the beta",
        "url": "https://mojekmoney.help.center/article/1014-is-mojek-a-free-app"
      }
    ]
  },
  {
    "id": "realbyte",
    "name": "Realbyte Money Manager",
    "kind": "Manual financial ledger with double-entry bookkeeping.",
    "origin": "Realbyte Inc.; official Google Play developer address is Seoul, South Korea.",
    "countries": "Multi-currency manual tracking; no verified direct-bank country or institution list.",
    "india": "Suitable for manually recording Indian finances; Indian bank linking and AA support not verified.",
    "tracking": "Manual entry, recurring transactions and spreadsheet-related tools. Links between a debit card and an account are bookkeeping, not live bank feeds.",
    "storage": "Device and optional Google Drive backups are documented; paid Data Sync also exists. Privacy policy permits account-data processing and advertising.",
    "platforms": "Android, iPhone and iPad; PC Manager accesses the mobile ledger over Wi-Fi, rather than a verified standalone cloud dashboard.",
    "price": "US App Store: free, or a Remove Ads edition at US$5.99 once; Data Sync US$2.49/month or US$19.99/year. India and Android prices not verified.",
    "trial": "Standard Data Sync trial not verified.",
    "features": "Double-entry accounts, budgets, asset charts, receipt photos, recurring transfers, calendar views and PC editing.",
    "fit": "Someone wanting detailed bookkeeping and willing to maintain records rather than rely on automatic bank feeds.",
    "caveat": "Data synchronization is not bank synchronization; platform purchases and features differ.",
    "checked": {
      "price": "2026-12-26",
      "details": "2026-11-26"
    },
    "sources": [
      {
        "label": "US iOS subscription prices and features",
        "url": "https://apps.apple.com/us/app/money-manager-expense-budget/id560481810"
      },
      {
        "label": "Remove Ads edition (US)",
        "url": "https://apps.apple.com/us/app/money-manager-remove-ads/id564730202"
      },
      {
        "label": "Android and developer origin",
        "url": "https://play.google.com/store/apps/details?id=com.realbyteapps.moneymanagerfree&hl=en_US"
      },
      {
        "label": "Backups",
        "url": "https://help.realbyteapps.com/hc/en-us/articles/360042747934-How-to-backup-and-restore-data"
      },
      {
        "label": "Privacy",
        "url": "https://realbyteapps.com/policy/privacy.html"
      }
    ]
  },
  {
    "id": "cashew",
    "name": "Cashew",
    "kind": "Local-first expense tracker and customizable budget planner.",
    "origin": "James Kokoska / DapperAppDeveloper. Terms use Ontario law; founding country not verified.",
    "countries": "Multi-currency manual/import tracking; no verified country-specific bank-feed coverage.",
    "india": "Can track Indian spending manually or through imports; Indian AA and direct-bank support not verified.",
    "tracking": "Manual entry and CSV import/export; official guides also describe notification/SMS-message scanning, Apple Pay Shortcuts and other automation. These are not universal bank synchronization.",
    "storage": "On-device financial database with optional Google Drive backup/sync; developer says no central financial-data server.",
    "platforms": "Android, iPhone/iPad and web; official FAQ says web does not support Cashew Pro.",
    "price": "US iOS Pro: US$1.49/month, US$11.99/year or US$19.99 lifetime; free app available. Android and iOS purchases are separate; Indian prices not verified.",
    "trial": "Standard trial duration not verified.",
    "features": "Flexible-period budgets, charts, recurring bills/reminders, customization, multiple currencies and CSV migration.",
    "fit": "Someone prioritizing local records, flexible visual budgeting and manual/import-based control.",
    "caveat": "Automation requires setup and varies by platform; optional cloud and AI workflows involve external services.",
    "checked": {
      "price": "2026-12-26",
      "details": "2026-11-26"
    },
    "sources": [
      {
        "label": "Developer and US iOS prices",
        "url": "https://apps.apple.com/us/app/cashew-expense-budget-tracker/id6463662930"
      },
      {
        "label": "Privacy and governing law",
        "url": "https://cashewapp.web.app/policy.html"
      },
      {
        "label": "Imports, automation, web and licensing",
        "url": "https://cashewapp.web.app/faq.html"
      },
      {
        "label": "Android listing",
        "url": "https://play.google.com/store/apps/details?hl=en_US&id=com.budget.tracker_app"
      }
    ]
  },
  {
    "id": "spendee",
    "name": "Spendee",
    "kind": "Cloud-synced budgeting app with optional bank feeds.",
    "origin": "SPENDEE a.s., registered in Prague, Czech Republic.",
    "countries": "Its pricing page names over 9,000 banks in 36 countries; exact institution availability must be checked in-app. Connections use Salt Edge or Plaid.",
    "india": "India pricing exists, but the reviewed India bank page returned no bank matches. Indian bank-feed support remains unverified.",
    "tracking": "Manual entry, file import and Premium read-only bank synchronization; Premium also advertises receipt scanning.",
    "storage": "Cloud backup/sync; official material says data is encrypted in transit and on servers, never sold, and exportable/deletable.",
    "platforms": "Mobile and web service; current feature parity across Android, iOS and web not verified.",
    "price": "India iOS: free tier; Plus ₹249/month or ₹2,999/year; Premium ₹599/month or ₹3,999/year. Store / country prices differ.",
    "trial": "Current help says duration and eligibility depend on plan/store offer; a universal seven-day trial is not confirmed.",
    "features": "Budgets, category insights, shared wallets, multi-device sync and exports; Premium adds bank feeds and automatic categorization.",
    "fit": "Someone wanting shared cloud budgeting, with bank automation only after confirming their exact institution.",
    "caveat": "Regional pricing and a global bank count do not establish Indian bank connectivity.",
    "checked": {
      "price": "2026-12-26",
      "details": "2026-11-26"
    },
    "sources": [
      {
        "label": "India pricing",
        "url": "https://www.spendee.com/in/pricing/"
      },
      {
        "label": "US pricing",
        "url": "https://www.spendee.com/pricing"
      },
      {
        "label": "Bank availability",
        "url": "https://www.spendee.com/help/supported-banks/"
      },
      {
        "label": "India banks and storage disclosures",
        "url": "https://www.spendee.com/in/banks/"
      },
      {
        "label": "Trial conditions",
        "url": "https://www.spendee.com/help/free-trial/"
      },
      {
        "label": "Operator and privacy",
        "url": "https://www.spendee.com/privacy-policy/"
      },
      {
        "label": "Connection partners",
        "url": "https://www.spendee.com/budget-app-with-bank-sync/"
      }
    ]
  },
  {
    "id": "money-lover",
    "name": "Money Lover",
    "kind": "Budgeting and money manager with a separate bank-feed subscription.",
    "origin": "Finsify; official company site lists Hanoi, Vietnam.",
    "countries": "Official listings name Vietnam, Thailand, Indonesia, Malaysia, Hong Kong, Singapore and the Philippines, with differences between listings. Current supported institutions require in-app verification.",
    "india": "Manual multi-currency tracking is available; Indian bank connectivity was not verified.",
    "tracking": "Manual entries and recurring transactions; separate Linked Wallet subscription automatically synchronizes supported banks. General transaction-file imports not verified.",
    "storage": "Cloud synchronization; support describes encrypted bank data on Google- and Amazon-managed servers and read-only bank connections.",
    "platforms": "Android, iPhone/iPad, Apple Watch and web. Company site also mentions Windows, but current availability was not verified.",
    "price": "US App Store: Premium US$19.99 once, for life (bank feeds excluded). Linked Wallet, the bank feed, is listed at US$2.49 and US$2.99 a month; its yearly price was not verified.",
    "trial": "Seven-day Linked Wallet trial for first-time subscribers; separate from Premium.",
    "features": "Budgets, multiple wallets, bills, recurring entries, debts/loans, savings goals, travel currencies and paid exports.",
    "fit": "Someone wanting manual multi-currency budgeting or supported Southeast Asian bank feeds.",
    "caveat": "Premium does not include Linked Wallet, and the free version shows ads. Verify what a purchase includes at checkout.",
    "checked": {
      "price": "2026-12-26",
      "details": "2026-11-26"
    },
    "sources": [
      {
        "label": "US iOS prices and platforms",
        "url": "https://apps.apple.com/us/app/money-lover-money-manager/id486312413"
      },
      {
        "label": "Company origin",
        "url": "https://finsify.com/"
      },
      {
        "label": "Additional named bank countries",
        "url": "https://apps.apple.com/vn/app/money-lover-money-manager/id486312413"
      },
      {
        "label": "Linked Wallet pricing structure, trial and storage",
        "url": "https://moneylover.zendesk.com/hc/en-us/articles/35707018765209-Linked-Bank-Wallet-Subscription"
      },
      {
        "label": "Web and Premium entitlements",
        "url": "https://web.moneylover.me/store/"
      }
    ]
  },
  {
    "id": "lunch-money",
    "name": "Lunch Money",
    "kind": "Flexible budgeting and financial tracking.",
    "origin": "Founded in 2019 by Jen; Lunchbag Labs, Inc., Toronto, Canada.",
    "countries": "Bank sync in the US, Canada and selected European countries; 160+ currencies. Manual entry / imports extend tracking beyond bank-sync coverage.",
    "india": "No Indian bank sync listed. Manual entry and CSV/PDF imports are alternatives; Indian app-store availability was not verified.",
    "tracking": "Optional bank sync, manual entry, CSV/PDF imports and API; supports 160+ currencies.",
    "storage": "Cloud service with AES-256 encryption, optional 2FA and read-only bank access. Says it does not sell information for advertising.",
    "platforms": "Web, with official iOS and Android companion apps.",
    "price": "US$10/month, or a yearly price you choose: US$60, US$100 (preselected), US$120 or US$150.",
    "trial": "30 days; no credit card required.",
    "features": "Flexible budgets, rules, splits, tags, reports, net worth, crypto tracking and API.",
    "fit": "Multicurrency households, internationally mobile users and people who want an API.",
    "caveat": "Country coverage does not guarantee every institution or account type. Server residency not verified.",
    "checked": {
      "price": "2026-12-26",
      "details": "2026-11-26"
    },
    "sources": [
      {
        "label": "Coverage and platforms",
        "url": "https://lunchmoney.app/"
      },
      {
        "label": "Company origin",
        "url": "https://lunchmoney.app/media-kit/"
      },
      {
        "label": "Official pricing",
        "url": "https://lunchmoney.app/pricing"
      },
      {
        "label": "Security",
        "url": "https://lunchmoney.app/features/security"
      }
    ]
  },
  {
    "id": "money-pro",
    "name": "Money Pro",
    "kind": "Personal bookkeeping, budgeting and bill planning.",
    "origin": "Operated by iBear LLC. Founding country and Money Pro launch year were not established from current official sources.",
    "countries": "Manual tracking is independent of bank feeds. An official 2022 announcement covered US/Canada connections; current full coverage is not verified.",
    "india": "Indian bank sync and Indian store availability unverified. Manual tracking does not require a connected bank.",
    "tracking": "Manual entries, file imports and optional GOLD bank downloads.",
    "storage": "Local by default; paid Money Pro Sync stores data locally and in the cloud. Cloud-account deletion does not erase device copies.",
    "platforms": "iOS/iPadOS, Android, macOS and Windows; no browser app established.",
    "price": "US App Store: US$0.99 to download; PLUS US$4.99/month, GOLD US$9.99/month. Other PLUS and GOLD purchases, US$19.99 to US$69.99, are listed without their period. Android and Windows prices not verified.",
    "trial": "Standard trial duration not verified.",
    "features": "Rollover budgets, scheduled bills, reports, assets/liabilities, multiple profiles and shared tracking.",
    "fit": "Users wanting detailed desktop/mobile bookkeeping with optional cloud synchronization.",
    "caveat": "Several editions and separate purchases per platform make its price hard to compare. Current bank coverage and yearly prices were not verified.",
    "checked": {
      "price": "2026-12-26",
      "details": "2026-11-26"
    },
    "sources": [
      {
        "label": "Publisher pricing on US App Store",
        "url": "https://apps.apple.com/us/app/money-pro-personal-finance-ar/id918609651"
      },
      {
        "label": "Operator and platforms",
        "url": "https://ibearsoft.com/terms.html"
      },
      {
        "label": "Storage and subscriptions",
        "url": "https://money.pro/faq/"
      },
      {
        "label": "Features",
        "url": "https://money.pro/guide/"
      },
      {
        "label": "Historical bank announcement",
        "url": "https://money.pro/blog/2022/06/23/online-banking-for-us-canada/"
      }
    ]
  },
  {
    "id": "fast-budget",
    "name": "Fast Budget",
    "kind": "Expense tracking and category budgeting.",
    "origin": "Operated by AppFer S.R.L., Italy. Founding and launch dates unverified.",
    "countries": "Bank selector covers the EU, UK, Canada and selected countries in Latin America and Asia; India is not listed. Manual access is separate.",
    "india": "India is absent from the bank selector. Indian store availability unverified; manual tracking is available without bank sync.",
    "tracking": "Manual transactions and CSV/XLS imports; Ultra adds Salt Edge bank downloads and automatic categorization.",
    "storage": "Financial data stored online for eligible synchronization plans; otherwise local storage with recommended Dropbox backups. Free mobile tier has ads, but entered financial data is not sold/shared with advertisers.",
    "platforms": "Android and iOS; web app requires Premium or Ultra.",
    "price": "Free tier plus Pro, Premium and Ultra. Their prices show only on the app's own Store page and were not verified.",
    "trial": "Standard trial duration not verified.",
    "features": "Category budgets, recurring transactions, subscriptions, savings goals and reports. Pro removes ads and limits, Premium adds sync between devices and the web app, Ultra adds bank sync.",
    "fit": "Mobile-first expense tracking, especially with a supported European bank.",
    "caveat": "A country in the bank selector does not guarantee every bank there: check yours in the app.",
    "checked": {
      "price": "2026-12-26",
      "details": "2026-11-26"
    },
    "sources": [
      {
        "label": "Web features",
        "url": "https://fastbudget.app/web-app"
      },
      {
        "label": "Operator",
        "url": "https://fastbudget.app/legal/terms-of-service"
      },
      {
        "label": "Current bank-country selector",
        "url": "https://fastbudget.app/bank-sync"
      },
      {
        "label": "Bank synchronization",
        "url": "https://fastbudget.app/faq/answer/bank/faq-bank-sync"
      },
      {
        "label": "Plans and purchasing",
        "url": "https://fastbudget.app/faq/answer/purchases/faq-purchases-and-subscriptions"
      },
      {
        "label": "Data storage and privacy",
        "url": "https://fastbudget.app/faq/answer/sync/faq-user-data"
      }
    ]
  },
  {
    "id": "ynab",
    "name": "YNAB",
    "kind": "Active allocation-based budgeting.",
    "origin": "Jesse Mecham launched the commercial spreadsheet in September 2004; Taylor Brown joined development in 2006. Incorporation geography was not verified.",
    "countries": "Direct Import for selected US, Canadian, UK and European institutions. Elsewhere use manual entry or file imports; currency support is separate from bank coverage.",
    "india": "Indian institutions are not supported for Direct Import. Manual/file-based tracking is the alternative; Indian app-store availability unverified.",
    "tracking": "Assign available money to categories, then maintain the plan using manual entries, file imports or optional bank imports.",
    "storage": "Cloud-synchronized with encryption in transit and at rest. Financial data is not sold; marketing advertising may constitute sale/share under some state privacy laws.",
    "platforms": "Web and mobile apps; iOS/Android storefront availability by country not individually checked.",
    "price": "US$14.99/month or US$109/year, plus applicable tax. Up to six people can share one subscription.",
    "trial": "34 days; direct signup requires no credit card. Students can get a year free.",
    "features": "Category allocations, savings targets, debt planning, transaction reconciliation and device synchronization.",
    "fit": "People willing to actively maintain a spending plan rather than only monitor expenses.",
    "caveat": "Not every institution or account type is supported within covered countries. Server residency not verified.",
    "checked": {
      "price": "2026-12-26",
      "details": "2026-11-26"
    },
    "sources": [
      {
        "label": "Official pricing and trial",
        "url": "https://www.ynab.com/pricing"
      },
      {
        "label": "Origin timeline",
        "url": "https://www.ynab.com/about/timeline"
      },
      {
        "label": "Bank coverage limitations",
        "url": "https://support.ynab.com/en_us/my-bank-isnt-listed-HJivlLavle.md"
      },
      {
        "label": "European country list",
        "url": "https://support.ynab.com/en_us/direct-import-in-europe-Syae1z_A9.md"
      },
      {
        "label": "Security and privacy",
        "url": "https://www.ynab.com/security"
      }
    ]
  },
  {
    "id": "copilot",
    "name": "Copilot Money",
    "kind": "Automated personal-finance tracking and budgeting.",
    "origin": "Founded in 2019 by Andrés Ugarte and launched in 2020. Teams operate in New York and Santiago.",
    "countries": "Officially available in the US and supports US-based accounts only, across 16,000+ institutions. Chilean operations do not imply Chilean bank support.",
    "india": "No Indian bank support; service is US-focused. Indian availability not established.",
    "tracking": "Read-only account aggregation with automated categorization and adaptable budgets.",
    "storage": "Provider-hosted financial data, not local-only; bank credentials handled by connection providers. Financial information is not sold or used for advertising, but marketing identifiers may be shared.",
    "platforms": "Web, iPhone, iPad and Mac; no native Android app listed.",
    "price": "US$119/year standard, shown at US$109 as a limited-time offer. The monthly plan was US$18 when last read, on 26 November 2026.",
    "trial": "One month for new users; subscription selection required and auto-renewal applies.",
    "features": "Budgets, subscriptions, savings goals, cash flow, investments, net worth and automated categorization, for up to three people on one account.",
    "fit": "US users wanting automated financial monitoring, particularly on Apple devices.",
    "caveat": "The US$9/month it displays is the yearly plan's equivalent, not monthly billing. Hosting region and offer end date unverified.",
    "checked": {
      "price": "2026-12-26",
      "details": "2026-11-26"
    },
    "sources": [
      {
        "label": "Official pricing",
        "url": "https://copilot.money/pricing/"
      },
      {
        "label": "Origin, coverage and features",
        "url": "https://www.copilot.money/faq"
      },
      {
        "label": "Launch and operating locations",
        "url": "https://www.copilot.money/careers"
      },
      {
        "label": "Trial and availability",
        "url": "https://help.copilot.money/en/articles/11157550-quick-start-guide"
      },
      {
        "label": "Privacy policy",
        "url": "https://www.copilot.money/privacy-policy"
      }
    ]
  },
  {
    "id": "monarch",
    "name": "Monarch Money",
    "kind": "Household financial aggregation, budgeting and planning.",
    "origin": "US company founded in 2018 by Val Agostino, Jon Sutherland and Ozzie Osman; fully remote.",
    "countries": "Official summary states US availability with partial Canadian-institution support, using multiple providers across 13,000+ institutions. Worldwide access and complete Canadian coverage are not established.",
    "india": "No Indian bank support or supported Indian service availability established.",
    "tracking": "Automatic account aggregation and transaction categorization, with category-based or Flex budgeting.",
    "storage": "Cloud-synchronized with encryption in transit/at rest and MFA. Read-only connections; ad-free and does not sell financial data.",
    "platforms": "Web, iOS and Android.",
    "price": "US web pricing: Core US$14.99/month or US$99.99/year; Plus US$199.99/year. Plus monthly pricing not verified.",
    "trial": "Seven days.",
    "features": "Household collaboration, budgets, reports, recurring bills, goals, investments and net worth; Plus adds forecasting and deeper planning tools.",
    "fit": "Couples and households seeking a consolidated financial dashboard.",
    "caveat": "Check exact institution support, especially in Canada. Core and Plus have different planning tools; Plus monthly billing not verified.",
    "checked": {
      "price": "2026-12-26",
      "details": "2026-11-26"
    },
    "sources": [
      {
        "label": "Official pricing and trial",
        "url": "https://www.monarch.com/pricing"
      },
      {
        "label": "Company origin and features",
        "url": "https://www.monarch.com/about"
      },
      {
        "label": "Official coverage summary",
        "url": "https://www.monarch.com/llms.txt"
      },
      {
        "label": "Security",
        "url": "https://www.monarch.com/security"
      }
    ]
  },
  {
    "id": "everydollar",
    "name": "EveryDollar",
    "kind": "Ramsey-style zero-based budgeting.",
    "origin": "Created by US-based Ramsey Solutions and launched in 2015, following Dave Ramsey's earlier budgeting tools.",
    "countries": "Mobile downloads and Premium are US-only. Official support says the free browser version can be used internationally; Premium bank connectivity is US-focused.",
    "india": "Free browser budgeting is the supported international alternative. Indian mobile downloads, Premium and Indian bank sync are not supported.",
    "tracking": "Free version uses manual tracking; Premium streams bank transactions for assignment to budget lines.",
    "storage": "Account-based hosted service with encryption and third-party bank processing through Mastercard Connect/Plaid. Hosting region and a product-specific no-data-sale promise were not verified.",
    "platforms": "Web, iOS and Android; mobile apps restricted to US storefronts.",
    "price": "Free tier; Premium US$17.99/month or US$79.99/year.",
    "trial": "14 days for Premium; new-user eligibility applies.",
    "features": "Zero-based budgets, sinking funds and shared household budgeting; Premium adds bank streaming, paycheck planning, insights, coaching and financial-roadmap tools.",
    "fit": "Followers of Ramsey's Baby Steps and beginners wanting a straightforward spending plan.",
    "caveat": "Premium requires US-based registration/payment eligibility. Exact bank and account compatibility must be checked in-app.",
    "checked": {
      "price": "2026-12-26",
      "details": "2026-11-26"
    },
    "sources": [
      {
        "label": "Official pricing and trial",
        "url": "https://www.ramseysolutions.com/money/everydollar/premium"
      },
      {
        "label": "What Premium costs",
        "url": "https://everydollar.help.ramseysolutions.com/hc/en-us/articles/21544207900685-EveryDollar-Premium-Subscription-Cost"
      },
      {
        "label": "Origin",
        "url": "https://www.ramseysolutions.com/budgeting/why-we-built-everydollar"
      },
      {
        "label": "International restrictions",
        "url": "https://everydollar.help.ramseysolutions.com/hc/en-us/articles/360032444792-Using-EveryDollar-Outside-the-United-States"
      },
      {
        "label": "Features and method",
        "url": "https://www.ramseysolutions.com/budgeting/everydollar-a-faster-easier-way-to-budget"
      },
      {
        "label": "Data security",
        "url": "https://everydollar.help.ramseysolutions.com/hc/en-us/articles/11300204792845-EveryDollar-Data-Security"
      }
    ]
  },
  {
    "id": "quickbooks",
    "name": "QuickBooks Online",
    "kind": "Cloud business accounting.",
    "origin": "Intuit · US company. Regional product editions differ.",
    "countries": "Regional editions are offered internationally; bank connectivity and features vary by country.",
    "india": "Availability in India and Indian bank connections were not verified; a global edition does not mean India is included.",
    "tracking": "Automatic bank feeds and categorization, manual bookkeeping, invoices and receipt capture.",
    "storage": "Vendor-hosted cloud storage; not local-only. Storage jurisdiction and detailed sharing practices were not verified.",
    "platforms": "Web browser and mobile access.",
    "price": "US standard monthly: Free US$0 (one bank account, two invoices a month); Simple Start US$38; Essentials US$85; Plus US$140; Advanced US$340. Annual pricing not verified.",
    "trial": "30-day trial on eligible new monthly subscriptions; cannot combine with the introductory discount. Regional terms differ.",
    "features": "Income and expenses, invoicing, financial reports and tax workflows; higher tiers add inventory and project profitability.",
    "fit": "Small businesses needing accounting rather than household budgeting.",
    "caveat": "Prices and capabilities are region-specific; exact bank support requires checking the connection directory.",
    "checked": {
      "price": "2026-12-26",
      "details": "2026-11-26"
    },
    "sources": [
      {
        "label": "US pricing and Free tier",
        "url": "https://quickbooks.intuit.com/pricing/"
      },
      {
        "label": "What QuickBooks Free includes",
        "url": "https://quickbooks.intuit.com/online/free/"
      },
      {
        "label": "US subscription prices",
        "url": "https://quickbooks.intuit.com/subscription/"
      },
      {
        "label": "International availability and cloud FAQ",
        "url": "https://quickbooks.intuit.com/global/faq/"
      },
      {
        "label": "Global pricing and trial",
        "url": "https://quickbooks.intuit.com/global/pricing/"
      }
    ]
  },
  {
    "id": "actual-budget",
    "name": "Actual Budget",
    "kind": "Open-source envelope budgeting.",
    "origin": "Community-developed, MIT-licensed project; original founding date and country were not verified.",
    "countries": "Manual tracking is independent of bank coverage. Optional bank-sync providers: SimpleFIN (North America), Enable Banking (Europe), Pluggy.ai (Brazil) and Akahu (New Zealand).",
    "india": "Manual entry and supported file imports are possible; no Indian bank-sync provider was verified.",
    "tracking": "Manual entry, CSV/QIF/OFX/QFX/CAMT imports and optional bank synchronization.",
    "storage": "Local-first with optional hosted synchronization and end-to-end encryption. Bank-sync tokens remain server-side and outside budget E2EE.",
    "platforms": "Windows, macOS, Linux and web/mobile-browser interface.",
    "price": "The software is free. Hosting and bank services cost extra: its documentation quotes SimpleFIN at US$1.50/month or US$15/year.",
    "trial": "No trial needed for free software; external hosting/provider trial terms were not verified.",
    "features": "Envelope budgets, split transactions, rules, net-worth and cash-flow reports, custom reports.",
    "fit": "Privacy-conscious, hands-on budgeters comfortable choosing hosting and bank services.",
    "caveat": "GoCardless is not accepting new accounts; provider coverage and fees vary.",
    "checked": {
      "price": "2026-12-26",
      "details": "2026-11-26"
    },
    "sources": [
      {
        "label": "Local-first budgeting",
        "url": "https://actualbudget.org/"
      },
      {
        "label": "Official repository and installation",
        "url": "https://github.com/actualbudget/actual/"
      },
      {
        "label": "Supported bank providers and token security",
        "url": "https://actualbudget.org/docs/advanced/bank-sync/"
      },
      {
        "label": "Transaction imports",
        "url": "https://actualbudget.org/docs/transactions/importing/"
      },
      {
        "label": "SimpleFIN pricing",
        "url": "https://actualbudget.org/docs/advanced/bank-sync/simplefin/"
      }
    ]
  },
  {
    "id": "credit-karma",
    "name": "Credit Karma",
    "kind": "Credit tools plus personal-finance tracking.",
    "origin": "Founded in 2007 in San Francisco, United States; now Intuit Credit Karma.",
    "countries": "Verified finance-tracking offering is the US experience, advertising 12,000+ institutions. Canadian/UK feature parity was not verified.",
    "india": "Made for the US; sign-up from India and Indian bank connections were not verified.",
    "tracking": "Linked accounts update daily with automatic transaction categorization and spending summaries.",
    "storage": "Hosted online service with encryption in transit and at rest. Its security statement restricts sale/sharing with unaffiliated parties for their own marketing; personalized recommendations use member data.",
    "platforms": "Web, iOS and Android.",
    "price": "Free: US$0, with no subscription.",
    "trial": "No paid trial required for the free tracking service.",
    "features": "Spending, transactions, net worth, recurring bills and Left After Bills, alongside credit scores and monitoring.",
    "fit": "Free financial overview combined with credit visibility.",
    "caveat": "Its money tracking is separate from credit reports. It may not cover everything Mint did, and may differ outside the US.",
    "checked": {
      "price": "2026-12-26",
      "details": "2026-11-26"
    },
    "sources": [
      {
        "label": "Free finance tracking and bank coverage",
        "url": "https://www.creditkarma.com/cash-flow"
      },
      {
        "label": "Company history",
        "url": "https://www.creditkarma.com/about"
      },
      {
        "label": "US origin background",
        "url": "https://www.creditkarma.com/res/docs/CK_overview.pdf"
      },
      {
        "label": "Security and privacy",
        "url": "https://www.creditkarma.com/about/security"
      },
      {
        "label": "Platforms",
        "url": "https://www.creditkarma.com/credit/i/credit-karma-app"
      }
    ]
  },
  {
    "id": "empower",
    "name": "Empower Personal Dashboard",
    "kind": "Free financial aggregation and investment dashboard.",
    "origin": "Former Personal Capital dashboard, transitioned to Empower branding; original founding details were not verified.",
    "countries": "Linked accounts support US-based institutions in USD only; signup requires a valid US phone number.",
    "india": "Indian institutions are not supported for linking; international assets can be represented manually, subject to signup eligibility.",
    "tracking": "Aggregates linked bank, investment and credit accounts; manual accounts cover unsupported assets.",
    "storage": "Hosted data centers with AES-256 encryption for credentials and personal data, plus device verification/two-factor authentication.",
    "platforms": "Web and mobile app; individual mobile OS support was not independently verified.",
    "price": "Dashboard: free, US$0. Investment advice is a separate paid service; consult its own terms.",
    "trial": "Dashboard is free rather than a time-limited trial.",
    "features": "Net worth, spending/cash flow, portfolio analysis and retirement scenarios.",
    "fit": "Investment and net-worth oversight rather than detailed envelope budgeting.",
    "caveat": "Free Dashboard and paid advisory services are separate products; advisory fees are not a Dashboard subscription.",
    "checked": {
      "price": "2026-12-26",
      "details": "2026-11-26"
    },
    "sources": [
      {
        "label": "Dashboard features",
        "url": "https://www.empower.com/tools"
      },
      {
        "label": "Personal Capital transition and free dashboard",
        "url": "https://www.empower.com/empower-personal-wealth-transition"
      },
      {
        "label": "US-only linked institutions and signup requirements",
        "url": "https://support-personalwealth.empower.com/hc/en-us/articles/201169680-Can-I-link-an-international-account-in-Empower-Personal-Dashboard"
      },
      {
        "label": "Dashboard security",
        "url": "https://support-personalwealth.empower.com/hc/en-us/articles/201169540-Multiple-Layers-of-Security"
      },
      {
        "label": "Separate advisory pricing",
        "url": "https://www.empower.com/products-solutions/investment-accounts"
      }
    ]
  },
  {
    "id": "mint",
    "name": "Mint",
    "kind": "Discontinued personal-finance service; historical entry only.",
    "origin": "Mountain View, California service acquired by Intuit in 2009; Intuit identifies Aaron Patzer as founder.",
    "countries": "No current availability; historical country coverage was not verified from official archival sources.",
    "india": "No current service; historical Indian bank support was not verified.",
    "tracking": "Historically aggregated online accounts and categorized transactions for financial tracking.",
    "storage": "Historical online service; archival storage jurisdiction, retention and privacy details were not verified.",
    "platforms": "No live platform; historical platform coverage was not fully verified.",
    "price": "Current monthly/yearly pricing is not applicable; historical pricing was not verified.",
    "trial": "Not applicable: discontinued.",
    "features": "Historical spending, net-worth tracking, transaction categorization and financial goals.",
    "fit": "Historical comparisons and migration context only.",
    "caveat": "Kept for history only: no sign-up. Intuit directs former users to Credit Karma, which may not cover everything Mint did.",
    "checked": {
      "price": "2026-11-26",
      "details": "2026-11-26"
    },
    "status": "discontinued",
    "sources": [
      {
        "label": "Current Mint retirement landing page",
        "url": "https://mint.intuit.com/"
      },
      {
        "label": "Intuit acquisition and US location",
        "url": "https://investors.intuit.com/news-events/press-releases/detail/1005/intuit-completes-acquisition-of-mint-com"
      },
      {
        "label": "Historical goals and founder",
        "url": "https://investors.intuit.com/news-events/press-releases/detail/880/paying-off-debt-made-easier-with-mint-com"
      },
      {
        "label": "Migration announcement",
        "url": "https://www.creditkarma.com/about/releases/intuit-credit-karma-welcomes-all-minters"
      }
    ]
  },
  {
    "id": "rocket-money",
    "name": "Rocket Money",
    "kind": "Subscription management and personal-finance tracking.",
    "origin": "US company founded in 2015 as Truebill by the Mokhtarzada brothers; acquired in 2021 and renamed in 2022.",
    "countries": "Official FAQ describes Plaid connectivity to 12,000+ US institutions; non-US eligibility was not conclusively verified.",
    "india": "Made for the US; sign-up from India and Indian bank connections were not verified.",
    "tracking": "Linked transactions support spending categorization, recurring-charge detection and subscription tracking.",
    "storage": "Hosted service with TLS/AES-256 protection. Rocket Money says bank credentials go directly to Plaid rather than being stored by Rocket Money.",
    "platforms": "Web and mobile app; individual mobile OS support was not separately verified.",
    "price": "Free: US$0. Premium: you choose the price, generally US$7–14/month. Premium+: US$15/month plus tax, billed monthly only.",
    "trial": "7 days free for new Premium members; eligibility depends on signup terms.",
    "features": "Subscriptions, spending, budgeting and savings goals; some of it, such as budgeting and help with cancelling, needs Premium. Bill negotiation and an AI assistant come with Premium+.",
    "fit": "Identifying recurring charges and simplifying subscription management.",
    "caveat": "Since 2 November 2026 bill negotiation comes only with Premium+, without a separate success fee. Prices vary by platform and offer.",
    "checked": {
      "price": "2026-12-26",
      "details": "2026-11-26"
    },
    "sources": [
      {
        "label": "Features, bank coverage and security",
        "url": "https://www.rocketmoney.com/faq"
      },
      {
        "label": "Company origin and rebrand",
        "url": "https://www.rocketmoney.com/press-inquiries"
      },
      {
        "label": "Pricing tiers",
        "url": "https://www.rocketmoney.com/learn/personal-finance/how-much-does-rocket-money-cost"
      },
      {
        "label": "Pricing variability and trial",
        "url": "https://help.rocketmoney.com/en/articles/2217739-how-much-does-rocket-money-cost"
      },
      {
        "label": "Bill negotiation in Premium+",
        "url": "https://help.rocketmoney.com/en/articles/17141357-bill-negotiations-is-moving-to-premium"
      }
    ]
  },
  {
    "id": "simplifi",
    "name": "Quicken Simplifi",
    "kind": "Paid cloud household budgeting and financial tracking.",
    "origin": "Quicken product; precise launch date and origin country were not verified.",
    "countries": "Designed for the US and Canada and their financial accounts; advertises 14,000+ institutions.",
    "india": "Indian bank connections are outside the documented US/Canada scope; overseas sign-in may encounter restrictions.",
    "tracking": "Automatic account imports and categorization, with manual asset/liability accounts.",
    "storage": "Cloud-based, unlike Quicken Classic. Quicken names AWS hosting, and encryption in transit and at rest.",
    "platforms": "Web browser, iOS and Android.",
    "price": "Yearly plans only: US$6.99/month equivalent as standard, US$83.88/year. New members were offered US$3.99/month equivalent for their first year, until 13 December 2026.",
    "trial": "No free trial; a 30-day money-back guarantee, with conditions by purchase channel.",
    "features": "Spending Plan, bills/subscriptions, projected cash flow, reports, net worth and investments.",
    "fit": "General-purpose household budgeting with automated account aggregation.",
    "caveat": "Verify institution support and the renewal price: its monthly figures are a yearly bill divided by twelve.",
    "checked": {
      "price": "2026-12-26",
      "details": "2026-11-26"
    },
    "sources": [
      {
        "label": "Features and advertised pricing",
        "url": "https://www.quicken.com/products/simplifi"
      },
      {
        "label": "Countries, platforms and yearly billing",
        "url": "https://support.simplifi.quicken.com/en/articles/3363727-quicken-simplifi-subscription-questions"
      },
      {
        "label": "Aggregation and manual accounts",
        "url": "https://www.quicken.com/features/aggregation/"
      },
      {
        "label": "Cloud security",
        "url": "https://www.quicken.com/privacy-us/security-privacy-practices/"
      },
      {
        "label": "Money-back guarantee",
        "url": "https://www.quicken.com/support/Terms-and-Conditions-For-Exchanging-Canceling-or-Refunding-Quicken-Products/"
      }
    ]
  }
];

export const PEER_IDS = COMPARISON_PEERS.map(app => app.id);
