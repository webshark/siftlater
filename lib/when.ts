// Dates for "Later", in the user's time zone (their own, else SIFT_TIMEZONE). Every function takes the zone
// as its last argument; leave it out for the deployment's default. Reminders go out with the morning run at
// 09:00 local time, so a snooze ends at 06:00 local time on the chosen day and is picked up that morning.
import { en, type Strings } from './i18n/en.ts';

const DEFAULT_ZONE = 'UTC';

const known = (zone: string | null | undefined): string | null => {
  const z = (zone ?? '').replace(/^["']|["']$/g, '').trim();
  if (!z) return null;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: z });
    return z;
  } catch {
    return null;
  }
};

/**
 * The user's zone when they set one, else the configured one, else the default. A zone the runtime does not
 * know (a typo, stray quotes) counts as not set.
 */
export const timeZone = (preferred?: string | null): string => known(preferred) ?? known(process.env.SIFT_TIMEZONE) ?? DEFAULT_ZONE;

const WAKE_HOUR = 6;

/** Today's calendar date in the owner's time zone, as YYYY-MM-DD. */
export const localDate = (now: Date, tz = timeZone()) => new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(now);

/** 0 = Sunday ... 6 = Saturday, in the owner's time zone. */
export const localWeekday = (now: Date, tz = timeZone()) => new Date(`${localDate(now, tz)}T12:00:00Z`).getUTCDay();

/** 0 ... 23, the hour on the clock in that time zone. */
export const localHour = (now: Date, tz = timeZone()) =>
  Number(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', hour: 'numeric' }).format(now));

/** How far the time zone is ahead of UTC at that moment, in milliseconds (negative when behind). */
function offsetAt(at: Date, tz: string): number {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' })
      .formatToParts(at)
      .map((p) => [p.type, Number(p.value)]),
  );
  return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second) - Math.floor(at.getTime() / 1000) * 1000;
}

/** 06:00 local time on a calendar date (YYYY-MM-DD), as a moment in time. */
function wakeTime(date: string, tz: string): Date {
  const asIfUtc = new Date(`${date}T${String(WAKE_HOUR).padStart(2, '0')}:00:00Z`);
  // The offset is taken at the target time itself, so the answer stays right across daylight-saving changes.
  return new Date(asIfUtc.getTime() - offsetAt(new Date(asIfUtc.getTime() - offsetAt(asIfUtc, tz)), tz));
}

function morningIn(days: number, now: Date, tz: string): Date {
  const d = new Date(`${localDate(now, tz)}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return wakeTime(d.toISOString().slice(0, 10), tz);
}

export type LaterChoice = 'tomorrow' | 'saturday' | 'week';

export const LATER_LABEL: Record<LaterChoice, string> = { tomorrow: 'Tomorrow', saturday: 'Saturday', week: 'Next week' };

export function laterDate(choice: LaterChoice, now = new Date(), tz = timeZone()): Date {
  if (choice === 'tomorrow') return morningIn(1, now, tz);
  if (choice === 'week') return morningIn(7, now, tz);
  return morningIn((6 - localWeekday(now, tz) + 7) % 7 || 7, now, tz);
}

/** A date picked on the site (YYYY-MM-DD), as a snooze end. Null unless it is from tomorrow to a year ahead. */
export function dateFromInput(value: string, now = new Date(), tz = timeZone()): Date | null {
  const day = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T00:00:00Z`) : null;
  // The round trip rejects dates that do not exist, such as 30 February.
  if (!day || Number.isNaN(day.getTime()) || day.toISOString().slice(0, 10) !== value) return null;
  const d = wakeTime(value, tz);
  if (d < morningIn(1, now, tz) || d > morningIn(366, now, tz)) return null;
  return d;
}

/** "Sat 5 Dec", for showing when a snooze ends. */
export const shortDate = (iso: string, tz = timeZone(), locale = 'en-GB') =>
  new Date(iso).toLocaleDateString(locale, { timeZone: tz, weekday: 'short', day: 'numeric', month: 'short' });

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** A date as written ("2027-06-18" or "2027-06-18T19:30+01:00") in parts, keeping the source's own local time. */
export function dateParts(value: string): { day: number; month: string; year: string; time: string | null } | null {
  const m = value.match(/^(\d{4})-(\d\d)-(\d\d)(?:T(\d\d:\d\d))?/);
  if (!m || !MONTHS[Number(m[2]) - 1]) return null;
  return { day: Number(m[3]), month: MONTHS[Number(m[2]) - 1], year: m[1], time: m[4] ?? null };
}
/** "18 Jun 2027", or the value unchanged when it is not a date. */
export const dayText = (value: string) => {
  const p = dateParts(value);
  return p ? `${p.day} ${p.month} ${p.year}` : value;
};

/**
 * How far a day is from today, in words, with all dates as "YYYY-MM-DD" on the reader's own calendar. `end` is the
 * last day of something that lasts several days. Pages render it
 * in the browser (`<Countdown>`): the item page is cached for a day, so a server-made "in 3 days" would go stale.
 */
export function countdown(day: string, today: string, past: string, end?: string | null, t: Strings['time'] = en.time): { text: string; days: number } {
  const days = Math.round((Date.parse(day + 'T00:00:00Z') - Date.parse(today + 'T00:00:00Z')) / 86_400_000);
  // Something that has started but not ended (a festival, a long exhibition) is on now, not past.
  if (days < 0 && end && end >= today) return { text: t.onNow, days: 0 };
  const text =
    days < 0 ? past
    : days === 0 ? t.today
    : days === 1 ? t.tomorrow
    : days < 14 ? t.inDays(days)
    : days < 60 ? t.inWeeks(Math.round(days / 7))
    : days < 730 ? t.inMonths(Math.round(days / 30.4))
    : t.inYears(Math.round(days / 365));
  return { text, days };
}
