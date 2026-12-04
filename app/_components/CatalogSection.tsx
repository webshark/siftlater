import { Fragment } from 'react';
import { factRows, placesOf, type Extra, type FactRow } from '@/lib/extras.ts';
import { baseLabel, detailCard, detailHeadings, isDetail, type DetailExtra, type DetailType } from '@/lib/enrichments/details.ts';
import { isSourceExtra, SourceSection } from './SourceSection';
import { eventCalendar } from '@/lib/enrichments/event.ts';
import { savedAgo } from '@/lib/topics.ts';
import { Icon, type IconName } from './Icon';
import { isHttp } from './format.ts';

const headings = { model: 'Hugging Face model', book: 'Book details', tool: 'Featured tool', event: 'Event' };

// Each catalog type gets an icon, and a colour by family: software blue, media pink, people and work yellow, shopping lime.
const detailLooks: Record<DetailType, [IconName, string]> = {
  package: ['package', 'blue'], paper: ['file', 'blue'], app: ['phone', 'blue'], ticker: ['trending', 'blue'],
  movie: ['film', 'pink'], music: ['music', 'pink'], podcast: ['mic', 'pink'], game: ['gamepad', 'pink'],
  company: ['building', 'yellow'], person: ['user', 'yellow'], job: ['briefcase', 'yellow'], course: ['graduation', 'yellow'],
  product: ['bag', 'lime'], listing: ['house', 'lime'], drink: ['wine', 'lime'],
};

// Row icons by label. A label with no icon here shows without one.
const rowIcons: Record<string, IconName> = {
  Price: 'tag', Salary: 'tag', Rating: 'star', 'TMDB rating': 'star', Metacritic: 'star', Citations: 'star',
  Year: 'calendar', Released: 'calendar', Release: 'calendar', 'Latest release': 'calendar', 'Latest episode': 'calendar', 'Apply by': 'calendar',
  Runtime: 'clock', Length: 'clock', Duration: 'clock', 'Episode length': 'clock',
  Location: 'pin', Website: 'globe', Feed: 'globe', Wikidata: 'globe', Platform: 'phone', Rooms: 'bed',
  Company: 'building', Organization: 'building', Publisher: 'building', Developer: 'building', Brand: 'building', Provider: 'building',
  'Host or publisher': 'building', Authors: 'user', Artist: 'user', 'Artist or show': 'user', Director: 'user', Guests: 'user', Role: 'user',
  'Downloads last week': 'download', Version: 'code', 'Latest version': 'code', Registry: 'package', Code: 'code',
  Paper: 'file', 'Open access': 'file', Genre: 'music', Album: 'music', Show: 'mic', Episode: 'mic',
  'Where to watch': 'film', Availability: 'film',
};

function Value({ row }: { row: FactRow }) {
  return row.href && isHttp(row.href) ? (
    <a href={row.href} target="_blank" rel="noopener noreferrer">{row.value}</a>
  ) : (
    <>{row.value}</>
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

/** A catalog detail (a product, a film, a job…) as a card: its name, what it is, a few facts large, the rest as rows. */
function DetailCard({ extra }: { extra: DetailExtra }) {
  const [icon, tint] = detailLooks[extra.type];
  const { about, stats, rows } = detailCard(extra);
  return (
    <section className={`panel catalog-card catalog-card--${tint}`}>
      <h2 className="eyebrow extra-heading">
        <span className="extra-badge"><Icon name={icon} /></span>
        {detailHeadings[extra.type]}
      </h2>
      <h3 className="catalog-card__title" dir="auto">{extra.name}</h3>
      {about && (about.value.length > 300 ? (
        <details className="catalog-card__about">
          <summary>{about.label}</summary>
          <p dir="auto">{about.value}</p>
        </details>
      ) : (
        <p className="catalog-card__about" dir="auto">{about.value}</p>
      ))}
      {stats.length > 0 && (
        <dl className="catalog-card__stats">
          {stats.map((s) => (
            <div key={s.label}>
              <dt>{s.label}</dt>
              <dd dir="auto">{s.value}</dd>
            </div>
          ))}
        </dl>
      )}
      {rows.length > 0 && <Rows rows={rows} />}
      {extra.provider === 'TMDB' && (
        <p className="muted tmdb-credit">
          <a href="https://www.themoviedb.org/" target="_blank" rel="noopener noreferrer">
            <img src="/icons/tmdb.png" width="91" height="12" alt="The Movie Database (TMDB)" />
          </a>
          This product uses the TMDB API but is not endorsed or certified by TMDB.
        </p>
      )}
      {/* The facts are from the day they were read, and are not refreshed. */}
      <p className="muted catalog-card__checked">Checked {savedAgo(extra.checkedAt)}</p>
    </section>
  );
}

export function CatalogSection({ extras }: { extras: Extra[] | null }) {
  const places = placesOf(extras);
  return (extras ?? []).map((e, i) => {
    if (!e) return null;
    if (isSourceExtra(e)) return <SourceSection key={i} extra={e} places={places} />;
    if (isDetail(e)) return <DetailCard key={i} extra={e} />;
    const heading = e.type === 'model' || e.type === 'book' || e.type === 'tool' || e.type === 'event' ? headings[e.type] : null;
    if (!heading) return null;
    return (
      <section key={i} className="panel">
        <h2 className="eyebrow">{heading}</h2>
        <Rows rows={factRows(e)} />
        {e.type === 'event' && (
          <a
            className="btn btn--soft"
            download="event.ics"
            href={'data:text/calendar;charset=utf-8;base64,' + Buffer.from(eventCalendar(e)).toString('base64')}
          >
            Add to calendar
          </a>
        )}
      </section>
    );
  });
}
