import { PLANS } from "./plans";
import { inr } from "./money";
import { COMPANY } from "./site";
import type { ComparisonApp } from "./compare-model";

export const WALLETTE_COMPARISON: ComparisonApp = {
  id: "wallette",
  name: COMPANY.brand,
  kind: "Statement-first personal money tracking",
  origin: "India · built by Akshat Vora, backed by SERNET",
  countries: "Built for India and INR; not positioned as a global bank-sync service.",
  india: "IDFC FIRST, HDFC, SBI, Kotak, Union Bank and Saraswat statement formats. Support varies by PDF / Excel format.",
  tracking: "Import supported PDF, Excel or CSV statements, or add entries by hand, then review them and their categories. It has no Account Aggregator connection and doesn't read SMS or email.",
  storage: "Statements are read on your device; what you save syncs to your private account, kept in Mumbai, India (sign-in details, such as your email address: United States). Not local-only storage. Export and deletion on every plan.",
  platforms: "Web available; Android coming soon, iPhone planned. Future mobile features are not counted as available.",
  price: `Free: ₹0, for ever. ${PLANS.map(plan => `${plan.name}: ${inr(plan.monthly)}/month or ${inr(plan.yearly)}/year`).join(". ")}`,
  trial: "Everything open while paid plans are set up. Then a permanent Free plan (one bank account, the last 3 months), and 30 days at ₹0 on Essential or Plus for new memberships, with card / bank details required.",
  features: "Reviewed statement imports, transfer-aware spending, Vault / Pulse and Left to spend on every plan. Essential adds 2 bank accounts and 2 cards, 12 months and recurring tracking; Plus adds every account, full history, statements, net worth and the tax pack.",
  fit: "Indian earners and households who want to review bank activity, distinguish transfers from expenses and understand what remains before payday.",
  caveat: "Requires statement imports rather than live bank automation. Not business accounting or investment advice. Upgrade or downgrade anytime; restarts have no free month.",
  sources: [
    { label: "Features & supported banks", url: `${COMPANY.siteUrl}/features` },
    { label: "Plans & trial terms", url: `${COMPANY.siteUrl}/pricing` },
    { label: "Privacy & storage", url: `${COMPANY.siteUrl}/privacy` },
    { label: "Platform roadmap", url: `${COMPANY.siteUrl}/roadmap` },
  ],
};