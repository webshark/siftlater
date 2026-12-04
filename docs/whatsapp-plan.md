# WhatsApp integration plan

The WhatsApp pilot now has an application webhook, account linking, item cards and chat commands. Green-API is registered to an isolated preview. The original live phone test verified the provider's buttons, replies and reactions. The application pilot linked the owner through a real Connect tap. After correcting the pilot's OpenAI credential, the owner's Facebook Reel reached Ready and Green-API reported its three-button card sent. The deployed preview also generated a summary and an embedding, recovered an expired event lease and ignored a duplicate. Green-API accepted an MP3 upload on the configured media host. The owner tapped Later on the Facebook Reel. The signed-in site removed it from New and showed “Back in New on Sat 5 Dec.” Replaying the provider-recorded tap at the preview webhook preserved its snooze time and single decision receipt. The three-card phone check also passed. The star action put the oldest card’s item in Favorites and removed it from New, Later snoozed the middle item until Saturday, and Done moved the newest item into Viewed. Each provider-recorded tap matched its original card. Replaying all three preserved the item timestamps and one decision per card. The device used for those checks was an iPhone. Android verification is still pending.

## What this is

A second way to talk to SiftLater: a WhatsApp chat, next to the Telegram bot, through Green-API
(green-api.com). Green-API is a hosted service that links to a WhatsApp number as a linked device and exposes
HTTP calls and webhooks. It is not Meta's official API. See "Risk" before building.

Telegram stays as it is. A user can link both chats; one setting decides which gets the scheduled messages.

An earlier version of this plan used WAHA, a self-hosted server. Green-API replaced it because it needs no
always-on host: it is plain HTTPS in both directions, so it runs on the Vercel functions SiftLater already has.

## Remaining work, in build order

**First release milestone:** from a WhatsApp chat linked to a test account, send a new link, receive its item card, tap **Favorite**, then verify that exact item appears in Favorites and leaves New on the website. Steps 1–5 deliver this milestone. The release adds a durable queue for WhatsApp schedules. A matching delivery receipt advances the clock for the exact items in the message.

