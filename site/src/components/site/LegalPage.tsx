import { useEffect, useState } from "react";
import { PageHeader } from "@/components/site/PageHeader";
import { COMPANY } from "@/lib/site";

type LegalSection = {
  id: string;
  title: string;
  paragraphs: readonly string[];
};

type LegalDocument = {
  path: string;
  title: string;
  description: string;
  sections: readonly LegalSection[];
};

const backer = "backed by SERNET Financial Services Private Limited (“SERNET”)";

/** What SERNET does and doesn't do (COMPANY.backerRole has it in short). */
const sernet =
  "On the App Store, SERNET publishes the iPhone app: it holds the App Store account and distributes the app for us. It doesn’t advise on, approve or guarantee anything in it. SERNET is not a party to these policies and has no access to your account or your financial records. Being backed by SERNET, or getting the iPhone app through it, doesn’t mean your data goes to SERNET or to any of its other services: nothing is shared with them, and using Wall·ette doesn’t sign you up for anything they offer.";

const scope =
  "Wall·ette is a money-tracking and budgeting tool. It helps you organise your recorded transactions and manage your own budgets. It is not a bank, a SEBI-registered investment adviser or a research analyst. It does not provide financial, tax, legal or investment advice, hold deposits or guarantee financial outcomes.";

const freeNow =
  "Every part of Wall·ette is free to use today. A Free plan and two paid plans, Essential and Plus, are planned; until paid plans start, nothing is charged and no card is asked for. Before any plan starts we will tell you its price and terms, and nothing will be charged without your agreement.";

const pricing =
  "When paid plans start: the Free plan will cost nothing and will not end, with the limits shown on the pricing page (among them one bank account's statements and the last 3 months in Pulse). Essential will cost ₹69 per month or ₹699 per year; Plus will cost ₹89 per month or ₹999 per year. These are the full prices: nothing is added on top. New members will get their first 30 days of either paid plan at ₹0, with card or UPI/bank payment details required to start; the first charge comes on day 31 at the price of the chosen plan and billing period, and cancelling before then costs nothing. Plans will renew automatically until cancelled. Essential can move up to Plus at any time, straight away, paying the price difference for the rest of the current period; Plus can move down to Essential at any time, from the next renewal. Moving from monthly to yearly billing starts straight away: the full yearly price is charged that day and the unused part of the month is added on to the year. A move up that also changes the billing period is charged the same way, at the new plan's full price. Moving from yearly to monthly starts when the paid year ends. Cancelling stops the next renewal and keeps access until the paid period ends, after which you are on the Free plan. After moving down or a plan ending, nothing is deleted: accounts, cards, older months and profiles beyond the plan stay saved and readable, and adding to them needs the bigger plan again. Records are kept when a subscription ends and are deleted only when you delete them or ask us to; export and deletion stay available on every plan. In the Android app, purchases will go through Google Play, whose payment and refund terms apply as well.";

const early =
  "If you join before the day paid plans start, you will have Plus at ₹0 for three months from that day. No payment details are asked for and it does not renew: when it ends you are on the Free plan, unless you choose a paid plan yourself, and nothing you’ve added is deleted.";

const decisions =
  "You remain responsible for checking source records and for your spending, payment, borrowing, tax and investment decisions. To the extent permitted by applicable law, we accept no liability for decisions you make in reliance on the tool. Nothing here excludes liability or consumer remedies that cannot lawfully be excluded.";

