import { Fragment } from 'react';
import { factRows, type Extra } from '@/lib/extras.ts';
import { eventCalendar } from '@/lib/enrichments/event.ts';
import { isHttp } from './format.ts';

const headings = { model: 'Hugging Face model', book: 'Book details', tool: 'Featured tool', event: 'Event' };

export function CatalogSection({ extras }: { extras: Extra[] | null }) {
  return (extras ?? []).map((e, i) => {
    if (e.type !== 'model' && e.type !== 'book' && e.type !== 'tool' && e.type !== 'event') return null;
    return (
      <section key={i} className="panel">
        <h2 className="eyebrow">{headings[e.type]}</h2>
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