1. **Define the shared save and triage operations.** In `lib/bot.ts`, separate Telegram message parsing, keyboards and callback acknowledgments from link saving and item decisions. Pass the initiating chat and reply target through `lib/process.ts`, including when a failed item is retried from another channel. Cover Telegram caption links, multi-link saves, notes, commands and the Later menu with regression tests. The first PR can ship with Telegram as its only caller.
2. **Add storage and the Green-API client.** Extend `scripts/migrate.mjs`, `lib/users.ts` and `lib/items.ts` with WhatsApp chat links, expiring link challenges, incoming event claims and a mapping from sent card to user, chat, item, message kind and offered actions. In `lib/config.ts` and `lib/whatsapp.ts`, add optional credentials, plain sends and three-button sends. Keep the SiftLater item URL in the body so Drop and alternative snooze dates stay accessible. Verify formatting, safe links, token-free errors and user isolation in `sift_test`.
3. **Receive real webhooks.** Add `POST /api/whatsapp`, its exact `proxy.ts` exemption and `npm run webhook:whatsapp` for registration. Validate the bearer secret and instance, accept supported private chat events, and check the linked user’s active status. Persist work before acknowledging it. Give pending work a retry path after a worker interruption. Scope item creation, triage and paid work so redelivery cannot repeat their effects. Run user work inside `forUser(user.id, …)`. On a preview deployment with isolated test data, verify a real pushed event, a duplicate and recovery after an interrupted handler.
4. **Link an account from Settings.** Show the operator’s setup status and a signed-in user’s WhatsApp number form. The code starts a ten-minute challenge naming the account. A **Connect** button on that exact prompt binds the chat and consumes the current code atomically. Check expiry, code rotation, disabled accounts, two chats claiming one code and a chat already bound to another account. Add WhatsApp to inbox onboarding where it currently offers Connect Telegram.
5. **Complete the link → card → button flow.** Reuse canonicalization, per-user duplicate detection, extraction and summarization. Send the result to the initiating chat and save the provider’s returned card ID. Dispatch `interactiveButtonsResponse.selectedId` only after matching the original card ID, chat, user and offered action. Reuse `triage` and `laterDate` for Favorite, Later and Done. A standalone action word gets a hint. A failed card send leaves the saved item intact. On the preview phone, send two links and tap **Favorite** on the older card, **Later** on the newer one and **Done** on a third. Check each result on the website and replay a tap.
6. **Bring over the remaining chat features.** Add forwarded captions, screenshots and image documents, questions over saved items, quoted notes, optional reaction shortcuts, sharing, and `/help`, `/next`, `/digest` and `/listen`. Use the existing safe image fetch path, byte limit and file signature checks. Test MP3 upload using the configured media URL. Respect each user’s audio mode and the environment override. Consume a paid approval once for an item still awaiting audio and verify its spend row. Exercise unavailable media, failed sends, missing optional keys, and empty or changed reactions.
7. **Enable scheduled WhatsApp delivery.** Update `activeUsers()`, `lib/daily.ts` and the digest route. Select the sole linked channel or use `SIFT_CHANNEL` when both are linked. Keep morning maintenance such as waking snoozes and backfilling embeddings independent of provider availability. Retain the provider message ID and the items named in each pending send. Apply picked, warned, resurfaced and digest timestamps once on a matching delivered/read status. Verify that late receipts respect newer item decisions and that a failed or unconfirmed warning cannot start the archive clock. Test disconnected and reconnected instances, duplicate and out-of-order statuses, and the admin state alert.
8. **Release the self-hosted integration.** Document signup, linking the number, secrets, registration, schedule choice and troubleshooting in `docs/configuration.md` and `SETUP-WITH-AN-AGENT.md`. Update the README, Settings and agent guidance. Run typecheck and unit tests for each change, DB tests for schema and query changes, and a production build before rollout. Verify the existing Telegram save and tap flow with WhatsApp disabled. Apply additive migrations before deploying code that reads them. Register the production webhook after deployment, verify the pilot milestone, then enable scheduled sends once delivery receipts pass. For rollback, restore the prior webhook settings, route dual-linked users’ schedules to Telegram and retain saved items and additive tables.
9. **Roll out hosted accounts.** Confirm the plan’s chat limits and pricing, support per-user link codes in the hosted admission flow, and update the hosted security checklist and privacy notice for Green-API’s access to messages and media. Verify two-user isolation, account deactivation, chat reassignment, cleanup, masked operational logs and behavior under the shared number’s send queue. Check button rendering on both iOS and Android before widening access.

## What it costs

| Who | Green-API plan | Price | Limit that matters |
|---|---|---|---|
| A self-hoster (one user) | Developer | $0 | 3 chats in total, 1 instance. One user is one chat. |
| The hosted app | Business | $12 a month per number (listed monthly price per instance) | Chats unlimited |

