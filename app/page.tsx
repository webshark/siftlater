import { logout, retry } from '@/app/actions.ts';
import { requireUser } from '@/lib/session.ts';
import { counts as getCounts, listItems, topics as getTopics, type Item, type Tab } from '@/lib/items.ts';
import { ChatConnection } from '@/app/_components/ChatConnection.tsx';
import { connectLink } from '@/lib/telegram.ts';
import { embedKey, embedQuery } from '@/lib/ai.ts';
import { expireDays, sharing, SOURCE_URL } from '@/lib/config.ts';
import { shortDate, timeZone } from '@/lib/when.ts';
import { KIND_LABEL, savedAgo, topicColor } from '@/lib/topics.ts';
import { Icon } from '@/app/_components/Icon.tsx';
import { KeepButton } from '@/app/_components/KeepButton.tsx';
import { Logo } from '@/app/_components/Logo.tsx';
import { TabNav, tabParam } from '@/app/_components/TabNav.tsx';
import { Thumb } from '@/app/_components/Thumb.tsx';
import { DeleteButton } from '@/app/_components/DeleteButton.tsx';
import { AutoRefresh } from '@/app/_components/AutoRefresh.tsx';
import { Credit } from '@/app/_components/Credit.tsx';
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
const things = (n: number) => (n === 1 ? '1 thing' : `${n} things`);

// `days` is how long an unopened item waits before it is archived, for this user (0: never).
const COPY: Record<Tab, (n: number, days: number) => { heading: string; sub: string }> = {
  new: (n) => ({ heading: `${things(n)} waiting`, sub: '' }),
  viewed: (n) => ({ heading: `${things(n)} viewed`, sub: 'Already opened. Star the ones you want to come back to.' }),
  keep: (n) => ({ heading: `${n} ${n === 1 ? 'favorite' : 'favorites'}`, sub: 'The items you’ve starred.' }),
  archive: (n, days) => ({
    heading: `${things(n)} archived`,
    sub: days ? `Dropped, or left unopened for ${days} days. Nothing here is deleted.` : 'Dropped from Telegram. Nothing here is deleted.',
  }),
  all: (n) => ({ heading: `${things(n)} saved`, sub: 'Everything you sent, newest first.' }),
};

