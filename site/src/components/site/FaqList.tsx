import { Link } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { cn } from "@/lib/utils";

export type FaqItem = { q: string; a: string; link?: { label: string; to: string; hash?: string } };

/**
 * Questions and answers in the site's own look: a card, questions at a size
 * that reads as headings, the open one in the brand green. One style on
 * every page (dark-mode review, 1.10.0: the small plain lists on Pricing and
 * Spread didn't match the site).
 */
export function FaqList({ items, className, single = false }: { items: readonly FaqItem[]; className?: string; single?: boolean }) {
  const list = items.map((f) => (
    <AccordionItem key={f.q} value={f.q} className="border-border last:border-b-0">
      <AccordionTrigger className="gap-4 py-5 font-display text-base font-semibold hover:no-underline data-[state=open]:text-forest sm:text-lg [&>svg]:size-5 [&>svg]:text-forest">{f.q}</AccordionTrigger>
      <AccordionContent className="pb-6 text-base leading-relaxed text-muted-foreground">
        {f.a}
        {f.link && <Link to={f.link.to} {...(f.link.hash ? { hash: f.link.hash } : {})} className="mt-3 flex w-fit items-center gap-1 font-semibold text-forest hover:underline">{f.link.label} <ArrowRight className="size-4" /></Link>}
      </AccordionContent>
    </AccordionItem>
  ));
  const look = cn("rounded-[2rem_1.25rem_2rem_1.25rem] border border-border bg-card px-5 shadow-soft sm:px-8", className);
  return single
    ? <Accordion type="single" collapsible className={look}>{list}</Accordion>
    : <Accordion type="multiple" className={look}>{list}</Accordion>;
}
