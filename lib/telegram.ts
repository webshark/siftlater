import { sql } from './db.ts';
import { OWNER_ID } from './auth.ts';
import { imageType } from './image.ts';

/**
 * The bot token, checked for shape. A token stored with quotes or a stray newline makes Telegram
 * answer a bare "Not Found", which says nothing useful; this names the real problem instead.
 */
function botToken(): string {
  const token = process.env.TELEGRAM_BOT_TOKEN ?? '';
  if (!/^\d{6,}:[A-Za-z0-9_-]{30,}$/.test(token))
    throw new Error(`TELEGRAM_BOT_TOKEN is missing or malformed (length ${token.length}, starts with a digit: ${/^\d/.test(token)})`);
  return token;
}

/** The bot's own Telegram user id: the number in front of its token. */
export const botId = () => Number(botToken().split(':')[0]);

/** Calls the Telegram Bot API. Errors never include the token. */
export async function tg(method: string, body: Record<string, unknown>): Promise<any> {
  const res = await fetch(`https://api.telegram.org/bot${botToken()}/${method}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20_000),
  });
  const data = await res.json().catch(() => null);
  if (!data?.ok) throw new Error(`Telegram ${method} failed: ${data?.description ?? res.status}`);
  return data.result;
}

export const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Model-written text can carry a planted link; Telegram would make it clickable. Neutralize it. */
// ponytail: a bare domain with no path or port ("next.js", "evil.com") is left alone, or ordinary titles would be mangled.
// ponytail: two patterns below are quadratic on one long run of letters and dots. Telegram never shows more than
// 4000 characters (send() cuts there), so cutting first keeps the worst case near 25 ms without changing a message.
// Anchoring them at the start of a run would be linear but lets "a..evil.com/x" through, so it is not done.
export const noLinks = (s: string) =>
  s
    .slice(0, 4000)
    .replace(/(?:https?:\/\/|www\.)\S+/giu, '[link]')
    .replace(/[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)*\.\p{L}{2,}(?::\d{1,5})?(?:[/?#]\S*|(?<=:\d{1,5}))/giu, '[link]')
    .replace(/\b\d{1,3}(?:\.\d{1,3}){3}(?::\d{1,5})?(?:[/?#]\S*)?/g, '[link]')
    .replace(/[\p{L}\p{N}._%+-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)*\.\p{L}{2,}/giu, '[email]')
    // Telegram also makes "@name" open a profile and "/word" send that command to the bot when tapped, so a planted
    // "/disconnect" would be one tap away. Look-alike characters keep the text readable without the link.
    .replace(/(^|[^\p{L}\p{N}_])@(?=[A-Za-z0-9_])/gu, '$1\uff20')
    .replace(/(^|[^\p{L}\p{N}_/<>])\/(?=[A-Za-z0-9_])/gu, '$1\u2215');

/** Escaped for Telegram HTML with links neutralized: the one way outside text goes into a message. */
export const safe = (s: string) => esc(noLinks(s));

const toPlain = (html: string) =>
  html.replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

export function siteUrl(): string {
  const host = process.env.SITE_URL || (process.env.VERCEL_ENV === 'preview' && process.env.VERCEL_URL) || process.env.VERCEL_PROJECT_PRODUCTION_URL || 'localhost:3000';
  return host.startsWith('http') ? host.replace(/\/$/, '') : `https://${host}`;
}

export type Button = { text: string; url: string } | { text: string; callback_data: string };
export type Keyboard = Button[][];

// Telegram refuses buttons that point at localhost, so local runs drop those.
const usable = (k?: Keyboard) =>
  k?.map((row) => row.filter((b) => !('url' in b) || !b.url.includes('localhost'))).filter((row) => row.length);

export async function send(chatId: number, html: string, keyboard?: Keyboard) {
  const rows = usable(keyboard);
  const base = {
    chat_id: chatId,
    link_preview_options: { is_disabled: true },
    ...(rows?.length ? { reply_markup: { inline_keyboard: rows } } : {}),
  };
  // Never cut HTML mid-tag: that makes Telegram reject the whole message.
  if (html.length <= 4000) {
    try {
      return await tg('sendMessage', { ...base, text: html, parse_mode: 'HTML' });
    } catch (e) {
      if (!/parse entities|can't parse/i.test(String((e as Error).message))) throw e;
    }
  }
  // Too long, or Telegram could not parse it: deliver it as plain text rather than not at all.
  return tg('sendMessage', { ...base, text: toPlain(html).slice(0, 4000) });
}

/**
 * Turns an earlier bot message (the "sifting" note) into the final one. If that message cannot be
 * edited (deleted, too old, or no message to edit), the text is sent as a new message instead.
 */
export async function update(chatId: number, messageId: number | undefined, html: string, keyboard?: Keyboard) {
  if (messageId) {
    const rows = usable(keyboard);
    const base = { chat_id: chatId, message_id: messageId, link_preview_options: { is_disabled: true }, ...(rows?.length ? { reply_markup: { inline_keyboard: rows } } : {}) };
    try {
      return await tg('editMessageText', { ...base, text: html, parse_mode: 'HTML' });
    } catch (e) {
      if (/parse entities|can't parse/i.test(String((e as Error).message)))
        return tg('editMessageText', { ...base, text: toPlain(html).slice(0, 4000) }).catch(() => send(chatId, html, keyboard));
    }
  }
  return send(chatId, html, keyboard);
}

/** Replaces the buttons under a message the bot sent. */
export const setKeyboard = (chatId: number, messageId: number, keyboard: Keyboard) =>
  tg('editMessageReplyMarkup', { chat_id: chatId, message_id: messageId, reply_markup: { inline_keyboard: usable(keyboard) ?? [] } });

/** Stops the spinner on a tapped button, with an optional short notice. */
export const answerTap = (id: string, text?: string) => tg('answerCallbackQuery', { callback_query_id: id, ...(text ? { text } : {}) });

/** Sends an MP3 as a playable audio message. JSON cannot carry a file, so this one is multipart. */
export async function sendAudio(chatId: number, mp3: Uint8Array, title: string) {
  const form = new FormData();
  form.set('chat_id', String(chatId));
  form.set('title', title.slice(0, 64));
  form.set('performer', 'SiftLater');
  form.set('audio', new Blob([mp3 as BlobPart], { type: 'audio/mpeg' }), 'sift.mp3');
  const res = await fetch(`https://api.telegram.org/bot${botToken()}/sendAudio`, { method: 'POST', body: form, signal: AbortSignal.timeout(60_000) });
  const data = await res.json().catch(() => null);
  if (!data?.ok) throw new Error(`Telegram sendAudio failed: ${data?.description ?? res.status}`);
}

/** A code that can link a chat: long and random-looking, or it is refused. */
export const isLinkCode = (code: string | null | undefined): code is string => /^[A-Za-z0-9_-]{24,64}$/.test(code ?? '');

/** The code a "Connect" button carries back. Telegram allows 64 bytes of button data; our codes are 32 characters. */
export const linkTap = (data: string): string | null => data.match(/^link:([A-Za-z0-9_-]{24,59})$/)?.[1] ?? null;

/** The self-hosted owner's setup code (TELEGRAM_LINK_CODE), for the first link. Null unless it is a proper code. */
export function linkCode(): string | null {
  const code = process.env.TELEGRAM_LINK_CODE ?? '';
  return isLinkCode(code) ? code : null;
}

/**
 * The link that ties the bot to this user's SiftLater, with their own code. Null once their chat is linked.
 * The owner of a self-hosted SiftLater uses TELEGRAM_LINK_CODE until they hold a code of their own (after a
 * disconnect); other users always have their own.
 */
export async function connectLink(user: { id: number; chat_id: number | null }): Promise<string | null> {
  if (user.chat_id) return null;
  const bot = process.env.TELEGRAM_BOT_USERNAME;
  const [row] = await sql`select tg_link_code from users where id = ${user.id}`;
  const code = isLinkCode(row?.tg_link_code) ? row.tg_link_code : user.id === OWNER_ID ? linkCode() : null;
  return bot && code ? `https://t.me/${bot}?start=${code}` : null;
}

const NOT_AN_IMAGE = 'I can read JPEG, PNG, WebP and GIF images. Send it as a photo instead of a file.';

/** Downloads an image the user sent. Capped at 5 MB; only formats browsers and models both read. */
export async function downloadFile(fileId: string, declaredMime?: string): Promise<{ data: Buffer; mime: string }> {
  const file = await tg('getFile', { file_id: fileId });
  if (file.file_size > 5_000_000) throw new Error('That image is larger than 5 MB');
  // A quick no for a file that does not even claim to be a picture; the real check is on its bytes, below.
  if (declaredMime && !/^image\/(jpeg|png|webp|gif)$/.test(declaredMime)) throw new Error(NOT_AN_IMAGE);
  const res = await fetch(`https://api.telegram.org/file/bot${botToken()}/${file.file_path}`, {
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw new Error('Could not download the image from Telegram');
  const data = Buffer.from(await res.arrayBuffer());
  if (data.length > 5_000_000) throw new Error('That image is larger than 5 MB');
  const mime = imageType(data);
  if (!mime) throw new Error(NOT_AN_IMAGE);
  return { data, mime };
}
