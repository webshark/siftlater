import { headers } from 'next/headers';
import { requireUser } from '@/lib/session.ts';
import { sql, getSetting } from '@/lib/db.ts';
import {
  DAYS,
  aiModel,
  aiProvider,
  dailyPick,
  dayName,
  digestDay,
  embedSetup,
  expireDays,
  monthlySaves,
  searchCutoff,
  sharing,
  speechSetup,
  transcribeMode,
  transcriptProvider,
  placesKey, whatsAppSetup, whatsAppOwnerOnly, whatsAppSchedules, whatsAppSecretShort, tmdbToken, scholarKey, watchRegion,
} from '@/lib/config.ts';
import { ChatConnection, chatLinked } from '@/app/_components/ChatConnection.tsx';
import { missingKeys } from '@/lib/models.ts';
import { saveGoals, saveSchedule } from '@/app/actions.ts';
import { GOALS_MAX } from '@/lib/ai.ts';
import { timeZone } from '@/lib/when.ts';
import { savesThisMonth } from '@/lib/items.ts';
import { connectLink, siteUrl } from '@/lib/telegram.ts';
import { Icon } from '@/app/_components/Icon.tsx';
import { Credit } from '@/app/_components/Credit.tsx';
import { Logo } from '@/app/_components/Logo.tsx';
import { bookmarklet } from '@/app/_components/format.ts';

export const metadata = { title: 'Settings · SiftLater' };

const PROVIDER_NAME = { gateway: 'Vercel AI Gateway', openai: 'OpenAI', anthropic: 'Anthropic', openrouter: 'OpenRouter', ollama: 'Ollama' } as const;

// What this SiftLater is set up to do. Settings live in the environment (Vercel project or .env.local), so this
// page shows each one with the variable that changes it, and never shows a key's value. Two things are the
// user's own: their schedule (saved by saveSchedule in app/actions.ts) and downloading their items (app/api/export).
/** This site's own address as the browser reached it, for the bookmarklet; siteUrl() if the header looks odd. */
async function origin(): Promise<string> {
  const h = await headers();
  const host = h.get('host') ?? '';
  const proto = h.get('x-forwarded-proto') === 'http' || host.startsWith('localhost') ? 'http' : 'https';
  return /^[a-z0-9.-]+(:\d{1,5})?$/i.test(host) ? `${proto}://${host}` : siteUrl();
}

