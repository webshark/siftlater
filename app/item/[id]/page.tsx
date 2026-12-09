import { Fragment, Suspense } from 'react';
import { notFound } from 'next/navigation';
import { archiveItem, changeTopic, markAsNew, remove, retry, saveNote, shareItem, snoozeItem } from '@/app/actions.ts';
import { requireUser, uiLanguage } from '@/lib/session.ts';
import { dirOf, strings, type Strings } from '@/lib/i18n/index.ts';
import { connects, itemPage, related, topics as getTopics, type Item } from '@/lib/items.ts';
import { CATEGORIES, savedAgo, topicColor } from '@/lib/topics.ts';
import { Icon } from '@/app/_components/Icon.tsx';
import { KeepButton } from '@/app/_components/KeepButton.tsx';
import { ListenButton } from '@/app/_components/ListenButton.tsx';
import { ShareButton, ShareLink } from '@/app/_components/ShareLink.tsx';
import { AutoRefresh } from '@/app/_components/AutoRefresh.tsx';
import { MarkViewed } from '@/app/_components/MarkViewed.tsx';
import { ItemLink } from '@/app/_components/ItemLink.tsx';
import { BackLink } from '@/app/_components/BackLink.tsx';
import { Embed } from '@/app/_components/Embed.tsx';
import { Credit } from '@/app/_components/Credit.tsx';
import { embedFor } from '@/lib/embed.ts';
import { siteUrl } from '@/lib/telegram.ts';
import { localDate, shortDate, timeZone } from '@/lib/when.ts';
import { Thumb } from '@/app/_components/Thumb.tsx';
import { isRtl } from '@/lib/ai.ts';
import { labels } from '@/lib/labels.ts';
import { sharing } from '@/lib/config.ts';
import { displayTitle, isHttp, lower } from '@/app/_components/format.ts';
import { checklistOf, factRows, placesOf, recipeOf, repoOf, repoUrl } from '@/lib/extras.ts';
import { eventOf, eventReminder } from '@/lib/enrichments/event.ts';
import { dealReminder, giftRecipient } from '@/lib/enrichments/source.ts';
import { CatalogSection } from '@/app/_components/CatalogSection.tsx';
import { ChecklistSection, PlacesSection, RecipeSection } from '@/app/_components/Extras.tsx';
import { AiContentNote } from '@/app/_components/AiContentNote.tsx';

export const maxDuration = 300;

