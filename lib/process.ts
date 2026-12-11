// Takes a freshly saved item from "pending" to "ready": read it, summarize it, file it.
import { sql, getSetting, setSetting } from './db.ts';
import { expiringImage, extract, fetchImage, NeedsAudio, readCatalogJson, NO_TRANSCRIPT, THIN, type Extracted } from './extract.ts';
import { buildProfile, profileFrom, cleanLang, cleanScore, embed, embedKey, scriptLanguage, summarize } from './ai.ts';
import { getImage, itemPage, leastUsedColor, matchingNotes, setEmbedding, topics } from './items.ts';
import { bust, itemTag } from './cache.ts';
import { itemCard, update, type Chat } from './chat.ts';
import { safe, siteUrl } from './telegram.ts';
import { cardButtons } from './bot.ts';
import { PALETTE } from './topics.ts';
import { monthlySaves, transcribeMode } from './config.ts';
import { timeZone } from './when.ts';
import { takeRead } from './usage.ts';
import { verifiedTools } from './enrichments/catalog.ts';
import { noteWithoutGift, sourceExtras } from './enrichments/source.ts';
import { checklistExtra, placeList, recipeExtra, type Extra, type PlaceExtra } from './extras.ts';
import { googlePlaceId } from './extract.ts';
import { getUser } from './users.ts';
import { say } from './i18n/bot.ts';

// Postgres text columns reject NUL characters, which turn up in scraped pages and READMEs.
const clean = (s: string | null | undefined) => (s ?? '').replace(/\u0000/g, '').trim();

export function summaryPreview(summary: string, title: string | null): string {
  const text = clean(summary).replace(/\s+/g, ' ');
  const first = text.match(/^.*?[.!?。！？](?=\s|$)/u)?.[0] ?? text;
  if (first === title) return '';
  const chars = Array.from(first);
  return chars.length > 200 ? chars.slice(0, 199).join('').trimEnd() + '…' : first;
}

function plainError(e: unknown, isImage: boolean): string {
  const msg = e instanceof Error ? e.message : String(e);
  // The free model cannot look at images; say so instead of showing a bare API error.
  // Stored on the item, so in the language of its owner when it failed.
  const t = say().errors;
  if (isImage && /Bad Request|image|file|vision/i.test(msg)) return t.images;
  if (/timeout|timed out|aborted/i.test(msg)) return t.slow;
  if (/Free tier|credits/i.test(msg)) return t.plan;
  if (/No (object|output) generated|did not match schema/i.test(msg)) return t.unreadable;
  return clean(msg).slice(0, 300);
}

/**
 * What the reader is working toward: their goals from the Settings page plus the profile of their imported notes.
 * Never throws: a failed profile must not stop things from being saved.
 */
async function readerProfile(uid: number, deadline: number): Promise<string | null> {
  const [goals, fromNotes] = await Promise.all([
    getSetting(uid, 'goals').catch((e) => (console.error('goals not read:', (e as Error)?.message), null)),
    notesProfile(uid, deadline),
  ]);
  return profileFrom(goals, fromNotes);
}

/** The profile of the reader's imported notes, built once and kept. Never throws. */
async function notesProfile(uid: number, deadline: number): Promise<string | null> {
  try {
    const saved = await getSetting(uid, 'career_profile');
    if (saved) return saved;
    // ponytail: reads the longest notes up to ~120k characters. Import a focused folder, not a whole vault.
    const all = (await sql`select title, body from notes where user_id = ${uid} order by length(body) desc limit 60`) as { title: string; body: string }[];
    if (!all.length) return null;
    const profile = clean(await buildProfile(all, deadline));
    if (profile) await setSetting(uid, 'career_profile', profile);
    return profile || null;
  } catch (e) {
    console.error('work profile not built:', (e as Error)?.message);
    return null;
  }
}

/** Google's id for each place, when a key is set. Free (ids only); a failed lookup leaves that place as a search link. */
function withPlaceIds(places: PlaceExtra[]): Promise<PlaceExtra[]> {
  return Promise.all(
    places.map(async (p) => {
      const placeId = await googlePlaceId(p.name, p.area).catch((e) => (console.error('place lookup failed:', (e as Error)?.message), null));
      return placeId && /^[\w-]{10,300}$/.test(placeId) ? { ...p, placeId } : p;
    }),
  );
}

/**
 * Callers pass only ids of items they found through the user's own queries; everything below is done for the
 * item's own user. `chat` is the initiating destination; `ackId` is Telegram's editable acknowledgment;
 * `audio` allows paying to watch a video when it has no subtitles; a user whose choice is "auto" always allows it.
 */
