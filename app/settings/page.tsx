import { requireUser } from '@/lib/session.ts';
import { sql, getSetting } from '@/lib/db.ts';
import {
  aiModel,
  aiProvider,
  botUsername,
  dailyPick,
  dayName,
  digestDay,
  embedSetup,
  expireDays,
  searchCutoff,
  sharing,
  speechSetup,
  transcribeMode,
  transcriptProvider,
} from '@/lib/config.ts';
import { missingKeys } from '@/lib/models.ts';
import { timeZone } from '@/lib/when.ts';
import { Icon } from '@/app/_components/Icon.tsx';
import { Credit } from '@/app/_components/Credit.tsx';

export const metadata = { title: 'Settings · SiftLater' };

const PROVIDER_NAME = { gateway: 'Vercel AI Gateway', openai: 'OpenAI', anthropic: 'Anthropic', openrouter: 'OpenRouter', ollama: 'Ollama' } as const;

// Read-only: what this SiftLater is set up to do. Settings live in the environment (Vercel project or .env.local),
// so this page shows each one with the variable that changes it, and never shows a key's value.
// The one thing to do here is download your items (see app/api/export).
export default async function SettingsPage() {
  const user = await requireUser();
  const uid = user.id;
  const owner = user.chat_id;
  const embed = embedSetup();
  const speech = speechSetup();
  const [[stats], profile] = await Promise.all([
    sql`select (select count(*)::int from notes where user_id = ${uid}) as notes,
               (select count(*)::int from items where user_id = ${uid}) as total,
               (select count(*)::int from items where user_id = ${uid} and status = 'ready') as ready,
               (select count(*)::int from items where user_id = ${uid} and status = 'ready' and embed_model = ${embed?.key ?? null}) as embedded,
               (select count(*)::int from items where user_id = ${uid} and share_token is not null) as shared,
               current_user as db_role,
               (select tableowner = current_user from pg_tables where schemaname = 'public' and tablename = 'items')
                 or has_schema_privilege('public', 'CREATE') as db_can_change`,
    getSetting(uid, 'career_profile').catch(() => null),
  ]);
  const missing = missingKeys();
  const digest = digestDay(user);
  const days = expireDays(user);
  const tp = transcriptProvider();

  const rows: { group: string; items: [string, string, string][] }[] = [
    {
      group: 'Required',
      items: [
        ['Telegram', owner ? `Connected to your chat${botUsername() ? ` (@${botUsername()})` : ''}` : 'Not connected yet: use Connect Telegram on the inbox', 'TELEGRAM_BOT_TOKEN'],
        ['AI model', `${PROVIDER_NAME[aiProvider()]}, ${aiModel()}${missing.length ? `. Missing: ${missing.join(', ')}` : ''}`, 'SIFT_AI, SIFT_MODEL'],
        ['Database', stats.db_can_change ? `Connected as ${stats.db_role}, which can also change tables` : `Connected as ${stats.db_role}: rows only, tables cannot be changed`, 'DATABASE_APP_URL'],
      ],
    },
    {
      group: 'Reading',
      items: [
        [
          'Video transcripts',
          transcribeMode() === 'off'
            ? tp ? 'Off' : 'Off (no transcript key set)'
            : `${transcribeMode() === 'ask' ? 'Subtitles automatically; audio after you tap' : 'Automatic, audio included'}, through ${tp === 'treg' ? 'treg' : 'ScrapeCreators'}`,
          'SIFT_TRANSCRIBE, SIFT_TRANSCRIPT_PROVIDER',
        ],
        ['Your notes', stats.notes ? `${stats.notes} notes imported${profile ? ', work profile built' : ', profile builds on the next save'}` : 'None imported: items have no "connects to your work" section', 'npm run import-notes'],
      ],
    },
    {
      group: 'Finding and listening',
      items: [
        ['Search by meaning', embed ? `${PROVIDER_NAME[embed.provider]}, ${embed.model}. ${stats.embedded} of ${stats.ready} items ready, match floor ${searchCutoff()}` : 'Off: word search only', 'SIFT_SEARCH_MEANING, SIFT_EMBED_AI, SIFT_EMBED_MODEL'],
        ['Listen in Telegram', speech ? `${PROVIDER_NAME[speech.provider]}, ${speech.model}` : 'Off (the site\'s Listen button uses your device\'s voice)', 'SIFT_LISTEN, SIFT_SPEECH_AI'],
        ['Share links', sharing() ? `On, ${stats.shared} shared now` : 'Off: no public pages', 'SIFT_SHARING'],
      ],
    },
    {
      group: 'Schedule',
      items: [
        ['Time zone', timeZone(user.timezone), 'SIFT_TIMEZONE'],
        ['Morning pick', dailyPick(user) ? 'Every morning at 09:00' : 'Off (items back from Later still arrive)', 'SIFT_DAILY_PICK'],
        ['Weekly digest', digest === null ? 'Off' : `${dayName(digest)} at 09:00`, 'SIFT_DIGEST_DAY'],
        ['Auto-archive', days ? `Unopened items after ${days} days, with a warning first` : 'Off', 'SIFT_EXPIRE_DAYS'],
      ],
    },
  ];

  return (
    <div className="page">
      <div className="wrap wrap--item">
        <header className="bar bar--item">
          <a className="btn btn--soft back" href="/">
            <Icon name="back" size={18} />
            <span className="back__text">Back</span>
          </a>
        </header>
        <section className="head">
          <h1>Settings</h1>
          <p>What this SiftLater is set up to do. Change a setting in your Vercel project (or .env.local) and redeploy.</p>
        </section>
        {rows.map((r) => (
          <section key={r.group} className="panel panel--sm">
            <h2 className="eyebrow">{r.group}</h2>
            <dl className="settings">
              {r.items.map(([name, value, how]) => (
                <div key={name} className="settings__row">
                  <dt>{name}</dt>
                  <dd>{value}</dd>
                  <dd className="settings__how"><code>{how}</code></dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
        <section className="panel panel--sm">
          <h2 className="eyebrow">Your data</h2>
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
            Kept items as Markdown notes for a notes app: <code>npm run export-notes</code>
          </p>
        </section>
        <footer className="foot">
          <Credit />
        </footer>
      </div>
    </div>
  );
}
