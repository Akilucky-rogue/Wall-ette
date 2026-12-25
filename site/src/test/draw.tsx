import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, createRootRoute, createRouter, type RouteComponent, RouterProvider } from "@tanstack/react-router";
import { renderToStaticMarkup } from "react-dom/server";

/** A page's own part, between the header and the footer, as the build draws it. */
export async function draw(component: unknown) {
  const router = createRouter({ routeTree: createRootRoute({ component: component as RouteComponent }), history: createMemoryHistory({ initialEntries: ["/"] }) });
  await router.load();
  const page = document.createElement("div");
  page.innerHTML = renderToStaticMarkup(
    <QueryClientProvider client={new QueryClient()}><RouterProvider router={router as never} /></QueryClientProvider>,
  );
  return page;
}

/** Its words, one space between any two. */
export const words = (el: Element) => el.innerHTML.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ");

/** What it should say and doesn't: nothing, when it's right. */
export const missing = (el: Element, parts: readonly string[]) => {
  const said = words(el);
  return parts.filter((part) => !said.includes(part));
};

/** Where its links go. */
export const links = (el: Element) => [...el.querySelectorAll("a")].map((a) => a.getAttribute("href"));
