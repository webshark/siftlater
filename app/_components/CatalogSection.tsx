import { Fragment } from 'react';
import { factRows, placesOf, type Extra } from '@/lib/extras.ts';
import { detailHeadings, isDetail } from '@/lib/enrichments/details.ts';
import { isSourceExtra, SourceSection } from './SourceSection';
import { eventCalendar } from '@/lib/enrichments/event.ts';
import { isHttp } from './format.ts';

const headings = { model: 'Hugging Face model', book: 'Book details', tool: 'Featured tool', event: 'Event' };

export function CatalogSection({ extras }: { extras: Extra[] | null }) {
  const places = placesOf(extras);
  return (extras ?? []).map((e, i) => {
    if (!e) return null;
    if (isSourceExtra(e)) return <SourceSection key={i} extra={e} places={places} />;
    const heading = isDetail(e) ? detailHeadings[e.type] :
      e.type === 'model' || e.type === 'book' || e.type === 'tool' || e.type === 'event' ? headings[e.type] : null;
    if (!heading) return null;
    return (
      <section key={i} className="panel">
        <h2 className="eyebrow">{heading}</h2>
        <dl className="facts">
          {factRows(e).map((row) => (
            <Fragment key={row.label}>
              <dt>{row.label}</dt>
              <dd dir="auto">
                {row.href && isHttp(row.href) ? (
                  <a href={row.href} target="_blank" rel="noopener noreferrer">
                    {row.value}
                  </a>
                ) : (
                  row.value
                )}
              </dd>
            </Fragment>
          ))}
        </dl>
        {isDetail(e) && e.provider === 'TMDB' && (
          <p className="muted tmdb-credit">
            <a href="https://www.themoviedb.org/" target="_blank" rel="noopener noreferrer">
              <img src="/icons/tmdb.png" width="91" height="12" alt="The Movie Database (TMDB)" />
            </a>
            This product uses the TMDB API but is not endorsed or certified by TMDB.
          </p>
        )}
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
