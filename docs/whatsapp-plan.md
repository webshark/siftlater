# WhatsApp channel: plan and sketch

Status: plan only. Nothing here is built. The code blocks are sketches to show shape, not code to paste.
Green-API's docs were read on 2026-12-01; nothing was tried against a live number. See "Check before building".

## What this is

A second way to talk to SiftLater: a WhatsApp chat, next to the Telegram bot, through Green-API
(green-api.com). Green-API is a hosted service that links to a WhatsApp number as a linked device and exposes
HTTP calls and webhooks. It is not Meta's official API. See "Risk" before building.

Telegram stays as it is. A user can link both chats; one setting decides which gets the scheduled messages.

An earlier version of this plan used WAHA, a self-hosted server. Green-API replaced it because it needs no
always-on host: it is plain HTTPS in both directions, so it runs on the Vercel functions SiftLater already has.

## What it costs

| Who | Green-API plan | Price | Limit that matters |
|---|---|---|---|
| A self-hoster (one user) | Developer | $0 | 3 chats in total, 1 instance. One user is one chat. |
| The hosted app | Business | $12 a month per number (list price; monthly or yearly billing not confirmed) | Chats unlimited |

On the free plan Green-API only passes on messages from 3 chats, so the hosted app cannot use it: a fourth
person would never reach the bot. Both plans also need a number and a phone that stays charged and online
(Green-API sells "handset hosting" as the alternative; price not checked).

## Decisions

| Question | Decision | Why |
|---|---|---|
| Service | Green-API | HTTP in, webhooks out, no server of our own. |
| Number | A dedicated number for the bot | A ban then costs that number, not anyone's own WhatsApp. |
| Triage | Emoji reactions on the card, plus a few reply words | A card has four decisions and Green-API's reply buttons stop at three, are marked beta, and can be pressed once. Reactions are needed either way. |
| Reply buttons | Tested in Phase 0, added in Phase 7 only if they hold up | Their docs disagree with themselves about the tap format. Nothing may depend on them. |
| "Sifting…" note | The bot reacts 👀 to the user's message, then sends the card as a reply to it | No message to edit later (edits are capped at 100 a month on the free plan, and at 15 minutes). |
| Which chat gets the morning run and digest | WhatsApp when it is the only chat linked; with both linked, `SIFT_CHANNEL` (`telegram` by default) | One setting, so a trial can run with Telegram still doing the scheduled sends. |
| Linking a chat | The user sends their link code, the bot asks, the user confirms | A link carrying someone else's code must not attach your chat to their account. The hosted version's security checklist asks the same of Telegram. |
| Polls instead of reactions | No | Each card would need a second message. |

## How the pieces map

