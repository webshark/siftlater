// npm run test:db — the rules that live in SQL, run against the separate "sift_test" database.
import { test, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { sql } from './db.ts';
import * as I from './items.ts';
import { forUser, spent } from './usage.ts';

before(async () => {
  // A hard stop: these tests wipe tables, so they only ever run on the test database.
  const [{ db }] = await sql`select current_database() as db`;
  assert.equal(db, 'sift_test', 'refusing to run database tests outside sift_test');
});

// These tests must not depend on what .env.local happens to say: every optional setting starts from its
// default before each test, and the originals are put back at the end.
const SETTINGS = ['SIFT_AI', 'SIFT_MODEL', 'SIFT_EMBED_AI', 'SIFT_EMBED_MODEL', 'SIFT_SEARCH_MEANING', 'SIFT_SEARCH_CUTOFF', 'SIFT_SHARING', 'SIFT_EXPIRE_DAYS'];
const original = Object.fromEntries(SETTINGS.map((k) => [k, process.env[k]]));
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
  assert.deepEqual(await I.counts(U), { new: 1, viewed: 2, keep: 1, archive: 1, shared: 0, all: 5 });
  assert.deepEqual(ids(await I.listItems(U, { tab: 'new' })), [fresh]);
  assert.deepEqual(ids(await I.listItems(U, { tab: 'archive' })), [archived]);
  assert.deepEqual(ids(await I.listItems(U, { tab: 'keep' })), [kept]);
  assert.ok(!ids(await I.listItems(U, { tab: 'viewed' })).includes(archived));
  assert.ok(ids(await I.listItems(U, { tab: 'all' })).includes(snoozed));
  assert.ok(viewed);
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

test('triage: Keep and Done leave New, Drop archives, nothing is deleted', async () => {
  const [k, d, x] = [await item('k'), await item('d'), await item('x')];
  const later = new Date(Date.now() + 86_400_000);
  assert.ok(await I.triage(U, k, 'keep', later));
  assert.ok(await I.triage(U, d, 'done', later));
  assert.ok(await I.triage(U, x, 'drop', later));
  assert.equal(await I.triage(U, 999, 'keep', later), false, 'an item that is gone');
  assert.deepEqual(await I.counts(U), { new: 0, viewed: 2, keep: 1, archive: 1, shared: 0, all: 3 });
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
  await I.setShared(U, id, true);
  const token = (await row(id)).share_token as string;
  assert.match(token, /^[A-Za-z0-9_-]{24}$/);
  await I.setShared(U, id, true);
  assert.equal((await row(id)).share_token, token, 'sharing again keeps the same link');
  const pub = (await I.getShared(token)) as Record<string, unknown>;
  assert.equal(pub.title, 'shared');
  assert.ok(Array.isArray(pub.extras), 'extenders\' facts are shared');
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

test('a kept item is brought back only after two weeks, and not twice in a row', async () => {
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

test('one user never sees, changes or is matched against another user\'s items', async () => {
  const B = Number((await sql`insert into users (email) values ('b@t.invalid') returning id`)[0].id);
  const model = 'gateway:alibaba/qwen3-embedding-0.6b';
  // User 1's things, in every state the queries below look for.
  const waiting = await item('mine', "topic = 'Recipes', score = 5, waiting_since = now() - interval '30 days', cover = '\\x00'::bytea, cover_mime = 'image/png'");
  const kept = await item('kept', "topic = 'Recipes', kept = true, viewed_at = now() - interval '30 days'");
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
  assert.deepEqual(await I.counts(B), { new: 0, viewed: 0, keep: 0, archive: 0, shared: 0, all: 0 });
  assert.deepEqual(await I.listItems(B, { tab: 'all' }), []);
  assert.deepEqual(await I.listItems(B, { q: 'mine', qv: [1, 0, 0] }), []);
  assert.deepEqual(await I.topics(B), []);
  assert.equal(await I.getItem(B, waiting), null);
  assert.equal(await I.itemPage(B, waiting), null);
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
  const theirs = await I.createItem(B, { url: 'https://t.invalid/mine' });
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
  assert.deepEqual((await activeUsers()).map((u) => u.id), [U]);
  await sql`update users set status = 'disabled' where id = ${U}`;
  assert.equal(await userByChat(555), null, 'a disabled user\'s chat is ignored');
});

/** Runs `fn` with Telegram's API replaced by a recorder, so nothing is sent; returns the calls made. */
async function telegramCalls(fn: () => Promise<void>): Promise<{ method: string; body: any }[]> {
  const calls: { method: string; body: any }[] = [];
  const real = globalThis.fetch;
  globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
    if (!String(url).startsWith('https://api.telegram.org/')) return real(url, init); // the database talks over fetch too
    calls.push({ method: String(url).split('/').pop()!, body: JSON.parse(String(init?.body ?? '{}')) });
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

test('a schedule saved in Settings is that user\'s alone', async () => {
  const { getUser, parsePrefs, setPrefs } = await import('./users.ts');
  const { DAYS } = await import('./config.ts');
  const B = Number((await sql`insert into users (email) values ('b@t.invalid') returning id`)[0].id);
  const form = new FormData();
  for (const [k, v] of Object.entries({ timezone: 'Asia/Tokyo', digest_day: 'monday', daily_pick: 'off', expire_days: '0', transcribe: 'ask' })) form.set(k, v);
  await setPrefs(B, parsePrefs(form, DAYS));
  const b = (await getUser(B))!;
  assert.deepEqual([b.timezone, b.digest_day, b.daily_pick, b.expire_days, b.transcribe], ['Asia/Tokyo', 'monday', false, 0, 'ask']);
  const u = (await getUser(U))!;
  assert.deepEqual([u.timezone, u.digest_day, u.daily_pick, u.expire_days, u.transcribe], [null, null, null, null, null]);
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
  await sql`insert into users (email, timezone) values ('d@t.invalid', 'Europe/Athens')`; // no chat: nothing to send to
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
  assert.deepEqual(ran, [U, B], 'U failing does not stop B; C is asleep; a user with no chat is skipped');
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
  await forUser(Number(b), async () => {
    await spent('summary', 0.0012, 'openai/gpt-6-luna', 900);
    await Promise.all([spent('embed', null, 'm', 8), forUser(U, () => spent('answer', 0.0001))]);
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
