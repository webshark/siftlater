// An incoming save always answers in its initiating chat, even when the saved item predates that link.
import { randomBytes } from 'node:crypto';
import * as telegram from './telegram.ts';
import { preferredChat, whatsAppSchedules, whatsAppSetup } from './config.ts';
import { userByChat, whatsAppUser, type User } from './users.ts';
import { workUser } from './usage.ts';
import { waEffect } from './wa-events.ts';
import { confirmCard, recordCard, type WAChat, type WaCard } from './wa-storage.ts';
import { trustedUrl, waAudio, waReact, waSend, waText } from './whatsapp.ts';

export type Chat = number | WAChat;
export function notificationChat(user: User): Chat | null {
  const instance = whatsAppSetup()?.instance;
  if (instance && user.wa_instance === instance && user.wa_chat_id && (!user.chat_id || preferredChat() === 'whatsapp'))
    return { uid: user.id, instance, chat: user.wa_chat_id };
  return user.chat_id;
}

export function scheduledChat(user: User): Chat | null {
  return whatsAppSchedules() ? notificationChat(user) : user.chat_id;
}

// A summary or audio generation can take minutes. Check the current recipient again before delivery.
async function checkRecipient(chat: WAChat) {
  if (chat.instance !== whatsAppSetup()?.instance || (await whatsAppUser(chat.instance, chat.chat))?.id !== chat.uid)
    throw new Error('The WhatsApp chat is no longer connected to this account.');
}

// The same for Telegram, whose chat can be unlinked too. A Telegram chat id names no user, so the user is the
// one this work runs for (forUser). Outside forUser nothing is checked: a Connect prompt goes to a chat that
// is not linked yet. So anything that carries a user's content to Telegram is sent from here, inside forUser.
async function checkTelegram(chat: number) {
  const uid = workUser();
  if (uid && (await userByChat(chat))?.id !== uid) throw new Error('The Telegram chat is no longer connected to this account.');
}

export async function send(chat: Chat, html: string, keyboard?: telegram.Keyboard, card?: WaCard) {
  if (typeof chat === 'number') {
    await checkTelegram(chat);
    return telegram.send(chat, html, keyboard);
  }
  await checkRecipient(chat);
  const links =
    keyboard
      ?.flat()
      .flatMap((b) => ('url' in b ? [trustedUrl(b.url, telegram.siteUrl())] : []))
      .filter(Boolean) ?? [];
  const body = [waText(html).slice(0, 3600), ...new Set(links)].filter(Boolean).join('\n');
  if (!card) {
    await waSend(chat.chat, body);
    return;
  }
  await waEffect(chat, `send ${card.kind} ${card.id}`, async () => {
    const nonce = randomBytes(16).toString('hex');
    await recordCard(chat, 'pending:' + nonce, { ...card, nonce });
    const id = await waSend(chat.chat, body, card.actions, nonce);
    await confirmCard(chat, nonce, id);
  });
}

export async function update(chat: Chat, msg: number | undefined, html: string, keyboard?: telegram.Keyboard, card?: WaCard) {
  if (typeof chat !== 'number') return send(chat, html, keyboard, card);
  await checkTelegram(chat);
  return telegram.update(chat, msg, html, keyboard);
}

// Not checked: it goes out the moment a message arrives from the linked chat, and says nothing about an item.
export async function acknowledge(chat: Chat, text: string): Promise<number | undefined> {
  if (typeof chat === 'number')
    return telegram.send(chat, text).then(
      (m) => m?.message_id,
      () => undefined,
    );
  if (chat.incoming) await waReact(chat.chat, chat.incoming, '👀').catch(() => {});
}

export async function sendAudio(chat: Chat, mp3: Uint8Array, title: string) {
  if (typeof chat === 'number') {
    await checkTelegram(chat);
    return telegram.sendAudio(chat, mp3, title);
  }
  await checkRecipient(chat);
  await waAudio(chat.chat, mp3);
}

/**
 * WhatsApp allows three buttons, and the first must stay "keep" (`scheduleNonce` reads it). A card for
 * something just saved offers its summary; one that already shows the summary offers Drop instead.
 */
export const itemCard = (id: number, fresh = false): WaCard => ({ kind: 'item', id, actions: ['keep', 'later', fresh ? 'summary' : 'drop'] });
