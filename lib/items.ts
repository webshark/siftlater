// Every read and write of saved items goes through here. Each function takes the user it is for as its first
// argument, and every query names that user (a test in lib/sift.test.ts checks this), so one user can never
// see, change or be matched against another user's items. The one exception is a public share link, which is
// found by its random token alone.
import { randomBytes } from 'node:crypto';
import { itemMutation, linkInsert, sql, type MutationReceipt } from './db.ts';
import { embedSetup, expireDays, searchCutoff, sharing } from './config.ts';
import { bust, cached, DAY, deployment, itemTag } from './cache.ts';
import type { ExportItem } from './export.ts';
import type { Extra } from './extras.ts';

/** Runs a write to one item, then drops that item's cached page so the next open shows the change. */
async function writing<T>(id: number, write: Promise<T>): Promise<T> {
  const result = await write;
  await bust(itemTag(id));
  return result;
}

export type Tab = 'new' | 'viewed' | 'keep' | 'archive' | 'all';

export type Item = {
  id: number;
  url: string | null;
  kind: string;
  source: string | null;
  title: string | null;
  author: string | null;
  thumbnail: string | null;
  length: string | null;
  note: string | null;
  summary: string | null;
  takeaways: string[];
  relevance: string | null;
  related_notes: string[];
  topic: string | null;
  topic_color: number | null;
  tags: string[];
  status: 'pending' | 'ready' | 'failed';
  /** Still "pending" long after it should have finished: the run was probably cut off. */
  stale: boolean;
  error: string | null;
  viewed_at: string | null;
  kept: boolean;
  /** A screenshot the owner sent (the item itself is the image). */
  has_image: boolean;
  /** A stored copy of the thumbnail, for sites whose image links expire. */
  has_cover: boolean;
  /** 1 to 5, how much it matters to the reader's work; null without imported notes. */
  score: number | null;
  archived_at: string | null;
  snooze_until: string | null;
  /** Set while the item has a public share link. */
  share_token: string | null;
  share_include_screenshot: boolean;
  /** ISO 639-1 code of the item's language, when known. */
  lang: string | null;
  /** Facts about the thing itself, such as a repository's stars (lib/extras.ts). */
  extras: Extra[];
  created_at: string;
};

// Everything except the heavy columns (full text and image bytes).
/** The "how this connects" text, or null when the model rated the item unrelated (1 of 5): it only says so. */
export const connects = (i: Pick<Item, 'relevance' | 'score'>) => (i.score === 1 ? null : i.relevance);

const STALE = "(status = 'pending' and updated_at < now() - interval '6 minutes')";
const cols = `id, url, kind, source, title, author, thumbnail, length, note, summary, takeaways, relevance,
  related_notes, topic, topic_color, tags, status, error, viewed_at, kept, image is not null as has_image, cover is not null as has_cover, created_at,
  score, archived_at, snooze_until, share_token, share_include_screenshot, lang, extras,
  ${STALE} as stale`;

const asItem = (r: Record<string, any>): Item => ({ ...r, id: Number(r.id) }) as Item;

// "Waiting" is what the New tab, the digest and the daily pick show: not opened, not archived, not snoozed.
const WAITING = `viewed_at is null and archived_at is null and (snooze_until is null or snooze_until <= now())`;

// The similarity floor for search by meaning is SIFT_SEARCH_CUTOFF (lib/config.ts), 0.35 by default, set by
// hand from test queries on the gateway's default model. Other embedding models may need their own value.

/** How long ago an item was saved: within the last week, month or year, or before that. */
export type Since = 'week' | 'month' | 'year' | 'older';
export const SINCES: Since[] = ['week', 'month', 'year', 'older'];
const SINCE_DAYS: Record<Since, number> = { week: 7, month: 30, year: 365, older: 365 };

/** How long an item takes: under 5 minutes, 5 to 20, or over 20. */
export type Length = 'short' | 'medium' | 'long';
export const LENGTHS: Length[] = ['short', 'medium', 'long'];
// ponytail: minutes are read from the shown text ("45 sec", "12 min", "6 min read", from minutes() and the article
// reader in lib/extract.ts), so no column or backfill is needed. A test fails if those formats change; a repository's
// "owner/repo" and an empty length match no bucket. Store a number instead if lengths ever get another format.
const MINUTES = `(case when length ~ '^[0-9]+ sec$' then 0
  when length ~ '^[0-9]+ min( read)?$' then split_part(length, ' ', 1)::int end)`;

