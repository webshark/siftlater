# WhatsApp channel: plan and sketch

Status: plan only. Nothing here is built. The code blocks are sketches to show shape, not code to paste.

## What this is

A second way to talk to SiftLater: a WhatsApp chat, next to the Telegram bot, through WAHA
(`devlikeapro/waha`), a self-hosted server that links to a WhatsApp number like WhatsApp Web does and
exposes HTTP calls and webhooks. This is not Meta's official API. See "Risk" before building.

Telegram stays as it is. Both chats can be linked at once; one setting decides which one gets the
scheduled messages.

## Decisions

| Question | Decision | Why |
|---|---|---|
| Library | WAHA, GOWS engine | HTTP in, webhooks out, which is the shape SiftLater already has. GOWS needs no headless browser. |
| Number | A second number (eSIM) for the bot | A ban then costs that number, not the owner's own WhatsApp. |
| Host | A small always-on container (Railway, Fly, or a box at home behind a tunnel) | WAHA holds one long connection and SiftLater must reach it over HTTP. Vercel Functions cannot hold the connection, and Vercel Daemons take no inbound traffic, so neither fits. |
| WAHA's session data | Postgres (`WHATSAPP_SESSIONS_POSTGRESQL_URL`) on a separate Neon database, or a volume at `/app/.sessions` | Without one of these a restart means scanning the QR code again. Keep WAHA's tables out of SiftLater's database. |
| Buttons | Emoji reactions on the card, plus a few reply words | WAHA's docs mark buttons as deprecated and not working, and say lists "may stop working at any time". Reactions work on every engine. |
| "Sifting…" note | The bot reacts 👀 to the owner's message, then sends the card as a reply to it | No message to edit later, and one message fewer per save. |
| Which chat gets the morning run and digest | `SIFT_CHANNEL` (`telegram` by default, or `whatsapp`) | One setting, so a trial can run with Telegram still doing the scheduled sends. |
| Polls instead of reactions | No, kept as the fallback | WAHA recommends polls as the button substitute, but each card would need a second message and votes can fail to decrypt (`poll.vote.failed`). |

## How the pieces map

| Telegram today | WhatsApp |
|---|---|
| `x-telegram-bot-api-secret-token` header | HMAC-SHA512 of the raw body in `X-Webhook-Hmac` |
| `update_id` in `tg_seen` | Envelope `id` in a new `wa_seen` |
| Owner is a numeric chat id | Owner is a string id such as `9725…@c.us` |
| `/start <code>` links the chat | The owner sends the link code as a message; whatever `from` arrives is stored |
| HTML (`<b>`, `<i>`, `<a>`) | `*bold*`, `_italic_`, bare URLs |
| Inline buttons under a card | A legend line in the card text, and a row in `wa_sent` saying what the card is about |
| Button tap (`callback_query`) | `message.reaction` event, or a one-word reply to the card |
| Item id read from the card's buttons | Item id looked up in `wa_sent` by message id |
| Toast after a tap (`answerCallbackQuery`) | The bot reacts ✅ to the card. Failures are sent as a message. |
| "Decided" label written into the buttons | The owner's own reaction stays on the card |
| `editMessageText` | Not used. Every update is a new message. |
| `sendAudio` (MP3) | `/api/sendFile` with `audio/mpeg` |
| `getFile` download | `payload.media.url`, fetched from the WAHA host only |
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

| On the "no subtitles, listen for about 1 cent?" message | Means |
|---|---|
| 👍, or reply `yes` | Approve the paid audio |

Removing a reaction (empty text) does nothing. Changing it applies the new decision. `/next`, `/digest`
and `/help` work as typed commands, and `/listen` replaces the "Listen to the top five" button.

A 👍 on a card must never count as paying for audio. That is why `wa_sent` records what kind of message
each one is, and approval is accepted only on the question itself.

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

/** Where scheduled messages go. */
export const ownerChat = async (): Promise<ChatId | null> =>
  process.env.SIFT_CHANNEL === 'whatsapp' ? getSetting('wa_owner') : T.ownerChatId();
