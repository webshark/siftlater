'use client';

import { Sieve } from './_components/Sieve.tsx';

// Shown when a page throws. The details stay in the server log (the browser gets only a digest).
export default function ErrorPage({ retry }: { error: unknown; retry: () => void }) {
  return (
    <main className="nf">
      <Sieve broke />
      <h1>
        Something <span>broke.</span>
      </h1>
      <p>That's on us. Your saved items are safe.</p>
      <button className="btn btn--dark" type="button" onClick={() => retry()}>
        Try again
      </button>
    </main>
  );
}