const documents = {
  privacy: {
    path: "/privacy",
    title: "Privacy policy",
    description:
      "What Wall·ette keeps, where it’s stored, what is processed only on your device, who can see it, and how to see, export or delete your data.",
    sections: [
      {
        id: "who-we-are",
        title: "Who we are and what this covers",
        paragraphs: [
          `Wall·ette is built and run by Akshat Vora, an independent developer in Mumbai (“we”, “us”), and ${backer}. ${sernet} We decide how the personal data described here is used. This policy covers the Wall·ette Android and iPhone apps, the web app at wall-ette.com/app and this website.`,
          scope,
          "The short version: your financial data belongs to you, is kept in your own private account space, and is never sold, shared for advertising or used for anything other than showing you your own money.",
        ],
      },
      {
        id: "statement-reading",
        title: "Statements are processed on your device",
        paragraphs: [
          "Statement files (PDF, Excel or CSV) are processed entirely on your device, in the app or your browser. The file itself is never uploaded to any server. A password you type to open a protected PDF is used only to open that file and is never saved. We never need your internet-banking password, PIN, CVV or OTP; never send these to anyone, including us.",
          "From version 1.13.0, you can also open a statement in Wall·ette from another app, such as Files, your email or WhatsApp (Open with or Share on Android, Open in or Share on iPhone). Your phone gives Wall·ette a copy of that one file, which stays in the app’s private storage on your phone until the import screen reads it, and is then deleted. Wall·ette reads no other files.",
          "What is saved from an import is the transactions you choose to keep: date, amount, the bank’s description of each payment, category and notes. To tell your bank accounts apart and keep each one’s balance right, Wall·ette also keeps each account’s opening balance, the bank’s name and the last four digits of the account number, never the full number. Each import leaves a record of the statement’s bank, period, how many rows were added or skipped, and the balance check.",
          "From version 1.15.0, Import also reads credit card statements, lenders’ statements and interest certificates, your CAS (Consolidated Account Statement) and your Annual Information Statement (AIS), on your device in the same way, and the file isn’t kept. What is kept is their numbers: a card statement’s rows, as entries like a bank’s, with the card’s bank and the last four digits of its number; a loan’s balance on the statement’s days, how each EMI splits into principal and interest, and an interest certificate’s interest and principal for its year; from a CAS, each fund’s or security’s name, ISIN, units, price and value, and its cost where the CAS gives one; from the AIS, the year’s TDS and the amount paid or credited, by kind of income. Never your PAN, the names in the document, or folio, demat, client, card or loan numbers beyond those last four digits.",
          "From version 1.10.0, a bank’s Excel or CSV statement that Wall·ette can’t read yet can be set up once, and from version 1.11 its PDF statement too: you show it which column is which. The set-up is kept in your account so that bank’s next statements read without questions: the statement’s column headings (with any numbers in them taken out), which column is which, how its dates and amounts are written, the bank’s name and a name you can change; never its rows, amounts or the names in it. Account → Import lists your set-ups, to rename or forget (Account → Your data before version 1.15.0).",
          "Bank descriptions can contain the names of people and businesses you paid. Import only statements you are entitled to use. If you send a statement or screenshot to us by email, that copy leaves your device; cover account numbers and anything unrelated first.",
        ],
      },
      {
        id: "payments-from-apps",
        title: "Payments from your apps (Android)",
        paragraphs: [
          "From version 1.6.0, the Android app can add payments for you from the notifications that payment and bank apps show. It is off until you turn it on in Account → Import → Payments from your apps (Account → Your data before version 1.15.0), after a screen that explains it, and Android then asks you to allow notification access for Wall·ette.",
          "Once on, Android shows Wall·ette every notification, but it keeps only those from Google Pay, PhonePe, Paytm, BHIM, CRED, Navi, MobiKwik, super.money and the banks’ apps listed in that screen, and only ones that show an amount. Every other notification is dropped at once, unread, including your messages, chats, emails and one-time passwords. It never reads SMS.",
          "What it keeps (the app, the notification’s title and text, and when it arrived) stays in the app’s private storage on your phone until it is processed on your device and deleted: from version 1.10.0 straight away, even while Wall·ette is closed, and otherwise when Wall·ette next opens. From each payment it keeps the amount, the day and time, who it was with, the payment reference and the last digits of an account, and adds that entry to your wallet like one you type; payments it isn’t sure about wait on your phone for you to add or dismiss. Each entry is marked with the app it came from. A statement you import later takes that entry’s place.",
          "From version 1.10.0, while Wall·ette is closed your phone shows a notification for each payment added, with Undo, and for each one it isn’t sure about, with Add and Not a payment. On a locked screen they say only that there’s a payment. They are made on your phone; nothing is sent to show them.",
          "Turn it off in the same screen, or remove Wall·ette’s notification access in Android’s settings; signing out turns it off too. Text you share to Wall·ette from another app (Share → Wall·ette) is processed on your device the same way, and only when you share it: from version 1.10.0 a payment it reads with certainty is added, with Undo, and anything else waits for you.",
        ],
      },
      {
        id: "hub",
        title: "Split: sharing costs with friends",
        paragraphs: [
          "From version 1.7.0, Split (called Hub in the Android app until version 1.10.0) lets you split costs with friends, in a group (a trip, a flat) or with one person. A group keeps its name; the people in it, by the names you or they type; and its expenses and payments: what for, the amount, the day, who paid, how it’s split, a category and a note. Unlike the rest of your wallet, a group is shared: everyone who has joined it can see it and add to it, and no one else can.",
          "Friends are added by name only. Wall·ette doesn’t read your contacts, doesn’t ask for anyone’s phone number or email address, and never contacts the people you add. To let someone into a group, you send them an invite link yourself, on WhatsApp for example. A link works for 14 days and any member can turn the group’s links off. Anyone who has a link and signs in can see the group’s name, who invited them and the names of the friends who haven’t joined, and can join. Add other people’s names only if they would expect you to.",
          "Your UPI ID, if you add it, is kept on your place in each of your groups so the others can pay you back: their UPI app opens with your UPI ID and the amount. Only you can change it, and only the people in your groups see it. Wall·ette doesn’t move money or see your payments: a payment by UPI counts once the person paid confirms it arrived.",
          "Linking Split to your wallet is up to you. A payment you split counts only your share as your spending, and your shares of what friends paid count too unless you turn that off (Split → Your shares in Pulse). That is worked out on your device from data the app already holds.",
          "Leaving a group takes you and your UPI ID out of it; your name stays in its history for the others, with a code for your account, so an invite can bring you back to your place. Deleting your account deletes the groups only you were in. In the others, and in groups you had left before, your name is replaced with “Former member” and the code for your account goes, so the people you shared costs with keep the amounts without them. Invite links you made are deleted with it.",
        ],
      },
      {
        id: "family",
        title: "Family: your household’s money together",
        paragraphs: [
          "From version 1.9.0, you can start a family, or join one with a link, to see your household’s money together. A family keeps its name and, for each member, the name they go by in it, what they share and from which month. From version 1.10.0, its owner can also set monthly budgets by category for the household (a category and an amount each), which every member sees against what members share. Up to 10 people who sign in can be in a family, and everyone in it sees what its members share; no one else can.",
          "Each member chooses what the family sees, and can change it at any time: nothing (just their name); monthly totals (what they spent and received each month, what they sent to family in and outside the household, and their spending by category); or every entry (each entry’s day, payee, category and amount, never its notes or which account it was in). You also choose how far back: this month, or up to the last 12 months. Your device works out what you share from your wallet and keeps it up to date. Choosing less, or nothing, takes it out of the family at once. Your wallet itself stays yours: the family never sees your accounts or their balances, your statements, your notes, your settings or the entries you don’t share.",
          "To let someone in, the family’s owner sends them a link themselves. A link works for 14 days, and the owner can turn the family’s links off. Anyone who has a link and signs in can see the family’s name, who invited them and how many people are in it, and can join. Wall·ette doesn’t read your contacts or contact anyone for you.",
          "Profiles you manage are wallets you keep inside your account for family who don’t use Wall·ette, such as a child or a parent: a name you give it, and the entries, accounts, budgets and settings you add to it. Only you can see or change a profile. If you add one to your family, it shares as itself what you choose for it, written from your device while its wallet is open. Keep a profile for someone only if you look after their money or they agree to it, and for a child only if you are their parent or guardian.",
          "From version 1.13.0, a profile is a family member’s, a business’s or a Hindu Undivided Family’s (HUF’s), and keeps a few details of its type that you give it: for a family member, who they are to you and a monthly allowance; for a business, what it does, how it’s set up, its GSTIN if you add one, and, if it bills clients, its invoices (each client’s name, the invoice’s number, dates and amounts, and whether and when it was paid); for an HUF, its karta’s name. A business’s or an HUF’s books, and a business’s presumptive income, are worked out on your device from its entries. Only you can see these, like the rest of the profile, unless you share it.",
          "From version 1.13.0, you can hand a family member’s profile over to their own account, and a child’s too if you are the child’s parent or lawful guardian (see Children below). You send them a link yourself (it works for 14 days, for one person). For a child’s profile, you first confirm that you are 18 or over and the child’s parent or lawful guardian, and give your consent to the child having their own account. When they open the link with a new account, they see your name as you gave it, the profile’s name and how many entries and accounts it has; if they take it, its entries, accounts, budgets and settings move to their account, its place in your family becomes theirs, any share of it ends, and it leaves your account: you then see only what they choose to share. We keep a record of the link (who made it, for which profile, who took it and when) until either account is deleted, and for a child’s account, the record of your consent (with when you gave it) for as long as the child’s account exists.",
          "Leaving a family takes you, your profiles and what you all shared out of it, and the family’s owner can take a member or a profile out. Deleting a profile deletes its wallet, with a business’s invoices, and takes it out of the family. Deleting your account deletes your profiles and the hand-over links you made, and takes you out of your family. A family is deleted, with its links, when its last member leaves.",
        ],
      },
      {
        id: "shared",
        title: "Shared: letting someone see part of your money",
        paragraphs: [
          "From version 1.13.0, you can let someone you choose, such as your chartered accountant, a financial adviser or someone in your family, see part of your money. They need a Wall·ette account of their own. For each person you choose how much they see: the balances of your accounts; or also a summary of each month (money in and out by kind, your income, and your spending by category); or also every entry (its day, payee, category, kind, amount and the name of its account, and its note only if you include notes). You also choose which accounts, which months (the last 12, from a month, or one financial year) and until when (a day you pick, or until you stop it). You can share with up to 3 people.",
          "Before you share, the app says exactly what they will see. Your device works out the copy they see from your wallet and keeps it up to date while you use Wall·ette. It is kept in our database with the share, where only you and that person can read it, and they only until the day you chose. They see account names, never account numbers, and payees with any run of four or more digits (such as an account or reference number) taken out. They can’t change anything. With every entry, their app also groups the entries a tax return may need, such as salary, interest and possible deductions, into a tax pack, from nothing more than they already see. For a business’s or an HUF’s wallet, the copy also says what it is (for a business, what it does, how it’s set up and whether it has GST, never its GSTIN), which entries are in Cash and which two entries are one move between its accounts, so their app can work out its books and a business’s presumptive income the same way your device does. They can download what they see as a file, and a file they download stays with them.",
          "To share, you send them a link yourself. It works for 14 days, for the first person who opens it with their account; anyone else who opens it is told it’s taken. Before opening it, they see whose money it is and what it shows, and when they open it, you see the name they give. They can ask you about an entry they see; the question and your answer are kept with the share, and only you two can read them.",
          "You can change what a share shows, or stop it, at any time, and the person you shared with can stop seeing it. What a share no longer covers is deleted at once; stopping a share deletes its copy, its questions and its links, and so does its last day. Wall·ette keeps a record for you of what you shared, with whom, and each change, opening and ending (Account → Account and security → Sharing history), which no one can edit; it is deleted with your account. Share a profile you manage only with the agreement of the person whose money it is.",
        ],
      },
      {
        id: "information-we-use",
        title: "Everything else we keep",
        paragraphs: [
          "Your account: your email address and a password, handled by Google Firebase Authentication (we never see your password). If you turn on two-step sign-in, Firebase Authentication also keeps the key your authenticator app makes its codes from; it isn’t stored in our database. When you sign up we record which version of the terms you accepted, and when, and that you confirmed you are 18 or over (if you sign up to take a wallet handed over to you, when you take it); for a child’s account, that it was opened with their parent’s or guardian’s consent (see Children below). When the app shows you a notice or a message from us, such as the day paid plans start, we record that you were shown it, and when.",
          "If you sign in with Google instead, Google tells us your email address, your name and the address of your profile picture, and confirms it’s you; we never see your Google password and get no access to your Gmail, Drive, contacts or anything else in your Google account. We use your email address to run your account; your name and picture stay in your sign-in record. You can remove Wall·ette’s access at any time in your Google Account (Security → Your connections to third-party apps and services).",
          "From version 1.12.0, you can sign in with Apple instead, on an iPhone or on the web. Apple tells us your email address, or a private relay address that forwards to it if you choose to hide yours, and, the first time only, your name if you choose to share it; it confirms it’s you, and we never see your Apple Account password. We use the email address to run your account; your name stays in your sign-in record. When you delete your account on an iPhone or the web, we also ask Apple to end Wall·ette’s access. You can end it yourself at any time: on an iPhone, Settings → your name → Sign in with Apple.",
          "Your settings: currency, daily limit, budgets, savings goal, alerts, which payees count as spending, the name you give Wall·ette and your pay day if you give them, and your accounts: for each, the bank, the last four digits of its number, a name if you give it one and what it held when you added it or before its first statement; for Cash, what you counted and when. From version 1.15.0, your books’ settings too: your answers in Review, the values you set for what you own and owe, loans’ and deposits’ terms, counts of Cash and wallets, your budget plan (groups, limits and fixed bills), which months you closed, and the TDS you type for a year. Security log (Android app): the time and method (password or biometric) of each unlock, kept in your account so you can see who opened your wallet.",
          "Crash reports, only if you turn them on (in the Android and iPhone apps): when the app crashes or hits an error, it sends what went wrong (the error, with email addresses, IDs and numbers removed), where in the app’s code it happened, the screens opened just before, the app version, device details such as model, Android or iOS version and free memory, and a random ID for this installation. Reports never include your transactions, statements, balances, payee names or account details, and aren’t linked to your account. They’re off until you turn them on in Account → Account and security, and you can turn them off there again. Before version 1.15.2 they were on unless you turned them off.",
          "Your plan, once paid plans start (Android and iPhone apps): which plan and billing period you have, when it started, renews or ends, whether it is in its free month, renews or is moving to another plan, and whether it was a test purchase. On Android, our server reads this from Google Play using the purchase token Google Play gives the app, and keeps that token to check the purchase again. From version 1.15.1, on iPhone, the app sends our server the App Store’s signed record of the purchase, and Apple sends our server notices when it renews, changes, lapses or is refunded; our server checks Apple’s signature and keeps the purchase’s transaction numbers, product, dates and renewal state, with an identifier the app makes from your account so the purchase can be matched to you. Google Play and the App Store handle the payment themselves: we never see your card, UPI or bank details.",
          "Invites, codes and student access, once paid plans start: your invite code; if you joined with a friend’s code, whose code it was and when, so both of you can get your month; and the gift or institution codes you redeem. If you apply for student access by institution email, we send a code to that address; the email and any unused code are deleted within two days, and after that we keep only a one-way fingerprint (a hash) of the address, so it can’t be used for a second account, together with your course end date. If you ask for a review instead, we keep the institution, course and course end date you give us. Either way you confirm you are 18 or over; we don’t ask for your date of birth or any ID document.",
          "This website: what you send in the contact form (name, email, topic and message), and, if you subscribe to the Monthly Check-in, your email address and where you signed up. Website forms are optional.",
          "Marketing email only with your separate consent: creating an account never subscribes you to anything. The Monthly Check-in has its own form and its own box, unticked until you tick it, and every issue lets you unsubscribe.",
          "We do not collect your contacts, location, advertising identifiers or analytics profiles, and there is no advertising in Wall·ette.",
        ],
      },
      {
        id: "purposes-and-consent",
        title: "Why we use it",
        paragraphs: [
          "To run your account, save your entries and keep them the same on every device, keep your account secure, fix crashes, answer your messages and, if you asked for it, send the newsletter. We do not sell your data, use it for advertising or send it to any AI service.",
          "Insights are processed on your device: spending and income analysis, recurring payments, budgets and Left to spend are computed from your own data where you use the app. Phone notifications, if you allow them, are made on your phone too; nothing is sent to us to make them.",
          "Where we rely on your consent, such as the newsletter or crash reports, you can withdraw it at any time: unsubscribe from the email, turn crash reports off, or delete your account. Withdrawing doesn’t undo processing that was lawful before.",
        ],
      },
      {
        id: "processors-and-disclosures",
        title: "Services we use",
        paragraphs: [
          "Google, through Firebase, is our data processor: Firebase Authentication runs sign-in, including Sign in with Google and Sign in with Apple; Cloud Firestore stores your wallet (entries, settings, security log) and what you send through this website’s forms; Firebase Hosting serves this website and the web app; and Firebase Crashlytics receives the crash reports described above and deletes them after 90 days.",
          "Google Play distributes the Android app and, on Android, says whether a newer version is available; it receives the app version and device details for that, as it does when it updates apps. From version 1.10.0 the app asks it about twice a day, also while Wall·ette is closed, so your phone can tell you when an update is out. When paid plans start, purchases in the Android app go through Google Play’s billing: Google Play takes the payment under its own terms and privacy policy, and tells our server, through Cloud Functions for Firebase, when a subscription starts, renews, changes or ends. From version 1.15.1, purchases in the iPhone app go through Apple’s in-app purchase in the same way: Apple takes the payment under its own terms and privacy policy, and tells our server when a subscription starts, renews, changes, lapses or is refunded. Split’s invite links are made and checked by our server through Cloud Functions for Firebase too.",
          "If student checks by institution email open, the code is sent by Firebase’s Trigger Email extension through an email delivery service; we will name that service here before the check opens.",
          "From version 1.12.0, Apple runs Sign in with Apple under its own terms and privacy policy. If you hide your email address, Apple forwards our emails, such as a password reset link, to your own address.",
          "From version 1.13.0, the iPhone app asks Apple’s App Store which version of Wall·ette it lists, each time the app opens and when you come back to it after a while; Apple receives the app’s identifier, the store’s country and the usual web-request details such as your IP address, and nothing about your account or your money.",
          "The app fetches public currency exchange rates from exchangerate-api.com; that request carries no personal or financial information. From version 1.15.2, fonts come with the app and this website, so no other service hears of your visit to show them; before that they came from Google Fonts. Email you send us is handled by Google (Gmail).",
          "From version 1.15.2, your mutual funds, shares, ETFs and bonds keep the value and date in your CAS, and the app asks no one for their prices. Versions 1.15.0 and 1.15.1 fetched prices on your device at most once a day: the Android and iPhone apps downloaded AMFI’s list of every mutual fund’s NAV and BSE’s list of every listed security’s closing price, which say nothing about what you hold; and the apps and the web app asked mf.captnemo.in, a public NAV service, for the NAVs of each fund in your CAS, sending the fund’s ISIN (the code of the fund, not of you or your folio). Those requests carried the usual web-request details, such as your IP address, and never your folio, units, amounts, name or account. The prices were kept on your device, not in your account, and version 1.15.2 removes them.",
          "We share data only with these providers, for these purposes, or where the law requires it. From version 1.15.2, everything Cloud Firestore stores for us, your wallet included, is kept in Mumbai, India, and our own server (Cloud Functions for Firebase) runs there too. Google’s other services can use servers outside India: Firebase Authentication keeps your sign-in details, such as your email address, in the United States, and crash reports and this website’s pages can be handled in other countries. Before version 1.15.2 your wallet was kept in the United States; we delete that copy within 30 days of the move. Any transfer follows Indian law. Ask us for details of the providers handling your data.",
        ],
      },
      {
        id: "how-we-protect",
        title: "How we keep your data private",
        paragraphs: [
          "Your data is encrypted in transit and at rest by Google’s systems. It is not end-to-end encrypted: our database can read it, so that the app can show it to you on every device you sign in on. Database rules let only your signed-in account read or write your data through the app or website: other users can’t (except in the Split groups and the family you’re in, which their members share, and only what each member chose to share with the family; and, from version 1.13.0, what you chose to share with the people you share with), and SERNET can’t. Two-step sign-in and, on Android, a biometric or password lock add protection, and the Android app keeps your wallet out of device backups and hides its screen from screenshots and the app switcher.",
          "No system can be guaranteed completely secure. Use a device you trust, keep your password to yourself, and tell us at once if you suspect someone else has used your account. If a breach affects your personal data, we will tell you and the authorities as the law requires.",
        ],
      },
      {
        id: "who-can-see",
        title: "Who can see your data",
        paragraphs: [
          "Database rules keep accounts apart, but they don’t stop the people who run the service. Akshat Vora, who runs Wall·ette, is the administrator of the Firebase project that holds your data and so can technically open it. No one else at Wall·ette has that access, and SERNET has none.",
          "He doesn’t look at your entries or account data except: when you ask for help with a problem and agree that he may look at what’s needed to fix it, only that and only for that; to keep the service secure and working, where that can’t be done without it; or when the law requires it, such as a lawful request from an authority. Google, as our processor, runs the systems under its own security and access commitments.",
        ],
      },
      {
        id: "delete",
        title: "Keeping and deleting your data",
        paragraphs: [
          "Your data is kept for as long as your account exists. To delete everything yourself: in the app open Account → Delete account (before version 1.15.0, Account → Account and security → Delete account and all data), type DELETE and enter your password (or confirm with Google or Apple, if you sign in with one of them). Your transactions, settings, security log and account are removed at once from our live database and from that device. To remove only transactions, use Account → Clear all history (Vault → Clear all history before version 1.15.0).",
          "If you can no longer use the app, email us from your registered address with the subject “Data deletion request” and we will delete everything within 30 days. See the data-deletion page for details.",
          "Each phone with the app keeps an offline copy of your wallet so the app works without a connection. The web app keeps a copy only on a computer you’ve said is your own; on any other, your wallet goes when you close the tab. Signing out (once your changes have synced), deleting your account or uninstalling the app removes the copy from that device.",
          "Contact messages are kept while we need them to answer you. Newsletter addresses are kept until you unsubscribe. Crash reports are deleted after 90 days.",
          "Deleted data doesn’t vanish from every copy at the same moment. Google, which runs our database, then removes it from its active systems and backups on its own deletion timeline, which it states takes no more than about six months; until then those copies can’t be opened in Wall·ette.",
          "Records are never deleted because a plan ends, lapses or moves down. Only you delete them, or we do when you ask us to.",
          "Split groups are shared with their members, so they follow their own rule, described under Split above: leaving a group or deleting your account takes you out of it, and a group is deleted when the last person who joined it deletes it or their account.",
          "So is your family, described under Family above: what you share stays only while you share it, leaving or deleting your account takes it out, and a family is deleted when its last member leaves. Profiles you manage are part of your account: deleting one deletes its wallet, and deleting your account deletes them all.",
          "What you share with someone, described under Shared above, stays only while you share it: stopping a share, or its last day, deletes their copy, and deleting your account ends every share you made and every share you could see. Files the person downloaded stay with them.",
          "Your plan details, invite code and student-check records are kept while your account exists and are deleted with it. A gift or student code you used stays marked as used, without saying by whom. Google Play and the App Store keep their own records of your purchases under their terms; cancel a subscription where you bought it (in Google Play, or on an iPhone in Settings → your name → Subscriptions), because deleting your Wall·ette account doesn’t stop it renewing.",
        ],
      },
      {
        id: "your-rights",
        title: "Your rights under Indian law",
        paragraphs: [
          "Under the Digital Personal Data Protection Act, 2023 and its rules, you can ask what we hold and how it’s used, have it corrected or completed, have it erased, withdraw consent, nominate someone to act for you, and have grievances heard.",
          "Most of this you can do yourself: edit any entry in the app, export a full copy from Data Studio (Export → Full backup), and delete your account in Account → Delete account. For anything else, email us with the subject “Privacy rights request”. We may ask for proportionate proof that the account is yours, never your password or an OTP. We reply within two working days and resolve requests within 30 days.",
          "If you are not satisfied, contact the Grievance Officer. After that, you may approach the Data Protection Board of India where it is available, or another competent authority.",
        ],
      },
      {
        id: "children-and-changes",
        title: "Children and changes to this policy",
        paragraphs: [
          "Wall·ette is for all ages, but a child (anyone under 18) can have an account of their own only with the consent of their parent or lawful guardian. When you create an account, you confirm that you are 18 or over; a child can’t sign up on their own. A child’s account can only be opened from a profile their parent or guardian keeps in their own Wall·ette account and hands over to them, after confirming that they are 18 or over and the child’s parent or lawful guardian and giving their consent (see Family above). A parent or guardian can also keep a profile for their child inside their own account without handing it over; then the child doesn’t have an account.",
          "A child’s account keeps the same data as anyone’s, used only to show the child their own money and run the features they use. We don’t track children, monitor their behaviour, show them advertising or use their data in any way likely to harm their well-being; we do none of these for anyone. Until the child turns 18, the parent or guardian who gave consent can ask us to see, correct or erase the child’s data, or withdraw their consent, by writing to us from their own account’s email address. Withdrawing consent deletes the child’s account and its data. A child’s account can’t buy a paid plan or show its entries to anyone through Shared, and can only be in a family that the parent or guardian who handed it over is in.",
          "If you believe a child has an account, or has given us personal data, without their parent’s or guardian’s consent, tell us and we will delete it.",
          "If this policy changes, the new version will be posted here with a new date, and material changes will be pointed out in the app. Where the law requires fresh consent, we will ask for it.",
        ],
      },
    ],
  },
  terms: {
    path: "/terms",
    title: "Terms of use",
    description:
      "The agreement for using Wall·ette: your account, what the service does and doesn’t do, plans, acceptable use and Indian law.",
    sections: [
      {
        id: "service-and-eligibility",
        title: "The service and eligibility",
        paragraphs: [
          `These terms are an agreement between you and Akshat Vora, the developer of Wall·ette. Wall·ette is ${backer}. ${sernet} By creating an account or using Wall·ette you accept these terms and the privacy policy, which forms part of them.`,
          scope,
          "You can create an account if you are 18 or over and can enter into a binding contract under Indian law. If you are under 18, you can use Wall·ette only with an account your parent or lawful guardian hands over to you from their own account (see Family and profiles). By doing so, they accept these terms for you, and they are responsible for your use of Wall·ette until you turn 18. Mandatory consumer and data-protection rights continue to apply whatever these terms say.",
        ],
      },
      {
        id: "accounts",
        title: "Your account and your records",
        paragraphs: [
          "Give a valid email address and keep your password, and any second factor, to yourself. Activity under your account is your responsibility; tell us promptly if you suspect someone else has used it.",
          "Import only statements and records you are entitled to use, and use other people’s information in them lawfully. The app’s output is only as complete and accurate as the data you give it.",
        ],
      },
      {
        id: "subscriptions",
        title: "Price and paid plans",
        paragraphs: [
          freeNow,
          pricing,
          early,
          "Any taxes must be shown before you agree to pay. Price changes will be announced before they affect a renewal, with a chance to cancel.",
          "If you are under 18, a plan can’t be bought from your account.",
        ],
      },
      {
        id: "spread-programmes",
        title: "Referrals, student access and gifts",
        paragraphs: [
          "These open when paid plans start, on the terms shown on the Spread page then. In outline: after a referred friend’s first paid month, each of you gets one month of your own current plan; verified students aged 18 or over get Essential until their verified course end date, checked every 12 months; annual gift codes come with volume discounts. None of these is cash, and abuse such as self-referral may be refused.",
        ],
      },
      {
        id: "cancellation-and-refunds",
        title: "Cancellation and refunds",
        paragraphs: [
          "While Wall·ette is free there is nothing to cancel or refund. You can stop using it and delete your account whenever you like.",
          "When paid plans start, you will be able to cancel at any time: cancelling stops the next renewal and keeps access until the end of the paid period, and doesn’t delete your data. Paid fees won’t ordinarily be refunded for unused time, except where the law requires; duplicate or unauthorised charges, charges after a timely cancellation, or a failure to provide the service will be put right. The refund policy has the details.",
        ],
      },
      {
        id: "acceptable-use",
        title: "Acceptable use",
        paragraphs: [
          "Do not use Wall·ette unlawfully, commit fraud, launder money, infringe rights, harass others, upload malicious files, access another account without permission, scrape private information or get around security and access controls. Do not overload or disrupt the service or reverse-engineer it.",
          "Do not present Wall·ette’s output as a bank-certified record or a regulated professional recommendation. Report security problems to us privately rather than accessing, copying or exposing anyone else’s information.",
        ],
      },
      {
        id: "hub",
        title: "Split: sharing costs with friends",
        paragraphs: [
          "Split records what friends spent together, who paid and who owes whom, so you can settle up. It is not a lending, credit or payment service: Wall·ette doesn’t lend, charge interest, hold or move money. Payments happen in your own UPI app, in cash or however you choose, and Wall·ette only records what members tell it.",
          "Amounts, splits and payments in a group are what its members enter; check them before you pay. Any member can add, change or delete a group’s expenses and payments, and Split keeps deleted ones visible. Add people only with their knowledge, share invite links only with the people they’re for, and don’t use Split to pressure, shame or harass anyone about money.",
        ],
      },
      {
        id: "family",
        title: "Family and profiles",
        paragraphs: [
          "A family shows what its members choose to share, worked out from their own entries; it can be incomplete or wrong, and Wall·ette doesn’t check it. Invite only the people you share a household with, send links only to them, and don’t use a family to pressure anyone into sharing more than they want to.",
          "Profiles you manage are part of your account, and you are responsible for what you keep in them. Keep one only for someone whose money you look after or who agrees to it, and for a child only as their parent or guardian.",
          "A business’s or an HUF’s books, a business’s presumptive income and its invoices are worked out from the entries and categories you keep, on a cash basis; they can be incomplete or wrong, and they aren’t accounts prepared by an accountant, an audit or tax advice. Whether a presumptive scheme fits a business, and what to declare, is for your CA. Check them with your CA before relying on them.",
          "Hand a profile over only to the person whose money it is, and a child’s only if you are 18 or over and the child’s parent or lawful guardian. When you hand over a child’s profile, you consent to the child using Wall·ette, you accept these terms for them, and you stay responsible for their use of it until they turn 18. You can withdraw your consent at any time by writing to us, and we will then delete the child’s account. Once someone takes a profile, it’s theirs: it leaves your account and you can’t take it back.",
        ],
      },
      {
        id: "shared",
        title: "Shared",
        paragraphs: [
          "Shared shows the people you choose what you chose, worked out from your own entries when your device is online; it can be incomplete, out of date or wrong, and Wall·ette doesn’t check it. Share only what you are entitled to share, only with people you trust, and send links only to them. What they do with what they see or download is between you and them.",
          "If someone shares their money with you, use it only for what they shared it for, keep it confidential, and stop when they ask. It is view-only: Wall·ette is not an accounting, audit or advisory service, and what you see doesn’t replace the bank’s records, Form 16 (Form 130 from tax year 2026–27), the AIS or other documents. The tax pack only suggests items from categories and payees: it can miss some or place them wrongly, and it isn’t tax advice.",
        ],
      },
      {
        id: "accuracy-and-availability",
        title: "Accuracy, availability and your decisions",
        paragraphs: [
          "Statement reading, categories, balances, forecasts and calculations can be incomplete or wrong because of statement formats, missing transactions, your own entries, rounding or software errors. Compare important figures with your bank’s records before acting on them.",
          "Wall·ette is provided “as is” and “as available” by an individual developer. We don’t guarantee uninterrupted availability or support for every statement format, and features may change. Where we reasonably can, we will give notice before any permanent shutdown so you can export your data.",
          "Wall·ette needs its latest version to keep working correctly and securely. When Google Play has an update for your phone, the Android app asks you to install it before you go on, and from version 1.13.0 the iPhone app does the same when the App Store lists a newer version your iPhone can install; on the web, a page opened before an update asks you to reload it. Your data stays in your account meanwhile.",
          decisions,
        ],
      },
      {
        id: "intellectual-property",
        title: "Intellectual property and your data",
        paragraphs: [
          "The Wall·ette name, mascot, design, content and code belong to Akshat Vora. You get a personal, non-exclusive, non-transferable licence to use the app for its intended purpose.",
          "Wall·ette is also built with open-source software. That software belongs to the people who made it, and its own licences apply to it. They are listed with their notices in the app, under Account → About, and at wall-ette.com/open-source.",
          "Your financial data remains yours. You let us process it only to provide, protect and support the service and to meet legal obligations, as the privacy policy describes. You can export it at any time and delete it from the app.",
        ],
      },
      {
        id: "suspension-and-liability",
        title: "Suspension and liability",
        paragraphs: [
          "We may restrict or suspend an account for serious misuse, security risks or legal requirements, proportionately and, where practicable, after telling you why and letting you respond.",
          "To the extent permitted by law, we are not liable for indirect or consequential loss, lost opportunities, loss of data or losses caused by your decisions, inaccurate source records or third-party services outside our control. These limits do not exclude liability for fraud or wilful misconduct, or any liability or consumer remedy that cannot lawfully be excluded.",
        ],
      },
      {
        id: "law-and-changes",
        title: "Indian law, disputes and changes",
        paragraphs: [
          "Indian law governs these terms. Please raise any dispute with us or the Grievance Officer first so we can try to resolve it. The courts of Mumbai, Maharashtra have jurisdiction, subject to any consumer forum or remedy available to you by law.",
          "We may update these terms. The date above will change, and material changes will be pointed out in the app before they take effect. Changes never remove rights you have already acquired.",
        ],
      },
    ],
  },
  disclaimer: {
    path: "/disclaimer",
    title: "Disclaimer",
    description:
      "Wall·ette organises your own money data. It isn’t advice, and it isn’t a bank record: check the numbers that matter.",
    sections: [
      {
        id: "not-a-regulated-adviser",
        title: "A tool, not a bank or adviser",
        paragraphs: [
          scope,
          "References to banks, securities, taxes or financial products are for information and do not imply a licence, registration, endorsement, partnership or recommendation. Wall·ette does not act as your fiduciary or professional adviser.",
        ],
      },
      {
        id: "not-advice",
        title: "No financial, tax or investment advice",
        paragraphs: [
          "Charts, categories, spending summaries, Left to spend, calculators and other figures organise information or illustrate assumptions. They are not personal recommendations to buy, sell, hold, borrow, lend, pay tax in a particular way or enter any transaction.",
          "Consult a qualified professional for advice suited to you. A calculation or past pattern is no guarantee of future income, returns, savings or affordability.",
        ],
      },
      {
        id: "check-the-source",
        title: "Check source records and assumptions",
        paragraphs: [
          "Imported statements can contain omissions, duplicates or unclear descriptions, and reading, categorising, rounding, recurring-payment detection and forecasts can be wrong. Reconcile important figures with your original records.",
          "A transaction shown in Wall·ette is not proof that a payment went through, and not a substitute for a bank statement, tax record or audit. Confirm payment status with your bank or provider.",
        ],
      },
      {
        id: "third-parties",
        title: "Third-party services and availability",
        paragraphs: [
          "Banks, payment providers and other websites operate independently on their own terms. Links and product names are not endorsements, and their availability, timing, fees and security are outside our control.",
          "Interruptions and delayed or incomplete information can happen. Don’t rely on Wall·ette as your only way to track a time-sensitive payment or meet a legal obligation.",
        ],
      },
      {
        id: "responsibility",
        title: "Your decisions",
        paragraphs: [
          decisions,
          "This disclaimer does not override the terms of use, excuse unlawful conduct or limit consumer and data-protection rights that cannot be limited. Tell us if anything in Wall·ette seems misleading.",
        ],
      },
    ],
  },
  cookies: {
    path: "/cookies",
    title: "Cookie and browser-storage policy",
    description:
      "Wall·ette sets no tracking cookies. What the website and web app keep in your browser, and how to clear it.",
    sections: [
      {
        id: "storage-basics",
        title: "No tracking cookies",
        paragraphs: [
          "Wall·ette uses no advertising cookies, analytics trackers, pixels or cross-site tracking, so there is no consent banner to click through. If that ever changes, this page will say so first and you will be asked.",
          "Browsers can also keep values in local storage, session storage and a local database for a site. Here is everything Wall·ette keeps that way, and why.",
        ],
      },
      {
        id: "necessary-storage",
        title: "What we keep in your browser",
        paragraphs: [
          "Sign-in: when you sign in on this website or in the web app, Firebase Authentication keeps your session in this tab’s session storage. It ends when you close the tab. If you tell the web app that the computer is your own, it’s kept in your browser’s local storage instead, and you stay signed in until you sign out.",
          "Your wallet (web app): your entries and settings, and whether the app is locked, are in this tab’s session storage while it’s open, and go when you close it. If you tell the web app that the computer is your own, it keeps a copy in your browser’s local storage and local database, so it opens faster. Signing out removes it. If some changes haven’t synced by then, they stay for up to a week, so your next sign-in can save them.",
          "Light or dark: the website remembers your choice of theme in local storage.",
        ],
      },
      {
        id: "local-calculators",
        title: "Calculators and statements stay local",
        paragraphs: [
          "The website’s calculators work in your browser. What you type into them is not sent anywhere or saved.",
          "Statements you import are processed on your device. Only the transactions you choose to keep are saved to your account; see the privacy policy.",
        ],
      },
      {
        id: "optional-technologies",
        title: "Requests to other services",
        paragraphs: [
          "From version 1.15.2, fonts come with the app and this website, not from Google Fonts. The web app fetches public exchange rates; before version 1.15.2 it also asked mf.captnemo.in for the NAVs of the funds a CAS lists, by each fund’s ISIN. These requests carry the usual web details, such as your IP address, but no cookies from us and no account details, folio, units or amounts.",
        ],
      },
      {
        id: "your-controls",
        title: "Your browser controls",
        paragraphs: [
          "Your browser’s site-data settings let you see and remove what this site keeps. Clearing it signs you out and removes any copy of your wallet in this browser; it doesn’t delete your account or data on our servers, cancel anything or unsubscribe you from email. Use the app or contact us for those.",
        ],
      },
    ],
  },
  grievance: {
    path: "/grievance",
    title: "Grievance redressal",
    description:
      "Raise a complaint about your account, your data or the service with Wall·ette’s Grievance Officer, Akshat Vora.",
    sections: [
      {
        id: "officer",
        title: "Grievance Officer",
        paragraphs: [
          `Under the Information Technology Act, 2000 and the Digital Personal Data Protection Act, 2023 and the rules made under them: Grievance Officer: ${COMPANY.grievanceOfficer}, developer of Wall·ette. Email: ${COMPANY.supportEmail}. Phone: ${COMPANY.phone}. Address: ${COMPANY.address}. Hours: ${COMPANY.hours}, except public holidays.`,
          "Use this for account, data, privacy, security or service complaints. Start the subject line with “Grievance”. For an urgent security concern, write “Urgent security concern” instead.",
        ],
      },
      {
        id: "submit-a-grievance",
        title: "What to include",
        paragraphs: [
          "Your name, the email your account uses, what happened and when, which part of Wall·ette it concerns, and what you would like done. Include any earlier reference.",
          "Never send passwords, OTPs, PINs, CVVs or card numbers, and cover unrelated financial details. If you write for someone else, say why you can act for them; we may ask for proportionate proof before discussing their account.",
        ],
      },
      {
        id: "timelines",
        title: "When you’ll hear back",
        paragraphs: [
          "We acknowledge grievances within 48 hours and resolve them within 30 days. If something needs longer, we will tell you why and when to expect the next update. Where the law sets a shorter deadline for a particular kind of complaint, that deadline applies.",
        ],
      },
      {
        id: "data-grievances",
        title: "Requests about your data",
        paragraphs: [
          "For data matters, say whether you want information about your data, a correction, erasure, withdrawal of consent or a nomination, or have a complaint about how we handled your data. Much of this you can do yourself in the app: see the privacy policy.",
        ],
      },
      {
        id: "escalation",
        title: "If it isn’t resolved",
        paragraphs: [
          "Reply to our answer with “Escalation” in the subject and explain what remains unresolved; we will review how it was handled and give reasons for our decision.",
          "You may then approach the Data Protection Board of India where it is available, a consumer commission, a court or another competent authority. Nothing here asks you to give up any legal remedy.",
        ],
      },
    ],
  },
  "data-deletion": {
    path: "/data-deletion",
    title: "Delete your data",
    description:
      "Delete your Wall·ette account and everything in it from the app in a minute, or ask us by email.",
    sections: [
      {
        id: "in-the-app",
        title: "Delete it yourself, in the app",
        paragraphs: [
          "Open Account → Delete account (before version 1.15.0, Account → Account and security → Delete account and all data), type DELETE and enter your password (or confirm with Google or Apple, if you sign in with one of them). Your transactions, settings, security log and account are removed at once from our live database and from that device.",
          "Want a copy first? Data Studio → Export → Full backup saves everything as a file you keep. To remove only transactions and keep the account, use Account → Clear all history (Vault → Clear all history before version 1.15.0).",
        ],
      },
      {
        id: "email-request",
        title: "Or ask us by email",
        paragraphs: [
          `If you can’t use the app, email ${COMPANY.supportEmail} from your registered address with the subject “Data deletion request”, saying “Please delete my Wall·ette account and all its data.” If you only want some data removed, say which.`,
          "Don’t include passwords, OTPs, card details or a bank statement. If you can’t reach your registered email, write from another address and explain; we will ask for proportionate proof that the account is yours before deleting anything.",
        ],
      },
      {
        id: "verification-and-timing",
        title: "How long it takes",
        paragraphs: [
          "Deleting in the app takes effect in our live database at once. Email requests are acknowledged within 48 hours and completed within 30 days of confirming the account is yours; we will tell you when it’s done.",
        ],
      },
      {
        id: "what-is-removed",
        title: "What deletion covers",
        paragraphs: [
          "Your account and sign-in, every transaction, opening balances and account labels, settings, budgets, payee rules, import records, bank set-ups and security log; the profiles you manage and their wallets, with their details and a business’s invoices, and the hand-over links you made; your place in a family, with what you shared there; and what you share with others, with its record, and your access to what others share with you.",
          "Statement files were never uploaded, so there is nothing of them to delete on our side; delete your own copies if you no longer need them. Website contact messages and newsletter sign-ups are kept apart from your account: ask us in the same email and we will remove those too, or unsubscribe from any newsletter.",
        ],
      },
      {
        id: "exceptions-and-backups",
        title: "After deletion",
        paragraphs: [
          "Deletion can’t be undone. Crash reports, which aren’t linked to your account, expire after 90 days. Google, which runs our database, then removes deleted data from its active systems and backups on its own deletion timeline, which it states takes no more than about six months; until then those copies can’t be opened in Wall·ette. Uninstalling the app or clearing your browser alone does not delete your account.",
        ],
      },
      {
        id: "follow-up",
        title: "Follow up",
        paragraphs: [
          `Reply to our acknowledgement to check progress. If something isn’t resolved, contact the Grievance Officer, ${COMPANY.grievanceOfficer}, at the same address; the grievance page explains how to escalate.`,
        ],
      },
    ],
  },
  "refund-policy": {
    path: "/refund-policy",
    title: "Refund and cancellation policy",
    description:
      "Wall·ette is free today. How cancellation and refunds will work once paid plans start.",
    sections: [
      {
        id: "plans-and-trial",
        title: "Free today, paid plans to come",
        paragraphs: [
          freeNow,
          pricing,
          early,
        ],
      },
      {
        id: "renewal",
        title: "Renewal",
        paragraphs: [
          "Once a paid plan starts, monthly plans renew each month and yearly plans each year until cancelled. Automatic payments follow your payment mandate, RBI requirements and any notice they require. Uninstalling the app or a failed payment does not by itself cancel a subscription.",
        ],
      },
      {
        id: "how-to-cancel",
        title: "How to cancel",
        paragraphs: [
          `Cancel in the app, in Google Play for purchases made on Android, or on an iPhone in Settings → your name → Subscriptions for purchases made there (Apple stops a renewal only if you cancel at least 24 hours before the period ends), or email ${COMPANY.supportEmail} from your registered address with the subject “Cancel subscription”. Never send card numbers, PINs, CVVs or OTPs.`,
          "Cancel before day 31 of the free month and you pay nothing. After that, cancelling stops the next renewal and you keep access until the paid period ends. Cancelling doesn’t delete your data; use the data-deletion page for that.",
        ],
      },
      {
        id: "refund-eligibility",
        title: "When refunds apply",
        paragraphs: [
          "Fees already paid aren’t ordinarily refunded for part of a month or year you didn’t use, or a change of mind, except where the law requires.",
          "We will put right duplicate charges, charges after a timely cancellation, unauthorised payments, wrong amounts and any failure to provide what you paid for, with a refund or correction. Purchases made through Google Play also follow Google Play’s refund policy. Purchases made through the App Store follow Apple’s: Apple handles their refunds, which you ask for at reportaproblem.apple.com. This policy doesn’t limit your consumer rights or your rights with your bank or payment provider.",
        ],
      },
      {
        id: "request-and-timing",
        title: "Asking for a refund",
        paragraphs: [
          "Email us with the subject “Refund request”, giving your registered email, the charge date, amount, payment reference and what went wrong. We acknowledge within 48 hours and decide within 7 working days of having what we need. Approved refunds go back to the original payment method; how long they take to appear depends on your bank or provider.",
        ],
      },
      {
        id: "escalate-billing",
        title: "If it isn’t resolved",
        paragraphs: [
          `Reply to our answer asking for a review by the Grievance Officer, ${COMPANY.grievanceOfficer}. The grievance page explains how to escalate further.`,
        ],
      },
    ],
  },
} as const satisfies Record<string, LegalDocument>;

