/**
 * The web app after a deploy (from 1.10.0). A tab opened before it keeps
 * running the old code, so it asks the server which build is out: the
 * version.json that vite.config.ts writes next to the app. When that isn't
 * this build, components/app/AppUpdates.tsx covers the app until a reload. The
 * dev server has no version.json, so nothing happens there.
 */

/** How often an open tab asks, besides when it comes back into view. */
export const WEB_RECHECK_MS = 30 * 60 * 1000;
/** Coming back into view asks at most this often. */
export const WEB_MIN_GAP_MS = 60 * 1000;

/** Whether `deployed` (version.json's `build`) is another build than the one running. */
export function isStale(running: string, deployed: unknown): boolean {
  return typeof deployed === 'string' && deployed.length > 0 && deployed !== running;
}

/** The build on the server, or null when it can't be read (offline, dev server). */
export async function deployedBuild(): Promise<string | null> {
  try {
    const res = await fetch(`${import.meta.env.BASE_URL}version.json`, { cache: 'no-store' });
    if (!res.ok) return null;
    const body: unknown = await res.json();
    const build = (body as { build?: unknown } | null)?.build;
    return typeof build === 'string' ? build : null;
  } catch {
    return null;
  }
}
