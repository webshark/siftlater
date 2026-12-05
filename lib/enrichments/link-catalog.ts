// URL identities are validated before constructing calls to fixed, public provider endpoints.
import { DOMParser } from 'linkedom';
import { compact, duration, plain } from '../extras.ts';
import { webLink } from './catalog.ts';
import { detail, type DetailExtra, type Fact } from './details.ts';
import { amount } from './publisher.ts';

export type CatalogReaders = {
  json: (url: string, headers?: Record<string, string>, limit?: number) => Promise<any>;
  xml: (url: string) => Promise<string | null>;
  tmdbToken?: string;
  watchRegion: string;
  scholarKey?: string;
};

const list = (v: any): any[] => Array.isArray(v) ? v : [];
const digits = /^\d{1,12}$/;
const year = (v: any) => typeof v === 'string' ? v.match(/^\d{4}/)?.[0] : null;
const date = (v: any) => typeof v === 'string' ? v.match(/^\d{4}-\d{2}-\d{2}(?=$|T)/)?.[0] : null;
const number = (v: any) => typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null;
const count = (v: any) => number(v) === null ? null : compact(v);
const names = (v: any) => list(v).slice(0, 12).map(n => plain(n?.name ?? n, 140)).filter(Boolean).join(', ');
const githubLink = (value: unknown) => typeof value === 'string'
  ? value.match(/https:\/\/github\.com\/[a-z0-9-]+\/[a-z0-9_.-]+(?<![.,])/i)?.[0] ?? null
  : null;
const webFact = (label: string, href: unknown, title: string): Fact => [label, webLink(href) ? title : null, href];

function seconds(v: unknown): string | null {
  const s = number(v);
  return s !== null && s > 0 ? duration('PT' + Math.max(1, Math.round(s / 60)) + 'M') : null;
}

async function packages(host: string, parts: string[], read: CatalogReaders['json']): Promise<DetailExtra | null> {
  if (host === 'npmjs.com' && parts[0] === 'package') {
    const path = parts[1]?.startsWith('@') ? parts.slice(1, 3).join('/') : parts[1];
    if (!path || !/^(?:@[a-z\d._-]+\/)?[a-z\d._-]+$/i.test(path) || path.length > 214) return null;
    const encoded = encodeURIComponent(path);
    const registry = 'https://registry.npmjs.org/' + encoded;
    const [meta, downloads] = await Promise.all([
      read(registry, undefined, 8_000_000).catch(() => read(registry + '/latest')),
      read('https://api.npmjs.org/downloads/point/last-week/' + encoded).catch(() => null),
    ]);
    if (meta?.name !== path) return null;
    const latest = meta['dist-tags']?.latest ?? meta.version;
    return detail('package', path, [
      ['Registry', 'npm'], ['Latest version', latest], ['Downloads last week', count(downloads?.downloads)],
      ['Latest release', typeof latest === 'string' && Object.hasOwn(meta.time ?? {}, latest) ? date(meta.time[latest]) : null],
    ], host);
  }
  if (host === 'pypi.org' && parts[0] === 'project' && /^[a-z\d][a-z\d_.-]{0,127}$/i.test(parts[1] ?? '')) {
    const canonical = (name: string) => name.replace(/[-_.]+/g, '-').toLowerCase();
    const id = parts[1];
    const [meta, downloads] = await Promise.all([
      read('https://pypi.org/pypi/' + id + '/json', undefined, 6_000_000),
      read('https://pypistats.org/api/packages/' + canonical(id) + '/recent').catch(() => null),
    ]);
    const p = meta?.info;
    if (typeof p?.name !== 'string' || canonical(p.name) !== canonical(id)) return null;
    const released = list(meta.urls).map(f => date(f.upload_time_iso_8601 ?? f.upload_time)).filter(Boolean).sort()[0];
    return detail('package', p.name, [
      ['Registry', 'PyPI'], ['Latest version', p.version], ['Downloads last week', count(downloads?.data?.last_week)],
      ['Latest release', released], ['Description', p.summary],
    ], host);
  }
  if (host === 'crates.io' && parts[0] === 'crates' && /^[a-z\d_-]{1,64}$/i.test(parts[1] ?? '')) {
    const id = parts[1];
    const meta = await read('https://crates.io/api/v1/crates/' + id);
    const p = meta?.crate;
    if (p?.id !== id) return null;
    const latest = p.max_stable_version ?? p.newest_version;
    const released = list(meta.versions).find(v => v?.num === latest)?.created_at;
    return detail('package', id, [
      ['Registry', 'crates.io'], ['Latest version', latest], ['Downloads in last 90 days', count(p.recent_downloads)],
      ['Latest release', date(released)], ['Description', p.description],
    ], host);
  }
  return null;
}

