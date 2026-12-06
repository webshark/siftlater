'use client';

import { Sieve } from './_components/Sieve.tsx';
import { useText } from './_components/Lang.tsx';

// Shown when a page throws. The details stay in the server log (the browser gets only a digest).
export default function ErrorPage({ retry }: { error: unknown; retry: () => void }) {
  const t = useText().error;
  return (
    <main className="nf">
      <Sieve broke />
      <h1>
        {t.title[0]}<span>{t.title[1]}</span>
      </h1>
      <p>{t.text}</p>
      <button className="btn btn--dark" type="button" onClick={() => retry()}>
        {t.retry}
      </button>
    </main>
  );
}
