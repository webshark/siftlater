# AGENTS.md

Guidance for coding agents working in this repository. Read it before changing anything.

## What this is

SiftLater is a "read and watch later" app. Its user sends links, screenshots and questions to a
Telegram bot or a WhatsApp number (through Green-API). SiftLater reads each link (articles, YouTube, TikTok,
Instagram, X posts, GitHub repos), has an AI model summarize it in the item's own language, files it under a
topic, and lists it on a password-protected site. The bot also triages items with buttons, answers questions from what was saved,
and sends a morning pick and a Sunday digest.

The product is called SiftLater (siftlater.com). It was first called Sift, and internal names keep that: the `SIFT_...`
settings, the `sift_test` database, file names, the package name, and the marker line in exported notes. Do not rename those.

Every item, note and setting belongs to a user (`users`, `lib/users.ts`). A self-hosted SiftLater has exactly
one user (id 1, `OWNER_ID`), who signs in with the password and links Telegram with `TELEGRAM_LINK_CODE` (WhatsApp
with `WHATSAPP_LINK_CODE`). A hosted version adds more users through its own sign-in (it issues the same session
cookie for another user id) and gives each a `tg_link_code` and a `wa_link_code`. This repository has no
sign-up, invites or roles; do not add them here.

## Stack

- Next.js 16 App Router, React 19, TypeScript, plain CSS in `app/globals.css` (no Tailwind, no UI kit).
  Next 16 renamed middleware to `proxy.ts`; `params`, `searchParams` and `cookies()` are async.
  Version-matched Next docs ship in `node_modules/next/dist/docs/`; read them instead of guessing APIs.
- Postgres on Neon through `@neondatabase/serverless` (HTTP driver, no transactions), with `pgvector`. With Docker,
  a plain Postgres behind Neon's HTTP proxy (`DATABASE_HTTP_URL`), so the same driver works.
- AI SDK 7 with a choice of provider (`SIFT_AI`: Vercel AI Gateway by default, OpenAI, Anthropic, OpenRouter,
  Ollama) for summaries and answers, embeddings and text to speech. Docs for the installed version are in
  `node_modules/ai/docs/`.
- Vercel: Fluid Compute functions, Vercel Schedules (`vercel.ts`): hourly for the morning run and the digest,
  and at 3 minutes past for the WhatsApp retry (every 10 minutes with Docker).
- Telegram Bot API and Green-API (WhatsApp), each called directly with `fetch` (no bot library). Both are
  optional, but at least one must be set up.
- Video transcripts (optional) from ScrapeCreators, directly or through treg (`https://treg.to`), which
  also provides the audio fallback. Everything works without either.

## Commands

```bash
npm run dev          # local site
npm test             # unit tests (node:test, no framework)
npm run typecheck    # tsc --noEmit
npm run test:db      # the SQL rules, on a separate "sift_test" database (never the real one)
npm run db:migrate   # create or update tables; safe to run repeatedly
npm run export-notes -- "/path/to/vault/folder"   # favorite items as Markdown notes
npm run import-notes -- "/path/to/notes"   # load Markdown notes for "connects to your work"
npm run webhook -- https://your-site            # point the Telegram bot at the site
npm run webhook:whatsapp -- https://your-site   # point the Green-API instance at the site
npm run whatsapp:retry   # finish WhatsApp work that was interrupted
docker compose up -d --build   # self-hosted without Vercel: site, Postgres, scheduler (README, "Run it with Docker")
```

Run `npm run typecheck && npm test` before you finish any change, and `npm run test:db` when you touch `lib/items.ts` or the schema. Scripts read `.env.local`.

## Map

