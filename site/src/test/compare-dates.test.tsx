import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { ComparisonView } from "@/components/site/ComparisonView";
import type { Checked, ComparisonApp } from "@/lib/compare-model";
import { WALLETTE_COMPARISON } from "@/lib/wallette-comparison";
import { draw, words } from "./draw";

const made = (id: string, name: string, checked: Checked): ComparisonApp => ({
  id, name, checked, kind: "A made-up app", origin: "", countries: "", india: "", tracking: "", storage: "", platforms: "", price: `What ${name} costs`, trial: "", features: "", fit: "", caveat: "", sources: [{ label: "Its price", url: `https://example.com/${id}` }],
});
const older = made("older", "Older", { price: "2026-03-05", details: "2026-02-04" });
const newer = made("newer", "Newer", { price: "2026-04-06", details: "2026-04-06" });
const Page = () => <ComparisonView wallette={WALLETTE_COMPARISON} peers={[older, newer]} selected={[older, newer]} onChange={() => {}} />;

describe("how old a price on the comparison page is", () => {
  it("stands beside each price", async () => {
    const cells = [...(await draw(Page)).querySelectorAll("dd")].map(words);
    expect(cells.find((cell) => cell.includes("What Older costs"))).toContain("Checked on 5 March 2026");
    expect(cells.find((cell) => cell.includes("What Newer costs"))).toContain("Checked on 6 April 2026");
  });
  it("is said for the rest too, beside each app's sources", async () => {
    const all = words(await draw(Page));
    expect(all).toContain("Price checked on 5 March 2026, everything else on 4 February 2026.");
    expect(all).toContain("Checked on 6 April 2026.");
  });
  it("comes from each app's own entry: no page has a day typed in", () => {
    const typed = ["src/components/site/ComparisonView.tsx", "src/routes/compare.tsx", "public/llms.txt"]
      .filter((file) => /(research|prices?|facts) (last )?checked (on )?\d/i.test(readFileSync(path.resolve(__dirname, "../..", file), "utf8")));
    expect(typed).toEqual([]);
  });
});

describe("a price in a phone's narrow column", () => {
  it("can break after its slash, so not inside a word", async () => {
    const cell = [...(await draw(Page)).querySelectorAll("dd")].find((dd) => dd.textContent!.includes("/month"))!;
    expect(cell.innerHTML).toContain("/<wbr>month");
    expect(cell.textContent).toMatch(/₹\d+\/month or ₹\d+\/year/);
  });
});
