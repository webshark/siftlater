// npm run test:db — the rules that live in SQL, run against the separate "sift_test" database.
import { test, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { sql } from './db.ts';
import * as I from './items.ts';
import { forUser, readsThisMonth, spent, takeRead } from './usage.ts';

before(async () => {
  // A hard stop: these tests wipe tables, so they only ever run on the test database.
  const [{ db }] = await sql`select current_database() as db`;
  assert.equal(db, 'sift_test', 'refusing to run database tests outside sift_test');
});

// These tests must not depend on what .env.local happens to say: every optional setting starts from its
// default before each test, and the originals are put back at the end.
const SETTINGS = ['SIFT_AI', 'SIFT_MODEL', 'SIFT_EMBED_AI', 'SIFT_EMBED_MODEL', 'SIFT_SEARCH_MEANING', 'SIFT_SEARCH_CUTOFF', 'SIFT_SHARING', 'SIFT_EXPIRE_DAYS', 'SIFT_MONTHLY_SAVES',
  'SIFT_WHATSAPP_ACCESS', 'SIFT_WHATSAPP_SCHEDULES', 'SIFT_CHANNEL'];
const original = Object.fromEntries(SETTINGS.map((k) => [k, process.env[k]]));
// The database's own requests, which a test that replaces fetch must let through: Neon, or the Docker proxy.
const isDatabase = (u: URL) => u.pathname === '/sql' && (u.hostname.endsWith('.neon.tech') || u.href === process.env.DATABASE_HTTP_URL);
after(() => {
  for (const k of SETTINGS) original[k] === undefined ? delete process.env[k] : (process.env[k] = original[k]);
});

// The user most tests act as: the one a self-hosted SiftLater has (the migration makes it).
const U = 1;

beforeEach(async () => {
  for (const k of SETTINGS) delete process.env[k];
  await sql`truncate items restart identity`;
  await sql`truncate settings`;
  await sql`truncate notes`;
  await sql`truncate login_attempts`;
  await sql`truncate spend`;
  await sql`delete from users where id <> ${U}`;
  await sql`update users set status = 'active', tg_chat_id = null, tg_link_code = null, sessions_after = null,
              timezone = null, digest_day = null, daily_pick = null, expire_days = null, transcribe = null where id = ${U}`;
});

/** A ready item of user `uid`; `set` is raw SQL for the fields a test cares about. */
async function item(title: string, set = '', uid = U): Promise<number> {
  const [r] = await sql`insert into items (user_id, url, title, summary, status) values (${uid}, ${`https://t.invalid/${title}`}, ${title}, 'summary', 'ready') returning id`;
  if (set) await sql`update items set ${sql.unsafe(set)} where id = ${Number(r.id)}`;
  return Number(r.id);
}
const row = async (id: number) => (await sql`select * from items where id = ${id}`)[0];
const ids = (rows: { id: number }[]) => rows.map((r) => r.id);

test('tabs: an item is in exactly the lists its state says', async () => {
  const fresh = await item('fresh');
  const viewed = await item('viewed', 'viewed_at = now()');
  const kept = await item('kept', 'kept = true, viewed_at = now()');
  const archived = await item('archived', 'archived_at = now()');
  const snoozed = await item('snoozed', "snooze_until = now() + interval '2 days'");
  assert.deepEqual(await I.counts(U), { new: 1, viewed: 2, keep: 1, archive: 1, shared: 0, shelves: 0, all: 5 });
  assert.deepEqual(ids(await I.listItems(U, { tab: 'new' })), [fresh]);
  assert.deepEqual(ids(await I.listItems(U, { tab: 'archive' })), [archived]);
  assert.deepEqual(ids(await I.listItems(U, { tab: 'keep' })), [kept]);
  assert.ok(!ids(await I.listItems(U, { tab: 'viewed' })).includes(archived));
  assert.ok(ids(await I.listItems(U, { tab: 'all' })).includes(snoozed));
  assert.ok(viewed);
});

test('filters: platform, type and when it was saved', async () => {
  const yt = await item('yt', "source = 'YouTube', kind = 'video', created_at = now() - interval '2 days'");
  const short = await item('short', "source = 'TikTok', kind = 'short', created_at = now() - interval '20 days'");
  const old = await item('old', "source = 'YouTube', kind = 'video', created_at = now() - interval '400 days'");
  const post = await item('post', "source = 'X', kind = 'post', archived_at = now(), created_at = now() - interval '100 days'");
  const all = (o: object) => I.listItems(U, { tab: 'all', ...o }).then(ids);
  assert.deepEqual(await all({ source: 'YouTube' }), [yt, old]);
  assert.deepEqual(await all({ kind: 'short' }), [short]);
  assert.deepEqual(await all({ since: 'week' }), [yt]);
  assert.deepEqual(await all({ since: 'month' }), [yt, short]);
  assert.deepEqual(await all({ since: 'year' }), [yt, short, post]);
  assert.deepEqual(await all({ since: 'older' }), [old]);
  assert.deepEqual(await all({ source: 'YouTube', since: 'year' }), [yt], 'filters combine');
  assert.deepEqual(ids(await I.listItems(U, { tab: 'archive', kind: 'post' })), [post], 'and work within a tab');
  assert.deepEqual(ids(await I.listItems(U, { tab: 'archive', kind: 'video' })), []);
  assert.deepEqual(await I.facets(U), { sources: ['YouTube', 'TikTok', 'X'], kinds: ['video', 'post', 'short'] });
});

test('the length filter reads the lengths the extractor writes', async () => {
  const { minutes } = await import('./extract.ts');
  const clip = await item('clip', `length = '${minutes(45)}'`);
  const talk = await item('talk', `length = '${minutes(12 * 60)}'`);
  const film = await item('film', `length = '${minutes(95 * 60)}'`);
  const essay = await item('essay', "length = '7 min read'"); // the article reader's format, lib/extract.ts
  await item('repo', "length = 'owner/repo'");
  await item('none');
  const by = (length: I.Length) => I.listItems(U, { tab: 'all', length }).then(ids);
  assert.deepEqual(await by('short'), [clip]);
  assert.deepEqual(await by('medium'), [essay, talk]);
  assert.deepEqual(await by('long'), [film]);
});

test('New is sorted by how much an item matters, then by age', async () => {
  const low = await item('low', 'score = 1');
  const none = await item('none');
  const high = await item('high', 'score = 5');
  assert.deepEqual(ids(await I.listItems(U, { tab: 'new' })), [high, low, none]);
  assert.equal((await I.nextWaiting(U))?.id, high);
});

test('expiry: nothing is archived without a warning that has aged', async () => {
  const old = await item('old', "waiting_since = now() - interval '30 days'");
  const keptOld = await item('kept-old', "waiting_since = now() - interval '30 days', kept = true");
  const recent = await item('recent');
  assert.equal(await I.archiveExpired(U), 0, 'old but never warned');
  assert.deepEqual(ids(await I.dueForLastCall(U)), [old], 'only the old, unkept one is due a warning');
  await I.markWarned(U, [old]);
  assert.equal(await I.archiveExpired(U), 0, 'warned today: not yet');
  await sql`update items set last_call_at = now() - interval '4 days' where id = ${old}`;
  assert.equal(await I.archiveExpired(U), 1);
  assert.ok((await row(old)).archived_at);
  assert.equal((await row(keptOld)).archived_at, null);
  assert.equal((await row(recent)).archived_at, null);
  assert.deepEqual(ids(await I.dueForLastCall(U)), [], 'an archived item is not warned again');
});

test('all matching items are reachable even with identical timestamps and scores', async () => {
  await sql`insert into items (user_id, title, status, score, topic, created_at)
    select ${U}, 'matching item ' || i, 'ready', 4, 'Examples', now() from generate_series(1,201) i`;
  const seen: number[] = [];
  for (const offset of [0, 60, 120, 180]) {
    const page = await I.listPage(U, { q: 'matching', topic: 'Examples', limit: 60, offset });
    assert.equal(page.total, 201);
    seen.push(...page.items.map(i => i.id));
  }
  assert.deepEqual(seen, Array.from({ length: 201 }, (_, i) => 201 - i));
});

test('a warned item that is snoozed comes back instead of being archived', async () => {
  const id = await item('warned', "waiting_since = now() - interval '25 days', last_call_at = now() - interval '4 days'");
  await I.triage(U, id, 'later', new Date(Date.now() + 7 * 86_400_000));
  assert.equal((await row(id)).last_call_at, null, 'snoozing cancels the warning');
  assert.equal(await I.archiveExpired(U), 0);
  assert.deepEqual(ids(await I.listItems(U, { tab: 'new' })), [], 'hidden while snoozed');
  await sql`update items set snooze_until = now() - interval '1 hour' where id = ${id}`; // the day arrives
  assert.deepEqual(ids(await I.wakeSnoozed(U)), [id]);
  assert.equal(await I.archiveExpired(U), 0);
  assert.deepEqual(ids(await I.dueForLastCall(U)), [], 'its three weeks started again');
  assert.deepEqual(ids(await I.listItems(U, { tab: 'new' })), [id]);
});

test('an item opened while snoozed is not brought back', async () => {
  const id = await item('peeked', "snooze_until = now() - interval '1 hour', viewed_at = now()");
  assert.deepEqual(ids(await I.wakeSnoozed(U)), []);
  assert.equal((await row(id)).snooze_until, null);
});

test('daily pick: best first, and not the same item again within a week', async () => {
  const a = await item('a', 'score = 5');
  const b = await item('b', 'score = 3');
  await item('c', 'score = 1');
  assert.deepEqual(ids(await I.pickForToday(U, 2)), [a, b]);
  assert.deepEqual(ids(await I.pickForToday(U, 2)), [a, b], 'not marked until actually sent');
  await I.markPicked(U, a);
  assert.ok(!ids(await I.pickForToday(U, 3)).includes(a));
  await sql`update items set picked_at = now() - interval '8 days' where id = ${a}`;
  assert.ok(ids(await I.pickForToday(U, 3)).includes(a));
});

test('triage: Favorite and Done leave New, Drop archives, nothing is deleted', async () => {
  const [k, d, x] = [await item('k'), await item('d'), await item('x')];
  const later = new Date(Date.now() + 86_400_000);
  assert.ok(await I.triage(U, k, 'keep', later));
  assert.ok(await I.triage(U, d, 'done', later));
  assert.ok(await I.triage(U, x, 'drop', later));
  assert.equal(await I.triage(U, 999, 'keep', later), false, 'an item that is gone');
  assert.deepEqual(await I.counts(U), { new: 0, viewed: 2, keep: 1, archive: 1, shared: 0, shelves: 0, all: 3 });
  assert.ok((await row(x)).archived_at);
});

test('keeping on the site matches Telegram, and un-keeping restarts the clock', async () => {
  const id = await item('s', "waiting_since = now() - interval '25 days', last_call_at = now() - interval '4 days'");
  await I.setKept(U, id, true);
  let r = await row(id);
  assert.ok(r.kept && r.viewed_at, 'kept and out of New');
  await I.setKept(U, id, false);
  r = await row(id);
  assert.equal(r.last_call_at, null);
  assert.equal(await I.archiveExpired(U), 0);
});

test('mark as new brings an archived or snoozed item fully back', async () => {
  const id = await item('back', "archived_at = now(), viewed_at = now(), snooze_until = now() + interval '3 days', last_call_at = now()");
  await I.markNew(U, id);
  assert.deepEqual(ids(await I.listItems(U, { tab: 'new' })), [id]);
});

test('categories: an existing one keeps its spelling and color, a new one gets the least-used color', async () => {
  const a = await item('a', "topic = 'Recipes', topic_color = 2");
  const b = await item('b');
  await I.setTopic(U, b, '  recipes ');
  assert.deepEqual([(await row(b)).topic, (await row(b)).topic_color], ['Recipes', 2]);
  await I.setTopic(U, b, 'Gardening');
  assert.equal((await row(b)).topic, 'Gardening');
  assert.notEqual((await row(b)).topic_color, 2);
  await I.setTopic(U, b, '   ');
  assert.equal((await row(b)).topic, 'Gardening', 'an empty name changes nothing');
  assert.ok(a);
});

test('share links show only the public parts, and stop working when turned off', async () => {
  const id = await item('shared', "note = 'private note', relevance = 'private relevance', score = 5, content = 'full transcript'");
  const preview = await I.previewShare(U, id, false);
  assert.equal((await row(id)).share_token, null);
  assert.equal(await I.previewShare(U + 1, id, false), null);
  await I.setShared(U, id, true);
  const token = (await row(id)).share_token as string;
  assert.match(token, /^[A-Za-z0-9_-]{24}$/);
  await I.setShared(U, id, true);
  assert.equal((await row(id)).share_token, token, 'sharing again keeps the same link');
  const pub = (await I.getShared(token)) as Record<string, unknown>;
  assert.deepEqual(preview, pub);
  assert.equal(pub.title, 'shared');
  assert.ok(Array.isArray(pub.extras), 'enrichment facts are shared');
  for (const secret of ['note', 'relevance', 'score', 'content', 'related_notes', 'share_token']) assert.ok(!(secret in pub), `${secret} must not be exposed`);
  // The transcript is shared for videos only, never the full text of an article, and never the "no transcript" marker.
  assert.equal(pub.transcript, null, 'an article: its full text is not shared');
  await sql`update items set kind = 'short' where id = ${id}`;
  assert.equal(((await I.getShared(token)) as Record<string, unknown>).transcript, 'full transcript');
  await sql`update items set content = 'Caption\n\n(No transcript was available for this video. Only its title and creator are known.)' where id = ${id}`;
  assert.equal(((await I.getShared(token)) as Record<string, unknown>).transcript, null);
  await sql`update items set kind = 'post', content = 'Just the text of a post' where id = ${id}`;
  assert.equal(((await I.getShared(token)) as Record<string, unknown>).transcript, null, 'a post without a video has no transcript');
  await sql`update items set content = E'Post text\n\nSaid in the video:\nHello there' where id = ${id}`;
  assert.match(String(((await I.getShared(token)) as Record<string, unknown>).transcript), /Said in the video/);
  assert.deepEqual(ids(await I.listItems(U, { shared: true })), [id]);
  await I.setShared(U, id, false);
  assert.equal(await I.getShared(token), null);
  assert.equal(await I.getShared('not-a-token'), null);
});

test('public links serve screenshots only when the link was created with consent', async () => {
  const id = await item('screenshot', "kind = 'image'");
  const screenshot = Buffer.from([1, 2, 3]);
  const cover = Buffer.from([4, 5, 6]);
  const legacyToken = 'l'.repeat(24);
  await sql`update items set image = ${screenshot}, image_mime = 'image/png', share_token = ${legacyToken} where id = ${id}`;
  assert.equal((await I.previewShare(U, id, false))?.has_image, false);
  assert.equal((await I.previewShare(U, id, true))?.has_image, true);
  assert.equal((await I.getShared(legacyToken))?.has_image, false);
  assert.equal(await I.getSharedImage(legacyToken), null);
  assert.deepEqual(await I.getImage(U, id), { data: screenshot, mime: 'image/png' });

  await I.setShared(U, id, false);
  await I.setShared(U, id, true);
  const defaultToken = (await row(id)).share_token as string;
  assert.equal((await I.getShared(defaultToken))?.has_image, false);
  assert.equal(await I.getSharedImage(defaultToken), null);
  await I.setShared(U, id, true, true);
  assert.equal(await I.getSharedImage(defaultToken), null, 'reusing a link cannot add a screenshot');

  await sql`update items set cover = ${cover}, cover_mime = 'image/jpeg' where id = ${id}`;
  assert.equal((await I.getShared(defaultToken))?.has_cover, true);
  assert.deepEqual(await I.getSharedImage(defaultToken), { data: cover, mime: 'image/jpeg' });

  await I.setShared(U, id, false);
  await I.setShared(U, id, true, true);
  const optedInToken = (await row(id)).share_token as string;
  assert.notEqual(optedInToken, defaultToken);
  assert.equal((await I.getShared(optedInToken))?.has_image, true);
  await I.setShared(U, id, true);
  assert.deepEqual(await I.getSharedImage(optedInToken), { data: screenshot, mime: 'image/png' });
  process.env.SIFT_SHARING = 'off';
  assert.equal(await I.getSharedImage(optedInToken), null);
  delete process.env.SIFT_SHARING;

  await I.setShared(U, id, false);
  assert.equal((await row(id)).share_include_screenshot, false);
  assert.equal(await I.getSharedImage(optedInToken), null);
  await I.setShared(U, id, true);
  const newToken = (await row(id)).share_token as string;
  assert.equal((await I.getShared(newToken))?.has_image, false);
  assert.deepEqual(await I.getSharedImage(newToken), { data: cover, mime: 'image/jpeg' });
});

test('a favorite item is brought back only after two weeks, and not twice in a row', async () => {
  const id = await item('old-keep', "kept = true, viewed_at = now() - interval '20 days'");
  await item('new-keep', 'kept = true, viewed_at = now()');
  assert.equal((await I.resurfaceKept(U))?.id, id);
  await I.markResurfaced(U, id);
  assert.equal(await I.resurfaceKept(U), null);
});

test('the same address is recognized as already saved', async () => {
  const id = await item('dup');
  assert.equal((await I.findByUrl(U, 'https://t.invalid/dup'))?.id, id);
  assert.equal(await I.findByUrl(U, 'https://t.invalid/other'), null);
});

test('a reply adds to the note instead of replacing it', async () => {
  const id = await item('noted');
  assert.deepEqual(await I.addNote(U, id, ' first thought '), { title: 'noted', added: true });
  await I.addNote(U, id, 'second thought');
  assert.equal((await row(id)).note, 'first thought\nsecond thought');
  assert.equal(await I.addNote(U, 999, 'x'), null);
  await sql`update items set note = repeat('x', 2000) where id = ${id}`;
  assert.deepEqual(await I.addNote(U, id, 'no room left'), { title: 'noted', added: false });
});

test('sign-in: five wrong passwords lock that address for a while, and only that address', async () => {
  const { recordAttempt, tooManyAttempts, forgetAttempts, MAX_ATTEMPTS } = await import('./attempts.ts');
  for (let i = 0; i < MAX_ATTEMPTS; i++) await recordAttempt('1.2.3.4');
  assert.equal(await tooManyAttempts('1.2.3.4'), false, 'the fifth try is still judged');
  await recordAttempt('1.2.3.4');
  assert.equal(await tooManyAttempts('1.2.3.4'), true, 'the sixth is refused');
  await recordAttempt('5.6.7.8');
  assert.equal(await tooManyAttempts('5.6.7.8'), false, 'another address is unaffected');
  // A burst sent at the same moment: every one is on record before any is judged.
  await Promise.all(Array.from({ length: 20 }, () => recordAttempt('9.9.9.9')));
  assert.equal(await tooManyAttempts('9.9.9.9'), true);
  await sql`update login_attempts set at = now() - interval '16 minutes'`;
  await recordAttempt('1.2.3.4');
  assert.equal(await tooManyAttempts('1.2.3.4'), false, 'the lock ends by itself');
  await forgetAttempts('1.2.3.4');
  assert.equal((await sql`select count(*)::int as n from login_attempts where ip = '1.2.3.4'`)[0].n, 0, 'a correct sign-in clears the count');
});

test('search by meaning compares only vectors made by the current model', async () => {
  const current = 'gateway:alibaba/qwen3-embedding-0.6b'; // the default setup's key
  const near = await item('near');
  const otherModel = await item('other-model');
  await I.setEmbedding(U, near, [1, 0, 0], current);
  await I.setEmbedding(U, otherModel, [1, 0, 0, 0, 0], 'ollama:nomic-embed-text'); // a different size: must never be compared
  const hits = await I.listItems(U, { q: 'zzzz-no-word-match', qv: [1, 0, 0] });
  assert.deepEqual(hits.map((h) => h.id), [near]);
  // The morning run re-makes vectors for items whose vector came from another model.
  assert.deepEqual((await I.missingEmbeddings(U, 10, current)).map((m) => m.id), [otherModel]);
  // The bot's question search has the same guard.
  const pool = await I.itemsForQuestion(U, 'zzzz', [1, 0, 0]);
  assert.ok(pool.some((p) => p.id === near));
});

test('expiry and sharing switches', async () => {
  const old = await item('old', "waiting_since = now() - interval '40 days', last_call_at = now() - interval '10 days'");
  const stale = await item('stale', "waiting_since = now() - interval '90 days', last_call_at = now() - interval '60 days'");
  process.env.SIFT_EXPIRE_DAYS = '0';
  try {
    assert.equal(await I.archiveExpired(U), 0, 'expiry off archives nothing');
    assert.deepEqual(await I.dueForLastCall(U), []);
  } finally {
    delete process.env.SIFT_EXPIRE_DAYS;
  }
  assert.equal(await I.archiveExpired(U), 1, 'back on, the recently warned item is archived');
  // A warning from two months ago does not count any more: that item is warned again first.
  assert.equal((await row(stale)).archived_at, null);
  assert.deepEqual((await I.dueForLastCall(U)).map((i) => i.id), [stale]);
  const shared = await item('shared');
  await I.setShared(U, shared, true);
  const token = (await row(shared)).share_token as string;
  process.env.SIFT_SHARING = 'off';
  try {
    assert.equal(await I.getShared(token), null, 'sharing off: every link stops working');
    await assert.rejects(I.setShared(U, shared, true));
  } finally {
    delete process.env.SIFT_SHARING;
  }
  assert.ok(await I.getShared(token), 'sharing back on: the old link works again');
  assert.ok(old);
});

test('shelves hold ready items with a shelf Enrichment, and leave dropped ones off unless kept', async () => {
  const shelf = (type: string) => `extras = '[{"type":"x"},{"type":"${type}"}]'::jsonb`;
  const recipe = await item('recipe', shelf('recipe'));
  const keptArchived = await item('kept book', `${shelf('book')}, kept = true, archived_at = now()`);
  await item('dropped', `${shelf('movie')}, archived_at = now()`);
  await item('pending', `${shelf('event')}, status = 'pending'`);
  await item('claims', shelf('claims'));
  await item('plain');
  assert.deepEqual(ids(await I.shelfItems(U)).sort(), [recipe, keptArchived].sort());
  assert.equal((await I.counts(U)).shelves, 2);
});

test('one user never sees, changes or is matched against another user\'s items', async () => {
  const B = Number((await sql`insert into users (email) values ('b@t.invalid') returning id`)[0].id);
  const model = 'gateway:alibaba/qwen3-embedding-0.6b';
  // User 1's things, in every state the queries below look for.
  const waiting = await item('mine', "topic = 'Recipes', score = 5, waiting_since = now() - interval '30 days', cover = '\\x00'::bytea, cover_mime = 'image/png'");
  const kept = await item('kept', "topic = 'Recipes', kept = true, viewed_at = now() - interval '30 days', extras = '[{\"type\":\"recipe\"}]'::jsonb");
  const snoozed = await item('snoozed', "snooze_until = now() - interval '1 hour'");
  const warned = await item('warned', "waiting_since = now() - interval '30 days', last_call_at = now() - interval '4 days'");
  await I.setEmbedding(U, waiting, [1, 0, 0], model);
  await sql`insert into notes (user_id, path, title, body) values (${U}, 'n.md', 'Recipes', 'cauliflower recipes and more recipes')`;
  const rows = async () => JSON.stringify(await sql`select * from items order by id`);
  const before = await rows();
  const mine = (await I.getItem(U, waiting))!;
  assert.equal((await I.counts(U)).all, 4, 'the setup is seen by its own user');
  assert.ok((await I.pickForToday(U, 3)).length);

  // Everything the other user can read about them: nothing.
  assert.deepEqual(await I.counts(B), { new: 0, viewed: 0, keep: 0, archive: 0, shared: 0, shelves: 0, all: 0 });
  assert.deepEqual(await I.listItems(B, { tab: 'all' }), []);
  assert.deepEqual(await I.listItems(B, { q: 'mine', qv: [1, 0, 0] }), []);
  assert.deepEqual(await I.topics(B), []);
  assert.deepEqual(await I.facets(B), { sources: [], kinds: [] });
  assert.equal((await I.counts(U)).shelves, 1);
  assert.deepEqual(await I.shelfItems(B), []);
  assert.equal(await I.getItem(B, waiting), null);
  assert.equal(await I.itemPage(B, waiting), null);
  assert.equal(await I.previewShare(B, waiting, true), null);
  assert.deepEqual(await I.listPage(B, { tab: 'all', limit: 60, offset: 0 }), { items: [], total: 0 });
  assert.equal(await I.getContent(B, waiting), null);
  assert.equal(await I.getImage(B, waiting), null);
  assert.deepEqual(await I.related(B, mine), []);
  assert.equal(await I.findByUrl(B, 'https://t.invalid/mine'), null);
  assert.deepEqual(await I.itemsForQuestion(B, 'mine recipes', [1, 0, 0]), []);
  assert.deepEqual(await I.unviewed(B), []);
  assert.equal(await I.nextWaiting(B), null);
  assert.deepEqual(await I.pickForToday(B, 3), []);
  assert.deepEqual(await I.dueForLastCall(B), []);
  assert.equal(await I.resurfaceKept(B), null);
  assert.deepEqual(await I.missingEmbeddings(B, 10, 'other:model'), []);
  assert.deepEqual(await I.matchingNotes(B, 'cauliflower recipes'), []);
  assert.deepEqual(await I.exportPage(B, 0), []);
  assert.deepEqual((await I.exportPage(U, 0)).map((i) => i.id), [waiting, kept, snoozed, warned]);

  // Everything the other user can do to them, by guessing their ids: nothing changes.
  for (const id of [waiting, kept, snoozed, warned]) {
    assert.equal(await I.triage(B, id, 'drop', new Date()), false);
    assert.equal(await I.addNote(B, id, 'not yours'), null);
    assert.equal(await I.markPending(B, id), false);
    await I.markViewed(B, id);
    await I.setKept(B, id, false);
    await I.markNew(B, id);
    await I.setArchived(B, id, true);
    await I.snooze(B, id, new Date(Date.now() + 86_400_000));
    await I.setNote(B, id, 'not yours');
    await I.setTopic(B, id, 'Not yours');
    await I.setShared(B, id, true);
    await I.setEmbedding(B, id, [0, 1, 0], model);
    await I.markPicked(B, id);
    await I.markResurfaced(B, id);
    await I.deleteItem(B, id);
  }
  await I.markWarned(B, [waiting, kept, snoozed, warned]);
  assert.deepEqual(await I.wakeSnoozed(B), []);
  assert.equal(await I.archiveExpired(B), 0);
  assert.equal(await rows(), before, 'not one column of the first user\'s items changed');

  // The same link saved by both is two items, one each.
  const { id: theirs, claimed } = await I.claimLink(B, { url: 'https://t.invalid/mine', kind: 'article', source: 't.invalid' });
  assert.equal(claimed, true);
  assert.notEqual(theirs, waiting);
  assert.equal((await I.findByUrl(U, 'https://t.invalid/mine'))?.id, waiting);
  assert.equal((await I.findByUrl(B, 'https://t.invalid/mine'))?.id, theirs);

  // Stored settings (the work profile) are each user's own.
  const { getSetting, setSetting } = await import('./db.ts');
  await setSetting(B, 'career_profile', 'theirs');
  assert.equal(await getSetting(U, 'career_profile'), null);
  assert.equal(await getSetting(B, 'career_profile'), 'theirs');
});

test('users: a chat belongs to one user, and only active users are found by it', async () => {
  const { linkChat, userByChat, userByLinkCode, activeUsers } = await import('./users.ts');
  const B = Number((await sql`insert into users (email, tg_link_code) values ('b@t.invalid', ${'c'.repeat(30)}) returning id`)[0].id);
  assert.equal((await userByLinkCode('c'.repeat(30)))?.id, B);
  await linkChat(B, 555);
  assert.equal((await userByChat(555))?.id, B);
  assert.equal(await userByLinkCode('c'.repeat(30)), null, 'a link code works once');
  await linkChat(U, 555); // the same Telegram chat linked to another account moves there
  assert.equal((await userByChat(555))?.id, U);
  assert.deepEqual((await activeUsers()).map((u) => u.id), [U, B]);
  await sql`update users set status = 'disabled' where id = ${U}`;
  assert.equal(await userByChat(555), null, 'a disabled user\'s chat is ignored');
});

/** Runs `fn` with Telegram's API replaced by a recorder, so nothing is sent; returns the calls made. */
async function telegramCalls(fn: () => Promise<void>, failAt = 0): Promise<{ method: string; body: any }[]> {
  const calls: { method: string; body: any }[] = [];
  const real = globalThis.fetch;
  globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
    if (!String(url).startsWith('https://api.telegram.org/')) return real(url, init); // the database talks over fetch too
    calls.push({ method: String(url).split('/').pop()!, body: typeof init?.body === 'string' ? JSON.parse(init.body) : (init?.body ?? {}) });
    if (calls.length === failAt) return Response.json({ ok: false, description: 'simulated failed send' });
    return new Response(JSON.stringify({ ok: true, result: { message_id: 9 } }));
  }) as typeof fetch;
  try {
    await fn();
  } finally {
    globalThis.fetch = real;
  }
  return calls;
}