export default async function Inbox({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const rawTab = first(sp.tab);
  const tab: Tab = rawTab === 'favorites' ? 'keep' : TABS.includes(rawTab as Tab) ? (rawTab as Tab) : 'new';
  const topic = first(sp.topic)?.trim() || undefined;
  const q = first(sp.q)?.trim() || undefined;
  const shared = first(sp.shared) === '1';

  // Search by meaning when the embedding service answers; plain word search when it does not.
  const qv = q && embedKey() ? await embedQuery(q).catch(() => null) : null;
  const [items, counts, topicList, tgLink, hidden, goals, savedFromWeb, ua] = await Promise.all([
    listItems(user.id, { tab, topic, q, qv, shared }),
    getCounts(user.id),
    getTopics(user.id),
    connectLink(user).catch(() => null),
    getSetting(user.id, 'setup_hidden'),
    getSetting(user.id, 'goals'),
    getSetting(user.id, 'saved_from_web'),
    headers().then((h) => h.get('user-agent')),
  ]);

  const copy = q
    ? { heading: `Results for "${q}"`, sub: items.length === 0 ? 'Nothing matched.' : `${things(items.length)} found across everything you saved.` }
    : shared
      ? { heading: `${things(items.length)} shared`, sub: 'Anyone with the link can see these. Stop sharing from the item\'s page.' }
      : COPY[tab](topic ? items.length : counts[tab], expireDays(user));

  const chipHref = (t: string) => {
    const p = new URLSearchParams({ tab: tabParam(tab) });
    if (q) p.set('q', q);
    if (shared) p.set('shared', '1');
    if (topic !== t) p.set('topic', t);
    return `/?${p.toString()}`;
  };

  const brand = (
    <a className="brand" href="/" aria-label="SiftLater, back to New">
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
          <InboxFooter />
        </div>
      </div>
    );
  }

  return (
    <div className="page">
      {/* Not during a search: each refresh would spend one of the few search-by-meaning lookups a minute. */}
      {!q && <AutoRefresh busy={items.some((i) => i.status === 'pending' && !i.stale)} />}
      <div className="wrap">
        <header className="bar">
          {/* Back to the default list: New, no topic, no search. */}
          {brand}
          <TabNav active={q || shared ? null : tab} counts={counts} variant="bar" />
          <form className="search" action="/" method="get" role="search">
            <Icon name="search" size={18} />
            <label className="sr-only" htmlFor="q">Search everything you saved</label>
            <input id="q" type="search" name="q" defaultValue={q ?? ''} placeholder="Search everything you saved" />
          </form>
        </header>

        <section className="head">
          <h1 dir="auto">{copy.heading}</h1>
          {copy.sub && <p>{copy.sub}</p>}
        </section>

        {(topicList.length > 0 || counts.shelves > 0 || (sharing() && counts.shared > 0)) && (
          <div className="topics" role="group" aria-label="Topics">
            <span className="topics__label">Topics, sorted for you</span>
            {counts.shelves > 0 && (
              <a className="chip" href="/shelves" style={{ '--tint': '#ECEAF5', '--dot': '#14121F' } as React.CSSProperties}>
                <Icon name="shelves" size={14} />
                <span>Shelves</span>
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
                <span>Shared</span>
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

        <ChatConnection user={user} telegramLink={tgLink} inbox refreshOnConnect={Boolean(q)} />

        {!q && !shared && !hidden && (
          <Setup steps={setupSteps({ goals: Boolean(goals), savedFromWeb: Boolean(savedFromWeb), platform: platformOf(ua) })} />
        )}

        {counts.all === 0 ? (
          <div className="empty">
            <h2>Nothing saved yet</h2>
            <p>Links you save will appear here with a summary.</p>
          </div>
        ) : items.length === 0 ? (
          <p className="empty empty--line">{q ? 'Nothing matched that search.' : 'Nothing here yet.'}</p>
        ) : null}

        {items.length > 0 && (
          <div className="grid">
            {items.map((item) => (
              <Card key={item.id} item={item} tz={timeZone(user.timezone)} />
            ))}
            {(user.chat_id || user.wa_chat_id) && (
              <aside className="cta on-dark">
                <Icon name="send" size={44} />
                <div className="cta__text">
                  <h2>Saw something good?</h2>
                  <p>Send it to your SiftLater chat. Add a note about why you want to come back to it.</p>
                </div>
              </aside>
            )}
          </div>
        )}

        <InboxFooter />
      </div>

      <div className="on-dark">
        <TabNav active={q || shared ? null : tab} counts={counts} variant="dock" />
      </div>
    </div>
  );
}

function InboxFooter() {
  return (
    <footer className="foot">
      <div className="foot__links">
        <a className="linklike" href="/settings">Settings</a>
        <form action={logout}>
          <button type="submit" className="linklike">Sign out</button>
        </form>
        <a className="linklike" href={SOURCE_URL} target="_blank" rel="noopener" aria-label="Powered by SiftLater on GitHub">
          Powered by SiftLater
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
            <path d="M8 0C3.58 0 0 3.58 0 8a8 8 0 0 0 5.47 7.59c.4.07.55-.17.55-.38l-.01-1.49c-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82a7.65 7.65 0 0 1 4 0c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48l-.01 2.2c0 .21.15.46.55.38A8 8 0 0 0 16 8c0-4.42-3.58-8-8-8Z" />
          </svg>
        </a>
      </div>
      <Credit />
    </footer>
  );
}

function Card({ item, tz }: { item: Item; tz: string }) {
  const c = topicColor(item.topic, item.topic_color);
  const title = displayTitle(item);
  const pending = item.status === 'pending' && !item.stale;
  const failed = item.status === 'failed' || item.stale;
  const cls = ['card', pending ? 'card--pending' : '', failed ? 'card--failed' : ''].filter(Boolean).join(' ');
  const kind = KIND_LABEL[item.kind] ?? item.kind;
  const saved = savedAgo(item.created_at);
  return (
    <article className={cls} lang={item.lang ?? undefined} dir={isRtl(item.lang) ? 'rtl' : undefined}>
      <ItemLink className="card__open" href={`/item/${item.id}`} aria-label={`Open ${title}`}>
        <Thumb item={item} working={pending}>
          {item.source && <span className="pill pill--dark pill--tl">{item.source}</span>}
          {item.archived_at ? (
            <span className="pill pill--light pill--tr">Archived</span>
          ) : item.snooze_until && new Date(item.snooze_until) > new Date() ? (
            <span className="pill pill--light pill--tr">Later: {shortDate(item.snooze_until, tz)}</span>
          ) : (
            !item.viewed_at && <span className="pill pill--light pill--tr pill--bold">New</span>
          )}
          {item.length && <span className="pill pill--light pill--br">{item.length}</span>}
        </Thumb>
      </ItemLink>
      <div className="card__body">
        <div className="card__meta">
          <span className="card__kind">{kind}</span>
          {item.source && <span className="card__alt">{item.source}</span>}
          {item.length && <span className="card__alt">{item.length}</span>}
          {item.score && <span className="score" title="How much this matters to your work">{item.score}/5</span>}
          {item.share_token && sharing() && <span className="score" title="Has a public link">Shared</span>}
          <span className="card__saved">{saved}</span>
        </div>
        <h2 className="card__title" dir="auto">
          <ItemLink href={`/item/${item.id}`}>{title}</ItemLink>
        </h2>
        {pending && (
          <p className="status" role="status">
            <span className="status__dot" aria-hidden="true" />
            Working on it. This usually takes under a minute.
          </p>
        )}
        {failed && (
          <div className="fail">
            <p dir="auto">{item.stale ? 'This has been working for a while and was probably interrupted.' : item.error || 'SiftLater could not read this one.'}</p>
            <form action={retry}>
              <input type="hidden" name="id" value={item.id} />
              <button type="submit" className="btn btn--white">{item.error?.includes('no subtitles') ? 'Watch the video' : 'Retry'}</button>
            </form>
          </div>
        )}
        {item.summary && (
          <p className="card__summary" dir="auto">{item.summary}</p>
        )}
        {item.note && (
          <p className="note" dir="auto">
            <span className="note__label">Your note: </span>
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
            <KeepButton id={item.id} kept={item.kept} iconOnly />
            <DeleteButton id={item.id} title={title} />
          </div>
        </div>
      </div>
    </article>
  );
}