export async function processItem(id: number, opts: { notify: boolean; chat?: Chat | null; ackId?: number; audio?: boolean }): Promise<void> {
  let row: Record<string, any> | undefined;
  try {
    [row] = await sql`select id, user_id, url, note, status, extras, image is not null as has_image, tg_chat_id from items where id = ${id}`;
  } catch (e) {
    console.error(`processItem ${id}: could not load the item:`, (e as Error)?.message);
    return;
  }
  if (!row) return;
  const uid = Number(row.user_id);
  const chatId = opts.chat === undefined ? (row.tg_chat_id ? Number(row.tg_chat_id) : null) : opts.chat;
  if (chatId && typeof chatId !== 'number' && chatId.uid !== uid) return;
  const link = `${siteUrl()}/item/${id}`;
  // The function is cut off at 300 seconds; stop model calls early enough to record a clean failure.
  const deadline = Date.now() + 270_000;
  const wasReady = row.status === 'ready';
  try {
    await sql`update items set status = 'pending', error = null, updated_at = now() where user_id = ${uid} and id = ${id}`;
    // Only a finished item can be in the cache. Re-reading one (rare) must drop that entry; a new, failed
    // or stuck item has none, and dropping here would also discard the entry filled at the end.
    if (wasReady) await bust(itemTag(id));
    // Taken before anything paid. The item stays, failed, so Retry reads it once the month turns.
    const user = await getUser(uid);
    const limit = monthlySaves();
    if (limit && !user?.is_admin && !(await takeRead(uid, timeZone(user?.timezone), limit)))
      throw new Error(say().errors.monthly(limit));
    const image = row.has_image ? await getImage(uid, id) : null;
    const previous: Extra[] = row.extras ?? [];
    const ex: Extracted = image
      ? { kind: 'image', source: say().imageSource, content: '' }
      : await extract(row.url, { previous, audio: opts.audio || transcribeMode(user ?? {}) === 'auto' });

    const readable = ex.content.replace(NO_TRANSCRIPT, '').replace(THIN, '').trim();
    if (!image && !ex.title && readable.length < 80) throw new Error('No text could be read from this link.');

    const sourceNote = noteWithoutGift(row.note);
    const topicRows = await topics(uid);
    const profile = await readerProfile(uid, deadline);
    const notes = profile ? await matchingNotes(uid, `${ex.title ?? ''} ${sourceNote ?? ''} ${ex.content.slice(0, 3000)}`).catch(() => []) : [];
    // A saved account is filed under People, whatever it posts about, and its card says all a takeaway would.
    const isAccount = ex.extras?.some((e) => e.type === 'profile') ?? false;
    const s = await summarize({
      kind: ex.kind,
      source: ex.source,
      title: ex.title,
      author: ex.author,
      content: ex.content,
      note: sourceNote,
      topics: topicRows.map((t) => t.topic),
      profile,
      notes,
      image: image ? { data: new Uint8Array(image.data), mime: image.mime } : undefined,
      deadline,
      hasRecipe: ex.extras?.some((e) => e.type === 'recipe'),
      isAccount,
    });

    // Reuse an existing topic whatever its capitalization; it keeps the color it got when first seen.
    const wanted = isAccount ? 'People' : clean(s.topic).slice(0, 40);
    const known = topicRows.find((t) => t.topic.toLowerCase() === wanted.toLowerCase());
    const topic = known?.topic ?? (wanted || null);
    const topicColor = topic ? (known?.color ?? leastUsedColor(topicRows, PALETTE.length)) : null;
    const title = clean(s.title).slice(0, 200) || clean(ex.title).slice(0, 200) || null;

    // Related notes: the model's picks when it names real ones, otherwise the two best text matches.
    const relevance = profile ? clean(s.relevance) || null : null;
    const allowedNotes = new Set(notes.map((n) => n.title));
    const picked = s.relatedNotes.filter((t) => allowedNotes.has(t));
    const relatedNotes = !relevance ? [] : picked.length ? picked.slice(0, 3) : notes.slice(0, 2).map((n) => n.title);
    // Publisher facts take priority over a model's reading. Dedicated guides already have their own
    // list of steps, so they take the place of the generic checklist.
    const recipe = ex.extras?.find((e) => e.type === 'recipe') ?? recipeExtra(s.recipe, 'model');
    const reported = sourceExtras(s.sourceDetails, [ex.title, ex.content].filter(Boolean).join('\n'))
      .filter(e => !ex.extras?.some(existing => existing.type === e.type) && (e.type !== 'howto' || !recipe));
    const published = (ex.extras ?? []).filter(e => e !== recipe && (e.type !== 'howto' || !recipe));
    const hasSteps = [...published, ...reported].some(e => e.type === 'howto' || e.type === 'workout');
    const extras: Extra[] = [
      ...published,
      ...reported,
      ...[recipe, recipe || hasSteps ? null : checklistExtra(s.checklist)].filter((e) => e !== null),
      ...(await withPlaceIds(placeList(s.places))),
      ...(ex.kind === 'video' || ex.kind === 'short' ? await verifiedTools(s.tools, [ex.title, ex.content].filter(Boolean).join('\n'), readCatalogJson, previous) : []),
    ];
    // Older enrichment readers cannot distinguish an empty result from a provider outage.
    // Catalog readers handle outages themselves. An event that disappeared must lose its calendar action.
    const stored = extras.length ? extras : previous.filter(e => ['repo', 'recipe', 'place', 'checklist'].includes(e.type));
    // Keep a copy of thumbnails whose links expire. Failing to get one is not worth failing the save.
    const cover = !image && expiringImage(ex.thumbnail) ? await fetchImage(ex.thumbnail!).catch(() => null) : null;
    const [saved] = await sql`update items set
        cover = coalesce(${cover ? `\\x${cover.data.toString('hex')}` : null}::bytea, cover),
        cover_mime = coalesce(${cover?.mime ?? null}, cover_mime),
        kind = ${ex.kind}, source = ${clean(ex.source)}, title = ${title}, author = ${clean(ex.author) || null},
        thumbnail = ${ex.thumbnail ?? null}, length = ${ex.length ?? null},
        extras = ${JSON.stringify(stored)}::jsonb, content = ${clean(ex.content).slice(0, 400_000) || null},
        summary = ${clean(s.summary)}, takeaways = ${JSON.stringify(isAccount ? [] : s.takeaways.slice(0, 15).map(clean))}::jsonb,
        relevance = ${relevance}, score = ${relevance ? cleanScore(s.score) : null},
        lang = ${cleanLang(s.language, scriptLanguage(`${ex.title ?? ''}\n${ex.content}`))},
        related_notes = ${JSON.stringify(relatedNotes)}::jsonb,
        topic = ${topic}, topic_color = ${topicColor}, tags = ${JSON.stringify(s.tags.slice(0, 5).map(clean))}::jsonb,
        status = 'ready', error = null, updated_at = now()
      where user_id = ${uid} and id = ${id}
      returning not exists (select 1 from items where user_id = ${uid} and id <> ${id} and status = 'ready') as first_ready`;
    if (!saved) return; // Removed while processing.

    // Pre-cache: load the finished page data into the cache now, so the first open does not wait for the
    // database. (No drop first: nothing is cached for an item that was not ready, see itemPage.)
    // Never worth failing a save over.
    if (!wasReady) await itemPage(uid, id).catch((e) => console.error(`pre-cache ${id} failed:`, (e as Error)?.message));

    // Search by meaning, when it is on. Its own catch: a failed embedding must not fail the save (the morning run retries it).
    const model = embedKey();
    if (model)
      await embed([title, topic, s.summary, s.takeaways.join('\n'), s.tags.join(', '), row.note].filter(Boolean).join('\n'))
        .then((v) => setEmbedding(uid, id, v, model))
        .catch((e) => console.error(`embedding ${id} not saved:`, (e as Error)?.message));

    if (opts.notify && chatId) {
      const t = say();
      const name = safe(title ?? t.untitled);
      const filed = topic ? t.filed(safe(topic), Boolean(row.note)) : '';
      // A WhatsApp card is one block of text over its buttons, so the title leads there, in bold.
      const text = typeof chatId === 'number'
        ? `<b>${t.saved}</b> ${name}\n<i>${filed ? filed + '.' : t.savedNoTopic}</i>`
        : `<b>${name}</b>\n${t.savedTick} · <i>${filed || t.noTopic}</i>`;
      // Show what was learned on the first successful save. Keep subsequent confirmations short.
      const preview = saved.first_ready ? summaryPreview(s.summary, title) : '';
      // A failed confirmation must not undo a successful save.
      await update(chatId, opts.ackId, preview ? `${text}\n${safe(preview)}` : text, cardButtons(id), itemCard(id, true)).catch((e) =>
        console.error('confirmation not sent:', (e as Error)?.message),
      );
    }
  } catch (e) {
    const reason = plainError(e, Boolean(row.has_image));
    // Log the message only: full model errors can carry the prompt, which holds the reader's notes.
    console.error(`processItem ${id} failed:`, (e as Error)?.message);
    const failed = await sql`update items set status = 'failed', error = ${reason}, updated_at = now() where user_id = ${uid} and id = ${id} returning updated_at::text as revision`.catch((err) =>
      console.error(`processItem ${id}: could not record the failure:`, (err as Error)?.message),
    );
    if (wasReady) await bust(itemTag(id));
    if (opts.notify && chatId && failed?.[0] && e instanceof NeedsAudio) {
      // Saved, and waiting for a yes before spending on the audio.
      const t = say();
      await update(chatId, opts.ackId, t.noSubtitles, [
        [{ text: t.watchVideo, callback_data: `audio:${id}` }],
        [{ text: t.open, url: link }],
      ], { kind: 'audio', id, actions: ['audio'], revision: failed[0].revision }).catch(() => {});
    } else if (opts.notify && chatId) {
      await update(chatId, opts.ackId, say().couldNotRead(safe(reason)), [
        [{ text: say().open, url: link }],
      ]).catch(() => {});
    }
  }
}
