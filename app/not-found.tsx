import { connection } from 'next/server';

export default async function NotFound() {
  // Rendered for each request, not ahead of time: only then do its scripts carry the request's nonce
  // (see proxy.ts), and the page's security policy lets nothing else run.
  await connection();
  return (
    <main className="nf">
      <h1>Not found</h1>
      <p>That page does not exist, or the item was deleted.</p>
      <a className="btn btn--dark" href="/">Back to your inbox</a>
    </main>
  );
}
