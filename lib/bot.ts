// What the bot does with a message from a linked user: save a link or image, answer a question, or send the
// digest. Everything is done for that user and their own items only.
import { answer, embedKey, embedQuery, speak } from './ai.ts';
import { canonicalUrl, classify, firstUrl } from './extract.ts';
import { addNote, claimLink, createItem, findByUrl, getItem, claimAudio, itemsForQuestion, nextWaiting, setShared, triage, unviewed, type Item, type Triage } from './items.ts';
import { processItem } from './process.ts';
import { answerTap, botId, downloadFile, esc, linkCode, linkTap, noLinks, safe, send as sendTelegram, setKeyboard, siteUrl, tg, type Keyboard } from './telegram.ts';
import { waEffect } from './wa-events.ts';
import { acknowledge, itemCard, send, sendAudio, update, type Chat } from './chat.ts';
import { OWNER_ID, safeEqual } from './auth.ts';
import { connects, counts } from './items.ts';
import { botUsername, sharing, speechSetup, whatsAppSetup, transcribeMode } from './config.ts';
import { labels } from './labels.ts';
import { badges } from './extras.ts';
import { laterDate, shortDate, timeZone, type LaterChoice } from './when.ts';
import { chatTaken, disconnectTelegram, getUser, hasLinkCode, linkByCode, linkChat, userByLinkCode, type User } from './users.ts';
import { botStrings, say, sayLanguage } from './i18n/bot.ts';
import { strings } from './i18n/index.ts';
import { language } from './config.ts';

// The instant reply while the real work runs; it is edited into the "Saved." card when done.
export const sifting = () => {
  const lines = say().sifting;
  return `🔍 <i>${lines[Math.floor(Math.random() * lines.length)]}</i>`;
};

/** Sends the sifting note and returns its id, or undefined if it could not be sent (the save goes on regardless). */
const ack = (chat: Chat) => acknowledge(chat, sifting());

