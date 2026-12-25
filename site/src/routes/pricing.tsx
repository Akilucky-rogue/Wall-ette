import { createFileRoute, Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { PageHeader, breadcrumbJsonLd } from "@/components/site/PageHeader";
import { Reveal } from "@/components/site/Reveal";
import { Doodle, IconBadge, Mark, Shape, Sticker } from "@/components/site/Decor";
import { FaqList } from "@/components/site/FaqList";
import { Archive, ArrowDownUp, CalendarClock, CalendarRange, Check, CreditCard, Gift, Minus, RefreshCw, TrendingDown, type LucideIcon } from "lucide-react";
import { CtaBand } from "@/components/site/CtaBand";
import { COMPANY } from "@/lib/site";
import { useState } from "react";
import { inr } from "@/lib/money";
import { EARLY_FAQ, FEATURE_MAP, FREE_PLAN, PLAN_CHANGE_FAQ, PLAN_TERMS_AT_A_GLANCE, PLANS, PRICE_LINE, SUBSCRIPTION_TERMS, yearlySaving, yearlySavingPercent, type PlanCell } from "@/lib/plans";

const PATH = "/pricing";
const [ESSENTIAL, PLUS] = PLANS;
const FAQ = [
  { q: "What do Free, Essential and Plus include?", a: `Free, for ever: one bank account's statements with the balance check, Cash and payments from your apps, a monthly budget with 3 category limits, Splitz, and Pulse for the last 3 months. Essential adds 2 bank accounts, 2 cards and 2 wallets, 12 months, trends, Flow, Recurring with bill reminders, the budget plan, Splitz's extras, another display currency and your own accent colour. Plus adds every account, card and month, the Cash flow, Budget and Net worth statements, investments and loans, profiles and a household, the tax pack for a CA, sharing with up to 10 people, your money story, Rewind and priority replies. Accuracy checks, privacy, no ads and export or deletion are the same on every plan.` },
  { q: "What happens after the first 30 days?", a: `Both paid plans start at ₹0 for 30 days, with card or bank details required. Day 31 is the first charge: Essential ₹${ESSENTIAL.monthly} monthly or ₹${ESSENTIAL.yearly} yearly; Plus ₹${PLUS.monthly} monthly or ₹${PLUS.yearly} yearly, according to the billing option you choose. Cancel before then and you pay nothing, and stay on Free.` },
  { q: "How much do I save with yearly billing?", a: `Essential costs ₹${ESSENTIAL.yearly} a year rather than ₹${ESSENTIAL.monthly * 12} for twelve monthly payments, saving ₹${yearlySaving(ESSENTIAL)} (${yearlySavingPercent(ESSENTIAL)}%). Plus costs ₹${PLUS.yearly} rather than ₹${PLUS.monthly * 12}, saving ₹${yearlySaving(PLUS)} (${yearlySavingPercent(PLUS)}%). The yearly amount is charged as one payment.` },
  { q: "Which payment methods are supported?", a: "In the Android app you'll pay through Google Play, with the payment methods it offers for subscriptions in India, such as UPI Autopay and cards. In the iPhone app you'll pay through the App Store, with the payment method on your Apple Account. This marketing site has no checkout of its own." },
  { q: "Will I get a reminder before the first charge?", a: "Yes. On day 25 the app shows the date and amount of your first charge, and so does your phone if you allow notifications. Google Play also emails a reminder before a free trial ends. Cancel before day 31 and nothing is charged. A yearly plan gets a reminder a week before it renews." },
  EARLY_FAQ,
  ...PLAN_CHANGE_FAQ,
];
/** What each plan's card lists: the Features tab, said briefly. */
const HOLDS: Record<"free" | "essential" | "plus", readonly string[]> = {
  free: ["1 bank account's statements, with the balance check", "Cash and payments from your apps", "A monthly budget and 3 category limits", "Pulse for the last 3 months", "Splitz: groups, splits and settling up"],
  essential: ["Everything in Free", "2 bank accounts, 2 cards and 2 wallets", "12 months, with trends and Flow", "Recurring bills and subscriptions, with reminders", "The budget plan, with every category", "Splitz's extras, another currency, your own accent colour"],
  plus: ["Everything in Essential", "Every account, card and month", "Cash flow, Budget and Net worth statements", "Investments and loans from your CAS and lenders", "Profiles, a household and the tax pack for a CA", "Your money story, Rewind and priority replies"],
};

export const Route = createFileRoute("/pricing")({
  head: () => ({
    meta: [
      { title: "Pricing: Free, Essential and Plus — Wall·ette" },
      { name: "description", content: `${PRICE_LINE}. Paid plans start with 30 days at ₹0; card or bank details required. Compare every feature.` },
      { property: "og:title", content: "Pricing: Free, Essential and Plus — Wall·ette" },
      { property: "og:description", content: `${PRICE_LINE}. Paid plans start with 30 days at ₹0; card or bank details required. Compare every feature.` },
      { property: "og:type", content: "website" },
      { property: "og:url", content: `${COMPANY.siteUrl}${PATH}` },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    links: [{ rel: "canonical", href: `${COMPANY.siteUrl}${PATH}` }],
    scripts: [breadcrumbJsonLd([{ name: "Pricing: Free, Essential and Plus", path: PATH }]),
      { type: "application/ld+json", children: JSON.stringify({ "@context": "https://schema.org", "@type": "FAQPage", mainEntity: FAQ.map(f => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })) }) },
    ],
  }),
  component: Page,
});

