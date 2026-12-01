import { useEffect, useState, type KeyboardEvent } from "react";
import { useNavigate } from "@tanstack/react-router";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export type SectionTab = {
  id: string;
  label: string;
  /** A shorter label for phones, where the tabs share one narrow row. */
  short?: string;
  icon: LucideIcon;
};

/**
 * The tabs a page's sections are reached by. As links (the default) they
 * scroll to each section and follow the scroll. As tabs (`tabs`, from
 * 1.10.0's dark-mode review), they work like a browser's: only the chosen
 * section shows (the page renders the others with `hidden`), the address
 * keeps it (#id), and the arrow keys move between them.
 */
export function SectionTabs({ label, items, tabs }: { label: string; items: readonly SectionTab[]; tabs?: { active: string; select: (id: string) => void } }) {
  if (tabs) return <Tabs label={label} items={items} active={tabs.active} select={tabs.select} />;
  return <ScrollTabs label={label} items={items} />;
}

/** Which of `ids` the address names (#id), following it as it changes; the first by default. */
export function useTabFromHash(ids: readonly string[]): [string, (id: string) => void] {
  const [active, setActive] = useState(ids[0] ?? "");
  const known = ids.join(" "); // the same ids in a new array change nothing
  useEffect(() => {
    const read = (event?: HashChangeEvent) => {
      const id = window.location.hash.slice(1);
      if (!id || !known.split(" ").includes(id)) return;
      setActive(id);
      // Like any link to part of a page (Spread's own buttons, a shared
      // link), show it: the browser didn't, the section being hidden then.
      requestAnimationFrame(() => scrollToTabs(event ? smooth() : "auto", false));
    };
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, [known]);
  const navigate = useNavigate();
  const select = (id: string) => {
    setActive(id);
    // Through the router, told not to scroll: it sees every change of address
    // and would scroll the section into view itself, fighting the tabs' own
    // scrolling (the page jumped on the first tab change).
    void navigate({ to: ".", search: true, hash: id, replace: true, resetScroll: false, hashScrollIntoView: false });
  };
  return [active, select];
}

const smooth = (): ScrollBehavior => (window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth");

/**
 * Scrolls so the tabs sit stuck under the header with the chosen section
 * from its top just below them; `upOnly` leaves a page that isn't that far
 * down where it is. Where the tabs would sit unstuck is read from the marker
 * just after them (one just before would take the spacing the page gives
 * whatever follows the header's edge).
 */
function scrollToTabs(behavior: ScrollBehavior, upOnly: boolean) {
  const mark = document.getElementById("section-tabs-mark");
  const nav = document.getElementById("section-tabs");
  if (!mark || !nav) return;
  const stuckAt = parseFloat(getComputedStyle(nav).top) || 72;
  const top = Math.max(0, mark.getBoundingClientRect().top + window.scrollY - nav.offsetHeight - stuckAt);
  if (!upOnly || window.scrollY > top) window.scrollTo({ top, behavior });
}

function Tabs({ label, items, active, select }: { label: string; items: readonly SectionTab[]; active: string; select: (id: string) => void }) {
  // The chosen tab in sight in its row, which scrolls sideways when the tabs
  // don't fit (a link to the last tab on a phone showed only the first two).
  useEffect(() => {
    const tab = document.getElementById(`tab-${active}`);
    const row = tab?.parentElement;
    if (!tab || !row || row.scrollWidth <= row.clientWidth) return;
    const left = tab.getBoundingClientRect().left - row.getBoundingClientRect().left + row.scrollLeft;
    if (left < row.scrollLeft || left + tab.offsetWidth > row.scrollLeft + row.clientWidth) row.scrollTo({ left: Math.max(0, left - 16), behavior: smooth() });
  }, [active]);
  const choose = (id: string, focus = false) => {
    select(id);
    // The new section from its top, under the tabs, if the page was further down.
    scrollToTabs(smooth(), true);
    if (focus) document.getElementById(`tab-${id}`)?.focus();
  };
  const onKey = (e: KeyboardEvent, i: number) => {
    const next = e.key === "ArrowRight" ? i + 1 : e.key === "ArrowLeft" ? i - 1 : e.key === "Home" ? 0 : e.key === "End" ? items.length - 1 : -2;
    if (next === -2) return;
    e.preventDefault();
    const item = items[(next + items.length) % items.length];
    if (item) choose(item.id, true);
  };
  return (
    <>
    <nav id="section-tabs" aria-label={label} className="sticky top-[var(--header-height)] z-30 border-b border-border bg-background/95 backdrop-blur-xl">
      <div className="container-site">
        <div role="tablist" aria-label={label} className="-mb-px flex gap-2 overflow-x-auto py-2 [scrollbar-width:none]">
          {items.map((item, i) => {
            const on = active === item.id;
            return (
              <a
                key={item.id}
                id={`tab-${item.id}`}
                href={`#${item.id}`}
                role="tab"
                aria-selected={on}
                aria-controls={item.id}
                tabIndex={on ? 0 : -1}
                onClick={(e) => { e.preventDefault(); choose(item.id); }}
                onKeyDown={(e) => onKey(e, i)}
                className={cn(
                  "flex shrink-0 items-center gap-2 rounded-full px-4 py-2.5 text-sm font-semibold transition sm:text-base",
                  on ? "bg-primary text-primary-foreground shadow-soft" : "text-muted-foreground hover:bg-accent hover:text-foreground",
                )}
              >
                <item.icon className={cn("size-4", on ? "text-primary-foreground" : "text-forest")} aria-hidden="true" />
                {item.short ? <><span className="sm:hidden">{item.short}</span><span className="hidden sm:inline">{item.label}</span></> : item.label}
              </a>
            );
          })}
        </div>
      </div>
    </nav>
    <span id="section-tabs-mark" aria-hidden="true" className="block h-0" />
    </>
  );
}

function ScrollTabs({ label, items }: { label: string; items: readonly SectionTab[] }) {
  const [active, setActive] = useState(items[0]?.id ?? "");

  useEffect(() => {
    let frame = 0;
    const update = () => {
      frame = 0;
      const headerHeight = document.querySelector("header.site-header")?.getBoundingClientRect().height ?? 72;
      let current = items[0]?.id ?? "";
      for (const item of items) {
        const section = document.getElementById(item.id);
        if (section && section.getBoundingClientRect().top <= headerHeight + 176) current = item.id;
      }
      setActive(current);
    };
    const schedule = () => {
      if (!frame) frame = window.requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    return () => {
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, [items]);

  return (
    <nav aria-label={label} className="sticky top-[var(--header-height)] z-30 border-b border-border bg-background/95 backdrop-blur-xl">
      <div className="container-site">
        <div className="-mb-px flex gap-6 overflow-x-auto [scrollbar-width:none]">
          {items.map((item) => (
            <a
              key={item.id}
              href={`#${item.id}`}
              aria-current={active === item.id ? "location" : undefined}
              onClick={() => setActive(item.id)}
              className={cn(
                "-mb-px flex shrink-0 items-center gap-2 border-b-2 py-4 text-sm font-medium transition sm:text-base",
                active === item.id ? "border-forest text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
              )}
            >
              <item.icon className="size-4 text-forest" aria-hidden="true" />
              {item.label}
            </a>
          ))}
        </div>
      </div>
    </nav>
  );
}