// What is left of a message once the link is taken out, without the punctuation that hugged it.
const tidy = (s: string) =>
  s
    .replace(/\s+/g, ' ')
    .replace(/[(\[{]\s*[)\]}]/g, ' ') // brackets left empty by the removed link
    .replace(/\s[).,;:!?\]}]+(?=\s|$)/g, '')
    .replace(/\s*[(\[{]+\s*$/, '')
    .replace(/^[(.,;:]+\s+/, '')
    .replace(/\s+/g, ' ')
    .trim();

/**
 * The links in a message, and the owner's own words around them.
 * Telegram marks links itself (typed without "https://", or hidden behind text in a forwarded post),
 * so its markers are used first and a plain search of the text second.
 */
export function linksOf(msg: any): { urls: string[]; note: string } {
  const text: string = msg.text ?? msg.caption ?? '';
  // Skip mailto: and tg:// links; only web links can be saved.
  const marks: any[] = (msg.entities ?? msg.caption_entities ?? []).filter(
    (e: any) => e.type === 'url' || (e.type === 'text_link' && /^https?:\/\//i.test(e.url ?? '')),
  );
  const urls: string[] = [];
  let rest = text;
  if (marks.length) {
    // From the last link backwards, so cutting one out does not shift the positions of the others.
    for (const m of [...marks].sort((x, y) => y.offset - x.offset)) {
      if (m.type === 'text_link') {
        urls.unshift(m.url);
        continue;
      }
      const raw = text.slice(m.offset, m.offset + m.length);
      urls.unshift(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
      rest = `${rest.slice(0, m.offset)} ${rest.slice(m.offset + m.length)}`;
    }
  } else {
    for (let u = firstUrl(rest); u && urls.length < 20; u = firstUrl(rest)) {
      urls.push(u);
      rest = rest.replaceAll(u, ' ');
    }
  }
  // A forwarded post's text is someone else's writing, not the owner's note.
  const forwarded = Boolean(msg.forward_origin ?? msg.forward_from ?? msg.forward_from_chat);
  return { urls: [...new Set(urls)], note: forwarded ? '' : tidy(rest) };
}

/**
 * The links shared to the Save page. `url` comes from a browser (the bookmarklet, a Share menu) and is used as
 * it is, so an address with a quote or space in it is not cut short; `text` is an app's words around a link.
 */
export function sharedLinks(url: string, text: string): string[] {
  const exact = /^https?:\/\/\S+$/i.test(url.trim()) ? [url.trim()] : [];
  return [...new Set([...exact, ...linksOf({ text: exact.length ? text : `${url} ${text}` }).urls])].slice(0, MAX_LINKS);
}

/** The first link in a message, with the note. */
export function linkOf(msg: any): { url: string; note: string } | null {
  const { urls, note } = linksOf(msg);
  return urls.length ? { url: urls[0], note } : null;
}

/**
 * The item a bot message is about, read from its buttons ("Open in SiftLater" link, or a button's own data).
 * This is how a reply to a card finds its item without the bot keeping a list of what it sent.
 */
export function itemOfMessage(message: any, site = siteUrl()): number | null {
  for (const b of (message?.reply_markup?.inline_keyboard ?? []).flat()) {
    // Only links to this SiftLater count: a forwarded shop message may have its own ".../item/123" button.
    const link = typeof b?.url === 'string' && b.url.startsWith(`${site}/item/`) ? b.url.slice(site.length).match(/^\/item\/(\d{1,12})(?:$|[/?#])/) : null;
    const m = link ?? String(b?.callback_data ?? '').match(/^(?:t:[a-z]+|l:[a-z]+|later|back|listen|share|audio):(\d{1,12})(?::r)?$/);
    if (m) return Number(m[1]);
  }
  return null;
}

/** True for a message this bot wrote itself (not one forwarded to it or sent through another bot). */
const isOwnCard = (m: any) => Boolean(m) && m.from?.id === botId() && !m.forward_origin && !m.forward_from && !m.via_bot;

// ponytail: at most five links from one message, read side by side so they all fit in the function's time limit.
export const MAX_LINKS = 5;

/** Saves one link: recognizes a duplicate, answers at once, then reads and files it. Never throws. */
async function saveLink(uid: number, chatId: Chat, raw: string, note: string, seen: Set<string>): Promise<void> {
  let ackId: number | undefined;
  try {
    const url = await canonicalUrl(raw);
    if (seen.has(url)) return; // the same thing twice in one message
    seen.add(url);
    const save = async () => {
      const { id, claimed, title } = await claimLink(uid, { url, note, ...classify(new URL(url)), chatId: typeof chatId === 'number' ? chatId : undefined });
      if (!claimed) {
        await send(chatId, say().alreadySaved(safe(title ?? url)), [[{ text: say().open, url: `${siteUrl()}/item/${id}` }]],
          typeof chatId === 'number' ? undefined : itemCard(id, true));
        return;
      }
      ackId = await ack(chatId);
      await processItem(id, { notify: true, chat: chatId, ackId });
    };
    if (typeof chatId === 'number') await save();
    else await waEffect(chatId, 'save ' + url, save, async () => {
      const existing = await findByUrl(uid, url);
      if (!existing) return save(); // No item exists, so extraction could not have started.
      const item = await getItem(uid, existing.id);
      if (item?.status === 'ready') await sendCard(chatId, item, say().saved);
      else await waEffect(chatId, 'interrupted ' + url, () => send(chatId,
        say().interrupted,
        [[{ text: say().open, url: `${siteUrl()}/item/${existing.id}` }]]));
    });
  } catch (e) {
    const reason = e instanceof Error ? e.message.slice(0, 200) : 'unknown error';
    console.error('saveLink failed:', reason);
    await update(chatId, ackId, say().wentWrongWith(safe(raw.slice(0, 80)), safe(reason))).catch(() => {});
  }
}

// Linking a Telegram chat to a user.

/**
 * The self-hosted owner's TELEGRAM_LINK_CODE. It links straight away: only the owner holds it, and it works
 * once (after that their chat is linked and it claims nothing). Disconnecting does not bring it back: the
 * owner then holds a code of their own, and the chat that was unlinked, which may still know this one, has
 * to be asked like any other. Without TELEGRAM_BOT_USERNAME the site has no Connect link to show that code
 * in, so there this one keeps working, or the owner could never connect again.
 */
async function ownerFor(code: string): Promise<User | null> {
  const expected = linkCode(); // null unless the configured code is long and random-looking
  if (!expected || !safeEqual(code, expected)) return null;
  const owner = await getUser(OWNER_ID);
  return owner?.status === 'active' && !owner.chat_id && !(botUsername() && (await hasLinkCode(owner.id))) ? owner : null;
}

// A user's own code is a link that can be passed on, so it never links by itself: the chat is asked first,
// and told which account it would join. Otherwise anyone could send you their link and receive what you save.
// The whole address is shown, since a lookalike account would pass a masked one; inside <code> Telegram never
// makes it a link, so esc() is enough here (safe() would replace it with "[email]").
// The prompt is in the account's own language: it is that account's owner who pressed Connect.
async function askToLink(chatId: number, code: string, who: User) {
  const t = botStrings(language(who));
  const account = who.email ? t.theAccount(`<code>${esc(who.email)}</code>`) : t.thisSiftLater;
  await send(chatId, t.connectAsk(account), [
    [{ text: t.connect, callback_data: `link:${code}` }, { text: t.cancel, callback_data: 'link:no' }],
  ]);
}

/**
 * The answer to askToLink. A chat that already belongs to an account, even a turned-off one, stays where it is
 * (an old prompt must not move it), and the code is spent in the statement that links it (linkByCode).
 */
export async function confirmLink(chatId: number, tap: any) {
  // Before linking, the only hint of a language is the prompt's own account, which this tap may no longer name.
  let t = say();
  let text = t.linkFailed;
  let linked = false;
  try {
    const code = linkTap(String(tap.data));
    if (await chatTaken(chatId)) text = t.alreadyConnected;
    else if (!code) text = t.notConnected;
    else {
      const who = await linkByCode(code, chatId);
      linked = Boolean(who);
      const user = who ? await getUser(who).catch(() => null) : null;
      if (user) t = botStrings(language(user));
      text = linked ? t.connected : (await chatTaken(chatId)) ? t.alreadyConnected : t.linkExpired;
    }
  } catch (e) {
    console.error('linking a chat failed:', (e as Error)?.message);
  }
  await answerTap(tap.id).catch(() => {});
  await update(chatId, tap.message?.message_id, text, linked ? [[{ text: t.openApp, url: siteUrl() }]] : undefined).catch(() => {});
}

/** "/start <code>" from a chat that is not linked yet (the webhook checks that, and that the chat is private). */
export async function startLink(chatId: number, code: string): Promise<void> {
  const who = linkTap(`link:${code}`) ? await userByLinkCode(code) : null; // only codes that fit in the button
  if (who) return askToLink(chatId, code, who);
  const owner = await ownerFor(code);
  if (!owner) return; // anyone can find a bot by name: codes that claim nothing get no reply
  await linkChat(owner.id, chatId);
  const t = botStrings(language(owner));
  await send(chatId, t.connected, [[{ text: t.openApp, url: siteUrl() }]]);
}

export async function handleMessage(user: User, msg: any): Promise<void> {
  const text = String(msg.text ?? msg.caption ?? '').trim().replace(/^(\/\w+)@\w+/, '$1');
  // A typed message only: a picture captioned "/disconnect" is still a picture to save.
  if (msg.text && text.toLowerCase() === '/disconnect') {
    try {
      // Only the chat that is linked now unlinks; a message that arrives late from an older chat changes nothing.
      // The reply goes straight to Telegram: send() refuses a chat that is no longer the user's, as this one now is.
      if (await disconnectTelegram(user.id, msg.chat.id)) await sendTelegram(msg.chat.id, say().disconnected).catch(() => {});
    } catch (e) {
      console.error('Telegram disconnect failed:', (e as Error)?.message);
    }
    return;
  }
  const photo = msg.photo?.at(-1)?.file_id;
  const doc = msg.document?.mime_type?.startsWith('image/') ? msg.document : null;
  return handleChatMessage(user, msg.chat.id, {
    text, ...linksOf(msg), imageNote: text,
    // A file that is not a picture is not a note on the card it replies to, whatever its caption says.
    about: isOwnCard(msg.reply_to_message) && !(msg.document && !doc) ? itemOfMessage(msg.reply_to_message) : null,
    image: photo || doc ? () => downloadFile(photo ?? doc.file_id, doc?.mime_type) : undefined,
  });
}

export type ChatMessage = {
  text: string; urls: string[]; note: string; imageNote?: string; about?: number | null;
  image?: () => Promise<{ data: Buffer; mime: string }>;
};

export async function handleChatMessage(user: User, chatId: Chat, input: ChatMessage): Promise<void> {
  const uid = user.id;
  const t = say();
  const { text, urls, note, about } = input;
  let ackId: number | undefined; // the sifting note, if one was sent, so an error replaces it too
  try {
    if (text === '/start' || text.startsWith('/start ') || text === '/help') {
      await send(chatId, `${t.youAreConnected}\n\n${esc(t.help)}${typeof chatId === 'number' ? '' : `\n${t.helpWhatsApp}`}\n${t.helpDisconnect}`, [[{ text: t.openApp, url: siteUrl() }]]);
      return;
    }
    if (text === '/listen' && typeof chatId !== 'number') {
      if (!speechSetup() || !whatsAppSetup()?.media) return void (await send(chatId, t.audioUnavailable));
      return void (await listen(uid, chatId, 'digest'));
    }
    if (text === '/digest') return void (await sendDigest(uid, chatId));
    if (text === '/next') return void (await sendNext(uid, chatId));

    // Links win over an attached picture: forwarded posts are usually "picture + link", and the link is the point.
    if (urls.length && !(about && typeof chatId !== 'number' && !input.image)) {
      const seen = new Set<string>();
      await Promise.all(urls.slice(0, MAX_LINKS).map((u) => saveLink(uid, chatId, u, note, seen)));
      if (urls.length > MAX_LINKS)
        await send(chatId, t.tooManyLinks(urls.length, MAX_LINKS));
      return;
    }

    // Words written as a reply to one of the bot's cards become that item's note.
    if (about && text && !input.image) {
      const receipt = typeof chatId !== 'number' && chatId.incoming
        ? { instance: chatId.instance, chat: chatId.chat, key: 'note:' + chatId.incoming } : undefined;
      const noted = await addNote(uid, about, text, receipt);
      const open: Keyboard = [[{ text: t.open, url: `${siteUrl()}/item/${about}` }]];
      if (!noted && receipt) {
        // Nothing comes back for a repeated delivery as well as for a missing item. Only the second gets an answer, once.
        if (typeof chatId !== 'number' && !(await getItem(uid, about)))
          await waEffect(chatId, 'note gone', () => send(chatId, t.itemGone));
        return;
      }
      if (!noted) await send(chatId, t.itemGone);
      else if (!noted.added) await send(chatId, t.noteFull(safe(noted.title ?? t.untitled)), open);
      else await send(chatId, t.noteAdded(safe(noted.title ?? t.untitled)), open);
      return;
    }

    if (input.image) {
      ackId = await ack(chatId);
      const file = await input.image();
      const id = await createItem(uid, { image: file.data, imageMime: file.mime, note: input.imageNote ?? input.note, kind: 'image', source: t.imageSource, chatId: typeof chatId === 'number' ? chatId : undefined });
      return await processItem(id, { notify: true, chat: chatId, ackId });
    }

    if (text) {
      if (typeof chatId === 'number') await tg('sendChatAction', { chat_id: chatId, action: 'typing' }).catch(() => {});
      const pool = await itemsForQuestion(uid, text, embedKey() ? await embedQuery(text).catch(() => null) : null);
      const a = await answer(text, pool);
      const byId = new Map(pool.map((i) => [i.id, i]));
      const refs = a.itemIds
        .map((id) => `• <a href="${siteUrl()}/item/${id}">${esc(noLinks(byId.get(id)!.title ?? t.untitled).slice(0, 120))}</a>`)
        .join('\n');
      await send(chatId, `${esc(noLinks(a.answer))}${refs ? `\n\n${refs}` : ''}`,
        typeof chatId === 'number' ? undefined : a.itemIds.map(id => [{ text: t.openItem, url: `${siteUrl()}/item/${id}` } ]));
      return;
    }

    await send(chatId, t.cannotDo);
  } catch (e) {
    const reason = e instanceof Error ? e.message.slice(0, 200) : 'unknown error';
    console.error('handleMessage failed:', reason);
    await update(chatId, ackId, t.wentWrong(safe(reason))).catch(() => {});
  }
}

type DigestItem = { id: number; title: string | null; topic: string | null };

/** The digest text, built line by line so it always fits in one Telegram message with its tags intact. */
export function buildDigest(items: DigestItem[], site: string, total = items.length, t = say()): string {
  const head = `<b>${t.week}</b>\n${t.unopened(total)}\n`;
  const lines: string[] = [];
  let length = head.length;
  let shown = 0;
  let topic: string | null | undefined;
  for (const i of items) {
    const add: string[] = [];
    if (i.topic !== topic) add.push(`\n<b>${safe(i.topic ?? t.unsorted)}</b>`);
    add.push(`• <a href="${site}/item/${i.id}">${esc(noLinks(i.title ?? t.untitled).slice(0, 120))}</a>`);
    const size = add.join('\n').length + 1;
    if (shown >= 25 || length + size > 3600) break;
    lines.push(...add);
    topic = i.topic;
    length += size;
    shown++;
  }
  const more = total > shown ? `\n\n${t.andMore(total - shown)}` : '';
  return `${head}${lines.join('\n')}${more}`;
}

export async function sendDigest(uid: number, chatId: Chat): Promise<number> {
  const t = say();
  const items = await unviewed(uid);
  if (!items.length) {
    await send(chatId, `<b>${t.week}</b>\n${t.nothingWaiting}`);
    return 0;
  }
  await send(chatId, buildDigest(items, siteUrl(), (await counts(uid)).new, t) + (typeof chatId === 'number' ? '' : `\n${t.sendNext}`), [
    [{ text: t.goThrough, callback_data: 'next' }],
    ...(speechSetup() ? [[{ text: t.listenTop, callback_data: 'listen:digest' }]] : []),
    [{ text: t.openNew, url: siteUrl() }],
  ]);
  return items.length;
}

// ---- Cards: one item per message, with buttons to decide on it from the chat. ----

/**
 * What a tapped button carries (Telegram allows 64 bytes): "t:<action>:<id>" decides, "l:<choice>:<id>"
 * sets a snooze, "later:<id>" opens the snooze choices, "back:<id>" closes them, "listen:<id|digest>" reads aloud,
 * "next" sends the next waiting item. A trailing ":r" means the card is part of a go-through, so a
 * decision is followed by the next item.
 */
export type Tap =
  | { kind: 'triage'; action: Triage; id: number; run: boolean; later?: LaterChoice }
  | { kind: 'later'; id: number; run: boolean }
  | { kind: 'back'; id: number; run: boolean }
  | { kind: 'listen'; id: number | 'digest' }
  | { kind: 'audio'; id: number }
  | { kind: 'share'; id: number }
  | { kind: 'next' };

const ACTIONS: Triage[] = ['keep', 'done', 'drop'];
const LATER: LaterChoice[] = ['tomorrow', 'saturday', 'week'];

export function parseTap(data: string): Tap | null {
  const [head, a, b, c] = data.split(':');
  const id = (v?: string) => (v && /^\d{1,12}$/.test(v) ? Number(v) : null);
  if (head === 'next' && a === undefined) return { kind: 'next' };
  if (head === 'listen') return a === 'digest' ? { kind: 'listen', id: 'digest' } : id(a) ? { kind: 'listen', id: id(a)! } : null;
  if (head === 'audio' && id(a) && b === undefined) return { kind: 'audio', id: id(a)! };
  if (head === 'share' && id(a) && b === undefined) return { kind: 'share', id: id(a)! };
  if (head === 'later' && id(a)) return { kind: 'later', id: id(a)!, run: b === 'r' };
  if (head === 'back' && id(a)) return { kind: 'back', id: id(a)!, run: b === 'r' };
  if (head === 't' && ACTIONS.includes(a as Triage) && id(b)) return { kind: 'triage', action: a as Triage, id: id(b)!, run: c === 'r' };
  if (head === 'l' && LATER.includes(a as LaterChoice) && id(b)) return { kind: 'triage', action: 'later', later: a as LaterChoice, id: id(b)!, run: c === 'r' };
  return null;
}

export function cardButtons(id: number, run = false): Keyboard {
  const r = run ? ':r' : '';
  const t = say();
  return [
    [
      { text: t.favorite, callback_data: `t:keep:${id}${r}` },
      { text: t.later, callback_data: `later:${id}${r}` },
      { text: t.done, callback_data: `t:done:${id}${r}` },
      { text: t.drop, callback_data: `t:drop:${id}${r}` },
    ],
    [
      ...(speechSetup() ? [{ text: t.listen, callback_data: `listen:${id}` }] : []),
      ...(sharing() ? [{ text: t.share, callback_data: `share:${id}` }] : []),
      { text: speechSetup() || sharing() ? t.openShort : t.open, url: `${siteUrl()}/item/${id}` },
    ],
  ];
}

const laterButtons = (id: number, run: boolean): Keyboard => {
  const r = run ? ':r' : '';
  const t = say();
  return [
    LATER.map((c) => ({ text: t.laterChoice[c], callback_data: `l:${c}:${id}${r}` })),
    [{ text: t.back, callback_data: `back:${id}${r}` }],
  ];
};

/** The text of a card: what it is, why it matters, in a few lines. */
export function cardText(item: Item, heading?: string): string {
  const kinds = strings(sayLanguage()).kinds;
  const meta = [item.topic, kinds[item.kind] ?? item.kind, item.length, ...badges(item.extras)].filter(Boolean).join(' · ');
  return [
    heading && `<i>${esc(heading)}</i>`,
    `<b>${safe(item.title ?? say().untitled).slice(0, 260)}</b>`,
    meta && `<i>${safe(meta)}</i>`,
    item.summary && safe(item.summary.slice(0, 700)),
    item.score && labels(item.lang).matters(item.score),
  ]
    .filter(Boolean)
    .join('\n');
}

export const sendCard = (chatId: Chat, item: Item, heading?: string, run = false) =>
  send(chatId, cardText(item, heading), cardButtons(item.id, run), itemCard(item.id));

/** The next waiting item, most relevant first, as part of a go-through. */
export async function sendNext(uid: number, chatId: Chat) {
  const item = await nextWaiting(uid);
  if (!item) return send(chatId, say().allDone);
  return sendCard(chatId, item, undefined, true);
}

/** What to read aloud for one item. */
const spoken = (i: Item) =>
  [i.title ?? 'Untitled', i.summary, i.takeaways.length ? `Takeaways. ${i.takeaways.join('. ')}` : '', connects(i)].filter(Boolean).join('\n\n');

export async function listen(uid: number, chatId: Chat, which: number | 'digest') {
  if (which === 'digest') {
    const top = (await unviewed(uid)).sort((a, b) => (b.score ?? 0) - (a.score ?? 0)).slice(0, 5);
    if (!top.length) return send(chatId, say().nothingToRead);
    // Two words here: this string is read aloud, and "SiftLater" as one word can be mispronounced.
    const text = `Your top ${top.length} in Sift Later.\n\n${top.map((i, n) => `${n + 1}. ${i.title ?? 'Untitled'}. ${i.summary ?? ''}`).join('\n\n')}`;
    return sendAudio(chatId, await speak(text), say().topFive);
  }
  const item = await getItem(uid, which);
  if (!item?.summary) return send(chatId, say().noSummaryToRead);
  return sendAudio(chatId, await speak(spoken(item)), item.title ?? 'SiftLater item');
}

/**
 * A button under one of the bot's messages was tapped. The caller has checked that it was tapped by this
 * user, in this user's own chat; the item ids in the buttons are only ever looked up among their items.
 */
export async function handleTap(user: User, q: any): Promise<void> {
  const uid = user.id;
  const tz = timeZone(user.timezone);
  const chatId: number = q.message?.chat?.id;
  const messageId: number = q.message?.message_id;
  const tap = parseTap(String(q.data ?? ''));
  const t = say();
  if (!chatId || !tap) return void (await answerTap(q.id).catch(() => {}));
  try {
    if (tap.kind === 'next') {
      await answerTap(q.id);
      return void (await sendNext(uid, chatId));
    }
    if (tap.kind === 'listen') {
      // An old card can still carry the button after Listen was turned off.
      if (!speechSetup()) return void (await answerTap(q.id, t.listenOff));
      await answerTap(q.id, t.makingAudio);
      return void (await listen(uid, chatId, tap.id));
    }
    if (tap.kind === 'share') {
      if (!sharing()) return void (await answerTap(q.id, t.sharingOff));
      // Older screenshot summaries can include caption text. Review them on the private page first.
      if ((await getItem(uid, tap.id))?.has_image) {
        await answerTap(q.id);
        return void (await send(chatId, t.reviewShare, [[{ text: t.reviewButton, url: `${siteUrl()}/item/${tap.id}#share` }]]));
      }
      // A public link to the summary, sent on its own so it is easy to forward. Stop sharing on the item page in SiftLater.
      await setShared(uid, tap.id, true);
      const token = (await getItem(uid, tap.id))?.share_token;
      await answerTap(q.id, token ? t.linkReady : t.itemGone);
      if (token) await send(chatId, `${siteUrl()}/s/${token}`, [[{ text: t.stopSharing, url: `${siteUrl()}/item/${tap.id}` }]]);
      return;
    }
    if (tap.kind === 'audio') {
      // The user said yes to paying for the audio: read it, then turn this message into the "Saved." card.
      // Only for their own item, still waiting for its audio.
      if (transcribeMode(user) === 'off' || !(await claimAudio(uid, tap.id))) return void (await answerTap(q.id, t.notWaitingApproval));
      await answerTap(q.id, t.watching);
      await update(chatId, messageId, `🎬 <i>${t.watchingLong}</i>`);
      return void (await processItem(tap.id, { notify: true, chat: chatId, ackId: messageId, audio: true }));
    }
    if (tap.kind === 'later') {
      await answerTap(q.id);
      return void (await setKeyboard(chatId, messageId, laterButtons(tap.id, tap.run)));
    }
    if (tap.kind === 'back') {
      await answerTap(q.id);
      return void (await setKeyboard(chatId, messageId, cardButtons(tap.id, tap.run)));
    }
    const until = laterDate(tap.later ?? 'saturday', new Date(), tz);
    if (!(await triage(uid, tap.id, tap.action, until))) return void (await answerTap(q.id, t.itemGone));
    const label = tap.action === 'later' ? t.backOn(shortDate(until.toISOString(), tz, strings(sayLanguage()).locale)) : t.decided[tap.action];
    await answerTap(q.id, label);
    // The card keeps a note of what was decided, and a way to open it.
    // A double tap makes Telegram refuse the edit ("not modified"); the decision itself already stands.
    await setKeyboard(chatId, messageId, [[{ text: label, callback_data: 'noop' }, { text: t.open, url: `${siteUrl()}/item/${tap.id}` }]]).catch(() => {});
    if (tap.run) await sendNext(uid, chatId);
  } catch (e) {
    const reason = e instanceof Error ? e.message.slice(0, 200) : 'unknown error';
    console.error('handleTap failed:', reason);
    await answerTap(q.id).catch(() => {});
    await send(chatId, t.wentWrong(safe(reason))).catch(() => {});
  }
}