[Official plan limits](https://green-api.com/en/docs/about-tariffs/) · [Business pricing](https://green-api.com/en/)

On the free plan Green-API only passes on messages from 3 chats, so the hosted app cannot use it: a fourth
person would never reach the bot. Both plans also need a number and a phone that stays charged and online
(Green-API sells "handset hosting" as the alternative; price not checked).

## Decisions

| Question | Decision | Why |
|---|---|---|
| Service | Green-API | HTTP in, webhooks out, no server of our own. |
| Number | A dedicated number for the bot | A ban then costs that number, not anyone's own WhatsApp. |
| Triage | Put **Favorite**, **Later** and **Done** buttons on each item card. Later snoozes until Saturday. | In the phone test, typing `Keep` in the composer produced a standalone message with no item reference. Tapping a labeled action needs no swipe or typed reply. |
| Other actions | Include the SiftLater item link in the body for Drop, other snooze dates and changing a decision. | Green-API’s beta reply-button method allows three buttons and one selection per message. The item link also works on clients that omit the buttons. |
| "Sifting…" note | The bot reacts 👀 to the user's message, then sends the item card in the same chat | No message to edit later (edits are capped at 100 a month on the free plan, and at 15 minutes). |
| Which chat gets the morning run and digest | WhatsApp when it is the only chat linked; with both linked, `SIFT_CHANNEL` (`telegram` by default) | One setting, so a trial can run with Telegram still doing the scheduled sends. |
| Linking a chat | The user enters their WhatsApp number, the user taps Connect in the request, and the bot confirms the connection | A link carrying someone else's code must not attach your chat to their account. The hosted version's security checklist asks the same of Telegram. |
| Polls instead of reactions | No | Each card would need a second message. |

## How the pieces map

| Telegram today | WhatsApp through Green-API |
|---|---|
| `x-telegram-bot-api-secret-token` header | `Authorization: Bearer <token>`, the `webhookUrlToken` we set |
| `update_id` in `tg_seen` | `idMessage` in a new `wa_seen`. Changing a reaction produced a new event ID in the phone test. |
| `users.tg_chat_id`, a number | `users.wa_chat_id`, a string such as `9725…@c.us` |
| `/start <code>` from a `t.me` link | Enter a number in SiftLater, then tap Connect in the WhatsApp message |
| HTML (`<b>`, `<i>`, `<a>`) | `*bold*`, `_italic_`, bare URLs |
| Inline buttons under a card | Three native reply buttons, with the item and message kind recorded in `wa_sent` |
| Button tap (`callback_query`) | The selected button ID and original card ID from the incoming notification |
| Item id read from the card's buttons | Item id looked up in `wa_sent` by the message's id (`stanzaId`) |
| Toast after a tap (`answerCallbackQuery`) | The bot reacts ✅ to the card (`sendReaction`). Failures are sent as a message. |
| "Decided" label written into the buttons | The pressed button shows the selection on supported clients |
| `editMessageText` | Not used. Every update is a new message. |
| `sendAudio` (MP3) | `sendFileByUpload` with an `.mp3` file name |
| `getFile` download | `fileMessageData.downloadUrl` from the webhook, fetched through `safeGet` |
| `sendChatAction` typing | Skipped |

### Card actions

Use `sendInteractiveButtonsReply` with the item link in the body and a stable ID for each button. On a tap, look up the original message in the linked user's chat and accept only an action offered on that message. The pilot includes a random per-card reference in each button ID. This lets it recover the provider message ID from the outgoing journal after an interrupted send. On the test phone, Green-API sent `interactiveButtonsResponse`. Its `selectedId` identified the button and its `stanzaId` matched the ID returned when the card was sent. [Green-API button method](https://green-api.com/en/docs/api/sending/SendInteractiveButtonsReply/) · [Example tap](https://green-api.com/en/docs/api/receiving/notifications-format/incoming-message/InteractiveButtonsReply/)

A standalone action word such as `Favorite` gets a short hint to tap the button on the intended card. Leave all items untouched. Reactions and explicit quoted replies are optional shortcuts. Match quoted command words case-insensitively and preserve the original text for notes.

| On a card | Means |
|---|---|
| **Favorite** button, ❤️, ⭐ or quoted `favorite` (also accepts `keep`) | Add to Favorites |
| **Done** button, 👍 or ✅ | Done |
| **Later** button, 🙏 or ⏰ | Later, back on Saturday (the default the Telegram button uses) |
| 😢, 👎 or ❌ | Drop |
| Reply `tomorrow`, `saturday` or `week` | Later, until then |
| Reply `listen` / `share` | Same as the Telegram buttons |
| Reply with anything else | Added as the note, as today |

| On another message from the bot | Means |
|---|---|
| Tap **Watch for about 1 cent** on the audio question | Approve the paid audio |
| Tap **Connect** on the link question | Link the chat |

Changing a reaction applies the new decision. Removing one does nothing. `/next`, `/digest` and `/help` work
as typed commands, and `/listen` replaces the "Listen to the top five" button.

The "Last call" list and the digest name several items, so a reaction on them cannot say which one it
means and does nothing. Their legend says to send `/next`. The morning run stays one card per item for the
same reason.

A 👍 on a card must never count as paying for audio or as linking a chat. That is why `wa_sent` records what
kind of message each one is, and an approval button works only on its own outstanding question.

## Message processing

The Telegram and WhatsApp routes each parse their own payloads. Shared handlers take the authenticated user, channel, destination chat and optional reply target together. Telegram can edit its acknowledgment. WhatsApp sends a new button card. For a web share or bookmarklet save in `app/actions.ts`, use the user's linked notification channel. An explicit retry in a chat always replies in that chat.

Build outgoing messages from trusted actions and escaped text. Only links created by SiftLater may become clickable. Check exact site-origin matches, neutralize bare domains in outside text, and keep long digests readable with item titles and a single site link. Validate this on a phone before sending real summaries.

What `handleWhatsApp` reads from `messageData`, by `typeMessage` (field names from the docs):

| `typeMessage` | Text | Also |
|---|---|---|
| `textMessage` | `textMessageData.textMessage` | |
| `extendedTextMessage` (a message with a link) | `extendedTextMessageData.text` | `isForwarded` |
| `quotedMessage` (a reply) | `extendedTextMessageData.text` | Replied-to id in `extendedTextMessageData.stanzaId` |
| `interactiveButtonsResponse` (observed Keep tap) | `interactiveButtonsResponse.selectedId` identifies the action | `interactiveButtonsResponse.stanzaId` identifies the original card |
| `imageMessage`, or `documentMessage` with an image type | `fileMessageData.caption` | `fileMessageData.downloadUrl` |
| `reactionMessage` | The emoji, in `extendedTextMessageData.text` | Target id in `quotedMessage.stanzaId` |

### Linking

1. On a phone or computer, the user enters their WhatsApp number with its country code in Settings or the inbox and chooses **Send WhatsApp message**.
2. The bot sends one message naming the account, with a **Connect** button. It records the provider message ID in `wa_challenges`. A new request supersedes that account's previous request and leaves other accounts' requests alone. The account can send one request per minute and five per day. A number that is already linked gets a notice in place of the prompt, and the site answers the same either way.
3. A tap on **Connect** on that message, from the same chat, within ten minutes, links it and uses up the code. A
   chat belongs to one user at a time, as on Telegram. The owner's `WHATSAPP_LINK_CODE` works only while
   the owner has no WhatsApp chat linked.
4. After a successful tap, the bot confirms the connection in the same chat and invites the user to send their first link.
5. **Disconnect** on the Settings page, or `/disconnect` sent in the chat, unlinks it. The chat's way out matters most: someone who tapped Connect on another person's request cannot sign in to that account.

An unlinked chat that sends anything else gets no reply. An older question is ignored; the user starts a new request from Settings or the inbox.

### Storage and retries

- `users` holds a unique WhatsApp chat ID and a separate one-time link code for each hosted user. Validate the current code, account and same-chat challenge when confirming. An active account may have both channels linked.
- `wa_sent` records the instance, chat and provider message ID, recipient user, message kind, allowed actions, and item or items involved. Carry the known user ID from the send operation. A lookup for a card action must match the current active user and linked chat. Only a pending link challenge is looked up before the chat belongs to a user. Keep old item cards actionable while their item and ownership still exist.
- `wa_seen` tracks each inbound message by instance and event ID with processing state. Use a recoverable claim and retain only the input needed to complete pending work. A duplicate completed event can return success immediately. If accepting work fails, return a retryable response. Recover interrupted claims through a retry runner, which works through the waiting events and drops one that was started five times without finishing. For multi-link saves, track each link’s progress. Reconcile uncertain sends or paid calls before repeating them.
- A scheduled message may have several status updates for the same provider ID. Track their transitions separately from inbound message deduplication. Match the receipt to the pending send and apply the user-scoped bookkeeping once. Test a receipt arriving before its send record is persisted.
- Exercise new queries with two users, the restricted application role and the project's additive migration order. Use the existing cache invalidation path for writes visible on the item page.

### Settings

Read settings through `lib/config.ts`. Text and button pilot credentials are the API URL, instance ID, API token and webhook token. Use the bot number to prevent connecting it to itself. Self-hosted linking also needs the owner’s link code. Gate file uploads separately on the media URL. Settings should show which capability is ready.

| Setting | For |
|---|---|
| `GREEN_API_URL` | The instance's API address from Green-API's console |
| `GREEN_API_MEDIA_URL` | The instance's media address, for file uploads |
| `GREEN_API_INSTANCE` | The instance id |
| `GREEN_API_TOKEN` | The instance's API token |
| `GREEN_API_WEBHOOK_TOKEN` | A long random value of our own. Green-API sends it back on every webhook. |
| `WHATSAPP_NUMBER` | The bot’s own number with country code |
| `WHATSAPP_LINK_CODE` | Self-hosted only: the owner's link code. Same shape rule as `TELEGRAM_LINK_CODE`. |
| `SIFT_CHANNEL` | `whatsapp` to send scheduled messages there when both chats are linked |

The registration script sets the exact public webhook URL and token, incoming and state notifications, and the configured send delay. Capture the previous settings for rollback without logging tokens. Registration also enables outgoing API, outgoing phone and delivery status notifications. Use the test instance with one webhook destination at a time and stop queue polling when switching to push delivery.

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
- **Delivery drives expiry.** A successful API call puts a message in Green-API’s queue. For scheduled messages, start the relevant clock only after a matching delivery receipt. Use the warning delivery time and the exact items named. Keep an unavailable number from delaying other users’ morning work.
- **A reply quotes only the message that just arrived.** A wrong `quotedMessageId` returns 200 and the
  message is never delivered.
- **Paid audio stays on-demand.** In ask mode, consume the approval button once on the outstanding audio question.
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

## Phone evidence and remaining provider checks

On the test phone, 👍 and ❤️ referenced the sent card and had distinct event IDs. Removing the reaction produced an empty emoji. Typing `Keep` into the composer produced plain text with no target. Using WhatsApp’s Reply gesture produced a quoted `Keep` with the correct card ID. These observations came from the HTTP notification queue. A YouTube Short shared from the test chat arrived as an `extendedTextMessage` containing the link. SiftLater’s canonicalizer and classifier recognized it as a YouTube Short.

The same chat received a native card with three actions. Tapping the star button (then labeled **Keep**) returned the exact button ID in `interactiveButtonsResponse.selectedId`. Both `interactiveButtonsResponse.stanzaId` and `quotedMessage.stanzaId` matched the sent card ID.

| Unknown | Why it matters |
|---|---|
| On the free plan, how are the 3 chats chosen, and can a stranger who messages the bot take a slot? | It decides whether "free for a self-hoster" really holds. |
| Does Green-API retry after a non-200, and how fast must we answer? | Docs say only "every minute, for 24 hours". |
| Can `senderData.chatId` arrive as `…@lid` without lid mode, and can it change later? | A changed id would silently unlink a user. Docs describe a `newChatId`. |
| What host serves `downloadUrl`, and how long does it live? | The image fetch, and whether it counts against the 500 downloads. |
| Does an `.mp3` sent with `sendFileByUpload` play inline? | Listen. The docs do not mention voice notes. |
| Can the bot react (`sendReaction`) to its own message and to the user's? | The 👀 ack and the ✅ mark. |
| What does WhatsApp link by itself (`next.js`, `evil.com`, IPs), and does a zero-width space stop it? | The link rule. |
| Does `isForwarded` mark a forwarded post reliably? | A forwarded post's text should not become the user's note. |
| Do button taps carry the same fields across iOS and Android? | Keep was verified on one phone. Check the other clients before broader rollout. |
| Does the free plan expire? | Green-API's pages do not say. |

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

The shared save and triage operations in step 1 apply to all three providers.