test('connecting Telegram: a user\'s code only asks, and the chat is linked when it taps Connect', async () => {
  const { startLink, confirmLink } = await import('./bot.ts');
  const { userByChat } = await import('./users.ts');
  const code = 'k'.repeat(32);
  const B = Number((await sql`insert into users (email, tg_link_code) values ('bea@t.invalid', ${code}) returning id`)[0].id);
  const tap = (id: string, data: string) => ({ id, data, message: { message_id: 9 } });

  const asked = await telegramCalls(() => startLink(777, code));
  assert.equal(await userByChat(777), null, 'opening the link alone links nothing');
  assert.equal(asked.length, 1);
  assert.match(asked[0].body.text, /<code>bea@t\.invalid<\/code>/, 'the chat is told which account');
  assert.equal(asked[0].body.reply_markup.inline_keyboard[0][0].callback_data, `link:${code}`);

  await telegramCalls(() => confirmLink(777, tap('q1', 'link:no')));
  assert.equal(await userByChat(777), null, 'Cancel links nothing');
  await telegramCalls(() => confirmLink(777, tap('q2', `link:${'z'.repeat(32)}`)));
  assert.equal(await userByChat(777), null, 'a code that belongs to no one links nothing');

  const done = await telegramCalls(() => confirmLink(777, tap('q3', `link:${code}`)));
  assert.equal((await userByChat(777))?.id, B);
  assert.deepEqual(done.map((c) => c.method), ['answerCallbackQuery', 'editMessageText']);
  await telegramCalls(() => confirmLink(778, tap('q4', `link:${code}`)));
  assert.equal(await userByChat(778), null, 'the code is spent');

  // An old prompt carrying someone else's code cannot move a chat that is already connected.
  await sql`update users set tg_link_code = ${'m'.repeat(32)} where id = ${U}`;
  const stale = await telegramCalls(() => confirmLink(777, tap('q5', `link:${'m'.repeat(32)}`)));
  assert.equal((await userByChat(777))?.id, B, 'the chat stays with its user');
  assert.match(stale[1].body.text, /already connected/);
  assert.equal((await sql`select tg_link_code from users where id = ${U}`)[0].tg_link_code, 'm'.repeat(32), 'and the code is not spent');
  await sql`update users set status = 'disabled' where id = ${B}`;
  await telegramCalls(() => confirmLink(777, tap('q6', `link:${'m'.repeat(32)}`)));
  assert.equal((await sql`select tg_chat_id from users where id = ${B}`)[0].tg_chat_id, '777', 'nor one whose account is turned off');
});

