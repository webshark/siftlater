# Setting up SiftLater with an AI coding agent

These are instructions **for an AI coding agent** (Claude Code, Codex, Cursor and the like) that is setting up
SiftLater for a person on Vercel. A person can follow them too; the README has the same facts in shorter form.

To use it, paste this into your agent:

```text
Set up SiftLater for me on Vercel: clone https://github.com/webshark/siftlater and follow
SETUP-WITH-AN-AGENT.md in it, step by step.
```

The rest of this file is written to the agent.

---

## What you are building

SiftLater is a private "read and watch later" app. The person sends links to their own Telegram bot; the app
reads each link, summarizes it with an AI model, and lists it on a password-protected site. When you are done,
the person has:

- a Vercel project running SiftLater, with a Neon Postgres database,
- their own Telegram bot sending messages to it,
- a password to sign in to the site, which only they know.

Vercel only. The morning run and the weekly digest use Vercel Schedules, which the free (Hobby) plan includes.

## Rules for you, the agent

1. **Never show a secret.** Do not print, echo, log or repeat the bot token, AI keys, the site password or any
   generated value, in commands or in your messages. **Never open `.env.local` to read it**, not with a file
   viewer, `cat` or an editor: it holds secrets. Every step below gives a command that checks it by name or by
   length only. Use those.
2. **If the person pastes a secret into the chat** (a token or a key), do not repeat it. Write it into
   `.env.local` with a command that does not echo it, and tell them it is now in this conversation's history;
   replacing it (a new token from @BotFather, a new key) is their call.
3. **Never commit `.env.local`** or any file holding a secret. It is git-ignored; keep it that way.
4. **The person does these, not you:** signing in to Vercel, accepting any terms, creating the Telegram bot,
   pasting keys, and choosing anything that costs money. Stop, say exactly what to do, and wait for them to say
   it is done.
5. **Ask, don't guess,** when the person has a choice: which Vercel team, the project name, their time zone,
   the AI provider. Do not pick a team for them.
6. **Change nothing else in their Vercel account.** Create one new project and one new database (installing
   Neon makes it available to their whole team; say so). Do not touch other projects, domains or settings.
7. **Stop on the first error** you cannot fix from this file, and tell the person what failed and what you
   tried. Do not work around a refusal or a permission prompt.
8. Use `npx vercel@latest` for every Vercel command, so an old installed CLI does not get in the way. When a
   command needs a team, pass `--scope <team>` (the CLI does not choose one when no one is at the keyboard).

## Steps

### 1. Check the machine and the code

- Node.js **22.6 or newer** (`node -v`), npm, git, and `openssl` (for random values).
- You should be in a fresh clone of https://github.com/webshark/siftlater. If not, clone it and `cd` into it.
- `npm ci`, then `npm test`. All tests should pass. If not, stop and report it.
- Check the shell does not already export a setting this guide writes. An exported value wins over
  `.env.local`, so the database step, the migration and the bot step would quietly use the wrong one:
  ```bash
  env | cut -d= -f1 | grep -xE 'DATABASE_URL|DATABASE_URL_UNPOOLED|TELEGRAM_[A-Z_]+|SIFT_[A-Z_]+|SESSION_SECRET|(OPENAI|ANTHROPIC|OPENROUTER)_API_KEY'
  ```
  It should print nothing. If it prints names (names only, never values), tell the person: they come from
  their shell profile, and they should remove those exports or start this session from a terminal without
  them. Wait until the check prints nothing.

### 2. Sign in to Vercel, then ask the person four things

1. Ask the person to run `npx vercel@latest login` (or run it and let them finish in the browser). Confirm with
   `npx vercel@latest whoami`.
2. Ask:
   - **Which Vercel team.** Run `npx vercel@latest project list` without `--scope`; it answers with the teams
     they can use. Show those names and let them choose.
   - **A project name** (default `siftlater`). It only has to be new within that team. The site's address comes
     from it, like `https://siftlater.vercel.app`; Vercel adds a suffix when that address is taken.
   - **Their time zone**, as an IANA name such as `Europe/London` or `America/New_York`. Morning messages
     arrive at 09:00 there. Check it: `node -e "new Intl.DateTimeFormat('en',{timeZone:process.argv[1]})" '<zone>'`
     must print nothing.
   - **The AI provider.** Explain the choice in a few lines (`docs/configuration.md` has the details):
     - **Vercel AI Gateway** (`gateway`, the default): no key to create; billed through their Vercel account.
       The free allowance is small and limited to some models. Reading screenshots needs paid credit.
     - **OpenAI** (`openai`): their own key; summaries, screenshots, search by meaning and voice all work.
     - **Anthropic** (`anthropic`): their own key; no search by meaning and no voice unless a second provider
       is added. Not yet run against a live key by the authors.
     - **OpenRouter** (`openrouter`): their own key; many models; no voice in Telegram, and screenshots need a
       model that reads images. Not yet run against a live key by the authors.

### 3. Create the project

