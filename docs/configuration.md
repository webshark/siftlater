# Configuration

Everything beyond the three required parts: the AI provider, optional features and your own notes. `.env.example` lists every setting, and the site's **Settings** page shows what is on and which key is missing. Back to the [README](../README.md).

## AI provider

| `SIFT_AI` | Key | Default model | Summaries | Screenshots | Search by meaning | Listen in Telegram |
|---|---|---|---|---|---|---|
| `gateway` (default) | none on Vercel (uses the project's credentials) | `openai/gpt-6-luna` | yes | paid plan | yes | yes |
| `openai` | `OPENAI_API_KEY` | `gpt-6-luna` | yes | yes | yes | yes |
| `anthropic` | `ANTHROPIC_API_KEY` | `claude-haiku-5-5` | yes | yes | no | no |
| `openrouter` | `OPENROUTER_API_KEY` | `openai/gpt-6-luna` | yes | with a vision model | yes | no |
| `ollama` | `OLLAMA_URL` (default `http://localhost:11434`) | `qwen3:8b` | yes; quality depends on the model's size | with a vision model | yes | no |

Search and Listen can use a different provider from summaries: `SIFT_EMBED_AI` / `SIFT_EMBED_MODEL` and `SIFT_SPEECH_AI` / `SIFT_SPEECH_MODEL`. For example, Anthropic for summaries plus an OpenAI key for search and Listen. Where no provider can do a job, it is simply off: search matches words only, and Listen on the site uses the device's own voice.

Tested for real so far: the gateway, OpenAI and Ollama. The Anthropic and OpenRouter paths follow those providers' official packages but have not been run with a live key.

### Switching providers

1. **Set the provider and its key.** In the Vercel project's environment variables (or `.env.local` for local runs), set `SIFT_AI` and that provider's key from the table.
2. **Fix the model name.** Model names are not the same across providers: the gateway and OpenRouter use `openai/gpt-6-luna`, OpenAI itself uses `gpt-6-luna`, Anthropic uses `claude-haiku-5-5`, Ollama uses names like `qwen3:8b`. If `SIFT_MODEL` still holds the old provider's name, every summary fails. Either set it to a name the new provider knows, or remove it to use the default in the table. The same goes for `SIFT_EMBED_MODEL` and `SIFT_SPEECH_MODEL` if you set them.
3. **Decide about search and Listen.** If the new provider cannot do them (see the table), either accept that they turn off, or point `SIFT_EMBED_AI` / `SIFT_SPEECH_AI` at a provider that can and add its key.
4. **Redeploy**, then open **Settings** on the site: it shows the provider and model now in use for each job, and names any key that is missing.
5. **Send the bot a link** to confirm a save goes through.

Nothing already saved is lost or changed by a switch. Two things adjust by themselves afterwards:

- **Search by meaning.** Each stored vector remembers the model that made it, and vectors from different models are never compared. After a change of embedding model, older items are found by words only until the morning run has re-made their vectors (50 items a day).
- **The match floor.** Embedding models score on different scales. The default floor suits the three default models (`0.35` for the gateway's, `0.2` for OpenAI's `text-embedding-3`, `0.55` for Ollama's `nomic-embed-text`); with any other model, set `SIFT_SEARCH_CUTOFF` by hand if searches return noise or miss obvious matches.

On the gateway only: if the account has no credits and the chosen model is refused, SiftLater falls back to a free model so saves keep working. Other providers have no such fallback; a refused call fails the save, and the item shows a Retry button.

If your shell already exports a key such as `OPENAI_API_KEY`, that value wins over the one in `.env.local` for local runs (`npm run ...`, the dev server). An old key there makes every local AI call fail with "Incorrect API key"; remove or update the export. Vercel is not affected.

Ollama runs on your own machine. A SiftLater hosted on Vercel can reach it only at a public address (for example through a tunnel); otherwise run SiftLater on the same machine. Pull the models first, for example `ollama pull qwen3:8b` and `ollama pull nomic-embed-text`.

## Optional features

Catalog Enrichments use public lookups by default. Movie details and watch availability from TMDB need an
API Read Access Token. Semantic Scholar accepts an optional key for authenticated paper lookups.

| Setting | Default | What it does |
|---|---|---|
| `TMDB_READ_ACCESS_TOKEN` | unset | Paste the API Read Access Token from [TMDB API settings](https://www.themoviedb.org/settings/api). Adds ratings, runtimes and watch providers for IMDb and TMDB film links. Public movie metadata works without it when the publisher supplies it. Obtain a TMDB commercial license if your deployment requires one. |
| `SIFT_WATCH_REGION` | `US` | Two-letter country code for TMDB watch providers and Steam prices. For example, use `IL` for Israel. |
| `SEMANTIC_SCHOLAR_API_KEY` | unset | Request a key from [Semantic Scholar](https://www.semanticscholar.org/product/api) to authenticate paper lookups. The public endpoint and arXiv fallback work without it, subject to rate limits. |

| Setting | Values | Default | Notes |
|---|---|---|---|
| `SIFT_TRANSCRIBE` | `off`, `ask`, `auto` | `auto` | Video transcripts. Subtitles are always fetched. A video that has none is watched (its speech and on-screen text, about 1 cent, through treg): `auto` does it straight away, `ask` asks in the initiating chat first. Each user can choose `auto` or `ask` for themselves in Settings; `off` turns transcripts off for everyone, and with them the profile lookups below |
| `SIFT_TRANSCRIPT_PROVIDER` | `treg`, `scrapecreators` | whichever key is set | `TREG_TOKEN` or `SCRAPECREATORS_API_KEY`. No key means transcripts are off. Watching TikToks without subtitles, and a second YouTube source, need treg. The same key reads a saved X, Instagram, TikTok or Threads profile (about $0.002 each); GitHub, Bluesky and YouTube profiles need no key |
| `SIFT_SEARCH_MEANING` | `on`, `off` | `on` | Off: word search only, no embedding calls |
| `SIFT_SEARCH_CUTOFF` | between 0 and 1 | `0.35` (`0.2` for OpenAI's `text-embedding-3`, `0.55` for `nomic-embed-text`) | How close a meaning match must be. Models score on different scales; set it by hand for models other than the two defaults |
| `SIFT_LISTEN` | `on`, `off` | `on` | The paid voice in Telegram. The site's Listen button is free and always there |
| `SIFT_MCP` | `on`, `off` | `off` | Enables read-only AI app connections on your canonical `SITE_URL`. [Setup and permissions](../README.md#connect-an-ai-assistant-to-your-library) |
| `SIFT_SHARING` | `on`, `off` | `on` | Off: no share links, and every existing link stops working |
| `SIFT_MONTHLY_SAVES` | a number, unset | unset | Most links each user can have read in a calendar month, on their own clock. Each save and each Retry counts; deleting items gives none back. Admins have no limit. A save over it is kept as a failed item that costs nothing; Retry reads it once the month turns. Unset: no limit |
| `SIFT_EXPIRE_DAYS` | days, `0` | `21` | Unopened items are archived after this, with a warning first. `0` turns it off |
| `SIFT_DAILY_PICK` | `on`, `off` | `on` | The morning pick of 1 to 3 items |
| `SIFT_DIGEST_DAY` | a weekday, `off` | `sunday` | The weekly digest |
| `SIFT_TIMEZONE` | IANA name | `UTC` | For the 09:00 runs and snooze dates. Like every setting on Vercel, a change applies from the next deploy |
| `SIFT_LANGUAGE` | `en`, `he` | `en` | The language of the site (not of summaries, which keep the item's own). See "Languages" in the README |
| `SITE_URL` | address | the Vercel production address | Used in bot links |
| `SIFT_SHARE_INVITE` | web address | none | Shared pages end with "Want summaries like this for the links you save? Try SiftLater", linking here. Unset, they only credit SiftLater |
| `GITHUB_TOKEN` | token | none | Higher GitHub API limits for repo links. Private repos are never read, but a token with no repository access is enough (a classic token with no scopes, or a fine-grained one for public repositories only) |
| `GOOGLE_MAPS_API_KEY` | key | none | Places named in an item get map links that open the exact place, not a search. Needs the Places API (New). Asks Google for the place's id only, which Google does not charge for |
| `SIFT_MIGRATE_ON_BUILD` | `on`, unset | unset | On Vercel, each production build creates or updates the tables before building, so `npm run db:migrate` is not needed. The Deploy button sets it. Preview builds never touch the tables. A release with a second migration step (`--before-deploy`) still needs `npm run db:migrate` once after it is live |
| `DATABASE_APP_URL` | database address | `DATABASE_URL` | A role for the running app that can read and write rows but not change tables. Migrations keep using `DATABASE_URL`. See below |
| `DATABASE_HTTP_URL` | address | none | A plain Postgres (not Neon) is reached through a Neon HTTP proxy at this address. `docker-compose.yml` sets it, with `POSTGRES_PASSWORD` for its own database |
| `SIFT_PAGE_CACHE` | `on`, `off` | `on` | Item pages from the data cache (production builds). `docker-compose.yml` sets `off`, and so must any setup that runs `scripts/scheduler.mjs` in its own process, whose changes cannot drop cached pages |

`SIFT_EXPIRE_DAYS`, `SIFT_DAILY_PICK`, `SIFT_DIGEST_DAY`, `SIFT_TIMEZONE` and `SIFT_LANGUAGE` are defaults: each user can choose their own on the Settings page.

### A database role that cannot change tables

By default the app connects as the database's owner, which could also drop tables. To give the running app
less, make a role that can only read and write rows. Run this as the owner (in Neon's SQL editor, or `psql`),
with your owner's name (Neon calls it `neondb_owner`) and a long random password:

```sql
create role sift_app with login nosuperuser nocreatedb nocreaterole noinherit password 'long-random-password';
grant connect on database neondb to sift_app;
grant usage on schema public to sift_app;
grant select, insert, update, delete on all tables in schema public to sift_app;
grant usage, select on all sequences in schema public to sift_app;
-- tables a later migration creates get the same rights
alter default privileges for role neondb_owner in schema public grant select, insert, update, delete on tables to sift_app;
alter default privileges for role neondb_owner in schema public grant usage, select on sequences to sift_app;
```

Then set `DATABASE_APP_URL` to `DATABASE_URL` with `sift_app` and its password in place of the owner's, and
redeploy. Keep `DATABASE_URL` as it is: `npm run db:migrate` needs the owner. **Settings** shows which role the
app is connected as.

## Your notes (optional)

`npm run import-notes -- "/path/to/notes"` loads any folder of Markdown files (an Obsidian vault folder, Logseq, a plain folder). With notes, each item gets a "connects to your work" section and a 1 to 5 score; without, those simply do not appear. `npm run export-notes -- "/path/to/folder"` writes favorite items back as Markdown notes.


## WhatsApp

Create a Green-API Developer instance and link a dedicated WhatsApp number. The Developer plan allows three chats. [Green-API signup](https://console.green-api.com/registration)

| Setting | Purpose |
|---|---|
| `GREEN_API_URL`, `GREEN_API_INSTANCE`, `GREEN_API_TOKEN` | Instance API address, ID and API token from the console |
| `GREEN_API_WEBHOOK_TOKEN` | Separate random bearer secret for incoming notifications, 24 or more characters. With a shorter one WhatsApp stays off, and Settings says so. |
| `GREEN_API_MEDIA_URL` | Media address from the console for MP3 uploads |
| `WHATSAPP_NUMBER` | The bot’s own number with country code. It is shown on the Connect form, sent as the bot’s contact card after a chat links, and refused as a number to connect. |
| `WHATSAPP_LINK_CODE` | Self-hosted owner's one-time code, 24–64 letters, digits, underscores or hyphens |
| `SIFT_CHANNEL` | Preferred destination for website saves and schedules when both chats are linked. Defaults to Telegram. A sole linked chat receives both. |
| `SIFT_WHATSAPP_SCHEDULES` | Set to `off` to pause WhatsApp schedules. Dual-linked users receive Telegram schedules. |
| `SIFT_WHATSAPP_ACCESS` | Set to `owner` to limit new connections to the owner during rollout. |

Run `npm run db:migrate -- --before-deploy` against the intended database before upgrading the app. Once the new version is live, run `npm run db:migrate` again: it drops a key the older version still wrote through. Set its database URL, AI provider key and Green-API credentials on the target deployment before deploying. When copying from `.env.local`, read the file explicitly: Node’s `--env-file` leaves any already-exported shell value in place. Register its public HTTPS address with `npm run webhook:whatsapp -- https://your-site.example`. A number that sends nowhere yet can also be connected from the Settings page (**Chat webhooks**, **Connect**); moving a number from another address is left to the command, because only it can keep the rollback file. Green-API uses one webhook per instance. Registration enables incoming messages, instance state and outgoing delivery statuses. The command keeps the original settings in a private file under `~/.siftlater`. Use `npm run webhook:whatsapp -- --restore-previous` to undo a change of destination, or `--restore` for the original settings. Keep saved items and tables during rollback.

Open Settings or the inbox. Enter your WhatsApp number with its country code, choose **Send WhatsApp message**, then tap **Connect** in WhatsApp within ten minutes. Send a link and use **Favorite**, **Later** (Saturday) or **Summary** on its card: **Summary** sends the summary as a card of its own. That card, like the morning pick, has **Drop** as its third button. A card takes one tap. The item link opens all other choices. A quoted note, an image, a question or the commands `/next`, `/digest`, `/help` and `/listen` also work in the linked chat. A reply to any other message from SiftLater, such as the digest, is read as an ordinary message.

WhatsApp shows the bot as a phone number, not as a name, to anyone who has not saved it. So the Connect form says which number the message comes from, and once a chat is linked the bot sends its own contact card and asks the person to save it as SiftLater. On the bot's phone, set a profile name and photo, and set **Settings → Privacy → Profile photo** to **Everyone**, or people who have not saved the number see no picture. The profile name appears at most in small print beside the number; as far as we know, only a business account that Meta has verified shows a name in its place.

An account can send one connection request a minute and five a day. To unlink a chat, choose **Disconnect** on the Settings page or send `/disconnect` in the chat. What was saved stays, and the number can then be connected to another account.

The private retry schedule checks for interrupted work once an hour on Vercel, at 3 minutes past, and every ten minutes with Docker. The morning messages and the digest go out on WhatsApp in that same run. To recover queued work manually, run `npm run whatsapp:retry` with the webhook deployment's database and instance settings. A worker lease lasts six minutes. Each run works through the waiting messages, and a message that was started five times without finishing is dropped with a notice in the chat. If a provider call ended without a confirmed result, check the item or the chat history before explicitly trying it again.

Green-API's successful send response means queued. A scheduled item is counted as picked, warned or resurfaced only on a delivered/read receipt for that message and active recipient. A missing receipt leaves the archive clock untouched. The retry job also asks Green-API whether the number is still connected; while it is not, the owner gets a Telegram message, repeated about every 3 hours. If cards stop, check instance authorization, webhook settings, plan chat limits and the configured media host for audio. A shared number has one provider queue.

Know what you are relying on:

- **Green-API is not WhatsApp's own service.** It connects as a linked device, which WhatsApp's terms do not allow. WhatsApp can restrict or ban the number without warning, and a new number is most at risk in its first days. Use a number kept for the bot, never your own.
- **The bot's phone must stay charged and online.** When it drops off, cards stop until it is back.
- **Green-API sees the messages.** Every link, picture and question you send passes through it.

The free Developer instance supports three chats. Business is listed at $12 per month per instance. [Plan limits](https://green-api.com/en/docs/about-tariffs/) · [Pricing](https://green-api.com/en/)