type ListOptions = {
  tab?: Tab; topic?: string; q?: string; qv?: number[] | null; shared?: boolean; limit?: number;
  /** Filters: the platform (`source`), the content type (`kind`) and when it was saved. */
  source?: string; kind?: string; since?: Since; length?: Length;
};

export async function listItems(uid: number, opts: ListOptions): Promise<Item[]> {
  return (await listPage(uid, opts)).items;
}

export async function listPage(uid: number, opts: ListOptions & { offset?: number }) {
  const tab = opts.tab ?? 'new';
  const topic = opts.topic || null;
  const q = opts.q?.trim() || null;
  const qv = q && opts.qv?.length ? JSON.stringify(opts.qv) : null;
  // Only vectors made by the current model are comparable (and of the same size) with the query's.
  const model = embedSetup()?.key ?? null;
  const shared = Boolean(opts.shared);
  const source = opts.source || null;
  const kind = opts.kind || null;
  const days = opts.since ? SINCE_DAYS[opts.since] : null;
  const older = opts.since === 'older';
  const length = opts.length ?? null;
  // A search looks through everything, by words and by meaning; the tabs only apply when browsing.
  const rows = await sql`
    select *, count(*) over ()::int as total_matches from (
      select ${sql.unsafe(cols)},
        (${q}::text is not null and search @@ websearch_to_tsquery('english', coalesce(${q}::text, ''))) as word_hit,
        case when ${qv}::vector is null or embedding is null or embed_model is distinct from ${model} then 0
             else 1 - (embedding <=> ${qv}::vector) end as meaning
      from items
      where user_id = ${uid} and (${q}::text is not null
             or ${shared}
             or ${tab} = 'all'
             or (${tab} = 'new' and ${sql.unsafe(WAITING)})
             or (${tab} = 'viewed' and viewed_at is not null and archived_at is null)
             or (${tab} = 'keep' and kept)
             or (${tab} = 'archive' and archived_at is not null))
        and (${topic}::text is null or topic = ${topic})
        and (${source}::text is null or source = ${source})
        and (${kind}::text is null or kind = ${kind})
        and (${length}::text is null
             or (${length} = 'short' and ${sql.unsafe(MINUTES)} < 5)
             or (${length} = 'medium' and ${sql.unsafe(MINUTES)} between 5 and 20)
             or (${length} = 'long' and ${sql.unsafe(MINUTES)} > 20))
        and (${days}::int is null or (created_at >= now() - make_interval(days => ${days}::int)) <> ${older})
        and (not ${shared} or share_token is not null)
    ) x
    where ${q}::text is null or word_hit or meaning >= ${searchCutoff()}
    order by case when ${q}::text is null then 0 else word_hit::int * 0.3 + meaning end desc,
             case when ${tab} = 'new' then score end desc nulls last,
             created_at desc, id desc
    limit ${opts.limit ?? 200} offset ${opts.offset ?? 0}`;
  return { items: rows.map(asItem), total: Number(rows[0]?.total_matches ?? 0) };
}

export type Counts = Record<Tab, number> & {
  /** Items with a public link right now. */ shared: number;
  /** Ready items with an Enrichment that has a shelf (`SHELF_TYPES`). */ shelves: number;
};

/** Enrichment types the Shelves page gathers across items. */
export const SHELF_TYPES = ['recipe', 'book', 'movie', 'music', 'podcast', 'game', 'paper', 'course', 'place', 'itinerary', 'event',
  'deal', 'job', 'repo', 'tool', 'model', 'package', 'app', 'howto', 'workout', 'checklist', 'prompts', 'snippets'];
const SHELF_MATCH = SHELF_TYPES.map((type) => JSON.stringify([{ type }]));
// An archived item stays off the shelves unless it was kept: dropping one says it is not wanted.
const ON_SHELF = `status = 'ready' and (archived_at is null or kept)`;

export async function counts(uid: number): Promise<Counts> {
  const [r] = await sql`
    select count(*) filter (where ${sql.unsafe(WAITING)})::int as new,
           count(*) filter (where viewed_at is not null and archived_at is null)::int as viewed,
           count(*) filter (where kept)::int as keep,
           count(*) filter (where archived_at is not null)::int as archive,
           count(*) filter (where share_token is not null)::int as shared,
           count(*) filter (where ${sql.unsafe(ON_SHELF)} and extras @> any(${SHELF_MATCH}::jsonb[]))::int as shelves,
           count(*)::int as all
    from items where user_id = ${uid}`;
  return r as Counts;
}