```bash
npx vercel@latest project create <project-name> --scope <team>
npx vercel@latest link --yes --scope <team> --project <project-name>
```

### 4. Create the database

```bash
npx vercel@latest integration add neon --meta region=fra1 --scope <team>
```

- `fra1` (Frankfurt) matches the region the app's functions run in (`vercel.ts`). A database far from the
  functions makes every page slow. If the person wants another region, both must change, which means editing
  `vercel.ts`; tell them that local edit will need care when they update later. If the region is refused, stop
  and report it.
- If the command asks to accept Neon's terms, stop: the person accepts them (in the Vercel dashboard, or by
  running the same command in their own terminal). If it offers plans, stop and let the person choose; then run
  the command again with `--billing-plan <their choice>`. The free plan is enough for one person.
- The command connects the database to the project and writes its addresses into `.env.local`. Check, by name
  only: `grep -c '^DATABASE_URL=' .env.local` must print `1`. If it prints `0`, run
  `npx vercel@latest env pull .env.local --yes --scope <team>` now, and check again.

**From here on, do not run `vercel env pull`.** It rewrites `.env.local` and would throw away the values added
below.

### 5. The Telegram bot (the person creates it)

Tell the person:

1. In Telegram, open **@BotFather** and send `/newbot`. Pick a name and a username ending in `bot`.
2. BotFather replies with a token. Open `.env.local` in this folder and add one line:
   `TELEGRAM_BOT_TOKEN=<the token>`
3. If they chose an AI provider with a key, add it the same way: `OPENAI_API_KEY=`, `ANTHROPIC_API_KEY=` or
   `OPENROUTER_API_KEY=` (see `.env.example`).
4. Save the file and tell you when it is done.

Then check the token and record the bot's exact username from Telegram itself (a typo there would send the
"Connect" link to someone else's bot):

```bash
node -e "
const e=require('util').parseEnv(require('fs').readFileSync('.env.local','utf8'));
fetch('https://api.telegram.org/bot'+e.TELEGRAM_BOT_TOKEN+'/getMe').then(r=>r.json()).then(j=>{
  if(!j.ok){console.log('token refused: '+j.description);process.exit(1)}
  require('fs').appendFileSync('.env.local','\nTELEGRAM_BOT_USERNAME='+j.result.username+'\n');
  console.log('bot ok: @'+j.result.username)})"
```

### 6. Generate the private values

These are made on the spot and never shown. Fill in the time zone and provider from step 2. The first line
removes any earlier copies, so each name appears once; the blank `echo` keeps the first value off the end of a
line the person typed without a final newline.

```bash
sed -i.bak -E '/^(SIFT_PASSWORD|SESSION_SECRET|TELEGRAM_WEBHOOK_SECRET|TELEGRAM_LINK_CODE|SIFT_TIMEZONE|SIFT_AI)=/d' .env.local
{
  echo
  echo "SIFT_PASSWORD=$(openssl rand -base64 18 | tr -d '/+=')"
  echo "SESSION_SECRET=$(openssl rand -hex 32)"
  echo "TELEGRAM_WEBHOOK_SECRET=$(openssl rand -hex 24)"
  echo "TELEGRAM_LINK_CODE=$(openssl rand -hex 24)"
  echo "SIFT_TIMEZONE=<their time zone>"
  echo "SIFT_AI=<gateway|openai|anthropic|openrouter>"
} >> .env.local
```

Run this once. Running it again makes new values, and then steps 7 to 9 must all be run again too (a new
webhook secret that only one side knows makes the bot go silent).

Check by length, not value:

```bash
node -e "const e=require('util').parseEnv(require('fs').readFileSync('.env.local','utf8')); for (const k of ['SIFT_PASSWORD','SESSION_SECRET','TELEGRAM_BOT_TOKEN','TELEGRAM_BOT_USERNAME','TELEGRAM_WEBHOOK_SECRET','TELEGRAM_LINK_CODE','SIFT_TIMEZONE','SIFT_AI','DATABASE_URL']) console.log(k, (e[k]??'').length)"
```

Every number must be above zero; the password at least 12, the session secret at least 32, the link code 48.

### 7. Copy the settings to Vercel

Every value except the database ones (the Neon integration already set those) goes to the project's production
environment, stored as sensitive so it cannot be read back. Each value is read from `.env.local` the way Node
reads such files (quotes and line endings removed), so Vercel gets exactly what passed the checks above:

```bash
for k in SIFT_PASSWORD SESSION_SECRET TELEGRAM_BOT_TOKEN TELEGRAM_BOT_USERNAME TELEGRAM_WEBHOOK_SECRET \
         TELEGRAM_LINK_CODE SIFT_TIMEZONE SIFT_AI OPENAI_API_KEY ANTHROPIC_API_KEY OPENROUTER_API_KEY; do
  v=$(node -e 'process.stdout.write(require("util").parseEnv(require("fs").readFileSync(".env.local","utf8"))[process.argv[1]] ?? "")' "$k")
  [ -n "$v" ] && printf '%s' "$v" | npx vercel@latest env add "$k" --environment production --sensitive --force --scope <team> >/dev/null && echo "set $k"
done
npx vercel@latest env list --environment production --scope <team>
```

