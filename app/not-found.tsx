import { connection } from 'next/server';
import { Sieve } from './_components/Sieve.tsx';
import { uiText } from '@/lib/session.ts';

export default async function NotFound() {
  // Rendered for each request, not ahead of time: only then do its scripts carry the request's nonce
  // (see proxy.ts), and the page's security policy lets nothing else run.
  await connection();
  const t = (await uiText()).notFound;
  // Signed-out visitors land here too (a dead share link), so the way out names the site, not the inbox.
  return (
    <main className="nf">
      <Sieve />
      <h1>
        {t.title[0]}<span>{t.title[1]}</span>
      </h1>
      <p>{t.text}</p>
      <a className="btn btn--dark" href="/">
        {t.home}
      </a>
    </main>
  );
}