// ponytail: the newest 500 shelf items; page it if a shelf ever needs more.
/** Ready items with an Enrichment that belongs on a shelf, newest first. */
export async function shelfItems(uid: number): Promise<Item[]> {
  const rows = await sql`
    select ${sql.unsafe(cols)} from items
    where user_id = ${uid} and ${sql.unsafe(ON_SHELF)} and extras @> any(${SHELF_MATCH}::jsonb[])
    order by created_at desc limit 500`;
  return rows.map(asItem);
}

export async function topics(uid: number): Promise<{ topic: string; n: number; color: number | null }[]> {
  return (await sql`
    select topic, count(*)::int as n, min(topic_color)::int as color from items where user_id = ${uid} and topic is not null
    group by topic order by n desc, topic`) as { topic: string; n: number; color: number | null }[];
}

/** The platforms and content types a user's items come in, most used first: the choices of the list's filters. */
export async function facets(uid: number): Promise<{ sources: string[]; kinds: string[] }> {
  const rows = (await sql`
    select 'source' as f, source as v, count(*) as n from items where user_id = ${uid} and source is not null group by source
    union all
    select 'kind', kind, count(*) from items where user_id = ${uid} group by kind
    order by n desc, v`) as { f: string; v: string }[];
  return {
    sources: rows.filter((r) => r.f === 'source').map((r) => r.v),
    kinds: rows.filter((r) => r.f === 'kind').map((r) => r.v),
  };
}

export async function getItem(uid: number, id: number): Promise<Item | null> {
  const rows = await sql`select ${sql.unsafe(cols)} from items where user_id = ${uid} and id = ${id}`;
  return rows[0] ? asItem(rows[0]) : null;
}

class NotCacheable extends Error {}

/**
 * Everything the item page needs to draw its main part, from the cache when it is there. A new item is put
 * here as soon as it finishes processing (see lib/process.ts), so its first open does not wait for the
 * database. Kept for 24 hours and dropped on any change to a column the page shows (`writing` above).
 *
 * Only finished ("ready") items are ever cached. An item still being worked on, a failed one or a missing
 * one is read from the database every time. That is what lets a new item be cached the moment it is ready
 * without first having to clear anything.
 */
export async function itemPage(uid: number, id: number): Promise<{ item: Item; content: string | null } | null> {
  const fresh = async () => {
    const item = await getItem(uid, id);
    return item ? { item, content: await getContent(uid, id) } : null;
  };
  try {
    // The user is part of the key: an entry is only ever served to the user it was read for.
    return await cached(['item-page', deployment(), String(uid), String(id)], [itemTag(id)], DAY, async () => {
      const page = await fresh();
      if (page?.item.status !== 'ready') throw new NotCacheable(); // an error is never stored
      return page;
    });
  } catch (e) {
    if (e instanceof NotCacheable) return fresh();
    throw e;
  }
}

export async function getContent(uid: number, id: number): Promise<string | null> {
  const rows = await sql`select content from items where user_id = ${uid} and id = ${id}`;
  return rows[0]?.content ?? null;
}

// The screenshot when there is one, otherwise the stored thumbnail.
const IMAGE = `coalesce(image, cover) as image, coalesce(image_mime, cover_mime) as image_mime`;

/**
 * The user's next items after `after` for the export downloads, oldest first, full text included. Read a few
 * at a time (a long transcript is hundreds of kilobytes) so no single answer from the database gets too large.
 * Share tokens, chat ids, vectors and image bytes are deliberately not selected.
 */
export async function exportPage(uid: number, after: number, limit = 20): Promise<ExportItem[]> {
  const rows = await sql`
    select id, url, kind, source, title, author, thumbnail, length, lang, topic, tags, note, summary, takeaways,
           relevance, related_notes, score, content, status, kept, share_token is not null as shared,
           image is not null as has_image, created_at, viewed_at, archived_at, snooze_until
    from items where user_id = ${uid} and id > ${after} order by id limit ${limit}`;
  return rows.map((r) => ({ ...r, id: Number(r.id) }) as ExportItem);
}

export async function getImage(uid: number, id: number): Promise<{ data: Buffer; mime: string } | null> {
  return asImage(await sql`select ${sql.unsafe(IMAGE)} from items
    where user_id = ${uid} and id = ${id} and (image is not null or cover is not null)`);
}

