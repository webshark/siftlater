import { mcpEnabled } from '@/lib/mcp-config.ts';
import { notFound, redirect } from 'next/navigation';
import { requireUser, uiLanguage } from '@/lib/session.ts';
import { authorization, callback, grant } from '@/lib/mcp-oauth.ts';
import { mcpCopy } from '@/lib/mcp-copy.ts';
import { Logo } from '@/app/_components/Logo.tsx';

export const metadata = {
  title: 'Connect an app · SiftLater',
  robots: { index: false },
  referrer: 'no-referrer' as const,
};
export default async function Consent({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  if (!mcpEnabled()) notFound();
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(await searchParams)) {
    for (const v of Array.isArray(value) ? value : [value]) if (v !== undefined) params.append(key, v);
  }
  const user = await requireUser();
  const t = mcpCopy[await uiLanguage()];
  const a = authorization(params);
  const query = params.toString();
  async function decide(data: FormData) {
    'use server';
    if (!mcpEnabled()) notFound();
    const current = await requireUser();
    const request = authorization(new URLSearchParams(query));
    if (!request || current.id !== user.id) redirect('/settings');
    const code =
      data.get('choice') === 'allow'
        ? await grant(current.id, request, String(data.get('nickname') ?? ''))
        : undefined;
    redirect(callback(request, code));
  }
  return (
    <main className="login">
      <section className="login__card mcp-consent">
        <div className="brand">
          <Logo size={32} />
          <span className="brand__name">
            Sift<span>Later</span>
          </span>
        </div>
        {!a ? (
          <>
            <p>{t.invalid}</p>
            <a href="/settings">{t.settings}</a>
          </>
        ) : (
          <>
            <h1>{t.question}</h1>
            <p>
              <strong>{a.label === 'Local app' ? t.local : a.label}</strong>
              <br />
              {t.signed} <bdi>{user.email ?? user.name ?? 'SiftLater'}</bdi>
            </p>
            {a.label === 'Local app' && <p>{t.loop}</p>}
            <div className="mcp-permission">
              <h2>{t.read}</h2>
              <p>{t.detail}</p>
            </div>
            <p>{t.revoke}</p>
            <form action={decide} className="mcp-consent-form">
              {a.label === 'Local app' && (
                <label>
                  {t.name}
                  <input name="nickname" className="field" maxLength={64} placeholder={t.example} />
                </label>
              )}
              <div className="exports">
                <button className="btn btn--cta" name="choice" value="allow">
                  {t.allow}
                </button>
                <button className="btn btn--soft" name="choice" value="deny">
                  {t.deny}
                </button>
              </div>
            </form>
            <small>{t.next}</small>
          </>
        )}
      </section>
    </main>
  );
}
