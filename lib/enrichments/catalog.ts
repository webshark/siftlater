// All lookup URLs here use fixed API hosts. Only a catalog identifier or a tool name from public content is sent.
import { compact, plain, type Extra, type FactRow } from '../extras.ts';

export type ModelExtra = {
  type: 'model';
  name: string;
  downloads: number | null;
  license: string | null;
  parameters: number | null;
  checkedAt: string;
};
export type BookExtra = {
  type: 'book';
  name: string;
  authors: string[];
  year: string | null;
  pages: number | null;
  coverId: number | null;
  checkedAt: string;
};
export type ToolExtra = {
  type: 'tool';
  name: string;
  repository: string;
  description: string | null;
  homepage: string | null;
  checkedAt: string;
};
export type CatalogExtra = ModelExtra | BookExtra | ToolExtra;
export type ReadJson = (url: string) => Promise<any>;

const integer = (value: unknown) => (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null);
const namePart = /^[a-z0-9][a-z0-9._-]{0,95}$/i;
const repoName = /^[a-z0-9][a-z0-9-]{0,38}\/[a-z0-9][a-z0-9._-]{0,99}$/i;
export function webLink(value: unknown, base?: string): string | null {
  if (typeof value !== 'string' || !value.trim() || value.length > 2000) return null;
  try {
    const url = new URL(value, base);
    return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

export async function catalogFromLink(url: URL, read: ReadJson, now = new Date()): Promise<ModelExtra | BookExtra | null> {
  const parts = url.pathname.split('/').filter(Boolean);
  const [section, id] = parts;
  const checkedAt = now.toISOString();
  if (url.hostname === 'huggingface.co') {
    if (
      !parts.length ||
      parts.length > 2 ||
      !parts.every((p) => namePart.test(p)) ||
      ['datasets', 'spaces', 'docs', 'models', 'collections', 'organizations', 'settings', 'papers', 'blog', 'api'].includes(
        section,
      )
    )
      return null;
    const modelId = parts.join('/');
    const data = await read('https://huggingface.co/api/models/' + modelId);
    // The service also resolves some single-name models to their canonical owner/name.
    if (typeof data?.id !== 'string' || (!repoName.test(data.id) && !namePart.test(data.id))) return null;
    if ((parts.length === 2 ? data.id : data.id.split('/').pop()).toLowerCase() !== modelId.toLowerCase()) return null;
    return {
      type: 'model',
      name: data.id,
      downloads: integer(data.downloads),
      license: plain(data.cardData?.license, 80),
      parameters: integer(data.safetensors?.total),
      checkedAt,
    };
  }
  if (!['openlibrary.org', 'www.openlibrary.org'].includes(url.hostname) || !id) return null;
  if (section === 'works' && /^OL\d{1,12}W$/.test(id)) {
    const work = await read('https://openlibrary.org/works/' + id + '.json');
    const name = plain(work?.title, 240);
    if (!name || work.key !== '/works/' + id) return null;
    const authors = await Promise.all(
      (Array.isArray(work.authors) ? work.authors.slice(0, 4) : []).map(async (entry: any) => {
        const key = entry?.author?.key;
        if (typeof key !== 'string' || !/^\/authors\/OL\d{1,12}A$/.test(key)) return null;
        const author = await read('https://openlibrary.org' + key + '.json').catch(() => null);
        return plain(author?.name, 120);
      }),
    );
    return {
      type: 'book',
      name,
      authors: authors.filter((a): a is string => !!a),
      pages: null,
      year: yearOf(work.first_publish_date),
      coverId: Array.isArray(work.covers) ? integer(work.covers.find((c: unknown) => (integer(c) ?? 0) > 0)) : null,
      checkedAt,
    };
  }
  let key: string;
  if (section === 'books' && /^OL\d{1,12}M$/.test(id)) key = 'OLID:' + id;
  else if (section === 'isbn' && /^(?:\d{9}[\dX]|\d{13})$/i.test(id.replaceAll('-', '')))
    key = 'ISBN:' + id.replaceAll('-', '');
  else return null;
  const book = (
    await read('https://openlibrary.org/api/books?' + new URLSearchParams({ bibkeys: key, format: 'json', jscmd: 'data' }))
  )?.[key];
  const name = plain(book?.title, 240);
  if (!name) return null;
  const cover =
    typeof book.cover?.medium === 'string' &&
    book.cover.medium.match(/^https?:\/\/covers\.openlibrary.org\/b\/id\/(\d{1,12})-M\.jpg$/i);
  return {
    type: 'book',
    name,
    authors: (Array.isArray(book.authors) ? book.authors : [])
      .slice(0, 8)
      .map((a: any) => plain(a?.name, 120))
      .filter(Boolean),
    pages: integer(book.number_of_pages),
    year: yearOf(book.publish_date),
    coverId: cover ? Number(cover[1]) : null,
    checkedAt,
  };
}
function yearOf(value: unknown): string | null {
  return plain(value, 100)?.match(/\b\d{4}\b/)?.[0] ?? null;
}
export const coverUrl = (book: BookExtra) =>
  book.coverId && integer(book.coverId) ? 'https://covers.openlibrary.org/b/id/' + book.coverId + '-M.jpg' : null;

export async function verifiedTools(
  names: string[],
  content: string,
  read: ReadJson,
  previous: Extra[] = [],
): Promise<ToolExtra[]> {
  const source = content.toLowerCase();
  const candidates = [...new Set(names.map((name) => name.trim().toLowerCase()))]
    .filter(
      (name) =>
        /^[a-z0-9][a-z0-9 ._-]{1,59}$/.test(name) &&
        new RegExp('(?:^|[^a-z0-9])' + name.replaceAll('.', '\\.') + '(?:$|[^a-z0-9])').test(source),
    )
    .slice(0, 3);
  const results = await Promise.all(
    candidates.map(async (name) => {
      const slug = name.replaceAll(' ', '-');
      let cached = previous.find((e): e is ToolExtra => e.type === 'tool' && e.repository.split('/')[1]?.toLowerCase() === slug);
      try {
        const params = new URLSearchParams({ q: slug + ' in:name fork:false archived:false', per_page: '5' });
        const search = await read('https://api.github.com/search/repositories?' + params);
        const matches = (Array.isArray(search?.items) ? search.items : []).filter(
          (r: any) =>
            typeof r?.full_name === 'string' &&
            repoName.test(r.full_name) &&
            r.full_name.split('/')[1].toLowerCase() === slug,
        );
        // Prefer a repository explicitly cited by the video. A self-named project with its own
        // matching website (such as ollama/ollama at ollama.com) can also disambiguate namesakes.
        const cited = matches.filter((r: any) => new RegExp('github\\.com/' + r.full_name.toLowerCase().replaceAll('.', '\\.') + '(?![a-z0-9._-])').test(source));
        const branded = matches.filter((r: any) => {
          const site = webLink(r.homepage);
          return (
            r.full_name.toLowerCase() === slug + '/' + slug &&
            site &&
            new URL(site).hostname.replace(/^www\./, '').split('.')[0] === slug
          );
        });
        const complete = search?.total_count <= search?.items?.length && !search?.incomplete_results;
        const hits = cited.length ? cited : branded.length ? branded : complete ? matches : [];
        if (hits.length !== 1) return null;
        if (cached?.repository !== hits[0].full_name) cached = undefined;
        const repo = await read('https://api.github.com/repos/' + hits[0].full_name);
        if (repo?.full_name !== hits[0].full_name || repo.fork || repo.archived || repo.private) return null;
        return {
          type: 'tool' as const,
          name: plain(repo.name, 100) ?? slug,
          repository: repo.full_name as string,
          description: plain(repo.description, 300),
          homepage: webLink(repo.homepage),
          checkedAt: new Date().toISOString(),
        };
      } catch {
        return cached ?? null;
      }
    }),
  );
  return results.filter((r): r is ToolExtra => r !== null);
}

export function catalogRows(extra: CatalogExtra): FactRow[] {
  const rows: FactRow[] = [];
  function add(label: string, value: string | number | null, href?: string | null) {
    if (value !== null && value !== '') rows.push({ label, value: String(value), href: href ?? undefined });
  }
  if (extra.type === 'model') {
    add('Model', extra.name);
    add('Monthly downloads', extra.downloads == null ? null : compact(extra.downloads));
    add('Parameters', extra.parameters == null ? null : compact(extra.parameters));
    add('License', extra.license);
  } else if (extra.type === 'book') {
    add('Book', extra.name);
    add('Author', extra.authors.join(', '));
    add('Published', extra.year);
    add('Pages', extra.pages);
    const cover = coverUrl(extra);
    if (cover) add('Cover', 'View cover', cover);
  } else {
    add('Tool', extra.name);
    add('Description', extra.description);
    add('Repository', extra.repository, 'https://github.com/' + extra.repository);
    if (extra.homepage) add('Website', extra.homepage, webLink(extra.homepage));
  }
  add('Checked', extra.checkedAt.slice(0, 10));
  return rows;
}