| Telegram today | WhatsApp through Green-API |
|---|---|
| `x-telegram-bot-api-secret-token` header | `Authorization: Bearer <token>`, the `webhookUrlToken` we set |
| `update_id` in `tg_seen` | `idMessage` in a new `wa_seen` (see the check list: a reaction's id is unverified) |
| `users.tg_chat_id`, a number | `users.wa_chat_id`, a string such as `9725…@c.us` |
| `/start <code>` from a `t.me` link | The code sent as a message from a `wa.me/<number>?text=<code>` link, then a confirmation |
| HTML (`<b>`, `<i>`, `<a>`) | `*bold*`, `_italic_`, bare URLs |
| Inline buttons under a card | A legend line in the card text, and a row in `wa_sent` saying what the card is about |
| Button tap (`callback_query`) | A `reactionMessage` webhook, or a one-word reply to the card |
| Item id read from the card's buttons | Item id looked up in `wa_sent` by the message's id (`stanzaId`) |
| Toast after a tap (`answerCallbackQuery`) | The bot reacts ✅ to the card (`sendReaction`). Failures are sent as a message. |
| "Decided" label written into the buttons | The user's own reaction stays on the card |
| `editMessageText` | Not used. Every update is a new message. |
| `sendAudio` (MP3) | `sendFileByUpload` with an `.mp3` file name |
| `getFile` download | `fileMessageData.downloadUrl` from the webhook, fetched through `safeGet` |
| `sendChatAction` typing | Skipped |

### Reactions and reply words

The first emoji in each row is in WhatsApp's default reaction bar, so it is one long-press and one tap.

| On a card | Means |
|---|---|
| ❤️ or ⭐ | Keep |
| 👍 or ✅ | Done |
| 🙏 or ⏰ | Later, back on Saturday (the default the Telegram button uses) |
| 😢, 👎 or ❌ | Drop |
| Reply `tomorrow`, `saturday` or `week` | Later, until then |
| Reply `listen` / `share` | Same as the Telegram buttons |
| Reply with anything else | Added as the note, as today |

| On another message from the bot | Means |
|---|---|
| 👍 or reply `yes`, on "no subtitles, listen for about 1 cent?" | Approve the paid audio |
| 👍 or reply `yes`, on "link this chat to …?" | Link the chat |

Changing a reaction applies the new decision. Removing one does nothing. `/next`, `/digest` and `/help` work
as typed commands, and `/listen` replaces the "Listen to the top five" button.

The "Last call" list and the digest name several items, so a reaction on them cannot say which one it
means and does nothing. Their legend says to send `/next`. The morning run stays one card per item for the
same reason.

A 👍 on a card must never count as paying for audio or as linking a chat. That is why `wa_sent` records what
kind of message each one is, and a yes is accepted only on the question itself.

## Code shape

One new file mirrors `lib/telegram.ts`, one small file picks between the two, and `lib/bot.ts` is split
where it is Telegram-shaped today. No channel interface or plugin system: two channels, chosen by the
type of the chat id.

```ts
// lib/chat.ts (sketch). A Telegram chat id is a number, a WhatsApp one is a string. That picks the channel.
export type ChatId = number | string;
const wa = (c: ChatId): c is string => typeof c === 'string';

export const send = (c: ChatId, html: string, k?: Keyboard, replyTo?: string) =>
  wa(c) ? W.send(c, html, k, replyTo) : T.send(c, html, k);
export const update = (c: ChatId, ackId: number | string | undefined, html: string, k?: Keyboard) =>
  wa(c) ? W.send(c, html, k, ackId as string | undefined) : T.update(c, ackId as number | undefined, html, k);
export const sendAudio = (c: ChatId, mp3: Uint8Array, title: string) => (wa(c) ? W.sendAudio(c, mp3, title) : T.sendAudio(c, mp3, title));

/** Where a user's scheduled messages go: the only chat linked, or with both, the one SIFT_CHANNEL names. */
export const chatOf = (u: User): ChatId | null =>
  u.wa_chat_id && (channel() === 'whatsapp' || !u.chat_id) ? u.wa_chat_id : u.chat_id;
```

```ts
// lib/whatsapp.ts (sketch)
async function call(method: string, body: unknown) {
  const g = greenApi()!; // lib/config.ts; null when WhatsApp is not set up
  const r = await fetch(`${g.url}/waInstance${g.instance}/${method}/${g.token}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  // The token is part of the URL. An error names the method and the status, never the URL.
  if (!r.ok) throw new Error(`WhatsApp ${method} failed: ${r.status}`);
  return r.json();
}

export async function send(chatId: string, html: string, keyboard?: Keyboard, replyTo?: string) {
  const m = await call('sendMessage', { chatId, message: toWhatsApp(html, keyboard), linkPreview: false, ...(replyTo ? { quotedMessageId: replyTo } : {}) });
  // The same buttons Telegram would show say what this message is about. Recorded only after the send worked.
  const about = sentOf(keyboard); // { itemId, kind: 'card' | 'run' | 'ask' | 'digest' } or null
  // The row's user is filled in from users.wa_chat_id by the insert itself, so nothing is recorded for an unlinked chat.
  if (about) await recordSent(chatId, m.idMessage, about).catch(() => {});
  return { message_id: m.idMessage };
}

