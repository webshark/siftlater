# Extenders

An extender notices that a saved item is a particular kind of thing (a repository, a recipe, a place) and
adds a few checked facts about it. The facts are stored as data in `items.extras` and shown in the item
page's Details panel and on the Telegram card.

One extender exists today: **GitHub repositories** (stars, forks, language, license, last push, website).
This page explains how to add another, and lists the ones worth building.

## How an extender works

Everything lives in [`lib/extras.ts`](../lib/extras.ts). An extender is four small pieces:

| Piece | What it is | The repo extender's |
|---|---|---|
| A type | The facts, as a TypeScript type with a `type` name, added to the `Extra` union | `RepoExtra` |
| A builder | A pure function that turns an outside answer into that type, checking every field. Returns `null` when the answer is not usable | `repoExtra(info)` |
| A detector | The place that decides an item is this kind of thing and calls the builder | `github()` in `lib/extract.ts` |
| A display | A branch in `factRows()` (the Details panel) and, when one fact deserves it, in `badge()` (the Telegram card) | the `'repo'` cases |

A reader in `lib/extract.ts` returns the facts as `extras` on what it extracted. `lib/process.ts` stores them,
and the item page and card show them. None of that needs changing for a new type.

## Add your own

1. **Pick one thing and three to seven facts.** Choose facts a reader would act on ("last push 2 years ago"),
   and skip the rest. Take the type name from the list below when it is there.
2. **Add the type** to `lib/extras.ts` and to the `Extra` union. Include `checkedAt` (when the facts were read):
   facts are a snapshot and the page says so.
3. **Write the builder** next to it, like `repoExtra`. It takes the raw answer (`any`) and returns your type or
   `null`. Treat every field as hostile: check its type, cap its length, and accept a URL only when it starts
   with `http://` or `https://`.
4. **Detect it** in the reader for that site in `lib/extract.ts`, and return `extras: [yourExtra(...)]` with a
   `null` filtered out. Detection today is by link (the reader for that site). See "Not built yet" for the others.
5. **Show it.** Add a `case` to `factRows()` returning `{ label, value, href? }` rows in the order they should
   appear, and to `badge()` when one short fact belongs on the card.
6. **Test it.** One test in `lib/sift.test.ts`, like "repoExtra keeps only checked facts from GitHub": a good
   answer, a hostile one (wrong types, a `javascript:` link), and an error answer. Pure, no network.
7. **If it calls a service that needs a key,** follow the rule for optional features in `AGENTS.md`: a setting
   in `lib/config.ts`, a line on the Settings page, a row in `docs/configuration.md` and in `.env.example`.
8. **Run** `npm run typecheck && npm test`, add your type's row to the table below, and open a pull request.

No database change is needed: `items.extras` holds any type.

## Rules every extender follows

These come from `AGENTS.md`; an extender that breaks one will not be merged.

- **A model never supplies a link.** A link is built from an id a service confirmed (a repository's full name,
  a place id), or it is a plain search link. Models invent convincing URLs.
- **Outside data is checked, not trusted.** The builder is the only way facts get in. `factRows` values are
  rendered as text; an `href` is used only when it is http(s).
- **Fixed hosts through `api()`, user links through `safeGet` / `follow`.** Never `fetch` a link a user sent.
- **It must step aside quietly.** A missing key, a rate limit or a failed call returns no facts and never fails
  the save. A re-read that gets none keeps the facts already stored.
- **Paid calls are recorded** with `spent()`, and one costing more than a fraction of a cent waits for the
  user's tap.
- **Facts are not shared.** The public share page shows only what `getShared()` selects, and extras are not
  in it. Do not add them without asking in an issue first.
- **Mind the service's terms.** Some (Google Places, for one) limit what may be stored and for how long. Say
  in the pull request what yours allows.

## Not built yet

Useful work for a first contribution to the framework itself, not only a type:

- **Reading schema.org data.** Most recipe, event, product and job pages publish their facts as JSON-LD.
  `article()` already parses the page; a helper that returns its JSON-LD objects would let many types be
  detected for free.