test('connecting Telegram: the self-hosted owner\'s code links at once, and only while the owner has no chat', async () => {
  const { startLink } = await import('./bot.ts');
  const { userByChat } = await import('./users.ts');
  const saved = process.env.TELEGRAM_LINK_CODE;
  process.env.TELEGRAM_LINK_CODE = 'o'.repeat(30);
  try {
    assert.equal((await telegramCalls(() => startLink(800, 'x'.repeat(30)))).length, 0, 'an unknown code gets no reply');
    await telegramCalls(() => startLink(800, 'o'.repeat(30)));
    assert.equal((await userByChat(800))?.id, U);
    await telegramCalls(() => startLink(801, 'o'.repeat(30)));
    assert.equal((await userByChat(801)), null, 'used once');
  } finally {
    saved === undefined ? delete process.env.TELEGRAM_LINK_CODE : (process.env.TELEGRAM_LINK_CODE = saved);
  }
});

test('disconnecting Telegram: only the linked chat unlinks, a new code connects it again, and the setup code stays retired', async () => {
  const { startLink, confirmLink, handleMessage } = await import('./bot.ts');
  const { disconnectTelegram, getUser, linkChat, userByChat } = await import('./users.ts');
  const { connectLink, isLinkCode, linkTap } = await import('./telegram.ts');
  const B = Number((await sql`insert into users (email) values ('dee@t.invalid') returning id`)[0].id);
  const codeOf = async (id: number) => (await sql`select tg_link_code from users where id = ${id}`)[0].tg_link_code as string | null;
  const linkFor = async (id: number) => connectLink((await getUser(id))!);
  const tap = (id: string, data: string) => ({ id, data, message: { message_id: 9 } });
  const setup = 'o'.repeat(30);
  const saved = { code: process.env.TELEGRAM_LINK_CODE, bot: process.env.TELEGRAM_BOT_USERNAME };
  process.env.TELEGRAM_LINK_CODE = setup;
  process.env.TELEGRAM_BOT_USERNAME = 'sift_test_bot';
  try {
    await linkChat(B, 900);
    await telegramCalls(() => startLink(901, setup));
    assert.equal((await userByChat(901))?.id, U);

    // From the site: the user's own chat, whichever it is. From a chat: only when it is the one linked.
    assert.equal(await disconnectTelegram(B, 999), false, 'a chat that is not linked unlinks nothing');
    assert.equal(await disconnectTelegram(B, 901), false, 'nor does another user\'s chat');
    assert.equal((await userByChat(900))?.id, B);
    assert.equal(await codeOf(B), null, 'and no code is handed out');
    assert.equal(await disconnectTelegram(B), true);
    assert.equal(await userByChat(900), null);
    assert.equal((await userByChat(901))?.id, U, 'the other user stays linked');
    const code = (await codeOf(B))!;
    assert.equal(await disconnectTelegram(B), false, 'nothing is left to unlink');
    assert.equal(await codeOf(B), code, 'so the code is not changed either');

    // The new code fits the Connect button, is what Settings links to, and asks before it links.
    assert.ok(isLinkCode(code) && linkTap(`link:${code}`) === code);
    assert.equal(await linkFor(B), `https://t.me/sift_test_bot?start=${code}`);
    await telegramCalls(() => startLink(902, code));
    assert.equal(await userByChat(902), null);
    await telegramCalls(() => confirmLink(902, tap('d1', `link:${code}`)));
    assert.equal((await userByChat(902))?.id, B, 'the new code connects a chat again');

    // From the chat. The unlinked chat still knows the owner's setup code, which must not link it straight back.
    const owner = (await getUser(U))!;
    assert.equal((await telegramCalls(() => handleMessage(owner, { chat: { id: 902 }, text: '/disconnect' }))).length, 0);
    assert.equal((await userByChat(901))?.id, U, 'a message from a chat that is not the linked one changes nothing');
    // A picture with that caption is handled as a picture (the recorder's reply is not an image, so nothing is saved).
    const pictured = await telegramCalls(() => handleMessage(owner, { chat: { id: 901 }, caption: '/disconnect', photo: [{ file_id: 'p' }] }));
    assert.ok(pictured.some((c) => c.method === 'getFile'));
    assert.equal((await userByChat(901))?.id, U, 'a caption is not the command');
    const said = await telegramCalls(() => handleMessage(owner, { chat: { id: 901 }, text: '/Disconnect@sift_test_bot' }));
    assert.equal(await userByChat(901), null);
    assert.deepEqual(said.map((c) => [c.method, c.body.chat_id]), [['sendMessage', 901]]);
    assert.match(said[0].body.text, /^Disconnected\./);
    assert.equal((await telegramCalls(() => startLink(901, setup))).length, 0, 'the setup code gets no reply');
    assert.equal(await userByChat(901), null, 'and links nothing');
    const ownerCode = (await codeOf(U))!;
    assert.equal(await linkFor(U), `https://t.me/sift_test_bot?start=${ownerCode}`);
    assert.equal((await telegramCalls(() => startLink(901, ownerCode))).length, 1, 'the owner\'s new code asks first');
    assert.equal(await userByChat(901), null);
    await telegramCalls(() => confirmLink(901, tap('d2', `link:${ownerCode}`)));
    assert.equal((await userByChat(901))?.id, U);

    // A second disconnect hands out a different code.
    assert.equal(await disconnectTelegram(U), true);
    assert.notEqual(await codeOf(U), ownerCode);
    // With no bot name the site cannot show that code, so the setup code is the owner's only way back in.
    delete process.env.TELEGRAM_BOT_USERNAME;
    assert.equal(await linkFor(U), null);
    await telegramCalls(() => startLink(903, setup));
    assert.equal((await userByChat(903))?.id, U);
  } finally {
    saved.code === undefined ? delete process.env.TELEGRAM_LINK_CODE : (process.env.TELEGRAM_LINK_CODE = saved.code);
    saved.bot === undefined ? delete process.env.TELEGRAM_BOT_USERNAME : (process.env.TELEGRAM_BOT_USERNAME = saved.bot);
  }
});