/** Whether the linked number can send now, asked once per scheduled run. A 200 from sendMessage only means "queued". */
export async function ready(): Promise<boolean> {
  try {
    return (await state()).stateInstance === 'authorized'; // getStateInstance
  } catch (e) {
    // A wrong token or a rate limit is not "phone off". Say so in the log, or every user is skipped in silence.
    console.error('WhatsApp state check failed:', (e as Error).message);
    return false;
  }
}
```

`wa_sent` has two writers. `recordSent` above is for messages to a linked chat. The link question goes to a
chat that is not linked yet and has no buttons, so `linking()` records it itself, with kind `link` and the id
of the user whose code it was. Reads take the user id first, like every other query in `lib/items.ts`.

`toWhatsApp(html, keyboard)` is pure and is the one place text becomes a WhatsApp message. In order:

1. Split into tags and text.
2. In text: undo the HTML escaping, then break anything WhatsApp would turn into a link (see "Link rule").
3. `<b>` becomes `*`, `<i>` becomes `_`.
4. `<a href>` keeps its URL only when it starts with `siteUrl()` followed by `/` (a bare prefix would also
   match `https://your-site.evil.com`). Any other anchor becomes plain text.
   More than five anchors in one message (the digest) are shown as titles only.
5. Buttons: link buttons become an `Open: <url>` line. Tap buttons become one legend line chosen by kind,
   such as `❤️ keep · 👍 done · 🙏 later · 😢 drop`.

`lib/bot.ts` changes, with Telegram behaving exactly as before:

```ts
// What a message from a user looks like once the channel is taken out of it. Each route builds one.
export type Incoming = {
  chatId: ChatId;
  messageId: number | string;        // the user's message; WhatsApp acks by reacting 👀 to it
  text: string;
  urls: string[]; note: string;      // Telegram: linksOf(msg). WhatsApp: a plain search of the text
  aboutItem: number | null;          // set when this is a reply to one of the bot's own cards
  image?: () => Promise<{ data: Buffer; mime: string }>;
};

// handleTap splits in two. The Telegram half keeps answerCallbackQuery, the Later sub-menu and Back.
// act() is the shared half: triage, listen, share, audio approval, next.
type Ui = { toast(text?: string): Promise<void>; decided(label: string): Promise<void> };
export async function act(user: User, chatId: ChatId, tap: Tap, ui: Ui, messageId?: number | string): Promise<void>;

// Pure. A reaction or reply word on a recorded message becomes the same Tap a button would have made.
export function tapOf(input: { emoji?: string; word?: string }, sent: { itemId: number | null; kind: string }): Tap | null;
```

```ts
// app/api/whatsapp/route.ts (sketch)
export async function POST(request: Request) {
  const g = greenApi();
  const given = request.headers.get('authorization') ?? '';
  if (!g || !safeEqual(given, `Bearer ${g.webhookToken}`)) return new Response('Unauthorized', { status: 401 });

  // From here on always answer 200: Green-API retries every minute for a day.
  const ev = await request.json().catch(() => null);
  if (String(ev?.instanceData?.idInstance) !== g.instance) return ok();
  if (ev.typeWebhook === 'stateInstanceChanged') { after(() => stateChanged(ev.stateInstance)); return ok(); }
  if (ev.typeWebhook !== 'incomingMessageReceived') return ok();

  const chat = ev.senderData?.chatId;
  if (typeof chat !== 'string' || chat.endsWith('@g.us')) return ok(); // one-to-one chats only
  const fresh = await sql`insert into wa_seen (instance, event_id) values (${g.instance}, ${eventId(ev)}) on conflict do nothing returning event_id`;
  if (!fresh.length) return ok();

  const user = await userByWaChat(chat);
  if (!user) { after(() => linking(chat, ev)); return ok(); } // a link code or a yes to the question; else silence
  after(() => handleWhatsApp(user, ev));
  return ok();
}
```

What `handleWhatsApp` reads from `messageData`, by `typeMessage` (field names from the docs):

| `typeMessage` | Text | Also |
|---|---|---|
| `textMessage` | `textMessageData.textMessage` | |
| `extendedTextMessage` (a message with a link) | `extendedTextMessageData.text` | `isForwarded` |
| `quotedMessage` (a reply) | `extendedTextMessageData.text` | Replied-to id in `extendedTextMessageData.stanzaId` |
| `imageMessage`, or `documentMessage` with an image type | `fileMessageData.caption` | `fileMessageData.downloadUrl` |
| `reactionMessage` | The emoji, in `extendedTextMessageData.text` | Target id in `quotedMessage.stanzaId` |

### Linking

1. Settings shows a link, `https://wa.me/<bot number>?text=<code>`. On a self-hosted SiftLater the code is
   `WHATSAPP_LINK_CODE`; a hosted user gets their own `users.wa_link_code`.