- **Things an item mentions.** A video naming five restaurants has five places, not one. This needs an
  optional list of named things in the summary call (`lib/ai.ts`), each then confirmed by a lookup.
- **Shapes beyond a facts panel.** Today every extra is a list of label and value rows. Three more shapes are
  planned, each one component shared by several types:
  - a **checklist** (recipe, how-to, workout): items to tick off, and steps;
  - a **dated thing** (event, deal): a date that drives snooze and reminders;
  - a **located thing** (place, itinerary): a map link, and a view of saved places by city.
- **Refreshing.** Facts are read once. Kept items could be re-checked in the morning run.

Open an issue before starting one of these, so two people do not build it twice.

## Types

Status: **built**, **planned** (wanted, design agreed above) or **idea** (open for discussion).

### Facts from a link or a lookup

| Type | Facts | Source | Status |
|---|---|---|---|
| `repo` | Stars, forks, language, license, last push, website | GitHub API | built |
| `package` | Version, weekly downloads, last release | npm, PyPI, crates.io | idea |
| `model` | Downloads, license, size | Hugging Face API | planned |
| `tool` | What it is, site, repository (AI tools and apps named in a video) | GitHub search, checked by lookup | planned |
| `paper` | Authors, abstract, citations, link to code | arXiv, Semantic Scholar | idea |
| `book` | Author, year, pages, cover | Open Library (no key) | planned |
| `movie` | Year, rating, runtime, where to stream | TMDB | idea |
| `music` | Album, track or artist, with a player | oEmbed | idea |
| `podcast` | Show, length, guests | schema.org, RSS | idea |
| `app` | Platform, price, rating | App Store and Play pages (schema.org) | idea |
| `game` | Platform, price, rating | Steam store data | idea |
| `company` | What it does, site | lookup | idea |
| `person` | Who the speaker or author is, site | lookup, checked | idea |
| `product` | Price, availability, rating | schema.org | idea |
| `job` | Company, location, salary range, closing date | schema.org | idea |
| `course` | Provider, length, price, level | schema.org | idea |
| `listing` | Price, rooms, area (real estate) | schema.org | idea |
| `drink` | Wine, beer or coffee: maker, style, region | model only | idea |
| `ticker` | Name and symbol only. No prices and no signals | lookup | idea |

### Checklists

| Type | Facts | Source | Status |
|---|---|---|---|
| `recipe` | Ingredients, steps, times, servings; cook mode, shopping list | schema.org, or the transcript | planned |
| `howto` | Steps, tools, materials | schema.org, or the transcript | idea |
| `workout` | Exercises, sets, reps, equipment | transcript | idea |
| `tips` | A "10 ways to" list as items to tick off | text | idea |

### Dated things

| Type | Facts | Source | Status |
|---|---|---|---|
| `event` | Date, venue, tickets; calendar file, snooze until a week before | schema.org | planned |
| `deal` | Code, discount, expiry | text | idea |

### Located things

| Type | Facts | Source | Status |
|---|---|---|---|
| `place` | Restaurants and hotels: address, rating, price level, map link | Google Places, or OpenStreetMap | planned |
| `itinerary` | Day-by-day stops, each one a place | transcript, then `place` | idea |

### Pulled from the text

| Type | Facts | Source | Status |
|---|---|---|---|
| `quotes` | The memorable lines and who said them | text | idea |
| `prompts` | The exact AI prompts shown, with a copy button | text | idea |
| `snippets` | Install lines, commands and config from tutorials | text | idea |
| `claims` | The numbers a piece rests on, with its stated source | text | idea |
| `gift` | A product tagged with who it is for, from the owner's note | text and note | idea |

## Projects worth reading first

- [metascraper](https://github.com/microlinkhq/metascraper): rules per site for page metadata.
- [recipe-scrapers](https://github.com/hhursev/recipe-scrapers): recipe extraction for hundreds of sites; its
  per-site fixes are a catalogue of edge cases.
- [Karakeep](https://github.com/karakeep-app/karakeep): a bookmark app with AI tagging.
- [ftr-site-config](https://github.com/fivefilters/ftr-site-config): crowd-kept extraction rules per site.
- [schema.org](https://schema.org/docs/full.html): the types sites already publish.