```

```ts
// lib/whatsapp.ts (sketch)
export async function send(chatId: string, html: string, keyboard?: Keyboard, replyTo?: string) {
  const m = await waha('POST', '/api/sendText', {
    session: SESSION, chatId, text: toWhatsApp(html, keyboard), linkPreview: false,
    ...(replyTo ? { reply_to: replyTo } : {}),
  });
  // The same buttons Telegram would show say what this message is about. Recorded only after the send worked.
  const about = sentOf(keyboard); // { itemId, kind: 'card' | 'run' | 'ask' | 'digest' } or null
  if (about) await sql`insert into wa_sent (message_id, item_id, kind) values (${bareId(m.id)}, ${about.itemId}, ${about.kind})`.catch(() => {});
  return { message_id: m.id };
}
```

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
// What a message from the owner looks like once the channel is taken out of it. Each route builds one.
export type Incoming = {
  chatId: ChatId;
  messageId: number | string;        // the owner's message; WhatsApp acks by reacting 👀 to it
  text: string;
  urls: string[]; note: string;      // Telegram: linksOf(msg). WhatsApp: a plain search of the text
  aboutItem: number | null;          // set when this is a reply to one of the bot's own cards
  image?: () => Promise<{ data: Buffer; mime: string }>;
};

// handleTap splits in two. The Telegram half keeps answerCallbackQuery, the Later sub-menu and Back.
// act() is the shared half: triage, listen, share, audio approval, next.
type Ui = { toast(text?: string): Promise<void>; decided(label: string): Promise<void> };
export async function act(chatId: ChatId, tap: Tap, ui: Ui, messageId?: number | string): Promise<void>;

// Pure. A reaction or reply word on a recorded message becomes the same Tap a button would have made.
export function tapOf(input: { emoji?: string; word?: string }, sent: { itemId: number | null; kind: string }): Tap | null;
```

```ts
// app/api/whatsapp/route.ts (sketch)
export async function POST(request: Request) {
  const raw = await request.text(); // the HMAC covers the raw bytes, so check it before parsing anything
  const key = process.env.WAHA_HMAC_KEY;
  const mac = key ? createHmac('sha512', key).update(raw).digest('hex') : '';
  if (!key || !safeEqual(request.headers.get('x-webhook-hmac') ?? '', mac)) return new Response('Unauthorized', { status: 401 });

  const ev = JSON.parse(raw);
  if (ev.session !== SESSION || !['message', 'message.reaction', 'session.status'].includes(ev.event)) return ok();
  const fresh = await sql`insert into wa_seen (event_id) values (${String(ev.id)}) on conflict do nothing returning event_id`;
  if (!fresh.length) return ok();

  if (ev.event === 'session.status') { after(() => linkStatus(ev.payload.status)); return ok(); }

  const p = ev.payload;
  const owner = await getSetting('wa_owner');
  if (p.fromMe) return ok();                      // includes the bot's own ✅ and 👀 reactions
  if (owner === null) return claim(p);            // only the exact link code, in a one-to-one chat
  if (p.from !== owner) return ok();              // strangers and groups: dropped without a reply

  after(() => (ev.event === 'message' ? handleWhatsApp(p) : handleReaction(p)));
  return ok();
}
```

### Other places that send

Every import of `send`, `update` or `ownerChatId` from `lib/telegram.ts` moves to `lib/chat.ts`:

- `lib/process.ts`: reads `wa_chat_id ?? tg_chat_id` to decide where the "Saved." card goes; `ackId` becomes `number | string`.
- `lib/items.ts` `createItem`: writes the chat id to the column that matches its type.
- `lib/daily.ts`, `app/api/daily/route.ts`, `app/api/digest/route.ts`: use `ownerChat()`.
- `lib/bot.ts` share link: sent as an anchor, so the converter knows it is SiftLater's own link.
- `app/settings/page.tsx`: shows whether WhatsApp is linked, the link code to send, and the last session status.
- `proxy.ts`: `/api/whatsapp` joins the list of routes open without a session. It carries no private data out.
- `AGENTS.md`: map rows for the new files, and the owner-only rule extended to reactions.

### Schema (additive, in `scripts/migrate.mjs`)