2. The user sends it. The bot finds whose code it is and replies "Link this chat to the SiftLater account
   <name or masked email>? React 👍 or reply yes." The reply is recorded in `wa_sent` with kind `link` and
   that user's id. Nothing is linked yet.
3. A 👍 or `yes` on that message, from the same chat, within ten minutes, links it and uses up the code. A
   chat belongs to one user at a time, as on Telegram. The owner's `WHATSAPP_LINK_CODE` works only while
   the owner has no WhatsApp chat linked.

An unlinked chat that sends anything else gets no reply. An older question is ignored; the user sends the code again.

### Other places that send

Every import of `send`, `update` or `sendAudio` from `lib/telegram.ts` moves to `lib/chat.ts`:

- `lib/users.ts`: `User` gains `wa_chat_id`; `userByWaChat()`; `activeUsers()` returns users with either chat.
- `lib/process.ts`: reads `wa_chat_id ?? tg_chat_id` from the item to decide where the "Saved." card goes; `ackId` becomes `number | string`.
- `lib/items.ts`: `createItem` writes the chat id to the column that matches its type; the `wa_sent` queries live here and take the user id first.
- `lib/daily.ts`, `app/api/digest/route.ts`: use `chatOf(user)` where they read `user.chat_id`, and skip a WhatsApp user when `ready()` is false.
- `lib/bot.ts` share link: sent as an anchor, so the converter knows it is SiftLater's own link.
- `app/settings/page.tsx`: whether WhatsApp is set up and linked, the link to send, and the number's state.
- `proxy.ts`: `api/whatsapp$` joins `api/telegram$` in the matcher. The route carries no private data out.
- `scripts/set-whatsapp-webhook.mjs` (`npm run webhook:whatsapp`): one `setSettings` call. It restarts the instance and can take five minutes to apply.
- `docs/configuration.md`, `.env.example`, `AGENTS.md`, `SETUP-WITH-AN-AGENT.md`: the new settings, map rows, and the linked-chat rule extended to reactions.

### Schema (additive, in `scripts/migrate.mjs`)

```sql
alter table users add column if not exists wa_chat_id text unique;
alter table users add column if not exists wa_link_code text unique;
alter table items add column if not exists wa_chat_id text;
create table if not exists wa_sent (
  chat_id text not null, message_id text not null, user_id integer not null,
  item_id integer, kind text not null, sent_at timestamptz not null default now(),
  primary key (chat_id, message_id));
create table if not exists wa_seen (instance text not null, event_id text not null, seen_at timestamptz not null default now(), primary key (instance, event_id));
```

`wa_sent` is never pruned, so a reaction on a months-old card still works. It grows by a few rows a user a day.
Lookups filter on `user_id`, except the link question, which is found by chat and kind.

### Settings

All read through one `greenApi()` in `lib/config.ts`, which returns null unless the first five are set. Then
the route answers 401, the Settings page says WhatsApp is off, and nothing else changes.

| Setting | For |
|---|---|
| `GREEN_API_URL` | The instance's API address from Green-API's console |
| `GREEN_API_MEDIA_URL` | The instance's media address, for file uploads |
| `GREEN_API_INSTANCE` | The instance id |
| `GREEN_API_TOKEN` | The instance's API token |
| `GREEN_API_WEBHOOK_TOKEN` | A long random value of our own. Green-API sends it back on every webhook. |
| `WHATSAPP_NUMBER` | The bot's number, for the `wa.me` link |
| `WHATSAPP_LINK_CODE` | Self-hosted only: the owner's link code. Same shape rule as `TELEGRAM_LINK_CODE`. |
| `SIFT_CHANNEL` | `whatsapp` to send scheduled messages there when both chats are linked |

What the script sets on the instance: `webhookUrl`, `webhookUrlToken`, `incomingWebhook` and `stateWebhook`
on, the three outgoing-message webhooks off, and a send delay of one second (`delaySendMessagesMilliseconds`).

## Rules that must still hold

- **Linked users only.** A message or reaction counts only when its chat is linked to an active user, and
  it acts only on that user's items. Group chats are ignored. The token is compared in constant time.
- **The API token never reaches a log.** It is in the path of every call, so errors carry the method name
  and status only.
