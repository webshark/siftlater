// Every optional feature and provider choice, read from the environment in one place.
// Only Telegram, a database and an AI model are required; everything else has a default and can be
// turned off. Values are read on each call, so tests can change them and a redeploy picks them up.

import type { Prefs } from './users.ts';
import { isLang, type Lang } from './i18n/index.ts';

export type AiProvider = 'gateway' | 'openai' | 'anthropic' | 'openrouter' | 'ollama';
export type TranscribeMode = 'off' | 'ask' | 'auto';
export type TranscriptProvider = 'treg' | 'scrapecreators';

const PROVIDERS: AiProvider[] = ['gateway', 'openai', 'anthropic', 'openrouter', 'ollama'];
export const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

/** A setting without the quotes `vercel env pull` wraps values in. */
const env = (name: string) => (process.env[name] ?? '').trim().replace(/^["']|["']$/g, '').trim();
const OFF_WORDS = ['off', 'false', '0', 'no', 'none', 'disabled'];
const on = (name: string, fallback = true) => {
  const v = env(name).toLowerCase();
  return v ? !OFF_WORDS.includes(v) : fallback;
};

/** The main model for summaries, answers and the work profile. */
export function aiProvider(): AiProvider {
  const p = env('SIFT_AI').toLowerCase() as AiProvider;
  return PROVIDERS.includes(p) ? p : 'gateway';
}

// A sensible model per provider when SIFT_MODEL is not set.
const DEFAULT_MODEL: Record<AiProvider, string> = {
  gateway: 'openai/gpt-6-luna',
  openai: 'gpt-6-luna',
  anthropic: 'claude-haiku-5-5', // Anthropic's own ids use hyphens; the gateway's use a dot
  openrouter: 'openai/gpt-6-luna',
  ollama: 'qwen3:8b',
};
// Where the source lives, linked from the footers. The license (AGPL) asks anyone running a changed copy for
// others to offer its source, so point this at your own fork if you change the code.
export const SOURCE_URL = 'https://github.com/webshark/siftlater';

export const aiModel = () => env('SIFT_MODEL') || DEFAULT_MODEL[aiProvider()];

// Which provider can do what. Anthropic has no embeddings or voices; only OpenAI and the gateway have voices.
export const CAN_EMBED: Record<AiProvider, boolean> = { gateway: true, openai: true, anthropic: false, openrouter: true, ollama: true };
export const CAN_SPEAK: Record<AiProvider, boolean> = { gateway: true, openai: true, anthropic: false, openrouter: false, ollama: false };

const DEFAULT_EMBED: Record<AiProvider, string> = {
  gateway: 'alibaba/qwen3-embedding-0.6b',
  openai: 'text-embedding-3-small',
  anthropic: '',
  openrouter: 'openai/text-embedding-3-small',
  ollama: 'nomic-embed-text',
};
const DEFAULT_SPEECH: Record<AiProvider, string> = { gateway: 'openai/tts-1', openai: 'tts-1', anthropic: '', openrouter: '', ollama: '' };

/** A provider for one job: its own setting, else the main provider when that can do the job, else none. */
function jobProvider(setting: string, can: Record<AiProvider, boolean>): AiProvider | null {
  const own = env(setting).toLowerCase() as AiProvider;
  if (PROVIDERS.includes(own)) return can[own] ? own : null;
  return can[aiProvider()] ? aiProvider() : null;
}

/** Search by meaning: which provider and model make the vectors, or null when it is off or nothing can. */
export function embedSetup(): { provider: AiProvider; model: string; key: string } | null {
  if (!on('SIFT_SEARCH_MEANING')) return null;
  const provider = jobProvider('SIFT_EMBED_AI', CAN_EMBED);
  if (!provider) return null;
  const model = env('SIFT_EMBED_MODEL') || DEFAULT_EMBED[provider];
  // The key is stored with every vector, so vectors from different models are never compared.
  return model ? { provider, model, key: `${provider}:${model}` } : null;
}

/** Listen in Telegram (a paid voice). The site's Listen button uses the device's own voice and is always there. */
export function speechSetup(): { provider: AiProvider; model: string } | null {
  if (!on('SIFT_LISTEN')) return null;
  const provider = jobProvider('SIFT_SPEECH_AI', CAN_SPEAK);
  if (!provider) return null;
  const model = env('SIFT_SPEECH_MODEL') || DEFAULT_SPEECH[provider];
  return model ? { provider, model } : null;
}

/**
 * Video transcripts: off, ask before paying to watch or listen to a video with no subtitles, or always (the
 * default). A user's own choice (ask or auto) wins, but cannot turn on what this deployment has off.
 */
/**
 * How many link reads (saves and Retries) each user may have in a calendar month on their own clock, or null
 * for no limit. Admins have none. A save over the limit is kept as a failed item with nothing paid for, to retry next month.
 */
export function monthlySaves(): number | null {
  const n = Number(env('SIFT_MONTHLY_SAVES'));
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

export function transcribeMode(p: Prefs = {}): TranscribeMode {
  if (!transcriptProvider()) return 'off';
  const m = env('SIFT_TRANSCRIBE').toLowerCase() as TranscribeMode;
  const base = ['off', 'ask', 'auto'].includes(m) ? m : 'auto';
  return base !== 'off' && (p.transcribe === 'ask' || p.transcribe === 'auto') ? p.transcribe : base;
}

/** Where transcripts come from: the chosen service when its key is set, else whichever key is set. */
export function transcriptProvider(): TranscriptProvider | null {
  const keys: Record<TranscriptProvider, string> = { treg: env('TREG_TOKEN'), scrapecreators: env('SCRAPECREATORS_API_KEY') };
  const chosen = env('SIFT_TRANSCRIPT_PROVIDER').toLowerCase() as TranscriptProvider;
  if (Object.hasOwn(keys, chosen)) return keys[chosen] ? chosen : null;
  return keys.treg ? 'treg' : keys.scrapecreators ? 'scrapecreators' : null;
}

// The settings below are also a user's own preferences: the user's value wins, the SIFT_... setting is the default.

/** Days an unopened item waits before it is archived (after a last-call warning). 0 turns expiry off. */
export function expireDays(p: Prefs = {}): number {
  const n = Number(p.expire_days ?? (env('SIFT_EXPIRE_DAYS') || 21));
  if (!Number.isInteger(n) || n < 0) return 21; // not a number of days: the default
  return Math.min(n, 365); // "very long" stays long instead of snapping back to three weeks
}

/** The site's language: the user's choice, else SIFT_LANGUAGE, else English. */
export function language(p: Prefs = {}): Lang {
  const v = p.language ?? env('SIFT_LANGUAGE').toLowerCase();
  return isLang(v) ? v : 'en';
}

export const dailyPick = (p: Prefs = {}) => p.daily_pick ?? on('SIFT_DAILY_PICK');
export const sharing = () => on('SIFT_SHARING');

/** Where a shared page invites its visitors to try SiftLater, or null for no invitation. Web addresses only. */
export const shareInvite = () => (/^https?:\/\//i.test(env('SIFT_SHARE_INVITE')) ? env('SIFT_SHARE_INVITE') : null);

/** Item pages from the data cache. Off where scheduled jobs run in their own process (scripts/scheduler.mjs). */
export const pageCache = () => on('SIFT_PAGE_CACHE');

/** The weekday of the digest, 0 = Sunday, or null when it is off. */
export function digestDay(p: Prefs = {}): number | null {
  const v = (p.digest_day ?? env('SIFT_DIGEST_DAY')).trim().toLowerCase();
  if (!v) return 0;
  if (OFF_WORDS.includes(v)) return null;
  const i = DAYS.indexOf(v);
  return i >= 0 ? i : 0;
}
/** The bot's @name, for display. */
export const botUsername = () => env('TELEGRAM_BOT_USERNAME');
/** A Google Maps Platform key with the Places API (New): place links open the exact place, not a search. */
export const placesKey = () => env('GOOGLE_MAPS_API_KEY');

export const tmdbToken = () => env('TMDB_READ_ACCESS_TOKEN');
export const scholarKey = () => env('SEMANTIC_SCHOLAR_API_KEY');
export const watchRegion = () => /^[A-Z]{2}$/.test(env('SIFT_WATCH_REGION').toUpperCase())
  ? env('SIFT_WATCH_REGION').toUpperCase() : 'US';

export const dayName = (d: number) => DAYS[d][0].toUpperCase() + DAYS[d].slice(1);

/**
 * The similarity floor for search by meaning. Embedding models score on different scales, so the default
 * depends on the model: measured on a few test queries, qwen3 puts related items at 0.40 to 0.58 and
 * unrelated ones under 0.27, nomic-embed-text at 0.60 to 0.75 and under 0.50, and OpenAI's text-embedding-3
 * at 0.24 to 0.67 and under 0.17. Other models start from 0.35 and may need SIFT_SEARCH_CUTOFF set by hand.
 */
export function searchCutoff(): number {
  const n = Number(env('SIFT_SEARCH_CUTOFF'));
  if (Number.isFinite(n) && n > 0 && n < 1) return n;
  const model = embedSetup()?.model ?? '';
  if (/nomic-embed/i.test(model)) return 0.55;
  if (/text-embedding-3/i.test(model)) return 0.2; // OpenAI: related 0.24 to 0.67, unrelated under 0.17
  return 0.35;
}

function greenOrigin(key: string): string | null {
  try {
    const url = new URL(env(key));
    if (url.protocol === 'https:' && !url.username && !url.password && !url.port && url.pathname === '/' &&
        !url.search && !url.hash && /^(?:[a-z0-9-]+\.)*(?:greenapi\.com|green-api\.com)$/.test(url.hostname))
      return url.origin;
  } catch { /* Optional when WhatsApp is off. */ }
  return null;
}

/** Whether a production build on Vercel creates and updates the tables itself (scripts/migrate.mjs --on-build). */
export const migrateOnBuild = () => env('SIFT_MIGRATE_ON_BUILD') === 'on';

export const WEBHOOK_SECRET_MIN = 24;
export function whatsAppSetup() {
  const api = greenOrigin('GREEN_API_URL');
  const media = greenOrigin('GREEN_API_MEDIA_URL');
  const instance = env('GREEN_API_INSTANCE');
  const token = env('GREEN_API_TOKEN');
  const secret = env('GREEN_API_WEBHOOK_TOKEN');
  // The secret is all that stands between the public webhook address and a forged message.
  if (!api || !/^\d+$/.test(instance) || !/^[a-zA-Z0-9_-]+$/.test(token) || secret.length < WEBHOOK_SECRET_MIN) return null;
  return { api, media, instance, token, secret };
}
/** True when WhatsApp is off only because its webhook secret is too short, so Settings can say so. */
export const whatsAppSecretShort = () => { const n = env('GREEN_API_WEBHOOK_TOKEN').length; return n > 0 && n < WEBHOOK_SECRET_MIN; };

export const whatsAppNumber = () => /^\+?[1-9]\d{6,14}$/.test(env('WHATSAPP_NUMBER')) ? env('WHATSAPP_NUMBER').replace(/^\+/, '') : '';
export const whatsAppOwnerCode = () => env('WHATSAPP_LINK_CODE');
/** Whether this SiftLater has any chat app to receive links: a Telegram bot or a WhatsApp instance. */
export const chatSetup = () => Boolean(env('TELEGRAM_BOT_TOKEN')) || Boolean(whatsAppSetup());

export const preferredChat = () => env('SIFT_CHANNEL') === 'whatsapp' ? 'whatsapp' : 'telegram';

export const whatsAppOwnerOnly = () => env('SIFT_WHATSAPP_ACCESS') === 'owner';
export const whatsAppSchedules = () => env('SIFT_WHATSAPP_SCHEDULES') !== 'off';

/** Read-only MCP connections are explicitly enabled per installation. */
export const mcpRequested = () => env('SIFT_MCP').toLowerCase() === 'on';
