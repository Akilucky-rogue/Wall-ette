import { Expand } from "lucide-react";
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

/**
 * A phone screenshot shown small on the page that opens at full size: the
 * dark-mode review (1.10.0) found the small ones unreadable.
 */
export function ZoomShot({ src, alt, className }: { src: string; alt: string; className?: string }) {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <button type="button" className={cn("group relative block cursor-zoom-in rounded-[1.75rem] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", className)} aria-label={`${alt}. Open full size`}>
          <img src={src} alt={alt} loading="lazy" width={640} height={1138} className="block aspect-[640/1138] w-full rounded-[1.75rem] object-cover shadow-lift" />
          <span aria-hidden className="absolute bottom-3 right-3 inline-flex items-center gap-1 rounded-full bg-popover/95 px-2.5 py-1 text-xs font-semibold text-foreground shadow-soft transition-transform group-hover:scale-105">
            <Expand className="size-3.5" /> Enlarge
          </span>
        </button>
      </DialogTrigger>
      {/* The dialog's own close button (its last child), made a chip that shows over a light screenshot. */}
      <DialogContent className="w-auto max-w-[calc(100vw-2rem)] border-0 bg-transparent p-0 shadow-none sm:max-w-none [&>button:last-child]:-right-4 [&>button:last-child]:-top-4 [&>button:last-child]:grid [&>button:last-child]:size-10 [&>button:last-child]:place-items-center [&>button:last-child]:rounded-full [&>button:last-child]:bg-popover [&>button:last-child]:text-foreground [&>button:last-child]:opacity-100 [&>button:last-child]:shadow-lift [&>button:last-child_svg]:size-5">
        <DialogTitle className="sr-only">{alt}</DialogTitle>
        <img src={src} alt={alt} width={640} height={1138} className="mx-auto block max-h-[88vh] w-auto rounded-[1.75rem] shadow-lift" />
      </DialogContent>
    </Dialog>
  );
}
