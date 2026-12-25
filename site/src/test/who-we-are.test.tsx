import { describe, expect, it } from "vitest";

import { Footer } from "@/components/site/Footer";
import { legalRoute, type LegalDocumentKey } from "@/components/site/LegalPage";
import { Route as Root } from "@/routes/__root";
import { Route as About } from "@/routes/about";
import { Route as Contact } from "@/routes/contact";
import { draw, links, missing, words } from "./draw";

const EMAIL = "akshatbvora@gmail.com";
const PHONE = "+91 88504 90510";
const HOURS = "Monday to Friday, 10:00 to 18:00 IST";
const OFFICE = ["B/201, Hemu Classic Premises CS Ltd", "67, S V Road, Opp. New Era Cinema", "Malad (West), Mumbai", "Maharashtra 400064"];
const SERNET = "SERNET Financial Services Private Limited";
const WHAT_IT_DOES = `${SERNET} publishes Wall·ette's iPhone app. It doesn't advise on, approve or guarantee anything in it.`;

const POLICIES: LegalDocumentKey[] = ["privacy", "terms", "disclaimer", "cookies", "grievance", "data-deletion", "refund-policy"];
const page = (name: string) => (name === "contact" ? Contact.options.component : name === "about" ? About.options.component : legalRoute(name as LegalDocumentKey).component);

describe("how to reach whoever runs Wall·ette", () => {
  it.each(["contact", "about", ...POLICIES])("%s gives the office, the phone number and the email address", async (name) => {
    const drawn = await draw(page(name));
    expect(missing(drawn, [...OFFICE, PHONE, EMAIL])).toEqual([]);
    expect(["tel:+918850490510", `mailto:${EMAIL}`].filter((link) => !links(drawn).includes(link))).toEqual([]);
  });
  it("gives them for the Grievance Officer, with the hours", async () => {
    const officer = (await draw(page("grievance"))).querySelector("#officer")!;
    expect(missing(officer, ["Grievance Officer: Akshat Vora", ...OFFICE, PHONE, EMAIL, HOURS])).toEqual([]);
  });
  it("says when the phone is answered, on the contact page", async () => {
    expect(missing(await draw(page("contact")), [HOURS])).toEqual([]);
  });
  it("gives search engines the same address", async () => {
    const head = (await Root.options.head!({} as never))!;
    const organisation = JSON.parse(String((head.scripts as { children: string }[])[0]!.children));
    expect(organisation.address).toMatchObject({ streetAddress: "B/201, Hemu Classic Premises CS Ltd, 67, S V Road, Opp. New Era Cinema, Malad (West)", addressLocality: "Mumbai", addressRegion: "Maharashtra", postalCode: "400064", addressCountry: "IN" });
  });
});

describe("Backed by SERNET", () => {
  it("says who that is and what it does, at the foot of every page", async () => {
    expect(missing(await draw(Footer), ["Backed by SERNET", WHAT_IT_DOES])).toEqual([]);
  });
  it("says it on the page about us, and that SERNET sees nobody's money", async () => {
    expect(missing(await draw(page("about")), [`Backed by SERNET. ${WHAT_IT_DOES} SERNET has no access to your account or your financial records.`])).toEqual([]);
  });
  it.each([["privacy", "#who-we-are"], ["terms", "#service-and-eligibility"]])("is named in full where the %s page begins, with the same words", async (name, section) => {
    const opening = (await draw(page(name))).querySelector(section)!;
    expect(missing(opening, [
      `backed by ${SERNET} (“SERNET”). On the App Store, SERNET publishes the iPhone app: it holds the App Store account and distributes the app for us. It doesn’t advise on, approve or guarantee anything in it.`,
      "SERNET is not a party to these policies and has no access to your account or your financial records.",
    ])).toEqual([]);
    // Introduced once: the terms open with their own sentence, not with the privacy policy's.
    expect(words(opening).match(/backed by SERNET Financial/g)).toHaveLength(1);
  });
});
