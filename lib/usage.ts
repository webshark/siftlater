// What paid calls cost: every model call and transcript adds one row to `spend`, so the bill can be read by day.
import { AsyncLocalStorage } from 'node:async_hooks';
import { sql } from './db.ts';

// Whose work is running, so a call deep inside a save is charged to its user without passing the id down.
const payer = new AsyncLocalStorage<number>();

/** Runs `fn` with the paid calls it makes charged to user `uid`. */
export const forUser = <T>(uid: number, fn: () => Promise<T>): Promise<T> => payer.run(uid, fn);

/** A dollar amount a provider reported (a number, or a string like "0.00012"), or null when it gave none. */
export function dollars(v: unknown): number | null {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) && n >= 0 ? n : null;
}

/** The cost the Vercel AI Gateway reports in a call's provider metadata. Other providers report none. */
export const gatewayCost = (meta: unknown) => dollars((meta as { gateway?: { cost?: unknown } } | undefined)?.gateway?.cost);

/**
 * Records one paid call. Only numbers and the model name are kept, never the content or the provider's metadata.
 * Never throws: a bill that could not be written must not fail a save.
 */
export async function spent(kind: string, cost: number | null, model?: string | null, tokens?: number | null): Promise<void> {
  try {
    await sql`insert into spend (user_id, kind, model, tokens, cost)
              values (${payer.getStore() ?? null}, ${kind}, ${model ?? null}, ${Number.isFinite(tokens) ? tokens : null}, ${cost})`;
  } catch (e) {
    console.error('spend not recorded:', (e as Error)?.message);
  }
}
