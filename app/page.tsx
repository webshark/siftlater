import { Fragment } from 'react';
import { redirect } from 'next/navigation';
import { retry } from '@/app/actions.ts';
import { requireUser, uiText } from '@/lib/session.ts';
import type { Strings } from '@/lib/i18n/index.ts';
import { counts as getCounts, facets as getFacets, LENGTHS, listPage, SINCES, topics as getTopics, type Item, type Tab } from '@/lib/items.ts';
import { ChatConnection } from '@/app/_components/ChatConnection.tsx';
import { connectLink } from '@/lib/telegram.ts';
import { embedKey, embedQuery } from '@/lib/ai.ts';
import { expireDays, sharing, SOURCE_URL } from '@/lib/config.ts';
import { shortDate, timeZone } from '@/lib/when.ts';
import { savedAgo, topicColor } from '@/lib/topics.ts';
import { Icon } from '@/app/_components/Icon.tsx';
import { KeepButton } from '@/app/_components/KeepButton.tsx';
import { Logo } from '@/app/_components/Logo.tsx';
import { TabNav, tabParam } from '@/app/_components/TabNav.tsx';
import { Thumb } from '@/app/_components/Thumb.tsx';
import { DeleteButton } from '@/app/_components/DeleteButton.tsx';
import { AutoRefresh } from '@/app/_components/AutoRefresh.tsx';
import { Credit } from '@/app/_components/Credit.tsx';
import { FilterForm } from '@/app/_components/FilterForm.tsx';
import { ItemLink } from '@/app/_components/ItemLink.tsx';
import { isRtl } from '@/lib/ai.ts';
import { displayTitle, platformOf, setupSteps } from '@/app/_components/format.ts';
import { Setup } from '@/app/_components/Setup.tsx';
import { getSetting } from '@/lib/db.ts';
import { headers } from 'next/headers';

// Retry runs the save pipeline from this page's function, so give it the same time budget as the webhook.
export const maxDuration = 300;

const TABS: Tab[] = ['new', 'viewed', 'keep', 'archive', 'all'];

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

// `days` is how long an unopened item waits before it is archived, for this user (0: never).
const copy = (tab: Tab, n: number, days: number, t: Strings['inbox']): { heading: string; sub: string } =>
  tab === 'new' ? { heading: t.new(n), sub: '' }
  : tab === 'viewed' ? { heading: t.viewed(n), sub: t.viewedSub }
  : tab === 'keep' ? { heading: t.keep(n), sub: t.keepSub }
  : tab === 'archive' ? { heading: t.archive(n), sub: t.archiveSub(days) }
  : { heading: t.all(n), sub: t.allSub };

