// Who a request, a chat or a scheduled run is for. A self-hosted SiftLater has one user (id 1, made by the
// migration); the hosted version has many. Every query about items, notes and settings is scoped to one.
import { randomBytes } from 'node:crypto';
import { sql } from './db.ts';
import { isLang } from './i18n/index.ts';

export type User = {
  id: number;
  email: string | null;
  name: string | null;
  avatar_url: string | null;
  status: 'active' | 'invited' | 'waitlist' | 'disabled';
  is_admin: boolean;
  /** The Telegram chat the bot talks to, once linked. */
  chat_id: number | null;
  wa_chat_id: string | null;
  wa_instance: string | null;
  // Preferences. Empty means the SIFT_... setting of this deployment.
  timezone: string | null;
  digest_day: string | null;
  expire_days: number | null;
  daily_pick: boolean | null;
  /** Videos with no subtitles: 'auto' watches them, 'ask' waits for a tap. */
  transcribe: 'ask' | 'auto' | null;
  /** The site's language (lib/i18n), empty for SIFT_LANGUAGE. */
  language: string | null;
  plan: string;
  /** When this user last signed out, in milliseconds; cookies issued up to then are refused. */
  sessions_after: number | null;
};

/** The preferences part of a user, which lib/config.ts and lib/when.ts read. */
export type Prefs = Partial<Pick<User, 'timezone' | 'digest_day' | 'expire_days' | 'daily_pick' | 'transcribe' | 'language'>>;

const cols = `id, email, name, avatar_url, status, is_admin, tg_chat_id as chat_id, wa_chat_id, wa_instance, timezone, digest_day, expire_days, daily_pick, transcribe, language, plan, sessions_after`;

const asUser = (r: Record<string, any>): User =>
  ({ ...r, id: Number(r.id), chat_id: r.chat_id == null ? null : Number(r.chat_id), sessions_after: r.sessions_after == null ? null : Number(r.sessions_after) }) as User;

/** Any user, whatever their status. Callers decide what a disabled or waiting user may do. */
export async function getUser(id: number): Promise<User | null> {
  if (!Number.isSafeInteger(id) || id <= 0) return null;
  const rows = await sql`select ${sql.unsafe(cols)} from users where id = ${id}`;
  return rows[0] ? asUser(rows[0]) : null;
}

/** The active user a Telegram chat is linked to. */
export async function userByChat(chatId: number): Promise<User | null> {
  const rows = await sql`select ${sql.unsafe(cols)} from users where tg_chat_id = ${chatId} and status = 'active'`;
  return rows[0] ? asUser(rows[0]) : null;
}

/** The active user a "/start <code>" link was made for. */
export async function userByLinkCode(code: string): Promise<User | null> {
  const rows = await sql`select ${sql.unsafe(cols)} from users where tg_link_code = ${code} and status = 'active'`;
  return rows[0] ? asUser(rows[0]) : null;
}

/** Maintenance also runs for active users without a working chat. */
export async function activeUsers(): Promise<User[]> {
  return (await sql`select ${sql.unsafe(cols)} from users where status = 'active' order by id`).map(asUser);
}

/** Whether a chat belongs to any account, turned off or not. */
export async function chatTaken(chatId: number): Promise<boolean> {
  return (await sql`select 1 from users where tg_chat_id = ${chatId}`).length > 0;
}

/**
 * Links a chat that belongs to no account to the active user whose code this is, spending the code, in one
 * statement: two chats tapping one code link at most one, and a chat that got linked meanwhile is not moved
 * (the unique chat id refuses it). Returns the user, or null when nothing was linked.
 */
export async function linkByCode(code: string, chatId: number): Promise<number | null> {
  try {
    const [r] = await sql`update users set tg_chat_id = ${chatId}, tg_link_code = null
                          where tg_link_code = ${code} and status = 'active'
                            and not exists (select 1 from users where tg_chat_id = ${chatId}) returning id`;
    return r ? Number(r.id) : null;
  } catch (e) {
    if (/unique|duplicate/i.test((e as Error)?.message ?? '')) return null;
    throw e;
  }
}

/**
 * Ties a Telegram chat to a user. A chat belongs to one user at a time, so linking it again (a second
 * account) moves it. The link code is used up.
 */