function asImage(rows: Record<string, any>[]): { data: Buffer; mime: string } | null {
  if (!rows[0]) return null;
  const raw = rows[0].image as Buffer | string;
  // The HTTP driver returns bytea as a "\x..." hex string.
  const data = typeof raw === 'string' ? Buffer.from(raw.replace(/^\\x/, ''), 'hex') : Buffer.from(raw);
  return { data, mime: rows[0].image_mime ?? 'image/jpeg' };
}

export async function related(uid: number, item: Item): Promise<Item[]> {
  if (!item.topic) return [];
  const rows = await sql`
    select ${sql.unsafe(cols)} from items
    where user_id = ${uid} and topic = ${item.topic} and id <> ${item.id} and status = 'ready'
    order by created_at desc limit 3`;
  return rows.map(asItem);
}

export const markViewed = (uid: number, id: number) =>
  writing(id, sql`update items set viewed_at = now() where user_id = ${uid} and id = ${id} and viewed_at is null`);
// No cache drop here on purpose: only failed or stuck items are retried, and those are never cached. A drop
// in this request would also throw away the entry that processing fills when the item becomes ready.
// Only one retry can acquire the item, even when the same link arrives in two chats.
export const markPending = async (uid: number, id: number) =>
  (await sql`update items set status = 'pending', error = null, updated_at = now()
    where user_id = ${uid} and id = ${id} and (status = 'failed' or ${sql.unsafe(STALE)}) returning id`).length > 0;

export async function findByUrl(uid: number, url: string): Promise<{ id: number; title: string | null; status: string } | null> {
  const [r] = await sql`select id, title, status from items where user_id = ${uid} and url = ${url} order by id limit 1`;
  return r ? { id: Number(r.id), title: r.title, status: r.status } : null;
}
/** Only a newly inserted or successfully reclaimed link should start paid work. */
export async function claimLink(uid: number, link: { url: string; kind: string; source: string; note?: string; chatId?: number }) {
  const { url, kind, source, note, chatId } = link;
  const write = linkInsert(uid, url);
  const [added] = await write`insert into items (user_id, url, kind, source, note, tg_chat_id)
    select ${uid}, ${url}, ${kind}, ${source}, ${note?.trim() || null}, ${chatId ?? null}
    where not exists (select 1 from items where user_id = ${uid} and url = ${url}) returning id`;
  if (added) return { id: Number(added.id), claimed: true, title: null };
  const existing = await findByUrl(uid, url);
  if (!existing) throw new Error('This save was removed.');
  const claimed = existing.status !== 'ready' && await markPending(uid, existing.id);
  if (claimed && note) await setNote(uid, existing.id, note);
  return { ...existing, claimed };
}

/** Back to New: unread, unarchived, unsnoozed, and its waiting time starts again. */
export const markNew = (uid: number, id: number) => writing(id, sql`update items set viewed_at = null, archived_at = null, snooze_until = null,
  waiting_since = now(), last_call_at = null where user_id = ${uid} and id = ${id}`);
export const setArchived = (uid: number, id: number, archived: boolean) =>
  writing(id, sql`update items set archived_at = ${archived ? new Date().toISOString() : null}, snooze_until = null where user_id = ${uid} and id = ${id}`);
// A snooze restarts the waiting time from the day it ends and cancels any warning already sent.
export const snooze = (uid: number, id: number, until: Date) =>
  writing(id, sql`update items set snooze_until = ${until.toISOString()}, archived_at = null, viewed_at = null,
    last_call_at = null, waiting_since = ${until.toISOString()} where user_id = ${uid} and id = ${id}`);
/** A new link gets a fresh token and its own screenshot choice. Reusing a link keeps that choice. */
export async function setShared(uid: number, id: number, on: boolean, includeScreenshot = false): Promise<void> {
  if (on && !sharing()) throw new Error('Sharing is turned off (SIFT_SHARING)');
  const token = on ? randomBytes(18).toString('base64url') : null;
  await writing(id, sql`update items set
    share_token = case when ${on} then coalesce(share_token, ${token}) end,
    share_include_screenshot = case
      when not ${on} then false
      when share_token is not null then share_include_screenshot
      else ${includeScreenshot} and image is not null
    end
    where user_id = ${uid} and id = ${id}`);
}

function canReadShare(token: string): boolean {
  // Turning sharing off suspends all links without discarding their tokens.
  return sharing() && /^[A-Za-z0-9_-]{24}$/.test(token);
}

