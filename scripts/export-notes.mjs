// Writes every kept item as a Markdown note into a folder (an Obsidian vault, Logseq, or any notes folder):
//   npm run export-notes -- "/path/to/vault/SiftLater"
// Run it again any time: each item keeps its file (matched by the sift_id in the note's header), the part
// SiftLater wrote is refreshed, and anything you add below the marker line at the bottom is left alone.
// Nothing is ever deleted from the folder, also not when an item is un-kept or removed from SiftLater.
// Exports user 1's items (the owner of a self-hosted SiftLater); SIFT_USER_ID=<id> exports another user's.
import { mkdirSync, readdirSync, readFileSync, writeFileSync, renameSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { neon, neonConfig } from '@neondatabase/serverless';
// A Postgres that is not Neon (Docker) is reached through a Neon HTTP proxy at this address (docker-compose.yml).
if (process.env.DATABASE_HTTP_URL) neonConfig.fetchEndpoint = process.env.DATABASE_HTTP_URL;

const folder = process.argv[2];
if (!folder) {
  console.error('Usage: npm run export-notes -- "/path/to/vault/SiftLater"');
  process.exit(1);
}

// ponytail: still says "Sift". Notes already exported carry this exact line, and changing it would stop the
// script finding it and overwrite what the owner wrote below it. Rename only together with a one-off pass over old notes.
const MARKER = '<!-- Sift rewrites everything above this line. Your own notes below it are kept. -->';
const KIND = { video: 'Video', short: 'Short video', article: 'Article', post: 'Post', repo: 'Repo', image: 'Screenshot' };

const user = Number(process.env.SIFT_USER_ID || 1);
if (!Number.isSafeInteger(user) || user <= 0) {
  console.error('SIFT_USER_ID must be a user id (a whole number).');
  process.exit(1);
}
const sql = neon(process.env.DATABASE_URL);
const site = (process.env.SITE_URL || '').replace(/\/$/, '');
const items = await sql`
  select id, url, kind, source, title, author, note, summary, takeaways, relevance, related_notes, topic, tags, lang,
         to_char(created_at, 'YYYY-MM-DD') as saved
  from items where user_id = ${user} and kept and status = 'ready' order by id`;

mkdirSync(folder, { recursive: true });

// Which file already belongs to which item.
const fileOf = new Map();
for (const name of readdirSync(folder).filter((f) => f.endsWith('.md'))) {
  const id = readFileSync(join(folder, name), 'utf8').slice(0, 400).match(/^sift_id: (\d+)$/m)?.[1];
  if (id) fileOf.set(Number(id), name);
}

/** A title as a file name: no characters Obsidian or the file system refuse, and short enough in bytes (Hebrew and CJK letters take several). */
function fileName(title) {
  let name = title.replace(/[\\/:*?"<>|#^[\]]/g, ' ').replace(/\s+/g, ' ').trim();
  while (Buffer.byteLength(name) > 180) name = name.slice(0, -1);
  return name.trim() || 'Untitled';
}
const yaml = (v) => JSON.stringify(v); // a JSON string or list is valid YAML

/**
 * Text written by the AI model goes into the vault as plain prose. Summaries are made from web pages, so a
 * hostile page could try to smuggle in a code block that a notes-app plugin (such as Obsidian's) would run, an HTML tag, a
 * remote image or a link to another app (obsidian://...). Backticks, tilde fences, angle brackets and brackets are taken out of play (backslashes first, so a planted one cannot undo an escape).
 * The owner's own note keeps its links and [[wikilinks]]; only code, tags and images are taken out of it.
 */
const plain = (text) => String(text).replace(/\\/g, '\\\\').replace(/`/g, "'").replace(/~~~/g, '~\\~~').replace(/</g, '&lt;').replace(/\[/g, '\\[')
    .replace(/\b(?!https?:)([a-z][\w+.-]*):\/\//gi, '$1:/\\/');

function note(i) {
  const title = (i.title || 'Untitled').replace(/\s+/g, ' ').trim();
  const links = [i.url && `[Open original](<${i.url}>)`, site && `[Open in SiftLater](<${site}/item/${i.id}>)`].filter(Boolean).join(' · ');
  return [
    '---',
    `sift_id: ${i.id}`,
    i.url && `source: ${yaml(i.url)}`,
    `saved: ${i.saved}`,
    `kind: ${yaml(KIND[i.kind] ?? i.kind)}`,
    i.source && `site: ${yaml(i.source)}`,
    i.author && `author: ${yaml(i.author)}`,
    i.topic && `category: ${yaml(i.topic)}`,
    i.tags?.length && `tags: ${yaml(i.tags.map((t) => String(t).replace(/\s+/g, '-')))}`,
    i.lang && `lang: ${yaml(i.lang)}`,
    '---',
    '',
    `# ${plain(title)}`,
    '',
    links,
    i.summary && `\n## Summary\n\n${plain(i.summary)}`,
    i.takeaways?.length && `\n## Takeaways\n\n${i.takeaways.map((t) => `- ${plain(t)}`).join('\n')}`,
    i.relevance && `\n## How this connects to my work\n\n${plain(i.relevance)}`,
    // Links to the notes SiftLater matched it with, so the note is connected inside the vault.
    i.related_notes?.length && `\nRelated: ${i.related_notes.map((n) => `[[${String(n).replace(/[\[\]|#^]/g, ' ').trim()}]]`).join(', ')}`,
    i.note && `\n## My note when saving\n\n${String(i.note).replace(/`/g, "'").replace(/</g, '&lt;').replace(/!\[/g, '!\\[')}`,
    '',
    MARKER,
  ]
    .filter((line) => line !== null && line !== undefined && line !== false && line !== 0)
    .join('\n');
}

/** The part of an existing note that is the owner's own: everything after the last marker line. */
function yours(old) {
  if (!old) return '\n';
  const lines = old.split('\n');
  const at = lines.lastIndexOf(MARKER);
  if (at >= 0) return `\n${lines.slice(at + 1).join('\n')}`;
  // The marker was edited or removed. Nothing is thrown away: the whole earlier note is kept below the new one.
  return `\n\n## Earlier version of this note\n\n(Kept in full because the marker line above was missing.)\n\n${old}`;
}

let created = 0;
let updated = 0;
for (const i of items) {
  let name = fileOf.get(Number(i.id));
  if (name) updated++;
  else {
    // Never write over a file that is not this item's own: add a number until the name is free.
    const base = fileName(i.title || 'Untitled');
    name = `${base}.md`;
    for (let n = 2; existsSync(join(folder, name)); n++) name = `${base} (${n}).md`;
    created++;
  }
  const path = join(folder, name);
  const old = existsSync(path) ? readFileSync(path, 'utf8') : '';
  // Written beside the note and then swapped in, so a crash cannot leave half a note.
  writeFileSync(`${path}.tmp`, note(i) + yours(old));
  renameSync(`${path}.tmp`, path);
}

console.log(`${items.length} kept ${items.length === 1 ? 'item' : 'items'}: ${created} new, ${updated} refreshed, in ${folder}`);
