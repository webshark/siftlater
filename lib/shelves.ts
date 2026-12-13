// Sorts saved items onto shelves by what their Enrichments say they are. Pure: the page gives it the items and today.
import type { Item } from './items.ts';
import type { ChecklistExtra, PlaceExtra, RecipeExtra, RepoExtra } from './extras.ts';
import type { BookExtra, ModelExtra, ToolExtra } from './enrichments/catalog.ts';
import { isDetail, type DetailExtra } from './enrichments/details.ts';
import type { EventExtra } from './enrichments/event.ts';
import type { DealExtra, ExcerptExtra, GuideExtra, ItineraryExtra } from './enrichments/source.ts';

export type Dated = { item: Item; at: string; end?: string | null; what: 'Event' | 'Deal ends' | 'Apply by'; name: string };
/** Kinds of thing on the Toolbox shelf. */
export type ToolKind = 'repo' | 'tool' | 'model' | 'package' | 'app';
export type Shelves = {
  comingUp: Dated[];
  cookbook: { item: Item; recipe: RecipeExtra }[];
  /** Books, and research papers and courses, which come as Details. */
  reading: { item: Item; book?: BookExtra; detail?: DetailExtra }[];
  media: { item: Item; detail: DetailExtra }[];
  places: { area: string; places: { item: Item; place: PlaceExtra }[] }[];
  trips: { item: Item; itinerary: ItineraryExtra }[];
  /** Things to try: repositories, tools, AI models, packages and apps. */
  toolbox: { item: Item; kind: ToolKind; name: string; image?: string }[];
  /** Things to follow: how-tos, workouts and checklists, with how many steps each has. */
  guides: { item: Item; kind: 'howto' | 'workout' | 'checklist'; name: string | null; steps: number }[];
  /** Text to copy: one entry per item, with how many AI prompts and code snippets it has. */
  copy: { item: Item; prompts: number; snippets: number }[];
};

const day = (v: string | null | undefined) => (v && /^\d{4}-\d\d-\d\d/.test(v) ? v.slice(0, 10) : null);

/** Every shelf, from items newest first. `today` is "YYYY-MM-DD" on the reader's calendar; past dates are left off Coming up. */
export function shelves(items: Item[], today: string): Shelves {
  const s: Shelves = { comingUp: [], cookbook: [], reading: [], media: [], places: [], trips: [], toolbox: [], guides: [], copy: [] };
  const areas = new Map<string, { item: Item; place: PlaceExtra }[]>();
  const seenPlaces = new Set<string>();
  for (const item of items) {
    for (const e of item.extras ?? []) {
      if (!e) continue;
      const title = item.title ?? item.url ?? 'Saved item';
      if (e.type === 'event') {
        const ev = e as EventExtra;
        const last = day(ev.end) ?? day(ev.start);
        if (last && last >= today) s.comingUp.push({ item, at: ev.start, end: ev.end, what: 'Event', name: ev.name });
      } else if (e.type === 'deal') {
        const deal = e as DealExtra;
        const end = day(deal.expiry);
        if (end && end >= today) s.comingUp.push({ item, at: end, what: 'Deal ends', name: deal.offer });
      } else if (e.type === 'recipe') {
        s.cookbook.push({ item, recipe: e as RecipeExtra });
      } else if (e.type === 'book') {
        s.reading.push({ item, book: e as BookExtra });
      } else if (e.type === 'place') {
        const place = e as PlaceExtra;
        const key = `${place.name}|${place.area ?? ''}`.toLowerCase();
        if (seenPlaces.has(key)) continue;
        seenPlaces.add(key);
        const area = place.area ?? 'Other places';
        areas.set(area, [...(areas.get(area) ?? []), { item, place }]);
      } else if (e.type === 'itinerary') {
        s.trips.push({ item, itinerary: e as ItineraryExtra });
      } else if (e.type === 'repo' || e.type === 'tool' || e.type === 'model') {
        s.toolbox.push({ item, kind: e.type, name: (e as RepoExtra | ToolExtra | ModelExtra).name });
      } else if (e.type === 'howto' || e.type === 'workout') {
        const g = e as GuideExtra;
        s.guides.push({ item, kind: e.type, name: g.name, steps: g.steps.length });
      } else if (e.type === 'checklist') {
        s.guides.push({ item, kind: 'checklist', name: null, steps: (e as ChecklistExtra).items.length });
      } else if (e.type === 'prompts' || e.type === 'snippets') {
        let entry = s.copy.find((c) => c.item === item);
        if (!entry) s.copy.push((entry = { item, prompts: 0, snippets: 0 }));
        entry[e.type] += (e as ExcerptExtra).entries.length;
      } else if (isDetail(e)) {
        if (e.type === 'job') {
          const by = day(e.facts.find((f) => f.label === 'Apply by')?.value);
          if (by && by >= today) s.comingUp.push({ item, at: by, what: 'Apply by', name: e.name || title });
        } else if (e.type === 'movie' || e.type === 'music' || e.type === 'podcast' || e.type === 'game') {
          s.media.push({ item, detail: e });
        } else if (e.type === 'paper' || e.type === 'course') {
          s.reading.push({ item, detail: e });
        } else if (e.type === 'package' || e.type === 'app') {
          s.toolbox.push({ item, kind: e.type, name: e.name || title, image: e.image });
        }
      }
    }
  }
  s.comingUp.sort((a, b) => a.at.localeCompare(b.at));
  // Areas with the most places first; the catch-all last.
  s.places = [...areas]
    .map(([area, places]) => ({ area, places }))
    .sort((a, b) => Number(a.area === 'Other places') - Number(b.area === 'Other places') || b.places.length - a.places.length || a.area.localeCompare(b.area));
  return s;
}