export type SharedItem = Pick<Item, 'id' | 'lang' | 'url' | 'kind' | 'source' | 'title' | 'author' | 'thumbnail' | 'length' | 'summary' | 'takeaways' | 'topic' | 'topic_color' | 'tags' | 'has_image' | 'has_cover' | 'created_at' | 'extras'> & {
  /** What was said in a video (or in the video of a post), when a transcript exists. Null for everything else. */
  transcript: string | null;
};

// Both paths use the same public projection. Only the screenshot opt-in differs.
const sharedColumns = `id, lang, url, kind, source, title, author, thumbnail, length, summary, takeaways, topic, topic_color,
      tags, cover is not null as has_cover, created_at, extras,
      case when content like '%No transcript was available for this video%' then null
           when kind in ('video', 'short') then nullif(btrim(content), '')
           when kind = 'post' and content like '%Said in the video:%' then btrim(content)
      end as transcript`;

/** The owner can review the public page without creating or looking up a share token. */
export async function previewShare(uid: number, id: number, screenshot: boolean): Promise<SharedItem | null> {
  if (!sharing()) return null;
  const [row] = await sql`select ${sql.unsafe(sharedColumns)}, (${screenshot} and image is not null) as has_image
    from items where user_id = ${uid} and id = ${id} and status = 'ready'`;
  return row ? ({ ...row, id: Number(row.id) } as SharedItem) : null;
}

/**
 * What a share link shows. Only the public parts: never your note, the "connects to your work" text (it is
 * drawn from your private notes) or the score. A video's transcript is included, since the video itself is
 * public; the full text of an article or repository is not, because that would republish someone's page.
 * Enrichment facts (a recipe, a checklist, places) are included: they describe the item, not its owner.
 */
export async function getShared(token: string): Promise<SharedItem | null> {
  if (!canReadShare(token)) return null;
  // The marker text is NO_TRANSCRIPT in lib/extract.ts (a test keeps the two in step).
  const rows = await sql`select ${sql.unsafe(sharedColumns)}, (share_include_screenshot and image is not null) as has_image
    from items where share_token = ${token} and status = 'ready'`;
  return rows[0] ? ({ ...rows[0], id: Number(rows[0].id) } as SharedItem) : null;
}

export async function getSharedImage(token: string) {
  if (!canReadShare(token)) return null;
  // Check consent in the same query that reads the bytes, even when the image URL is opened directly.
  return asImage(await sql`
    select case when share_include_screenshot and image is not null then image else cover end as image,
           case when share_include_screenshot and image is not null then image_mime else cover_mime end as image_mime
    from items where share_token = ${token} and status = 'ready'
      and ((share_include_screenshot and image is not null) or cover is not null)`);
}

/** Stores an item's vector with the key of the model that made it. */
export const setEmbedding = (uid: number, id: number, v: number[], model: string) =>
  sql`update items set embedding = ${JSON.stringify(v)}::vector, embed_model = ${model} where user_id = ${uid} and id = ${id}`;

export type Triage = 'keep' | 'later' | 'done' | 'drop';

/** One tap from Telegram. Keep and Done take it out of New; Drop archives it (never deletes). */
export async function triage(uid: number, id: number, action: Triage, laterUntil: Date, receipt?: MutationReceipt): Promise<boolean> {
  const write = itemMutation(uid, receipt);
  const rows =
    action === 'keep' ? await write`update items set kept = true, viewed_at = coalesce(viewed_at, now()), archived_at = null, snooze_until = null where user_id = ${uid} and id = ${id} returning id` // same as setKept(uid, id, true)
    : action === 'done' ? await write`update items set viewed_at = coalesce(viewed_at, now()), snooze_until = null where user_id = ${uid} and id = ${id} returning id`
    : action === 'drop' ? await write`update items set archived_at = now(), snooze_until = null where user_id = ${uid} and id = ${id} returning id`
    : await write`update items set snooze_until = ${laterUntil.toISOString()}, viewed_at = null, archived_at = null,
        last_call_at = null, waiting_since = ${laterUntil.toISOString()} where user_id = ${uid} and id = ${id} returning id`;
  await bust(itemTag(id));
  return rows.length > 0;
}
/**
 * Keeping works the same from the site and from Telegram: the item is decided, so it leaves New (and Archive).
 * Un-keeping restarts the waiting time, so an old warning cannot archive it the next morning.
 */