export function paperId(url: URL): string | null {
  if (url.hostname.replace(/^www\./, '') === 'arxiv.org') {
    const id = url.pathname.match(/^\/(?:abs|pdf|html)\/(\d{4}\.\d{4,5}|[a-z][a-z.-]*\/\d{7})(?:v\d+)?(?:\.pdf)?$/i)?.[1];
    return id ? 'ARXIV:' + id : null;
  }
  if (url.hostname === 'doi.org') {
    const id = url.pathname.slice(1);
    if (/^10\.\d{4,9}\/[a-z\d._;()/:%-]{1,160}$/i.test(id)) return 'DOI:' + id;
  }
  if (url.hostname === 'www.semanticscholar.org' || url.hostname === 'semanticscholar.org') {
    return url.pathname.match(/^\/paper\/(?:[^/]+\/)?([a-f\d]{40})\/?$/i)?.[1] ?? null;
  }
  return null;
}

async function paper(url: URL, id: string, reader: CatalogReaders): Promise<DetailExtra | null> {
  const fields = 'paperId,externalIds,title,authors,abstract,year,citationCount,openAccessPdf';
  const href = 'https://api.semanticscholar.org/graph/v1/paper/' + encodeURIComponent(id) + '?fields=' + fields;
  const fallback = async () => {
    if (!id.startsWith('ARXIV:')) return null;
    const arxiv = id.slice(6);
    const xml = await reader.xml('https://export.arxiv.org/api/query?' + new URLSearchParams({ id_list: arxiv }));
    if (!xml) return null;
    const document = new DOMParser().parseFromString(xml, 'text/xml');
    const entry = [...document.querySelectorAll('entry')].find(e => {
      const ref = /^https?:\/\/arxiv\.org\/abs\/(.*?)$/.exec(e.querySelector('id')?.textContent?.trim() ?? '')?.[1];
      return ref?.replace(/v\d+$/, '') === arxiv;
    });
    if (!entry) return null;
    const code = githubLink([...entry.children].find(e => e.localName.endsWith('comment'))?.textContent);
    return detail('paper', entry.querySelector('title')?.textContent, [
      ['Authors', [...entry.querySelectorAll('author > name')].slice(0, 12).map(e => e.textContent).join(', ')],
      ['Year', year(entry.querySelector('published')?.textContent)], ['Abstract', entry.querySelector('summary')?.textContent],
      webFact('Paper', 'https://arxiv.org/abs/' + arxiv, 'Read on arXiv'), webFact('Code', code, 'View repository'),
    ], url.hostname);
  };
  let p;
  try {
    p = await reader.json(href, reader.scholarKey ? { 'x-api-key': reader.scholarKey } : undefined);
  } catch (err) {
    const other = await fallback().catch(() => null);
    if (other) return other;
    throw err;
  }
  const match = id.startsWith('ARXIV:') ? 'ARXIV:' + p?.externalIds?.ArXiv :
    id.startsWith('DOI:') ? 'DOI:' + p?.externalIds?.DOI : p?.paperId;
  if (typeof match !== 'string' || match.toLowerCase() !== id.toLowerCase()) return fallback();
  const pdf = webLink(p.openAccessPdf?.url);
  return detail('paper', p.title, [
    ['Authors', names(p.authors)], ['Year', p.year], ['Citations', count(p.citationCount)], ['Abstract', p.abstract],
    webFact('Open access', pdf, 'Open paper'), webFact('Code', githubLink(p.abstract), 'View repository'),
  ], url.hostname);
}