test('a failed wake does not block the next card or give undelivered items a cooldown', async () => {
  const { runDaily } = await import('./daily.ts');
  const { getUser, linkChat } = await import('./users.ts');
  process.env.SIFT_SEARCH_MEANING = 'off';
  await linkChat(U, 910);
  const owner = (await getUser(U))!;
  for (let i = 1; i <= 5; i++) await item('wake-' + i, "snooze_until = now() - interval '1 hour'");
  const calls = await telegramCalls(async () => { await forUser(owner, () => runDaily(owner)); }, 2);
  const attempted = calls.map(c => c.body.text.match(/wake-\d/)?.[0]).filter(Boolean);
  assert.equal(attempted.length, 4);
  const delivered = attempted.filter((_, i) => i !== 1);
  const picked = await sql`select title from items where user_id = ${U} and picked_at is not null`;
  assert.deepEqual(picked.map(r => r.title).sort(), delivered.sort());
  assert.equal((await I.pickForToday(U, 5)).length, 2);
});

test('one link can be claimed only once per new save, failure or stale attempt', async () => {
  const link = { url: 'https://t.invalid/repeated', kind: 'article', source: 't.invalid' };
  const claimTwice = () => Promise.all([I.claimLink(U, link), I.claimLink(U, link)]);
  const first = await claimTwice();
  assert.equal(first.filter(r => r.claimed).length, 1);
  const id = first[0].id;
  assert.equal(first[1].id, id);
  assert.equal((await I.counts(U)).all, 1);
  assert.equal(await I.markPending(U, id), false);
  await sql`update items set status = 'failed' where id = ${id}`;
  assert.equal((await claimTwice()).filter(r => r.claimed).length, 1);
  await sql`update items set updated_at = now() - interval '7 minutes' where id = ${id}`;
  assert.equal((await claimTwice()).filter(r => r.claimed).length, 1);
  await sql`update items set status = 'ready' where id = ${id}`;
  assert.equal((await I.claimLink(U, link)).claimed, false);
  assert.equal(await I.markPending(U, id), false);
});

test('work under way sends nothing more to a Telegram chat once it is unlinked or moved', async () => {
  const { send, update, sendAudio } = await import('./chat.ts');
  const { handleMessage } = await import('./bot.ts');
  const { runDaily } = await import('./daily.ts');
  const { getUser, linkChat } = await import('./users.ts');
  process.env.SIFT_SEARCH_MEANING = 'off'; // the morning run would call the embedding model otherwise
  const B = Number((await sql`insert into users (email) values ('eve@t.invalid') returning id`)[0].id);
  await sql`update users set daily_pick = true, digest_day = 'off' where id = ${U}`;
  await linkChat(U, 910);
  // What a save, an answer or a morning run holds from its start: the user as they were, chat 910 and all.
  const owner = (await getUser(U))!;
  const morning = new Date('2026-12-09T07:00:00Z');
  const texts = (calls: { body: any }[]) => calls.map((c) => String(c.body.text));

  // Linked: a message goes out, and so does the morning pick, which is then marked.
  assert.deepEqual(texts(await telegramCalls(() => forUser(owner, async () => void (await send(910, 'hello'))))), ['hello']);
  const first = await item('first');
  let log: string[] = [];
  const sentPick = await telegramCalls(async () => void (log = await forUser(owner, () => runDaily(owner, morning))));
  assert.equal(sentPick.length, 1);
  assert.match(sentPick[0].body.text, /first/);
  assert.ok(log.includes('picked 1') && (await row(first)).picked_at);
  // Outside any user's work there is no one to check against: a Connect prompt goes to a chat that is not linked.
  assert.equal((await telegramCalls(async () => void (await send(999, 'prompt')))).length, 1);

  // The reply to /disconnect is the one message that still reaches the chat.
  const said = await telegramCalls(() => forUser(owner, () => handleMessage(owner, { chat: { id: 910 }, text: '/disconnect' })));
  assert.equal(said.length, 1);
  assert.match(said[0].body.text, /^Disconnected\./);

  const refused = async (why: string) => {
    for (const go of [() => send(910, 'x'), () => update(910, 5, 'x'), () => sendAudio(910, new Uint8Array(1), 'x')]) {
      const calls = await telegramCalls(() => assert.rejects(forUser(owner, async () => void (await go())), /no longer connected/, why));
      assert.equal(calls.length, 0, why);
    }
  };
  await refused('after a disconnect');
  // The morning run that began before the disconnect: nothing is sent, and nothing is marked as sent.
  // The item is old enough for a last-call warning too, which names it.
  const second = await item('second', "waiting_since = now() - interval '30 days'");
  const unsent = await telegramCalls(async () => void (log = await forUser(owner, () => runDaily(owner, morning))));
  assert.equal(unsent.length, 0);
  assert.ok(log.includes('last call failed') && log.includes('pick failed'), 'both were tried and refused');
  assert.equal((await row(second)).last_call_at, null, 'not warned, so it cannot be archived for it');
  assert.equal((await row(second)).picked_at, null);

  // The same chat now linked to another account is still not this user's.
  await linkChat(B, 910);
  await refused('after the chat moved to another account');
  const other = (await getUser(B))!;
  assert.deepEqual(texts(await telegramCalls(() => forUser(other, async () => void (await send(910, 'theirs'))))), ['theirs']);
});

test('a schedule saved in Settings is that user\'s alone', async () => {
  const { getUser, parsePrefs, setPrefs } = await import('./users.ts');
  const { DAYS } = await import('./config.ts');
  const B = Number((await sql`insert into users (email) values ('b@t.invalid') returning id`)[0].id);
  const form = new FormData();
  for (const [k, v] of Object.entries({ timezone: 'Asia/Tokyo', digest_day: 'monday', daily_pick: 'off', expire_days: '0', transcribe: 'ask', language: 'he' })) form.set(k, v);
  await setPrefs(B, parsePrefs(form, DAYS));
  const b = (await getUser(B))!;
  assert.deepEqual([b.timezone, b.digest_day, b.daily_pick, b.expire_days, b.transcribe, b.language], ['Asia/Tokyo', 'monday', false, 0, 'ask', 'he']);
  const u = (await getUser(U))!;
  assert.deepEqual([u.timezone, u.digest_day, u.daily_pick, u.expire_days, u.transcribe, u.language], [null, null, null, null, null, null]);
  await setPrefs(B, parsePrefs(new FormData(), DAYS));
  assert.equal((await getUser(B))!.timezone, null, 'empty goes back to the default');
});

test('signing out is remembered per user', async () => {
  const { endSessions, getUser } = await import('./users.ts');
  const B = Number((await sql`insert into users (email) values ('b@t.invalid') returning id`)[0].id);
  assert.equal((await getUser(U))!.sessions_after, null);
  await endSessions(U, 1_800_000_000_123);
  assert.equal((await getUser(U))!.sessions_after, 1_800_000_000_123);
  assert.equal((await getUser(B))!.sessions_after, null, 'another user stays signed in');
});

test('the hourly run acts for each user at 09:00 on their own clock, and one failure stops no one else', async () => {
  const { forMorningUsers } = await import('./daily.ts');
  const add = async (email: string, tz: string, chat: number) =>
    Number((await sql`insert into users (email, timezone, tg_chat_id) values (${email}, ${tz}, ${chat}) returning id`)[0].id);
  await sql`update users set timezone = 'Europe/Athens', tg_chat_id = 1001 where id = ${U}`;
  const B = await add('b@t.invalid', 'Asia/Jerusalem', 1002); // also 09:00 at 07:00 UTC in December
  const C = await add('c@t.invalid', 'America/New_York', 1003); // 02:00 then
  const [d] = await sql`insert into users (email, timezone) values ('d@t.invalid', 'Europe/Athens') returning id`;
  const ran: number[] = [];
  const quiet = console.error;
  console.error = () => {};
  try {
    await forMorningUsers('test', new Date('2026-12-05T07:00:00Z'), async (u) => {
      ran.push(u.id);
      if (u.id === U) throw new Error('boom');
    });
  } finally {
    console.error = quiet;
  }
  assert.deepEqual(ran, [U, B, Number(d.id)], 'maintenance still runs without a linked chat');
  ran.length = 0;
  await forMorningUsers('test', new Date('2026-12-05T14:00:00Z'), async (u) => void ran.push(u.id));
  assert.deepEqual(ran, [C]);
});

