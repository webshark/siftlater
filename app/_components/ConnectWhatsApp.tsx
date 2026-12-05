'use client';

import { useActionState, useState } from 'react';
import { AutoRefresh } from './AutoRefresh.tsx';
import { connectWhatsApp } from '@/app/actions.ts';

const feedback: Record<string, string> = {
  invalid: 'Enter your own number with its country code, for example +1 415 555 0123.',
  wait: 'Please wait a minute before sending another request.',
  limit: 'You’ve reached today’s limit for connection requests. Try again tomorrow.',
  unavailable: 'We couldn’t send a request to that number. Check the number and try again in a minute.',
  failed: 'We couldn’t confirm the request was sent. Check WhatsApp, then try again in a minute if needed.',
};

export function WhatsAppIcon() {
  return (
    <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
      {/* WhatsApp brand mark via Simple Icons (CC0). */}
      <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413Z" />
    </svg>
  );
}

/** `number` is the bot's own number, digits only. WhatsApp shows it, not a name, until the person saves it. */
export function ConnectWhatsApp({ number, refreshOnSend = false }: { number: string; refreshOnSend?: boolean }) {
  const [result, submit, pending] = useActionState(connectWhatsApp, '');
  const [phone, setPhone] = useState('');
  const [edited, setEdited] = useState(false);
  const status = edited || pending ? '' : result;
  const from = number ? <> from <bdi dir="ltr">+{number}</bdi></> : null;
  return (
    <form action={submit} className="connect-whatsapp" aria-label="Connect WhatsApp" onSubmit={() => setEdited(false)}>
      <label htmlFor="whatsapp-phone">Your WhatsApp number</label>
      <p id="whatsapp-phone-help">Include your country code. We’ll message you on WhatsApp{from}. Tap Connect in that message to finish.</p>
      <input id="whatsapp-phone" name="phone" className="field" type="tel" autoComplete="tel" dir="ltr"
        required readOnly={pending} maxLength={40} placeholder="+1 415 555 0123" value={phone}
        aria-describedby="whatsapp-phone-help whatsapp-request-status" aria-invalid={status === 'invalid' || undefined}
        onChange={(e) => { setPhone(e.target.value); setEdited(true); }} />
      <button type="submit" className="btn btn--whatsapp" disabled={pending}>
        <WhatsAppIcon />
        {pending ? 'Sending…' : 'Send WhatsApp message'}
      </button>
      {refreshOnSend && result === 'sent' && <AutoRefresh />}
      <span id="whatsapp-request-status" role="status">
        {status === 'sent'
          ? <>Open WhatsApp and look for the message{from}. The sender shows as a number until you save it. Tap Connect in it within 10 minutes.</>
          : feedback[status]}
      </span>
    </form>
  );
}
