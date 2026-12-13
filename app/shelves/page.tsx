import type { ReactNode } from 'react';
import { requireUser, uiText } from '@/lib/session.ts';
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

export const generateMetadata = async () => ({ title: `${(await uiText()).shelves.title} · SiftLater` });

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
  const ui = await uiText();
  const t = ui.shelves;
  const title = (item: Item) => displayTitle(item, ui);
  const s = shelves(await shelfItems(user.id), localDate(new Date(), timeZone(user.timezone)));
  const nav: [string, string, number][] = [
    ['coming-up', t.comingUp, s.comingUp.length],
    ['cookbook', t.cookbook, s.cookbook.length],
    ['reading', t.reading, s.reading.length],
    ['watch', t.watch, s.media.length],
    ['places', t.places, s.places.reduce((n, a) => n + a.places.length, 0) + s.trips.length],
    ['toolbox', t.toolbox, s.toolbox.length],
    ['guides', t.guides, s.guides.length],
    ['copy', t.copy, s.copy.length],
  ];
  const shown = nav.filter(([, , n]) => n > 0);

  return (
    <div className="page">
      <div className="wrap">
        <header className="bar bar--item">
          <a className="btn btn--soft back" href="/">
            <Icon name="back" size={18} />
            <span className="back__text">{ui.common.back}</span>
          </a>
        </header>
        <section className="head">
          <h1>{t.title}</h1>
          <p>{t.sub}</p>
        </section>

        {shown.length === 0 ? (
          <div className="empty">
            <h2>{t.emptyTitle}</h2>
            <p>{t.emptyText}</p>
          </div>
        ) : (
          <nav className="topics" aria-label={t.title}>
            {shown.map(([id, label, n]) => (
              <a key={id} className="chip" href={`#${id}`} style={{ '--tint': '#ECEAF5' } as React.CSSProperties}>
                <span>{label}</span>
                <span className="chip__n">{n}</span>
              </a>
            ))}
          </nav>
        )}

        {s.comingUp.length > 0 && (
          <Shelf id="coming-up" icon="calendar" title={t.comingUp} count={s.comingUp.length}>
            <ul className="shelf-dates">
              {s.comingUp.map((d, i) => (
                <li key={i}>
                  <DateTile at={d.at} />
                  <ItemLink className="shelf-dates__text" href={`/item/${d.item.id}`}>
                    <span className="eyebrow">{t.what[d.what] ?? d.what}</span>
                    <b dir="auto">{d.name}</b>
                    <span className="muted" dir="auto">{title(d.item)}</span>
                  </ItemLink>
                  <Countdown at={d.at} end={d.end} past={t.past[d.what]} />
                </li>
              ))}
            </ul>
          </Shelf>
        )}

        {s.cookbook.length > 0 && (
          <Shelf id="cookbook" icon="utensils" title={t.cookbook} count={s.cookbook.length}>
            <div className="shelf-grid">
              {s.cookbook.map(({ item, recipe }, i) => (
                <ShelfCard key={i} item={item} name={recipe.name ?? title(item)}
                  meta={[recipe.time, recipe.servings && t.serves(recipe.servings), t.ingredients(recipe.ingredients.length)].filter(Boolean).join(' · ')} />
              ))}
            </div>
          </Shelf>
        )}

        {s.reading.length > 0 && (
          <Shelf id="reading" icon="book" title={t.reading} count={s.reading.length}>
            <div className="shelf-grid">
              {s.reading.map(({ item, book, detail }, i) => book ? (
                <ShelfCard key={i} item={item} image={coverUrl(book)} name={book.name} meta={book.authors.join(', ')} />
              ) : (
                <ShelfCard key={i} item={item} name={detail?.name || title(item)} meta={detail && t.readKinds[detail.type]} />
              ))}
            </div>
          </Shelf>
        )}

        {s.media.length > 0 && (
          <Shelf id="watch" icon="film" title={t.watch} count={s.media.length}>
            <div className="shelf-grid">
              {s.media.map(({ item, detail }, i) => (
                <ShelfCard key={i} item={item} image={detail.image} shape={detail.type === 'movie' ? 'poster' : 'square'}
                  name={detail.name} meta={detailHeadings[detail.type]} />
              ))}
            </div>
          </Shelf>
        )}

        {(s.places.length > 0 || s.trips.length > 0) && (
          <Shelf id="places" icon="pin" title={t.places} count={nav[4][2]}>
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
                        {place.kind && ui.locale.startsWith('en') && <>{place.kind[0].toUpperCase() + place.kind.slice(1)} · </>}{t.from(title(item))}
                      </ItemLink>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
            {s.trips.length > 0 && (
              <div className="shelf-area">
                <h3>{t.trips}</h3>
                <div className="shelf-grid">
                  {s.trips.map(({ item, itinerary }, i) => (
                    <ShelfCard key={i} item={item} name={title(item)}
                      meta={t.days(itinerary.days.length)} />
                  ))}
                </div>
              </div>
            )}
          </Shelf>
        )}

        {s.toolbox.length > 0 && (
          <Shelf id="toolbox" icon="package" title={t.toolbox} count={s.toolbox.length}>
            <div className="shelf-grid">
              {s.toolbox.map(({ item, kind, name, image }, i) => (
                <ShelfCard key={i} item={item} image={image} shape="square" name={name} meta={t.toolKinds[kind]} />
              ))}
            </div>
          </Shelf>
        )}

        {s.guides.length > 0 && (
          <Shelf id="guides" icon="steps" title={t.guides} count={s.guides.length}>
            <div className="shelf-grid">
              {s.guides.map(({ item, kind, name, steps }, i) => (
                <ShelfCard key={i} item={item} name={name || title(item)} meta={t.guideSteps[kind](steps)} />
              ))}
            </div>
          </Shelf>
        )}

        {s.copy.length > 0 && (
          <Shelf id="copy" icon="code" title={t.copy} count={s.copy.length}>
            <div className="shelf-grid">
              {s.copy.map(({ item, prompts, snippets }, i) => (
                <ShelfCard key={i} item={item} name={title(item)}
                  meta={[prompts && t.copyCount.prompts(prompts), snippets && t.copyCount.snippets(snippets)].filter(Boolean).join(' · ')} />
              ))}
            </div>
          </Shelf>
        )}
      </div>
    </div>
  );
}