- **Link rule.** Today outside text goes through `safe()`, which blanks full URLs but leaves bare domains
  like `evil.com` alone, because Telegram HTML does not link them. WhatsApp links them by itself. So the
  converter must break them (a zero-width space after the dot, or `[.]` if that does not stop the linking),
  and only URLs that start with `siteUrl()` plus `/` and were written by the code survive as links. Previews are off.
  `*`, `_`, `~` and backticks in outside text can only change formatting, so they are cosmetic.
- **Images.** `downloadUrl` is an address someone else supplied. Fetch it through `safeGet`, keep the 5 MB
  limit, and read the type from the first bytes.
- **A failed send never undoes a save.** Same as Telegram.
- **"Sent" means queued by a number that can send.** Green-API answers 200 when a message is queued and
  holds it for up to 24 hours while the number is not authorized. So a scheduled run sends on WhatsApp only
  when `ready()` is true, and marks "picked / warned / resurfaced" only after that send returned an id.
  Otherwise a last-call warning could be marked as sent, never arrive, and the item be archived unseen.
- **A reply quotes only the message that just arrived.** A wrong `quotedMessageId` returns 200 and the
  message is never delivered.
- **Paid audio stays on-demand.** Approval is a 👍 or `yes` on the question message itself.
- **Model output is still untrusted.** Nothing about the channel changes the prompts.

## Risk

- **Terms.** An unofficial client breaks WhatsApp's terms. Green-API says itself that following its advice
  does not guarantee the number stays unblocked, and that the first ten days of a number are the riskiest.
  A ban gives no warning and is sometimes final.
- **Scheduled messages are started by the bot.** The morning pick, last-call warnings and digest are the
  kind of traffic that gets numbers flagged when sent to strangers. Here every recipient linked the chat
  and writes to it, but nobody can promise that is safe. The ack and the decision mark are reactions, not
  messages, the morning run is capped at `MAX_CARDS`, and sends are spaced a second apart.
- **One number serves every hosted user.** A ban takes WhatsApp away from all of them at once. Telegram
  keeps working, and `stateChanged` tells the admin on Telegram when the number is blocked, suspended or
  logged out.
- **A phone must stay on.** The number lives on a phone that has to stay charged and online.
- **A third party sees the messages.** Every link, picture and question passes through Green-API, a company
  in Kazakhstan. Its policy says content is kept only as long as delivery needs, while its docs describe
  queues that hold messages and webhooks for up to 24 hours. For hosted users the privacy policy has to
  name it. It is closed software: its price, free plan and features can change.
- **One send queue per number.** The one-second delay is shared, so on the hosted app one user's morning
  cards wait behind another's. Fine for tens of users; it sets the pace long before Green-API's own limits do.
- **Free-plan limits.** 3 chats; 100 edits and 500 file downloads a month. Reply buttons are beta.

## Check before building

From Green-API's docs as read on 2026-12-01: where they say nothing, disagree with themselves, or could not
be tested. Phase 0 answers each with `curl` on a free instance.

| Unknown | Why it matters |
|---|---|
| Does a reaction from a phone on a bot message arrive, and does its `stanzaId` equal the `idMessage` that `sendMessage` returned? Same for a quoted reply. | The whole triage design. If not, stop. |
| What is `idMessage` on a reaction webhook, on a changed reaction, and on a retried webhook? | `wa_seen`. If a changed reaction reuses the id, the key needs the timestamp too. |
| What does a removed reaction look like? | It must do nothing, not repeat the last decision. |
| On the free plan, how are the 3 chats chosen, and can a stranger who messages the bot take a slot? | It decides whether "free for a self-hoster" really holds. |
| Does Green-API retry after a non-200, and how fast must we answer? | Docs say only "every minute, for 24 hours". |
| Can `senderData.chatId` arrive as `…@lid` without lid mode, and can it change later? | A changed id would silently unlink a user. Docs describe a `newChatId`. |
| What host serves `downloadUrl`, and how long does it live? | The image fetch, and whether it counts against the 500 downloads. |
| Does an `.mp3` sent with `sendFileByUpload` play inline? | Listen. The docs do not mention voice notes. |
| Can the bot react (`sendReaction`) to its own message and to the user's? | The 👀 ack and the ✅ mark. |
| Is `getStateInstance` a GET or a POST? | `ready()`. A wrong guess reads as "phone off". |
| What does WhatsApp link by itself (`next.js`, `evil.com`, IPs), and does a zero-width space stop it? | The link rule. |
| Does `isForwarded` mark a forwarded post reliably? | A forwarded post's text should not become the user's note. |
| Reply buttons: do they show on iPhone and Android, and what is the tap's `typeMessage`? | Phase 7 only. The docs name it three different ways. |
| Does the free plan expire? | Green-API's pages do not say. |

