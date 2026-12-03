# Enrichments

An enrichment adds structured details to a saved item. A recipe gets ingredients and steps, a repository gets
stars and a license, and a place mentioned in a guide gets a map link. SiftLater stores these details in
`items.extras` and uses them on item pages, share pages and Telegram cards.

Eight enrichments are implemented:

- **GitHub repositories:** stars, forks, language, license, last push and website, in the Details panel.
- **Recipes:** ingredients to tick off, the steps, servings and time, and a button that keeps the screen on.
  Taken exactly from the page's schema.org data when it has one recipe, otherwise read by the model from a
  caption or transcript (the page then says to check the quantities).
- **Places:** each restaurant, cafe, bar, hotel, shop or sight the item recommends, with a Google Maps link.
  With `GOOGLE_MAPS_API_KEY` set, the link opens the exact place; without it, it is a search.
- **Checklists:** when an item's main content is things to do or check (a checklist, tips, rules, steps), the
  full list to tick off, shown in place of the takeaways. A recipe wins over a checklist of the same steps.
- **Hugging Face models:** a model card link gets its monthly downloads, license and parameter count when published.
- **Tools in videos:** up to three software names from the source text are searched on GitHub. A second repository lookup confirms the description and website. Ambiguous names are skipped.
- **Open Library books:** work, edition and ISBN links get the author, year and cover when available. Page counts come from specific editions.
- **Events:** a page with one dated schema.org event gets its date, venue, ticket link and a calendar download. On the private item page, a week-before reminder appears when the date is inside the normal snooze window.

This page explains how to add another, and lists the ones worth building.

## How an enrichment works

The shared types and fact rows live in [`lib/extras.ts`](../lib/extras.ts). Catalog lookups and event parsing live in
[`lib/enrichments/`](../lib/enrichments/). The item and share pages reuse the same display components. An enrichment is four small pieces:

| Piece | What it is | Repository example |
|---|---|---|
| A type | The facts, as a TypeScript type with a `type` name, added to the `Extra` union | `RepoExtra` |
| A builder | A pure function that turns an outside answer into that type, checking every field. Returns `null` when the answer is not usable | `repoExtra(info)` |
| A detector | The place that decides an item is this kind of thing and calls the builder | `github()` in `lib/extract.ts` |
| A display | Rows from `factRows()` for the Details panel, or a section of its own, plus a line in `badges()` for the Telegram card | the `'repo'` cases |

There are three ways to detect one, cheapest first:

| Detector | When to use it | Example |
|---|---|---|
| The link | One site, with an API | `github()` returns a `RepoExtra` |
| The page's schema.org data | Pages publish it (recipes, events, products, jobs). `article()` collects every JSON-LD object with `ldObjects()` | `recipeFromLd()` |
| The model | Captions, transcripts and screenshots. Add a field to `Summary` in `lib/ai.ts` with `.catch(...)`, so a malformed answer drops your field, never the summary | `recipe`, `places` and `checklist` |

`lib/process.ts` puts the three together and stores them; the item page and card show them.

## Add your own

1. **Pick one thing and three to seven facts.** Choose facts a reader would act on ("last push 2 years ago"),
   and skip the rest. Take the type name from the list below when it is there.
2. **Add the type** to `lib/extras.ts` and to the `Extra` union. Include `checkedAt` (when the facts were read):
   facts are a snapshot and the page says so.
3. **Write the builder** next to it, like `repoExtra`. It takes the raw answer (`any`) and returns your type or
   `null`. Treat every field as hostile: check its type, cap its length, and accept a URL only when it starts
   with `http://` or `https://`.
4. **Detect it** (see the table above). From a reader, return `extras: [yourExtra(...)]` with a `null`
   filtered out. From the model, describe the field narrowly, say in the prompt never to invent what the
   material does not give, and build your type from it in `lib/process.ts`.
5. **Show it.** For a few facts, add a `case` to `factRows()` returning `{ label, value, href?, icon? }` rows in the
   order they should appear. For a list or steps, add a section to `app/_components/Extras.tsx` and place it in
   `app/item/[id]/page.tsx`. Headings that frame content go in `lib/labels.ts`, in each of its languages. Add a
   line to `badges()` when one short fact belongs on the card. Fact rows and section headings can name an icon
   from `app/_components/Icon.tsx`, which uses Lucide geometry.