test('export: pages walk every item once, oldest first, and leave the secrets out', async () => {
  // Another user's items sit between this user's ids; paging must step over them without losing a row.
  const B = Number((await sql`insert into users (email) values ('b@t.invalid') returning id`)[0].id);
  const ids = [];
  for (const t of ['a', 'b', 'c', 'd', 'e']) {
    ids.push(await item(t, `content = 'text of ${t}', share_token = 'secret-${t}', tg_chat_id = 42`));
    await item(`theirs-${t}`, '', B);
  }
  const seen = [];
  for (let page = await I.exportPage(U, 0, 2); page.length; page = await I.exportPage(U, page[page.length - 1].id, 2)) {
    assert.ok(page.length <= 2);
    seen.push(...page);
  }
  assert.deepEqual(seen.map((i) => i.id), ids);
  assert.deepEqual([seen[0].content, seen[0].shared, typeof seen[0].id], ['text of a', true, 'number']);
  for (const key of ['share_token', 'tg_chat_id', 'embedding', 'image', 'cover', 'search', 'user_id']) assert.ok(!(key in seen[0]), `${key} must not be exported`);
  assert.ok(!JSON.stringify(seen).includes('secret-'));
  assert.equal((await I.exportPage(B, 0, 50)).length, 5, 'the other user exports only their own five');
});

test('spend: a paid call is charged to the user whose work made it, and a failed write is only logged', async () => {
  const [{ id: b }] = await sql`insert into users (email) values ('spend-b@t.invalid') returning id`;
  await forUser({ id: Number(b) }, async () => {
    await spent('summary', 0.0012, 'openai/gpt-6-luna', 900);
    await Promise.all([spent('embed', null, 'm', 8), forUser({ id: U }, () => spent('answer', 0.0001))]);
  });
  await spent('transcript', 0.00188);
  const rows = await sql`select user_id, kind, cost::float as cost, tokens from spend order by kind`;
  // The two calls made at once each keep their own user.
  assert.deepEqual(rows.map((r) => [r.kind, r.user_id === null ? null : Number(r.user_id)]),
    [['answer', U], ['embed', Number(b)], ['summary', Number(b)], ['transcript', null]]);
  assert.equal(rows.find((r) => r.kind === 'summary')!.cost, 0.0012);
  assert.equal(rows.find((r) => r.kind === 'embed')!.cost, null);
  // A deleted account's spending stays in the bill.
  await sql`delete from users where id = ${b}`;
  const [{ n }] = await sql`select count(*)::int as n from spend where user_id is null`;
  assert.equal(n, 3);
});

test('WhatsApp challenges and card actions stay with the current account, chat and instance', async () => {
  const W = await import('./wa-storage.ts');
  const { whatsAppUser } = await import('./users.ts');
  const { randomBytes } = await import('node:crypto');
  const code = randomBytes(24).toString('hex');
  const [r] = await sql`insert into users(wa_link_code) values(${code}) returning id`;
  const c = { uid: Number(r.id), instance: 'db-test', chat: '123456@c.us' };
  assert.equal((await W.linkCandidate(code, c.chat))?.id, c.uid);
  const prompt = async (chat: typeof c, message: string) => W.bindPrompt(chat, await W.startChallenge(chat, code), message);
  await prompt(c, 'old');
  await prompt(c, 'active');
  assert.equal(await W.acceptChallenge(c, 'old'), false);
  await sql`update wa_challenges set expires_at=now() where instance=${c.instance} and chat=${c.chat}`;
  assert.equal(await W.acceptChallenge(c, 'active'), false);
  await prompt(c, 'active');
  await sql`update users set wa_link_code='rotated' where id=${c.uid}`;
  assert.equal(await W.acceptChallenge(c, 'active'), false);
  await sql`update users set wa_link_code=${code},status='disabled' where id=${c.uid}`;
  assert.equal(await W.acceptChallenge(c, 'active'), false);
  await sql`update users set status='active' where id=${c.uid}`;
  await sql`update users set wa_chat_id=${c.chat},wa_instance=${c.instance},status='disabled' where id=${U}`;
  assert.equal(await W.acceptChallenge(c, 'active'), false);
  await sql`update users set wa_chat_id=null,wa_instance=null,status='active' where id=${U}`;
  const other = { ...c, chat: '234567@c.us' };
  await prompt(other, 'other');
  const results = await Promise.all([W.acceptChallenge(c, 'active'), W.acceptChallenge(other, 'other')]);
  assert.equal(results.filter(Boolean).length, 1);
  const winner = results[0] ? c : other;
  assert.equal(await W.linkCandidate(code, c.chat), null);
  assert.equal((await whatsAppUser(c.instance, winner.chat))?.id, c.uid);
  const id = await item('wa', '', c.uid);
  await W.recordCard(winner, 'card', { kind: 'item', actions: ['keep', 'later', 'done'], id });
  assert.equal((await W.findCard(winner, 'card'))?.id, id);
  for (const wrong of [
    { ...winner, uid: U },
    { ...winner, instance: 'other' },
    { ...winner, chat: 'third' },
  ])
    assert.equal(await W.findCard(wrong, 'card'), null);
  assert.equal(await I.claimAudio(c.uid, id), false);
  await sql`update items set status='failed',error='This video has no subtitles. Watching it costs about 1 cent.' where id=${id}`;
  assert.equal(await I.claimAudio(U, id), false);
  assert.equal(await I.claimAudio(c.uid, id, '2000-01-01'), false);
  assert.deepEqual((await Promise.all([I.claimAudio(c.uid, id), I.claimAudio(c.uid, id)])).sort(), [false, true]);
});

test('WhatsApp event leases recover remaining work and suppress duplicate effects', async () => {
  const E = await import('./wa-events.ts');
  const instance = 'db-retry',
    e = { id: crypto.randomUUID(), kind: 'text' as const, text: 'test', chat: '123456@c.us' };
  await E.enqueueWa(instance, U, e);
  await E.enqueueWa(instance, U, { ...e, text: 'changed' });
  const job = await E.claimWa(instance, e.id);
  assert.equal(job?.event.text, 'test');
  assert.equal(await E.claimWa(instance, e.id), null);
  const c = { instance, uid: U, chat: e.chat, incoming: e.id };
  let calls = 0;
  await E.waEffect(c, 'link 1', async () => {
    calls++;
  });
  await assert.rejects(
    E.waEffect(c, 'link 2', async () => {
      calls++;
      throw Error('interrupted after dispatch');
    }),
  );
  await sql`update wa_seen set lease_until=now()-interval '1 second' where instance=${instance} and event_id=${e.id}`;
  const recovered = await E.claimWa(instance, e.id);
  assert.ok(recovered);
  await E.finishWa(instance, e.id, job!.lease);
  await E.waEffect(c, 'link 1', async () => {
    calls++;
  });
  let reconciled = false;
  await E.waEffect(
    c,
    'link 2',
    async () => {
      calls++;
    },
    async () => {
      reconciled = true;
    },
  );
  await E.waEffect(c, 'link 3', async () => {
    calls++;
  });
  assert.equal(calls, 3);
  assert.equal(reconciled, true);
  await E.finishWa(instance, e.id, recovered.lease);
  await E.enqueueWa(instance, U, e);
  assert.equal(await E.claimWa(instance, e.id), null);
});