async function film(url: URL, reader: CatalogReaders): Promise<DetailExtra | null> {
  const host = url.hostname.replace(/^www\./, '');
  const tmdb = host === 'themoviedb.org' ? url.pathname.match(/^\/movie\/(\d{1,12})(?:-[^/]+)?\/?$/)?.[1] : null;
  const imdb = host === 'imdb.com' ? url.pathname.match(/^\/title\/(tt\d{6,12})\/?$/)?.[1] : null;
  if ((!tmdb && !imdb) || !reader.tmdbToken) return null;
  const read = (path: string) => reader.json('https://api.themoviedb.org/3/' + path, { Authorization: 'Bearer ' + reader.tmdbToken });
  const found = imdb ? await read('find/' + imdb + '?external_source=imdb_id') : null;
  const id = tmdb ?? String(list(found?.movie_results)[0]?.id ?? '');
  if (!digits.test(id)) return null;
  const p = await read('movie/' + id + '?append_to_response=watch%2Fproviders');
  if (String(p?.id) !== id || (imdb && p.imdb_id !== imdb)) return null;
  const watch = p['watch/providers']?.results?.[reader.watchRegion];
  const namesOf = (providers: any) => names(list(providers).map(x => x?.provider_name));
  const target = webLink(watch?.link);
  const watchUrl = target && ['www.themoviedb.org', 'themoviedb.org'].includes(new URL(target).hostname) ? target : null;
  return detail('movie', p.title, [
    ['Year', year(p.release_date)], ['Runtime', typeof p.runtime === 'number' ? seconds(p.runtime * 60) : null],
    ['TMDB rating', p.vote_count > 0 && number(p.vote_average) !== null && p.vote_average <= 10 ? p.vote_average.toFixed(1) + ' / 10' : null],
    ['Streaming (' + reader.watchRegion + ')', namesOf(watch?.flatrate), watchUrl],
    ['Rent (' + reader.watchRegion + ')', namesOf(watch?.rent), watchUrl],
    ['Buy (' + reader.watchRegion + ')', namesOf(watch?.buy), watchUrl],
    webFact('Availability', watchUrl, 'Check on TMDB · data from JustWatch'),
  ], 'TMDB', typeof p.poster_path === 'string' && /^\/[\w-]{1,80}\.(?:jpg|png)$/.test(p.poster_path)
    ? 'https://image.tmdb.org/t/p/w342' + p.poster_path : null);
}

