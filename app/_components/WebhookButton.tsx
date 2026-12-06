'use client';

import { useActionState } from 'react';
import { connectWebhook } from '@/app/actions.ts';

/** For whoever runs this SiftLater, so in English like the rest of the technical settings. */
export function WebhookButton({ app, label }: { app: 'telegram' | 'whatsapp'; label: string }) {
  const [result, submit, pending] = useActionState(connectWebhook, '');
  return (
    <form action={submit} className="prefs-hook__form">
      <input type="hidden" name="app" value={app} />
      <button type="submit" className="btn btn--soft" disabled={pending}>{pending ? 'Connecting…' : label}</button>
      <span role="status">{result}</span>
    </form>
  );
}
