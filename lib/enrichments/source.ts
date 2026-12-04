import { z } from 'zod';
import { plain } from '../extras.ts';
import { detail, type DetailExtra } from './details.ts';

const names = z.array(z.string());
const datedText = z.object({ text: z.string(), expiry: z.string().nullable(), evidence: z.string().nullable() });
const attribution = z.object({ text: z.string(), attribution: z.string().nullable() });
const safeList = <T extends z.ZodType>(shape: T) => z.array(shape).catch([]);
export const sourceShape = z.object({
  howto: z.object({ steps: names, tools: names, materials: names }).nullable().catch(null),
  workout: z.object({ exercises: names, equipment: names }).nullable().catch(null),
  deal: datedText.extend({ code: z.string().nullable() }).nullable().catch(null),
  itinerary: safeList(z.object({ day: z.string(), stops: names })),
  quotes: safeList(attribution),
  prompts: safeList(z.string()),
  snippets: safeList(z.string()),
  claims: safeList(attribution),
  drink: z.object({ name: z.string(), maker: z.string().nullable(), style: z.string().nullable(), region: z.string().nullable() }).nullable().catch(null),
  ticker: z.object({ name: z.string(), symbol: z.string(), exchange: z.string().nullable() }).nullable().catch(null),
}).nullable().catch(null);

export const sourceInstructions = [
  'The "sourceDetails" object is optional. Return null if none of these apply. Use only the original item content, ignoring the reader note, profile, and related notes.',
  'Use verbatim source text for every value except the ISO expiry date. Return empty lists or null when a detail is unclear. Keep at most six entries per list except tutorial steps and workout exercises, which can include the whole sequence.',
  '"howto": only a practical tutorial for doing a specific thing other than cooking or exercise. Give the steps in order plus the stated tools and materials.',
  '"workout": only a demonstrated or prescribed exercise routine. Give each exercise as a source line with any sets, reps or time that line supplies, plus named equipment.',
  '"deal": an actual offer with a named discount or a code. Give one exact source phrase with the offer, the exact code if any, and an expiry only if a full date (including year) is stated. Include the exact date as evidence.',
  '"itinerary": only a travel plan explicitly laid out by day. Use the day labels and named stops as written, in order.',
  '"quotes": memorable direct quotes clearly spoken or quoted in the item, with the named speaker when given. "claims": up to three exact sentences with numerical claims and the named source cited by the item, if any.',
  '"prompts": exact prompts the item explicitly gives to paste into an AI tool. "snippets": exact commands, code or configuration that a tutorial explicitly gives to copy. Preserve line breaks and indentation. Never generate a prompt or command yourself.',
  '"drink": only when one specific named wine, beer or coffee is a main subject; give its named producer, style and region if stated.',
  '"ticker": only a named company with an explicitly printed stock ticker, qualified with an exchange or a $ prefix. Copy the name, symbol and exchange as written. Do not include market commentary, prices or advice.',
].join('\n');

export const sourceHeadings = {
  howto: 'How-to', workout: 'Workout', deal: 'Deal', itinerary: 'Itinerary',
  quotes: 'Quotes', prompts: 'AI prompts', snippets: 'Code snippets', claims: 'Claims',
} as const;

type GuideType = 'howto' | 'workout';
export type GuideExtra = {
  type: GuideType; name: string | null; steps: string[]; tools: string[]; materials: string[]; checkedAt: string;
};
export type DealExtra = { type: 'deal'; offer: string; code: string | null; expiry: string | null; checkedAt: string };
export type ItineraryExtra = { type: 'itinerary'; days: { day: string; stops: string[] }[]; checkedAt: string };
type Excerpt = { text: string; attribution: string | null };
export type ExcerptExtra = { type: 'quotes' | 'prompts' | 'snippets' | 'claims'; entries: Excerpt[]; checkedAt: string };
export type SourceExtra = GuideExtra | DealExtra | ItineraryExtra | ExcerptExtra;

