import { describe, expect, it } from "vitest";
import { FEATURE_MAP, FREE_PLAN, PLANS, PRICE_LINE, yearlySaving } from "./plans";
import { PLAN_RULES as PRICE_RULES, PLAN_TERMS_AT_A_GLANCE as TERMS_LIST, SUBSCRIPTION_TERMS as PRICE_TERMS } from "./plans";

describe("subscription pricing", () => {
  it("gives both paid plans a first month of 30 days at no charge, with payment details required", () => {
    expect(PLANS.map((plan) => plan.trialDays)).toEqual([30, 30]);
    expect(PLANS.every((plan) => plan.requiresPaymentMethod)).toBe(true);
  });
  it("starts Essential at ₹49 monthly and Plus at ₹79 monthly in paid plans' first year", () => {
    expect(PLANS.map((plan) => plan.monthly)).toEqual([49, 79]);
  });
  it("keeps Essential at ₹699 yearly and Plus at ₹899 yearly", () => {
    expect(PLANS.map((plan) => plan.yearly)).toEqual([699, 899]);
  });
  it("moves Essential's monthly price to ₹69 after a member's first 12 paid months, and leaves Plus's", () => {
    expect(PLANS.map((plan) => plan.laterMonthly)).toEqual([69, 79]);
    expect(PRICE_RULES.firstPriceMonths).toBe(12);
    expect(PRICE_TERMS.launchPrice).toMatch(/₹49 a month is for your first 12 paid months; after that it is ₹69 a month/);
    expect(TERMS_LIST.find((t) => t.term === "First charge")?.text).toMatch(/Essential ₹49 a month \(₹69 after 12 months\) or ₹699 a year/);
  });
  it("gives Plus at no charge for three months to people who joined before paid plans", () => {
    expect([PRICE_RULES.earlyPlan, PRICE_RULES.earlyMonths]).toEqual(["plus", 3]);
    expect(PRICE_TERMS.early).toMatch(/Plus is free for you for three months from that day/);
    expect(PRICE_TERMS.early).toMatch(/no payment details/);
    expect(PRICE_TERMS.early).toMatch(/doesn't renew/);
  });
  it("says what a year saves only where it saves", () => {
    expect(PLANS.map(yearlySaving)).toEqual([0, 49]);
    expect(PLANS.map((plan) => plan.equivalent)).toEqual([Math.round(699 / 12), Math.round(899 / 12)]);
  });
  it("uses the confirmed Free, Essential and Plus names in order", () => {
    expect([FREE_PLAN.name, ...PLANS.map((plan) => plan.name)]).toEqual(["Free", "Essential", "Plus"]);
    expect(PRICE_LINE).toBe("Free for ever. Essential ₹49/month (₹69 after 12 months) or ₹699/year; Plus ₹79/month or ₹899/year");
  });
});

describe("the feature map", () => {
  const rows = FEATURE_MAP.flatMap((group) => group.rows);
  it("gives Plus everything Essential has, and Essential everything Free has", () => {
    for (const row of rows) {
      if (row.free !== false) expect(row.essential, row.name).not.toBe(false);
      if (row.essential !== false) expect(row.plus, row.name).not.toBe(false);
    }
  });
  it("has the limits the app keeps (services/planRules.ts)", () => {
    const row = (name: string) => rows.find((r) => r.name.startsWith(name))!;
    expect([row("Bank statements").free, row("Bank statements").essential]).toEqual(["1 bank account", "2 bank accounts"]);
    expect([row("Card statements").free, row("Card statements").essential]).toEqual([false, "Up to 2 cards"]);
    expect([row("Wallets").free, row("Wallets").essential]).toEqual([false, "Up to 2"]);
    expect([row("Category limits").free, row("Shared").free, row("Shared").plus]).toEqual(["Up to 3", "Up to 3 people", "Up to 10 people"]);
    expect(row("Overview").free).toBe("Last 3 months");
  });
});

import { PLAN_RULES } from "./plans";
describe("plan change rules", () => {
  it("allows moving up and down at any time", () => {
    expect(PLAN_RULES.upgradeAnytime).toBe(true);
    expect(PLAN_RULES.downgradeAnytime).toBe(true);
  });
  it("gives no free month on restart; restart counts as month one", () => {
    expect(PLAN_RULES.freeMonthForNewMembersOnly).toBe(true);
    expect(PLAN_RULES.restartCountsAsMonthOne).toBe(true);
  });
});

import { PLAN_RULES as RULES2 } from "./plans";
import { COMPANY as CO } from "./site";
describe("operator and billing rules", () => {
  it("charges first on day 31", () => { expect(RULES2.firstChargeDay).toBe(31); });
  it("charges the full yearly price on a cycle change up and adds the unused time", () => { expect(RULES2.cycleUpChargesFullPriceAddsUnusedTime).toBe(true); });
  it("names the developer as operator, backed by SERNET, and the support email", () => {
    expect(CO.legalName).toBe("Akshat Vora");
    expect(CO.endorsement).toBe("Backed by SERNET");
    expect(CO.supportEmail).toBe("akshatbvora@gmail.com");
    expect(CO.grievanceOfficer).toBe("Akshat Vora");
  });
});

import { PLAN_TERMS_AT_A_GLANCE, PLAN_RULES as RULES3, SUBSCRIPTION_TERMS } from "./plans";
describe("plan terms shown before choosing", () => {
  it("covers trial, payment details, first charge, renewal, plan and cycle changes, moving down and records", () => {
    expect(PLAN_TERMS_AT_A_GLANCE.map(t => t.term)).toEqual([
      "Trial", "Payment details", "First charge", "Renewal and cancelling", "Essential and Plus", "Monthly and yearly", "After moving down", "Your records",
    ]);
  });
  it("moves down at the next renewal and never deletes records when a plan ends, which leaves Free", () => {
    expect(RULES3.moveDownAtRenewal).toBe(true);
    expect(RULES3.recordsKeptAfterPlanEnds).toBe(true);
    expect(RULES3.endsOnFree).toBe(true);
    expect(SUBSCRIPTION_TERMS.planSwitch).toMatch(/Move down from Plus to Essential at any time too: it starts at your next renewal/);
    expect(SUBSCRIPTION_TERMS.renewal).toMatch(/then you're on Free/);
    expect(SUBSCRIPTION_TERMS.records).toMatch(/deleted only when you delete them yourself/);
  });
  it("says what each direction of a billing change does", () => {
    expect(SUBSCRIPTION_TERMS.cycleSwitch).toMatch(/Monthly to yearly starts straight away/);
    expect(SUBSCRIPTION_TERMS.cycleSwitch).toMatch(/Yearly to monthly starts when your paid year ends/);
    expect(SUBSCRIPTION_TERMS.cycleSwitch).toMatch(/full yearly price that day/);
  });
});
