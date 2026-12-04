// Publisher metadata is used for one entity per type. Roundups and sitewide publisher/author bylines are skipped.
import { duration, ldSteps, plain } from '../extras.ts';
import { webLink } from './catalog.ts';
import { detail, type DetailExtra, type DetailType, type Fact } from './details.ts';
import { guide, type GuideExtra } from './source.ts';

const list = (v: any): any[] => v == null ? [] : Array.isArray(v) ? v : [v];
const className = (v: unknown) => typeof v === 'string' ? v.replace(/^https?:\/\/schema\.org\//, '') : '';
const matches = (node: any, types: string[]) => list(node?.['@type']).some(t => types.includes(className(t)));
const text = (v: any) => plain(v, 180);
const names = (v: unknown) => list(v).slice(0, 12).map(n => text(n?.name ?? n)).filter(Boolean).join(', ');
const shortDate = (v: unknown) => typeof v === 'string' && /^\d{4}-\d\d-\d\d(?:$|T)/.test(v) ? v.slice(0, 10) : null;

function linked(name: string, v: any, base: URL): Fact {
  const href = webLink(v?.url ?? v?.['@id'], base.href);
  return [name, names(v) || href, href];
}

export function amount(value: unknown, currency: unknown): string | null {
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  const raw = String(value).trim();
  if (!/^\d{1,12}(?:\.\d{1,4})?$/.test(raw)) return null;
  const code = typeof currency === 'string' && /^[A-Z]{3}$/.test(currency) ? currency : null;
  return code ? raw + ' ' + code : raw;
}

function quantity(v: any): string | null {
  return text(v?.value ?? v) ? [text(v?.value ?? v), text(v?.unitText ?? v?.unitCode)].filter(Boolean).join(' ') : null;
}
function rating(value: any): string | null {
  const score = text(value?.ratingValue);
  const max = text(value?.bestRating) ?? '5';
  return score && Number(score) >= 0 && Number(score) <= Number(max) && Number(max) > 0 ? score + ' / ' + max : null;
}
function price(offer: any): string | null {
  const spec = list(offer?.priceSpecification)[0];
  const low = amount(offer?.lowPrice, offer?.priceCurrency);
  const high = amount(offer?.highPrice, offer?.priceCurrency);
  return low && high && low !== high ? low + ' – ' + high : low ?? amount(offer?.price ?? spec?.price, offer?.priceCurrency ?? spec?.priceCurrency);
}
function address(raw: any): string {
  const v = raw?.address ?? raw;
  if (typeof v === 'string') return text(v) ?? '';
  return [v?.streetAddress, v?.addressLocality, v?.addressRegion, v?.postalCode, v?.addressCountry?.name ?? v?.addressCountry]
    .map(text).filter(Boolean).join(', ');
}

function single(nodes: any[], types: string[], page: URL, primaryOnly = false): any | null {
  const byId = new Map(nodes.filter(n => typeof n?.['@id'] === 'string' && n['@type']).map(n => [n['@id'], n]));
  const main = nodes.flatMap(n => list(n?.mainEntity)).map(n => typeof n === 'string' ? byId.get(n) : byId.get(n?.['@id']) ?? n);
  const explicit = [...new Set(main.filter(n => matches(n, types)))];
  if (explicit.length) return explicit.length === 1 ? explicit[0] : null;
  const candidates = nodes.filter(n => matches(n, types) && (!primaryOnly || [n.url, n['@id']].some(value => {
    const href = webLink(value, page.href);
    if (!href) return false;
    const u = new URL(href);
    return u.origin === page.origin && u.pathname.replace(/\/$/, '') === page.pathname.replace(/\/$/, '') &&
      u.search === page.search && !u.hash;
  })));
  if (candidates.length !== 1) return null;
  if (!primaryOnly && main.some(n => n?.['@type']) && !candidates[0].mainEntityOfPage) return null;
  return candidates[0];
}

export function publisherExtras(nodes: any[], page: URL): (DetailExtra | GuideExtra)[] {
  const extras: (DetailExtra | GuideExtra)[] = [];
  function add(type: DetailType, schema: string[], facts: (node: any) => Fact[], onlyPrimary = false) {
    const node = single(nodes, schema, page, onlyPrimary);
    const extra = node && detail(type, node.name ?? node.headline ?? node.title, facts(node));
    if (extra?.facts.length) extras.push(extra);
  }

  add('movie', ['Movie'], n => [
    ['Year', shortDate(n.datePublished ?? n.dateCreated)?.slice(0, 4) ?? (/^\d{4}$/.test(String(n.datePublished)) ? n.datePublished : null)],
    ['Runtime', duration(n.duration)], ['Rating', rating(n.aggregateRating)], ['Director', names(n.director)],
    ['Where to watch', webLink(n.potentialAction?.target?.urlTemplate) ? 'Watch options' : null, webLink(n.potentialAction?.target?.urlTemplate)],
  ]);
  add('music', ['MusicRecording', 'MusicAlbum', 'MusicGroup'], n => [
    ['Artist', names(n.byArtist)], ['Album', names(n.inAlbum)], ['Genre', names(n.genre)], ['Duration', duration(n.duration)],
  ]);
  add('podcast', ['PodcastEpisode', 'PodcastSeries'], n => [
    ['Show', names(n.partOfSeries)], ['Length', duration(n.duration ?? n.timeRequired)],
    ['Guests', names(n.contributor ?? n.actor ?? n.guest)], ['Episode', n.episodeNumber],
    ['Released', shortDate(n.datePublished)],
  ]);
  add('app', ['SoftwareApplication', 'MobileApplication', 'WebApplication'], n => matches(n, ['VideoGame']) ? [] : [
    ['Platform', names(n.operatingSystem)], ['Price', price(list(n.offers)[0])],
    ['Rating', rating(n.aggregateRating)], ['Version', n.softwareVersion],
  ]);
  add('game', ['VideoGame'], n => [
    ['Platform', names(n.gamePlatform ?? n.operatingSystem)], ['Price', price(list(n.offers)[0])],
    ['Rating', rating(n.aggregateRating)], ['Publisher', names(n.publisher)],
  ]);
  add('company', ['Organization', 'Corporation', 'LocalBusiness', 'Company'], n => [
    ['About', n.description ?? n.slogan], ['Industry', names(n.industry)], linked('Website', n, page),
  ], true);
  add('person', ['Person'], n => [
    ['Role', names(n.jobTitle)], ['About', n.description], ['Organization', names(n.worksFor ?? n.affiliation)], linked('Website', n, page),
  ], true);
  add('product', ['Product', 'ProductModel', 'IndividualProduct'], n => {
    const offer = list(n.offers)[0];
    const availability = className(offer?.availability).replace(/([a-z])([A-Z])/g, '$1 $2');
    return [['Brand', names(n.brand)], ['Price', price(offer)], ['Availability', availability],
      ['Rating', rating(n.aggregateRating)]];
  });
  add('job', ['JobPosting'], n => {
    const salary = n.baseSalary;
    const value = salary?.value;
    const low = amount(value?.minValue, salary?.currency), high = amount(value?.maxValue, salary?.currency);
    const pay = amount(value?.value ?? value, salary?.currency) ?? [low, high].filter(Boolean).join(' – ');
    return [
      ['Company', names(n.hiringOrganization)], ['Location', list(n.jobLocation).map(address).filter(Boolean).join(' · ') || text(n.jobLocationType)],
      ['Salary', pay && [pay, text(value?.unitText)].filter(Boolean).join(' / ')], ['Apply by', shortDate(n.validThrough)],
      ['Employment', names(n.employmentType)],
    ];
  });
  add('course', ['Course'], n => [
    ['Provider', names(n.provider)], ['Length', duration(n.timeRequired ?? list(n.hasCourseInstance)[0]?.duration)],
    ['Price', price(list(n.offers ?? list(n.hasCourseInstance)[0]?.offers)[0])],
    ['Level', names(n.educationalLevel)], ['Format', names(list(n.hasCourseInstance)[0]?.courseMode)],
  ]);
  add('listing', ['RealEstateListing', 'Accommodation', 'Apartment', 'House', 'SingleFamilyResidence', 'Residence'], n => {
    const offer = list(n.offers)[0];
    const property = offer?.itemOffered ?? n.itemOffered ?? n.about ?? n;
    return [
      ['Price', price(offer)], ['Rooms', property.numberOfRooms ?? property.numberOfBedrooms],
      ['Floor area', quantity(property.floorSize)], ['Location', address(property)],
    ];
  });

  const howto = single(nodes, ['HowTo'], page);
  if (howto && !matches(howto, ['Recipe'])) {
    const entry = guide('howto', howto.name, ldSteps(howto.step), {
      tools: list(howto.tool).map(t => t?.name ?? t),
      materials: list(howto.supply).map(s => s?.name ?? s),
    });
    if (entry) extras.push(entry);
  }
  return extras;
}