6. **Test it.** One test in `lib/sift.test.ts`, like "repoExtra keeps only checked facts from GitHub": a good
   answer, a hostile one (wrong types, a `javascript:` link), and an error answer. Pure, no network: stub
   `fetch` when a lookup is involved, as the place lookup test does.
7. **If it calls a service that needs a key,** follow the rule for optional features in `AGENTS.md`: a setting
   in `lib/config.ts`, a line on the Settings page, a row in `docs/configuration.md` and in `.env.example`.
8. **Run** `npm run typecheck && npm test`, add your type's row to the table below, and open a pull request.

No database change is needed: `items.extras` holds any type.

## Rules every enrichment follows

These come from `AGENTS.md`; an enrichment that breaks one will not be merged.

- **A model never supplies a link.** A link is built from an id a service confirmed (a repository's full name,
  a place id), or it is a plain search link. Models invent convincing URLs.
- **Outside data is checked, not trusted.** The builder is the only way facts get in. `factRows` values are
  rendered as text; an `href` is used only when it is http(s).
- **Fixed hosts through `api()`, user links through `safeGet` / `follow`.** Never `fetch` a link a user sent.
- **It must step aside quietly.** A missing key, a rate limit or a failed call returns no facts and never fails
  the save. A temporary catalog outage on re-read keeps the last verified snapshot. Re-reading an event page
  that has removed or cancelled its event clears the calendar action.
- **Paid calls are recorded** with `spent()`, and one costing more than a fraction of a cent waits for the
  user's tap.
- **Facts are shared.** The public share page shows the same sections as the item page, so an enrichment's facts
  must describe the item, never its owner (nothing from their notes or goals).
- **Mind the service's terms.** Some limit what may be stored and for how long. Google Places allows keeping
  a place's id, not its name, address or rating, so a place keeps only what the item said plus Google's id,
  and asks Google for the id alone (a field mask of `places.id`, which is free; a test pins it). Say in the
  pull request what yours allows.

## Not built yet

Useful work for a first contribution to the framework itself, not only a type:

- **Sharing shapes.** `TickList` in `app/_components/Extras.tsx` is shared by recipes and checklists; the
  places section is a list with map links. `howto` and `workout` should reuse the first, `itinerary` the second,
  rather than each adding its own.
- **Deals:** reuse the event date and reminder controls for expiry dates.
- **Across items.** A view of every saved place by city, and the bot answering "where was that ramen place?"
  from places rather than summaries.
- **A shopping list** button on the Telegram card of a recipe.
- **Refreshing.** Facts are read once. Kept items could be re-checked in the morning run.

Open an issue before starting one of these, so two people do not build it twice.

## Types

Status: **built**, **planned** (wanted, design agreed above) or **idea** (open for discussion).

### Facts from a link or a lookup

| Type | Facts | Source | Status |
|---|---|---|---|
| `repo` | Stars, forks, language, license, last push, website | GitHub API | built |
| `package` | Version, weekly downloads, last release | npm, PyPI, crates.io | idea |
| `model` | Downloads, license, size | Hugging Face API | built |
| `tool` | What it is, site, repository (AI tools and apps named in a video) | GitHub search, checked by lookup | built |
| `paper` | Authors, abstract, citations, link to code | arXiv, Semantic Scholar | idea |
| `book` | Author, year, pages, cover | Open Library (no key) | built |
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
| `recipe` | Ingredients, steps, time, servings; keep the screen on. Shopping list still to come | schema.org, or the model | built |
| `howto` | Steps, tools, materials | schema.org, or the transcript | idea |
| `workout` | Exercises, sets, reps, equipment | transcript | idea |
| `checklist` | Things to do or check, to tick off: checklists, tips, rules, steps. Replaces the takeaways on the page | the model | built |

### Dated things

| Type | Facts | Source | Status |
|---|---|---|---|
| `event` | Date, venue, tickets; calendar file, snooze until a week before | schema.org | built |
| `deal` | Code, discount, expiry | text | idea |

### Located things

| Type | Facts | Source | Status |
|---|---|---|---|
| `place` | Restaurants, cafes, bars, hotels, shops, sights: name, area, map link (exact with a Google key) | the model, Google Places ids | built |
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
