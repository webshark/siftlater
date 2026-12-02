// Extenders: facts about the thing an item is (a repository today), kept as data in items.extras so the page
// can show them, instead of only burying them in the text handed to the model.
// How to add one: docs/extenders.md. In short: a type in the `Extra` union, a builder that checks every field,
// and a branch in `factRows` (and `badge`, when one number is worth showing on the card).
// ponytail: one file and two switches, no registry. Split into a folder of per-type files at about six types.
import { savedAgo } from './topics.ts';

export type RepoExtra = {
  type: 'repo';
  /** "owner/name" */
  name: string;
  stars: number | null;
  forks: number | null;
  language: string | null;
  license: string | null;
  /** When code was last pushed, ISO. */
  pushedAt: string | null;
  archived: boolean;
  homepage: string | null;
  /** When these numbers were read, ISO. They are not refreshed afterwards. */
  checkedAt: string;
};

export type Extra = RepoExtra;

const count = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : null);
const text = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);

/** GitHub's answer for a repository, reduced to the facts we show. The answer is outside data: every field is checked. */
export function repoExtra(info: any, now = new Date()): RepoExtra | null {
  const name = text(info?.full_name, 140);
  if (!name) return null;
  const pushed = typeof info.pushed_at === 'string' ? new Date(info.pushed_at) : null;
  const license = text(info.license?.spdx_id, 40);
  const homepage = text(info.homepage, 300);
  return {
    type: 'repo',
    name,
    stars: count(info.stargazers_count),
    forks: count(info.forks_count),
    language: text(info.language, 40),
    license: license === 'NOASSERTION' ? null : license,
    pushedAt: pushed && !Number.isNaN(pushed.getTime()) ? pushed.toISOString() : null,
    archived: info.archived === true,
    homepage: homepage && /^https?:\/\//i.test(homepage) ? homepage : null,
    checkedAt: now.toISOString(),
  };
}

export const repoOf = (extras: Extra[] | null | undefined): RepoExtra | null => extras?.find((e) => e?.type === 'repo') ?? null;

/** 48213 as "48K". */
export const compact = (n: number) => new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(n);

/** One line of the item page's Details panel. A link is shown only when `href` is http(s). */
export type FactRow = { label: string; value: string; href?: string };

const host = (url: string) => {
  try {
    return new URL(url).host.replace(/^www\./, '');
  } catch {
    return url;
  }
};

/** What the item page shows for an extra, in order. Every type gets a branch here. */
export function factRows(extra: Extra): FactRow[] {
  switch (extra.type) {
    case 'repo':
      return [
        extra.stars != null && { label: 'Stars', value: compact(extra.stars) },
        extra.forks != null && { label: 'Forks', value: compact(extra.forks) },
        extra.language && { label: 'Language', value: extra.language },
        extra.license && { label: 'License', value: extra.license },
        // The date of the last push says more about a repository than its star count.
        extra.pushedAt && { label: 'Last push', value: `${savedAgo(extra.pushedAt)}${extra.archived ? ' · archived' : ''}` },
        // The numbers are from the day the repository was read, and are not refreshed.
        { label: 'Checked', value: savedAgo(extra.checkedAt) },
        extra.homepage && { label: 'Website', value: host(extra.homepage), href: extra.homepage },
      ].filter((r) => !!r);
    default:
      return []; // a type stored by newer code than the one running
  }
}

/** The one short fact worth a place on the Telegram card and in lists, or null. */
export function badge(extra: Extra): string | null {
  switch (extra.type) {
    case 'repo':
      return extra.stars != null ? `★ ${compact(extra.stars)}` : null;
    default:
      return null;
  }
}
