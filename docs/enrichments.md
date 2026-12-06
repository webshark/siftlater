# Enrichments

An enrichment adds structured details to a saved item. A recipe gets ingredients and steps, a repository gets
stars and a license, and a place mentioned in a guide gets a map link. SiftLater stores public source details in
`items.extras` and uses them on item pages, share pages and Telegram cards.

SiftLater supports 33 Enrichments. The catalog below lists the facts each can show and where they come from.
Details depend on the saved link and the information its publisher or catalog provides. Re-read an older
item to check it for Enrichments.

Most types use public lookups, publisher metadata or the existing AI summary call. Add
`TMDB_READ_ACCESS_TOKEN` for movie metadata and watch providers from TMDB. Set `SIFT_WATCH_REGION` to
choose the country for streaming availability and Steam prices. `SEMANTIC_SCHOLAR_API_KEY` is optional
for paper lookups. The [configuration guide](configuration.md#optional-features) explains how to get the keys.

Write `Gift for Maya` on a line in a saved link's note to make it a gift idea. Change or remove that line to
update the recipient. The label appears on the private item page.

## How an enrichment works

The shared types and fact rows live in [`lib/extras.ts`](../lib/extras.ts). Catalog lookups and event parsing live in
[`lib/enrichments/`](../lib/enrichments/). The item and share pages reuse the same display components. An enrichment is four small pieces:

| Piece | What it is | Repository example |
|---|---|---|
| A type | The facts, as a TypeScript type with a `type` name, added to the `Extra` union | `RepoExtra` |
| A builder | A pure function that turns an outside answer into that type, checking every field. Returns `null` when the answer is not usable | `repoExtra(info)` |
| A detector | The place that decides an item is this kind of thing and calls the builder | `github()` in `lib/extract.ts` |
| A display | Rows from `factRows()` for the Details panel, a catalog card, or a section of its own, plus a line in `badges()` for the Telegram card | the `'repo'` cases |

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

   A catalog fact sheet (a product, a film, a job) needs no type of its own: add its heading to
   `detailHeadings` in `lib/enrichments/details.ts` and build it with `detail(type, name, facts)`. It shows as a
   card in `app/_components/CatalogSection.tsx`; give the type an icon and colour in `detailLooks` there. An
   `About` fact becomes the description, up to three short facts whose labels are in `STAT_LABELS` show large,
   and the rest are rows, with icons by label from `rowIcons`. Pass a picture as the fifth argument to `detail()`
   to show a cover, poster or icon: `artwork()` keeps it only from a catalog's own image host (`ART_HOSTS`), over
   https, so add the host there when you add a catalog. A shape for it goes in `detailLooks`.

   A date written as `YYYY-MM-DD` shows as a date, and a deadline label in `DEADLINES` adds a countdown. Countdowns
   are worked out in the browser (`<Countdown>`), because the item page is cached for a day.

   Lists to tick off use `<TickList>`. Ticks are kept in the reader's browser, per item, and are matched by their
   text, so a re-read keeps the ones that still apply.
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
  must describe the item, never its owner. Gift recipients are read from the note only on the private page.
- **Mind the service's terms.** Some limit what may be stored and for how long. Google Places allows keeping
  a place's id, not its name, address or rating, so a place keeps only what the item said plus Google's id,
  and asks Google for the id alone (a field mask of `places.id`, which is free; a test pins it). Say in the
  pull request what yours allows.

## Not built yet

Useful work for a first contribution to the framework itself, not only a type:

- **Across items.** The bot answering "where was that ramen place?" from places rather than summaries. The
  Shelves page (`app/shelves/page.tsx`) already gathers places by area, recipes, books, films and dates.
- **A shopping list** button on the Telegram card of a recipe.
- **Refreshing.** Facts are read once. Kept items could be re-checked in the morning run.

Open an issue before starting one of these, so two people do not build it twice.

## Types

### Facts from a link or a lookup

| Type | Facts | Source |
|---|---|---|
| `repo` | Stars, forks, language, license, last push, website | GitHub API |
| `package` | Latest version, recent downloads and release date when available | npm, PyPI with PyPI Stats, crates.io |
| `model` | Downloads, license, size | Hugging Face API |
| `tool` | What it is, site, repository (AI tools and apps named in a video) | GitHub search, checked by lookup |
| `paper` | Authors, abstract, citations and linked code when available | arXiv, DOI or Semantic Scholar links |
| `book` | Author, year, pages, reading time, cover | Open Library (no key) |
| `movie` | Year, rating, runtime, poster and regional watch providers when available | Movie metadata or IMDb/TMDB link with TMDB token |
| `music` | Track, album or artist with cover art, a click-to-load player on Spotify and a listen link | Spotify oEmbed, Apple Music lookup, schema.org |
| `podcast` | Show, artwork, length and credited guests when published | Spotify, Apple Podcasts, audio RSS and schema.org |
| `app` | Icon, platform, price, rating | Apple App Store lookup and Google Play/schema.org |
| `game` | Header image, platform, store price and Metacritic score when available | Steam store data or schema.org |
| `company` | Description and official site when known | Main entity from a publisher, Wikipedia or Wikidata |
| `person` | Name, public role or description, and official site when known | Person profile metadata, Wikipedia or Wikidata |
| `profile` | A saved X, Instagram, TikTok, Threads, GitHub, Bluesky or YouTube account: name, handle, bio, picture and the links it lists. Follower and post counts only for verified, business or organization accounts; a private account shows its name and handle only. Never looked up from a video or post that mentions it | The site's public API (GitHub, Bluesky), the channel page (YouTube), or ScrapeCreators with the transcript key (about $0.002) |
| `product` | Price, availability, rating | schema.org |
| `job` | Company, location, salary range, closing date | schema.org |
| `course` | Provider, length, price, level | schema.org |
| `listing` | Price, rooms, area (real estate) | schema.org |
| `drink` | Wine, beer or coffee with named maker, style or region | Exact details from the saved material |
| `ticker` | Issuer name, explicitly printed stock symbol and exchange when given | Saved material |

### Checklists

| Type | Facts | Source |
|---|---|---|
| `recipe` | Ingredients to tick off, steps, time, servings; keep the screen on. Shopping list still to come | schema.org, or the model |
| `howto` | Steps, tools, materials | schema.org, or the transcript |
| `workout` | Exercises, sets, reps, equipment | transcript |
| `checklist` | Things to do or check, to tick off: checklists, tips, rules, steps. Replaces the takeaways on the page | the model |

### Dated things

| Type | Facts | Source |
|---|---|---|
| `event` | Date, venue, tickets and a countdown; calendar file, snooze until a week before | schema.org |
| `deal` | Code, discount, a countdown and a day-before snooze for a verified expiry date | Saved material. Full ISO or written English dates with a year. |

### Located things

| Type | Facts | Source |
|---|---|---|
| `place` | Restaurants, cafes, bars, hotels, shops, sights: name, area, map link (exact with a Google key) | the model, Google Places ids |
| `itinerary` | Day-by-day stops with map links | Saved material, with matching Places when known |

### Pulled from the text

| Type | Facts | Source |
|---|---|---|
| `quotes` | Direct quotes and nearby speaker attribution when supplied | Saved material |
| `prompts` | Exact AI prompts with a copy button | Saved material |
| `snippets` | Copyable commands and configuration, with line breaks preserved | Complete source lines and article code blocks |
| `claims` | Numerical claims quoted from the item and the source it cites | Saved material |
| `gift` | A private gift recipient | A `Gift for …` line in the owner's note |

## Projects worth reading first

- [metascraper](https://github.com/microlinkhq/metascraper): rules per site for page metadata.
- [recipe-scrapers](https://github.com/hhursev/recipe-scrapers): recipe extraction for hundreds of sites; its
  per-site fixes are a catalogue of edge cases.
- [Karakeep](https://github.com/karakeep-app/karakeep): a bookmark app with AI tagging.
- [ftr-site-config](https://github.com/fivefilters/ftr-site-config): crowd-kept extraction rules per site.
- [schema.org](https://schema.org/docs/full.html): the types sites already publish.