## Phases

Each phase ends with `npm run typecheck && npm test` green, and Telegram working as before. Phases 1 to 7
are changes to the open-source core.

| # | Work | Done looks like | Tests added |
|---|---|---|---|
| 0 | Spike, no SiftLater code: a free instance, the bot number linked, `curl` through the table above | Every row answered. Reactions arrive with a matching id, or the plan stops here. | none |
| 1 | The seam, Telegram only: `ChatId`, `lib/chat.ts`, `Incoming`, `act()` split out of `handleTap` | No behavior change; existing tests pass untouched | `fromTelegram` builds the same links and note as `linksOf` |
| 2 | Outbound: `lib/whatsapp.ts`, `toWhatsApp`, `wa_sent`, `greenApi()`, migration | A script sends a real card to a phone with the legend line and no stray links | `toWhatsApp` (formatting, anchors, bare domains broken, legend per kind), `sentOf`; errors never contain the token |
| 3 | Inbound: the route, token check, de-duplication, linking with confirmation, `proxy.ts`, saves, images, questions | A link sent on WhatsApp gets 👀, then a "Saved." card as a reply. A forged or replayed request does nothing. Someone else's code links nothing without a yes. | `fromGreenApi` for each `typeMessage`; in `lib/sift.dbtest.ts`, two users: one cannot act on the other's `wa_sent` row |
| 4 | Reactions and reply words | Every row of the reaction tables works on a phone; 👍 on a card never approves audio or links a chat | `tapOf` for each emoji, word and kind, including removal and unknown emoji |
| 5 | Scheduled sends: `chatOf()`, `ready()`, morning run, digest, `/listen`, the state alert | A WhatsApp user gets the morning cards and the digest and can react to them; with the phone off nothing is sent and nothing is marked | `chatOf` for each combination; digest and "Last call" text through `toWhatsApp` keep their titles and one SiftLater link |
| 6 | Docs and the Settings page | A new reader can set it up from `docs/configuration.md` | none |
| 7 | Optional: up to three reply buttons on a card (Keep, Later, Done), their ids being the same strings Telegram uses, so `parseTap` reads them | Only if Phase 0 showed them on both phones | the tap's webhook becomes the same `Tap` |
| 8 | Hosted version only, outside the open-source core: the Business plan, each user's link in Settings, Green-API named in the privacy policy | The hosted security checklist is read first and has WhatsApp added to it | none |

Rough size: about 350 new lines and under 100 changed. Phases 1 and 2 are safe to ship on their own.

## Open questions for the owner

1. Is 😢 for Drop acceptable, given 👎 needs the full emoji picker?
2. With both chats linked, is one deployment-wide `SIFT_CHANNEL` enough, or should each user choose?
3. A spare phone at home for the bot number, or Green-API's handset hosting?
4. Is a third party in the message path acceptable for hosted users, given the privacy policy was just published?

## The other routes, for comparison

- **Meta's WhatsApp Cloud API** is the official one: no risk of a ban for using an unofficial client, up
  to three reply buttons, and no server of our own. It needs a Meta business account and its own number.
  Replies inside 24 hours of the user's last message are free or close to it (sources disagree on a monthly
  cap); the morning pick and digest are bot-started, so they need pre-approved templates, which are billed
  per message. Prices were not checked for this plan. Meta moves marketing messages off the Cloud API on
  October 13, 2027; service and utility messages stay. The right choice once WhatsApp has proved worth paying for.
- **WAHA** is the self-hosted unofficial server this plan first used. It keeps messages off any third
  party's servers, at the price of an always-on container. Worth offering later to self-hosters who want that.

Phase 1 (the seam) is the same for all three, so it closes no door.