test('WhatsApp save, paid approval, spend and triage through the chat handler', async (t) => {
  const { acceptWaEvent, runWaJob } = await import('./wa-handler.ts');
  const { findCard, recordCard } = await import('./wa-storage.ts');
  const instance = '700001',
    chat = '123456789@c.us';
  const [r] = await sql`insert into users(wa_chat_id,wa_instance,transcribe) values(${chat},${instance},'ask') returning id`;
  const uid = Number(r.id),
    c = { uid, chat, instance };
  const settings = {
    GREEN_API_URL: 'https://test.api.greenapi.com',
    GREEN_API_MEDIA_URL: 'https://test.media.greenapi.com',
    GREEN_API_INSTANCE: instance,
    GREEN_API_TOKEN: 'fixture',
    GREEN_API_WEBHOOK_TOKEN: 'fixture-'.repeat(4),
    SIFT_AI: 'anthropic',
    ANTHROPIC_API_KEY: 'fixture',
    SIFT_SPEECH_AI: 'openai',
    OPENAI_API_KEY: 'fixture',
    SIFT_SEARCH_MEANING: 'off',
    SIFT_TRANSCRIBE: 'auto',
    SIFT_TRANSCRIPT_PROVIDER: 'treg',
    TREG_TOKEN: 'fixture',
    SIFT_SHARING: 'on',
    SITE_URL: 'https://sift.test',
  };
  for (const [k, v] of Object.entries(settings)) {
    const old = process.env[k];
    process.env[k] = v;
    t.after(() => {
      if (old === undefined) delete process.env[k];
      else process.env[k] = old;
    });
  }
  const fetch = globalThis.fetch;
  const sent: { id: string; body: any }[] = [];
  let failSend = false,
    audioUploads = 0;
  const summary = {
    title: 'Test video',
    summary: 'An example summary.',
    takeaways: ['A point.', 'See evil.com or https://x.test/a'],
    topic: 'Technology',
    tags: [],
    relevance: '',
    relatedNotes: [],
    language: 'en',
    score: null,
    places: [],
    recipe: null,
    checklist: null,
  };
  t.mock.method(globalThis, 'fetch', async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const u = new URL(input instanceof Request ? input.url : input.toString());
    // Preserve only the connection to the guarded sift_test database. No real provider receives this test.
    if (isDatabase(u)) return fetch(input, init);
    if (u.hostname.endsWith('.greenapi.com')) {
      if (u.pathname.includes('getMessage')) {
        const body = JSON.parse(String(init?.body));
        return Response.json({ type: 'outgoing', sendByApi: true, idMessage: body.idMessage, typeMessage: 'interactiveButtons',
          chatId: body.chatId, interactiveButtons: { buttons: sent.find(s => s.id === body.idMessage)?.body.buttons } });
      }
      if (failSend && u.pathname.includes('sendInteractiveButtonsReply')) return new Response(null, { status: 503 });
      if (init?.body instanceof FormData) audioUploads++;
      const id = crypto.randomUUID();
      sent.push({ id, body: typeof init?.body === 'string' ? JSON.parse(init.body) : null });
      return Response.json({ idMessage: id });
    }
    if (u.hostname === 'www.tiktok.com') return Response.json({ title: 'Fixture', thumbnail_url: 'https://example.org/cover.jpg' });
    if (u.hostname === 'treg.to') {
      if (u.pathname.includes('anyapi.tiktok')) {
        assert.equal(new Headers(init?.headers).get('X-Treg-Route-Max-Cost'), '0.10');
        return Response.json({ costUsd: 0.007, output: { data: { transcript: 'Fixture transcript.' } } });
      }
      return new Response(null, { status: 404 });
    }
    if (u.hostname === 'api.anthropic.com')
      return Response.json({
        id: 'msg_1',
        type: 'message',
        role: 'assistant',
        model: 'test',
        content: [{ type: 'text', text: JSON.stringify(String(init?.body).includes('saved_items')
          ? { answer: 'Your saved video covers this.', itemIds: [] } : summary) }],
        stop_reason: 'end_turn',
        stop_sequence: null,
        usage: { input_tokens: 12, output_tokens: 30 },
      });
    if (u.hostname === 'api.openai.com' && u.pathname.includes('audio/speech'))
      return new Response(new Uint8Array([73, 68, 51]), { headers: { 'content-type': 'audio/mpeg' } });
    if (u.hostname === 'ai-gateway.vercel.sh') return Response.json({ data: [] });
    throw Error('Unexpected provider in integration test: ' + u.hostname);
  });
  const receive = async (
    kind: 'text' | 'reaction' | 'button' | 'image',
    text: string,
    target?: string,
    id: string = crypto.randomUUID(),
  ) => {
    const selected =
      kind === 'button'
        ? (sent.find((s) => s.id === target)?.body?.buttons?.find((b: { buttonId: string }) => b.buttonId.split(':')[0] === text)
            ?.buttonId ?? text)
        : text;
    assert.equal(await acceptWaEvent(instance, { kind, text: selected, id, chat, target }), true);
    return runWaJob(instance, id);
  };
  const link = 'https://www.tiktok.com/@example/video/7000000000000000001';
  await receive('text', link);
  const item = (await I.findByUrl(uid, link))!;
  assert.equal(item.status, 'failed');
  const approval = sent.find((s) => s.body?.buttons?.[0]?.buttonId.startsWith('audio:'))!.id;
  assert.equal((await findCard(c, approval))?.id, item.id);
  const charges = async () =>
    Number((await sql`select count(*) as n from spend where user_id=${uid} and kind='listen' and cost=0.007`)[0].n);
  await receive('reaction', '👍', approval);
  process.env.SIFT_TRANSCRIBE = 'off';
  await receive('button', 'audio', approval);
  assert.equal(await charges(), 0);
  process.env.SIFT_TRANSCRIBE = 'auto';
  const event = crypto.randomUUID();
  await receive('button', 'audio', approval, event);
  await receive('button', 'audio', approval, event);
  await receive('button', 'audio', approval);
  assert.equal(await charges(), 1);
  assert.equal((await row(item.id)).status, 'ready');
  const saved = sent.find((s) => s.body?.buttons?.[0]?.buttonId.startsWith('keep:'))!, card = saved.id;
  assert.match(saved.body.body, new RegExp(`^\\*Test video\\*\\nSaved ✓ · _Filed under Technology_\\nAn example summary\\.\\n\\S+/item/${item.id}$`),
    'the first successful save includes a summary before the link');
  assert.deepEqual(saved.body.buttons.map((b: { buttonText: string }) => b.buttonText), ['⭐ Favorite', '⏰ Later', '📝 Summary']);
  // Summary answers once with a card of its own: the summary, its points, and the buttons to decide, Drop among them.
  const tapped = { kind: 'button' as const, text: saved.body.buttons[2].buttonId, id: crypto.randomUUID(), chat, target: card };
  const before = sent.length;
  await receive('button', 'summary', card, tapped.id);
  assert.equal(sent.length, before + 1);
  // The same tap delivered again, after the first run finished, sends nothing more.
  await sql`update wa_seen set payload=${JSON.stringify(tapped)}::jsonb, lease_until=null where instance=${instance} and event_id=${tapped.id}`;
  assert.equal(await runWaJob(instance, tapped.id), true);
  assert.equal(sent.length, before + 1);
  const full = sent.at(-1)!;
  assert.match(full.body.body, new RegExp(`^\\*Test video\\*\\n_Technology[^\\n]*_\\nAn example summary\\.\\n• A point\\.\\n`
    + `• See evil\\[\\.\\]com or \\[link\\]\\n\\S+/item/${item.id}$`), 'a point from the page cannot become a link');
  assert.deepEqual(full.body.buttons.map((b: { buttonText: string }) => b.buttonText), ['⭐ Favorite', '⏰ Later', '❌ Drop']);
  await receive('button', 'drop', full.id);
  assert.ok((await row(item.id)).archived_at, 'Drop archives');
  // Lose the acceptance response after the provider got the card. Its journal can establish the original ID.
  await sql`update wa_sent set message_id='pending:' || nonce, next_check=now() where user_id=${uid} and message_id=${card}`;
  await receive('text', 'Favorite');
  assert.match(sent.at(-1)?.body.message, /Tap a button on the card/);
  assert.equal((await row(item.id)).kept, false);
  await receive('button', 'keep', card);
  assert.equal((await findCard(c, card))?.id, item.id);
  assert.ok((await I.listItems(uid, { tab: 'keep' })).some((i) => i.id === item.id));
  assert.equal((await I.listItems(uid, { tab: 'new' })).length, 0);
  await receive('button', 'later', card);
  assert.equal((await row(item.id)).snooze_until, null, 'one selection per native button card');
  await receive('text', '/help');
  assert.match(sent.at(-1)?.body.message, /Tap a button on a card/);
  await receive('text', '/digest');
  assert.match(sent.at(-1)?.body.message, /Your week in SiftLater/);
  await receive('text', '/next');
  assert.match(sent.at(-1)?.body.message, /Nothing left in New/);
  await receive('text', 'Which video did I save?');
  assert.match(sent.at(-1)?.body.message, /Your saved video covers this/);
  await receive('text', 'My Mixed Case note', card);
  assert.equal((await row(item.id)).note, 'My Mixed Case note');
  await I.setKept(uid, item.id, false);
  await receive('text', 'FaVoRiTe', card);
  assert.equal((await row(item.id)).kept, true);
  await receive('reaction', '⏰', card);
  const snoozed = (await row(item.id)).snooze_until;
  assert.ok(snoozed);
  await receive('reaction', '', card);
  assert.deepEqual((await row(item.id)).snooze_until, snoozed);
  await receive('reaction', '✅', card);
  assert.equal((await row(item.id)).snooze_until, null);
  await receive('text', 'share', card);
  assert.ok((await row(item.id)).share_token);
  await receive('text', 'listen', card);
  assert.equal(audioUploads, 1);
  await receive('image', '');
  assert.match(sent.at(-1)?.body?.message, /Could not read that image/);
  // A reply to something that is not an item card is an ordinary message, run once behind its checkpoint.
  const plain = sent.length;
  await receive('text', '/next', 'not-a-card');
  assert.match(sent.at(-1)?.body.message, /Nothing left in New/);
  const quoted = crypto.randomUUID();
  await receive('text', 'Which video did I save?', sent.at(-1)!.id, quoted);
  assert.match(sent.at(-1)?.body.message, /Your saved video covers this/);
  assert.equal(sent.length, plain + 2);
  assert.ok(Number((await sql`select count(*) as n from wa_effects where instance=${instance} and event_id=${quoted} and finished`)[0].n) >= 1);
  // A thumbs-up with a skin tone is still a thumbs-up.
  await receive('reaction', '⏰', card);
  assert.ok((await row(item.id)).snooze_until);
  await receive('reaction', '👍🏽', card);
  assert.equal((await row(item.id)).snooze_until, null);
  // A note on a deleted item is answered, and a repeated delivery of it stays silent.
  const gone = await I.createItem(uid, { url: 'https://t.invalid/gone' });
  await recordCard(c, 'gone-card', { kind: 'item', id: gone, actions: ['keep', 'later', 'done'] });
  await I.deleteItem(uid, gone);
  const late = { kind: 'text' as const, text: 'A late note', id: crypto.randomUUID(), chat, target: 'gone-card' };
  await receive(late.kind, late.text, late.target, late.id);
  assert.match(sent.at(-1)?.body.message, /no longer in SiftLater/);
  const said = sent.length;
  await sql`update wa_seen set payload=${JSON.stringify(late)}::jsonb, lease_until=null where instance=${instance} and event_id=${late.id}`;
  assert.equal(await runWaJob(instance, late.id), true);
  assert.equal(sent.length, said);
  // An event that was started five times and never finished is dropped with a notice, and does no work.
  const stuck = crypto.randomUUID(), never = link.replace(/1$/, '9');
  assert.equal(await acceptWaEvent(instance, { kind: 'text', text: never, id: stuck, chat }), true);
  await sql`update wa_seen set attempts=5 where instance=${instance} and event_id=${stuck}`;
  assert.equal(await runWaJob(instance, stuck), true);
  assert.match(sent.at(-1)?.body.message, /Processing was interrupted/);
  assert.ok(!(await I.findByUrl(uid, never)));
  assert.equal((await sql`select payload from wa_seen where instance=${instance} and event_id=${stuck}`)[0].payload, null);
  // A different link in auto mode pays once; failure to deliver its card leaves it ready.
  await sql`update users set transcribe='auto' where id=${uid}`;
  failSend = true;
  const second = link.replace(/1$/, '2');
  await receive('text', second);
  assert.equal((await I.findByUrl(uid, second))?.status, 'ready');
  assert.equal(await charges(), 2);
  // The chat itself can leave, and is then a stranger again.
  await receive('text', '/disconnect', card);
  assert.match(sent.at(-1)?.body.message, /^Disconnected/);
  assert.equal((await row(item.id)).note, 'My Mixed Case note');
  assert.equal(await acceptWaEvent(instance, { kind: 'text', text: 'hello', id: crypto.randomUUID(), chat }), false);
});

test('Telegram captions, card notes, commands and failed-item retries still answer in the initiating chat', async t => {
  const { handleMessage, handleTap, cardButtons } = await import('./bot.ts');
  const { getUser } = await import('./users.ts');
  const chat = 123456, previousChat = 654321;
  const user = (await getUser(U))!;
  const settings = { TELEGRAM_BOT_TOKEN: '345678:' + 'a'.repeat(32), GREEN_API_URL: '', SIFT_TRANSCRIBE: 'off' };
  for (const [k,v] of Object.entries(settings)) {
    const old = process.env[k];
    process.env[k] = v;
    t.after(() => { if (old === undefined) delete process.env[k]; else process.env[k] = old; });
  }
  const fetch = globalThis.fetch, sent: { method: string; data: any }[] = [];
  t.mock.method(globalThis, 'fetch', async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const u = new URL(input instanceof Request ? input.url : input.toString());
    if (isDatabase(u)) return fetch(input,init);
    if (u.hostname === 'www.youtube.com') return new Response(null,{status:404});
    assert.equal(u.hostname,'api.telegram.org');
    sent.push({method:u.pathname.split('/').at(-1)!,data:JSON.parse(String(init?.body))});
    return Response.json({ok:true,result:{message_id:101}});
  });
  const first = await item('first'), second = await item('second');
  const message = (body: object) => handleMessage(user, {chat:{id:chat}, ...body});
  await message({caption:'https://t.invalid/first https://t.invalid/second', photo:[{file_id:'unused'}]});
  assert.equal(sent.filter(call=>call.data.text?.startsWith('Already saved')).length,2);
  await message({text:'My note',reply_to_message:{from:{id:345678},reply_markup:{inline_keyboard:cardButtons(first)}}});
  assert.equal((await row(first)).note,'My note');
  for (const command of ['/help','/next','/digest']) await message({text:command});
  const tap = (data:string) => handleTap(user,{id:'callback',data,message:{chat:{id:chat},message_id:100}});
  await tap('later:'+second);
  assert.ok(sent.at(-1)?.data.reply_markup.inline_keyboard[0].some((b:{callback_data:string})=>b.callback_data==='l:week:'+second));
  await tap('l:week:'+second);
  assert.ok((await row(second)).snooze_until);
  const url='https://www.youtube.com/watch?v=abcdefghijk';
  const failed=await I.createItem(U,{url,chatId:previousChat});
  await sql`update items set status='failed' where user_id=${U} and id=${failed}`;
  await message({text:url});
  assert.equal(sent.at(-1)?.method,'editMessageText');
  assert.equal(sent.at(-1)?.data.message_id,101);
  assert.ok(sent.filter(call=>call.data.chat_id).every(call=>call.data.chat_id===chat));
  assert.equal((await row(failed)).status,'failed');
});