export default async function ItemPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const uiLang = await uiLanguage();
  const ui = strings(uiLang);
  const ti = ui.item;
  const ago = (iso: string) => savedAgo(iso, undefined, ui);
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) notFound();
  // The main part comes from the cache when it can (a new item is put there as soon as it is ready), so
  // the page does not wait for the database. An item still being worked on, or failed, is always read fresh.
  const page = await itemPage(user.id, id);
  if (!page) notFound();
  const found = page.item;

  // Opening an item is what marks it viewed. The page shows it as viewed straight away; the record itself is
  // made from the browser once the page is on screen (<MarkViewed>), so merely preparing the page ahead of
  // time (when a link is hovered) does not count as reading it.
  const justViewed = found.viewed_at === null;
  const item = justViewed ? { ...found, viewed_at: new Date().toISOString() } : found;
  // A saved account: its card leads the page, and its text is only the card again.
  const account = item.extras?.find(e => e.type === 'profile');
  const transcript = page.content?.trim() && !account ? page.content : null;

  const c = topicColor(item.topic, item.topic_color);
  const title = displayTitle(item, ui);
  const kind = (account && ui.kinds.profile) || (ui.kinds[item.kind] ?? item.kind);
  const pending = item.status === 'pending' && !item.stale;
  const failed = item.status === 'failed' || item.stale;
  const hasImage = item.has_image;
  const t = labels(item.lang);
  const recipe = recipeOf(item.extras);
  const places = placesOf(item.extras);
  const checklist = checklistOf(item.extras);
  // Videos, posts and audio from sites with their own player can be played right here.
  const embed = item.status === 'ready' ? embedFor(item.url, new URL(siteUrl()).hostname) : null;
  const isVideo = item.kind === 'video' || item.kind === 'short' || embed?.shape === 'wide' || embed?.shape === 'tall';
  const markAsNewLabel = isVideo ? ti.markUnwatched : ti.markUnread;
  const poster = (
    <Thumb item={item} contain={hasImage} working={pending} iconSize={40}>
      {item.source && <span className="pill pill--dark pill--tl pill--lg">{item.source}</span>}
      {item.length && <span className="pill pill--light pill--br pill--lg">{item.length}</span>}
    </Thumb>
  );
  const snoozed = item.snooze_until && new Date(item.snooze_until) > new Date() ? item.snooze_until : null;
  const relevance = connects(item);
  const spoken = [title, item.summary, item.takeaways.length && !account ? `Takeaways. ${item.takeaways.join('. ')}` : '', relevance]
    .filter(Boolean)
    .join('\n\n');
  // The earliest snooze is tomorrow, the latest a year out (the same limits the server checks).
  const tz = timeZone(user.timezone);
  const event = eventOf(item.extras);
  const reminder = event && eventReminder(event, tz);
  const deal = item.extras?.find(e => e.type === 'deal');
  const discountReminder = deal && dealReminder(deal);
  const recipient = item.url && giftRecipient(item.note);
  const day = (n: number) => localDate(new Date(Date.now() + n * 86_400_000), tz);

  return (
    <div className="page">
      {pending && <AutoRefresh busy />}
      {justViewed && <MarkViewed id={item.id} />}
      {/* The page follows the item's language: right to left for Hebrew, Arabic and the like, left to right for
          the rest, whatever the interface's. The bar and the footer keep the interface's own direction. */}
      <div className="wrap wrap--item" lang={item.lang ?? undefined} dir={item.lang ? (isRtl(item.lang) ? 'rtl' : 'ltr') : undefined}>
        <header className="bar bar--item" lang={uiLang} dir={dirOf(uiLang)} data-ui>
          <BackLink className="btn btn--soft back">
            <Icon name="back" size={18} />
            <span className="back__text">{ui.common.back}</span>
          </BackLink>
          <div className="bar__actions">
            <form action={markAsNew} className="hide-phone">
              <input type="hidden" name="id" value={item.id} />
              <button type="submit" className="btn btn--soft">
                <Icon name="again" />
                <span>{markAsNewLabel}</span>
              </button>
            </form>
            {item.summary && <span className="hide-phone"><ListenButton text={spoken} lang={item.lang} /></span>}
            <KeepButton id={item.id} kept={item.kept} t={ui.controls} />
            {/* Icon only on phones, where the bar has no room for another word. */}
            <form action={archiveItem}>
              <input type="hidden" name="id" value={item.id} />
              <input type="hidden" name="archived" value={String(!item.archived_at)} />
              <button
                type="submit"
                className={`btn btn--soft icon-phone${item.archived_at ? ' btn--on' : ''}`}
                aria-pressed={Boolean(item.archived_at)}
                title={item.archived_at ? ti.archivedTitle : ti.archive}
              >
                <Icon name="archive" />
                <span>{item.archived_at ? ui.common.archived : ti.archive}</span>
              </button>
            </form>
            {item.status === 'ready' && sharing() && (
              <ShareButton url={item.share_token ? `${siteUrl()}/s/${item.share_token}` : null} title={title} />
            )}
            {isHttp(item.url) && (
              <a className="btn btn--cta" href={item.url} target="_blank" rel="noopener noreferrer">
                {/* On phones only "Open" is shown, so the bar stays on one line. */}
                <span>{ui.common.open}<span className="narrow-hide">{ui.common.openRest}</span></span>
                <Icon name="external" />
              </a>
            )}
          </div>
        </header>

        <section className="hero">
          <div className="hero__media">
            {embed ? (
              <Embed embed={embed} title={title}>
                {poster}
              </Embed>
            ) : (
              poster
            )}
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
              <span>{ui.time.saved(ago(item.created_at))}</span>
            </div>
            <h1 dir="auto">{title}</h1>
            {item.note && (
              <p className="note note--lg" dir="auto">
                <span className="note__label">{ui.common.yourNote}</span>
                {item.note}
              </p>
            )}
          </div>
        </section>

        <div className="cols">
          <article className="main">
            {account && <CatalogSection extras={[account]} scope={'item-' + item.id} />}
            <section className="panel">
              <h2 className="eyebrow">{t.summary}</h2>
              {item.summary ? (
                <p className="summary" dir="auto">{item.summary}</p>
              ) : pending ? (
                <p className="status status--lg" role="status">
                  <span className="status__dot" aria-hidden="true" />
                  {ti.stillReading}
                </p>
              ) : failed ? (
                <div className="fail fail--lg">
                  <p dir="auto">{item.stale ? ui.common.interrupted : item.error || ui.common.couldNotRead}</p>
                  <form action={retry}>
                    <input type="hidden" name="id" value={item.id} />
                    <button type="submit" className="btn btn--white">{item.error?.includes('no subtitles') ? ui.common.watchVideo : ui.common.retry}</button>
                  </form>
                </div>
              ) : (
                <p className="muted">{ti.noSummary}</p>
              )}
            </section>

            {/* A checklist holds the same points in full, to tick off: it takes the takeaways' place. */}
            {checklist ? (
              <ChecklistSection checklist={checklist} t={t} scope={'item-' + item.id} />
            ) : item.takeaways.length > 0 && !account && (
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

            {recipe && <RecipeSection recipe={recipe} t={t} scope={'item-' + item.id} />}
            {places.length > 0 && <PlacesSection places={places} t={t} />}
            <CatalogSection extras={account ? item.extras?.filter(e => e !== account) ?? null : item.extras} scope={'item-' + item.id} />
            {recipient && (
              <section className="panel">
                <h2 className="eyebrow">{ti.giftIdea}</h2>
                <p dir="auto">{ti.giftFor(recipient)}</p>
              </section>
            )}

            {/* Only with goals or imported notes, and only when the item connects to them. */}
            {relevance && (
              <section className="connects on-dark">
                <span className="connects__blob" aria-hidden="true" />
                <h2>{t.connects}</h2>
                {item.score && <p className="connects__score">{t.matters(item.score)}</p>}
                <p className="connects__body" dir="auto">{relevance}</p>
                {item.related_notes.length > 0 && (
                  <div className="connects__notes">
                    <span>{ti.fromNotes}</span>
                    {item.related_notes.map((n, i) => (
                      <span key={i} className="chip-white" dir="auto">{n}</span>
                    ))}
                  </div>
                )}
              </section>
            )}

            {(item.summary || item.takeaways.length > 0 || checklist || recipe || places.length > 0 || relevance) && (
              <AiContentNote url={item.url} />
            )}

            {transcript && (
              <details className="more">
                <summary>{ti.transcript}</summary>
                <div className="transcript" dir="auto" tabIndex={0}>{transcript}</div>
              </details>
            )}

            <section className="panel" lang={uiLang} dir={dirOf(uiLang)} data-ui>
              <form action={saveNote} className="notes">
                <label className="eyebrow" htmlFor="note">{ti.note}</label>
                <textarea id="note" name="note" className="field" rows={3} maxLength={2000} dir="auto" defaultValue={item.note ?? ''} placeholder={ti.notePlaceholder} />
                <div>
                  <input type="hidden" name="id" value={item.id} />
                  <button type="submit" className="btn btn--dark">{ti.saveNote}</button>
                </div>
              </form>
            </section>

            {item.summary && (
              <div className="show-phone">
                <ListenButton text={spoken} lang={item.lang} className="btn btn--white btn--block" />
              </div>
            )}

            <form action={markAsNew} className="show-phone">
              <input type="hidden" name="id" value={item.id} />
              <button type="submit" className="btn btn--white btn--block">
                <Icon name="again" />
                <span>{markAsNewLabel}</span>
              </button>
            </form>

            <details className="danger" lang={uiLang} dir={dirOf(uiLang)} data-ui>
              <summary>{ti.deleteTitle}</summary>
              <form action={remove}>
                <p>{ti.deleteText}</p>
                <input type="hidden" name="id" value={item.id} />
                <button type="submit" className="btn btn--danger">{ti.deleteButton}</button>
              </form>
            </details>
          </article>

          {/* The side panels are the interface's own controls, in its language and direction. */}
          <aside className="side" lang={uiLang} dir={dirOf(uiLang)} data-ui>
            <section className="panel panel--sm">
              <h2 className="eyebrow">{ti.details}</h2>
              <dl className="facts">
                {item.source && (<><dt>{ti.source}</dt><dd dir="auto">{item.source}</dd></>)}
                {item.author && !account && (<><dt>{ti.author}</dt><dd dir="auto">{item.author}</dd></>)}
                {item.length && (
                  <>
                    <dt>{item.kind === 'repo' ? ti.repo : ti.length}</dt>
                    <dd dir="auto">
                      {/* A repository's own page, so it is one tap from the details. */}
                      {item.kind === 'repo' && repoUrl(repoOf(item.extras))
                        ? <a href={repoUrl(repoOf(item.extras))!} target="_blank" rel="noopener noreferrer">{item.length}</a>
                        : item.length}
                    </dd>
                  </>
                )}
                {/* Facts from enrichments (lib/extras.ts), such as a repository's stars. */}
                {(item.extras ?? []).filter(e => e.type === 'repo').flatMap(factRows).map((r, i) => (
                  <Fragment key={i}>
                    <dt className="fact-label">{r.icon && <Icon name={r.icon} size={14} />}{r.label}</dt>
                    <dd>{isHttp(r.href ?? null) ? <a href={r.href} target="_blank" rel="noopener noreferrer">{r.value}</a> : r.value}</dd>
                  </Fragment>
                ))}
                <dt>{ti.saved}</dt>
                <dd>{ago(item.created_at)}</dd>
                <dt>{ti.status}</dt>
                <dd>
                  {pending ? ti.beingRead : failed ? ti.notRead : justViewed ? ti.viewedNow : ui.time.viewed(ago(item.viewed_at!))}
                </dd>
              </dl>
              {item.tags.length > 0 && (
                <ul className="tags">
                  {item.tags.map((t, i) => (
                    <li key={i} dir="auto">{t}</li>
                  ))}
                </ul>
              )}
              {item.status === 'ready' && (
                <form action={changeTopic} className="later">
                  <input type="hidden" name="id" value={item.id} />
                  <label className="eyebrow" htmlFor="topic">{ti.category}</label>
                  {/* A plain field with suggestions: pick one in use or type a new one. */}
                  <input id="topic" className="field" name="topic" list="topics" required maxLength={40} defaultValue={item.topic ?? ''} autoComplete="off" dir="auto" />
                  {/* The suggestions arrive a moment after the page; the field works without them. */}
                  <Suspense fallback={<datalist id="topics">{CATEGORIES.map((t) => <option key={t} value={t} />)}</datalist>}>
                    <TopicSuggestions uid={user.id} />
                  </Suspense>
                  <button type="submit" className="btn btn--soft">{ti.changeCategory}</button>
                </form>
              )}
            </section>

            {item.status === 'ready' && sharing() && (
              <section className="panel panel--sm" id="share">
                <h2 className="eyebrow">{ti.share}</h2>
                {item.share_token ? (
                  <>
                    <p className="muted">{ti.shareOn(Boolean(transcript && ['video', 'short', 'post'].includes(item.kind)))}{hasImage && (item.share_include_screenshot ? ti.screenshotIn : ti.screenshotOut)}</p>
                    <ShareLink url={`${siteUrl()}/s/${item.share_token}`} title={title} />
                  </>
                ) : (
                  <p className="muted">{ti.shareOff}</p>
                )}
                <form action={shareItem}>
                  <input type="hidden" name="id" value={item.id} />
                  <input type="hidden" name="shared" value={String(!item.share_token)} />
                  {item.share_token ? (
                    <button type="submit" className="linklike">{ti.stopSharing}</button>
                  ) : (
                    <>
                      {hasImage && (
                        <label className="share-screenshot">
                          <input type="checkbox" name="includeScreenshot" value="true" />
                          {ti.includeScreenshot}
                        </label>
                      )}
                      <button type="submit" className="btn btn--dark">{ti.createLink}</button>
                    </>
                  )}
                </form>
              </section>
            )}

            <section className="panel panel--sm">
              <h2 className="eyebrow">{ti.later}</h2>
              {item.archived_at ? (
                <p className="muted">{ui.time.archived(ago(item.archived_at))}</p>
              ) : snoozed ? (
                <p className="muted">{ti.backOn(shortDate(snoozed, tz, ui.locale))}</p>
              ) : null}
              {reminder && reminder >= day(1) && reminder <= day(365) && (
                <form action={snoozeItem}>
                  <input type="hidden" name="id" value={item.id} />
                  <input type="hidden" name="until" value={reminder} />
                  <button type="submit" className="btn btn--soft">{ti.remindEvent}</button>
                </form>
              )}
              {discountReminder && discountReminder >= day(1) && discountReminder <= day(365) && (
                <form action={snoozeItem}>
                  <input type="hidden" name="id" value={item.id} />
                  <input type="hidden" name="until" value={discountReminder} />
                  <button type="submit" className="btn btn--soft">{ti.remindDeal}</button>
                </form>
              )}
              <form action={snoozeItem} className="later">
                <input type="hidden" name="id" value={item.id} />
                <label className="sr-only" htmlFor="until">{ti.bringBack}</label>
                <input id="until" className="field" type="date" name="until" required min={day(1)} max={day(365)} defaultValue={day(7)} />
                <button type="submit" className="btn btn--dark">{ti.remindMe}</button>
              </form>
              <form action={archiveItem}>
                <input type="hidden" name="id" value={item.id} />
                <input type="hidden" name="archived" value={String(!item.archived_at)} />
                <button type="submit" className="linklike">{item.archived_at ? ti.unarchive : ti.archiveIt}</button>
              </form>
            </section>

            {/* Loaded after the main part, so a slow lookup here never holds up the page. */}
            <Suspense fallback={null}>
              <RelatedPanel uid={user.id} item={item} t={ui} />
            </Suspense>
          </aside>
        </div>
        <footer className="foot" dir={dirOf(uiLang)} data-ui>
          <Credit />
        </footer>
      </div>
    </div>
  );
}

/** Other saved things in the same category. Its own lookup, streamed in after the page. */
async function RelatedPanel({ uid, item, t }: { uid: number; item: Item; t: Strings }) {
  const more = await related(uid, item);
  if (!more.length) return null;
  return (
    <section className="panel panel--sm">
      <h2 className="eyebrow">{t.item.related}</h2>
      <ul className="rels">
        {more.map((r) => (
          <li key={r.id}>
            <ItemLink className="rel" href={`/item/${r.id}`}>
              <span className="rel__thumb"><Thumb item={r} iconSize={28} /></span>
              <span className="rel__text">
                <span className="rel__meta">{t.kinds[r.kind] ?? r.kind}, {lower(savedAgo(r.created_at, undefined, t))}</span>
                <span className="rel__title" dir="auto">{displayTitle(r, t)}</span>
              </span>
            </ItemLink>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The categories in use, plus the starter ones, as suggestions for the Category field. */
async function TopicSuggestions({ uid }: { uid: number }) {
  const inUse = await getTopics(uid);
  return (
    <datalist id="topics">
      {[...new Set([...inUse.map((t) => t.topic), ...CATEGORIES])].map((t) => (
        <option key={t} value={t} />
      ))}
    </datalist>
  );
}
