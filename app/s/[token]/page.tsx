import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getShared } from '@/lib/items.ts';
import { topicColor } from '@/lib/topics.ts';
import { uiLanguage } from '@/lib/session.ts';
import { dirOf, strings } from '@/lib/i18n/index.ts';
import { Icon } from '@/app/_components/Icon.tsx';
import { Logo } from '@/app/_components/Logo.tsx';
import { Thumb } from '@/app/_components/Thumb.tsx';
import { Credit } from '@/app/_components/Credit.tsx';
import { isRtl } from '@/lib/ai.ts';
import { labels } from '@/lib/labels.ts';
import { isHttp } from '@/app/_components/format.ts';
import { SOURCE_URL } from '@/lib/config.ts';
import { checklistOf, placesOf, recipeOf } from '@/lib/extras.ts';
import { CatalogSection } from '@/app/_components/CatalogSection.tsx';
import { ChecklistSection, PlacesSection, RecipeSection } from '@/app/_components/Extras.tsx';
import { AiContentNote } from '@/app/_components/AiContentNote.tsx';

// The public page behind a share link. No sign-in: the random token in the address is the key.
// It shows only the public parts of an item (see getShared).

type Props = { params: Promise<{ token: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const item = await getShared((await params).token);
  if (!item) return { title: 'SiftLater' };
  const title = item.title ?? strings(await uiLanguage()).share.shared;
  // Link previews in chat apps use these. Stored screenshots stay out of the preview.
  return {
    title,
    description: item.summary ?? undefined,
    openGraph: { title, description: item.summary ?? undefined, images: item.thumbnail ? [item.thumbnail] : undefined, siteName: 'SiftLater' },
  };
}

export default async function SharedPage({ params }: Props) {
  const { token } = await params;
  const item = await getShared(token);
  if (!item) notFound();
  // A visitor is not signed in: the words around the item are in this SiftLater's default language.
  const uiLang = await uiLanguage();
  const ui = strings(uiLang);
  const c = topicColor(item.topic, item.topic_color);
  const kind = ui.kinds[item.kind] ?? item.kind;
  const title = item.title ?? ui.common.untitled;
  const t = labels(item.lang);
  const recipe = recipeOf(item.extras);
  const places = placesOf(item.extras);
  const checklist = checklistOf(item.extras);

  return (
    <div className="page">
      {/* The page follows the item's language: right to left for Hebrew, Arabic and the like. */}
      <div className="wrap wrap--item" lang={item.lang ?? undefined} dir={item.lang ? (isRtl(item.lang) ? 'rtl' : 'ltr') : undefined}>
        <header className="bar bar--item" lang={uiLang} dir={dirOf(uiLang)} data-ui>
          <div className="brand">
            <Logo />
            <span className="brand__name">Sift<span>Later</span></span>
          </div>
          {isHttp(item.url) && (
            <div className="bar__actions">
              <a className="btn btn--cta" href={item.url} target="_blank" rel="noopener noreferrer">
                <span>{ui.common.open}{ui.common.openRest}</span>
                <Icon name="external" />
              </a>
            </div>
          )}
        </header>

        <section className="hero">
          <div className="hero__media">
            <Thumb item={item} contain={item.has_image} iconSize={40} imageSrc={`/s/${token}/image`}>
              {item.source && <span className="pill pill--dark pill--tl pill--lg">{item.source}</span>}
              {item.length && <span className="pill pill--light pill--br pill--lg">{item.length}</span>}
            </Thumb>
          </div>
          <div className="hero__text">
            <div className="hero__meta">
              {item.topic && (
                <span className="topic-pill" style={{ background: c.tint }}>
                  <span className="dot" style={{ background: c.dot }} aria-hidden="true" />
                  <span dir="auto">{item.topic}</span>
                </span>
              )}
              <span className="hero__kind">{kind}</span>
              {item.author && <span dir="auto">{item.author}</span>}
            </div>
            <h1 dir="auto">{title}</h1>
          </div>
        </section>

        <article className="main">
          {item.summary && (
            <section className="panel">
              <h2 className="eyebrow">{t.summary}</h2>
              <p className="summary" dir="auto">{item.summary}</p>
            </section>
          )}

          {/* The same enrichment sections as the item page, in the same order. */}
          {checklist ? (
            <ChecklistSection checklist={checklist} t={t} scope={'share-' + token} />
          ) : item.takeaways.length > 0 && (
            <section className="takes">
              <h2 className="eyebrow">{t.takeaways}</h2>
              <ol className="takes__grid">
                {item.takeaways.map((t, i) => (
                  <li key={i} className="take">
                    <span className="take__n" aria-hidden="true">{i + 1}</span>
                    <p dir="auto">{t}</p>
                  </li>
                ))}
              </ol>
            </section>
          )}

          {recipe && <RecipeSection recipe={recipe} t={t} scope={'share-' + token} />}
          {places.length > 0 && <PlacesSection places={places} t={t} />}
          <CatalogSection extras={item.extras} scope={'share-' + token} />

          {(item.summary || item.takeaways.length > 0 || checklist || recipe || places.length > 0) && (
            <AiContentNote url={item.url} />
          )}

          {item.transcript && (
            <details className="more">
              <summary>{ui.share.transcript}</summary>
              <div className="transcript" dir="auto" tabIndex={0}>{item.transcript}</div>
            </details>
          )}

          {item.tags.length > 0 && (
            <section className="panel panel--sm">
              <ul className="tags">
                {item.tags.map((t, i) => (
                  <li key={i} dir="auto">{t}</li>
                ))}
              </ul>
            </section>
          )}
        </article>

        <footer className="foot" lang={uiLang} dir={dirOf(uiLang)} data-ui>
          <p className="muted">{ui.share.summarized[0]}<a href={SOURCE_URL} target="_blank" rel="noopener">SiftLater</a>{ui.share.summarized[1]}</p>
          <Credit />
        </footer>
      </div>
    </div>
  );
}