test('WhatsApp sends one welcome after the current recipient connects', async (t) => {
  const { requestWaConnection, acceptChallenge } = await import('./wa-storage.ts');
  const { getUser } = await import('./users.ts');
  const instance = '1234';
  for (const [key, value] of Object.entries({ GREEN_API_URL: 'https://test.greenapi.com', GREEN_API_INSTANCE: instance,
    GREEN_API_TOKEN: 'test', GREEN_API_WEBHOOK_TOKEN: 'test-'.repeat(6), WHATSAPP_NUMBER: '14155550100' })) {
    const before = process.env[key];
    process.env[key] = value;
    t.after(() => { if (before === undefined) delete process.env[key]; else process.env[key] = before; });
  }
  const realFetch = globalThis.fetch;
  const sent: string[] = [], cards: unknown[] = [], order: string[] = [];
  let refuseCard = false;
  t.mock.method(globalThis, 'fetch', async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : input.toString());
    if (isDatabase(url)) return realFetch(input, init);
    const body = JSON.parse(String(init?.body));
    if (url.href === 'https://test.greenapi.com/waInstance1234/sendContact/test') {
      cards.push(body);
      order.push('card');
      return refuseCard ? new Response(null, { status: 500 }) : Response.json({ idMessage: 'card' });
    }
    if (url.href === 'https://test.greenapi.com/waInstance1234/sendMessage/test') {
      assert.match(body.message, /^You’re connected to SiftLater! Send your first link here\.\n/);
      assert.match(body.message, /optional:\n• Favorite [^\n]+\n• Later [^\n]+\n• Summary [^\n]+\n/, 'the welcome says what each button does');
      assert.match(body.message, /\nSave this number as SiftLater[^\n]+\n\nConnected by mistake\? Send \/disconnect\.$/);
      assert.doesNotMatch(body.message, /\[\.\]|\[link\]/, 'no sentence of ours reads as a host name');
      sent.push(body.chatId);
      order.push('welcome');
      return Response.json({ idMessage: 'welcome' });
    }
    assert.equal(url.href, 'https://test.greenapi.com/waInstance1234/sendInteractiveButtonsReply/test');
    assert.deepEqual(body.buttons, [{ buttonId: 'connect', buttonText: 'Connect' }]);
    assert.match(body.body, /^Connect WhatsApp to SiftLater\?/);
    assert.match(body.body, /Tap Connect to link this chat to (pilot|other)@example/);
    assert.match(body.body, /This request expires in 10 minutes\./);
    sent.push(body.chatId);
    return Response.json({ idMessage: 'request-' + sent.length });
  });
  const [a, b] = await sql`insert into users(email) values('pilot@example.test'),('other@example.test') returning id`;
  const user = (await getUser(Number(a.id)))!;
  const other = (await getUser(Number(b.id)))!;
  const one = { uid: user.id, instance, chat: '14155550101@c.us' };
  const two = { ...one, chat: '14155550102@c.us' };
  assert.equal(await requestWaConnection(user, '+14155550100'), 'invalid');
  const submit = () => requestWaConnection(user, '+1 415 555 0101');
  assert.deepEqual((await Promise.all([submit(), submit()])).sort(), ['sent', 'wait']);
  assert.equal((await getUser(user.id))?.wa_chat_id, null);
  await sql`update users set wa_request_at=now()-interval '2 minutes' where id=${user.id}`;
  assert.equal(await requestWaConnection(user, '+14155550102'), 'sent');
  assert.deepEqual(sent, [one.chat, two.chat]);
  assert.equal(await acceptChallenge(one, 'request-1'), false);
  assert.equal(await acceptChallenge(two, 'request-1'), false);
  assert.equal(await acceptChallenge({ ...two, uid: other.id }, 'request-2'), false);
  const { acceptWaEvent, runWaJob } = await import('./wa-handler.ts');
  const tap = { kind: 'button' as const, id: 'tap-connect', chat: two.chat, text: 'connect', target: 'request-2' };
  assert.equal(await acceptWaEvent(instance, tap), true);
  assert.equal(await runWaJob(instance, tap.id), true);
  assert.deepEqual(sent, [one.chat, two.chat, two.chat]);
  const card = { chatId: two.chat, contact: { phoneContact: 14155550100, firstName: 'SiftLater' } };
  assert.deepEqual(cards, [card], 'the bot sends its own contact card once');
  assert.deepEqual(order, ['welcome', 'card'], 'the welcome goes first, so a refused card cannot cost it');
  assert.equal((await getUser(user.id))?.wa_chat_id, two.chat);
  await acceptWaEvent(instance, tap);
  await runWaJob(instance, tap.id);
  const secondTap = { ...tap, id: 'second-connect-tap' };
  await acceptWaEvent(instance, secondTap);
  await runWaJob(instance, secondTap.id);
  assert.deepEqual(sent, [one.chat, two.chat, two.chat]);
  assert.deepEqual(cards, [card], 'a repeated tap sends no second card');
  assert.equal(await acceptChallenge(two, 'request-2'), false);
  // A refused card must not cost the other account its link or its welcome.
  refuseCard = true;
  const three = { uid: other.id, instance, chat: '14155550103@c.us' };
  assert.equal(await requestWaConnection(other, '+14155550103'), 'sent');
  const otherTap = { kind: 'button' as const, id: 'other-connect', chat: three.chat, text: 'connect', target: 'request-' + sent.length };
  assert.equal(await acceptWaEvent(instance, otherTap), true);
  assert.equal(await runWaJob(instance, otherTap.id), true);
  assert.equal((await getUser(other.id))?.wa_chat_id, three.chat);
  assert.deepEqual(sent.slice(-2), [three.chat, three.chat], 'the prompt, then the welcome');
  assert.equal(cards.length, 2);
});

test('one account cannot hold a WhatsApp number against another, look numbers up, or message without limit', async (t) => {
  const { requestWaConnection, acceptChallenge, disconnectWhatsApp, DAILY_REQUESTS } = await import('./wa-storage.ts');
  const { getUser, whatsAppUser } = await import('./users.ts');
  const instance = '1235', number = '14155550111', chat = number + '@c.us';
  for (const [key, value] of Object.entries({ GREEN_API_URL: 'https://test.greenapi.com', GREEN_API_INSTANCE: instance,
    GREEN_API_TOKEN: 'test', GREEN_API_WEBHOOK_TOKEN: 'test-'.repeat(6), WHATSAPP_NUMBER: '14155550100' })) {
    const before = process.env[key];
    process.env[key] = value;
    t.after(() => { if (before === undefined) delete process.env[key]; else process.env[key] = before; });
  }
  const realFetch = globalThis.fetch;
  const sent: { to: string; text: string }[] = [];
  t.mock.method(globalThis, 'fetch', async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : input.toString());
    if (isDatabase(url)) return realFetch(input, init);
    const body = JSON.parse(String(init?.body));
    sent.push({ to: body.chatId, text: body.body ?? body.message });
    return Response.json({ idMessage: 'm' + sent.length });
  });
  const [a, b] = await sql`insert into users(email) values('taker@example.test'),('owner@example.test') returning id`;
  const taker = (await getUser(Number(a.id)))!, owner = (await getUser(Number(b.id)))!;
  const again = (id: number) => sql`update users set wa_request_at=now()-interval '2 minutes' where id=${id}`;
  // The taker asks first and keeps asking. The number's owner still gets a prompt of their own, and it stays good.
  assert.equal(await requestWaConnection(taker, '+' + number), 'sent'); // m1
  assert.equal(await requestWaConnection(owner, '+' + number), 'sent'); // m2
  await again(taker.id);
  assert.equal(await requestWaConnection(taker, '+' + number), 'sent'); // m3
  assert.match(sent[1].text, /link this chat to owner@example/);
  assert.equal(await acceptChallenge({ uid: taker.id, instance, chat }, 'm2'), false, 'a prompt links only its own account');
  assert.equal(await acceptChallenge({ uid: owner.id, instance, chat }, 'm2'), true);
  assert.equal((await whatsAppUser(instance, chat))?.id, owner.id);
  assert.equal(await acceptChallenge({ uid: taker.id, instance, chat }, 'm3'), false);
  // A taken number answers like any other; its chat is told, and no Connect prompt goes out.
  await again(taker.id);
  assert.equal(await requestWaConnection(taker, '+' + number), 'sent');
  assert.equal(sent.length, 4);
  assert.match(sent[3].text, /^Someone asked to connect this number/);
  assert.equal((await whatsAppUser(instance, chat))?.id, owner.id);
  // The daily limit counts per account, so one account at its limit cannot stop another.
  await sql`update users set wa_request_count=${DAILY_REQUESTS} where id=${taker.id}`;
  await again(taker.id);
  assert.equal(await requestWaConnection(taker, '+14155550112'), 'limit');
  assert.equal(sent.length, 4);
  await sql`update users set wa_request_day=current_date-1 where id=${taker.id}`;
  assert.equal(await requestWaConnection(taker, '+14155550112'), 'sent');
  assert.equal(Number((await sql`select wa_request_count as n from users where id=${taker.id}`)[0].n), 1);
  // Disconnecting frees the number, and only for the account that holds it.
  assert.equal(await disconnectWhatsApp(taker.id), false);
  assert.equal(await disconnectWhatsApp(owner.id, 'someone-else@c.us'), false);
  assert.equal((await whatsAppUser(instance, chat))?.id, owner.id);
  assert.equal(await disconnectWhatsApp(owner.id, chat), true);
  assert.equal(await whatsAppUser(instance, chat), null);
});

test('scheduled WhatsApp warnings advance only named, still-waiting items on matching delivery', async () => {
  const { bindScheduled, queueSchedule, scheduleWebhook, setInstanceState, runScheduleQueue } = await import('./wa-schedule.ts');
  const instance='44001', chat='123456789@c.us';
  const [u] = await sql`insert into users(wa_instance,wa_chat_id) values(${instance},${chat}) returning id`;
  const c={uid:Number(u.id),instance,chat};
  const untouched=await item('other-account');
  const eligible=await item('waiting','',c.uid);
  const reopened=await item('reopened','',c.uid);
  const snoozed=await item('snoozed','',c.uid);
  const ids=[eligible,reopened,snoozed,untouched];
  await Promise.all([1,2].map(() => queueSchedule(c,'test','warn',ids,'Last call')));
  await setInstanceState(instance,'starting',10);
  await runScheduleQueue(instance);
  const [pending]=await sql`select * from wa_schedule where user_id=${c.uid}`;
  assert.equal(pending.started_at,null,'disconnected queue stays pending');
  await setInstanceState(instance,'authorized',12);
  await setInstanceState(instance,'blocked',11);
  assert.equal((await sql`select state from wa_instance_state where instance=${instance}`)[0].state,'authorized');
  await sql`update wa_schedule set started_at=now() where nonce=${pending.nonce}`;
  const event={instanceData:{idInstance:instance},typeWebhook:'outgoingMessageStatus',chatId:chat,
    timestamp:Math.ceil(Date.now()/1000),idMessage:'scheduled-message',sendByApi:true};
  await scheduleWebhook({...event,status:'delivered',chatId:'7654321@c.us'},instance);
  await scheduleWebhook({...event,status:'sent'},instance);
  await scheduleWebhook({...event,status:'failed'},instance);
  assert.equal((await row(eligible)).last_call_at,null);
  await I.markNew(c.uid,reopened);
  await I.snooze(c.uid,snoozed,new Date(Date.now()+86400000));
  await scheduleWebhook({...event,status:'read'},instance); // arrives before HTTP acceptance
  assert.equal((await row(eligible)).last_call_at,null);
  await bindScheduled(c,pending.nonce,event.idMessage);
  const first=(await row(eligible)).last_call_at;
  assert.ok(first);
  for (const id of [reopened,snoozed,untouched]) assert.equal((await row(id)).last_call_at,null);
  await scheduleWebhook({...event,status:'delivered',timestamp:event.timestamp+1},instance);
  assert.deepEqual((await row(eligible)).last_call_at,first);
  await sql`delete from wa_instance_state where instance=${instance}`;
});