async function musicAndPodcasts(url: URL, host: string, parts: string[], reader: CatalogReaders): Promise<DetailExtra | null> {
  if (host === 'open.spotify.com') {
    const [kind, id] = parts.slice(-2);
    if (!['track', 'album', 'artist', 'show', 'episode'].includes(kind) || !/^[a-z\d]{22}$/i.test(id)) return null;
    const href = 'https://open.spotify.com/' + kind + '/' + id;
    const p = await reader.json('https://open.spotify.com/oembed?' + new URLSearchParams({ url: href }));
    const isPodcast = kind === 'show' || kind === 'episode';
    // The provider's HTML is deliberately ignored. The existing player reconstructs a fixed embed URL.
    return detail(isPodcast ? 'podcast' : 'music', p?.title, [
      ['Format', { track: 'Track', album: 'Album', artist: 'Artist', show: 'Show', episode: 'Episode' }[kind]],
      ['Artist or show', p?.author_name], ['Listen', 'Open in Spotify', href],
    ], 'Spotify', p?.thumbnail_url);
  }
  if (host === 'itunes.apple.com' || host === 'apps.apple.com' || host === 'podcasts.apple.com' || host === 'music.apple.com') {
    const song = url.searchParams.get('i');
    const id = (host === 'music.apple.com' && song && digits.test(song) ? song : null) ??
      parts.at(-1)?.match(/^id(\d{1,12})$/)?.[1] ??
      (host === 'music.apple.com' && digits.test(parts.at(-1) ?? '') ? parts.at(-1) : null);
    if (!id) return null;
    const country = /^[a-z]{2}$/.test(parts[0] ?? '') ? parts[0] : 'us';
    const p = list((await reader.json('https://itunes.apple.com/lookup?' + new URLSearchParams({ id, country })))?.results)
      .find(p => String(p?.trackId ?? p?.collectionId ?? p?.artistId) === id);
    if (!p) return null;
    if (p.kind === 'software' || p.kind === 'mac-software') return detail('app', p.trackName, [
      ['Platform', p.kind === 'mac-software' ? 'macOS' : 'iOS / iPadOS'],
      ['Price', p.formattedPrice ?? amount(p.price, p.currency)],
      ['Rating', number(p.averageUserRating) !== null && p.userRatingCount > 0 ? p.averageUserRating.toFixed(1) + ' / 5' : null],
      ['Developer', p.artistName], ['Version', p.version],
    ], 'Apple', p.artworkUrl512 ?? p.artworkUrl100);
    if (p.kind === 'podcast') return detail('podcast', p.collectionName ?? p.trackName, [
      ['Host or publisher', p.artistName], ['Genre', p.primaryGenreName], ['Episodes', count(p.trackCount)], webFact('Feed', p.feedUrl, 'RSS feed'),
    ], 'Apple', p.artworkUrl600 ?? p.artworkUrl100);
    if (host === 'music.apple.com') return detail('music', p.trackName ?? p.collectionName ?? p.artistName, [
      ['Artist', p.artistName], ['Album', p.trackName ? p.collectionName : null], ['Genre', p.primaryGenreName],
      ['Length', typeof p.trackTimeMillis === 'number' ? seconds(p.trackTimeMillis / 1000) : null],
    ], 'Apple', appleArt(p.artworkUrl100));
  }
  return null;
}

// Apple serves its artwork at any size the URL names; the 100px one is too small for a card.
const appleArt = (url: unknown) => (typeof url === 'string' ? url.replace(/\/100x100bb\.(jpg|png)$/, '/600x600bb.$1') : null);

async function steam(parts: string[], reader: CatalogReaders): Promise<DetailExtra | null> {
  const id = parts[0] === 'app' ? parts[1] : '';
  if (!digits.test(id ?? '')) return null;
  const data = (await reader.json('https://store.steampowered.com/api/appdetails?' +
    new URLSearchParams({ appids: id, cc: reader.watchRegion.toLowerCase(), l: 'english' })))?.[id];
  const p = data?.data;
  if (!data?.success || String(p?.steam_appid) !== id || p.type !== 'game') return null;
  return detail('game', p.name, [
    ['Platform', ['windows', 'mac', 'linux'].filter(k => p.platforms?.[k] === true).map(k => ({ windows: 'Windows', mac: 'macOS', linux: 'Linux' }[k])).join(', ')],
    ['Price (' + reader.watchRegion + ')', p.is_free ? 'Free' : p.price_overview?.final_formatted],
    ['Metacritic', number(p.metacritic?.score) !== null && p.metacritic.score <= 100 ? p.metacritic.score + ' / 100' : null],
    ['Developer', names(p.developers)], ['Release', p.release_date?.date],
  ], 'Steam', p.header_image);
}

const orgClasses = new Set(['Q4830453', 'Q6881511', 'Q43229', 'Q783794', 'Q891723', 'Q2085381', 'Q163740']);

