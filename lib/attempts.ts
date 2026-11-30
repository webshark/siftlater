// Sign-in attempts per address, so repeated guessing can be refused for a while.
import { sql } from './db.ts';

// ponytail: counted per address. Guessing spread over many addresses is not limited here; the password's
// length is what stops that. Add a global cap if the password is ever made short.
export const MAX_ATTEMPTS = 5;
export const LOCK_MINUTES = 15;

/**
 * Records one sign-in attempt. Called BEFORE the password is looked at, so a burst of guesses sent at the
 * same moment are all on record by the time any of them is judged.
 */
export async function recordAttempt(ip: string): Promise<void> {
  await sql`insert into login_attempts (ip) values (${ip})`;
  await sql`delete from login_attempts where at < now() - interval '1 day'`; // keep the table tiny
}

/** True once an address has made more than MAX_ATTEMPTS attempts in the last LOCK_MINUTES (this one included). */
export async function tooManyAttempts(ip: string): Promise<boolean> {
  const [r] = await sql`select count(*)::int as n from login_attempts where ip = ${ip} and at > now() - make_interval(mins => ${LOCK_MINUTES})`;
  return r.n > MAX_ATTEMPTS;
}

/** A correct password clears the address's record. */
export const forgetAttempts = (ip: string) => sql`delete from login_attempts where ip = ${ip}`;
