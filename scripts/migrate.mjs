// Creates or updates the schema. Safe to run repeatedly: npm run db:migrate
import { neon } from '@neondatabase/serverless';

const sql = neon(process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL);

const statements = [
  `create table if not exists items (
    id bigserial primary key,
    url text,
    kind text not null default 'article',
    source text,
    title text,
    author text,
    thumbnail text,
    length text,
    note text,
    summary text,
    takeaways jsonb not null default '[]',
    relevance text,
    related_notes jsonb not null default '[]',
    topic text,
    tags jsonb not null default '[]',
    content text,
    -- ponytail: screenshots live in Postgres (Telegram compresses them to ~100-300 KB).
    -- Move to Vercel Blob if images get large or numerous.
    image bytea,
    image_mime text,
    status text not null default 'pending',
    error text,
    viewed_at timestamptz,
    kept boolean not null default false,
    tg_chat_id bigint,
    created_at timestamptz not null default now(),
    search tsvector generated always as (
      setweight(to_tsvector('english', coalesce(title, '')), 'A') ||
      setweight(to_tsvector('english', coalesce(topic, '') || ' ' || coalesce(note, '') || ' ' || coalesce(summary, '')), 'B') ||
      setweight(to_tsvector('english', left(coalesce(content, ''), 200000)), 'D')
    ) stored
  )`,
  `alter table items add column if not exists topic_color smallint`,
  `alter table items add column if not exists updated_at timestamptz not null default now()`,
  `create index if not exists items_search_idx on items using gin (search)`,
  `create index if not exists items_created_idx on items (created_at desc)`,
  `create table if not exists settings (key text primary key, value text not null)`,
  `create table if not exists tg_seen (update_id bigint primary key, seen_at timestamptz not null default now())`,
  `create table if not exists notes (
    path text primary key,
    title text not null,
    body text not null,
    search tsvector generated always as (
      setweight(to_tsvector('english', title), 'A') || setweight(to_tsvector('english', left(body, 200000)), 'C')
    ) stored
  )`,
  `create index if not exists notes_search_idx on notes using gin (search)`,
  // Triage, expiry, daily pick and reminders.
  `alter table items add column if not exists score smallint`,
  `alter table items add column if not exists archived_at timestamptz`,
  `alter table items add column if not exists snooze_until timestamptz`,
  // When the item last started waiting: its save, or its return from a snooze. Expiry counts from here.
  `alter table items add column if not exists waiting_since timestamptz not null default now()`,
  `alter table items add column if not exists last_call_at timestamptz`,
  `alter table items add column if not exists picked_at timestamptz`,
  `alter table items add column if not exists resurfaced_at timestamptz`,
  // Search by meaning. Vectors of any size (each embedding model makes its own), with the model that made them.
  `create extension if not exists vector`,
  `alter table items add column if not exists embedding vector`,
  // Public share links: a random token per shared item, removed when sharing stops.
  `alter table items add column if not exists share_token text`,
  `alter table items add column if not exists share_include_screenshot boolean not null default false`,
  `create unique index if not exists items_share_token_idx on items (share_token) where share_token is not null`,
  // The language the item is written in (ISO 639-1), so its page can be shown in it, right to left where needed.
  `alter table items add column if not exists lang text`,
  // A downloaded copy of the thumbnail, for sites whose image links expire (TikTok, Instagram).
  `alter table items add column if not exists cover bytea`,
  `alter table items add column if not exists cover_mime text`,
  // Wrong sign-in attempts, so repeated guessing from one address can be refused for a while.
  `create table if not exists login_attempts (ip text not null, at timestamptz not null default now())`,
  `create index if not exists login_attempts_ip_idx on login_attempts (ip, at)`,
  // Any embedding model, not only the first one: unsized vectors, each tagged with the model that made it.
  `alter table items alter column embedding type vector`,
  `alter table items add column if not exists embed_model text`,
  `update items set embed_model = 'gateway:alibaba/qwen3-embedding-0.6b' where embedding is not null and embed_model is null`,
  // Users. Every item, note and setting belongs to one. A self-hosted SiftLater has exactly one user (id 1,
  // made here, with the Telegram chat linked so far); the hosted version adds more. Empty preferences fall
  // back to the SIFT_... settings.
  `create table if not exists users (
    id bigserial primary key,
    email text unique,
    name text,
    avatar_url text,
    status text not null default 'active',
    is_admin boolean not null default false,
    tg_chat_id bigint unique,
    tg_link_code text unique,
    timezone text,
    digest_day text,
    expire_days int,
    daily_pick boolean,
    plan text not null default 'free',
    created_at timestamptz not null default now(),
    last_seen_at timestamptz
  )`,
  `insert into users (id, is_admin, tg_chat_id)
     values (1, true, (select value::bigint from settings where key = 'owner_chat_id' and value ~ '^-?[0-9]+$' limit 1))
     on conflict (id) do nothing`,
  // The row above was given its id by hand, so move the counter past it.
  `select setval(pg_get_serial_sequence('users', 'id'), greatest((select max(id) from users), 1))`,
  // The default of 1 lets code from before users keep saving while this migration runs ahead of the deploy.
  // The second step below removes it.
  `alter table items add column if not exists user_id bigint not null default 1 references users`,
  `alter table notes add column if not exists user_id bigint not null default 1 references users`,
  `alter table settings add column if not exists user_id bigint not null default 1 references users`,
  `create index if not exists items_user_created_idx on items (user_id, created_at desc)`,
  // The export reads a user's items in id order, a page at a time.
  `create index if not exists items_user_id_idx on items (user_id, id)`,
  `create unique index if not exists settings_user_key_idx on settings (user_id, key)`,
  // When the user last signed out, on the app's clock in milliseconds: cookies issued up to then are refused.
  `alter table users add column if not exists sessions_after bigint`,
  // Telegram numbers updates per bot; a hosted user may later bring their own bot.
  `alter table tg_seen add column if not exists bot_id bigint not null default 0`,
  // One row per paid call (a model call, a transcript), so the bill can be read by day and by user. cost is
  // in US dollars, null when the provider does not say. A deleted account's rows stay: the money was spent.
  `create table if not exists spend (
    id bigserial primary key,
    user_id bigint references users on delete set null,
    kind text not null,
    model text,
    tokens int,
    cost numeric(12, 6),
    at timestamptz not null default now()
  )`,
  `create index if not exists spend_at_idx on spend (at)`,
  // A user's own choice for videos with no subtitles: 'auto' watches them, 'ask' waits for a tap, empty follows SIFT_TRANSCRIBE.
  `alter table users add column if not exists transcribe text`,
  // Facts about the thing an item is (a repository's stars and license, for example), see lib/extras.ts.
  `alter table items add column if not exists extras jsonb not null default '[]'`,
];