function Page() {
  const [yearly, setYearly] = useState(false);
  return <>
    <PageHeader crumbs={[{ label: "Pricing" }]} eyebrow="Free, Essential or Plus" title={<>A clearer month. <span className="text-forest">A clear price.</span></>} lead="Free for ever, with one bank account. Essential and Plus start at ₹0 for 30 days, with card or bank details required; then pay monthly or once a year." actions={<Start label="Start free" />} aside={<Reveal className="relative isolate mx-auto w-full max-w-sm py-8">
      <Shape kind="burst" tone="--shape-sun" spin className="-z-10 inset-0 m-auto size-full opacity-80" />
      <Doodle kind="spark" className="-right-2 bottom-6 size-9 text-forest/50" />
      <div className="mx-auto w-64 -rotate-3 rounded-[2rem_1rem_2rem_1rem] bg-card p-7 text-center shadow-lift">
        <p className="text-eyebrow">Free plan</p>
        <p className="money mt-2 font-display text-6xl font-bold text-forest">₹0</p>
        <p className="mt-2 text-sm text-muted-foreground">for ever · Essential ₹{ESSENTIAL.monthly}/month</p>
      </div>
      <Sticker className="-bottom-2 right-0" tilt={4}><span className="font-semibold">Paid plans: 30 days at ₹0</span></Sticker>
    </Reveal>} />
    <section className="container-site pb-10" aria-label="Before paid plans start">
      <p className="rounded-2xl border border-border bg-card p-5 text-muted-foreground shadow-soft"><strong className="text-foreground">Paid plans haven’t started yet.</strong> Until they do, every part of Wall·ette is open and no card is asked for. These are the plans and prices when they start, and we’ll tell members before anything changes. {SUBSCRIPTION_TERMS.early}</p>
    </section>
    <section className="edge edge-wave relative z-[4] overflow-hidden tint-sage py-16 sm:py-20" aria-labelledby="plans-title">
      <Shape kind="leaf" tone="--sage-soft" className="-left-24 bottom-0 size-80 opacity-70" />
      <div className="container-site relative">
      <div className="flex flex-wrap items-center justify-between gap-6"><h2 id="plans-title" className="text-section">Choose your billing <Mark>rhythm</Mark></h2><fieldset className="flex rounded-full border border-border bg-card p-1"><legend className="sr-only">Billing period</legend>{[false, true].map(value => <label key={String(value)} className={`cursor-pointer rounded-full px-5 py-3 font-semibold focus-within:ring-2 focus-within:ring-ring ${yearly === value ? "bg-primary text-primary-foreground" : "text-muted-foreground"}`}><input type="radio" name="billing" className="sr-only" checked={yearly === value} onChange={() => setYearly(value)} />{value ? "Yearly" : "Monthly"}</label>)}</fieldset></div>
      <div className="mt-14 grid items-center gap-10 md:grid-cols-3 md:gap-6">
        <Reveal>
          <div className="relative rounded-[1.5rem_2.75rem_1.5rem_2.75rem] border border-border bg-card/70 p-8 shadow-soft">
            <h3 className="text-2xl">{FREE_PLAN.name}</h3>
            <p className="money mt-6 font-display text-5xl font-bold">{inr(0)}<span className="ml-2 text-base font-normal opacity-70">for ever</span></p>
            <div className="mt-4 min-h-24"><p className="text-xl font-semibold">No card, no trial</p><p className="mt-2 opacity-75">Nothing to cancel, and nothing you add is ever deleted.</p></div>
            <ul className="mt-4 space-y-2.5 text-sm">{HOLDS.free.map(item => <li key={item} className="flex gap-2.5"><span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-accent"><Check className="size-3.5" aria-hidden /></span>{item}</li>)}</ul>
            <div className="mt-8"><Start label="Start free" /></div>
          </div>
        </Reveal>
        {PLANS.map(plan => { const plus = plan.id === "plus"; const saves = yearlySaving(plan); return <Reveal key={plan.name} className={plus ? "relative isolate" : ""}>
        {plus && <><Shape kind="burst" tone="--shape-sun" spin className="-z-10 -inset-10 size-[calc(100%+5rem)] opacity-70" /><Doodle kind="spark" className="-right-2 -top-8 size-10 text-forest" /></>}
        <div className={plus ? "plan-glow relative rounded-[1.5rem_2.75rem_1.5rem_2.75rem] bg-forest-gradient p-8 text-on-forest md:rotate-1 md:scale-[1.03]" : "relative rounded-[2.75rem_1.5rem_2.75rem_1.5rem] bg-card p-8 shadow-lift md:-rotate-1"}>
        {plus && <span className="absolute -top-4 right-6 -rotate-3 rounded-full bg-sand px-3 py-1 text-sm font-bold text-forest shadow-lift">Everything</span>}
        <h3 className="text-2xl">{plan.name}</h3>
        <p className="money mt-6 font-display text-5xl font-bold">{inr(0)}<span className="ml-2 text-base font-normal opacity-70">for 30 days</span></p>
        <div className="mt-4 min-h-24" aria-live="polite" aria-atomic="true"><p className="text-xl font-semibold">Then {inr(yearly ? plan.yearly : plan.monthly)}/{yearly ? "year" : "month"}</p><p className="mt-2 opacity-75">{yearly ? `About ${inr(plan.equivalent)}/month. Billed ${inr(plan.yearly)} once yearly.` : "Billed monthly after the trial."}</p>{yearly && saves > 0 && <p className={`mt-1 text-sm font-semibold ${plus ? "" : "text-forest"}`}>Save {inr(saves)} a year against monthly</p>}</div>
        <ul className="mt-4 space-y-2.5 text-sm">{HOLDS[plan.id].map(item => <li key={item} className="flex gap-2.5"><span className={`mt-0.5 grid size-5 shrink-0 place-items-center rounded-full ${plus ? "bg-on-forest/15" : "bg-accent"}`}><Check className="size-3.5" aria-hidden /></span>{item}</li>)}</ul>
        <p className="mt-5 font-semibold">Card or bank details required for the 30 days.</p><p className="mt-1 text-sm opacity-80">Accuracy checks, privacy, no ads and export or deletion are the same on every plan.</p>
        <div className="mt-6">{plus ? <Button asChild variant="ghostIvory" size="xl"><Link to="/signup">Start Plus signup</Link></Button> : <Start label="Start Essential signup" />}</div>
        </div>
      </Reveal>; })}</div><p className="mt-10 text-sm text-muted-foreground">Yearly equivalents are rounded, not monthly charges. Against 12 monthly payments, Essential's year saves {yearlySavingPercent(ESSENTIAL)}% and Plus's {yearlySavingPercent(PLUS)}%.</p><p className="mt-2 text-sm text-muted-foreground">Move up at any time, straight away; move down from Plus to Essential at any time, from your next renewal. When a paid plan ends you're on Free, and nothing is deleted. The free month is for new members only — a paused or stopped plan restarts as a paid month one.</p></div></section>
    <section className="container-site relative py-16">
      <Doodle kind="arrow" className="right-[20%] top-10 hidden size-14 text-forest/40 lg:block" />
      <h2 className="text-section">Every feature, <Mark>plan by plan</Mark></h2><p className="mt-4 max-w-3xl text-muted-foreground">Choose by how many accounts and months you need, and what you plan with — never by accuracy or privacy, which are the same on every plan.</p>
      <div className="mt-12 overflow-x-auto pt-4"><table className="w-full border-separate border-spacing-0 text-left text-sm sm:text-base"><caption className="sr-only">Free, Essential and Plus, feature by feature</caption><thead><tr><th scope="col" className="p-4 text-muted-foreground">Feature</th><th scope="col" className="p-4 text-center">Free</th><th scope="col" className="p-4 text-center">Essential</th><th scope="col" className="relative rounded-t-[1.75rem] bg-forest-gradient p-4 text-center text-on-forest">Plus</th></tr></thead>
        {FEATURE_MAP.map((group, g) => <tbody key={group.area}>
          <tr><th scope="colgroup" colSpan={3} className="px-4 pb-2 pt-8 font-display text-lg font-semibold text-foreground">{group.area}</th><td className="bg-forest-gradient" /></tr>
          {group.rows.map((row, i) => { const last = g === FEATURE_MAP.length - 1 && i === group.rows.length - 1; const band = i % 2 === 0 ? "bg-card" : ""; return <tr key={row.name}>
            <th scope="row" className={`rounded-l-2xl p-4 font-medium ${band}`}>{row.name}{row.note && <span className="mt-1 block text-xs font-normal text-muted-foreground">{row.note}</span>}</th>
            <td className={`p-4 text-center text-muted-foreground ${band}`}><Cell value={row.free} /></td>
            <td className={`p-4 text-center text-muted-foreground ${band}`}><Cell value={row.essential} /></td>
            <td className={`bg-forest-gradient p-4 text-center font-semibold text-on-forest ${last ? "rounded-b-[1.75rem]" : ""}`}><Cell value={row.plus} /></td>
          </tr>; })}
        </tbody>)}
      </table></div>
    </section>
    <PlanTerms />
    <section className="edge edge-scallop relative z-[3] overflow-hidden tint-sand py-16">
      <Shape kind="cloud" tone="--shape-sun" className="-right-20 -top-10 size-64 opacity-50" />
      <div className="container-site relative"><h2 className="text-section">Your first <Mark>30 days</Mark></h2>
      <ol className="relative mt-12 grid gap-10 md:grid-cols-3">
        <div className="absolute left-0 right-0 top-7 hidden border-t-2 border-dashed border-forest/30 md:block" aria-hidden />
        {[{ day: "Day 1", title: "Begin at ₹0", text: "Choose a plan and billing period. Card or bank details are required for the trial.", kind: "pebble", tone: "--sage-soft" }, { day: "Day 25", title: "A reminder", text: "The app, and your phone if you allow notifications, remind you of the date and amount of your first charge. Google Play emails you too. Cancel before day 31 and you pay nothing.", kind: "cloud", tone: "--shape-sun" }, { day: "Day 31", title: "First charge", text: "Your selected monthly or full yearly price becomes due after the trial. Check the applicable subscription terms before continuing.", kind: "burst", tone: "--shape-clay" }].map((item, i) => <Reveal as="li" key={item.day} delay={i * 120} className="relative">
          <span className="relative grid size-14 place-items-center"><Shape kind={item.kind as "pebble"} tone={item.tone} className="inset-0 size-full" /><span className="relative font-display text-sm font-bold text-forest">{item.day.replace("Day ", "D")}</span></span>
          <p className="text-eyebrow mt-5">{item.day}</p><h3 className="mt-2 text-xl">{item.title}</h3><p className="mt-2 text-muted-foreground">{item.text}</p></Reveal>)}
      </ol>
      <div className="mt-12 flex items-start gap-4 rounded-[2rem_1rem_2rem_1rem] bg-card p-6"><span className="relative grid size-12 shrink-0 place-items-center"><Shape kind="wallet" tone="--sage-soft" className="inset-0 size-full" /></span><div><h3 className="text-xl">How you’ll pay</h3><p className="mt-2 text-muted-foreground">In the Android app, through Google Play, or in the iPhone app, through the App Store, with the payment methods each offers. Your plan works on the web too. This website has no checkout.</p></div></div></div>
    </section>
    <section className="container-site py-8"><Reveal className="relative overflow-hidden rounded-[2.5rem_1.25rem_2.5rem_1.25rem] tint-peach p-6 sm:flex sm:items-center sm:justify-between sm:gap-6 sm:p-10"><Shape kind="burst" tone="--shape-sun" spin className="-right-10 -top-10 size-40 opacity-60" /><Doodle kind="receipt" className="right-[30%] bottom-3 hidden size-10 text-forest/40 md:block" /><div className="relative"><h2 className="text-2xl">Referrals and gifts</h2><p className="mt-2 text-muted-foreground">See current-plan referral rewards and annual gift discounts on Spread.</p></div><Button asChild variant="hero" size="xl" className="relative mt-5 shrink-0 sm:mt-0"><Link to="/spread">Explore Spread</Link></Button></Reveal></section>
    <section className="container-site max-w-4xl py-16"><h2 className="text-section">Pricing <Mark>questions</Mark></h2><FaqList items={FAQ} className="mt-8" /><p className="mt-6 text-muted-foreground">Need a confirmed plan detail? <Link to="/contact" className="font-semibold text-forest underline">Ask us before choosing.</Link></p><p className="mt-4 text-muted-foreground">Still choosing your money app? <Link to="/compare" className="font-semibold text-forest underline">Compare Wall·ette with Indian and international peers.</Link></p></section>
    <CtaBand title="Start with your own numbers." body={`${PRICE_LINE}, each with 30 days at ₹0 for new members; card or bank details required.`} cta="Continue to signup" />
  </>;
}

const TERM_ICONS: Record<string, { icon: LucideIcon; tone: string }> = {
  "Trial": { icon: Gift, tone: "--sage-soft" },
  "Payment details": { icon: CreditCard, tone: "--shape-sun" },
  "First charge": { icon: CalendarClock, tone: "--shape-clay" },
  "Renewal and cancelling": { icon: RefreshCw, tone: "--sage-soft" },
  "Essential and Plus": { icon: ArrowDownUp, tone: "--shape-sun" },
  "Monthly and yearly": { icon: CalendarRange, tone: "--shape-clay" },
  "After moving down": { icon: TrendingDown, tone: "--sage-soft" },
  "Your records": { icon: Archive, tone: "--shape-sun" },
};

/**
 * How plans work: starting (trial, payment details, first charge) as a
 * numbered path, and changing a plan as cards with an icon each (the
 * dark-mode review found the plain grid of text too plain). The words are
 * the terms' own (lib/plans.ts).
 */
function PlanTerms() {
  const start = PLAN_TERMS_AT_A_GLANCE.slice(0, 3);
  const change = PLAN_TERMS_AT_A_GLANCE.slice(3);
  return <section className="container-site pb-16" aria-labelledby="plan-terms-title">
    <h2 id="plan-terms-title" className="text-section">How plans <Mark>work</Mark></h2>
    <p className="mt-4 max-w-3xl text-muted-foreground">Everything about trials, charges and changing plans, before you choose. The terms of service say the same.</p>
    <div className="mt-10 grid gap-6 lg:grid-cols-[1fr_1.35fr]">
      <Reveal className="relative overflow-hidden rounded-[2.5rem_1.25rem_2.5rem_1.25rem] bg-forest-gradient p-6 text-on-forest shadow-lift sm:p-8 lg:sticky lg:top-28 lg:self-start">
        <Shape kind="leaf" tone="--sage" className="-bottom-20 -right-16 size-56 opacity-15" />
        <p className="relative text-xs font-semibold uppercase tracking-[0.16em] text-on-forest/75">Starting</p>
        <ol className="relative mt-5 space-y-6">
          {start.map((item, i) => {
            const look = TERM_ICONS[item.term];
            return <li key={item.term} className="relative flex gap-4">
              {i < start.length - 1 && <span aria-hidden className="absolute left-6 top-14 h-[calc(100%-2rem)] border-l-2 border-dashed border-on-forest/25" />}
              <span className="grid size-12 shrink-0 place-items-center rounded-full bg-on-forest/12 ring-1 ring-inset ring-on-forest/25">{look ? <look.icon aria-hidden className="size-5" /> : i + 1}</span>
              <div><h3 className="text-lg">{item.term}</h3><p className="mt-1 text-on-forest/85">{item.text}</p></div>
            </li>;
          })}
        </ol>
      </Reveal>
      <div>
        <p className="text-eyebrow">Changing your plan</p>
        <dl className="mt-4 grid gap-4 sm:grid-cols-2">
          {change.map((item, i) => {
            const look = TERM_ICONS[item.term];
            return <Reveal key={item.term} delay={i * 80} className={`rounded-[1.75rem_1rem_1.75rem_1rem] border border-border p-5 shadow-soft ${(["tint-sage", "tint-sand", "tint-peach"] as const)[i % 3]} ${change.length % 2 === 1 && i === change.length - 1 ? "sm:col-span-2" : ""}`}>
              <div className="flex items-center gap-3">{look && <IconBadge icon={look.icon} tone={look.tone} size="sm" />}<dt className="font-display text-lg font-semibold text-foreground">{item.term}</dt></div>
              <dd className="mt-3 text-[0.95rem] leading-relaxed text-muted-foreground">{item.text}</dd>
            </Reveal>;
          })}
        </dl>
      </div>
    </div>
  </section>;
}
/** A cell of the feature map: a tick, a dash, or the limit in words. */
function Cell({ value }: { value: PlanCell }) {
  if (value === true) return <><Check className="mx-auto size-5" aria-hidden /><span className="sr-only">Included</span></>;
  if (value === false) return <><Minus className="mx-auto size-5 opacity-50" aria-hidden /><span className="sr-only">Not included</span></>;
  return <span className="text-sm">{value}</span>;
}
function Start({ label }: { label: string }) {
  return <Button asChild variant="hero" size="xl"><Link to="/signup">{label}</Link></Button>;
}
