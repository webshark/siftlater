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

| Setting | Values | Default | Notes |
|---|---|---|---|
| `SIFT_TRANSCRIBE` | `off`, `ask`, `auto` | `auto` | Video transcripts. Subtitles are always fetched. A video that has none is watched (its speech and on-screen text, about 1 cent, through treg): `auto` does it straight away, `ask` asks in Telegram first. Each user can choose `auto` or `ask` for themselves in Settings; `off` turns transcripts off for everyone |
| `SIFT_TRANSCRIPT_PROVIDER` | `treg`, `scrapecreators` | whichever key is set | `TREG_TOKEN` or `SCRAPECREATORS_API_KEY`. No key means transcripts are off. Watching TikToks without subtitles, and a second YouTube source, need treg |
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
| `GOOGLE_MAPS_API_KEY` | key | none | Places named in an item get map links that open the exact place, not a search. Needs the Places API (New). Asks Google for the place's id only, which Google does not charge for |
| `DATABASE_APP_URL` | database address | `DATABASE_URL` | A role for the running app that can read and write rows but not change tables. Migrations keep using `DATABASE_URL`. See below |

`SIFT_EXPIRE_DAYS`, `SIFT_DAILY_PICK`, `SIFT_DIGEST_DAY` and `SIFT_TIMEZONE` are defaults: each user can choose their own on the Settings page.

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

`npm run import-notes -- "/path/to/notes"` loads any folder of Markdown files (an Obsidian vault folder, Logseq, a plain folder). With notes, each item gets a "connects to your work" section and a 1 to 5 score; without, those simply do not appear. `npm run export-notes -- "/path/to/folder"` writes kept items back as Markdown notes.

