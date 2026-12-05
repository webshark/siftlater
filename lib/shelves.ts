// Sorts saved items onto shelves by what their Enrichments say they are. Pure: the page gives it the items and today.
import type { Item } from './items.ts';
import type { PlaceExtra, RecipeExtra } from './extras.ts';
import type { BookExtra } from './enrichments/catalog.ts';
import { isDetail, type DetailExtra } from './enrichments/details.ts';
import type { EventExtra } from './enrichments/event.ts';
import type { DealExtra, ItineraryExtra } from './enrichments/source.ts';

export type Dated = { item: Item; at: string; end?: string | null; what: 'Event' | 'Deal ends' | 'Apply by'; name: string };
export type Shelves = {
  comingUp: Dated[];
  cookbook: { item: Item; recipe: RecipeExtra }[];
  reading: { item: Item; book: BookExtra }[];
  media: { item: Item; detail: DetailExtra }[];
  places: { area: string; places: { item: Item; place: PlaceExtra }[] }[];
  trips: { item: Item; itinerary: ItineraryExtra }[];
};

const day = (v: string | null | undefined) => (v && /^\d{4}-\d\d-\d\d/.test(v) ? v.slice(0, 10) : null);

/** Every shelf, from items newest first. `today` is "YYYY-MM-DD" on the reader's calendar; past dates are left off Coming up. */
export function shelves(items: Item[], today: string): Shelves {
  const s: Shelves = { comingUp: [], cookbook: [], reading: [], media: [], places: [], trips: [] };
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
      } else if (isDetail(e)) {
        if (e.type === 'job') {
          const by = day(e.facts.find((f) => f.label === 'Apply by')?.value);
          if (by && by >= today) s.comingUp.push({ item, at: by, what: 'Apply by', name: e.name || title });
        } else if (e.type === 'movie' || e.type === 'music' || e.type === 'podcast') {
          s.media.push({ item, detail: e });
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