```sql
alter table items add column if not exists wa_chat_id text;
create table if not exists wa_sent (message_id text primary key, item_id integer, kind text not null, sent_at timestamptz not null default now());
create table if not exists wa_seen (event_id text primary key, seen_at timestamptz not null default now());
```

`wa_sent` is never pruned, so a reaction on a months-old card still works. It grows by a few rows a day.
The owner id lives in `settings` under `wa_owner`.

### Settings

| SiftLater | For |
|---|---|
| `WAHA_URL` | Base URL of the WAHA server |
| `WAHA_API_KEY` | Sent as `X-Api-Key`. WAHA stores only its sha512 hash (`WAHA_API_KEY=sha512:…`). |
| `WAHA_HMAC_KEY` | Checks incoming webhooks. Same value as WAHA's `WHATSAPP_HOOK_HMAC_KEY`. |
| `WAHA_SESSION` | Session name, `default` if unset |
| `WHATSAPP_LINK_CODE` | One-time code that claims the chat. Same shape rule as `TELEGRAM_LINK_CODE`. |
| `SIFT_CHANNEL` | `whatsapp` to move scheduled messages |

On the WAHA side: `WHATSAPP_DEFAULT_ENGINE=GOWS`, a dashboard and Swagger password (or both switched off),
and a webhook for `message`, `message.reaction` and `session.status` only.

## Rules that must still hold

- **Owner only.** Events count only when `fromMe` is false and `from` equals the stored owner. The HMAC is
  checked on the raw body, in constant time, before the JSON is parsed.
- **Link rule.** Today outside text goes through `safe()`, which blanks full URLs but leaves bare domains
  like `evil.com` alone, because Telegram HTML does not link them. WhatsApp links them by itself. So the
  converter must break them (a zero-width space after the dot, or `[.]` if that does not stop the linking),
  and only URLs that start with `siteUrl()` plus `/` and were written by the code survive as links. Previews are off.
  `*`, `_`, `~` and backticks in outside text can only change formatting, so they are cosmetic.
- **Images.** `media.url` arrives inside the webhook. Take only its path and fetch that from `WAHA_URL`
  with the API key, never from the host named in the payload. Keep the 5 MB and image-type checks. Fetch at
  once: WAHA deletes media after 180 seconds by default.
- **A failed send never undoes a save.** Same as Telegram. `wa_sent` rows and "picked / warned /
  resurfaced" marks are written only after the send succeeded.
- **Paid audio stays on-demand.** Approval is a 👍 or `yes` on the question message itself.
- **Model output is still untrusted.** Nothing about the channel changes the prompts.

## Risk

- **Terms.** An unofficial client breaks WhatsApp's terms. WAHA's own docs say "it is not guaranteed that
  you will not be blocked". A ban gives no warning.
- **WAHA's advice against bans does not match SiftLater's scheduled messages.** The docs say never start a
  conversation, and send at most about 4 messages an hour to a contact. The morning pick, last-call
  warnings and Sunday digest are started by the bot, and `/next` or a five-link save sends more than 4.
  That advice is written for outreach to strangers, and this is one chat the owner writes to daily, but
  nobody can promise it is safe. What the plan does about it:
  - The ack is a reaction, and decisions get a ✅ reaction, so neither is a message.
  - The morning run stays as it is: one card per woken or picked item, capped by `MAX_CARDS`, so every
    card can take a reaction and "mark as sent only after the send" keeps working step by step. Folding it
    into one message was considered and dropped: a reaction on a message about several items cannot say
    which item it means. The "Last call" list names several items, so a reaction on it does nothing; its
    legend says to send `/next`. If the morning burst proves to be a problem, lower the cap for WhatsApp.
  - Both numbers save each other as contacts, and the owner always writes first.
- **Upkeep.** WhatsApp protocol changes break these libraries until WAHA ships an update. The link also
  drops if the bot number's phone stays offline too long (about two weeks, from memory, not checked).
  `session.status` going anything other than `WORKING` is reported on the settings page and, if Telegram
  is linked, as a Telegram message.
- **A third party sees the messages.** WAHA runs on a host outside Vercel and handles every message in
  the clear. Its API key and dashboard are the only things guarding the linked account.

## Check before building

These came from WAHA's docs as read on 2026-11-29, where the docs disagree with themselves, say nothing,
or could not be tested. Phase 0 answers all of them with `curl` against a real session.

