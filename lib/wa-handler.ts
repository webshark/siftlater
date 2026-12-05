import { forUser } from './usage.ts';
import { claimAudio, getItem, setShared, triage, type Triage } from './items.ts';
import { processItem } from './process.ts';
import { cardButtons, cardText, handleChatMessage, linksOf, listen } from './bot.ts';
import { fetchImage } from './extract.ts';
import { safe, siteUrl } from './telegram.ts';
import { itemCard, send } from './chat.ts';
import { sharing, speechSetup, transcribeMode, whatsAppSetup } from './config.ts';
import { laterDate, timeZone, type LaterChoice } from './when.ts';
import { whatsAppUser, type User } from './users.ts';
import {
  acceptChallenge,
  disconnectWhatsApp,
  sendConnectPrompt,
  cardForTap,
  challengeUser,
  findCard,
  linkCandidate,
  waPairingCode,
  startChallenge,
  type WAChat,
} from './wa-storage.ts';
import { waContact, waReact, waSend } from './whatsapp.ts';
import { claimWa, enqueueWa, finishWa, waEffect, type WaEvent } from './wa-events.ts';

const shortcuts = new Map<string, string>([
  ['❤', 'keep'],
  ['⭐', 'keep'],
  ['👍', 'done'],
  ['✅', 'done'],
  ['🙏', 'later'],
  ['⏰', 'later'],
  ['😢', 'drop'],
  ['👎', 'drop'],
  ['❌', 'drop'],
]);
const decisions = new Set(['keep', 'done', 'later', 'drop', 'tomorrow', 'saturday', 'week']);
// An event is started once by the webhook and then by the retry schedule. One that still has not finished
// after this many starts is dropped, so it can neither hold up the queue nor keep repeating its work.
const MAX_ATTEMPTS = 5;
export const WELCOME = 'You’re connected to SiftLater! Send your first link here.\n\n'
  + 'Each link comes back as a card with three buttons. Tapping one is optional:\n'
  + '• Favorite keeps it for good.\n• Later hides it until Saturday.\n• Summary sends its summary here.\n'
  + 'Tap nothing and it waits in your New list.\n\n'
  + 'Save this number as SiftLater, so its messages show SiftLater instead of a number.\n\n'
  + 'Connected by mistake? Send /disconnect.';
const hint = 'Tap a button on the card you want to change. For other actions, open the item link or reply directly to its card.';

export async function acceptWaEvent(instance: string, e: WaEvent) {
  const user = await whatsAppUser(instance, e.chat);
  let uid = user?.id;
  if (!uid && e.kind === 'button' && e.text === 'connect' && e.target) uid = (await challengeUser(instance, e.chat, e.target)) ?? undefined;
  if (!uid && e.kind === 'text' && !e.target) {
    const code = waPairingCode(e.text);
    if (code) uid = (await linkCandidate(code, e.chat))?.id;
  }
  if (!uid) return false;
  await enqueueWa(instance, uid, { ...e, linking: !user });
  return true;
}

async function link(c: WAChat, e: WaEvent) {
  if (e.kind === 'button' && e.text === 'connect' && e.target) {
    if (await acceptChallenge(c, e.target)) {
      await send(c, WELCOME);
      // The card is a convenience. The chat is linked and welcomed by now, so a refused card changes nothing.
      await waContact(c.chat).catch((error) => console.error('WhatsApp contact card failed:', error instanceof Error ? error.message.slice(0, 200) : 'unknown error'));
    }
  } else if (e.kind === 'text' && !e.target) {
    const code = waPairingCode(e.text);
    if (!code) return;
    const who = await linkCandidate(code, c.chat);
    if (who?.id !== c.uid) return;
    const nonce = await startChallenge(c, code);
    await sendConnectPrompt(c, nonce, who.email);
  }
}