export const setKept = (uid: number, id: number, kept: boolean) =>
  writing(
    id,
    kept
      ? sql`update items set kept = true, viewed_at = coalesce(viewed_at, now()), archived_at = null, snooze_until = null where user_id = ${uid} and id = ${id}`
      : sql`update items set kept = false, last_call_at = null, waiting_since = now() where user_id = ${uid} and id = ${id}`,
  );

/** Moves an item to another category. An existing category keeps its spelling and color; a new one takes the least-used color. */
export async function setTopic(uid: number, id: number, wanted: string): Promise<void> {
  const name = wanted.replace(/\s+/g, ' ').trim().slice(0, 40);
  if (!name) return;
  const all = await topics(uid);
  const known = all.find((t) => t.topic.toLowerCase() === name.toLowerCase());
  await writing(id, sql`update items set topic = ${known?.topic ?? name}, topic_color = ${known?.color ?? leastUsedColor(all)} where user_id = ${uid} and id = ${id}`);
}

/** A new category takes the palette color used least so far. */
export function leastUsedColor(existing: { color: number | null }[], palette = 6): number {
  const used = Array.from({ length: palette }, (_, i) => existing.filter((t) => t.color === i).length);
  return used.indexOf(Math.min(...used));
}
/** Adds a line to the item's note (a reply to its card in Telegram). Returns the item's title, or null if it is gone. */
export async function addNote(uid: number, id: number, text: string, receipt?: MutationReceipt): Promise<{ title: string | null; added: boolean } | null> {
  const line = text.trim().slice(0, 2000);
  // `added` is false when the note was already at its 2000-character limit, so the bot can say so.
  const write = itemMutation(uid, receipt);
  const rows = await write`with old as (select length(coalesce(note, '')) as n from items where user_id = ${uid} and id = ${id})
    update items set note = case when coalesce(note, '') = '' then ${line} else left(note || E'\n' || ${line}, 2000) end
    where user_id = ${uid} and id = ${id} returning title, length(note) > (select n from old) as added`;
  await bust(itemTag(id));
  return rows[0] ? { title: rows[0].title, added: Boolean(rows[0].added) } : null;
}

export const setNote = (uid: number, id: number, note: string) =>
  writing(id, sql`update items set note = ${note.trim() || null} where user_id = ${uid} and id = ${id}`);
export const deleteItem = (uid: number, id: number) => writing(id, sql`delete from items where user_id = ${uid} and id = ${id}`);

export async function createItem(uid: number, v: {
  url?: string | null;
  note?: string | null;
  kind?: string;
  source?: string;
  image?: Buffer;
  imageMime?: string;
  chatId?: number;
}): Promise<number> {
  const image = v.image ? `\\x${v.image.toString('hex')}` : null;
  const rows = await sql`
    insert into items (user_id, url, note, kind, source, image, image_mime, tg_chat_id)
    values (${uid}, ${v.url ?? null}, ${v.note?.trim() || null}, ${v.kind ?? 'article'}, ${v.source ?? null},
            ${image}::bytea, ${v.imageMime ?? null}, ${v.chatId ?? null})
    returning id`;
  return Number(rows[0].id);
}

/** Items for the bot to answer from: the best text matches plus the most recent ones. */
export async function itemsForQuestion(uid: number, question: string, qv?: number[] | null) {
  const v = qv?.length ? JSON.stringify(qv) : null;
  const model = embedSetup()?.key ?? null;
  // Any word may match (OR), because a whole question rarely matches as a phrase.
  const words = question.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? [];
  const tsq = [...new Set(words)].slice(0, 20).join(' | ') || 'zzzzzz';
  return (await sql`
    with matches as (
      select id, ts_rank(search, to_tsquery('english', ${tsq})) as rank from items
      where user_id = ${uid} and status = 'ready' and search @@ to_tsquery('english', ${tsq})
      order by rank desc limit 40
    ), meaning as (
      select id, rank from (
        select id, case when embed_model = ${model} then (1 - (embedding <=> ${v}::vector))::real end as rank from items
        where user_id = ${uid} and ${v}::vector is not null and status = 'ready' and embedding is not null
      ) m where rank is not null order by rank desc limit 20
    ), recent as (
      select id, 0::real as rank from items where user_id = ${uid} and status = 'ready' order by created_at desc limit 80
    )
    select i.id, i.title, i.topic, i.summary, i.note, to_char(i.created_at, 'YYYY-MM-DD') as saved
    from items i join (select id, max(rank) as rank from (select * from matches union all select * from meaning union all select * from recent) u group by id) p
      on p.id = i.id
    where i.user_id = ${uid}
    order by p.rank desc, i.created_at desc`).map((r) => ({ ...r, id: Number(r.id) })) as {
    id: number; title: string; topic: string | null; summary: string | null; note: string | null; saved: string;
  }[];
}

