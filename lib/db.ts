import { neon, neonConfig, type NeonQueryFunction } from '@neondatabase/serverless';
// A Postgres that is not Neon (Docker) is reached through a Neon HTTP proxy at this address (docker-compose.yml).
if (process.env.DATABASE_HTTP_URL) neonConfig.fetchEndpoint = process.env.DATABASE_HTTP_URL;

let client: NeonQueryFunction<false, false> | null = null;

// Lazy so `next build` does not need DATABASE_URL.
// DATABASE_APP_URL, when set, is a role that can read and write rows but not change tables; the running app uses
// it, and migrations keep the owner (DATABASE_URL). See docs/configuration.md.
function get() {
  return (client ??= neon(process.env.DATABASE_APP_URL || process.env.DATABASE_URL!));
}

/** Tagged-template query: await sql`select ... where id = ${id}` */
// The database sleeps when idle and the first connection after that can fail outright.
// Retry once, only when the connection itself failed (so the statement never ran).
async function run(strings: TemplateStringsArray, values: unknown[]): Promise<Record<string, any>[]> {
  try {
    return (await get()(strings, ...values)) as Record<string, any>[];
  } catch (e) {
    if (!/Error connecting to database|fetch failed/i.test(String((e as Error)?.message))) throw e;
    await new Promise((r) => setTimeout(r, 400));
    return (await get()(strings, ...values)) as Record<string, any>[];
  }
}

export const sql = Object.assign(
  (strings: TemplateStringsArray, ...values: unknown[]) => run(strings, values),
  // For trusted, hard-coded SQL fragments only (column lists). Never pass user input.
  { unsafe: (raw: string) => get().unsafe(raw) },
);

/** One of a user's own stored values (their work profile, when their last digest went out). */
export async function getSetting(userId: number, key: string): Promise<string | null> {
  const rows = await sql`select value from settings where user_id = ${userId} and key = ${key}`;
  return rows[0]?.value ?? null;
}

export async function setSetting(userId: number, key: string, value: string) {
  await sql`insert into settings (user_id, key, value) values (${userId}, ${key}, ${value})
            on conflict (user_id, key) do update set value = excluded.value`;
}

export type MutationReceipt = { instance: string; chat: string; key: string };

/** Commit the receipt and one item change together. A duplicate cannot repeat an old decision or note. */
export function itemMutation(uid: number, receipt?: MutationReceipt) {
  if (!receipt) return sql;
  return async (strings: TemplateStringsArray, ...values: unknown[]) => {
    const db = get();
    try {
      const [, rows] = await db.transaction([
        db`insert into wa_receipts(user_id,instance,chat,action_key) values(${uid},${receipt.instance},${receipt.chat},${receipt.key})`,
        db(strings, ...values),
      ]);
      return rows;
    } catch (error) {
      if ((error as { constraint?: string }).constraint === 'wa_receipts_pkey') return [];
      throw error;
    }
  };
}

/** Serialize inserts for one owner's canonical link. Take the lock in a separate statement so
 * the insert sees the previous transaction's commit, even when the requests arrived together. */
export function linkInsert(uid: number, url: string) {
  return async (strings: TemplateStringsArray, ...values: unknown[]) => {
    const db = get();
    const [, rows] = await db.transaction([
      db`select pg_advisory_xact_lock(hashtextextended(${url}, ${uid}::bigint))`,
      db(strings, ...values),
    ], { isolationLevel: 'ReadCommitted' });
    return rows;
  };
}