async function dispatch(user: User, c: WAChat, e: WaEvent, received: Date) {
  const card = !e.target ? null : e.kind === 'button' ? await cardForTap(c, e.target, e.text) : await findCard(c, e.target);
  const selected = card?.actions.find((a) => e.text === (card.nonce ? `${a}:${card.nonce}` : a));
  if (e.kind === 'button' && !selected) return;
  const command = e.text.trim().toLowerCase();
  const action =
    e.kind === 'button' ? selected : e.kind === 'reaction' ? shortcuts.get(e.text.replace(/[\uFE0F\u{1F3FB}-\u{1F3FF}]/gu, '')) : command === 'favorite' ? 'keep' : command;
  if (e.kind === 'reaction' && (!card || !action || card.kind !== 'item')) return;
  if (card?.kind === 'audio' && e.kind === 'button' && selected === 'audio') {
    if (transcribeMode(user) !== 'off' && (await claimAudio(c.uid, card.id, card.revision)))
      await processItem(card.id, { notify: true, chat: c, audio: true });
    return;
  }
  if (card?.kind === 'item' && action) {
    if (decisions.has(action)) {
      const choice = ['tomorrow', 'saturday', 'week'].includes(action) ? (action as LaterChoice) : 'saturday';
      const decision = choice === action ? 'later' : (action as Triage);
      if (
        await triage(c.uid, card.id, decision, laterDate(choice, received, timeZone(user.timezone)), {
          instance: c.instance,
          chat: c.chat,
          key: e.kind === 'button' ? 'button:' + e.target : 'decision:' + e.id,
        })
      )
        await waReact(c.chat, e.target!, '✅').catch(() => {});
      return;
    }
    if (action === 'listen') {
      if (speechSetup() && whatsAppSetup()?.media) await listen(c.uid, c, card.id);
      else await send(c, 'Audio messages are unavailable.');
      return;
    }
    if (action === 'summary') {
      // A card takes one tap, so the summary comes as a card of its own, with the buttons to decide.
      const item = await getItem(c.uid, card.id);
      if (item?.status !== 'ready') return void (await send(c, item ? 'That item has no summary yet.' : 'That item is no longer in SiftLater.'));
      const points = item.takeaways.slice(0, 6).map((t) => '• ' + safe(t.slice(0, 300)));
      await send(c, [cardText(item), ...points].join('\n'), cardButtons(item.id), itemCard(item.id));
      return;
    }
    if (action === 'share') {
      if (!sharing()) return void (await send(c, 'Sharing is turned off.'));
      await setShared(c.uid, card.id, true);
      const token = (await getItem(c.uid, card.id))?.share_token;
      if (token) await send(c, 'Public link to this item', [[{ text: 'Share', url: `${siteUrl()}/s/${token}` }]]);
      return;
    }
  }
  if (e.kind === 'button' || e.kind === 'reaction' || (e.target && card?.kind !== 'item')) return;
  if (!card && action && (decisions.has(action) || ['share', 'listen', 'summary'].includes(action))) return void (await send(c, hint));
  const parsed = linksOf({ text: e.text });
  await handleChatMessage(user, c, {
    ...parsed,
    note: e.forwarded ? '' : parsed.note,
    text: e.text.trim(),
    about: card?.id,
    image:
      e.kind !== 'image'
        ? undefined
        : async () => {
            const file = e.image && (await fetchImage(e.image, 5_000_000).catch(() => null));
            if (!file) throw new Error('Could not read that image. Send a JPEG, PNG, WebP or GIF under 5 MB.');
            return file;
          },
  });
}

export async function runWaJob(instance: string, event?: string) {
  if (instance !== whatsAppSetup()?.instance) return false;
  const job = await claimWa(instance, event);
  if (!job) return false;
  let e = job.event;
  const c = { uid: job.uid, instance, chat: e.chat, incoming: e.id };
  const user = await whatsAppUser(instance, e.chat);
  if (job.attempts > MAX_ATTEMPTS) {
    if (user?.id === job.uid && !e.linking)
      await waEffect(c, 'gave up', () => waSend(c.chat, 'Processing was interrupted. Check the item in SiftLater before trying again.').then(() => {}))
        .catch(() => {});
    await finishWa(instance, e.id, job.lease);
    return true;
  }
  await forUser(job.uid, async () => {
    if (e.linking) {
      if (!user) await waEffect(c, 'link', () => link(c, e));
      return;
    }
    if (!user || user.id !== job.uid) return;
    // A reply to anything but an item card (the digest, an answer, your own message) is an ordinary
    // message, and takes the checkpointed path below: a question answered twice would be paid for twice.
    if (e.kind === 'text' && e.target && (await findCard(c, e.target))?.kind !== 'item') e = { ...e, target: undefined };
    if (e.kind === 'text' && e.text.trim().toLowerCase() === '/disconnect') {
      // The way out for whoever holds the phone, including someone who tapped Connect on another person's request.
      await waEffect(c, 'disconnect', async () => {
        if (await disconnectWhatsApp(c.uid, c.chat))
          await waSend(c.chat, 'Disconnected. This chat no longer saves to SiftLater. To connect it again, open Settings in SiftLater.');
      });
      return;
    }
    if (e.kind === 'text' && !e.target && waPairingCode(e.text)) {
      await waEffect(c, 'already linked', () => send(c, 'This chat is already connected. Send a link to save it.'));
      return;
    }
    // Save paths checkpoint independently so interruption on one URL cannot discard its siblings.
    if ((e.kind === 'text' || e.kind === 'image') && !e.target && linksOf({ text: e.text }).urls.length)
      return dispatch(user, c, e, job.received);
    if (e.target && e.kind !== 'image') {
      const action = e.text.trim().toLowerCase();
      if (
        e.kind === 'reaction' ||
        (e.kind === 'button' && decisions.has(action.split(':')[0])) ||
        decisions.has(action) ||
        (e.kind === 'text' && !['listen', 'share', 'summary'].includes(action) && !action.startsWith('/'))
      )
        return dispatch(user, c, e, job.received);
    }
    await waEffect(
      c,
      'message',
      () => dispatch(user, c, e, job.received),
      () =>
        waEffect(c, 'interrupted notice', () =>
          waSend(c.chat, 'Processing was interrupted. Check the item in SiftLater before trying again.').then(() => {}),
        ),
    );
  });
  await finishWa(instance, e.id, job.lease);
  return true;
}

/** Works through waiting events. A failed one keeps its lease, so the next claim moves past it. */
export async function drainWa(instance: string, budgetMs: number) {
  const until = Date.now() + budgetMs;
  let done = 0,
    failed = 0;
  // Three failures usually mean the database or the provider is down, not three bad events.
  while (Date.now() < until && failed < 3) {
    try {
      if (!(await runWaJob(instance))) break;
      done++;
    } catch (error) {
      failed++;
      console.error('WhatsApp event failed:', error instanceof Error ? error.message.slice(0, 200) : 'unknown error');
    }
  }
  return { done, failed };
}
