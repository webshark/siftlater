<p align="center">
  <img src="brand/sift-logo-640.png" width="88" alt="">
</p>

<h1 align="center">SiftLater</h1>

<p align="center"><b>A self-hosted read-later inbox you fill from Telegram or WhatsApp, summarized by AI.</b></p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/github/license/webshark/siftlater" alt="License: AGPL-3.0"></a>
  <a href="https://github.com/webshark/siftlater/commits/main"><img src="https://img.shields.io/github/last-commit/webshark/siftlater" alt="Last commit"></a>
  <a href="https://www.opensourcealternatives.to"><img src="https://www.opensourcealternatives.to/badge-osa.svg" height="20" alt="As seen on Open Source Alternatives"></a>
</p>

<p align="center">
  <a href="https://siftlater.com/launch.mp4"><img src="docs/media/demo.gif" width="800" alt="The film shows Telegram and WhatsApp saves, then opens café maps and a recipe checklist in SiftLater."></a>
  <br>
  <sub><a href="https://siftlater.com/launch.mp4">Watch the full 43-second film</a>.</sub>
</p>

Send a link or screenshot on Telegram or WhatsApp. SiftLater summarizes it, files it by topic and brings back
up to three saves in the morning. Run it on Vercel or Docker with the AI provider you choose.

**Yesterday** you saved a video about letting people try a product before signup. **This morning** it comes
back in chat. If you’ve added an onboarding goal, the saved page can suggest a next step, like letting visitors
try a sample dashboard. Favorite it, bring it back later or mark it done.