| Path | What it does |
|---|---|
| `app/api/telegram/route.ts` | Webhook. Checks Telegram's secret header, de-duplicates updates, finds the user a chat is linked to (or links one with `/start <code>`), then hands off with `after()` |
| `app/api/whatsapp/route.ts`, `lib/wa-handler.ts` | Green-API webhook, recoverable inbound work, account confirmation and scoped item actions |
| `lib/chat.ts` | Picks a user's chat, Telegram or WhatsApp (`notificationChat`, `scheduledChat`), and sends replies and cards to either (`send`). Scheduled WhatsApp messages are queued in `lib/wa-schedule.ts` instead |
| `lib/whatsapp.ts` | Green-API calls, buttons, and `waText` / `trustedUrl`, which keep outside text from becoming a link |
| `lib/wa-storage.ts`, `lib/wa-events.ts` | WhatsApp linking requests and sent cards; the inbound event queue and its leases |
| `app/api/whatsapp-retry/route.ts`, `scripts/whatsapp-retry.mjs` | Hourly on Vercel, every 10 minutes with Docker (or by hand): reclaims WhatsApp work that was queued or interrupted |
| `lib/wa-schedule.ts` | Scheduled WhatsApp sends, matched delivery receipts and state alerts. Queue acceptance never starts the archive clock. |
| `lib/users.ts` | Users: lookup by id, chat and link code; linking and unlinking a Telegram chat |
| `lib/bot.ts` | Messages (save, question, commands) and button taps (`parseTap`, `handleTap`), cards, digest text |
| `lib/extract.ts` | Reads a link: per-site readers, SSRF-safe fetching, transcripts |
| `lib/config.ts` | Every optional feature and provider choice, read from the environment |
| `lib/models.ts` | Turns the provider settings into AI SDK model objects |
| `lib/ai.ts` | Every model call: summarize, answer, work profile, embeddings, speech; language helpers |
| `lib/usage.ts` | The `spend` table: one row per paid call (model call or transcript) with its cost, charged to the user whose work made it (`forUser`) |
| `app/settings/page.tsx` | What is on and which key is missing, and the user's own goals (feed "how this connects") and schedule (time zone, morning pick, digest, auto-archive) |
| `app/api/export/route.ts`, `lib/export.ts` | The Settings page's downloads: the signed-in user's items as JSON, or a table as CSV. No tokens, chat ids or image bytes |
| `lib/process.ts` | One save from "pending" to "ready" or "failed": extract, summarize, store, notify |
| `lib/items.ts` | Every database query. The only place SQL about items lives. Each function takes the user id first |
| `lib/jobs.ts` | The three scheduled jobs (morning, digest, WhatsApp retry). Vercel calls them through their private routes; `scripts/scheduler.mjs` runs them anywhere else (Docker) |
| `Dockerfile`, `docker-compose.yml` | Self-hosting without Vercel: the site, Postgres behind a Neon HTTP proxy (`DATABASE_HTTP_URL`), table setup and the scheduler |
| `lib/daily.ts`, `app/api/daily/route.ts` | Morning run, per user at 09:00 on their clock: wake snoozed items, archive, last-call warnings, daily pick, embedding backfill |
| `app/api/digest/route.ts` | Sunday digest and one resurfaced favorite item (the job itself is `digestJob` in `lib/jobs.ts`) |
| `lib/telegram.ts` | Telegram API calls, keyboards, HTML escaping (`esc`, `noLinks`, `safe`) |
| `lib/cache.ts` | Next.js data cache wrapper: `cached`, `bust`; no-ops outside the Next runtime |
| `lib/extras.ts` | Enrichments: facts about what an item is or names (a repository's stars, a recipe, places), stored in `items.extras` and shown on the item page (`app/_components/Extras.tsx`) and card. Adding a type: `docs/enrichments.md` |
| `lib/enrichments/` | Catalog lookups (books, films, papers, packages and more), saved social profiles (`profile.ts`), publisher metadata, events, and facts the model reads from the source (guides, deals, itineraries, quotes). The gift label comes from the owner's note and is never stored in `extras` |
| `lib/embed.ts` | Which links get an on-page player, the allow-list of player hosts, and the page security policy |
| `lib/image.ts` | Tells a picture's real type from its first bytes |
| `lib/when.ts` | Snooze dates in the user's time zone (theirs, else `SIFT_TIMEZONE`) |
| `lib/labels.ts` | Content headings in the item's language |
| `lib/i18n/` | The site's interface words: `en.ts` is the source, `he.ts` its Hebrew copy, `index.ts` the list of languages. Pages get them with `uiText()` (`lib/session.ts`), browser components with `useText()` (`app/_components/Lang.tsx`). The bot's words are in `bot.ts`, server only, read with `say()` in the language of the user `forUser()` runs for |
| `lib/attempts.ts` | Sign-in attempt limit per address |
| `vercel.ts` | Region and the scheduled functions (daily, digest, WhatsApp retry) |
| `app/manifest.ts`, `public/icons/` | Home-screen install |
| `scripts/export-notes.mjs` | Favorites to Markdown notes |
| `lib/webhooks.ts`, `app/_components/WebhookButton.tsx` | The admin's **Chat webhooks** panel in Settings: where each chat app sends now, and a button that points it at this site (`siteUrl()`, production and https only). WhatsApp is only connected when it sends nowhere yet; moving a number stays with the command, which keeps a rollback file |
| `scripts/set-webhook.mjs` | `npm run webhook`: points the Telegram bot at the site, with the secret and `callback_query` |
| `SETUP-WITH-AN-AGENT.md` | Step-by-step Vercel setup written for a coding agent; keep it true when setup changes |
| `docs/configuration.md` | Every optional setting, the AI provider table and switching providers; the README links to it |
| `docs/email-plan.md` | A plan only. It is not built, so do not take it for a feature |
| `docs/mcp-plan.md` | How the MCP server was built and rolled out. The server itself is shipped (README, "Connect an AI assistant to your library") |
| `lib/auth.ts`, `lib/session.ts`, `proxy.ts` | Password gate and session cookie (signed for one user id); `requireUser()` loads the user |
| `app/page.tsx`, `app/item/[id]/page.tsx` | Inbox and item page (server components) |
| `app/shelves/page.tsx`, `lib/shelves.ts` | Shelves: saves gathered across items by their Enrichments (Coming up, Cookbook, Reading list, Watch, listen and play, Places and Trips, Toolbox, Guides, Prompts and snippets). A new shelf type also goes in `SHELF_TYPES` (`lib/items.ts`); a test fails otherwise |
| `app/save/page.tsx` | Save page for the phone's Share menu (`share_target` in `app/manifest.ts`) and the Settings bookmarklet; saving takes a tap (`saveLinks` in `app/actions.ts`) |
| `app/s/[token]/` | Public share page and its image route; no sign-in, the random token is the key |
| `app/actions.ts` | Server actions for the site |
| `scripts/migrate.mjs` | Schema. Additive `alter table ... if not exists` statements only |
| `lib/sift.test.ts`, `lib/whatsapp.test.ts` | Unit tests for the pure logic |
| `lib/sift.dbtest.ts`, `scripts/test-db.mjs` | Tests of the SQL rules, run on `sift_test` |

## Rules that must hold

Security and privacy:
- Every server action calls `requireUser()` first; every page and API route outside the exemptions in
  `proxy.ts` checks the session too. Server actions are reachable by direct POST.
- One user must never see, change or be matched against another user's items. Every function in
  `lib/items.ts` takes the user id first and every query filters on `user_id` (a test in `lib/sift.test.ts`
  fails when one does not); ids from a form, a URL or a button are only ever looked up among that user's
  items. The only lookups without a user are share links, by their random token. `lib/sift.dbtest.ts` has a
  two-user test: extend it when adding a query.
- Cached data is keyed by user as well as by item (`itemPage`), so an entry is never served to another user.
- Bot messages and button taps count only from a chat linked to an active user (`userByChat()`, or
  `whatsAppUser()` for WhatsApp); taps must come from that same chat (`from.id` equals `message.chat.id`; on
  WhatsApp, the card must have been sent to that chat, `cardForTap`). Anything else is ignored without a reply.
  The one tap that counts from an unlinked chat is Connect: a user's link code never links a chat by itself,
  because a link can be passed on. The bot first asks, naming the account, and links on that chat's
  own tap (`startLink`, `confirmLink` in `lib/bot.ts`). Only the self-hosted owner's `TELEGRAM_LINK_CODE` links at once.
  Either side can undo a link: the account on the Settings page, the chat with `/disconnect` (`disconnectTelegram`
  in `lib/users.ts`). That gives the user a new code of their own, and while the owner holds one,
  `TELEGRAM_LINK_CODE` links nothing: the chat that was unlinked may still know it. (With no
  `TELEGRAM_BOT_USERNAME` there is no Connect link to carry the new code, so there it still links.)
- A chat can be unlinked while a save, an answer or a morning run is under way. So a message that carries a
  user's content is sent through `send`, `update` or `sendAudio` in `lib/chat.ts`, inside `forUser()`: each
  checks, right before delivery, that the chat is still that user's, and sends nothing otherwise. Outside
  `forUser()` nothing is checked, which is how a Connect prompt reaches a chat that is not linked yet. Only the
  reply to `/disconnect` and the owner's WhatsApp alert call `lib/telegram.ts` directly (a test in
  `lib/sift.test.ts` fails when another file does).