export type LegalDocumentKey = keyof typeof documents;

export function legalRoute(key: LegalDocumentKey) {
  const document = documents[key];
  const title = `${document.title} — Wall·ette`;
  const canonical = new URL(document.path, COMPANY.siteUrl).href;

  return {
    head: () => ({
      meta: [
        { title },
        { name: "description", content: document.description },
        { property: "og:title", content: title },
        { property: "og:description", content: document.description },
        { property: "og:type", content: "website" },
        { property: "og:url", content: canonical },
        { name: "twitter:card", content: "summary_large_image" },
      ],
      links: [{ rel: "canonical", href: canonical }],
    }),
    component: function LegalRoutePage() {
      return <LegalPage document={document} />;
    },
  };
}

export function LegalPage({ document }: { document: LegalDocument }) {
  const [activeId, setActiveId] = useState(
    document.sections[0]?.id ?? "",
  );

  useEffect(() => {
    const sections = document.sections
      .map(({ id }) => window.document.getElementById(id))
      .filter((element): element is HTMLElement => element !== null);

    let frame = 0;

    const updateActiveSection = () => {
      frame = 0;
      let current = sections[0]?.id ?? "";

      for (const section of sections) {
        if (section.getBoundingClientRect().top <= 160) {
          current = section.id;
        }
      }

      setActiveId(current);
    };

    const scheduleUpdate = () => {
      if (!frame) {
        frame = window.requestAnimationFrame(updateActiveSection);
      }
    };

    updateActiveSection();
    window.addEventListener("scroll", scheduleUpdate, { passive: true });
    window.addEventListener("resize", scheduleUpdate);

    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("scroll", scheduleUpdate);
      window.removeEventListener("resize", scheduleUpdate);
    };
  }, [document]);

  return (
    <>
      <PageHeader
        crumbs={[{ label: document.title }]}
        eyebrow="Legal and privacy"
        title={document.title}
        lead={document.description}
      />

      <div className="container-site py-12 lg:py-16">
        <div className="grid items-start gap-10 lg:grid-cols-[15rem_minmax(0,1fr)] lg:gap-16">
          <aside className="lg:sticky lg:top-28 lg:max-h-[calc(100dvh-8rem)] lg:overflow-y-auto">
            <nav aria-label="On this page">
              <p className="text-sm font-semibold text-foreground">
                On this page
              </p>

              <ol className="mt-4 space-y-1 border-l border-border">
                {document.sections.map((section) => (
                  <li key={section.id}>
                    <a
                      href={`#${section.id}`}
                      aria-current={
                        activeId === section.id ? "location" : undefined
                      }
                      className={`block border-l-2 py-2 pl-4 text-sm transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring ${
                        activeId === section.id
                          ? "border-primary font-medium text-foreground"
                          : "border-transparent text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      {section.title}
                    </a>
                  </li>
                ))}
              </ol>
            </nav>
          </aside>

          <article
            aria-label={document.title}
            className="min-w-0 max-w-3xl"
          >
            <p className="text-sm text-muted-foreground">
              Last updated:{" "}
              <time dateTime="2026-12-25">25 December 2026</time>
            </p>

            <div
              role="note"
              className="mt-5 rounded-xl border border-border bg-muted p-5 text-sm leading-7 text-foreground"
            >
              <strong>Plain words, clear choices.</strong>{" "}
              These policies explain how Wall·ette works and how to reach us about your account, your data or the service. Rights you have under the law apply whatever they say.
            </div>

            <div className="mt-10 space-y-10">
              {document.sections.map((section, index) => (
                <section
                  key={section.id}
                  id={section.id}
                  aria-labelledby={`${section.id}-heading`}
                  className="scroll-mt-32"
                >
                  <h2
                    id={`${section.id}-heading`}
                    className="text-2xl font-semibold tracking-tight text-foreground"
                  >
                    {index + 1}. {section.title}
                  </h2>

                  <div className="mt-4 space-y-4 text-base leading-8 text-muted-foreground">
                    {section.paragraphs.map((paragraph) => (
                      <p key={paragraph}>{paragraph}</p>
                    ))}
                  </div>
                </section>
              ))}
            </div>

            <section
              aria-labelledby="legal-support-heading"
              className="mt-12 border-t border-border pt-8"
            >
              <h2
                id="legal-support-heading"
                className="text-xl font-semibold text-foreground"
              >
                Support and legal contact
              </h2>

              <address className="mt-4 space-y-2 text-sm not-italic leading-7 text-muted-foreground">
                <p>{COMPANY.legalName}, developer of Wall·ette · {COMPANY.endorsement}</p>
                <p>Grievance Officer: {COMPANY.grievanceOfficer}</p>
                <p>
                  <a
                    href={`mailto:${COMPANY.supportEmail}`}
                    className="text-foreground underline underline-offset-4"
                  >
                    {COMPANY.supportEmail}
                  </a>
                </p>
                <p>
                  <a
                    href={COMPANY.phoneUrl}
                    className="text-foreground underline underline-offset-4"
                  >
                    {COMPANY.phone}
                  </a>{" "}
                  · {COMPANY.hours}
                </p>
                <p>{COMPANY.address}</p>
              </address>

              <nav
                aria-label="Related legal policies"
                className="mt-6 flex flex-wrap gap-x-5 gap-y-3 text-sm"
              >
                {Object.entries(documents)
                  .filter(([, item]) => item.path !== document.path)
                  .map(([key, item]) => (
                    <a
                      key={key}
                      href={item.path}
                      className="text-muted-foreground underline underline-offset-4 hover:text-foreground"
                    >
                      {item.title}
                    </a>
                  ))}
              </nav>
            </section>
          </article>
        </div>
      </div>
    </>
  );
}
