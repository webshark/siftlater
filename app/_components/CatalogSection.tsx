import { Fragment, type ReactNode } from 'react';
import { factRows, placesOf, type Extra, type FactRow } from '@/lib/extras.ts';
import { baseLabel, detailCard, detailHeadings, isDetail, type DetailExtra, type DetailType } from '@/lib/enrichments/details.ts';
import { coverUrl, type BookExtra } from '@/lib/enrichments/catalog.ts';
import { isSourceExtra, SourceSection } from './SourceSection';
import { eventCalendar, type EventExtra } from '@/lib/enrichments/event.ts';
import { savedAgo } from '@/lib/topics.ts';
import { dateParts, dayText } from '@/lib/when.ts';
import { Icon, type IconName } from './Icon';
import { Art } from './Art';
import { Countdown } from './Countdown';
import { isHttp } from './format.ts';

const headings = { model: 'Hugging Face model', tool: 'Featured tool' };

type Tint = 'blue' | 'pink' | 'yellow' | 'lime' | 'coral';
type Shape = 'poster' | 'square' | 'icon' | 'wide';

// Each catalog type gets an icon, a colour by family (software blue, media pink, people and work yellow, shopping
// lime) and, when its catalog sends a picture, the picture's shape.
const detailLooks: Record<DetailType, [IconName, Tint, Shape?]> = {
  package: ['package', 'blue'], paper: ['file', 'blue'], app: ['phone', 'blue', 'icon'], ticker: ['trending', 'blue'],
  movie: ['film', 'pink', 'poster'], music: ['music', 'pink', 'square'], podcast: ['mic', 'pink', 'square'],
  game: ['gamepad', 'pink', 'wide'],
  company: ['building', 'yellow'], person: ['user', 'yellow'], job: ['briefcase', 'yellow'], course: ['graduation', 'yellow'],
  profile: ['user', 'yellow', 'square'],
  product: ['bag', 'lime'], listing: ['house', 'lime'], drink: ['wine', 'lime'],
};

// Row icons by label. A label with no icon here shows without one.
const rowIcons: Record<string, IconName> = {
  Price: 'tag', Salary: 'tag', Rating: 'star', 'TMDB rating': 'star', Metacritic: 'star', Citations: 'star',
  Year: 'calendar', Released: 'calendar', Release: 'calendar', 'Latest release': 'calendar', 'Latest episode': 'calendar', 'Apply by': 'calendar',
  Runtime: 'clock', Length: 'clock', Duration: 'clock', 'Episode length': 'clock', Ends: 'clock',
  Location: 'pin', Venue: 'pin', Website: 'globe', Feed: 'globe', Wikidata: 'globe', Platform: 'phone', Rooms: 'bed',
  Company: 'building', Organization: 'building', Publisher: 'building', Developer: 'building', Brand: 'building', Provider: 'building',
  'Host or publisher': 'building', Authors: 'user', Artist: 'user', 'Artist or show': 'user', Director: 'user', Guests: 'user', Role: 'user',
  'Downloads last week': 'download', Version: 'code', 'Latest version': 'code', Registry: 'package', Code: 'code',
  Paper: 'file', 'Open access': 'file', Genre: 'music', Album: 'music', Show: 'mic', Episode: 'mic',
  'Where to watch': 'film', Availability: 'film', Tickets: 'tag', Handle: 'user', Link: 'globe',
};

// Deadlines get a countdown beside the date; the words are what a past one says instead.
const DEADLINES: Record<string, string> = { 'Apply by': 'Closed' };
const isDay = (v: string) => /^\d{4}-\d\d-\d\d$/.test(v);

function Value({ row }: { row: FactRow }) {
  if (row.href && isHttp(row.href)) return <a href={row.href} target="_blank" rel="noopener noreferrer">{row.value}</a>;
  if (!isDay(row.value)) return <>{row.value}</>;
  return (
    <>
      <time dateTime={row.value}>{dayText(row.value)}</time>
      {DEADLINES[row.label] && <> <Countdown at={row.value} past={DEADLINES[row.label]} /></>}
    </>
  );
}

function Rows({ rows }: { rows: FactRow[] }) {
  return (
    <dl className="facts">
      {rows.map((row) => {
        const icon = row.icon ?? rowIcons[baseLabel(row.label)];
        return (
          <Fragment key={row.label}>
            <dt className={icon ? 'fact-label' : undefined}>{icon && <Icon name={icon} size={14} />}{row.label}</dt>
            <dd dir="auto"><Value row={row} /></dd>
          </Fragment>
        );
      })}
    </dl>
  );
}

/**
 * The frame every catalog card shares: a heading with an icon in the family's colour, an optional picture beside
 * (or, for a wide one, above) the title, and whatever the card puts below.
 */
function FactCard({ icon, tint, heading, image, shape, lead, title, sub, checkedAt, children }: {
  icon: IconName; tint: Tint; heading: string; image?: string | null; shape?: Shape; lead?: ReactNode;
  title: string; sub?: ReactNode; checkedAt?: string; children?: ReactNode;
}) {
  const art = image && shape ? <Art src={image} shape={shape} /> : null;
  return (
    <section className={`panel catalog-card catalog-card--${tint}`}>
      <h2 className="eyebrow extra-heading">
        <span className="extra-badge"><Icon name={icon} /></span>
        {heading}
      </h2>
      {shape === 'wide' && art}
      <div className="catalog-card__head">
        {shape !== 'wide' && art}
        {lead}
        <div className="catalog-card__name">
          <h3 className="catalog-card__title" dir="auto">{title}</h3>
          {sub}
        </div>
      </div>
      {children}
      {/* The facts are from the day they were read, and are not refreshed. */}
      {checkedAt && <p className="muted catalog-card__checked">Checked {savedAgo(checkedAt)}</p>}
    </section>
  );
}

