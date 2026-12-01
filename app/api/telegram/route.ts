import { after } from 'next/server';
import { sql } from '@/lib/db.ts';
import { safeEqual } from '@/lib/auth.ts';
import { confirmLink, handleMessage, handleTap, startLink } from '@/lib/bot.ts';
import { botId, isLinkCode } from '@/lib/telegram.ts';
import { userByChat } from '@/lib/users.ts';
import { forUser } from '@/lib/usage.ts';

export const maxDuration = 300;

const ok = () => new Response('ok');

export async function POST(request: Request) {
  // Telegram sends this header on every call; it proves the request came from our bot's webhook.
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
  const given = request.headers.get('x-telegram-bot-api-secret-token') ?? '';
  if (!secret || !safeEqual(given, secret)) return new Response('Unauthorized', { status: 401 });

  const update = await request.json().catch(() => null);
  const msg = update?.message;
  const tap = update?.callback_query;
  if ((!msg?.chat?.id && !tap?.id) || typeof update.update_id !== 'number') return ok();

  // Telegram re-sends an update when we answer slowly. Handle each one once.
  const fresh = await sql`insert into tg_seen (bot_id, update_id) values (${botId()}, ${update.update_id}) on conflict do nothing returning update_id`;
  if (!fresh.length) return ok();

  if (tap) {
    // A button under one of the bot's messages. Only a linked user's taps, in their own private chat, count.
    const chat = tap.message?.chat?.id;
    const own = typeof chat === 'number' && tap.from?.id === chat; // a private chat, tapped by the person in it
    if (own && String(tap.data ?? '').startsWith('link:')) {
      after(() => confirmLink(chat, tap)); // the one tap that counts before a chat is linked
      return ok();
    }
    const user = own ? await userByChat(chat) : null;
    if (user) after(() => forUser(user.id, () => handleTap(user, tap)));
    return ok();
  }

  const chatId: number = msg.chat.id;
  const user = await userByChat(chatId);

  if (!user) {
    // Not linked yet: only "/start <code>" from a link shown inside SiftLater claims a chat, and only a private one.
    const code = String(msg.text ?? '').match(/^\/start\s+(\S+)$/)?.[1] ?? '';
    if (msg.chat.type === 'private' && isLinkCode(code)) after(() => startLink(chatId, code));
    // Anyone can find a bot by name. Messages from other chats are dropped without a reply.
    return ok();
  }

  // Answer Telegram right away, then do the slow work. Paid calls it makes are charged to this user.
  after(() => forUser(user.id, () => handleMessage(user, msg)));
  return ok();
}