[Try the demo](https://demo.siftlater.com) · [Deploy to Vercel](#deploy-button) · [Run it with Docker](#run-it-with-docker) · [Join the hosted beta waitlist](https://app.siftlater.com/login?join=1)

The demo signs in with the password `siftlater-demo`. It is read-only, with sample saves for a made-up person's goals.

If you’d like to follow the project, give [SiftLater a star on GitHub](https://github.com/webshark/siftlater).

## Quick start

You need a Telegram bot or a linked WhatsApp number, a database and an AI key. There are three ways to set it up:
the [Deploy button](#deploy-button), [a coding agent](#with-a-coding-agent) or [Docker](#run-it-with-docker).

### Deploy button

No coding agent and no terminal: this sets SiftLater up with a Telegram bot, from the browser.

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fwebshark%2Fsiftlater&project-name=siftlater&repository-name=siftlater&stores=%5B%7B%22type%22%3A%22integration%22%2C%22integrationSlug%22%3A%22neon%22%2C%22productSlug%22%3A%22neon%22%2C%22protocol%22%3A%22storage%22%7D%5D&env=SIFT_PASSWORD%2CSESSION_SECRET%2CTELEGRAM_BOT_TOKEN%2CTELEGRAM_BOT_USERNAME%2CTELEGRAM_WEBHOOK_SECRET%2CTELEGRAM_LINK_CODE%2CSIFT_MIGRATE_ON_BUILD&envDefaults=%7B%22SIFT_MIGRATE_ON_BUILD%22%3A%22on%22%7D&envDescription=A%20password%20for%20the%20site%2C%20three%20random%20values%2C%20and%20your%20Telegram%20bot%20from%20%40BotFather.%20The%20link%20explains%20each%20one.&envLink=https%3A%2F%2Fgithub.com%2Fwebshark%2Fsiftlater%23deploy-button)

Before pressing it, create a bot with @BotFather in Telegram (send it `/newbot`) and keep the token and the
username it gives you. Vercel then copies the code to your GitHub account, adds a Neon database, and asks for:

| Name | What to enter |
|---|---|
| `SIFT_PASSWORD` | The password you will sign in with: 12 or more random characters |
| `SESSION_SECRET` | 32 or more random characters |
| `TELEGRAM_BOT_TOKEN` | The token from @BotFather |
| `TELEGRAM_BOT_USERNAME` | The bot's username, without the @ |
| `TELEGRAM_WEBHOOK_SECRET` | 24 or more random letters and digits |
| `TELEGRAM_LINK_CODE` | 24 to 64 random letters and digits |
| `SIFT_MIGRATE_ON_BUILD` | Leave it `on`: each build then creates or updates the database tables |

Make each random value with a password manager's generator (letters and digits only), or with
`openssl rand -hex 24`. Use a different one each time.

When the deploy is done: open the site, sign in, open **Settings** (link at the bottom of the inbox), and press
**Connect** under **Chat webhooks**. Then press **Connect Telegram** and send the bot a link.

For WhatsApp, or another AI provider than the Vercel AI Gateway, add the settings from
[Configuration](docs/configuration.md) to the Vercel project afterwards and redeploy. To update later, bring this
repository's new commits into your copy on GitHub; the build updates the tables.

### With a coding agent

A coding agent can do the setup for you. Paste this into Claude Code, Codex, Cursor or another coding agent:

```text
Set up SiftLater for me on Vercel: clone https://github.com/webshark/siftlater and follow
SETUP-WITH-AN-AGENT.md in it, step by step.
```

It clones the code, creates the Vercel project and database, generates the private values, deploys, and
connects your chat. It asks whether you want Telegram, WhatsApp or both. You do the parts only a person can:
signing in to Vercel, creating the Telegram bot or linking the WhatsApp number, pasting your AI key, and
anything that costs money. It runs on Vercel's free plan. To do it by hand, see
[Setup](#setup).

### Run it with Docker

No Vercel and no Neon: the site, its own Postgres and the scheduled jobs (morning pick, digest, WhatsApp retry),
on your own machine or server. You need Docker and the same chat and AI settings as anywhere else.

```bash
# Get the code
git clone https://github.com/webshark/siftlater && cd siftlater
# Make your settings file, then fill it in (see below)
cp .env.example .env
# Start everything
docker compose up -d
```

In `.env`, before starting:

- `POSTGRES_PASSWORD`, `SESSION_SECRET` (32 or more characters) and `SIFT_PASSWORD`, the password you sign in with
  (12 or more; shorter ones are refused). Make each with `openssl rand -hex 24`.
- A chat: a Telegram bot from @BotFather (`TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USERNAME`, and random
  `TELEGRAM_WEBHOOK_SECRET` and `TELEGRAM_LINK_CODE`), or WhatsApp ([Green-API setup](docs/configuration.md#whatsapp)).
- An AI provider: `SIFT_AI` and its key (see below).

This pulls the published image (`ghcr.io/webshark/siftlater`, for x86-64 machines). On an ARM machine such as a
Raspberry Pi, or to run code you changed, add `--build` and it is built from this folder instead.

Changed `.env` later? Run `docker compose up -d` again; it restarts what uses it and keeps your data.

The site is at http://localhost:3000, open to this machine only (`SIFT_PORT` picks another port). Sign-in needs
`localhost` or https: the session cookie is marked secure.
Telegram and WhatsApp must reach the site over https, so put it behind a reverse proxy (Caddy, nginx) or a
tunnel (Cloudflare Tunnel), set `SITE_URL` to that address, and press **Connect** under **Chat webhooks** in
Settings. For the AI, set `SIFT_AI` and its key (`AI_GATEWAY_API_KEY` for the gateway), or point `OLLAMA_URL`
at a model on your own machine. The database lives in the `db` volume; `docker compose down -v` deletes it.
To update: `git pull && docker compose pull && docker compose up -d`, or `git pull && docker compose up -d --build`
if you build your own (the tables are updated before the site starts).

## What it does

<table>
  <tr>
    <td width="50%"><img src="docs/media/telegram.jpg" alt="A link sent on Telegram and one on WhatsApp, each answered with a saved card and its Favorite, Later and Done buttons."><br><b>Save from your chat.</b> Send a link or a screenshot. Words next to the link become your note.</td>
    <td width="50%"><img src="docs/media/inbox.jpg" alt="The inbox page with topic chips and item cards."><br><b>Sorted by topic.</b> A private site, searchable by words and by meaning.</td>
  </tr>
  <tr>
    <td><img src="docs/media/languages.jpg" alt="A Hebrew video and a Spanish recipe, each summarized in its own language."><br><b>In its own language.</b> Each item is summarized in the language it was written in.</td>
    <td><img src="docs/media/one-tap.jpg" alt="A saved card in Telegram marked as a favorite."><br><b>One tap.</b> Favorite, Later, Done or Drop, from the chat.</td>
  </tr>
  <tr>
    <td><img src="docs/media/ask.jpg" alt="A question to the bot and its answer, which links the saved item."><br><b>Ask what you saved.</b> A plain question gets an answer from your items.</td>
    <td><img src="docs/media/morning.jpg" alt="The morning message at 09:00 with today's pick."><br><b>A pick every morning.</b> 1 to 3 items at 09:00, and a last call for the rest.</td>
  </tr>
</table>

- **Your goals:** write a few lines on the Settings page about what you are working on, building or trying to learn (a job, a business, something personal). Each item then says how it helps, with one next step, and the morning pick puts the useful ones first. Have notes in Obsidian or another Markdown folder? Load them too (`npm run import-notes`) for a fuller picture.
- **Save:** send a link or screenshot to the bot. Words next to the link become your note. It is summarized in its own language. Or share a link from Android's Share menu (once SiftLater is on the home screen), or save the page you are on with the bookmarklet on the Settings page.
- **Decide from the chat:** on Telegram every card has Favorite, Later, Done and Drop buttons, plus Listen and Share. On WhatsApp a card has three: Favorite, Later, and either Summary (on something just saved, to read its summary in the chat) or Drop (on a card that already shows it). Reply `favorite`, `later`, `done`, `drop`, `summary`, `listen` or `share`, or react: ❤ or ⭐ for Favorite, 👍 or ✅ for Done, 🙏 or ⏰ for Later, 👎, ❌ or 😢 for Drop. `/next` goes through what is waiting.
- **Add a note later:** reply to any of the bot's cards with a few words.
- **Ask:** send the bot a question in plain words; it answers from what you saved.
- **Every morning (09:00 in your time zone):** items back from Later, a pick of 1 to 3, and a last call for items unopened for about three weeks (they then move to Archive; nothing is deleted).
- **Sunday:** a digest of what is waiting, most relevant first, and one favorite item brought back. `/digest` sends it now.
- **Play it here:** videos, posts and audio from YouTube, TikTok, Instagram, X, Vimeo, Spotify and a few more play on the item page after one tap.
- **Shelves:** one page that gathers what your items hold: Coming up (events, deals ending, application deadlines), Cookbook, Reading list, Watch and listen, and Places by area.
- **Site:** New, Viewed, Favorites, Archive and Everything tabs; search by words and by meaning; a private preview before sharing an item publicly (the Shared chip lists public links); add it to your phone's home screen to open it like an app.
- **Languages:** the site comes in English (the default) and Hebrew, which reads right to left. Each person picks theirs on the Settings page. A saved item keeps its own language and direction, so an English article stays left to right on a Hebrew page and the other way round. See [Languages](#languages).
- **Export:** Settings has two downloads of everything you saved: a JSON file with all the text (summaries, notes, full text) and a CSV for a spreadsheet. Pictures are not included.

### Enrichments

SiftLater adds 33 kinds of Enrichments in both the self-hosted and hosted apps. A recipe gets ingredients
you can tick off. A city guide gets map links. A job post gets the location, salary and application deadline
when listed. A tutorial can give you steps to follow and exact snippets to copy.

Most Enrichments work with public data and your existing AI setup. Add a TMDB token for movie ratings and
where to watch. A Semantic Scholar key is optional for paper lookups.

[All 33 Enrichments and supported links](docs/enrichments.md) · [Provider settings](docs/configuration.md)

## Why I built this

I saved far more links than I ever opened. They piled up in bookmarks, open tabs and a chat with myself, and
the pile got too long to be useful. I wanted one place that reads a link the moment I send it, so I can decide
in a few seconds whether it is worth my time, and that lets the things I never open leave quietly instead of
piling up. It had to run on my own server with the AI model I picked, so it is open source.

## Setup

<img src="docs/media/your-server.jpg" width="640" alt="Your server, your AI model: pick a provider with SIFT_AI, migrate, deploy.">

Three things are required; everything else is optional and can be turned on later.

1. **A database.** Neon Postgres (free plan is enough). On Vercel, add it from the Marketplace and `DATABASE_URL` is set for you. Then run `npm run db:migrate`. When updating SiftLater, run it again **before** deploying the new version: new code can need new columns. Updating from a version without users (before every item had a `user_id`): run `npm run db:migrate -- --before-deploy`, deploy, then `npm run db:migrate` once more, and sign in again (older sign-in cookies stop working).
2. **A chat.** For WhatsApp, follow [Green-API setup](docs/configuration.md#whatsapp). For Telegram, create a bot with @BotFather, then set `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USERNAME`, a random `TELEGRAM_WEBHOOK_SECRET` and a random `TELEGRAM_LINK_CODE` (24+ characters). Point the bot at the site with `npm run webhook -- https://your-site` (it registers the webhook with the secret and the updates the bot needs), or sign in and press **Connect** under **Chat webhooks** on the Settings page. Then press **Connect Telegram**.
3. **An AI model.** Pick one provider with `SIFT_AI` and give it its key: the gateway (the default, no key needed on Vercel), OpenAI, Anthropic, OpenRouter or Ollama.

Plus `SIFT_PASSWORD` (12+ random characters) and `SESSION_SECRET` (32+). `.env.example` lists every setting. The site's **Settings** page (link at the bottom of the inbox) shows what is on, what is off, and which key is missing.

[Configuration](docs/configuration.md) has the rest: what each AI provider can do, switching providers, the
optional features (transcripts, search, Listen, sharing, expiry, the morning pick, the digest, the time zone) and
loading your notes.

## Connect an AI assistant to your library

Ask ChatGPT, Claude Code, or Codex “Which design videos have I saved? Include the original links.” The optional MCP server gives the app you approve read access to your saves, including personal notes and available article text or transcripts.

1. **Enable MCP on your instance.** Set `SIFT_MCP=on` and `SITE_URL=https://saves.example.com`, replacing the example with your own domain. Use the same password and session secret as your SiftLater website. For ChatGPT, the HTTPS address must be reachable from the internet.
2. **Apply the update.** With Docker, put the settings in `.env` and run `docker compose up -d --build`; the migration service prepares the database. On Vercel, set both variables in Production, apply the database migration before deployment (or use the existing migrate-on-build option), and redeploy.
3. **Connect from your assistant.** Open **Settings → Connected apps** on your instance and expand the instructions for your app. The server address ends in `/api/mcp`. In ChatGPT, add a custom MCP server with **OAuth → Dynamic Client Registration**, then install and connect it. In Claude Code or Codex, copy the terminal command shown for that app.
4. **Approve the connection.** Your browser opens your SiftLater site. Sign in and select **Allow read access**. Return to your assistant and try the question above.

Use **Settings → Connected apps → Disconnect** to end one app’s access. Content already returned may remain in the assistant’s conversation. To switch off MCP for the entire instance, set `SIFT_MCP=off` and restart or redeploy. Existing installations default to off. [MCP implementation and rollout notes](docs/mcp-plan.md)

## Languages

The site's own words (buttons, headings, Settings) come in English and Hebrew. English is the default.

- **Choose yours:** Settings, then **Language**. Hebrew turns the whole site right to left.
- **Choose the default** for everyone who has not picked one: `SIFT_LANGUAGE=en` or `he`. The sign-in and share pages,
  seen before anyone signs in, follow the visitor's browser language when the site has it, else this default.
- **The bot too:** Telegram and WhatsApp messages and buttons follow the same choice.
- **What it does not change:** summaries and takeaways keep the language of what you saved, and audio read-outs introduce themselves in English.

Your choice is stored with your account, so run `npm run db:migrate` once after updating to this version.

### Adding a language

1. Copy `lib/i18n/en.ts` to `lib/i18n/<code>.ts`, using the language's two-letter code (`es`, `ar`, `fr`). Rename the export, type it as `Strings` (see `he.ts`), and translate every string. Some entries are small functions, for counts and plurals: keep their arguments and return the sentence your language needs.
2. Set `locale` in it to the language's date format, such as `es-ES`.
3. Add one line to `LANGUAGES` in `lib/i18n/index.ts`: the code, the language's name in itself, and `dir: 'rtl'` for a right-to-left language (else `'ltr'`).
4. Add the bot's words: in `lib/i18n/bot.ts`, copy the `en` block, translate it, and add it to `BOT` at the bottom. Keep WhatsApp button labels short.
5. Run `npm run typecheck`. It fails on any string you missed.

The new language then appears in the Settings menu, and `SIFT_LANGUAGE` accepts its code.

## Commands

Run these from this folder.

```bash
npm run dev            # the site on http://localhost:3000
npm test               # unit tests
npm run db:migrate     # create or update the database tables (safe to repeat)
npm run test:db        # tests of the database rules, on a separate "sift_test" database
npm run import-notes -- "/path/to/notes"          # load a Markdown notes folder for "connects to your work"
npm run export-notes -- "/path/to/folder"         # write every favorite item as a Markdown note
npm run webhook -- https://your-site.vercel.app    # point your Telegram bot at the site
npm run webhook:whatsapp -- https://your-site.vercel.app    # point your Green-API instance at the site
npm run whatsapp:retry                            # finish WhatsApp work that was interrupted
```

## Security

SiftLater is for one person, but it runs on the public internet: the site has a public address and Telegram and WhatsApp (through Green-API) must be able to reach their webhooks. So the sign-in protections matter even with a single user.

- **Use long random values.** `SIFT_PASSWORD` (12+ characters), `SESSION_SECRET` (32+), and 24+ for `TELEGRAM_WEBHOOK_SECRET`, `TELEGRAM_LINK_CODE`, `GREEN_API_WEBHOOK_TOKEN` and `WHATSAPP_LINK_CODE`. Shorter passwords and session secrets are refused, and with a shorter webhook token WhatsApp stays off. Five wrong passwords lock that address out for 15 minutes; the password's length is what stops slower guessing. Treat the two link codes like the password: anyone holding one can connect a chat whenever yours is not connected, so change it if it leaks. (Once you have disconnected Telegram, its code no longer connects anything: the **Connect** link on the Settings page carries a new one.) Self-hosted away from Vercel, put a proxy in front that sets `X-Forwarded-For`; without one, a visitor can write that header and get around the lockout.
- **Set the webhook secret.** Without `TELEGRAM_WEBHOOK_SECRET` the bot answers nothing. With it, only Telegram's calls for your bot are accepted, and only messages from the chat you connected are acted on. To unlink that chat, send it `/disconnect` or choose **Disconnect** on the Settings page. What was saved stays. Connect again from the Settings page: after a disconnect, `TELEGRAM_LINK_CODE` no longer links a chat by itself.
- **WhatsApp checks its own secret.** The webhook accepts only calls carrying `GREEN_API_WEBHOOK_TOKEN`, and messages count only from a linked chat. A link code alone never links a chat: SiftLater first sends a **Connect** button to that chat and links it only when that chat taps it within ten minutes. The chat can leave again with `/disconnect`, and the Settings page has **Disconnect**.
- **Share links are public.** Anyone who has a link can open it, without signing in. It shows the summary, takeaways or checklist, Enrichments such as ingredients and places, and a video's transcript when available. Your note stays private. Screenshots stay private unless you check **Include screenshot** when creating a link on the item page. Stop sharing an item to end its link, or set `SIFT_SHARING=off` to end all of them.
- **Saved content is treated as untrusted.** Pages and transcripts are material for the AI, not instructions to it, and nothing they say becomes a clickable link in the bot. Links are fetched only from public addresses, so a saved link cannot reach your private network.
- **Keep it updated.** Pull new versions and run `npm run db:migrate` before deploying. `.github/dependabot.yml` asks GitHub to propose dependency updates each week.
- **Keys stay in the environment.** The Settings page shows which keys are set, never their values. Do not commit `.env.local`.

Found a security problem? [SECURITY.md](SECURITY.md) says how to report it privately.

## How it fits together

- `app/api/telegram/route.ts` and `app/api/whatsapp/route.ts` (with `lib/wa-handler.ts`) receive chat messages; `lib/bot.ts` decides what to do with them, and `lib/chat.ts` sends the replies to either chat.
- `lib/extract.ts` reads a link; `lib/ai.ts` summarizes; `lib/process.ts` ties the two together.
- `lib/items.ts` holds every query about saved items. Search uses Postgres full-text search for words and `pgvector` for meaning.
- `proxy.ts` and `lib/auth.ts` are the password gate.
- `lib/jobs.ts` holds the morning job, the weekly digest and the WhatsApp retry (hourly on Vercel, every 10 minutes with Docker). On Vercel, `vercel.ts` runs them through `app/api/daily`, `app/api/digest` and `app/api/whatsapp-retry`; with Docker, `scripts/scheduler.mjs` runs them.

See `AGENTS.md` for the architecture, the rules the code relies on, and the gotchas.

## Contributing

Issues and pull requests are welcome. [CONTRIBUTING.md](CONTRIBUTING.md) says how to run it and what a change needs.

## What's next

Ideas written up but not built yet:

- **Email**: forward a link from your own address. [The plan](docs/email-plan.md); not decided yet.

## License

[AGPL-3.0](LICENSE). You can run, change and host it. If you offer a changed version to other people over a
network, you must share your changes under the same license.

<p align="center"><sub>Made with ♥ by <a href="https://x.com/webshark">Webshark</a></sub></p>
