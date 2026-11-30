# SiftLater

A private place for the things you want to read or watch later. Send a link or a screenshot to the Telegram bot; SiftLater summarizes it, sorts it into a topic, and shows it on a site you can open from your phone or desktop.

## Set it up with an AI agent

Paste this into Claude Code, Codex, Cursor or another coding agent:

```text
Set up SiftLater for me on Vercel: clone https://github.com/webshark/siftlater and follow
SETUP-WITH-AN-AGENT.md in it, step by step.
```

It clones the code, creates the Vercel project and database, generates the private values, deploys, and
connects your bot. You do the parts only a person can: signing in to Vercel, creating the bot in Telegram,
pasting your AI key, and anything that costs money. It runs on Vercel's free plan. To do it by hand, see
[Setup](#setup).

## Everyday use

- **Save:** send a link or screenshot to the bot. Words next to the link become your note. It is summarized in its own language.
- **Decide from the chat:** every card has Keep, Later, Done and Drop buttons, plus Listen and Share. `/next` goes through what is waiting.
- **Add a note later:** reply to any of the bot's cards with a few words.
- **Ask:** send the bot a question in plain words; it answers from what you saved.
- **Every morning (09:00 in your time zone):** items back from Later, a pick of 1 to 3, and a last call for items unopened for about three weeks (they then move to Archive; nothing is deleted).
- **Sunday:** a digest of what is waiting, most relevant first, and one kept item brought back. `/digest` sends it now.
- **Play it here:** videos, posts and audio from YouTube, TikTok, Instagram, X, Vimeo, Spotify and a few more play on the item page after one tap.
- **Site:** New, Viewed, Keep, Archive and Everything tabs; search by words and by meaning; public share links per item, with the summary, takeaways and, for videos, the transcript (the Shared chip lists them); add it to your phone's home screen to open it like an app.
- **Export:** Settings has two downloads of everything you saved: a JSON file with all the text (summaries, notes, full text) and a CSV for a spreadsheet. Pictures are not included.

## Commands

Run these from this folder.

```bash
npm run dev            # the site on http://localhost:3000
npm test               # unit tests
npm run db:migrate     # create or update the database tables (safe to repeat)
npm run test:db        # tests of the database rules, on a separate "sift_test" database
npm run import-notes -- "/path/to/notes"          # load a Markdown notes folder for "connects to your work"
npm run export-notes -- "/path/to/folder"         # write every kept item as a Markdown note
npm run webhook -- https://your-site.vercel.app    # point your Telegram bot at the site
```

## Setup

Three things are required; everything else is optional and can be turned on later.

1. **A database.** Neon Postgres (free plan is enough). On Vercel, add it from the Marketplace and `DATABASE_URL` is set for you. Then run `npm run db:migrate`. When updating SiftLater, run it again **before** deploying the new version: new code can need new columns. Updating from a version without users (before every item had a `user_id`): run `npm run db:migrate -- --before-deploy`, deploy, then `npm run db:migrate` once more, and sign in again (older sign-in cookies stop working).
2. **A Telegram bot.** Create one with @BotFather, then set `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USERNAME`, a random `TELEGRAM_WEBHOOK_SECRET` and a random `TELEGRAM_LINK_CODE` (24+ characters). Point the bot at the site with `npm run webhook -- https://your-site` (it registers the webhook with the secret and the updates the bot needs), sign in to the site, and press **Connect Telegram**.
3. **An AI model.** Pick one provider with `SIFT_AI` (below) and give it its key.

Plus `SIFT_PASSWORD` (12+ random characters) and `SESSION_SECRET` (32+). `.env.example` lists every setting. The site's **Settings** page (link at the bottom of the inbox) shows what is on, what is off, and which key is missing.

### AI provider

| `SIFT_AI` | Key | Default model | Summaries | Screenshots | Search by meaning | Listen in Telegram |
|---|---|---|---|---|---|---|
| `gateway` (default) | none on Vercel (uses the project's credentials) | `openai/gpt-6-luna` | yes | paid plan | yes | yes |
| `openai` | `OPENAI_API_KEY` | `gpt-6-luna` | yes | yes | yes | yes |
| `anthropic` | `ANTHROPIC_API_KEY` | `claude-haiku-5-5` | yes | yes | no | no |
| `openrouter` | `OPENROUTER_API_KEY` | `openai/gpt-6-luna` | yes | with a vision model | yes | no |
| `ollama` | `OLLAMA_URL` (default `http://localhost:11434`) | `qwen3:8b` | yes; quality depends on the model's size | with a vision model | yes | no |

Search and Listen can use a different provider from summaries: `SIFT_EMBED_AI` / `SIFT_EMBED_MODEL` and `SIFT_SPEECH_AI` / `SIFT_SPEECH_MODEL`. For example, Anthropic for summaries plus an OpenAI key for search and Listen. Where no provider can do a job, it is simply off: search matches words only, and Listen on the site uses the device's own voice.

Tested for real so far: the gateway, OpenAI and Ollama. The Anthropic and OpenRouter paths follow those providers' official packages but have not been run with a live key.

#### Switching providers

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

### Optional features

| Setting | Values | Default | Notes |
|---|---|---|---|
| `SIFT_TRANSCRIBE` | `off`, `ask`, `auto` | `ask` | Video transcripts. `ask` fetches subtitles automatically and asks in Telegram before paying for audio |
| `SIFT_TRANSCRIPT_PROVIDER` | `treg`, `scrapecreators` | whichever key is set | `TREG_TOKEN` or `SCRAPECREATORS_API_KEY`. No key means transcripts are off. Audio for TikToks without subtitles, and a second YouTube source, need treg |
| `SIFT_SEARCH_MEANING` | `on`, `off` | `on` | Off: word search only, no embedding calls |
| `SIFT_SEARCH_CUTOFF` | between 0 and 1 | `0.35` (`0.2` for OpenAI's `text-embedding-3`, `0.55` for `nomic-embed-text`) | How close a meaning match must be. Models score on different scales; set it by hand for models other than the two defaults |
| `SIFT_LISTEN` | `on`, `off` | `on` | The paid voice in Telegram. The site's Listen button is free and always there |
| `SIFT_SHARING` | `on`, `off` | `on` | Off: no share links, and every existing link stops working |
| `SIFT_EXPIRE_DAYS` | days, `0` | `21` | Unopened items are archived after this, with a warning first. `0` turns it off |
| `SIFT_DAILY_PICK` | `on`, `off` | `on` | The morning pick of 1 to 3 items |
| `SIFT_DIGEST_DAY` | a weekday, `off` | `sunday` | The weekly digest |
| `SIFT_TIMEZONE` | IANA name | `UTC` | For the 09:00 runs and snooze dates. Like every setting on Vercel, a change applies from the next deploy |
| `SITE_URL` | address | the Vercel production address | Used in bot links |
| `GITHUB_TOKEN` | token | none | Higher GitHub API limits for repo links |

### Your notes (optional)

`npm run import-notes -- "/path/to/notes"` loads any folder of Markdown files (an Obsidian vault folder, Logseq, a plain folder). With notes, each item gets a "connects to your work" section and a 1 to 5 score; without, those simply do not appear. `npm run export-notes -- "/path/to/folder"` writes kept items back as Markdown notes.

## Security

SiftLater is for one person, but it runs on the public internet: the site has a public address and Telegram must be able to reach the webhook. So the sign-in protections matter even with a single user.

- **Use long random values.** `SIFT_PASSWORD` (12+ characters), `SESSION_SECRET` (32+), `TELEGRAM_WEBHOOK_SECRET` and `TELEGRAM_LINK_CODE` (24+). Shorter passwords and session secrets are refused. Five wrong passwords lock that address out for 15 minutes; the password's length is what stops slower guessing.
- **Set the webhook secret.** Without `TELEGRAM_WEBHOOK_SECRET` the bot answers nothing. With it, only Telegram's calls for your bot are accepted, and only messages from the chat you connected are acted on.
- **Share links are public.** Anyone who has a link can open it, without signing in. It shows the summary, the takeaways and a video's transcript, never your note. Stop sharing an item to end its link, or set `SIFT_SHARING=off` to end all of them.
- **Saved content is treated as untrusted.** Pages and transcripts are material for the AI, not instructions to it, and nothing they say becomes a clickable link in the bot. Links are fetched only from public addresses, so a saved link cannot reach your private network.
- **Keep it updated.** Pull new versions and run `npm run db:migrate` before deploying. `.github/dependabot.yml` asks GitHub to propose dependency updates each week.
- **Keys stay in the environment.** The Settings page shows which keys are set, never their values. Do not commit `.env.local`.

## How it fits together

- `app/api/telegram/route.ts` receives bot messages; `lib/bot.ts` decides what to do with them.
- `lib/extract.ts` reads a link; `lib/ai.ts` summarizes; `lib/process.ts` ties the two together.
- `lib/items.ts` holds every database query. Search uses Postgres full-text search.
- `proxy.ts` and `lib/auth.ts` are the password gate.
- `app/api/daily/route.ts`, `app/api/digest/route.ts` plus `vercel.ts` run the morning job and the weekly digest.

See `AGENTS.md` for the architecture, the rules the code relies on, and the gotchas.