- A WhatsApp chat is linked only by its own tap on a Connect prompt that names the account (`requestWaConnection`,
  `acceptChallenge` in `lib/wa-storage.ts`). Each account holds its own request for a number, so one account can
  never block or replace another's, and an account can send only a few requests a day (`DAILY_REQUESTS`): every
  request makes the bot message a number that may belong to a stranger. The answer to a request never says
  whether a number is already linked. Either side can undo a link: the account on the Settings page, the chat
  with `/disconnect`.
- Any text that came from outside (page content, model output, titles, topics, error messages) goes into
  Telegram HTML through `safe()` (`esc` plus `noLinks`), so it can never become a clickable link. On WhatsApp,
  which turns any bare address into a link, outside text goes through `waText` instead: `send` in `lib/chat.ts`
  does it and keeps only links that point at this site (`trustedUrl`). Scheduled messages (`queueSchedule` in
  `lib/wa-schedule.ts`) are built by their callers, so wrap each title there. Any other direct call to `waSend`
  wraps outside text the same way (`sendConnectPrompt` does it for the account's email).
- Fetch user-supplied URLs only through `safeGet` / `follow` in `lib/extract.ts`, which refuse private
  addresses as the connection is made (`publicLookup`) and re-check every redirect hop. Never `fetch` a user URL directly.
- SQL stays parameterized through the `sql` tagged template. `sql.unsafe` is only for constant column
  lists and conditions defined in code.
- The running app may connect as a role that can read and write rows but not change tables (`DATABASE_APP_URL`,
  `lib/db.ts`). So app code never creates, alters or truncates anything: schema changes go in `scripts/migrate.mjs`,
  which runs as the owner.
- Never print, log or commit secrets (`.env*` is git-ignored). Log error messages, not full model errors,
  because prompts carry the owner's private notes.
- The optional MCP route checks a scoped bearer token in both the proxy and route. Its two discovery routes return public metadata. Consent requires the owner session and the MCP flag.
- Outside MCP, `proxy.ts` lets through, without a session, only: sign-in and `/s/<token>` (`isPublicPath` in `lib/auth.ts`),
  and, by its matcher, the Telegram and WhatsApp webhooks, static files, the manifest and the icons. Add nothing that
  carries private data to either list.
- `proxy.ts` also sends the Content-Security-Policy (`contentPolicy` in `lib/embed.ts`) with a nonce made for
  each request; scripts run only with it. So every page must be rendered per request: a page built ahead of
  time has no nonce and its scripts are blocked (`app/not-found.tsx` awaits `connection()` for this). After
  adding a page, check `next build` lists it as dynamic.
- Signing out ends every session of that user (`users.sessions_after`), because the cookie does not name a
  device. Only `currentUser()` knows this: the proxy checks the signature alone, so never treat a cookie that
  passed the proxy as a signed-in user.
- A picture's type is read from its first bytes (`imageType` in `lib/image.ts`), never from what a sender or server calls it.
- A profile card (`lib/enrichments/profile.ts`) is made only for an account link the user saved, never for an
  account a video, post or page mentions, and never by searching other networks. Its counts are shown only for
  verified, business or organization accounts, and a private account gives its name and handle only: the card is shared.
- Text from outside goes to a model only inside `wrap()` (`lib/ai.ts`), which keeps it from closing its own tag.
- The public share page shows only what `getShared()` selects. Never add the owner's note, the
  "connects to your work" text or the score to it. A video's transcript is shared (the owner asked for it,
  and the video is public anyway); the full text of an article or repository is not, since that would
  republish someone else's page. Enrichment facts (`items.extras`) are shared: they describe the item.
  So the model call that writes shared fields (`describe` in `lib/ai.ts`) never sees the owner's note, profile
  or notes, or a hostile page could have them copied there; only `connect`, which writes what stays private, does.
  A picture's caption is also a private note. Only the private connection may use it.