/** What the weekly digest lists: everything waiting, most relevant first within each topic. */
export async function unviewed(uid: number): Promise<Item[]> {
  const rows = await sql`select ${sql.unsafe(cols)} from items
    where user_id = ${uid} and ${sql.unsafe(WAITING)} and status = 'ready'
    order by max(score) over (partition by topic) desc nulls last, topic nulls last, score desc nulls last, created_at desc
    limit 60`;
  return rows.map(asItem);
}

/** The next waiting item to go through in chat. Every decision takes an item out of waiting, so no skip list is needed. */
export async function nextWaiting(uid: number): Promise<Item | null> {
  const rows = await sql`select ${sql.unsafe(cols)} from items
    where user_id = ${uid} and ${sql.unsafe(WAITING)} and status = 'ready'
    order by last_call_at nulls last, score desc nulls last, created_at desc limit 1`;
  return rows[0] ? asItem(rows[0]) : null;
}

/** Today's pick: the most relevant waiting items not picked in the last week. Call markPicked for the ones sent. */
export async function pickForToday(uid: number, n: number, exclude: number[] = []): Promise<Item[]> {
  const rows = await sql`select ${sql.unsafe(cols)} from items where user_id = ${uid} and id <> all(${exclude}::bigint[]) and ${sql.unsafe(WAITING)} and status = 'ready'
      and (picked_at is null or picked_at < now() - interval '7 days')
    order by score desc nulls last, picked_at nulls first, created_at desc limit ${n}`;
  return rows.map(asItem);
}
export const markPicked = (uid: number, id: number) => sql`update items set picked_at = now() where user_id = ${uid} and id = ${id}`;

/** Snoozed items whose time has come. Their waiting time starts again from today. */
export async function wakeSnoozed(uid: number): Promise<Item[]> {
  const rows = await sql`update items set snooze_until = null, waiting_since = now(), last_call_at = null
    where user_id = ${uid} and snooze_until <= now() and archived_at is null returning ${sql.unsafe(cols)}`;
  await bust(...rows.map((r) => itemTag(Number(r.id))));
  // Opened while snoozed: nothing to bring back.
  return rows.map(asItem).filter((i) => !i.viewed_at);
}

// A warning older than this no longer counts (expiry was switched off for a while, or the morning run did
// not happen): the item is warned again before anything is archived.
const STALE_WARNING_DAYS = 14;

/**
 * How many days before archiving the "last call" warning goes out. `days` is the whole wait: the user's
 * expireDays() (SIFT_EXPIRE_DAYS by default).
 */
export const warnDays = (days = expireDays()) => (days >= 6 ? 3 : 1);

/** Items that will be archived soon and have not been warned yet. Call markWarned once the warning is sent. */
export async function dueForLastCall(uid: number, days = expireDays()): Promise<Item[]> {
  if (!days) return []; // expiry is off
  const rows = await sql`select ${sql.unsafe(cols)} from items
    where user_id = ${uid} and ${sql.unsafe(WAITING)} and not kept and status <> 'pending'
      and (last_call_at is null or last_call_at < now() - make_interval(days => ${STALE_WARNING_DAYS}))
      and waiting_since < now() - make_interval(days => ${Math.max(0, days - warnDays(days))})
    order by waiting_since limit 50`;
  return rows.map(asItem);
}
export const markWarned = (uid: number, ids: number[]) =>
  sql`update items set last_call_at = now() where user_id = ${uid} and id = any(${ids}::bigint[])`;

/** Archives only items that were warned at least warnDays() ago and are still untouched. Returns how many. */
export async function archiveExpired(uid: number, days = expireDays()): Promise<number> {
  if (!days) return 0; // expiry is off
  const rows = await sql`update items set archived_at = now()
    where user_id = ${uid} and ${sql.unsafe(WAITING)} and not kept and last_call_at < now() - make_interval(days => ${warnDays(days)})
      and last_call_at > now() - make_interval(days => ${STALE_WARNING_DAYS})
    returning id`;
  await bust(...rows.map((r) => itemTag(Number(r.id))));
  return rows.length;
}