async function wikidata(url: URL, reader: CatalogReaders): Promise<DetailExtra | null> {
  const host = url.hostname.replace(/^www\./, '');
  const id = host === 'wikidata.org' ? url.pathname.match(/^\/wiki\/(Q\d{1,12})\/?$/)?.[1] : null;
  const language = host.match(/^([a-z]{2,12})\.wikipedia\.org$/)?.[1];
  const title = language && url.pathname.startsWith('/wiki/') ? url.pathname.slice(6) : null;
  if (!id && (!title || title.length > 300 || title.includes(':'))) return null;
  const params = new URLSearchParams({ action: 'wbgetentities', format: 'json', props: 'labels|descriptions|claims', languages: language ? language + '|en' : 'en' });
  if (id) params.set('ids', id);
  else {
    params.set('sites', language + 'wiki');
    params.set('titles', decodeURIComponent(title!).replaceAll('_', ' '));
  }
  const data = await reader.json('https://www.wikidata.org/w/api.php?' + params, undefined, 2_000_000);
  const entries = Object.values(data?.entities ?? {}) as any[];
  const entity = entries.length === 1 ? entries[0] : null;
  if (!/^Q\d+$/.test(entity?.id ?? '') || (id && entity.id !== id)) return null;
  const values = (key: string) => list(entity.claims?.[key]).filter(c => c.rank !== 'deprecated')
    .map(c => c.mainsnak?.datavalue?.value);
  const classes = values('P31').map(v => v?.id);
  const type = classes.includes('Q5') ? 'person' : classes.some(c => orgClasses.has(c)) ? 'company' : null;
  if (!type) return null;
  const localized = (entry: any) => (language && entry?.[language]?.value) || entry?.en?.value;
  const website = values('P856').find(v => webLink(v));
  return detail(type, localized(entity.labels), [
    ['About', localized(entity.descriptions)], webFact('Website', website, 'Official website'),
    ['Wikidata', entity.id, 'https://www.wikidata.org/wiki/' + entity.id],
  ], 'Wikidata');
}

export async function lookupDetail(url: URL, reader: CatalogReaders): Promise<DetailExtra | null> {
  const host = url.hostname.replace(/^www\./, '');
  const parts = url.pathname.split('/').filter(Boolean);
  if (['npmjs.com', 'pypi.org', 'crates.io'].includes(host)) return packages(host, parts, reader.json);
  const id = paperId(url);
  if (id) return paper(url, id, reader);
  if (host === 'themoviedb.org' || host === 'imdb.com') return film(url, reader);
  if (host === 'store.steampowered.com') return steam(parts, reader);
  if (['open.spotify.com', 'apps.apple.com', 'podcasts.apple.com', 'music.apple.com', 'itunes.apple.com'].includes(host))
    return musicAndPodcasts(url, host, parts, reader);
  return wikidata(url, reader);
}

export function podcastFromFeed(xml: string, url: URL): DetailExtra | null {
  const doc = new DOMParser().parseFromString(xml, 'text/xml');
  const channel = doc.querySelector('rss > channel');
  if (!channel) return null;
  const tag = (parent: Element, name: string) => [...parent.children].find(el => el.localName === name || el.tagName === name)?.textContent;
  const items = [...channel.querySelectorAll('item')];
  const audio = items.find(item => {
    const type = item.querySelector('enclosure')?.getAttribute('type');
    return type?.startsWith('audio/');
  });
  if (!audio && !tag(channel, 'itunes:author')) return null;
  const runtime = audio && tag(audio, 'itunes:duration')?.trim();
  const guests = audio && [...audio.children].filter(el =>
    el.tagName === 'podcast:person' && el.getAttribute('role')?.toLowerCase() === 'guest')
    .slice(0, 12).map(el => el.textContent?.trim()).filter(Boolean).join(', ');
  const minutes = runtime && /^\d+$/.test(runtime) ? seconds(Number(runtime)) : runtime && /^\d{1,2}(?::\d\d){1,2}$/.test(runtime) ? runtime : null;
  return detail('podcast', tag(channel, 'title'), [
    ['Publisher', tag(channel, 'itunes:author')], ['Latest episode', audio && tag(audio, 'title')],
    ['Episode length', minutes], ['Guests', guests], ['Episodes in feed', items.length], ['Feed', 'Open RSS feed', url.href],
  ]);
}

export function arxivPage(url: URL, tags: (name: string) => string[], raw: string): DetailExtra | null {
  if (!paperId(url)?.startsWith('ARXIV:')) return null;
  const code = githubLink(raw);
  return detail('paper', tags('citation_title')[0], [
    ['Authors', tags('citation_author').slice(0, 12).join(', ')], ['Year', year(tags('citation_date')[0])],
    ['Abstract', tags('description')[0]], webFact('Paper', tags('citation_pdf_url')[0], 'Open PDF'),
    webFact('Code', code, 'View repository'),
  ]);
}
