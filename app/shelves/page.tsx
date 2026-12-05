import type { ReactNode } from 'react';
import { requireUser } from '@/lib/session.ts';
import { shelfItems, type Item } from '@/lib/items.ts';
import { shelves } from '@/lib/shelves.ts';
import { localDate, timeZone } from '@/lib/when.ts';
import { mapsLink } from '@/lib/extras.ts';
import { coverUrl } from '@/lib/enrichments/catalog.ts';
import { detailHeadings } from '@/lib/enrichments/details.ts';
import { Icon, type IconName } from '@/app/_components/Icon.tsx';
import { Thumb } from '@/app/_components/Thumb.tsx';
import { Art } from '@/app/_components/Art.tsx';
import { Countdown } from '@/app/_components/Countdown.tsx';
import { DateTile } from '@/app/_components/CatalogSection.tsx';
import { ItemLink } from '@/app/_components/ItemLink.tsx';
import { displayTitle } from '@/app/_components/format.ts';

export const metadata = { title: 'Shelves · SiftLater' };

const PAST = { Event: 'Happened', 'Deal ends': 'Expired', 'Apply by': 'Closed' } as const;

/** One saved thing on a shelf: its picture (a cover, else the item's own tile), its name and a line about it. */
function ShelfCard({ item, image, shape = 'poster', name, meta }: {
  item: Item; image?: string | null; shape?: 'poster' | 'square'; name: string; meta?: ReactNode;
}) {
  return (
    <ItemLink className="shelf-card" href={`/item/${item.id}`}>
      <span className={`shelf-card__pic shelf-card__pic--${image ? shape : 'tile'}`}>
        {image ? <Art src={image} shape={shape} /> : <Thumb item={item} iconSize={32} />}
      </span>
      <span className="shelf-card__text">
        <b dir="auto">{name}</b>
        {meta && <span className="muted" dir="auto">{meta}</span>}
      </span>
    </ItemLink>
  );
}

function Shelf({ id, icon, title, count, children }: { id: string; icon: IconName; title: string; count: number; children: ReactNode }) {
  return (
    <section className="shelf" id={id} aria-labelledby={`${id}-h`}>
      <h2 className="shelf__title" id={`${id}-h`}>
        <span className="extra-badge"><Icon name={icon} /></span>
        {title}
        <span className="chip__n">{count}</span>
      </h2>
      {children}
    </section>
  );
}

export default async function ShelvesPage() {
  const user = await requireUser();
  const s = shelves(await shelfItems(user.id), localDate(new Date(), timeZone(user.timezone)));
  const nav: [string, string, number][] = [
    ['coming-up', 'Coming up', s.comingUp.length],
    ['cookbook', 'Cookbook', s.cookbook.length],
    ['reading', 'Reading list', s.reading.length],
    ['watch', 'Watch and listen', s.media.length],
    ['places', 'Places', s.places.reduce((n, a) => n + a.places.length, 0) + s.trips.length],
  ];
  const shown = nav.filter(([, , n]) => n > 0);

  return (
    <div className="page">
      <div className="wrap">
        <header className="bar bar--item">
          <a className="btn btn--soft back" href="/">
            <Icon name="back" size={18} />
            <span className="back__text">Back</span>
          </a>
        </header>
        <section className="head">
          <h1>Shelves</h1>
          <p>Your saves, sorted by what they are.</p>
        </section>

        {shown.length === 0 ? (
          <div className="empty">
            <h2>Nothing on your shelves yet</h2>
            <p>Recipes, books, films, places and dates from your saves gather here.</p>
          </div>
        ) : (
          <nav className="topics" aria-label="Shelves">
            {shown.map(([id, label, n]) => (
              <a key={id} className="chip" href={`#${id}`} style={{ '--tint': '#ECEAF5' } as React.CSSProperties}>
                <span>{label}</span>
                <span className="chip__n">{n}</span>
              </a>
            ))}
          </nav>
        )}

        {s.comingUp.length > 0 && (
          <Shelf id="coming-up" icon="calendar" title="Coming up" count={s.comingUp.length}>
            <ul className="shelf-dates">
              {s.comingUp.map((d, i) => (
                <li key={i}>
                  <DateTile at={d.at} />
                  <ItemLink className="shelf-dates__text" href={`/item/${d.item.id}`}>
                    <span className="eyebrow">{d.what}</span>
                    <b dir="auto">{d.name}</b>
                    <span className="muted" dir="auto">{displayTitle(d.item)}</span>
                  </ItemLink>
                  <Countdown at={d.at} end={d.end} past={PAST[d.what]} />
                </li>
              ))}
            </ul>
          </Shelf>
        )}

        {s.cookbook.length > 0 && (
          <Shelf id="cookbook" icon="utensils" title="Cookbook" count={s.cookbook.length}>
            <div className="shelf-grid">
              {s.cookbook.map(({ item, recipe }, i) => (
                <ShelfCard key={i} item={item} name={recipe.name ?? displayTitle(item)}
                  meta={[recipe.time, recipe.servings && `Serves ${recipe.servings}`, `${recipe.ingredients.length} ingredients`].filter(Boolean).join(' · ')} />
              ))}
            </div>
          </Shelf>
        )}

        {s.reading.length > 0 && (
          <Shelf id="reading" icon="book" title="Reading list" count={s.reading.length}>
            <div className="shelf-grid">
              {s.reading.map(({ item, book }, i) => (
                <ShelfCard key={i} item={item} image={coverUrl(book)} name={book.name} meta={book.authors.join(', ')} />
              ))}
            </div>
          </Shelf>
        )}

        {s.media.length > 0 && (
          <Shelf id="watch" icon="film" title="Watch and listen" count={s.media.length}>
            <div className="shelf-grid">
              {s.media.map(({ item, detail }, i) => (
                <ShelfCard key={i} item={item} image={detail.image} shape={detail.type === 'movie' ? 'poster' : 'square'}
                  name={detail.name} meta={detailHeadings[detail.type]} />
              ))}
            </div>
          </Shelf>
        )}

        {(s.places.length > 0 || s.trips.length > 0) && (
          <Shelf id="places" icon="pin" title="Places" count={nav[4][2]}>
            {s.places.map(({ area, places }) => (
              <div key={area} className="shelf-area">
                <h3 dir="auto">{area}</h3>
                <ul className="shelf-places">
                  {places.map(({ item, place }, i) => (
                    <li key={i}>
                      <a className="shelf-places__name" href={mapsLink(place)} target="_blank" rel="noopener noreferrer" dir="auto">
                        <Icon name="pin" size={14} />{place.name}
                      </a>
                      <ItemLink className="shelf-places__from" href={`/item/${item.id}`}>
                        {place.kind && <>{place.kind[0].toUpperCase() + place.kind.slice(1)} · </>}from {displayTitle(item)}
                      </ItemLink>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
            {s.trips.length > 0 && (
              <div className="shelf-area">
                <h3>Trips</h3>
                <div className="shelf-grid">
                  {s.trips.map(({ item, itinerary }, i) => (
                    <ShelfCard key={i} item={item} name={displayTitle(item)}
                      meta={`${itinerary.days.length} ${itinerary.days.length === 1 ? 'day' : 'days'}`} />
                  ))}
                </div>
              </div>
            )}
          </Shelf>
        )}
      </div>
    </div>
  );
}
