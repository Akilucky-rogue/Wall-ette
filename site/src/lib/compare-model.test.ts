import { describe, expect, it } from "vitest";
import { checkedLine, comparisonSelection } from "./compare-model";

describe("three-app comparison", () => {
  const peers = ["fold", "ynab", "lunch-money"];
  it("keeps exactly two selected peers beside Wall·ette", () => {
    expect(comparisonSelection(peers, "ynab", "lunch-money")).toEqual(["ynab", "lunch-money"]);
  });
  it("does not compare the same peer twice", () => {
    expect(comparisonSelection(peers, "ynab", "ynab")).toEqual(["ynab", "fold"]);
  });
  it("rejects unknown peer identifiers", () => {
    expect(comparisonSelection(peers, "invented", "unknown")).toEqual(["fold", "ynab"]);
  });
});

describe("the day an app was last checked", () => {
  it("is one day when everything was read then", () => {
    expect(checkedLine({ price: "2026-12-26", details: "2026-12-26" })).toBe("Checked on 26 December 2026.");
  });
  it("is two when the price was read later than the rest", () => {
    expect(checkedLine({ price: "2026-12-26", details: "2026-11-26" })).toBe("Price checked on 26 December 2026, everything else on 26 November 2026.");
  });
});