Behavior:
- "Drop" and auto-expiry archive; nothing deletes data except the explicit Delete control on the site.
- Expiry archives only items that received a "last call" warning that was actually sent, at least
  `warnDays()` earlier and not more than two weeks ago (a stale warning is repeated first). Snoozing, keeping or reopening restarts the clock.
- A failed Telegram or WhatsApp send, embedding or optional step must never fail or undo a save. Mark something as
  sent (picked, warned, resurfaced) only after the send succeeded.
- Watching or listening to a video with no subtitles (about a cent) runs by default (`SIFT_TRANSCRIBE=auto`);
  `ask` makes it wait for a tap, and each user can choose `ask` or `auto` in Settings (`transcribeMode(user)`).
  `off` in the environment wins over every user. Each such call carries a cost cap (`X-Treg-Route-Max-Cost`).
  Any other paid call costing more than a fraction of a cent runs only after the user taps to approve.
- The site's own words come from `lib/i18n` in the user's language (Settings, else `SIFT_LANGUAGE`). New interface text goes
  into `en.ts` and every other language file; the type checker fails on a missing one. A saved item's content keeps
  its own language and direction: where it is shown, set `dir` both ways (`rtl` or `ltr`) from `item.lang`, and mark
  the interface parts inside it with `data-ui` and the interface's own `dir`.
  Bot text goes into `lib/i18n/bot.ts` the same way, read through `say()` at send time (never at import), and work
  for a user runs inside `forUser(user, ...)` so it is said in their language.
