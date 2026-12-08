import { mcpEnabled } from '@/lib/mcp-config.ts';
import { revalidatePath } from 'next/cache';
import { requireUser, uiLanguage } from '@/lib/session.ts';
import { connectionName, resource } from '@/lib/mcp-oauth.ts';
import { mcpCopy } from '@/lib/mcp-copy.ts';
import { timeZone } from '@/lib/when.ts';
import { sql } from '@/lib/db.ts';
import { McpCopy } from './McpCopy.tsx';

async function disconnect(data: FormData) {
  'use server';
  if (!mcpEnabled()) return;
  const u = await requireUser();
  const id = String(data.get('id'));
  if (/^\d{1,18}$/.test(id))
    await sql`delete from mcp_connections where user_id=${u.id} and id=${id}`;
  revalidatePath('/settings');
}
async function rename(data: FormData) {
  'use server';
  if (!mcpEnabled()) return;
  const u = await requireUser();
  const id = String(data.get('id'));
  const name = connectionName(data.get('nickname'));
  if (/^\d{1,18}$/.test(id) && name)
    await sql`update mcp_connections set label=${name} where user_id=${u.id} and id=${id} and redirect_uri like 'http://%'`;
  revalidatePath('/settings');
}
export async function ConnectedApps() {
  const u = await requireUser();
  if (!mcpEnabled()) return null;
  const lang = await uiLanguage(),
    t = mcpCopy[lang];
  const rows =
    await sql`select id,label,created_at,expires_at,redirect_uri from mcp_connections where user_id=${u.id} and access_hash is not null and expires_at>now() order by created_at desc, id desc`;
  const copy = { label: t.copy, done: t.copied, manual: t.manual };
  const dates = new Intl.DateTimeFormat(lang, { dateStyle: 'medium', timeZone: timeZone(u.timezone) });
  const times = new Intl.DateTimeFormat(lang, {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: timeZone(u.timezone),
  });
  return (
    <section id="connected-apps" className="panel mcp-settings">
      <h2>{t.title}</h2>
      <p>{t.intro}</p>
      <h3>{t.setup}</h3>
      <details>
        <summary>ChatGPT</summary>
        <ol>
          <li>{t.chat}</li>
          <li>
            {t.url}
            <McpCopy value={resource()} {...copy} />
          </li>
          <li>
            {t.create} {t.approve}
          </li>
        </ol>
      </details>
      <details>
        <summary>Codex</summary>
        <ol>
          <li>
            {t.codex}
            <McpCopy value={'codex mcp add siftlater --url ' + resource()} {...copy} />
          </li>
          <li>
            {t.codexNext}
            <McpCopy
              value={'codex mcp login siftlater'}
              {...copy}
            />
          </li>
          <li>{t.approve}</li>
        </ol>
      </details>
      <details>
        <summary>Claude Code</summary>
        <ol>
          <li>
            {t.cli}
            <McpCopy value={'claude mcp add --transport http --scope user siftlater ' + resource()} {...copy} />
          </li>
          <li>{t.cliNext}</li>
          <li>{t.approve}</li>
        </ol>
      </details>
      <p>{t.test}</p>
      <h3>{t.active}</h3>
      {rows.length === 0 ? (
        <p>{t.empty}</p>
      ) : (
        <>
          {rows.some((r) => r.label === 'Local app') && <p className="settings__how">{t.tip}</p>}
          {rows.map((r) => {
            const title = r.label === 'Local app' ? t.unnamed : r.label;
            return (
              <article key={r.id} className="mcp-entry">
                <div className="mcp-row">
                  <div>
                    <strong>
                      <bdi>{title}</bdi>
                    </strong>{' '}
                    <small>
                      · {t.connection} #{r.id}
                    </small>
                    <p>
                      {t.started} {times.format(new Date(r.created_at))} · {t.until}{' '}
                      {dates.format(new Date(r.expires_at))}
                    </p>
                  </div>
                  <form action={disconnect}>
                    <input type="hidden" name="id" value={r.id} />
                    <button className="btn btn--soft" aria-label={t.disconnect + ' ' + title + ' #' + r.id}>
                      {t.disconnect}
                    </button>
                  </form>
                </div>
                {r.redirect_uri.startsWith('http://') && (
                  <details>
                    <summary>{t.rename}</summary>
                    <form action={rename} className="exports">
                      <input type="hidden" name="id" value={r.id} />
                      <label>
                        {t.name}
                        <input
                          className="field"
                          name="nickname"
                          required
                          maxLength={64}
                          defaultValue={r.label === 'Local app' ? '' : r.label}
                          placeholder={t.example}
                        />
                      </label>
                      <button className="btn btn--soft">{t.save}</button>
                    </form>
                  </details>
                )}
              </article>
            );
          })}
        </>
      )}
    </section>
  );
}
