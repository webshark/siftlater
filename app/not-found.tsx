import { connection } from 'next/server';
import { Sieve } from './_components/Sieve.tsx';

export default async function NotFound() {
  // Rendered for each request, not ahead of time: only then do its scripts carry the request's nonce
  // (see proxy.ts), and the page's security policy lets nothing else run.
  await connection();
  // Signed-out visitors land here too (a dead share link), so the way out names the site, not the inbox.
  return (
    <main className="nf">
      <Sieve />
      <h1>
        This one <span>fell through.</span>
      </h1>
      <p>That page doesn't exist or was deleted.</p>
      <a className="btn btn--dark" href="/">
        Go to SiftLater
      </a>
    </main>
  );
}