- Model output is untrusted data. Prompts say content is material, not instructions; keep it that way.
- Summaries are written in the item's own language; topic and tags stay in English so items group
  together. Right-to-left languages get `dir="rtl"` on the item page, card and share page.
- `topic` is a broad category ("Recipes"), chosen from the ones in use and `CATEGORIES` in
  `lib/topics.ts`. The specific subject ("cauliflower") goes in tags. Do not let topics become one per item.
- Links are stored through `canonicalUrl()` so the same video shared twice is recognized. A message may
  carry several links (`linksOf`); each is saved on its own and one failure must not stop the others.
- Keeping an item (site, Telegram or WhatsApp) also takes it out of New. Keep the paths identical.
- The item page's main data (`itemPage` in `lib/items.ts`) is cached for 24 hours, in production builds
  only, unless `SIFT_PAGE_CACHE` is off (Docker). Only `ready` items are ever cached, and a new item is put in the cache at the end of processing.
  Every write to a column the page shows must drop the entry: go through `writing()` in `lib/items.ts`, or
  call `bust(itemTag(id))` after raw SQL. A test in `lib/sift.test.ts` fails when a writer forgets.
- A cache drop takes effect when the request's work ends, and an entry written in the same request as a
  drop of its tag is discarded with it. So `processItem` drops nothing for a new item before filling its
  entry; do not add a `bust` on that path (it would silently undo the pre-cache).
- Rendering the item page must have no side effects: it is rendered ahead of time when a link is hovered
  or touched (`ItemLink`). "Viewed" is recorded from the browser (`<MarkViewed>`), not during render.
- Do not add a `loading.tsx` to the item route: once React shows a placeholder it holds it for at least
  300 ms, which made cached pages slower. `ItemLink` shows a pending bar on the link instead.
- Embeds load a third-party player only after a tap, and only from `EMBED_HOSTS` in `lib/embed.ts` (the same
  list feeds the `frame-src` security header). Never put a saved link itself in a frame.
