// Green-API puts the token in the URL. Keep requests here and expose only method and status on failure.
import { whatsAppNumber, whatsAppSetup } from './config.ts';
import { say, type BotStrings } from './i18n/bot.ts';

type Method =
  | 'sendMessage'
  | 'sendInteractiveButtonsReply'
  | 'sendFileByUpload'
  | 'sendContact'
  | 'sendReaction'
  | 'getChatHistory'
  | 'getMessage'
  | 'getStateInstance'
  | 'getSettings'
  | 'setSettings';
export async function green(method: Method, body?: Record<string, unknown> | FormData) {
  const cfg = whatsAppSetup();
  const origin = method === 'sendFileByUpload' ? cfg?.media : cfg?.api;
  if (!cfg || !origin) throw new Error('WhatsApp is not configured for this operation.');
  const form = body instanceof FormData;
  const response = await fetch(`${origin}/waInstance${cfg.instance}/${method}/${cfg.token}`, {
    method: body ? 'POST' : 'GET',
    redirect: 'error',
    signal: AbortSignal.timeout(form ? 60_000 : 20_000),
    headers: body && !form ? { 'content-type': 'application/json' } : undefined,
    body: form ? body : body ? JSON.stringify(body) : undefined,
  }).catch(() => {
    throw new Error(`Green-API ${method} could not connect`);
  });
  if (!response.ok) throw new Error(`Green-API ${method} returned ${response.status}`);
  return response.json().catch(() => {
    throw new Error(`Invalid Green-API ${method} response`);
  });
}

/** What Green-API is told so the number's messages, state and delivery receipts reach `site`. */
export const waWebhookSettings = (site: string, secret: string) => ({
  webhookUrl: `${site}/api/whatsapp`,
  webhookUrlToken: secret,
  incomingWebhook: 'yes',
  stateWebhook: 'yes',
  outgoingWebhook: 'yes',
  outgoingAPIMessageWebhook: 'yes',
  outgoingMessageWebhook: 'yes',
  delaySendMessagesMilliseconds: 1000,
});

// "done" is no longer offered, but cards sent before that still carry it. A tap is read by its id, never its
// label, so the labels follow the user's language (lib/i18n/bot.ts).
export type ButtonId = keyof BotStrings['buttons'];

export async function waSend(chatId: string, body: string, actions: ButtonId[] = [], nonce?: string, t: BotStrings = say()): Promise<string> {
  const result = actions.length
    ? await green('sendInteractiveButtonsReply', {
        chatId,
        body,
        buttons: actions.map((buttonId) => ({ buttonId: nonce ? `${buttonId}:${nonce}` : buttonId, buttonText: t.buttons[buttonId] })),
      })
    : await green('sendMessage', { chatId, message: body, linkPreview: false });
  if (typeof result?.idMessage !== 'string' || !result.idMessage) throw new Error('Green-API did not return a message ID');
  return result.idMessage;
}

export const waReact = (chatId: string, idMessage: string, reaction: string) => green('sendReaction', { chatId, idMessage, reaction });

/**
 * Sends this bot's own contact card, so the chat can save the number under a name in one tap. WhatsApp shows
 * an unsaved number as digits, whatever the profile is called. Returns false when there is no number to send;
 * Green-API takes 11 digits or more. It does not check who the chat belongs to, so call it only for a chat
 * that has just linked.
 */
export async function waContact(chatId: string) {
  const number = whatsAppNumber();
  if (number.length < 11) return false;
  await green('sendContact', { chatId, contact: { phoneContact: Number(number), firstName: 'SiftLater' } });
  return true;
}

export async function waAudio(chat: string, mp3: Uint8Array) {
  const form = new FormData();
  form.set('chatId', chat);
  form.set('file', new Blob([mp3 as BlobPart], { type: 'audio/mpeg' }), 'sift.mp3');
  await green('sendFileByUpload', form);
}

// What can sit next to a dot inside a host name, counting the accents and invisible joiners that can hide
// one, and the characters that pass for a dot.
const HOST = String.raw`\p{L}\p{N}\p{M}\p{Cf}_\-`;
const DOT = String.raw`.\u3002\uff0e\uff61\u2024\ufe52`;
const hostRun = new RegExp(`[${HOST}${DOT}]+`, 'gu');
const innerDot = new RegExp(`(?<=[${HOST}])[${DOT}](?=[${HOST}])`, 'gu');

// WhatsApp auto-links bare hosts, even in titles. Only separately supplied application URLs stay clickable.
// A number with one decimal point ("3.5") cannot be a host, so it is left readable.
// Our own <b> and <i> become WhatsApp's bold and italic. Two stand-in characters hold their place until the
// host rule has run, because "_" counts as part of a host name: marked earlier, "_Filed under dev._" would
// lose its full stop. WhatsApp formats only a span that sits on one line with no space just inside the marks.
const MARKS: Record<string, string> = { '\uE000': '*', '\uE001': '_' };
const standIn = { b: '\uE000', i: '\uE001' };
const leadingDot = new RegExp(`^[${DOT}]`, 'u');

export function waText(html: string) {
  return html
    .replace(/[\uE000\uE001]/g, '')
    // Only a span with space or a line edge on both sides, so a mark never touches text outside its span
    // ("<i>evil</i>.com"), and never one that starts with a dot: "_" before either would read as a host name.
    .replace(/(?<!\S)<(b|i)>([^<\n]*)<\/\1>(?!\S)/g, (_all, tag: 'b' | 'i', inner: string) => {
      const core = inner.trim(), mark = standIn[tag];
      if (!core || core.includes(MARKS[mark]) || leadingDot.test(core)) return inner;
      return inner.replace(core, () => mark + core + mark);
    })
    .replace(/<[^>]+>/g, '')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&amp;', '&')
    .replace(/(?:[a-z][\w+.-]*:\/\/|www\.)\S+/gi, '[link]')
    .replace(hostRun, (run) => (/^\d+\.\d+\.?$/.test(run) ? run : run.replace(innerDot, '[.]')))
    .replace(/[\uE000\uE001]/g, (mark) => MARKS[mark]);
}

export function trustedUrl(candidate: string, site: string) {
  try {
    const u = new URL(candidate);
    if (
      u.origin === new URL(site).origin &&
      !u.username &&
      !u.password &&
      !u.search &&
      !u.hash &&
      /^\/(?:item\/\d+|s\/[\w-]+)?$/.test(u.pathname)
    )
      return u.href;
  } catch {
    /* Optional link. */
  }
  return null;
}
