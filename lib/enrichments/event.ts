import { createHash } from 'node:crypto';
import { plain, type Extra, type FactRow } from '../extras.ts';
import { webLink } from './catalog.ts';
import { localDate } from '../when.ts';

export type EventExtra = {
  type: 'event';
  name: string;
  start: string;
  end: string | null;
  venue: string | null;
  tickets: string | null;
  checkedAt: string;
};

// Keep a floating local time floating. A date without a time is an all-day event.
function eventDate(raw: unknown): string | null {
  if (
    typeof raw !== 'string' ||
    !/^\d{4}-\d\d-\d\d(?:T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)?)?$/.test(
      raw,
    )
  )
    return null;
  const day = new Date(raw.slice(0, 10) + 'T00:00:00Z');
  return Number.isFinite(day.getTime()) && day.toISOString().startsWith(raw.slice(0, 10)) ? raw : null;
}

export function eventFromLd(objects: any[], page: URL, now = new Date()): EventExtra | null {
  const events = objects
    .flatMap((o) => [o, ...[o?.mainEntity].flat()])
    .filter((o) =>
      [o?.['@type']].flat().some((t) => typeof t === 'string' && /^(?:https?:\/\/schema\.org\/)?[A-Za-z]*Event$/.test(t)),
    );
  if (events.length !== 1) return null;
  const e = events[0],
    name = plain(e.name, 200),
    start = eventDate(e.startDate);
  if (!name || !start || /EventCancelled|EventPostponed/.test(String(e.eventStatus))) return null;
  const place = [e.location].flat().find(Boolean);
  const venue = plain(typeof place === 'string' ? place : place?.name, 200);
  const tickets =
    [e.offers]
      .flat()
      .map((o) => webLink(o?.url, page.href))
      .find(Boolean) ?? null;
  const end = eventDate(e.endDate);
  const sameKind = end && (end.length === 10) === (start.length === 10) && zoned(end) === zoned(start);
  const validEnd =
    sameKind && (zoned(start) ? Date.parse(end) > Date.parse(start) : end.length === 10 ? end >= start : end > start);
  return { type: 'event', name, start, end: validEnd ? end : null, venue, tickets, checkedAt: now.toISOString() };
}

export const eventOf = (extras: Extra[] | null | undefined) =>
  (extras ?? []).find((e): e is EventExtra => e?.type === 'event' && !!eventDate(e.start));

export function eventRows(e: EventExtra): FactRow[] {
  const rows: FactRow[] = [
    { label: 'Event', value: e.name },
    { label: 'Starts', value: e.start.replace('T', ' ') },
  ];
  if (e.end) rows.push({ label: 'Ends', value: e.end.replace('T', ' ') });
  if (e.venue) rows.push({ label: 'Venue', value: e.venue });
  if (e.tickets && webLink(e.tickets)) rows.push({ label: 'Tickets', value: 'Ticket information', href: e.tickets });
  return rows;
}

function shiftDay(day: string, days: number): string {
  const date = new Date(day + 'T12:00:00Z');
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}
const zoned = (v: string) => /(?:Z|[+-]\d\d:\d\d)$/.test(v);
export function eventReminder(e: EventExtra, tz: string): string {
  return shiftDay(zoned(e.start) ? localDate(new Date(e.start), tz) : e.start.slice(0, 10), -7);
}

function calendarDate(value: string): string {
  if (value.length === 10) return ';VALUE=DATE:' + value.replaceAll('-', '');
  const time = zoned(value) ? new Date(value).toISOString().slice(0, 19) + 'Z' : value.slice(0, 19).padEnd(19, ':00');
  return ':' + time.replace(/[-:]/g, '');
}

const escapeText = (s: string) =>
  s
    .replaceAll('\\', '\\\\')
    .replace(/\r\n|[\r\n]/g, '\\n')
    .replaceAll(',', '\\,')
    .replaceAll(';', '\\;');

// RFC 5545 lines fold at 75 octets, without splitting a UTF-8 character.
function fold(line: string): string {
  let output = '',
    width = 0;
  for (const ch of line) {
    const size = Buffer.byteLength(ch);
    if (width + size > 75) {
      output += '\r\n ';
      width = 1;
    }
    output += ch;
    width += size;
  }
  return output;
}
export function eventCalendar(e: EventExtra): string {
  const fields = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//SiftLater//Events//EN',
    'BEGIN:VEVENT',
    'UID:' +
      createHash('sha256')
        .update(JSON.stringify([e.name, e.start, e.venue]))
        .digest('hex') +
      '@siftlater',
    'DTSTAMP' + calendarDate(e.checkedAt),
    'DTSTART' + calendarDate(e.start),
    'SUMMARY:' + escapeText(e.name),
  ];
  if (e.end) fields.push('DTEND' + calendarDate(e.end.length === 10 ? shiftDay(e.end, 1) : e.end));
  if (e.venue) fields.push('LOCATION:' + escapeText(e.venue));
  return [...fields, 'END:VEVENT', 'END:VCALENDAR'].map(fold).join('\r\n') + '\r\n';
}