The list shows names, not values. Every name the loop printed must be in it.

### 8. Create the tables and deploy

```bash
npm run db:migrate
npx vercel@latest deploy --prod --scope <team>
```

The deploy prints a long one-off address for this deployment. **Do not use that address.** The site's lasting
address is the production domain the deploy was given, shown on the line starting "Aliased", or with
`npx vercel@latest inspect <that one-off address> --scope <team>` under Aliases: the short one, such as
`https://<project-name>.vercel.app`. Every later step uses the production domain; call it `<site>`.

Check the site is public:

```bash
curl -s -o /dev/null -w "%{http_code}\n" https://<site>/login
```

`200` is right. Only if the production domain itself answers `401`, or redirects to `vercel.com`, does
deployment protection cover production: show the person `npx vercel@latest project protection <project-name> --scope <team>`
and ask them to protect previews only (Project → Settings → Deployment Protection). Do not change it yourself.

### 9. Connect the bot to the site

```bash
npm run webhook -- https://<site>
```

It should say the bot now sends to `https://<site>/api/telegram` with `message, callback_query`.

### 10. Hand over

Tell the person, in this order:

1. **Their site:** `https://<site>`.
2. **Their password** is the `SIFT_PASSWORD` line in `.env.local` in this folder. Ask them to open the file
   themselves and copy it into their password manager. Do not show it.
3. **Sign in**, press **Connect Telegram** on the inbox page, and press Start in the chat that opens. Until
   then the bot ignores them; that is on purpose.
4. **Send the bot any link.** A summary arrives in about a minute, and the item appears on the site.
5. **Settings** (link at the bottom of the inbox) shows what is on and which key is missing. `docs/configuration.md` lists
   the optional features (video transcripts, search by meaning, voice).

Then check, and report anything that is not right:

- After their first message, Telegram reports no error and nothing waiting:
  ```bash
  node -e "const e=require('util').parseEnv(require('fs').readFileSync('.env.local','utf8')); fetch('https://api.telegram.org/bot'+e.TELEGRAM_BOT_TOKEN+'/getWebhookInfo').then(r=>r.json()).then(j=>console.log(j.result.url, '| waiting:', j.result.pending_update_count, '| last error:', j.result.last_error_message ?? 'none'))"
  ```
- `npx vercel@latest schedules list --scope <team>` lists `daily` and `weekly-digest`.

## Updating later

When the person wants a newer SiftLater, from this folder:

```bash
git pull
npm ci
npm test
npm run db:migrate -- --before-deploy     # what the new code needs, safe for the code still running
npx vercel@latest deploy --prod --scope <team>
npm run db:migrate                         # the rest, once the new code is live
```

The address stays the same, so the bot needs nothing.

## If something goes wrong

A setting changed in Vercel applies only from the next deploy: after changing one, run
`npx vercel@latest deploy --prod --scope <team>` again.

| What happens | Likely cause |
|---|---|
| The bot does not answer at all | Before **Connect Telegram** is pressed, that is on purpose. After: the webhook is not set or points elsewhere, or the secrets differ between `.env.local` and Vercel. Run step 9 again; if step 6 was run twice, run steps 7 to 9. |
| Buttons under the bot's messages do nothing | `allowed_updates` is missing `callback_query`. Run step 9 again. |
| "Connect Telegram" is missing on the site | It disappears once a chat is linked, on purpose. Otherwise `TELEGRAM_BOT_USERNAME` or `TELEGRAM_LINK_CODE` is not set in Vercel, or the code is not 24 to 64 letters, digits, `-` or `_`. |
| The site refuses the password | `SIFT_PASSWORD` or `SESSION_SECRET` is missing in Vercel or too short (12 and 32 characters), or differs from `.env.local`. Run step 7, then deploy again. |
| Every save fails with an AI error | The provider's key is missing (Settings names it) or wrong, or `SIFT_MODEL` names a model the provider does not have. |
| Pages are slow | The database region is far from `fra1`. |

### WhatsApp setup

For a WhatsApp-only installation, use this path in place of the Telegram bot creation, secrets and webhook steps. The database, password, AI provider and deployment steps are shared.

1. Create a Green-API instance and link the bot phone in its console. Copy the WhatsApp variables from `.env.example` into `.env.local` and the intended Vercel environment. [Sign up](https://console.green-api.com/registration)
2. Run the additive migration before deploying. Set `SIFT_WHATSAPP_SCHEDULES=off` during initial verification.
3. Deploy and run `npm run webhook:whatsapp -- https://your-site.example`. Sign in, select **Connect WhatsApp**, enter your number including country code, then tap **Connect** in the message.
4. Send a link and tap **Favorite** on its card. Check Favorites on the site. Enable schedules after checking real delivery receipts. [Delivery settings and rollback](docs/configuration.md#whatsapp)
