import { Fragment, Suspense } from 'react';
import { notFound } from 'next/navigation';
import { archiveItem, changeTopic, markAsNew, remove, retry, saveNote, shareItem, snoozeItem } from '@/app/actions.ts';
import { requireUser } from '@/lib/session.ts';
import { connects, itemPage, related, topics as getTopics, type Item } from '@/lib/items.ts';
import { CATEGORIES, KIND_LABEL, savedAgo, topicColor } from '@/lib/topics.ts';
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
import { checklistOf, factRows, placesOf, recipeOf } from '@/lib/extras.ts';
import { eventOf, eventReminder } from '@/lib/enrichments/event.ts';
import { dealReminder, giftRecipient } from '@/lib/enrichments/source.ts';
import { CatalogSection } from '@/app/_components/CatalogSection.tsx';
import { ChecklistSection, PlacesSection, RecipeSection } from '@/app/_components/Extras.tsx';
import { AiContentNote } from '@/app/_components/AiContentNote.tsx';

export const maxDuration = 300;

export default async function ItemPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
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
  const transcript = page.content?.trim() ? page.content : null;

  const c = topicColor(item.topic, item.topic_color);
  const title = displayTitle(item);
  const kind = KIND_LABEL[item.kind] ?? item.kind;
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
  const markAsNewLabel = isVideo ? 'Mark as unwatched' : 'Mark as unread';
  const poster = (
    <Thumb item={item} contain={hasImage} working={pending} iconSize={40}>
      {item.source && <span className="pill pill--dark pill--tl pill--lg">{item.source}</span>}
      {item.length && <span className="pill pill--light pill--br pill--lg">{item.length}</span>}
    </Thumb>
  );
  const snoozed = item.snooze_until && new Date(item.snooze_until) > new Date() ? item.snooze_until : null;
  const relevance = connects(item);
  const spoken = [title, item.summary, item.takeaways.length ? `Takeaways. ${item.takeaways.join('. ')}` : '', relevance]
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
      {/* The page follows the item's language: right to left for Hebrew, Arabic and the like. */}
      <div className="wrap wrap--item" lang={item.lang ?? undefined} dir={isRtl(item.lang) ? 'rtl' : undefined}>
        <header className="bar bar--item" dir="ltr">
          <BackLink className="btn btn--soft back">
            <Icon name="back" size={18} />
            <span className="back__text">Back</span>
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
            <KeepButton id={item.id} kept={item.kept} />
            {/* Icon only on phones, where the bar has no room for another word. */}
            <form action={archiveItem}>
              <input type="hidden" name="id" value={item.id} />
              <input type="hidden" name="archived" value={String(!item.archived_at)} />
              <button
                type="submit"
                className={`btn btn--soft icon-phone${item.archived_at ? ' btn--on' : ''}`}
                aria-pressed={Boolean(item.archived_at)}
                title={item.archived_at ? 'Archived. Tap to take it out of Archive' : 'Archive'}
              >
                <Icon name="archive" />
                <span>{item.archived_at ? 'Archived' : 'Archive'}</span>
              </button>
            </form>
            {item.status === 'ready' && sharing() && (
              <ShareButton url={item.share_token ? `${siteUrl()}/s/${item.share_token}` : null} title={title} />
            )}
            {isHttp(item.url) && (
              <a className="btn btn--cta" href={item.url} target="_blank" rel="noopener noreferrer">
                {/* On phones only "Open" is shown, so the bar stays on one line. */}
                <span>Open<span className="narrow-hide"> original</span></span>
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
              <span>Saved {lower(savedAgo(item.created_at))}</span>
            </div>
            <h1 dir="auto">{title}</h1>
            {item.note && (
              <p className="note note--lg" dir="auto">
                <span className="note__label">Your note: </span>
                {item.note}
              </p>
            )}
          </div>
        </section>

        <div className="cols">
          <article className="main">
            <section className="panel">
              <h2 className="eyebrow">{t.summary}</h2>
              {item.summary ? (
                <p className="summary" dir="auto">{item.summary}</p>
              ) : pending ? (
                <p className="status status--lg" role="status">
                  <span className="status__dot" aria-hidden="true" />
                  Still reading this. Check back in a minute.
                </p>
              ) : failed ? (
                <div className="fail fail--lg">
                  <p dir="auto">{item.stale ? 'This has been working for a while and was probably interrupted.' : item.error || 'SiftLater could not read this one.'}</p>
                  <form action={retry}>
                    <input type="hidden" name="id" value={item.id} />
                    <button type="submit" className="btn btn--white">{item.error?.includes('no subtitles') ? 'Watch the video' : 'Retry'}</button>
                  </form>
                </div>
              ) : (
                <p className="muted">No summary yet.</p>
              )}
            </section>

            {/* A checklist holds the same points in full, to tick off: it takes the takeaways' place. */}
            {checklist ? (
              <ChecklistSection checklist={checklist} t={t} scope={'item-' + item.id} />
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

            {recipe && <RecipeSection recipe={recipe} t={t} scope={'item-' + item.id} />}
            {places.length > 0 && <PlacesSection places={places} t={t} />}
            <CatalogSection extras={item.extras} scope={'item-' + item.id} />
            {recipient && (
              <section className="panel">
                <h2 className="eyebrow">Gift idea</h2>
                <p dir="auto">For {recipient}</p>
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
                    <span>From your notes:</span>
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
                <summary>Show full transcript / text</summary>
                <div className="transcript" dir="auto" tabIndex={0}>{transcript}</div>
              </details>
            )}

            <section className="panel">
              <form action={saveNote} className="notes">
                <label className="eyebrow" htmlFor="note">Your note</label>
                <textarea id="note" name="note" className="field" rows={3} maxLength={2000} dir="auto" defaultValue={item.note ?? ''} placeholder="Why did you save this?" />
                <div>
                  <input type="hidden" name="id" value={item.id} />
                  <button type="submit" className="btn btn--dark">Save note</button>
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

            <details className="danger">
              <summary>Delete this item</summary>
              <form action={remove}>
                <p>This removes it from SiftLater for good.</p>
                <input type="hidden" name="id" value={item.id} />
                <button type="submit" className="btn btn--danger">Delete permanently</button>
              </form>
            </details>
          </article>

          <aside className="side">
            <section className="panel panel--sm">
              <h2 className="eyebrow">Details</h2>
              <dl className="facts">
                {item.source && (<><dt>Source</dt><dd>{item.source}</dd></>)}
                {item.author && (<><dt>Author</dt><dd>{item.author}</dd></>)}
                {item.length && (<><dt>{item.kind === 'repo' ? 'Repo' : 'Length'}</dt><dd>{item.length}</dd></>)}
                {/* Facts from enrichments (lib/extras.ts), such as a repository's stars. */}
                {(item.extras ?? []).filter(e => e.type === 'repo').flatMap(factRows).map((r, i) => (
                  <Fragment key={i}>
                    <dt className="fact-label">{r.icon && <Icon name={r.icon} size={14} />}{r.label}</dt>
                    <dd>{isHttp(r.href ?? null) ? <a href={r.href} target="_blank" rel="noopener noreferrer">{r.value}</a> : r.value}</dd>
                  </Fragment>
                ))}
                <dt>Saved</dt>
                <dd>{savedAgo(item.created_at)}</dd>
                <dt>Status</dt>
                <dd>
                  {pending ? 'Being read' : failed ? 'Could not be read' : justViewed ? 'Viewed just now' : `Viewed ${lower(savedAgo(item.viewed_at!))}`}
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
                  <label className="eyebrow" htmlFor="topic">Category</label>
                  {/* A plain field with suggestions: pick one in use or type a new one. */}
                  <input id="topic" className="field" name="topic" list="topics" required maxLength={40} defaultValue={item.topic ?? ''} autoComplete="off" dir="auto" />
                  {/* The suggestions arrive a moment after the page; the field works without them. */}
                  <Suspense fallback={<datalist id="topics">{CATEGORIES.map((t) => <option key={t} value={t} />)}</datalist>}>
                    <TopicSuggestions uid={user.id} />
                  </Suspense>
                  <button type="submit" className="btn btn--soft">Change category</button>
                </form>
              )}
            </section>

            {item.status === 'ready' && sharing() && (
              <section className="panel panel--sm" id="share">
                <h2 className="eyebrow">Share</h2>
                {item.share_token ? (
                  <>
                    <p className="muted">Anyone with this link can see the title, summary and takeaways{transcript && ['video', 'short', 'post'].includes(item.kind) ? ', and the transcript' : ''}. Your note and work notes stay private.{hasImage && (item.share_include_screenshot ? ' The screenshot is included.' : ' The screenshot stays private.')}</p>
                    <ShareLink url={`${siteUrl()}/s/${item.share_token}`} title={title} />
                  </>
                ) : (
                  <p className="muted">Make a public link to the summary. Your note and your work notes stay private.</p>
                )}
                <form action={shareItem}>
                  <input type="hidden" name="id" value={item.id} />
                  <input type="hidden" name="shared" value={String(!item.share_token)} />
                  {item.share_token ? (
                    <button type="submit" className="linklike">Stop sharing (the link stops working)</button>
                  ) : (
                    <>
                      {hasImage && (
                        <label className="share-screenshot">
                          <input type="checkbox" name="includeScreenshot" value="true" />
                          Include screenshot
                        </label>
                      )}
                      <button type="submit" className="btn btn--dark">Create public link</button>
                    </>
                  )}
                </form>
              </section>
            )}

            <section className="panel panel--sm">
              <h2 className="eyebrow">Later</h2>
              {item.archived_at ? (
                <p className="muted">Archived {lower(savedAgo(item.archived_at))}. It stays here and in search.</p>
              ) : snoozed ? (
                <p className="muted">Back in New on {shortDate(snoozed, tz)}.</p>
              ) : null}
              {reminder && reminder >= day(1) && reminder <= day(365) && (
                <form action={snoozeItem}>
                  <input type="hidden" name="id" value={item.id} />
                  <input type="hidden" name="until" value={reminder} />
                  <button type="submit" className="btn btn--soft">Remind me a week before the event</button>
                </form>
              )}
              {discountReminder && discountReminder >= day(1) && discountReminder <= day(365) && (
                <form action={snoozeItem}>
                  <input type="hidden" name="id" value={item.id} />
                  <input type="hidden" name="until" value={discountReminder} />
                  <button type="submit" className="btn btn--soft">Remind me the day before the deal expires</button>
                </form>
              )}
              <form action={snoozeItem} className="later">
                <input type="hidden" name="id" value={item.id} />
                <label className="sr-only" htmlFor="until">Bring it back on</label>
                <input id="until" className="field" type="date" name="until" required min={day(1)} max={day(365)} defaultValue={day(7)} />
                <button type="submit" className="btn btn--dark">Remind me</button>
              </form>
              <form action={archiveItem}>
                <input type="hidden" name="id" value={item.id} />
                <input type="hidden" name="archived" value={String(!item.archived_at)} />
                <button type="submit" className="linklike">{item.archived_at ? 'Take out of Archive' : 'Archive it'}</button>
              </form>
            </section>

            {/* Loaded after the main part, so a slow lookup here never holds up the page. */}
            <Suspense fallback={null}>
              <RelatedPanel uid={user.id} item={item} />
            </Suspense>
          </aside>
        </div>
        <footer className="foot" dir="ltr">
          <Credit />
        </footer>
      </div>
    </div>
  );
}

/** Other saved things in the same category. Its own lookup, streamed in after the page. */
async function RelatedPanel({ uid, item }: { uid: number; item: Item }) {
  const more = await related(uid, item);
  if (!more.length) return null;
  return (
    <section className="panel panel--sm">
      <h2 className="eyebrow">Related things you saved</h2>
      <ul className="rels">
        {more.map((r) => (
          <li key={r.id}>
            <ItemLink className="rel" href={`/item/${r.id}`}>
              <span className="rel__thumb"><Thumb item={r} iconSize={28} /></span>
              <span className="rel__text">
                <span className="rel__meta">{KIND_LABEL[r.kind] ?? r.kind}, {lower(savedAgo(r.created_at))}</span>
                <span className="rel__title" dir="auto">{displayTitle(r)}</span>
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
