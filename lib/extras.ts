// Enrichments: facts about the thing an item is (a repository, a recipe) or names (places), kept as data in
// items.extras so the page can show them, instead of only burying them in the text handed to the model.
// How to add one: docs/enrichments.md. In short: a type in the `Extra` union, a builder that checks every field,
// and a way to show it: rows in `factRows`, or a section of its own on the item page; plus `badges` for the card.
import { detailHeadings, detailRows, isDetail, type DetailExtra } from './enrichments/details.ts';
import { sourceHeadings, type SourceExtra } from './enrichments/source.ts';
import { catalogRows, type CatalogExtra } from './enrichments/catalog.ts';
import { eventRows, type EventExtra } from './enrichments/event.ts';
import { savedAgo } from './topics.ts';
import type { IconName } from '../app/_components/Icon.tsx';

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

/** A dish or drink and how to make it, from the page's own recipe data or read by the model from a caption or transcript. */
export type RecipeExtra = {
  type: 'recipe';
  /** Where it came from: the page's schema.org data (exact), or the model (check the quantities). */
  from: 'page' | 'model';
  name: string | null;
  servings: string | null;
  time: string | null;
  ingredients: string[];
  steps: string[];
  checkedAt: string;
};

export const PLACE_KINDS = ['restaurant', 'cafe', 'bar', 'hotel', 'shop', 'sight'] as const;

/**
 * A restaurant, cafe, bar, hotel, shop or sight the item recommends. The name, area and kind are kept as the item
 * gives them. `placeId` is Google's id for it, when a lookup was made: Google lets an app keep ids, not its other data.
 */
export type PlaceExtra = {
  type: 'place';
  name: string;
  area: string | null;
  kind: (typeof PLACE_KINDS)[number] | null;
  placeId: string | null;
  checkedAt: string;
};

/** Things to do or check, from an item whose main content is such a list ("pre-deployment checklist", "10 ways to"). */
export type ChecklistExtra = {
  type: 'checklist';
  items: string[];
  checkedAt: string;
};

export type Extra = RepoExtra | RecipeExtra | PlaceExtra | ChecklistExtra | CatalogExtra | EventExtra | DetailExtra | SourceExtra;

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

/** The repository's page on GitHub, built from the name GitHub itself returned ("owner/name"), never from the saved link. */
export const repoUrl = (repo: RepoExtra | null): string | null =>
  repo && /^[\w.-]+\/[\w.-]+$/.test(repo.name) ? `https://github.com/${repo.name}` : null;

// Entities a page writes into its data, and the tags some sites leave inside it.
const ENTITY: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" };
/** Outside text as one plain line: no tags, entities decoded, spaces collapsed, at most `max` characters. */
export function plain(v: unknown, max: number): string | null {
  if (typeof v === 'number' && Number.isFinite(v)) v = String(v);
  if (typeof v !== 'string') return null;
  const t = v
    // No "<" inside a tag: with [^>]* a page full of "<" makes this take seconds per field (quadratic).
    .replace(/<[^<>]*>/g, ' ')
    .replace(/&(#\d+|#x[0-9a-f]+|\w+);/gi, (match, entity: string) => {
      if (entity[0] !== '#') return ENTITY[entity.toLowerCase()] ?? match;
      const hex = entity[1].toLowerCase() === 'x';
      const code = parseInt(entity.slice(hex ? 2 : 1), hex ? 16 : 10);
      return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : ' ';
    })
    .replace(/\s+/g, ' ')
    .trim();
  return t ? t.replaceAll('\0', '').slice(0, max).toWellFormed() || null : null;
}
const lines = (v: unknown, n: number, max: number): string[] =>
  (Array.isArray(v) ? v : []).map((x) => plain(x, max)).filter((x): x is string => !!x).slice(0, n);

/** "PT1H30M" as "1 h 30 min". Anything else that looks like text is kept as written. */
export function duration(v: unknown): string | null {
  const m = typeof v === 'string' ? v.trim().match(/^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:\d+S)?$/i) : null;
  if (!m) return plain(v, 40);
  const total = (Number(m[1] ?? 0) * 24 + Number(m[2] ?? 0)) * 60 + Number(m[3] ?? 0);
  const hours = Math.floor(total / 60);
  const mins = total % 60;
  return [hours && `${hours} h`, mins && `${mins} min`].filter(Boolean).join(' ') || null;
}