export async function linkChat(userId: number, chatId: number): Promise<void> {
  await sql`update users set tg_chat_id = null where tg_chat_id = ${chatId} and id <> ${userId}`;
  await sql`update users set tg_chat_id = ${chatId}, tg_link_code = null where id = ${userId}`;
}

/**
 * Unlinks a user's Telegram chat; with `chatId`, only when that is the chat linked. Saved items stay. The user
 * gets a new code of their own, so Settings can offer Connect again. For the self-hosted owner that code also
 * retires TELEGRAM_LINK_CODE (ownerFor in lib/bot.ts): the chat just unlinked may still hold it.
 * ponytail: work that already picked this chat (a save in progress, from the chat or the site, or a morning
 * run or digest under way) can still write to it for a few minutes. To close that, check the link again
 * before each Telegram send, as checkRecipient in lib/chat.ts does for WhatsApp.
 */
export async function disconnectTelegram(userId: number, chatId?: number): Promise<boolean> {
  const code = randomBytes(24).toString('base64url'); // 32 characters, so it fits in the bot's Connect button
  const rows = await sql`update users set tg_chat_id = null, tg_link_code = ${code} where id = ${userId} and tg_chat_id is not null
                           and (${chatId ?? null}::bigint is null or tg_chat_id = ${chatId ?? null}) returning id`;
  return rows.length > 0;
}

/** Whether a user holds a link code of their own (from the hosted sign-in, or from disconnecting). */
export async function hasLinkCode(userId: number): Promise<boolean> {
  return (await sql`select 1 from users where id = ${userId} and tg_link_code is not null`).length > 0;
}

/**
 * Signs a user out everywhere: every cookie issued up to now stops working. The time is the app's own clock,
 * the one that stamps cookies, so a cookie made by signing in again a moment later is not caught by it.
 */
export async function endSessions(userId: number, now = Date.now()): Promise<void> {
  await sql`update users set sessions_after = ${now} where id = ${userId}`;
}


/**
 * A user's schedule from the Settings form. Each field is the user's choice or empty for the deployment's
 * default; anything else (a zone this runtime does not know, a made-up day) is refused, so a bad value can
 * never reach the morning run.
 */
export function parsePrefs(form: FormData, days: readonly string[]): Prefs {
  const pick = (name: string) => String(form.get(name) ?? '').trim();
  const zone = pick('timezone');
  const day = pick('digest_day').toLowerCase();
  const daily = pick('daily_pick');
  const expire = pick('expire_days');
  const transcribe = pick('transcribe');
  const language = pick('language');
  if (zone && !Intl.supportedValuesOf('timeZone').includes(zone) && zone !== 'UTC') throw new Error('Unknown time zone');
  if (day && day !== 'off' && !days.includes(day)) throw new Error('Unknown day');
  if (daily && daily !== 'on' && daily !== 'off') throw new Error('Bad morning pick');
  if (expire && !/^\d{1,3}$/.test(expire)) throw new Error('Bad number of days');
  if (transcribe && transcribe !== 'ask' && transcribe !== 'auto') throw new Error('Bad video choice');
  if (language && !isLang(language)) throw new Error('Unknown language');
  return {
    timezone: zone || null,
    digest_day: day || null,
    daily_pick: daily ? daily === 'on' : null,
    expire_days: expire ? Math.min(Number(expire), 365) : null,
    transcribe: transcribe ? (transcribe as 'ask' | 'auto') : null,
    language: language || null,
  };
}

export async function setPrefs(userId: number, p: Prefs): Promise<void> {
  await sql`update users set timezone = ${p.timezone ?? null}, digest_day = ${p.digest_day ?? null},
              daily_pick = ${p.daily_pick ?? null}, expire_days = ${p.expire_days ?? null},
              transcribe = ${p.transcribe ?? null}, language = ${p.language ?? null} where id = ${userId}`;
}

export async function whatsAppUser(instance: string, chat: string): Promise<User | null> {
  const [r] = await sql`select ${sql.unsafe(cols)} from users where wa_instance = ${instance} and wa_chat_id = ${chat} and status = 'active'`;
  return r ? asUser(r) : null;
}