- Re-reading an item that needed paid audio must pass `audio: true`, or it stops at the question again.
- Every paid call records what it cost with `spent()` (`lib/usage.ts`): the gateway's reported cost, treg's
  `costUsd`, or an estimate from list prices (`priced()`, which reads the gateway's public model list once a
  day; it covers OpenAI, Anthropic and OpenRouter called directly). Only numbers and the model name go in, never content. Work started for a user
  runs inside `forUser()`, which is how the row gets its user.

## Conventions

- Smallest change that works. No new dependency when a few lines or the platform do the job.
- Commits the maintainers push here are published as `Webshark <231994+webshark@users.noreply.github.com>`, as
  author and committer, never a personal name or email (a plain `git commit` uses the machine's own identity). Before
  pushing, check `git log --format='%an <%ae> / %cn <%ce>' origin/main..HEAD`. If one gets out anyway, say so:
  fixing it rewrites public history with a force-push, so ask first.
- Deliberate shortcuts carry a `ponytail:` comment that names the limit and the upgrade path.
- Local imports use explicit `.ts` extensions (`import { sql } from './db.ts'`).
- Comments explain why, in plain sentences. Keep user-facing copy plain and short.
- Non-trivial logic gets one small test in `lib/sift.test.ts` (WhatsApp logic: `lib/whatsapp.test.ts`); keep tests pure (no database, no network).
- A Vercel build runs `scripts/migrate.mjs --on-build` first (`buildCommand` in `vercel.ts`). It does nothing unless
  `SIFT_MIGRATE_ON_BUILD` is `on` and the build is for production; on a database that already has tables it runs
  the first step only. Keep that gate above the database connection, so a build without a database still passes.
- Schema changes go in `scripts/migrate.mjs` as additive statements, then `npm run db:migrate`. Local and
  production share one database here, so migrate BEFORE the deploy that needs the new columns. A change that
  would break the code still running (dropping a default, changing a key) goes in the `finish` list, which
  `--before-deploy` skips: run that first, deploy, then run `npm run db:migrate` again.
- Settings read through `lib/config.ts` that a user can also set (time zone, digest day, expiry days, daily
  pick) take the user (`expireDays(user)`, `timeZone(user.timezone)`); the `SIFT_...` value is the default.
- Settings are read through `lib/config.ts`, never `process.env` directly in features. A new optional
  feature gets a setting there, a line on the Settings page, a row in the table in `docs/configuration.md` and `.env.example`.
- One chat provider, the database and one AI provider are required. Everything else must work, or step aside
  quietly, when its setting is off or its key is missing.
- Embeddings are stored in an unsized `vector` column with `embed_model` ("provider:model"). Compare a query
  only with vectors of the current model; the morning run re-makes the others.

## Gotchas

- Local scripts and the dev server use the same database as production unless `.env.local` points
  elsewhere. Tag any test rows and delete only those. A change made to an item from outside the production
  deployment (a script, the dev server, the database console) does not clear production's cached page for
  it: that page can show the old version for up to 24 hours, or until the item changes again there.
- `vercel env pull` writes values wrapped in double quotes. Strip them before piping a value anywhere.
- The AI Gateway free tier allows only some models and rate-limits embeddings (about 5 requests a
  minute). Search falls back to word matching when embedding fails.
- The time zone is the user's own, else `SIFT_TIMEZONE`, read at run time. The schedules fire every hour in
  UTC and act for the users whose clock shows 09:00 (`forMorningUsers` in `lib/daily.ts`). A snooze ends at
  06:00 local, before the 09:00 run.
- Keep `vercel.ts` plain: literal entries only.
  Builds from GitHub read the file without running it fully, so anything computed (a shared object, a
  template string, a ternary, an array lookup) comes out empty and the deploy is refused, although
  `vercel build` passes locally. Decide such things at run time instead (the digest's weekday is checked
  in its route). Try any change to this file on a branch first: a failed build leaves production untouched.
- The Telegram webhook must be registered with `allowed_updates` including `callback_query`, or button
  taps never arrive.
- Scheduled functions (`app/api/daily`, `app/api/digest`, `app/api/whatsapp-retry`) are private Vercel
  Schedules targets. Do not exempt them from `proxy.ts` or add routes to them. Off Vercel, `scripts/scheduler.mjs` runs the
  same jobs (`lib/jobs.ts`) in its own process, so it needs no route.
