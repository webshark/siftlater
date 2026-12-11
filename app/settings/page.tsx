import { mcpEnabled } from '@/lib/mcp-config.ts';
import { mcpRequested } from '@/lib/config.ts';
import { ConnectedApps } from '@/app/_components/ConnectedApps.tsx';
import { headers } from 'next/headers';
import { requireUser, uiText } from '@/lib/session.ts';
import { LANGUAGES } from '@/lib/i18n/index.ts';
import { sql, getSetting } from '@/lib/db.ts';
import {
  DAYS,
  aiModel,
  aiProvider,
  dailyPick,
  digestDay,
  embedSetup,
  expireDays,
  language,
  monthlySaves,
  searchCutoff,
  sharing,
  speechSetup,
  transcribeMode,
  transcriptProvider,
  placesKey, migrateOnBuild, whatsAppSetup, whatsAppOwnerOnly, whatsAppSchedules, whatsAppSecretShort, tmdbToken, scholarKey, watchRegion,
} from '@/lib/config.ts';
import { ChatConnection, chatLinked } from '@/app/_components/ChatConnection.tsx';
import { missingKeys } from '@/lib/models.ts';
import { saveGoals, saveSchedule } from '@/app/actions.ts';
import { GOALS_MAX } from '@/lib/ai.ts';
import { timeZone } from '@/lib/when.ts';
import { readsThisMonth } from '@/lib/usage.ts';
import { connectLink, siteUrl } from '@/lib/telegram.ts';
import { Icon } from '@/app/_components/Icon.tsx';
import { Credit } from '@/app/_components/Credit.tsx';
import { Logo } from '@/app/_components/Logo.tsx';
import { bookmarklet } from '@/app/_components/format.ts';
import { WebhookButton } from '@/app/_components/WebhookButton.tsx';
import { webhookStatus, type Hook } from '@/lib/webhooks.ts';