/** A recipe from any source, checked. Without at least one ingredient it is not worth showing: null. */
export function recipeExtra(raw: any, from: RecipeExtra['from'], now = new Date()): RecipeExtra | null {
  // Some sites store quantities converted to floats ("2.3333332538605 cups"): two decimals are enough.
  const ingredients = lines(raw?.ingredients, 60, 300).map((x) => x.replace(/\d+\.\d{3,}/g, (n) => String(Number(Number(n).toFixed(2)))));
  if (!ingredients.length) return null;
  return {
    type: 'recipe',
    from,
    name: plain(raw.name, 200),
    servings: plain(raw.servings, 60),
    time: plain(raw.time, 60),
    ingredients,
    steps: lines(raw.steps, 40, 1500),
    checkedAt: now.toISOString(),
  };
}

/** The steps of a schema.org recipe: plain text, a list of texts, HowToStep objects, or HowToSections of them. */
export function ldSteps(v: unknown, depth = 0): unknown[] {
  if (depth > 8) return [];
  if (typeof v === 'string') return v.split(/\n+/);
  const steps = Array.isArray(v) ? v : v && typeof v === 'object' ? [v] : [];
  return steps.slice(0, 60).flatMap((step: any) => typeof step === 'string'
    ? [step]
    : step?.itemListElement ? ldSteps(step.itemListElement, depth + 1) : [step?.text ?? step?.name]);
}

const types = (o: any): string[] => (Array.isArray(o?.['@type']) ? o['@type'] : [o?.['@type']]).filter((t: unknown) => typeof t === 'string');

/** The page's one schema.org Recipe, if it has exactly one. A roundup page lists many, and none of them is the page. */
export function recipeFromLd(objects: any[], now = new Date()): RecipeExtra | null {
  const found = objects.filter((o) => types(o).includes('Recipe'));
  if (found.length !== 1) return null;
  const r = found[0];
  const yieldOf = Array.isArray(r.recipeYield) ? r.recipeYield.find((y: unknown) => typeof y === 'string' && /\D/.test(y)) ?? r.recipeYield[0] : r.recipeYield;
  const time = r.totalTime ?? (r.prepTime && r.cookTime ? null : r.cookTime ?? r.prepTime);
  return recipeExtra(
    { name: r.name, servings: yieldOf, time: duration(time), ingredients: r.recipeIngredient ?? r.ingredients, steps: ldSteps(r.recipeInstructions) },
    'page',
    now,
  );
}

/** Every JSON-LD object in a page's scripts, with arrays and @graph lists opened up. Bad JSON is skipped. */
export function ldObjects(scripts: string[]): any[] {
  const out: any[] = [];
  const add = (v: any) => {
    if (Array.isArray(v)) v.forEach(add);
    else if (v && typeof v === 'object') {
      out.push(v);
      if (v['@graph']) add(v['@graph']);
    }
  };
  for (const s of scripts.slice(0, 20)) {
    try {
      add(JSON.parse(s));
    } catch {
      // a broken script on someone's page is their problem, not a failed save
    }
  }
  return out;
}

const placeKind = (raw: unknown) => PLACE_KINDS.find((kind) => kind === raw) ?? null;

/** A place as the item names it, checked. `placeId` comes only from a lookup, never from the model. */
export function placeExtra(raw: any, placeId: string | null = null, now = new Date()): PlaceExtra | null {
  const name = plain(raw?.name, 120);
  if (!name) return null;
  return {
    type: 'place',
    name,
    area: plain(raw.area, 120),
    kind: placeKind(raw.kind),
    placeId: typeof placeId === 'string' && /^[\w-]{10,300}$/.test(placeId) ? placeId : null,
    checkedAt: now.toISOString(),
  };
}

/**
 * The places an item names, de-duplicated and capped. A city guide can name dozens; twenty keeps the list
 * usable and the lookups (free, run side by side) bounded.
 */
export function placeList(raw: unknown, now = new Date()): PlaceExtra[] {
  const seen = new Set<string>();
  return (Array.isArray(raw) ? raw : [])
    .map((p) => placeExtra(p, null, now))
    .filter((p): p is PlaceExtra => !!p && !seen.has(p.name.toLowerCase()) && !!seen.add(p.name.toLowerCase()))
    .slice(0, 20);
}

/**
 * A Google Maps link for a place. Built here from the name, never taken from the model or a page. With a place
 * id it opens that exact place; without one it is a search. Neither needs a key or costs anything to open.
 */
