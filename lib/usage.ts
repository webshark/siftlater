// What paid calls cost: every model call and transcript adds one row to `spend`, so the bill can be read by day.
import { AsyncLocalStorage } from 'node:async_hooks';
import { sql } from './db.ts';
import { localDate } from './when.ts';
import { language } from './config.ts';
import type { Prefs } from './users.ts';
import type { Lang } from './i18n/index.ts';

// Whose work is running, so a call deep inside a save is charged to its user without passing the id down, and the
// bot answers in that user's language (say() in lib/i18n/bot.ts).
const payer = new AsyncLocalStorage<{ uid: number; lang: Lang }>();

/** Runs `fn` with the paid calls it makes charged to `user`, and the bot's words in their language. */
export const forUser = <T>(user: Prefs & { id: number }, fn: () => Promise<T>): Promise<T> =>
  payer.run({ uid: user.id, lang: language(user) }, fn);

/** The user whose work is running, if any. */
export const workUser = (): number | undefined => payer.getStore()?.uid;

/** The language of the user whose work is running, if any. */
export const workLanguage = (): Lang | undefined => payer.getStore()?.lang;

/** A dollar amount a provider reported (a number, or a string like "0.00012"), or null when it gave none. */
export function dollars(v: unknown): number | null {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) && n >= 0 ? n : null;
}

/** The cost the Vercel AI Gateway reports in a call's provider metadata. Other providers report none. */
export const gatewayCost = (meta: unknown) => dollars((meta as { gateway?: { cost?: unknown } } | undefined)?.gateway?.cost);

/** What a call used: tokens in and out, or characters read aloud. */
export type Use = { input?: number; output?: number; chars?: number };
type Price = { input?: unknown; output?: unknown; speech_input_character_cost?: unknown };

/** A call's cost at a model's per-token (or per-character) list price, or null when the price is unknown. */
export function costAt(price: Price | undefined, use: Use): number | null {
  if (!price) return null;
  const rate = (v: unknown) => dollars(v) ?? 0;
  const usd = use.chars != null
    ? use.chars * rate(price.speech_input_character_cost ?? price.input)
    : (use.input ?? 0) * rate(price.input) + (use.output ?? 0) * rate(price.output);
  return Math.round(usd * 1e10) / 1e10; // floating-point noise off; the table keeps six decimals
}

/**
 * The model's name in the AI Gateway's price list, which also covers the providers' own APIs (the gateway
 * charges their list prices). Null for Ollama, which runs on your own machine and costs nothing per call.
 */
export function priceId(provider: string, model: string): string | null {
  if (provider === 'ollama') return null;
  return (provider === 'openai' || provider === 'anthropic' ? `${provider}/${model}` : model).toLowerCase().replace(/\./g, '-');
}

// ponytail: list prices from the gateway's public model list, fetched at most once a day per server. Cached
// input tokens and the dearer rates past 272k tokens are ignored, so an estimate can run a little high.
let prices: { at: number; list: Promise<Map<string, Price>> } | null = null;

function priceList(): Promise<Map<string, Price>> {
  if (!prices || Date.now() - prices.at > 86_400_000) {
    const list = fetch('https://ai-gateway.vercel.sh/v1/models', { signal: AbortSignal.timeout(10_000) })
      .then((r) => {
        if (!r.ok) throw new Error(`price list answered ${r.status}`);
        return r.json();
      })
      .then((d: any) => new Map<string, Price>((Array.isArray(d?.data) ? d.data : []).map((m: any) => [String(m.id).toLowerCase().replace(/\./g, '-'), m.pricing])));
    // A failed fetch is forgotten, so the next call tries again.
    list.catch(() => { prices = null; });
    prices = { at: Date.now(), list };
  }
  return prices.list;
}

/** What a call cost: the amount the gateway reported, else an estimate from the model's list price. Never throws. */
export async function priced(meta: unknown, provider: string, model: string, use: Use): Promise<number | null> {
  const reported = gatewayCost(meta);
  if (reported != null) return reported;
  const id = priceId(provider, model);
  if (!id) return 0;
  try {
    return costAt((await priceList()).get(id), use);
  } catch {
    return null;
  }
}

/**
 * Records one paid call. Only numbers and the model name are kept, never the content or the provider's metadata.
 * Never throws: a bill that could not be written must not fail a save.
 */
export async function spent(kind: string, cost: number | null, model?: string | null, tokens?: number | null): Promise<void> {
  try {
    await sql`insert into spend (user_id, kind, model, tokens, cost)
              values (${payer.getStore()?.uid ?? null}, ${kind}, ${model ?? null}, ${Number.isFinite(tokens) ? tokens : null}, ${cost})`;
  } catch (e) {
    console.error('spend not recorded:', (e as Error)?.message);
  }
}

// ponytail: the monthly count lives in `settings` as "reads:YYYY-MM", one row per user and month; old rows stay.
const readsKey = (tz: string, now: Date) => `reads:${localDate(now, tz).slice(0, 7)}`;

/**
 * Takes one of `uid`'s `limit` link reads for this calendar month on clock `tz`, or returns false when none are
 * left. Atomic, and it only goes up: deleting items gives nothing back, and a Retry is a read, since each costs.
 */
export async function takeRead(uid: number, tz: string, limit: number, now = new Date()): Promise<boolean> {
  const rows = await sql`insert into settings (user_id, key, value) values (${uid}, ${readsKey(tz, now)}, '1')
    on conflict (user_id, key) do update set value = (settings.value::int + 1)::text where settings.value::int < ${limit}
    returning value`;
  return rows.length > 0;
}

/** How many link reads `uid` has used this calendar month on clock `tz`. */
export async function readsThisMonth(uid: number, tz: string, now = new Date()): Promise<number> {
  const [r] = await sql`select value from settings where user_id = ${uid} and key = ${readsKey(tz, now)}`;
  return r ? Number(r.value) : 0;
}
