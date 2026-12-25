import { readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { Route as Features } from "@/routes/features/index";
import { Route as Home } from "@/routes/index";
import { draw, missing, words } from "./draw";

/** A bank's logo is its own: the site says whose statements Wall·ette reads by name (from 1.15.2). */
describe("supported banks", () => {
  it.each([["home", Home], ["features", Features]])("are named on the %s page, not drawn with their logos", async (_name, route) => {
    const page = await draw(route.options.component);
    const section = [...page.querySelectorAll("p")].find((p) => p.textContent === "Supported banks")!.closest("section")!;
    expect(missing(section, ["IDFC FIRST", "HDFC", "SBI", "Kotak Mahindra", "Union Bank of India", "Saraswat Bank", "Bank names belong to their banks", "Wall·ette is not affiliated with"])).toEqual([]);
    expect(section.querySelectorAll("img")).toHaveLength(0);
    expect(words(section).match(/logos?/gi)).toBeNull();
  });
  it("have no logo here to show", () => {
    const files = ["public", "src/assets"].flatMap((dir) => readdirSync(dir, { recursive: true }).map(String));
    expect(files.filter((file) => /(^|[/_-])(idfc|hdfc|sbi|icici|axis|kotak|union|saraswat)[/_.-]/i.test(file))).toEqual([]);
  });
});