| Unknown | Why it matters |
|---|---|
| Can `from` on a one-to-one message arrive as `…@lid`, and can `sendText` send to it? | It would silently break the owner check or the replies. The link-code flow stores whatever arrives, so only sending is at stake. |
| Do the id from `sendText`, `reaction.messageId` and `replyTo.id` share a format? Is `replyTo.id` present on GOWS? | `wa_sent` lookups depend on it. Fallback for replies: read `/item/<id>` on SiftLater's own URL from `replyTo.body`. |
| Does a reaction from a phone on a bot message reliably produce `message.reaction` on GOWS? | The whole triage design. If not, fall back to polls or stop. |
| Reaction endpoint: `POST` or `PUT /api/reaction`? | Docs show both. |
| Is `X-Webhook-Hmac` hex? | Docs give the algorithm, not the encoding. |
| What does WhatsApp link by itself (`next.js`, `evil.com`, IPs), and does a zero-width space stop it? | The link rule. |
| Does `/api/sendFile` with an MP3 play inline, or is `sendVoice` with `convert` needed? | Listen. `speak()` returns MP3; voice notes want ogg/opus. |
| Is the envelope `id` the same when WAHA retries a webhook? | De-duplication in `wa_seen` depends on it. |
| Does Postgres session storage work with GOWS? | Otherwise the host needs a volume. |
| Which payload field marks a forwarded message? | A forwarded post's text should not become the owner's note. |
| QR pairing: `GET` or `POST /api/{session}/auth/qr`? | Setup only. |

## Phases

Each phase ends with `npm run typecheck && npm test` green, and Telegram working as before.

| # | Work | Done looks like | Pure tests added |
|---|---|---|---|
| 0 | Spike, no SiftLater code: WAHA with GOWS on a host, second number paired, `curl` through the table above | Every row answered. Reactions arrive reliably, or the plan stops here. | none |
| 1 | The seam, Telegram only: `ChatId`, `lib/chat.ts`, `Incoming`, `act()` split out of `handleTap` | No behavior change; existing tests pass untouched | `fromTelegram` builds the same links and note as `linksOf` |
| 2 | Outbound: `lib/whatsapp.ts`, `toWhatsApp`, `wa_sent`, migration | A script sends a real card to the owner's phone with the legend line and no stray links | `toWhatsApp` (formatting, anchors, bare domains broken, legend per kind), `sentOf` |
| 3 | Inbound: the route, HMAC, de-duplication, link code, `proxy.ts` exemption, saves, images, questions | A link sent on WhatsApp gets 👀, then a "Saved." card as a reply. A forged or replayed request does nothing. | HMAC check accepts and rejects, `fromWaha`, media path taken from the payload but host from config |
| 4 | Reactions and reply words | Every row of the reaction table works on a phone; 👍 on a card never approves audio | `tapOf` for each emoji, word and kind, including removal and unknown emoji |
| 5 | Scheduled sends: `ownerChat()`, morning run, digest, `/listen`, session-status alert | With `SIFT_CHANNEL=whatsapp` the morning cards and the digest arrive on WhatsApp and take reactions; unplugging WAHA produces an alert, and nothing is marked sent | digest and "Last call" text through `toWhatsApp` keep their titles and one SiftLater link |
| 6 | Docs: `AGENTS.md`, `README.md`, settings page copy | A new reader can set it up from the README | none |

Rough size: about 300 new lines and under 100 changed. Phases 1 and 2 are safe to ship on their own.

## Open questions for the owner

1. Is 😢 for Drop acceptable, given 👎 needs the full emoji picker?
2. Is the morning run's burst (up to `MAX_CARDS` cards, started by the bot) acceptable, or should WhatsApp get a lower cap?
3. Railway or Fly (about $5 a month) or a box at home?

## The official route, for comparison

Meta's WhatsApp Cloud API has real reply buttons and no ban risk, and needs no server of SiftLater's own. It
needs a Meta business account and its own number, and bot-started messages (morning pick, digest) must use
pre-approved templates, which are billed. Prices were not checked for this plan. Phase 1 (the seam) is the
same for both routes, so it does not close that door.
