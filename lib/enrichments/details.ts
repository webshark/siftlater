// Common presentation for facts from a publisher or a public catalog.
import { plain, type FactRow } from '../extras.ts';
import { webLink } from './catalog.ts';

export const detailHeadings = {
  package: 'Package', paper: 'Research paper', movie: 'Film', music: 'Music', podcast: 'Podcast',
  app: 'App', game: 'Game', company: 'Company', person: 'Person', product: 'Product', job: 'Job',
  course: 'Course', listing: 'Property', drink: 'Drink', ticker: 'Ticker', profile: 'Profile',
} as const;
export type DetailType = keyof typeof detailHeadings;
export type DetailExtra = {
  type: DetailType;
  name: string;
  facts: FactRow[];
  checkedAt: string;
  /** A fixed provider name when the saved link identified a catalog entry. */
  provider?: string;
  /** Cover art, a poster or an app icon, from the catalog's own image host (`artwork`). */
  image?: string;
};

// Catalogs whose answers include a picture, and the hosts those pictures are served from. A picture from anywhere
// else is dropped: the card loads it in the reader's browser, so it must come from the catalog that was asked.
// Profile pictures: X, GitHub, Bluesky and YouTube serve lasting addresses. Instagram's and TikTok's expire, so
// those cards go without one.
const ART_HOSTS = /(?:^|\.)(?:mzstatic\.com|scdn\.co|spotifycdn\.com|steamstatic\.com|image\.tmdb\.org|pbs\.twimg\.com|avatars\.githubusercontent\.com|cdn\.bsky\.app|yt3\.ggpht\.com|yt3\.googleusercontent\.com)$/;
export function artwork(value: unknown): string | undefined {
  const link = webLink(value);
  if (!link) return undefined;
  const url = new URL(link);
  return url.protocol === 'https:' && ART_HOSTS.test(url.hostname) ? url.href : undefined;
}

export function isDetail(extra: { type: string }): extra is DetailExtra {
  return !!extra && Object.hasOwn(detailHeadings, extra.type) && 'facts' in extra && Array.isArray(extra.facts);
}

export type Fact = [label: string, value: unknown, href?: unknown];
export function detail(type: DetailType, name: unknown, facts: Fact[], provider?: string, image?: unknown): DetailExtra | null {
  const title = plain(name, 240);
  if (!title) return null;
  return {
    type, name: title, provider, ...(artwork(image) && { image: artwork(image) }), checkedAt: new Date().toISOString(),
    facts: facts.flatMap(([label, value, href]) => {
      const text = plain(value, label === 'Abstract' ? 2400 : 500);
      return text ? [{ label, value: text, href: webLink(href) ?? undefined }] : [];
    }),
  };
}

// Short facts a reader compares at a glance; the card shows up to three of them large, in the source's order.
const STAT_LABELS = new Set(['Price', 'Rating', 'TMDB rating', 'Metacritic', 'Year', 'Runtime', 'Length', 'Duration',
  'Episode length', 'Salary', 'Latest version', 'Version', 'Downloads last week', 'Citations', 'Rooms', 'Floor area', 'Level', 'Followers', 'Posts', 'Repositories']);
const ABOUT_LABELS = new Set(['About', 'Abstract', 'Description']);
/** A label without its region suffix: "Price (US)" is a price. */
export const baseLabel = (label: string) => label.replace(/ \([A-Z]{2}\)$/, '');

/** A detail split for its card: one text about it, up to three short stats, and every remaining fact as a row. */
export function detailCard(extra: DetailExtra) {
  const about = extra.facts.find((f) => ABOUT_LABELS.has(f.label)) ?? null;
  const stats = extra.facts
    .filter((f) => !f.href && f.value.length <= 28 && STAT_LABELS.has(baseLabel(f.label)))
    .slice(0, 3);
  const rows = extra.facts.filter((f) => f !== about && !stats.includes(f));
  return { about, stats, rows };
}

export function detailRows(extra: DetailExtra): FactRow[] {
  return [
    { label: 'Name', value: extra.name }, ...extra.facts,
    { label: 'Checked', value: extra.checkedAt.slice(0, 10) },
  ];
}