export default async function Inbox({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const rawTab = first(sp.tab);
  const tab: Tab = rawTab === 'favorites' ? 'keep' : TABS.includes(rawTab as Tab) ? (rawTab as Tab) : 'new';
  const topic = first(sp.topic)?.trim() || undefined;
  const q = first(sp.q)?.trim() || undefined;
  const shared = first(sp.shared) === '1';
  // Not on New, the home page: it is a short queue to work through, not something to dig in.
  const showFilters = tab !== 'new' || Boolean(q || shared);
  const filter = (name: string) => (showFilters ? first(sp[name])?.trim() || undefined : undefined);
  const source = filter('source');
  const kind = filter('kind');
  const since = SINCES.find((w) => w === filter('since'));
  const length = LENGTHS.find((l) => l === filter('length'));
  const filtered = Boolean(source || kind || since || length);
  // Filters ride along on every link that changes the page or the topic.
  const withFilters = (p: URLSearchParams) => {
    if (source) p.set('source', source);
    if (kind) p.set('kind', kind);
    if (since) p.set('since', since);
    if (length) p.set('length', length);
    return p;
  };
  const limit = 60;
  const requested = Number(first(sp.page));
  const page = Number.isSafeInteger(requested * limit) && Number.isInteger(requested) && requested > 0 ? requested : 1;
  // The list as it is, without paging or filters.
  const listParams = () => {
    const p = new URLSearchParams({ tab: tabParam(tab) });
    if (q) p.set('q', q);
    if (topic) p.set('topic', topic);
    if (shared) p.set('shared', '1');
    return p;
  };
  const pageHref = (n: number) => {
    const p = withFilters(listParams());
    if (n > 1) p.set('page', String(n));
    return `/?${p}`;
  };

  // Search by meaning when the embedding service answers; plain word search when it does not.
  const qv = q && embedKey() ? await embedQuery(q).catch(() => null) : null;
  const [{ items, total }, counts, topicList, facets, tgLink, hidden, goals, savedFromWeb, ua, t] = await Promise.all([
    listPage(user.id, { tab, topic, q, qv, shared, source, kind, since, length, limit, offset: (page - 1) * limit }),
    getCounts(user.id),
    getTopics(user.id),
    getFacets(user.id),
    connectLink(user).catch(() => null),
    getSetting(user.id, 'setup_hidden'),
    getSetting(user.id, 'goals'),
    getSetting(user.id, 'saved_from_web'),
    headers().then((h) => h.get('user-agent')),
    uiText(),
  ]);
  if (!items.length && page > 1) redirect(pageHref(1));
  const ti = t.inbox;

  const head = q
    ? { heading: ti.results(q), sub: items.length === 0 ? ti.nothingMatched : ti.found(total) }
    : shared
      ? { heading: ti.shared(total), sub: ti.sharedSub }
      : copy(tab, topic || filtered ? total : counts[tab], expireDays(user), ti);

  const chipHref = (t: string) => {
    const p = new URLSearchParams({ tab: tabParam(tab) });
    if (q) p.set('q', q);
    if (shared) p.set('shared', '1');
    if (topic !== t) p.set('topic', t);
    return `/?${withFilters(p)}`;
  };

  const brand = (
    <a className="brand" href="/" aria-label={t.common.brandLabel}>
      <Logo />
      <span className="brand__name">Sift<span>Later</span></span>
    </a>
  );

  if (counts.all === 0 && tab === 'new' && !topic && !q && !shared) {
    return (
      <div className="page">
        <AutoRefresh />
        <div className="wrap wrap--item">
          <header>{brand}</header>
          <main><ChatConnection user={user} telegramLink={tgLink} firstVisit refreshOnConnect={false} /></main>
          <InboxFooter t={t} />
        </div>
      </div>
    );
  }

  const setup = page === 1 && !q && !shared && !hidden && (
    <Setup t={t.setup} steps={setupSteps({ goals: Boolean(goals), savedFromWeb: Boolean(savedFromWeb), platform: platformOf(ua) }, t)} />
  );

  return (
    <div className="page">
      {/* Not during a search: each refresh would spend one of the few search-by-meaning lookups a minute. */}
      {!q && <AutoRefresh busy={items.some((i) => i.status === 'pending' && !i.stale)} />}
      <div className="wrap">
        <header className="bar">
          {/* Back to the default list: New, no topic, no search. */}
          {brand}
          <TabNav active={q || shared ? null : tab} counts={counts} variant="bar" t={t} />
          <form className="search" action="/" method="get" role="search">
            <Icon name="search" size={18} />
            <label className="sr-only" htmlFor="q">{ti.search}</label>
            <input id="q" type="search" name="q" defaultValue={q ?? ''} placeholder={ti.search} dir="auto" />
          </form>
        </header>

        <section className="head">
          <h1 dir="auto">{head.heading}</h1>
          {head.sub && <p>{head.sub}</p>}
        </section>

        {(topicList.length > 0 || counts.shelves > 0 || (sharing() && counts.shared > 0)) && (
          <div className="topics" role="group" aria-label={ti.topics}>
            <span className="topics__label">{ti.topicsLabel}</span>
            {counts.shelves > 0 && (
              <a className="chip" href="/shelves" style={{ '--tint': '#ECEAF5', '--dot': '#14121F' } as React.CSSProperties}>
                <Icon name="shelves" size={14} />
                <span>{ti.shelves}</span>
              </a>
            )}
            {sharing() && counts.shared > 0 && (
              <a
                className="chip"
                href={shared ? '/' : '/?shared=1'}
                aria-current={shared ? 'true' : undefined}
                style={{ '--tint': '#ECEAF5', '--dot': '#14121F' } as React.CSSProperties}
              >
                <Icon name="external" size={14} />
                <span>{ti.sharedChip}</span>
                <span className="chip__n">{counts.shared}</span>
              </a>
            )}
            {topicList.map(({ topic: t, n, color }) => {
              const c = topicColor(t, color);
              return (
                <a
                  key={t}
                  className="chip"
                  href={chipHref(t)}
                  aria-current={topic === t ? 'true' : undefined}
                  style={{ '--tint': c.tint, '--dot': c.dot } as React.CSSProperties}
                >
                  <span className="dot" aria-hidden="true" />
                  <span dir="auto">{t}</span>
                  <span className="chip__n">{n}</span>
                </a>
              );
            })}
          </div>
        )}

        {showFilters && counts.all > 0 && (
          <FilterForm className="filters" action="/" method="get" aria-label={ti.filters}>
            <input type="hidden" name="tab" value={tabParam(tab)} />
            {q && <input type="hidden" name="q" value={q} />}
            {topic && <input type="hidden" name="topic" value={topic} />}
            {shared && <input type="hidden" name="shared" value="1" />}
            <select name="source" aria-label={ti.platform} className="field field--tall" defaultValue={source ?? ''}>
              <option value="">{ti.anyPlatform}</option>
              {/* A platform the list is filtered by stays a choice even when no item has it any more. */}
              {[...new Set([...facets.sources, ...(source ? [source] : [])])].map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
            <select name="kind" aria-label={ti.kind} className="field field--tall" defaultValue={kind ?? ''}>
              <option value="">{ti.anyKind}</option>
              {[...new Set([...facets.kinds, ...(kind ? [kind] : [])])].map((k) => <option key={k} value={k}>{t.kinds[k] ?? k}</option>)}
            </select>
            <select name="since" aria-label={ti.when} className="field field--tall" defaultValue={since ?? ''}>
              <option value="">{ti.anyTime}</option>
              {SINCES.map((w) => <option key={w} value={w}>{ti.since[w]}</option>)}
            </select>
            <select name="length" aria-label={ti.length} className="field field--tall" defaultValue={length ?? ''}>
              <option value="">{ti.anyLength}</option>
              {LENGTHS.map((l) => <option key={l} value={l}>{ti.lengths[l]}</option>)}
            </select>
            {/* With scripts on, a change applies at once (FilterForm); without them this button does it. */}
            <noscript><button type="submit" className="btn btn--soft">{ti.applyFilters}</button></noscript>
            {filtered && (
              <a className="linklike" href={`/?${listParams()}`}>
                {ti.clearFilters}
              </a>
            )}
          </FilterForm>
        )}

        <ChatConnection user={user} telegramLink={tgLink} inbox refreshOnConnect={Boolean(q)} />

        {!items.length && setup}

        {counts.all === 0 ? (
          <div className="empty">
            <h2>{ti.emptyTitle}</h2>
            <p>{ti.emptyText}</p>
          </div>
        ) : items.length === 0 ? (
          <p className="empty empty--line">{q ? ti.noMatch : filtered ? ti.noFilterMatch : ti.nothingHere}</p>
        ) : null}

        {items.length > 0 && (
          <div className="grid">
            {items.map((item, i) => (
              <Fragment key={item.id}>
                <Card item={item} tz={timeZone(user.timezone)} t={t} />
                {i === 0 && setup}
              </Fragment>
            ))}
            {(user.chat_id || user.wa_chat_id) && (
              <aside className="cta on-dark">
                <Icon name="send" size={44} />
                <div className="cta__text">
                  <h2>{ti.ctaTitle}</h2>
                  <p>{ti.ctaText}</p>
                </div>
              </aside>
            )}
          </div>
        )}

        {total > limit && (
          <nav className="inbox-pages" aria-label={ti.pages}>
            {page > 1 && <a className="btn btn--soft" href={pageHref(page - 1)}>{ti.previous}</a>}
            <span>{ti.pageOf(page, Math.ceil(total / limit))}</span>
            {page * limit < total && <a className="btn btn--soft" href={pageHref(page + 1)}>{ti.next}</a>}
          </nav>
        )}

        <InboxFooter t={t} />
      </div>

      <div className="on-dark">
        <TabNav active={q || shared ? null : tab} counts={counts} variant="dock" t={t} />
      </div>
    </div>
  );
}

function InboxFooter({ t }: { t: Strings }) {
  return (
    <footer className="foot">
      <div className="foot__links">
        <a className="linklike" href="/settings">{t.common.settings}</a>
        <form method="post" action="/logout">
          <button type="submit" className="linklike">{t.common.signOut}</button>
        </form>
        <a className="linklike" href={SOURCE_URL} target="_blank" rel="noopener" aria-label={t.common.poweredByLabel}>
          {t.common.poweredBy}
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
            <path d="M8 0C3.58 0 0 3.58 0 8a8 8 0 0 0 5.47 7.59c.4.07.55-.17.55-.38l-.01-1.49c-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82a7.65 7.65 0 0 1 4 0c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48l-.01 2.2c0 .21.15.46.55.38A8 8 0 0 0 16 8c0-4.42-3.58-8-8-8Z" />
          </svg>
        </a>
      </div>
      <Credit />
    </footer>
  );
}

function Card({ item, tz, t }: { item: Item; tz: string; t: Strings }) {
  const c = topicColor(item.topic, item.topic_color);
  const title = displayTitle(item, t);
  const pending = item.status === 'pending' && !item.stale;
  const failed = item.status === 'failed' || item.stale;
  const cls = ['card', pending ? 'card--pending' : '', failed ? 'card--failed' : ''].filter(Boolean).join(' ');
  const kind = t.kinds[item.kind] ?? item.kind;
  const saved = savedAgo(item.created_at, undefined, t);
  return (
    // The card reads in the item's own direction, whatever the interface's: an English item stays left to right.
    <article className={cls} lang={item.lang ?? undefined} dir={item.lang ? (isRtl(item.lang) ? 'rtl' : 'ltr') : undefined}>
      <ItemLink className="card__open" href={`/item/${item.id}`} aria-label={t.inbox.open(title)}>
        <Thumb item={item} working={pending}>
          {item.source && <span className="pill pill--dark pill--tl">{item.source}</span>}
          {item.archived_at ? (
            <span className="pill pill--light pill--tr">{t.common.archived}</span>
          ) : item.snooze_until && new Date(item.snooze_until) > new Date() ? (
            <span className="pill pill--light pill--tr">{t.common.laterPill(shortDate(item.snooze_until, tz, t.locale))}</span>
          ) : (
            !item.viewed_at && <span className="pill pill--light pill--tr pill--bold">{t.common.newPill}</span>
          )}
          {item.length && <span className="pill pill--light pill--br">{item.length}</span>}
        </Thumb>
      </ItemLink>
      <div className="card__body">
        <div className="card__meta">
          <span className="card__kind">{kind}</span>
          {item.source && <span className="card__alt">{item.source}</span>}
          {item.length && <span className="card__alt">{item.length}</span>}
          {item.score && <span className="score" title={t.inbox.scoreTitle}>{item.score}/5</span>}
          {item.share_token && sharing() && <span className="score" title={t.inbox.sharedTitle}>{t.inbox.sharedChip}</span>}
          <span className="card__saved">{saved}</span>
        </div>
        <h2 className="card__title" dir="auto">
          <ItemLink href={`/item/${item.id}`}>{title}</ItemLink>
        </h2>
        {pending && (
          <p className="status" role="status">
            <span className="status__dot" aria-hidden="true" />
            {t.common.working}
          </p>
        )}
        {failed && (
          <div className="fail">
            <p dir="auto">{item.stale ? t.common.interrupted : item.error || t.common.couldNotRead}</p>
            <form action={retry}>
              <input type="hidden" name="id" value={item.id} />
              <button type="submit" className="btn btn--white">{item.error?.includes('no subtitles') ? t.common.watchVideo : t.common.retry}</button>
            </form>
          </div>
        )}
        {item.summary && (
          <p className="card__summary" dir="auto">{item.summary}</p>
        )}
        {item.note && (
          <p className="note" dir="auto">
            <span className="note__label">{t.common.yourNote}</span>
            {item.note}
          </p>
        )}
        <div className="card__foot">
          {item.topic && (
            <span className="topic-pill" style={{ background: c.tint }}>
              <span className="dot" style={{ background: c.dot }} aria-hidden="true" />
              <span dir="auto">{item.topic}</span>
            </span>
          )}
          <div className="card__actions">
            <KeepButton id={item.id} kept={item.kept} iconOnly t={t.controls} />
            <DeleteButton id={item.id} title={title} />
          </div>
        </div>
      </div>
    </article>
  );
}