// Second step, once the code that knows about users is live (it would break older code still running):
// no default user, so a query that forgets user_id fails loudly instead of filing into user 1; and keys that
// are unique per user, not across the whole database. Each statement is safe to run again.
// Not additive, by necessity.
const finish = [
  `alter table items alter column user_id drop default`,
  `alter table notes alter column user_id drop default`,
  `alter table settings alter column user_id drop default`,
  `do $$ begin
     if (select array_length(conkey, 1) from pg_constraint where conname = 'notes_pkey') = 1 then
       alter table notes drop constraint notes_pkey;
       alter table notes add constraint notes_pkey primary key (user_id, path);
     end if;
     if (select array_length(conkey, 1) from pg_constraint where conname = 'settings_pkey') = 1 then
       alter table settings drop constraint settings_pkey;
       alter table settings add constraint settings_pkey primary key (user_id, key);
     end if;
     if (select array_length(conkey, 1) from pg_constraint where conname = 'tg_seen_pkey') = 1 then
       alter table tg_seen drop constraint tg_seen_pkey;
       alter table tg_seen add constraint tg_seen_pkey primary key (bot_id, update_id);
     end if;
   end $$`,
  `drop index if exists settings_user_key_idx`,
];

// `npm run db:migrate -- --before-deploy` runs only the first step: use it when upgrading a live SiftLater,
// then run `npm run db:migrate` once the new code is deployed. A new install runs both at once.
const beforeDeploy = process.argv.includes('--before-deploy');
for (const s of [...statements, ...(beforeDeploy ? [] : finish)]) await sql.query(s);
console.log(`migrated: ${statements.length + (beforeDeploy ? 0 : finish.length)} statements ok${beforeDeploy ? ' (first step only)' : ''}`);