/** One kept item to bring back, the one seen least recently, opened at least two weeks ago. Call markResurfaced once sent. */
export async function resurfaceKept(uid: number): Promise<Item | null> {
  const rows = await sql`select ${sql.unsafe(cols)} from items where user_id = ${uid} and kept and status = 'ready' and archived_at is null
      and coalesce(resurfaced_at, viewed_at, created_at) < now() - interval '14 days'
    order by coalesce(resurfaced_at, viewed_at, created_at) limit 1`;
  return rows[0] ? asItem(rows[0]) : null;
}
export const markResurfaced = (uid: number, id: number) => sql`update items set resurfaced_at = now() where user_id = ${uid} and id = ${id}`;

/** Ready items with no vector from the current model: saved before search by meaning, a failed embedding, or a model change. */
export async function missingEmbeddings(uid: number, limit: number, model: string): Promise<{ id: number; text: string }[]> {
  return (await sql`select id, concat_ws(E'\n', title, topic, summary, takeaways::text, tags::text, note) as text
    from items where user_id = ${uid} and status = 'ready' and (embedding is null or embed_model is distinct from ${model}) and coalesce(summary, title, '') <> ''
    order by id desc limit ${limit}`).map((r) => ({ id: Number(r.id), text: r.text }));
}

/** Imported notes (any folder of Markdown files) that share words with this item. */
export async function matchingNotes(uid: number, text: string): Promise<{ title: string; body: string }[]> {
  const words = text.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? [];
  const tsq = [...new Set(words)].slice(0, 25).join(' | ');
  if (!tsq) return [];
  return (await sql`
    select title, body from notes where user_id = ${uid} and search @@ to_tsquery('english', ${tsq})
    order by ts_rank(search, to_tsquery('english', ${tsq})) desc limit 4`) as { title: string; body: string }[];
}

/** Only one approval can take a video from the subtitle question into paid processing. */
export async function claimAudio(uid: number, id: number, revision?: string) {
  const rows = await writing(id, sql`update items set status='pending', error=null, updated_at=now()
    where user_id = ${uid} and id=${id} and status='failed' and (${revision ?? null}::timestamptz is null or updated_at=${revision ?? null}::timestamptz) and error='This video has no subtitles. Watching it costs about 1 cent.' returning id`);
  return rows.length > 0;
}

// Claim the receipt, update only items still in the same waiting period, and advance the
// digest clock in one statement. A simultaneous webhook or retry can claim it only once.
export async function applyScheduledReceipt(uid: number, instance: string, chat: string, message: string) {
  await sql`with receipt as (
    update wa_schedule s set applied_at=greatest(d.delivered_at,s.created_at)
    from wa_delivery d, users u
    where s.user_id=${uid} and u.id=s.user_id and u.status='active' and u.wa_chat_id=s.chat and u.wa_instance=s.instance
      and s.instance=${instance} and s.chat=${chat} and s.message_id=${message} and s.applied_at is null
      and d.user_id=s.user_id and d.instance=s.instance and d.chat=s.chat and d.message_id=s.message_id
    returning s.kind,s.item_ids,s.created_at,s.applied_at
  ), changed as (
    update items i set
      picked_at=case when r.kind in ('pick','wake') then greatest(i.picked_at,r.applied_at) else i.picked_at end,
      resurfaced_at=case when r.kind='resurface' then greatest(i.resurfaced_at,r.applied_at) else i.resurfaced_at end,
      last_call_at=case when r.kind='warn' then greatest(i.last_call_at,r.applied_at) else i.last_call_at end
    from receipt r where i.user_id = ${uid} and i.id=any(r.item_ids) and i.waiting_since<=r.created_at
      and (r.kind<>'warn' or i.last_call_at is null or i.last_call_at < r.created_at-interval '14 days')
      and i.archived_at is null and i.snooze_until is null and (
        (r.kind in ('warn','pick','wake') and i.viewed_at is null and not i.kept) or
        (r.kind='resurface' and i.kept and i.viewed_at<=r.created_at))
  ) insert into settings(user_id,key,value)
    select ${uid},'last_digest_at',floor(extract(epoch from applied_at)*1000)::bigint::text from receipt where kind='digest'
    on conflict(user_id,key) do update set value=greatest(settings.value::bigint,excluded.value::bigint)::text`;
}