function Stats({ stats }: { stats: FactRow[] }) {
  if (!stats.length) return null;
  return (
    <dl className="catalog-card__stats">
      {stats.map((s) => (
        <div key={s.label}>
          <dt>{s.label}</dt>
          <dd dir="auto">{s.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** A catalog detail (a product, a film, a job…): its name, what it is, a few facts large, the rest as rows. */
function DetailCard({ extra }: { extra: DetailExtra }) {
  const [icon, tint, shape] = detailLooks[extra.type];
  const { about, stats, rows } = detailCard(extra);
  const longAbout = about && about.value.length > 300;
  return (
    <FactCard icon={icon} tint={tint} heading={detailHeadings[extra.type]}
      // A profile's picture is already the item's own picture, at the top of the page.
      image={extra.type === 'profile' ? undefined : extra.image} shape={shape}
      title={extra.name} sub={about && !longAbout && <p className="catalog-card__about" dir="auto">{about.value}</p>}
      checkedAt={extra.checkedAt}>
      {longAbout && (
        <details className="catalog-card__about">
          <summary>{about.label}</summary>
          <p dir="auto">{about.value}</p>
        </details>
      )}
      <Stats stats={stats} />
      {rows.length > 0 && <Rows rows={rows} />}
      {extra.provider === 'TMDB' && (
        <p className="muted tmdb-credit">
          <a href="https://www.themoviedb.org/" target="_blank" rel="noopener noreferrer">
            <img src="/icons/tmdb.png" width="91" height="12" alt="The Movie Database (TMDB)" />
          </a>
          This product uses the TMDB API but is not endorsed or certified by TMDB.
        </p>
      )}
    </FactCard>
  );
}

// ponytail: about 1.2 minutes a page at an average reading pace; a guide, not a measurement.
export const readingTime = (pages: number) => {
  const hours = (pages * 1.2) / 60;
  return hours < 1 ? `about ${Math.max(5, Math.round((hours * 60) / 5) * 5)} min` : `about ${Math.round(hours)} h`;
};

function BookCard({ book }: { book: BookExtra }) {
  const stats: FactRow[] = [
    book.year ? { label: 'Published', value: book.year } : null,
    book.pages ? { label: 'Pages', value: String(book.pages) } : null,
    book.pages ? { label: 'Reading time', value: readingTime(book.pages) } : null,
  ].filter((s) => s !== null);
  return (
    <FactCard icon="book" tint="coral" heading="Book" image={coverUrl(book)} shape="poster" title={book.name}
      sub={book.authors.length > 0 && <p className="catalog-card__about" dir="auto">{book.authors.join(', ')}</p>}
      checkedAt={book.checkedAt}>
      <Stats stats={stats} />
    </FactCard>
  );
}

/** A date as a small calendar leaf, in the time the event page gives (the venue's own). */
export function DateTile({ at }: { at: string }) {
  const p = dateParts(at);
  if (!p) return null;
  return (
    <time className="date-tile" dateTime={at}>
      <span>{p.month} {p.year}</span>
      <b>{p.day}</b>
      {p.time && <span>{p.time}</span>}
    </time>
  );
}

function EventCard({ event }: { event: EventExtra }) {
  const rows = factRows(event).filter((r) => r.label !== 'Event' && r.label !== 'Starts' && r.label !== 'Venue');
  return (
    <FactCard icon="calendar" tint="coral" heading="Event" lead={<DateTile at={event.start} />} title={event.name}
      sub={
        <p className="catalog-card__about">
          {event.venue && <span dir="auto">{event.venue} · </span>}
          <Countdown at={event.start} end={event.end} past="Happened" />
        </p>
      }>
      {rows.length > 0 && <Rows rows={rows} />}
      <a
        className="btn btn--soft"
        download="event.ics"
        href={'data:text/calendar;charset=utf-8;base64,' + Buffer.from(eventCalendar(event)).toString('base64')}
      >
        Add to calendar
      </a>
    </FactCard>
  );
}

/** Every enrichment that is a card or a section of its own. `scope` keys the ticks a reader saves (see TickList). */
export function CatalogSection({ extras, scope }: { extras: Extra[] | null; scope: string }) {
  const places = placesOf(extras);
  return (extras ?? []).map((e, i) => {
    if (!e) return null;
    if (isSourceExtra(e)) return <SourceSection key={i} extra={e} places={places} scope={scope} />;
    if (isDetail(e)) return <DetailCard key={i} extra={e} />;
    if (e.type === 'book') return <BookCard key={i} book={e} />;
    if (e.type === 'event') return <EventCard key={i} event={e} />;
    if (e.type !== 'model' && e.type !== 'tool') return null;
    return (
      <section key={i} className="panel">
        <h2 className="eyebrow">{headings[e.type]}</h2>
        <Rows rows={factRows(e)} />
      </section>
    );
  });
}