test('a shared WhatsApp queue pauses on disconnect, alerts once per 3 hours and records picks and digests on delivery', async t => {
  const { checkInstance, queueSchedule, runScheduleQueue, scheduleWebhook } = await import('./wa-schedule.ts');
  const instance='44002';
  let live: unknown;
  const settings = { GREEN_API_URL:'https://44002.api.greenapi.com', GREEN_API_INSTANCE:instance,
    GREEN_API_TOKEN:'test-only', GREEN_API_WEBHOOK_TOKEN:'test-only-'.repeat(3), SIFT_WHATSAPP_SCHEDULES:'on',
    TELEGRAM_BOT_TOKEN:'345678:'+'x'.repeat(32) };
  for (const [key,value] of Object.entries(settings)) {
    const old=process.env[key]; process.env[key]=value;
    t.after(()=>{ if (old===undefined) delete process.env[key]; else process.env[key]=old; });
  }
  await sql`update users set tg_chat_id=998877 where id=${U}`;
  const calls: string[]=[];
  const real=globalThis.fetch;
  t.mock.method(globalThis,'fetch',async (url: any,init?: RequestInit)=>{
    const host=new URL(typeof url==='string'?url:url.url??url).hostname;
    if (host==='api.telegram.org') { calls.push('alert'); return Response.json({ok:true,result:{}}); }
    if (host==='44002.api.greenapi.com') {
      if (String(url).includes('/getStateInstance/')) return live ? Response.json({stateInstance:live}) : new Response('',{status:500});
      const chat=JSON.parse(String(init?.body)).chatId;
      calls.push(chat);
      if (chat==='12345678@c.us') return new Response('',{status:503});
      return Response.json({idMessage:'m'+calls.length});
    }
    return real(url,init);
  });
  const users=[];
  for (const chat of ['12345678@c.us','22345678@c.us','32345678@c.us']) {
    const [r]=await sql`insert into users(wa_chat_id,wa_instance) values(${chat},${instance}) returning id`;
    users.push({uid:Number(r.id),instance,chat});
  }
  const [a,b,disabled]=users;
  const id=await item('pick','',b.uid);
  await queueSchedule(a,'today','digest',[],'Digest A');
  await queueSchedule(b,'today','pick',[id],'Pick B');
  await queueSchedule(b,'today','digest',[id],'Digest B');
  await queueSchedule(disabled,'today','digest',[],'Disabled');
  await sql`update users set status='disabled' where id=${disabled.uid}`;
  const state={typeWebhook:'stateInstanceChanged',instanceData:{idInstance:instance},timestamp:Math.floor(Date.now()/1000)};
  await scheduleWebhook({...state,stateInstance:'blocked'},instance);
  await runScheduleQueue(instance);
  await scheduleWebhook({...state,stateInstance:'blocked'},instance);
  await runScheduleQueue(instance);
  assert.deepEqual(calls,['alert']);
  // Still down three hours later: said again, once.
  await sql`update settings set value=${String(Date.now()-3*3_600_000)} where user_id=${U} and key='wa_alert_at'`;
  await runScheduleQueue(instance);
  await runScheduleQueue(instance);
  assert.deepEqual(calls,['alert','alert']);
  calls.pop();
  await scheduleWebhook({...state,timestamp:state.timestamp+1,stateInstance:'authorized'},instance);
  await runScheduleQueue(instance);
  assert.deepEqual(calls,['alert',a.chat,b.chat,b.chat]);
  assert.equal((await row(id)).picked_at,null);
  for (const [i,kind] of ['pick','digest'].entries()) {
    const receipt={typeWebhook:'outgoingMessageStatus',instanceData:state.instanceData,chatId:b.chat,idMessage:'m'+(i+3),
      sendByApi:true,timestamp:Math.ceil(Date.now()/1000),status:'delivered'};
    await scheduleWebhook(receipt,instance);
    await scheduleWebhook({...receipt,status:'read'},instance);
    if (kind==='pick') assert.ok((await row(id)).picked_at);
  }
  // A logout whose webhook never came is found by asking. A failed or unknown answer changes nothing.
  const stored=async()=>(await sql`select state,changed_at from wa_instance_state where instance=${instance}`)[0];
  await assert.rejects(checkInstance(instance));
  live='something new';
  await checkInstance(instance);
  assert.equal((await stored()).state,'authorized');
  await sql`update wa_instance_state set changed_at=changed_at-60 where instance=${instance}`;
  live='notAuthorized';
  await checkInstance(instance);
  const down=await stored();
  assert.equal(down.state,'notAuthorized');
  await sql`update wa_instance_state set changed_at=changed_at-60 where instance=${instance}`;
  await checkInstance(instance);
  assert.equal(Number((await stored()).changed_at),Number(down.changed_at)-60,'an unchanged state keeps its time');
  calls.length=0;
  await runScheduleQueue(instance);
  assert.deepEqual(calls,['alert'],'a new outage is reported at once, whenever the last one was');
  await sql`delete from settings where user_id=${U} and key='wa_alert_at'`;
  const digest=await sql`select value from settings where user_id=${b.uid} and key='last_digest_at'`;
  assert.ok(Number(digest[0]?.value)>0);
  assert.ok(!(await sql`select from settings where user_id=${a.uid} and key='last_digest_at'`).length);
  await sql`delete from wa_instance_state where instance=${instance}`;
});

test('monthly limit: reads only go up, stop at the limit, and count per user and per month', async () => {
  const B = Number((await sql`insert into users (email) values ('b@t.invalid') returning id`)[0].id);
  const dec = new Date('2026-12-15T12:00:00Z');
  // Taken side by side, as a message with several links does: exactly the limit gets through.
  const got = await Promise.all([1, 2, 3, 4, 5].map(() => takeRead(U, 'UTC', 3, dec)));
  assert.equal(got.filter(Boolean).length, 3);
  assert.equal(await readsThisMonth(U, 'UTC', dec), 3);
  // Deleting items gives nothing back.
  await sql`delete from items where user_id = ${U}`;
  assert.equal(await takeRead(U, 'UTC', 3, dec), false);
  assert.equal(await takeRead(B, 'UTC', 3, dec), true);
  assert.equal(await takeRead(U, 'UTC', 3, new Date('2027-01-01T00:30:00Z')), true);
  // On a clock where it is still December, it is still December's count.
  assert.equal(await takeRead(U, 'America/New_York', 3, new Date('2027-01-01T00:30:00Z')), false);
});

test('MCP website consent, code exchange, refresh and per-connection revocation', async t => {
  const {createHash} = await import('node:crypto');
  const oauth = await import('./mcp-oauth.ts');
  const {mcpReader} = await import('./mcp-access.ts');
  const oldSite = process.env.SITE_URL;
  process.env.SITE_URL = 'https://sift.example';
  t.after(() => { if (oldSite === undefined) delete process.env.SITE_URL; else process.env.SITE_URL = oldSite; });
  const before = process.env.SESSION_SECRET;
  process.env.SESSION_SECRET = 'test-mcp-signing-key'.repeat(3);
  t.after(() => { if (before === undefined) delete process.env.SESSION_SECRET; else process.env.SESSION_SECRET = before; });
  const uri='https://chatgpt.com/connector_platform_oauth_redirect';
  const client=oauth.register([uri],'client_secret_post')!;
  assert.ok(oauth.authenticate(client.client_id,'client_secret_post',client.client_secret!));
  assert.equal(oauth.authenticate(client.client_id,'none',''),false);
  const verifier='A'.repeat(64);
  const params=new URLSearchParams({client_id:client.client_id,redirect_uri:uri,code_challenge_method:'S256',
    code_challenge:createHash('sha256').update(verifier).digest('base64url'),response_type:'code',state:'abc',resource:oauth.resource()});
  const a=oauth.authorization(params)!;
  assert.equal(new URL(oauth.callback(a)).searchParams.get('error'),'access_denied');
  assert.equal(new URL(oauth.callback(a)).searchParams.has('code'),false);
  params.set('scope','write');
  assert.equal(oauth.authorization(params),null);
  const [member] = await sql`insert into users (email,status,is_admin) values ('mcp-member@t.invalid','active',false) returning id`;
  const uid = Number(member.id);
  const otherSave = await item('private-owner-save', '', U);
  const ownSave = await item('private-member-save', '', uid);
  const code=await oauth.grant(uid,a);
  assert.ok(code);
  const exchange=new URLSearchParams({code,grant_type:'authorization_code',redirect_uri:uri,code_verifier:'B'.repeat(64)});
  assert.equal(await oauth.exchange(exchange,client.client_id),null);
  exchange.set('code_verifier',verifier);
  const tokens=await oauth.exchange(exchange,client.client_id);
  assert.ok(tokens);
  assert.equal(await oauth.exchange(exchange,client.client_id),null);
  assert.equal(await mcpReader('Bearer '+tokens.access_token),uid);
  const {callMcpTool} = await import('./mcp-tools.ts');
  const reader = await mcpReader('Bearer '+tokens.access_token);
  assert.ok(reader);
  assert.ok(await callMcpTool(reader, 'get_item', {id: ownSave}));
  await assert.rejects(callMcpTool(reader, 'get_item', {id: otherSave}));
  const refresh=new URLSearchParams({grant_type:'refresh_token',refresh_token:tokens.refresh_token});
  const rotated=await oauth.exchange(refresh,client.client_id);
  assert.ok(rotated);
  assert.equal(await mcpReader('Bearer '+tokens.access_token),null);
  assert.equal(await mcpReader('Bearer '+rotated.access_token),uid);
  const second=await oauth.grant(uid,a);
  exchange.set('code',second!);
  const independent=await oauth.exchange(exchange,client.client_id);
  assert.ok(independent);
  assert.equal(await oauth.exchange(refresh,client.client_id),null);
  assert.equal(await mcpReader('Bearer '+rotated.access_token),null);
  assert.equal(await mcpReader('Bearer '+independent.access_token),uid);
  await sql`update users set status='disabled' where id=${uid}`;
  assert.equal(await oauth.grant(uid,a),undefined);
  assert.equal(await mcpReader('Bearer '+independent.access_token),null);
  assert.equal(await oauth.exchange(new URLSearchParams({grant_type:'refresh_token',refresh_token:independent.refresh_token}),client.client_id),null);
  await sql`delete from mcp_connections where user_id=${uid} and client_id=${client.client_id}`;
  assert.equal(await mcpReader('Bearer '+independent.access_token),null);
});