export const generateMetadata = async () => ({ title: `${(await uiText()).settings.title} · SiftLater` });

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
  const ui = await uiText();
  const t = ui.settings;
  // How this SiftLater is set up (keys, models, the database role, SIFT_... names) is for whoever runs it. A
  // self-hosted owner is an admin; on a hosted version other users see only what is theirs to change.
  const admin = user.is_admin;
  const env = (name: string) => admin && <> Default: <code>{name}</code></>;
  const embed = embedSetup();
  const speech = speechSetup();
  const limit = monthlySaves();
  const [[stats], profile, goals, tgLink, monthSaves, hooks] = await Promise.all([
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
    limit && !user.is_admin ? readsThisMonth(uid, timeZone(user.timezone)) : null,
    admin ? webhookStatus().catch(() => null) : null,
  ]);
  const wa = whatsAppSetup();
  const missing = missingKeys();
  // What each schedule setting is when the user leaves it empty: this deployment's SIFT_... value.
  const defaults = { zone: timeZone(), pick: dailyPick(), digest: digestDay(), days: expireDays(), videos: transcribeMode(), language: language() };
  const langName = (code: string) => LANGUAGES.find((l) => l.code === code)?.name ?? code;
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
        ['Monthly reads', limit ? `${limit} per non-admin account` : 'No limit', 'SIFT_MONTHLY_SAVES'],
        ['Database', stats.db_can_change ? `Connected as ${stats.db_role}, which can also change tables` : `Connected as ${stats.db_role}: rows only, tables cannot be changed`, 'DATABASE_APP_URL'],
        ['Tables', migrateOnBuild() ? 'Created and updated by each production build on Vercel' : 'Updated by hand: npm run db:migrate', 'SIFT_MIGRATE_ON_BUILD'],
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
        [
          'Saved profiles',
          transcribeMode() === 'off'
            ? 'GitHub, Bluesky and YouTube accounts (X, Instagram, TikTok and Threads use the transcript key)'
            : `GitHub, Bluesky and YouTube, plus X, Instagram, TikTok and Threads through ${tp === 'treg' ? 'treg' : 'ScrapeCreators'} (about $0.002 each)`,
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
        ['MCP connections', mcpEnabled() ? 'On, read-only' : mcpRequested() ? 'Check the site origin, password and session secret' : 'Off', 'SIFT_MCP, SITE_URL'],
        ['Share links', sharing() ? `On, ${stats.shared} shared now` : 'Off: no public pages', 'SIFT_SHARING'],
      ],
    },
  ];

  // Whether each chat app sends its messages to this site, with a button that makes it so. Until it does the
  // bot cannot answer, so the panel comes first; once all is well it sits above Technical settings.
  const APP = { telegram: 'Telegram', whatsapp: 'WhatsApp' } as const;
  const hookText = (h: Hook) =>
    h.state === 'here' ? 'Sends its messages to this site.'
    : h.state === 'none' ? 'Not connected to this site yet, so the bot cannot answer.'
    : h.state === 'elsewhere' ? `Sends its messages to ${h.host}, not to this site.`
    : 'Could not be checked just now.';
  // A check that timed out is not a reason to move the panel to the top.
  const hooksOk = !hooks?.some((h) => h.state === 'none' || h.state === 'elsewhere');
  const webhooks = hooks?.length ? (
    <section className="panel panel--sm" id="webhooks" lang="en" dir="ltr">
      <div className="prefs-head">
        <span className="prefs-tile prefs-tile--ink"><Icon name="code" /></span>
        <h2>Chat webhooks</h2>
      </div>
      <p className="muted">A chat app has to be told this site&apos;s address before the bot can answer. Connect it here, or again after changing a webhook secret.</p>
      <div className="prefs-apps">
        {hooks.map((h) => (
          <div className="prefs-app prefs-app__row prefs-hook" key={h.app}>
            <span className="prefs-app__name">{APP[h.app]}</span>
            <span className="prefs-hook__state">{hookText(h)}</span>
            {h.app === 'whatsapp' && h.state === 'elsewhere'
              ? <code>npm run webhook:whatsapp</code>
              : <WebhookButton app={h.app} label={h.state === 'here' ? 'Reconnect' : h.state === 'elsewhere' ? 'Send here instead' : 'Connect'} />}
          </div>
        ))}
      </div>
    </section>
  ) : null;

  const linked = chatLinked(user);
  const chat = <ChatConnection user={user} telegramLink={tgLink} showGuideLink={stats.total === 0} settings />;
  const ways = (
    <section className="panel panel--sm" id="save">
      <div className="prefs-head">
        <span className="prefs-tile prefs-tile--blue"><Icon name="bookmark" /></span>
        <h2>{t.ways}</h2>
      </div>
      <p className="muted">{t.waysText}</p>
      <dl>
        <div className="prefs-way">
          <span className="prefs-icon"><Icon name="browser" size={18} /></span>
          <dt>{t.browser}</dt>
          {/* Static markup made from this site's own address; see bookmarklet() in format.ts. */}
          <dd dangerouslySetInnerHTML={{ __html: bookmarklet(await origin(), t.bookmarklet) }} />
          <dd className="settings__how">{t.browserHow}</dd>
        </div>
        <div className="prefs-way">
          <span className="prefs-icon"><Icon name="phone" size={18} /></span>
          <dt>{t.phone}</dt>
          <dd>{t.phoneHow}</dd>
          <dd className="settings__how">{t.phoneIos}</dd>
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
            <span className="back__text">{ui.common.back}</span>
          </a>
        </header>
        <section className="head">
          <h1>{t.title}</h1>
          <Logo size={56} />
        </section>
        {/* Until a chat is linked, connecting it comes first; after that it sits beside Ways to save. */}
        {!hooksOk && webhooks}
        {!linked && chat}
        <form className="panel panel--sm prefs-goals" action={saveGoals}>
          <div className="prefs-goals__intro">
            <div className="prefs-head">
              <span className="prefs-tile prefs-tile--violet"><Icon name="target" /></span>
              <h2><label htmlFor="goals">{t.goals}</label></h2>
            </div>
            <p>{t.goalsText}</p>
          </div>
          <div className="prefs-goals__form">
            <textarea id="goals" name="goals" className="field" rows={5} maxLength={GOALS_MAX} dir="auto" defaultValue={goals ?? ''}
              placeholder={t.goalsPlaceholder} />
            <div className="prefs-actions">
              <p className="settings__how">{t.goalsPrivacy}</p>
              <button type="submit" className="btn btn--cta">{t.saveGoals}</button>
            </div>
          </div>
        </form>
        {linked && <div className="prefs-duo">{chat}{ways}</div>}
        {/* Keyed by what is saved: after Save, React resets a form to the defaults it first had, so a new key shows the new ones. */}
        <form key={[user.language, user.timezone, user.daily_pick, user.digest_day, user.expire_days, user.transcribe].join('|')}
          className="panel panel--sm" action={saveSchedule}>
          <div className="prefs-head">
            <span className="prefs-tile prefs-tile--yellow"><Icon name="sliders" /></span>
            <h2>{t.yours}</h2>
          </div>
          <p className="muted">{t.yoursText(admin)}</p>
          <div className="prefs-opts">
            <div className="prefs-opt">
              <span className="prefs-icon"><Icon name="chat" size={18} /></span>
              <label htmlFor="language">{t.language}</label>
              <select id="language" name="language" className="field field--tall" defaultValue={user.language ?? ''}>
                <option value="">{t.defaultIs(langName(defaults.language))}</option>
                {LANGUAGES.map((l) => <option key={l.code} value={l.code} lang={l.code}>{l.name}</option>)}
              </select>
              <p className="settings__how">{t.languageHow}{env('SIFT_LANGUAGE')}</p>
            </div>
            <div className="prefs-opt">
              <span className="prefs-icon"><Icon name="globe" size={18} /></span>
              <label htmlFor="timezone">{t.timezone}</label>
              <select id="timezone" name="timezone" className="field field--tall" defaultValue={user.timezone ?? ''}>
                <option value="">{t.defaultIs(defaults.zone)}</option>
                {zones.map((z) => <option key={z} value={z}>{z}</option>)}
              </select>
              <p className="settings__how">{t.timezoneHow}{env('SIFT_TIMEZONE')}</p>
            </div>
            <div className="prefs-opt">
              <span className="prefs-icon"><Icon name="sun" size={18} /></span>
              <label htmlFor="daily_pick">{t.pick}</label>
              <select id="daily_pick" name="daily_pick" className="field field--tall" defaultValue={user.daily_pick == null ? '' : user.daily_pick ? 'on' : 'off'}>
                <option value="">{t.defaultIs(defaults.pick ? t.on : t.off)}</option>
                <option value="on">{t.pickOn}</option>
                <option value="off">{t.pickOff}</option>
              </select>
              {admin && <p className="settings__how">{env('SIFT_DAILY_PICK')}</p>}
            </div>
            <div className="prefs-opt">
              <span className="prefs-icon"><Icon name="calendar" size={18} /></span>
              <label htmlFor="digest_day">{t.digest}</label>
              <select id="digest_day" name="digest_day" className="field field--tall" defaultValue={user.digest_day?.toLowerCase() ?? ''}>
                <option value="">{t.defaultIs(defaults.digest === null ? t.off : ui.time.days[defaults.digest])}</option>
                {DAYS.map((d, i) => <option key={d} value={d}>{ui.time.days[i]}</option>)}
                <option value="off">{t.offOption}</option>
              </select>
              {admin && <p className="settings__how">{env('SIFT_DIGEST_DAY')}</p>}
            </div>
            <div className="prefs-opt">
              <span className="prefs-icon"><Icon name="archive" size={18} /></span>
              <label htmlFor="expire_days">{t.expire}</label>
              <input id="expire_days" name="expire_days" type="number" inputMode="numeric" min={0} max={365} className="field field--tall"
                defaultValue={user.expire_days ?? ''} placeholder={t.defaultIs(defaults.days ? String(defaults.days) : t.off)} />
              <p className="settings__how">{t.expireHow}{env('SIFT_EXPIRE_DAYS')}</p>
            </div>
            {defaults.videos !== 'off' && tp === 'treg' && (
              <div className="prefs-opt">
                <span className="prefs-icon"><Icon name="video" size={18} /></span>
                <label htmlFor="transcribe">{t.videos}</label>
                <select id="transcribe" name="transcribe" className="field field--tall" defaultValue={user.transcribe ?? ''}>
                  <option value="">{t.defaultIs(defaults.videos === 'auto' ? t.videosWatchLower : t.videosAskLower)}</option>
                  <option value="auto">{t.videosWatch}</option>
                  <option value="ask">{t.videosAsk}</option>
                </select>
                <p className="settings__how">{t.videosHow}{env('SIFT_TRANSCRIBE')}</p>
              </div>
            )}
          </div>
          <div className="prefs-foot">
            <button type="submit" className="btn btn--dark">{t.saveSettings}</button>
          </div>
        </form>
        {!linked && ways}
        <section className="panel panel--sm">
          <div className="prefs-head">
            <span className="prefs-tile prefs-tile--pink"><Icon name="download" /></span>
            <h2>{t.data}</h2>
          </div>
          {limit != null && monthSaves != null && <p className="muted">{t.reads(monthSaves, limit)}</p>}
          <div className="prefs-data">
            <p className="muted">{t.dataText(stats.total)}</p>
            <div className="exports">
              {/* Plain links: the browser saves the file, and the route checks the session itself. */}
              <a className="btn btn--soft" href="/api/export?format=json" download>
                <Icon name="download" />
                <span>{t.json}</span>
              </a>
              <a className="btn btn--soft" href="/api/export?format=csv" download>
                <Icon name="download" />
                <span>{t.csv}</span>
              </a>
            </div>
            <p className="settings__how">
              {t.dataHow}
              {admin && <> Favorites as Markdown notes for a notes app: <code>npm run export-notes</code></>}
            </p>
          </div>
        </section>
        {hooksOk && webhooks}
        <ConnectedApps />
        {admin && (
          // For whoever runs this SiftLater: English, like the variable names it shows.
          <details className="panel panel--sm prefs-tech" lang="en" dir="ltr">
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
