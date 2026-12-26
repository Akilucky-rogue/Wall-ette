/**
 * Zod, which checks what's typed into the website's forms. To go faster it
 * writes code as it runs, and our pages' rules don't allow that
 * (scripts/page-rules.mjs). Told so here, it doesn't try, so browsers have
 * nothing to report. Import `z` from here, not from "zod".
 */
import { z } from "zod";

z.config({ jitless: true });

export { z };
