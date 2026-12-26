import { describe, expect, it } from "vitest";
import { COMPARISON_PEERS, PEER_IDS } from "./comparison-catalog";
import { comparisonSelection } from "./compare-model";
import { WALLETTE_COMPARISON } from "./wallette-comparison";

describe("requested comparison coverage", () => {
  it("includes every requested peer except the postponed Mfinley", () => {
    expect([...PEER_IDS].sort()).toEqual(["fold", "axio", "mojek", "realbyte", "cashew", "spendee", "money-lover", "lunch-money", "money-pro", "fast-budget", "ynab", "copilot", "monarch", "everydollar", "quickbooks", "actual-budget", "credit-karma", "empower", "mint", "rocket-money", "simplifi"].sort());
  });
  it("keeps Mint historical rather than presenting it as available", () => {
    expect(COMPARISON_PEERS.find(app => app.id === "mint")?.status).toBe("discontinued");
  });
  it("supports each peer in a distinct two-peer shortlist", () => {
    for (const id of PEER_IDS) {
      const pair = comparisonSelection(PEER_IDS, id, id);
      expect(pair[0]).toBe(id);
      expect(pair[1]).not.toBe(id);
      expect(PEER_IDS).toContain(pair[1]);
    }
  });
});

describe("what the page says it knows", () => {
  const DAY = /^\d{4}-\d{2}-\d{2}$/;
  /** Every sentence shown for an app that a pattern finds a fault in, as "app · row: sentence". */
  const faults = (pattern: RegExp) => COMPARISON_PEERS.flatMap((app) => Object.entries(app).flatMap(([row, value]) => (typeof value === "string" && row !== "id" && row !== "status" && pattern.test(value) ? [`${app.id} · ${row}: ${value}`] : [])));

  it("gives, for every other app, the day its price and the rest were last checked", () => {
    expect(COMPARISON_PEERS.filter((app) => !DAY.test(app.checked?.price ?? "") || !DAY.test(app.checked?.details ?? "")).map((app) => app.id)).toEqual([]);
  });
  it("never gives a day still to come, nor a price older than the rest", () => {
    const today = new Date().toISOString().slice(0, 10);
    expect(COMPARISON_PEERS.filter(({ checked }) => !checked || checked.price > today || checked.details > checked.price).map((app) => app.id)).toEqual([]);
  });
  it("sends \"Official site\" to a page about the app, not to its terms, its history or its press page", () => {
    expect(COMPARISON_PEERS.filter(({ sources }) => /terms|privacy|press|careers|timeline|about$|why-we-built|transition|github/.test(sources[0]?.url ?? "terms")).map(({ id, sources }) => `${id}: ${sources[0]?.url}`)).toEqual([]);
  });
  it("speaks to the reader, not to whoever writes the page", () => {
    expect(faults(/do not (assume|present|represent|substitute)|be represented as/i)).toEqual([]);
  });
  it("writes names and short forms in capitals", () => {
    expect(faults(/\b(indian?|european?|asian?|android|iphone|apple|google|gmail|ramsey|api|sms|aa|upi|otps?|csv)\b|\bUs users\b/)).toEqual([]);
  });
  it("writes dollar prices one way, so nobody takes them for another dollar", () => {
    expect(faults(/USD\s?\d|(?<!US)\$\d/)).toEqual([]);
  });
});

describe("Wall·ette's own column", () => {
  it("says every way money gets in, as it does for the others", () => {
    expect(["PDF", "Excel", "CSV", "by hand", "SMS", "email", "Account Aggregator"].filter((way) => !WALLETTE_COMPARISON.tracking.includes(way))).toEqual([]);
  });
  it("says where data is kept, as it asks of the others", () => {
    expect(WALLETTE_COMPARISON.storage).toMatch(/Mumbai, India/);
  });
});