function unique(values: (string | null)[], cap: number): string[] {
  return [...new Set(values.filter((v): v is string => !!v))].slice(0, cap);
}
export function guide(type: GuideType, name: unknown, steps: unknown[], parts: { tools: unknown[]; materials: unknown[] }): GuideExtra | null {
  const clean = (list: unknown[], max: number, count: number) => unique(list.slice(0, 80).map(v => plain(v, max)), count);
  const items = clean(steps, 600, 40);
  return items.length >= (type === 'howto' ? 2 : 1) ? {
    type, name: plain(name, 200), steps: items, tools: clean(parts.tools, 140, 12),
    materials: clean(parts.materials, 140, 20), checkedAt: new Date().toISOString(),
  } : null;
}

const normalized = (value: string) => value.normalize('NFC').replace(/\s+/gu, ' ').trim();
const months = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];

export function confirmedExpiry(iso: string | null, evidence: string | null): string | null {
  if (!iso || !evidence || !/^\d{4}-\d\d-\d\d$/.test(iso)) return null;
  const date = new Date(iso + 'T12:00:00Z');
  if (!Number.isFinite(date.valueOf()) || !date.toISOString().startsWith(iso)) return null;
  const year = date.getUTCFullYear(), day = date.getUTCDate();
  const name = months[date.getUTCMonth()];
  const month = '(?:' + name + '|' + name.slice(0, 3) + '\\.?)';
  const dayPattern = '0?' + day + '(?:st|nd|rd|th)?';
  const exactDate = new RegExp('(?:^|[^\\d])(?:' + iso + '|' + month + ' ' + dayPattern + ',? ' + year +
    '|' + dayPattern + ' ' + month + ',? ' + year + ')(?:$|[^\\d])', 'i');
  return exactDate.test(evidence) ? iso : null;
}

export function dealReminder(deal: DealExtra): string | null {
  if (!deal.expiry) return null;
  const day = new Date(deal.expiry + 'T12:00:00Z');
  day.setUTCDate(day.getUTCDate() - 1);
  return day.toISOString().slice(0, 10);
}

