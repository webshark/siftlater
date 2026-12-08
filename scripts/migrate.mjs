// Creates or updates the schema. Safe to run repeatedly: npm run db:migrate
import { neon, neonConfig } from '@neondatabase/serverless';
// A Postgres that is not Neon (Docker) is reached through a Neon HTTP proxy at this address (docker-compose.yml).
if (process.env.DATABASE_HTTP_URL) neonConfig.fetchEndpoint = process.env.DATABASE_HTTP_URL;

// `--on-build` is how a Vercel build runs this (vercel.ts), for a SiftLater set up with the Deploy button and no
// clone to run commands from. It does nothing unless SIFT_MIGRATE_ON_BUILD is on, and only for production: a
// preview build of a branch must never change the tables production is using.
const onBuild = process.argv.includes('--on-build');
if (onBuild && !(process.env.SIFT_MIGRATE_ON_BUILD === 'on' && process.env.VERCEL_ENV === 'production')) process.exit(0);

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
  `alter table users add column if not exists wa_chat_id text unique`,
  `alter table users add column if not exists wa_instance text`,
  `alter table users add column if not exists wa_link_code text unique`,
  `create table if not exists wa_challenges (
    instance text not null, chat text not null, nonce text not null, user_id bigint not null references users on delete cascade,
    code_hash text not null, message_id text, expires_at timestamptz not null, primary key(instance, chat))`,
  `alter table users add column if not exists wa_request_at timestamptz`,
  `alter table wa_challenges add column if not exists requested_at timestamptz`,
  `create table if not exists wa_sent (
    instance text not null, chat text not null, message_id text not null, user_id bigint not null references users on delete cascade,
    kind text not null, item_id bigint, revision timestamptz, actions text[] not null, primary key(instance, chat, message_id))`,
  `alter table wa_sent add column if not exists nonce text`,
  `alter table wa_sent add column if not exists created_at timestamptz not null default now()`,
  `alter table wa_sent add column if not exists next_check timestamptz`,
  `create index if not exists wa_sent_pending_idx on wa_sent(instance,next_check) where next_check is not null`,
  `create table if not exists wa_receipts (
    user_id bigint not null references users on delete cascade, instance text not null, chat text not null,
    action_key text not null, primary key(user_id,instance,chat,action_key))`,
  `create table if not exists wa_seen (
    instance text not null, event_id text not null, user_id bigint not null references users on delete cascade,
    payload jsonb, lease_until timestamptz, lease_id text, received_at timestamptz not null default now(),
    primary key(instance, event_id))`,
  `create table if not exists wa_effects (
    instance text not null, event_id text not null, effect text not null, finished boolean not null default false,
    primary key(instance,event_id,effect), foreign key(instance,event_id) references wa_seen on delete cascade)`,
  `create table if not exists wa_schedule (
    nonce text primary key, instance text not null, chat text not null, user_id bigint not null references users on delete cascade,
    slot text not null, kind text not null, item_ids bigint[] not null, body text, started_at timestamptz,
    message_id text, applied_at timestamptz, created_at timestamptz not null default now(),
    unique(user_id,slot), unique(instance,chat,message_id))`,
  `alter table wa_schedule add column if not exists checked_at timestamptz`,
  `create index if not exists wa_schedule_pending on wa_schedule(instance,created_at) where body is not null`,
  `create table if not exists wa_delivery (
    instance text not null, chat text not null, message_id text not null, user_id bigint not null references users on delete cascade,
    delivered_at timestamptz not null, primary key(instance,chat,message_id))`,
  `create table if not exists wa_instance_state (
    instance text primary key, state text not null, changed_at bigint not null, alert_pending boolean not null default false,
    alerted boolean not null default false)`,
  // Facts about the thing an item is (a repository's stars and license, for example), see lib/extras.ts.
  `alter table items add column if not exists extras jsonb not null default '[]'`,
  // One pending WhatsApp connection request per account and number, so one account cannot hold a number
  // against another. The older key (one request per number) is dropped in the second step.
  `create unique index if not exists wa_challenges_user_idx on wa_challenges(instance, chat, user_id)`,
  // How many connection requests an account made on its latest day of asking, for the daily limit.
  `alter table users add column if not exists wa_request_day date`,
  `alter table users add column if not exists wa_request_count int not null default 0`,
  // How many times an inbound WhatsApp event was started. One that never finishes is given up on.
  `alter table wa_seen add column if not exists attempts int not null default 0`,
  `create table if not exists mcp_connections (
    id bigserial primary key, user_id bigint not null references users on delete cascade, client_id text not null,
    label text not null, audience text not null, redirect_uri text not null, challenge text not null,
    code_hash text unique, access_hash text unique, access_until timestamptz, refresh_hash text,
    created_at timestamptz not null default now(), expires_at timestamptz not null default now()+interval '5 minutes')`,
  `create index if not exists mcp_connections_user on mcp_connections(user_id)`,
  // The language of the site's interface for this user ('en', 'he'), empty for SIFT_LANGUAGE.
  `alter table users add column if not exists language text`,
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
  // Code from before wa_challenges_user_idx still writes through this key, so it goes last.
  `alter table wa_challenges drop constraint if exists wa_challenges_pkey`,
];

// `npm run db:migrate -- --before-deploy` runs only the first step: use it when upgrading a live SiftLater,
// then run `npm run db:migrate` once the new code is deployed. A new install runs both at once.
// A build of an existing SiftLater also runs only the first step, because the older code is still serving.
// ponytail: so a second step is never run by a build. When a release has one, run `npm run db:migrate` from a
// clone after deploying it. Recording which release is live would let the next build do it.
const existing = onBuild && (await sql.query(`select to_regclass('public.items') as t`))[0].t !== null;
const beforeDeploy = existing || process.argv.includes('--before-deploy');
for (const s of [...statements, ...(beforeDeploy ? [] : finish)]) await sql.query(s);
console.log(`migrated: ${statements.length + (beforeDeploy ? 0 : finish.length)} statements ok${beforeDeploy ? ' (first step only)' : ''}`);
