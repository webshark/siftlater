// npm run test:db — runs lib/*.dbtest.ts against a separate database ("sift_test") on the same server,
// so the rules that live in SQL (expiry, snooze, picks) are tested without touching real data.
import { spawnSync } from 'node:child_process';
import { neon, neonConfig } from '@neondatabase/serverless';
// A Postgres that is not Neon (Docker) is reached through a Neon HTTP proxy at this address (docker-compose.yml).
if (process.env.DATABASE_HTTP_URL) neonConfig.fetchEndpoint = process.env.DATABASE_HTTP_URL;

const main = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
if (!main) throw new Error('DATABASE_URL is not set');
const sql = neon(main);
if (!(await sql`select 1 from pg_database where datname = 'sift_test'`).length) await sql.query('create database sift_test');

const url = new URL(main);
url.pathname = '/sift_test';
// DATABASE_APP_URL too: the app prefers it, and it points at the real database.
const env = { ...process.env, DATABASE_URL: url.href, DATABASE_URL_UNPOOLED: url.href, DATABASE_APP_URL: url.href, SIFT_TEST_DB: '1' };
const run = (args) => spawnSync(process.execPath, args, { env, stdio: 'inherit' }).status ?? 1;

// Same schema as the real database, then the tests one file at a time (they share tables).
process.exit(run(['scripts/migrate.mjs']) || run(['--test', '--test-concurrency=1', '--experimental-strip-types', ...process.argv.slice(2), 'lib/sift.dbtest.ts']));
