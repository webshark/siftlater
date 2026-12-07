// Loads a folder of Markdown notes (Obsidian, Logseq, or any plain folder) so SiftLater can say how each saved item
// connects to your work.
//   npm run import-notes -- "/path/to/your/vault/Career"
// Replaces any notes loaded before. The work profile is rebuilt the next time something is saved.
// The notes are user 1's (the owner of a self-hosted SiftLater); SIFT_USER_ID=<id> loads them for another user.
import { readdir, readFile } from 'node:fs/promises';
import { join, relative, basename } from 'node:path';
import { neon, neonConfig } from '@neondatabase/serverless';
// A Postgres that is not Neon (Docker) is reached through a Neon HTTP proxy at this address (docker-compose.yml).
if (process.env.DATABASE_HTTP_URL) neonConfig.fetchEndpoint = process.env.DATABASE_HTTP_URL;

const root = process.argv[2];
if (!root) {
  console.error('Give the folder with your notes:  npm run import-notes -- "/path/to/vault/folder"');
  process.exit(1);
}
if (!process.env.DATABASE_URL) {
  console.error('DATABASE_URL is missing. Run this from the sift folder so .env.local is found.');
  process.exit(1);
}

async function* markdownFiles(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue; // .obsidian, .trash, .git
    const path = join(dir, entry.name);
    if (entry.isDirectory()) yield* markdownFiles(path);
    else if (entry.isFile() && entry.name.toLowerCase().endsWith('.md')) yield path; // not links, which can point anywhere
  }
}

const notes = [];
for await (const path of markdownFiles(root)) {
  const body = (await readFile(path, 'utf8')).trim();
  if (body.length < 40) continue; // empty stubs
  notes.push({ path: relative(root, path), title: basename(path, '.md'), body: body.slice(0, 100_000) });
}
if (!notes.length) {
  console.error(`No markdown notes found in ${root}`);
  process.exit(1);
}

const user = Number(process.env.SIFT_USER_ID || 1);
if (!Number.isSafeInteger(user) || user <= 0) {
  console.error('SIFT_USER_ID must be a user id (a whole number).');
  process.exit(1);
}
const sql = neon(process.env.DATABASE_URL);
await sql.transaction([
  sql`delete from notes where user_id = ${user}`,
  ...notes.map((n) => sql`insert into notes (user_id, path, title, body) values (${user}, ${n.path}, ${n.title}, ${n.body})`),
  sql`delete from settings where user_id = ${user} and key = 'career_profile'`,
]);
console.log(`Loaded ${notes.length} notes. Save something new in SiftLater to see the "connects to your work" block fill in.`);
