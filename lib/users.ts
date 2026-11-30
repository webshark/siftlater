// Who a request, a chat or a scheduled run is for. A self-hosted SiftLater has one user (id 1, made by the
// migration); the hosted version has many. Every query about items, notes and settings is scoped to one.
import { sql } from './db.ts';

export type User = {
  id: number;
  email: string | null;
  name: string | null;
  avatar_url: string | null;
  status: 'active' | 'invited' | 'waitlist' | 'disabled';
  is_admin: boolean;
  /** The Telegram chat the bot talks to, once linked. */
  chat_id: number | null;
  // Preferences. Empty means the SIFT_... setting of this deployment.
  timezone: string | null;
  digest_day: string | null;
  expire_days: number | null;
  daily_pick: boolean | null;
  plan: string;
  /** When this user last signed out, in milliseconds; cookies issued up to then are refused. */
  sessions_after: number | null;
};

/** The preferences part of a user, which lib/config.ts and lib/when.ts read. */
export type Prefs = Partial<Pick<User, 'timezone' | 'digest_day' | 'expire_days' | 'daily_pick'>>;

const cols = `id, email, name, avatar_url, status, is_admin, tg_chat_id as chat_id, timezone, digest_day, expire_days, daily_pick, plan, sessions_after`;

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

/** Everyone the scheduled runs are for: active, with a chat to send to. */
export async function activeUsers(): Promise<User[]> {
  return (await sql`select ${sql.unsafe(cols)} from users where status = 'active' and tg_chat_id is not null order by id`).map(asUser);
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
 * Signs a user out everywhere: every cookie issued up to now stops working. The time is the app's own clock,
 * the one that stamps cookies, so a cookie made by signing in again a moment later is not caught by it.
 */
export async function endSessions(userId: number, now = Date.now()): Promise<void> {
  await sql`update users set sessions_after = ${now} where id = ${userId}`;
}
