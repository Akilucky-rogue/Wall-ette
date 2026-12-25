import { createFileRoute } from "@tanstack/react-router";
import { PageHeader, breadcrumbJsonLd } from "@/components/site/PageHeader";
import { COMPANY } from "@/lib/site";
import notices from "@/data/open-source.json";

/**
 * The open-source software on this website and in the apps, with each
 * project's copyright notice and the licences' whole texts. The same lists
 * as Account → About → Open-source software in the app: scripts/open-source.py
 * makes both, and scripts/check-open-source.mjs says when one is missing
 * something.
 */
const PATH = "/open-source";
const TITLE = "Open-source software";
const DESCRIPTION =
  "The open-source projects Wall·ette’s website, web app, Android app and iPhone app are built with, their copyright notices and their licences.";

type Part = { name: string; licence: string; copyright: string; url: string; note?: string };
const LICENCES: Record<string, { name: string; text: string }> = notices.licences;
const LISTS: { id: string; title: string; parts: Part[] }[] = [
  { id: "website", title: "This website", parts: notices.packages.site },
  { id: "app", title: "The app, on the web and on phones", parts: notices.packages.app },
  { id: "android", title: "The Android app, as well", parts: notices.packages.android },
  { id: "iphone", title: "The iPhone app, as well", parts: notices.packages.iphone },
];
const link =
  "font-medium text-foreground underline decoration-primary/40 underline-offset-4 transition hover:decoration-primary";

export const Route = createFileRoute("/open-source")({
  head: () => ({
    meta: [
      { title: `${TITLE} — Wall·ette` },
      { name: "description", content: DESCRIPTION },
      { property: "og:title", content: `${TITLE} — Wall·ette` },
      { property: "og:description", content: DESCRIPTION },
      { property: "og:type", content: "website" },
      { property: "og:url", content: `${COMPANY.siteUrl}${PATH}` },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    links: [{ rel: "canonical", href: `${COMPANY.siteUrl}${PATH}` }],
    scripts: [breadcrumbJsonLd([{ name: TITLE, path: PATH }])],
  }),
  component: OpenSourcePage,
});

function OpenSourcePage() {
  return (
    <>
      <PageHeader
        crumbs={[{ label: TITLE }]}
        eyebrow="Legal and privacy"
        title={TITLE}
        lead="Wall·ette is built with software that other people share freely. Here are their projects, with their copyright notices and licences."
      />
      <div className="container-site py-12 lg:py-16">
        <div className="max-w-4xl space-y-12">
          {LISTS.map((list) => (
            <section
              key={list.id}
              id={list.id}
              aria-labelledby={`${list.id}-heading`}
              className="scroll-mt-32"
            >
              <h2
                id={`${list.id}-heading`}
                className="text-2xl font-semibold tracking-tight text-foreground"
              >
                {list.title}
              </h2>
              <ul className="mt-5 divide-y divide-border border-y border-border">
                {list.parts.map((part) => (
                  <li
                    key={part.name}
                    className="grid gap-x-6 gap-y-1 py-4 text-sm leading-6 text-muted-foreground sm:grid-cols-[minmax(0,1fr)_14rem]"
                  >
                    <div className="min-w-0 break-words">
                      <a
                        href={part.url}
                        target="_blank"
                        rel="noreferrer"
                        className={`text-base ${link}`}
                      >
                        {part.name}
                      </a>
                      <p>{part.copyright}</p>
                      {part.note && <p>{part.note}</p>}
                      {part.licence === "google" && (
                        <p>
                          <a href="/open-source/google-android.txt" className={link}>
                            What Google lists inside them
                          </a>{" "}
                          (a text file)
                        </p>
                      )}
                    </div>
                    <p className="sm:text-right">
                      <a href={`#licence-${part.licence}`} className={link}>
                        {LICENCES[part.licence]?.name}
                      </a>
                    </p>
                  </li>
                ))}
              </ul>
            </section>
          ))}
          <section aria-labelledby="licences-heading">
            <h2
              id="licences-heading"
              className="text-2xl font-semibold tracking-tight text-foreground"
            >
              The licences
            </h2>
            <div className="mt-5 divide-y divide-border border-y border-border">
              {Object.entries(LICENCES).map(([id, licence]) => (
                <details key={id} className="group py-1">
                  <summary className="cursor-pointer py-3 text-base font-medium text-foreground">
                    {licence.name}
                  </summary>
                  {/* The address is on the text: a link to it opens the row in browsers that can. */}
                  <pre
                    id={`licence-${id}`}
                    className="scroll-mt-32 whitespace-pre-wrap break-words pb-5 font-sans text-sm leading-6 text-muted-foreground"
                  >
                    {licence.text}
                  </pre>
                </details>
              ))}
            </div>
          </section>
        </div>
      </div>
    </>
  );
}
