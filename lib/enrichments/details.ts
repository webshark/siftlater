// Common presentation for facts from a publisher or a public catalog.
import { plain, type FactRow } from '../extras.ts';
import { webLink } from './catalog.ts';

export const detailHeadings = {
  package: 'Package', paper: 'Research paper', movie: 'Film', music: 'Music', podcast: 'Podcast',
  app: 'App', game: 'Game', company: 'Company', person: 'Person', product: 'Product', job: 'Job',
  course: 'Course', listing: 'Property', drink: 'Drink', ticker: 'Ticker',
} as const;
export type DetailType = keyof typeof detailHeadings;
export type DetailExtra = {
  type: DetailType;
  name: string;
  facts: FactRow[];
  checkedAt: string;
  /** A fixed provider name when the saved link identified a catalog entry. */
  provider?: string;
};

export function isDetail(extra: { type: string }): extra is DetailExtra {
  return !!extra && Object.hasOwn(detailHeadings, extra.type) && 'facts' in extra && Array.isArray(extra.facts);
}

export type Fact = [label: string, value: unknown, href?: unknown];
export function detail(type: DetailType, name: unknown, facts: Fact[], provider?: string): DetailExtra | null {
  const title = plain(name, 240);
  if (!title) return null;
  return {
    type, name: title, provider, checkedAt: new Date().toISOString(),
    facts: facts.flatMap(([label, value, href]) => {
      const text = plain(value, label === 'Abstract' ? 2400 : 500);
      return text ? [{ label, value: text, href: webLink(href) ?? undefined }] : [];
    }),
  };
}

export function detailRows(extra: DetailExtra): FactRow[] {
  return [
    { label: 'Name', value: extra.name }, ...extra.facts,
    { label: 'Checked', value: extra.checkedAt.slice(0, 10) },
  ];
}