export function mapsLink(p: Pick<PlaceExtra, 'name' | 'area' | 'placeId'>): string {
  const q = new URLSearchParams({ api: '1', query: [p.name, p.area].filter(Boolean).join(', ') });
  if (p.placeId) q.set('query_place_id', p.placeId);
  return `https://www.google.com/maps/search/?${q}`;
}

/** A checklist, checked. Fewer than three items is not a list worth ticking off: null. */
export function checklistExtra(raw: any, now = new Date()): ChecklistExtra | null {
  const items = lines(raw?.items, 40, 400);
  return items.length >= 3 ? { type: 'checklist', items, checkedAt: now.toISOString() } : null;
}

export const checklistOf = (extras: Extra[] | null | undefined): ChecklistExtra | null =>
  (extras ?? []).find((e): e is ChecklistExtra => e?.type === 'checklist' && Array.isArray(e.items)) ?? null;

export const recipeOf = (extras: Extra[] | null | undefined): RecipeExtra | null =>
  (extras ?? []).find((e): e is RecipeExtra => e?.type === 'recipe' && Array.isArray(e.ingredients)) ?? null;
export const placesOf = (extras: Extra[] | null | undefined): PlaceExtra[] =>
  (extras ?? []).filter((e): e is PlaceExtra => e?.type === 'place' && typeof e.name === 'string')
    .map((p) => ({ ...p, kind: placeKind(p.kind) }));

/** 48213 as "48K". */
export const compact = (n: number) => new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(n);

/** One line of the item page's Details panel. A link is shown only when `href` is http(s). */
export type FactRow = { label: string; value: string; href?: string; icon?: IconName };

const host = (url: string) => {
  try {
    return new URL(url).host.replace(/^www\./, '');
  } catch {
    return url;
  }
};

/** What the item page shows for an extra, in order. Every type gets a branch here. */
export function factRows(extra: Extra): FactRow[] {
  if (isDetail(extra)) return detailRows(extra);
  switch (extra.type) {
    case 'book': case 'model': case 'tool': return catalogRows(extra);
    case 'event': return eventRows(extra);
    case 'repo':
      return ([
        extra.stars != null && { label: 'Stars', value: compact(extra.stars), icon: 'star' },
        extra.forks != null && { label: 'Forks', value: compact(extra.forks), icon: 'fork' },
        extra.language && { label: 'Language', value: extra.language, icon: 'code' },
        extra.license && { label: 'License', value: extra.license, icon: 'scale' },
        // The date of the last push says more about a repository than its star count.
        extra.pushedAt && { label: 'Last push', value: `${savedAgo(extra.pushedAt)}${extra.archived ? ' · archived' : ''}`, icon: 'calendar' },
        // The numbers are from the day the repository was read, and are not refreshed.
        { label: 'Checked', value: savedAgo(extra.checkedAt) },
        extra.homepage && { label: 'Website', value: host(extra.homepage), href: extra.homepage, icon: 'globe' },
      ] satisfies (FactRow | false | '' | null)[]).filter((r) => !!r);
    default:
      return []; // recipes and places have their own sections; a type stored by newer code shows nothing
  }
}

/** The short facts worth a place on the Telegram card, for all of an item's extras together. */
export function badges(extras: Extra[] | null | undefined): string[] {
  const list = extras ?? [];
  const repo = repoOf(list);
  const recipe = recipeOf(list);
  const places = placesOf(list).length;
  const checklist = checklistOf(list);
  return [
    repo?.stars != null && `★ ${compact(repo.stars)}`,
    recipe && `${recipe.ingredients.length} ingredients`,
    places && `📍 ${places === 1 ? '1 place' : `${places} places`}`,
    ...(extras ?? []).flatMap(e => e.type === 'event' ? [e.start.slice(0, 10)] : e.type === 'book' ? ['Book'] : e.type === 'model' ? ['HF model'] : []),
    (extras ?? []).some(e => e.type === 'tool') && 'Featured tools',
    checklist && `✓ ${checklist.items.length} items`,
    ...[...new Set(list.flatMap(e => {
      if (isDetail(e)) return [detailHeadings[e.type]];
      if (e.type === 'howto' || e.type === 'workout' || e.type === 'deal' || e.type === 'itinerary')
        return [sourceHeadings[e.type]];
      return [];
    }))].slice(0, 2),
  ].filter((b): b is string => !!b);
}
