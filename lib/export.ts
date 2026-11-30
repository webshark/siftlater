// The two downloads on the Settings page: everything in text as JSON, and a table as CSV (for a
// spreadsheet). Pictures are not exported. Pure text shaping only; the query is in lib/items.ts and the route in app/api/export.

import { localDate } from './when.ts';

/** One saved item as it is exported. No keys, share tokens, chat ids, vectors or image bytes. */
export type ExportItem = {
  id: number;
  url: string | null;
  kind: string;
  source: string | null;
  title: string | null;
  author: string | null;
  thumbnail: string | null;
  length: string | null;
  lang: string | null;
  topic: string | null;
  tags: string[];
  note: string | null;
  summary: string | null;
  takeaways: string[];
  relevance: string | null;
  related_notes: string[];
  score: number | null;
  /** The full text or transcript that was read. */
  content: string | null;
  status: string;
  kept: boolean;
  shared: boolean;
  /** A screenshot the owner sent; the picture itself is not in the export. */
  has_image: boolean;
  created_at: string;
  viewed_at: string | null;
  archived_at: string | null;
  snooze_until: string | null;
};

export type ExportFormat = 'json' | 'csv';
export const exportFormat = (v: string | null): ExportFormat | null => (v === 'json' || v === 'csv' ? v : null);

/** Where the item sits in the inbox, in one word. */
export function stateOf(i: Pick<ExportItem, 'archived_at' | 'snooze_until' | 'viewed_at'>, now = Date.now()): 'Archive' | 'Later' | 'Viewed' | 'New' {
  if (i.archived_at) return 'Archive';
  if (i.snooze_until && new Date(i.snooze_until).getTime() > now) return 'Later';
  return i.viewed_at ? 'Viewed' : 'New';
}

/**
 * One CSV cell. Titles and summaries come from web pages, and a spreadsheet runs a cell that starts with
 * = + - @ (or a tab or line break before one) as a formula (full-width forms too), so those get a leading apostrophe.
 */
export function csvCell(value: unknown): string {
  let s = value === null || value === undefined ? '' : String(value);
  if (/^[=+\-@\t\r\n＝＋－＠]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

// The day in the user's time zone, as the site shows it.
const day = (iso: string | null, tz: string) => (iso ? localDate(new Date(iso), tz) : '');

// The spreadsheet's columns, in order. The full text and takeaways stay in the JSON export.
const COLUMNS: [string, (i: ExportItem, tz: string) => unknown][] = [
  ['id', (i) => i.id],
  ['title', (i) => i.title],
  ['url', (i) => i.url],
  ['kind', (i) => i.kind],
  ['site', (i) => i.source],
  ['author', (i) => i.author],
  ['category', (i) => i.topic],
  ['tags', (i) => i.tags.join(', ')],
  ['language', (i) => i.lang],
  ['saved', (i, tz) => day(i.created_at, tz)],
  ['state', (i) => stateOf(i)],
  ['kept', (i) => (i.kept ? 'yes' : 'no')],
  ['summary', (i) => i.summary],
  ['my note', (i) => i.note],
];

// The mark at the start tells Excel the file is UTF-8, so Hebrew and other scripts open correctly.
export const csvHead = () => `﻿${COLUMNS.map(([name]) => csvCell(name)).join(',')}\r\n`;
export const csvLine = (i: ExportItem, tz: string) => `${COLUMNS.map(([, get]) => csvCell(get(i, tz))).join(',')}\r\n`;

// The JSON file is written piece by piece so it can be sent while it is being read from the database:
// jsonHead, then every item through jsonItem, then jsonTail. Together they are one valid JSON document.
export const jsonHead = (exportedAt: string) => `{"app":"SiftLater","exported_at":${JSON.stringify(exportedAt)},"items":[`;
export const jsonItem = (i: ExportItem, first: boolean) => `${first ? '' : ','}\n${JSON.stringify(i)}`;
export const jsonTail = (count: number) => `\n],"count":${count}}\n`;