export default async function SettingsPage() {
  const user = await requireUser();
  const uid = user.id;
  // How this SiftLater is set up (keys, models, the database role, SIFT_... names) is for whoever runs it. A
  // self-hosted owner is an admin; on a hosted version other users see only what is theirs to change.
  const admin = user.is_admin;
  const env = (name: string) => admin && <> Default: <code>{name}</code></>;
  const embed = embedSetup();
  const speech = speechSetup();
  const limit = monthlySaves();
  const [[stats], profile, goals, tgLink, monthSaves] = await Promise.all([
    sql`select (select count(*)::int from notes where user_id = ${uid}) as notes,
               (select count(*)::int from items where user_id = ${uid}) as total,
               (select count(*)::int from items where user_id = ${uid} and status = 'ready') as ready,
               (select count(*)::int from items where user_id = ${uid} and status = 'ready' and embed_model = ${embed?.key ?? null}) as embedded,
               (select count(*)::int from items where user_id = ${uid} and share_token is not null) as shared,
               current_user as db_role,
               (select tableowner = current_user from pg_tables where schemaname = 'public' and tablename = 'items')
                 or has_schema_privilege('public', 'CREATE') as db_can_change`,
    getSetting(uid, 'career_profile').catch(() => null),
    getSetting(uid, 'goals').catch(() => null),
    connectLink(user).catch(() => null),
    limit && !user.is_admin ? savesThisMonth(uid, timeZone(user.timezone)) : null,
  ]);
  const wa = whatsAppSetup();
  const missing = missingKeys();
  // What each schedule setting is when the user leaves it empty: this deployment's SIFT_... value.
  const defaults = { zone: timeZone(), pick: dailyPick(), digest: digestDay(), days: expireDays(), videos: transcribeMode() };
  const zones = ['UTC', ...Intl.supportedValuesOf('timeZone')];
  const tp = transcriptProvider();

  const rows: { group: string; items: [string, string, string][] }[] = [
    {
      group: 'Services',
      items: [
        ['WhatsApp', wa ? `Text and buttons configured. Audio upload ${wa.media ? 'configured' : 'unavailable'}.` : whatsAppSecretShort() ? 'Off: GREEN_API_WEBHOOK_TOKEN needs 24 or more characters' : 'Off', 'GREEN_API_URL, GREEN_API_INSTANCE, GREEN_API_TOKEN, GREEN_API_WEBHOOK_TOKEN, GREEN_API_MEDIA_URL'],
        ...(wa ? [['WhatsApp schedules', whatsAppSchedules() ? 'Enabled' : 'Paused', 'SIFT_CHANNEL, SIFT_WHATSAPP_SCHEDULES'],
          ['WhatsApp connections', whatsAppOwnerOnly() ? 'Owner only' : 'Active accounts', 'SIFT_WHATSAPP_ACCESS']] as [string,string,string][] : []),
        ['AI model', `${PROVIDER_NAME[aiProvider()]}, ${aiModel()}${missing.length ? `. Missing: ${missing.join(', ')}` : ''}`, 'SIFT_AI, SIFT_MODEL'],
        ['Monthly saves', limit == null || monthSaves == null ? 'No limit' : `${monthSaves} of ${limit} this month`, 'SIFT_MONTHLY_SAVES'],
        ['Database', stats.db_can_change ? `Connected as ${stats.db_role}, which can also change tables` : `Connected as ${stats.db_role}: rows only, tables cannot be changed`, 'DATABASE_APP_URL'],
      ],
    },
    {
      group: 'Reading',
      items: [
        [
          'Video transcripts',
          transcribeMode(user) === 'off'
            ? tp ? 'Off' : 'Off (no transcript key set)'
            : `${transcribeMode(user) === 'ask' && tp === 'treg' ? 'Subtitles automatically; watching the video after you tap' : 'Automatic, watching videos included'}, through ${tp === 'treg' ? 'treg' : 'ScrapeCreators'}`,
          'SIFT_TRANSCRIBE, SIFT_TRANSCRIPT_PROVIDER',
        ],
        ['Places', placesKey() ? 'Map links open the exact place (Google id lookups, free)' : 'Map links search Google Maps by name and area', 'GOOGLE_MAPS_API_KEY'],
        ['Movies', tmdbToken() ? `TMDB movie details and watch availability for ${watchRegion()}` : 'Public movie page metadata', 'TMDB_READ_ACCESS_TOKEN, SIFT_WATCH_REGION'],
        ['Papers', scholarKey() ? 'Semantic Scholar with a configured key' : 'Public Semantic Scholar and arXiv lookups', 'SEMANTIC_SCHOLAR_API_KEY'],
        ['Your notes', stats.notes ? `${stats.notes} notes imported${profile ? ', work profile built' : ', profile builds on the next save'}` : 'None imported (optional: your goals above are enough)', 'npm run import-notes'],
      ],
    },
    {
      group: 'Finding and listening',
      items: [
        ['Search by meaning', embed ? `${PROVIDER_NAME[embed.provider]}, ${embed.model}. ${stats.embedded} of ${stats.ready} items ready, match floor ${searchCutoff()}` : 'Off: word search only', 'SIFT_SEARCH_MEANING, SIFT_EMBED_AI, SIFT_EMBED_MODEL'],
        ['Chat audio', speech ? `${PROVIDER_NAME[speech.provider]}, ${speech.model}` : 'Off (the site\'s Listen button uses your device\'s voice)', 'SIFT_LISTEN, SIFT_SPEECH_AI'],
        ['Share links', sharing() ? `On, ${stats.shared} shared now` : 'Off: no public pages', 'SIFT_SHARING'],
      ],
    },
  ];

  const linked = chatLinked(user);
  const chat = <ChatConnection user={user} telegramLink={tgLink} showGuideLink={stats.total === 0} settings />;
  const ways = (
    <section className="panel panel--sm" id="save">
      <div className="prefs-head">
        <span className="prefs-tile prefs-tile--blue"><Icon name="bookmark" /></span>
        <h2>Ways to save</h2>
      </div>
      <p className="muted">Besides sending links to the bot:</p>
      <dl>
        <div className="prefs-way">
          <span className="prefs-icon"><Icon name="browser" size={18} /></span>
          <dt>From your browser</dt>
          {/* Static markup made from this site's own address; see bookmarklet() in format.ts. */}
          <dd dangerouslySetInnerHTML={{ __html: bookmarklet(await origin()) }} />
          <dd className="settings__how">Drag the button to your bookmarks bar. On any page, click it to save that page.</dd>
        </div>
        <div className="prefs-way">
          <span className="prefs-icon"><Icon name="phone" size={18} /></span>
          <dt>From your phone&apos;s Share menu</dt>
          <dd>Android: open SiftLater in Chrome, choose Install app (or Add to Home screen) from the menu. SiftLater then appears when you share a link.</dd>
          <dd className="settings__how">iPhone does not allow this for web apps; use the bot there.</dd>
        </div>
      </dl>
    </section>
  );

  return (
    <div className="page">
      <div className="wrap wrap--item prefs">
        <header className="bar bar--item">
          <a className="btn btn--soft back" href="/">
            <Icon name="back" size={18} />
            <span className="back__text">Back</span>
          </a>
        </header>
        <section className="head">
          <h1>Settings</h1>
          <Logo size={56} />
        </section>
        {/* Until a chat is linked, connecting it comes first; after that it sits beside Ways to save. */}
        {!linked && chat}
        <form className="panel panel--sm prefs-goals" action={saveGoals}>
          <div className="prefs-goals__intro">
            <div className="prefs-head">
              <span className="prefs-tile prefs-tile--violet"><Icon name="target" /></span>
              <h2><label htmlFor="goals">Your goals</label></h2>
            </div>
            <p>
              What are you working on, building or trying to learn? Your job, a business, a side project, something
              personal. A few lines is enough. Each item you save from now on says how it helps, with one next step,
              and the morning pick puts the useful ones first.
            </p>
          </div>
          <div className="prefs-goals__form">
            <textarea id="goals" name="goals" className="field" rows={5} maxLength={GOALS_MAX} dir="auto" defaultValue={goals ?? ''}
              placeholder="I run a small bakery and want to start selling online. Learning Spanish. Training for a half marathon in May." />
            <div className="prefs-actions">
              <p className="settings__how">Sent to the AI model with each item, like the item itself. Never shown on share pages.</p>
              <button type="submit" className="btn btn--cta">Save goals</button>
            </div>
          </div>
        </form>
        {linked && <div className="prefs-duo">{chat}{ways}</div>}
        <form className="panel panel--sm" action={saveSchedule}>
          <div className="prefs-head">
            <span className="prefs-tile prefs-tile--yellow"><Icon name="sliders" /></span>
            <h2>Your settings</h2>
          </div>
          <p className="muted">Yours to change. Left on the default, each follows {admin ? 'this SiftLater\'s setting' : 'the usual setting'}.</p>
          <div className="prefs-opts">
            <div className="prefs-opt">
              <span className="prefs-icon"><Icon name="globe" size={18} /></span>
              <label htmlFor="timezone">Time zone</label>
              <select id="timezone" name="timezone" className="field field--tall" defaultValue={user.timezone ?? ''}>
                <option value="">Default ({defaults.zone})</option>
                {zones.map((z) => <option key={z} value={z}>{z}</option>)}
              </select>
              <p className="settings__how">The morning pick and digest arrive in your connected chat at 09:00 in this time zone.{env('SIFT_TIMEZONE')}</p>
            </div>
            <div className="prefs-opt">
              <span className="prefs-icon"><Icon name="sun" size={18} /></span>
              <label htmlFor="daily_pick">Morning pick</label>
              <select id="daily_pick" name="daily_pick" className="field field--tall" defaultValue={user.daily_pick == null ? '' : user.daily_pick ? 'on' : 'off'}>
                <option value="">Default ({defaults.pick ? 'on' : 'off'})</option>
                <option value="on">Every morning</option>
                <option value="off">Off (items back from Later still arrive)</option>
              </select>
              {admin && <p className="settings__how">{env('SIFT_DAILY_PICK')}</p>}
            </div>
            <div className="prefs-opt">
              <span className="prefs-icon"><Icon name="calendar" size={18} /></span>
              <label htmlFor="digest_day">Weekly digest</label>
              <select id="digest_day" name="digest_day" className="field field--tall" defaultValue={user.digest_day?.toLowerCase() ?? ''}>
                <option value="">Default ({defaults.digest === null ? 'off' : dayName(defaults.digest)})</option>
                {DAYS.map((d, i) => <option key={d} value={d}>{dayName(i)}</option>)}
                <option value="off">Off</option>
              </select>
              {admin && <p className="settings__how">{env('SIFT_DIGEST_DAY')}</p>}
            </div>
            <div className="prefs-opt">
              <span className="prefs-icon"><Icon name="archive" size={18} /></span>
              <label htmlFor="expire_days">Auto-archive after (days)</label>
              <input id="expire_days" name="expire_days" type="number" inputMode="numeric" min={0} max={365} className="field field--tall"
                defaultValue={user.expire_days ?? ''} placeholder={`Default (${defaults.days || 'off'})`} />
              <p className="settings__how">Unopened items are archived after this many days, with a warning first. 0 turns it off.{env('SIFT_EXPIRE_DAYS')}</p>
            </div>
            {defaults.videos !== 'off' && tp === 'treg' && (
              <div className="prefs-opt">
                <span className="prefs-icon"><Icon name="video" size={18} /></span>
                <label htmlFor="transcribe">Videos with no subtitles</label>
                <select id="transcribe" name="transcribe" className="field field--tall" defaultValue={user.transcribe ?? ''}>
                  <option value="">Default ({defaults.videos === 'auto' ? 'watch them' : 'ask first'})</option>
                  <option value="auto">Watch them</option>
                  <option value="ask">Ask me first</option>
                </select>
                <p className="settings__how">Watching reads the speech and the text on screen, for about a cent a video.{env('SIFT_TRANSCRIBE')}</p>
              </div>
            )}
          </div>
          <div className="prefs-foot">
            <button type="submit" className="btn btn--dark">Save settings</button>
          </div>
        </form>
        {!linked && ways}
        <section className="panel panel--sm">
          <div className="prefs-head">
            <span className="prefs-tile prefs-tile--pink"><Icon name="download" /></span>
            <h2>Your data</h2>
          </div>
          <div className="prefs-data">
            <p className="muted">Download everything you saved, {stats.total} {stats.total === 1 ? 'item' : 'items'}, as a file.</p>
            <div className="exports">
              {/* Plain links: the browser saves the file, and the route checks the session itself. */}
              <a className="btn btn--soft" href="/api/export?format=json" download>
                <Icon name="download" />
                <span>Everything (JSON)</span>
              </a>
              <a className="btn btn--soft" href="/api/export?format=csv" download>
                <Icon name="download" />
                <span>Spreadsheet (CSV)</span>
              </a>
            </div>
            <p className="settings__how">
              JSON holds everything in text: summaries, takeaways, your notes and the full text or transcript. CSV is one row per item, without the full text. Screenshots and other pictures are not included.
              {admin && <> Favorites as Markdown notes for a notes app: <code>npm run export-notes</code></>}
            </p>
          </div>
        </section>
        {admin && (
          <details className="panel panel--sm prefs-tech">
            <summary>
              <span className="prefs-tile prefs-tile--ink"><Icon name="code" /></span>
              <h2>Technical settings</h2>
              <Icon name="chevron" size={20} />
            </summary>
            <div className="prefs-tech__body">
              {rows.map((r) => (
                <section key={r.group}>
                  <h3>{r.group}</h3>
                  <dl>
                    {r.items.map(([name, value, how]) => (
                      <div key={name}>
                        <dt>{name}</dt>
                        <dd>{value}</dd>
                        <dd><code>{how}</code></dd>
                      </div>
                    ))}
                  </dl>
                </section>
              ))}
            </div>
          </details>
        )}
        <footer className="foot">
          <Credit />
        </footer>
      </div>
    </div>
  );
}
