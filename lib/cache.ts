// A thin layer over Next.js' data cache, so an item's page can be served without asking the database.
// A new item's page data is put in the cache the moment it finishes processing ("pre-cached"), kept for
// 24 hours, and dropped whenever the item changes. Outside a production Next.js server (the npm scripts,
// the tests, `next dev`) nothing is cached: everything simply reads the database.
//
// Two things to know about how Next.js applies `bust`:
// - It takes effect when the current request's work is finished (for background work, when all of it is),
//   not at the moment of the call. Until then other requests can still see the old entry.
// - An entry written in the same request as a `bust` of its tag is thrown away with it. So never fill and
//   drop the same tag in one request; lib/process.ts is written around that.
import { pageCache } from './config.ts';

type NextCache = typeof import('next/cache');

let loading: Promise<NextCache | null> | undefined;
const nextCache = () => (loading ??= import('next/cache').then((m) => m, () => null));

// A dev server shares the production database but has its own cache, which production's writes never
// clear. So only a production build caches. SIFT_PAGE_CACHE=off (docker-compose.yml sets it) turns it off where
// the scheduled jobs run in their own process (scripts/scheduler.mjs): their changes could not drop it.
// ponytail: those pages always read the database; a shared cache handler would bring caching back.
const enabled = () => process.env.NODE_ENV === 'production' && pageCache();

// The two errors Next.js throws when its cache is used with no server behind it (a plain node script).
const noRuntime = (e: unknown) => /incrementalCache missing|static generation store missing/i.test(String((e as Error)?.message));

export const DAY = 86_400;

/**
 * The result of `load`, from the cache when it is there. `tags` are what `bust` uses to drop it.
 * If `load` throws, nothing is cached and the error is passed on.
 */
export async function cached<T>(key: string[], tags: string[], seconds: number, load: () => Promise<T>): Promise<T> {
  const next = enabled() ? await nextCache() : null;
  if (!next) return load();
  let ran = false;
  try {
    return await next.unstable_cache(() => ((ran = true), load()), key, { tags, revalidate: seconds })();
  } catch (e) {
    // Only when the cache itself is unavailable, and only if `load` has not already run.
    if (noRuntime(e) && !ran) return load();
    throw e;
  }
}

/** Drops everything cached under these tags (see the note above on when that takes effect). Never throws. */
export async function bust(...tags: string[]): Promise<void> {
  const next = enabled() ? await nextCache() : null;
  if (!next) return;
  for (const tag of tags) {
    try {
      next.revalidateTag(tag, { expire: 0 });
    } catch (e) {
      // A write has already been saved by now, so this must not fail it; but a refusal here means stale
      // data for up to a day, so it is always reported.
      if (!noRuntime(e)) console.error(`cache: could not drop ${tag}; its page may be out of date:`, (e as Error)?.message);
    }
  }
}

/** The tag of one item's cached page. */
export const itemTag = (id: number) => `item-${id}`;

/** Changes with every deployment, so a new version never reads page data shaped by an older one. */
export const deployment = () => process.env.VERCEL_DEPLOYMENT_ID || 'local';
