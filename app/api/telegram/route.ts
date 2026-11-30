import { after } from 'next/server';
import { sql } from '@/lib/db.ts';
import { OWNER_ID, safeEqual } from '@/lib/auth.ts';
import { handleMessage, handleTap } from '@/lib/bot.ts';
import { botId, isLinkCode, linkCode, send, siteUrl } from '@/lib/telegram.ts';
import { getUser, linkChat, userByChat, userByLinkCode, type User } from '@/lib/users.ts';

export const maxDuration = 300;

const ok = () => new Response('ok');

/** Who a "/start <code>" is for: a user's own code, or on a self-hosted SiftLater its owner's TELEGRAM_LINK_CODE. */
async function claimant(code: string): Promise<User | null> {
  if (!isLinkCode(code)) return null;
  const own = await userByLinkCode(code);
  if (own) return own;
  const expected = linkCode(); // null unless the configured code is long and random-looking
  if (!expected || !safeEqual(code, expected)) return null;
  const owner = await getUser(OWNER_ID);
  // The owner's code works once: after that their chat is linked and it claims nothing.
  return owner?.status === 'active' && !owner.chat_id ? owner : null;
}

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
    const user = typeof chat === 'number' && tap.from?.id === chat ? await userByChat(chat) : null;
    if (user) after(() => handleTap(user, tap));
    return ok();
  }

  const chatId: number = msg.chat.id;
  const user = await userByChat(chatId);

  if (!user) {
    // Not linked yet: only "/start <code>" from a link shown inside SiftLater claims a chat, and only a private one.
    const code = String(msg.text ?? '').match(/^\/start\s+(\S+)$/)?.[1] ?? '';
    const who = msg.chat.type === 'private' && code ? await claimant(code) : null;
    if (who) {
      await linkChat(who.id, chatId);
      after(() => send(chatId, 'Connected. Send me any link and I will save it to SiftLater.', [[{ text: 'Open SiftLater', url: siteUrl() }]]));
    }
    // Anyone can find a bot by name. Messages from other chats are dropped without a reply.
    return ok();
  }

  // Answer Telegram right away, then do the slow work.
  after(() => handleMessage(user, msg));
  return ok();
}
