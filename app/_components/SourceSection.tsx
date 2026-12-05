import type { Extra, PlaceExtra } from '@/lib/extras.ts';
import { mapsLink, placeExtra } from '@/lib/extras.ts';
import { sourceHeadings, type SourceExtra } from '@/lib/enrichments/source.ts';
import { CopyExcerpt } from './CopyExcerpt';
import { TickList } from './TickList';
import { Countdown } from './Countdown';
import { dayText } from '@/lib/when.ts';

export function SourceSection({ extra, places, scope }: { extra: SourceExtra; places: PlaceExtra[]; scope: string }) {
  return (
    <section className="panel source-extra">
      <h2 className="eyebrow">{sourceHeadings[extra.type]}</h2>
      {extra.type === 'howto' || extra.type === 'workout' ? (
        <>
          {extra.name && <p dir="auto"><strong>{extra.name}</strong></p>}
          {extra.tools.length > 0 && <p dir="auto">{extra.type === 'workout' ? 'Equipment' : 'Tools'} · {extra.tools.join(', ')}</p>}
          {extra.materials.length > 0 && <p dir="auto">Materials · {extra.materials.join(', ')}</p>}
          <TickList items={extra.steps} storageKey={scope + ':' + extra.type} />
        </>
      ) : extra.type === 'itinerary' ? (
        <ol className="source-extra__list">
          {extra.days.map(({ day, stops }) => (
            <li key={day}>
              <strong dir="auto">{day}</strong>
              <ul>
                {stops.map(stop => {
                  const known = places.find(p => p.name.toLowerCase() === stop.toLowerCase());
                  const place = known ?? placeExtra({ name: stop });
                  return <li key={stop} dir="auto">{place
                    ? <a href={mapsLink(place)} target="_blank" rel="noopener noreferrer">{stop}</a>
                    : stop}</li>;
                })}
              </ul>
            </li>
          ))}
        </ol>
      ) : extra.type === 'deal' ? (
        <>
          <p dir="auto">{extra.offer}</p>
          {extra.expiry && (
            <p>Expires <time dateTime={extra.expiry}>{dayText(extra.expiry)}</time> <Countdown at={extra.expiry} past="Expired" /></p>
          )}
          {extra.code && <><code dir="ltr">{extra.code}</code> <CopyExcerpt text={extra.code} label="Copy code" /></>}
        </>
      ) : 'entries' in extra && (
        <ul className="source-extra__list">
          {extra.entries.map(({ text, attribution }, i) => (
            <li key={i}>
              {extra.type === 'quotes' || extra.type === 'claims' ? (
                <figure>
                  <blockquote dir="auto">{text}</blockquote>
                  {attribution && <figcaption dir="auto">{extra.type === 'claims' ? 'Cited in the item · ' : ''}{attribution}</figcaption>}
                </figure>
              ) : (
                <>
                  <pre dir={extra.type === 'snippets' ? 'ltr' : 'auto'}><code>{text}</code></pre>
                  <CopyExcerpt text={text} label={extra.type === 'snippets' ? 'Copy snippet' : 'Copy prompt'} />
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function isSourceExtra(extra: Extra): extra is SourceExtra {
  return !!extra && Object.hasOwn(sourceHeadings, extra.type);
}