export function sourceExtras(raw: z.infer<typeof sourceShape>, content: string): (SourceExtra | DetailExtra)[] {
  if (!raw || !content) return [];
  const source = normalized(content);
  const checkedAt = new Date().toISOString();
  const extras: (SourceExtra | DetailExtra)[] = [];
  function exact(value: string | null | undefined, max: number, mode: 'phrase' | 'copy' | 'code' = 'phrase'): string | null {
    const candidate = value?.trim();
    if (!candidate || candidate.length > max || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(candidate)) return null;
    const escape = (str: string) => str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (mode === 'code') {
      // Keep the original first line's indentation and reject partial lines.
      const code = escape(candidate.replace(/\r\n/g, '\n'));
      return new RegExp('(?:^|\\n)([ \\t]*' + code + ')[ \\t]*(?:$|\\n)')
        .exec(content.replace(/\r\n/g, '\n'))?.[1] ?? null;
    }
    if (mode === 'copy') {
      // Preserve the original spaces and newlines while requiring whole words at the edges.
      const match = candidate.split(/\s+/u).map(escape).join('\\s+');
      return new RegExp('(?<![\\p{L}\\p{N}_])' + match + '(?![\\p{L}\\p{N}_])', 'u').exec(content)?.[0] ?? null;
    }
    const phrase = normalized(candidate);
    return new RegExp('(?<![\\p{L}\\p{N}_])' + escape(phrase) + '(?![\\p{L}\\p{N}_])', 'u').test(source) ? phrase : null;
  }
  function nearby(a: string, b: string | null): boolean {
    if (!b) return false;
    const at = source.indexOf(normalized(a));
    return at >= 0 && source.slice(Math.max(0, at - 230), at + a.length + 230).includes(b);
  }
  const strings = (list: string[], max = 140) => unique(list.slice(0, 40).map(s => exact(s, max)), 40);
  const push = (extra: SourceExtra | DetailExtra | null) => { if (extra) extras.push(extra); };

  if (raw.howto) push(guide('howto', null, strings(raw.howto.steps, 600), { tools: strings(raw.howto.tools), materials: strings(raw.howto.materials) }));
  if (raw.workout) push(guide('workout', null, strings(raw.workout.exercises, 600), { tools: strings(raw.workout.equipment), materials: [] }));

  const offer = exact(raw.deal?.text, 500);
  const suppliedCode = exact(raw.deal?.code, 50);
  const code = suppliedCode && /^[\p{L}\p{N}_-]{2,50}$/u.test(suppliedCode) ? suppliedCode : null;
  if (offer && (code || /\d\s*[%$€£]|[$€£]\s*\d|\bdiscount\b|\bfree\b/i.test(offer))) {
    const dateText = exact(raw.deal?.evidence, 180);
    const evidence = nearby(offer, dateText) ? dateText : null;
    push({ type: 'deal', offer, code, expiry: confirmedExpiry(raw.deal?.expiry ?? null, evidence), checkedAt });
  }

  const days = raw.itinerary.slice(0, 14).flatMap(d => {
    const day = exact(d.day, 100);
    const stops = strings(d.stops).slice(0, 10);
    return day && stops.length ? [{ day, stops }] : [];
  });
  if (days.length && new Set(days.map(d => d.day)).size === days.length) push({ type: 'itinerary', days, checkedAt });

  for (const type of ['quotes', 'claims', 'prompts', 'snippets'] as const) {
    const copy = type === 'prompts' || type === 'snippets';
    const entries: Excerpt[] = [];
    for (const entry of raw[type].slice(0, 6)) {
      const found = exact(typeof entry === 'string' ? entry : entry.text, copy ? 2600 : 600, type === 'snippets' ? 'code' : copy ? 'copy' : 'phrase');
      if (!found || (type === 'claims' && !/\p{N}/u.test(found)) || entries.some(e => e.text === found)) continue;
      const attribution = typeof entry === 'string' ? null : exact(entry.attribution, 140);
      entries.push({ text: found, attribution: nearby(found, attribution) ? attribution : null });
    }
    if (entries.length) push({ type, entries, checkedAt });
  }

  if (raw.drink) {
    const { name, maker, style, region } = raw.drink;
    const facts = [exact(maker, 160), exact(style, 160), exact(region, 160)];
    if (facts.some(Boolean)) push(detail('drink', exact(name, 200), [['Maker', facts[0]], ['Style', facts[1]], ['Region', facts[2]]]));
  }
  if (raw.ticker) {
    const symbol = raw.ticker.symbol.replace(/^\$/, '');
    const exchange = exact(raw.ticker.exchange, 40);
    const qualified = exact('$' + symbol, 25) || (exchange && exact(exchange + ': ' + symbol, 75)) || (exchange && exact(exchange + ':' + symbol, 75));
    if (qualified && /^[A-Z][A-Z0-9.\-]{0,11}$/.test(symbol))
      push(detail('ticker', exact(raw.ticker.name, 160), [['Symbol', symbol], ['Exchange', exchange]]));
  }
  return extras;
}

/** The owner can change a gift recipient by editing the note. It is never stored in shared facts. */
export function giftRecipient(note: string | null | undefined): string | null {
  return plain(note?.match(giftLine)?.[1], 80);
}

const giftLine = /^[ \t]*gift for[ \t]+([^\n\r]{1,80})[ \t]*$/im;
/** The explicit gift instruction is only for the owner-facing label. */
export function noteWithoutGift(note: string | null | undefined): string | null {
  return note?.split(/\r?\n/).filter(line => !giftLine.test(line)).join('\n').trim() || null;
}
