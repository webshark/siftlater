import { createHash, randomUUID } from 'node:crypto';
import { sql } from './db.ts';
import type { WAChat } from './wa-storage.ts';

export type WaEvent = {
  id: string;
  chat: string;
  kind: 'text' | 'button' | 'reaction' | 'image';
  text: string;
  target?: string;
  image?: string;
  forwarded?: boolean;
  linking?: boolean;
};

const field = (s: unknown, max: number) => (typeof s === 'string' && s.length <= max ? s : '');
const messageId = (s: unknown) => (typeof s === 'string' && /^[A-Za-z0-9_-]{1,160}$/.test(s) ? s : undefined);

export function parseWaEvent(body: any, instance: string): WaEvent | null {
  const sender = body?.senderData;
  const chat = field(sender?.chatId, 40);
  if (
    body?.typeWebhook !== 'incomingMessageReceived' ||
    String(body.instanceData?.idInstance) !== instance ||
    !/^\d{5,20}@(?:c\.us|lid)$/.test(chat) ||
    sender.sender !== chat
  )
    return null;
  const id = messageId(body.idMessage);
  const m = body.messageData;
  if (!id || !m) return null;
  const extended = m.extendedTextMessageData;
  const quoted = messageId(m.quotedMessage?.stanzaId);
  const base = { id, chat };
  switch (m.typeMessage) {
    case 'interactiveButtonsResponse': {
      const response = m.interactiveButtonsResponse;
      const target = messageId(response?.stanzaId);
      const text = field(response?.selectedId, 64);
      return target && text && (!quoted || quoted === target) ? { ...base, kind: 'button', target, text } : null;
    }
    case 'reactionMessage':
      return quoted ? { ...base, kind: 'reaction', target: quoted, text: field(extended?.text, 32) } : null;
    case 'imageMessage':
    case 'documentMessage': {
      const f = m.fileMessageData;
      if (!f || (m.typeMessage === 'documentMessage' && !/^image\//i.test(f.mimeType ?? ''))) return null;
      return {
        ...base,
        kind: 'image',
        image: field(f.downloadUrl, 8192),
        text: field(f.caption, 16000),
        forwarded: f.isForwarded === true,
      };
    }
    case 'textMessage':
      return {
        ...base,
        kind: 'text',
        text: field(m.textMessageData?.textMessage, 16000),
        forwarded: m.textMessageData?.isForwarded === true,
      };
    case 'extendedTextMessage':
    case 'quotedMessage': {
      const target = messageId(extended?.stanzaId);
      if (target && quoted && target !== quoted) return null;
      return {
        ...base,
        kind: 'text',
        text: field(extended?.text, 16000),
        target: target ?? quoted,
        forwarded: extended?.isForwarded === true,
      };
    }
    default:
      return null;
  }
}

export async function enqueueWa(instance: string, uid: number, event: WaEvent) {
  await sql`insert into wa_seen(instance,event_id,user_id,payload) values(${instance},${event.id},${uid},${JSON.stringify(event)}::jsonb)
    on conflict(instance,event_id) do nothing`;
}

// Fewest starts first, then oldest: an event that keeps failing waits behind the ones that have not had their turn.
export async function claimWa(instance: string, event?: string) {
  const lease = randomUUID();
  const [r] = await sql`with job as (select event_id from wa_seen where instance=${instance} and payload is not null
    and (lease_until is null or lease_until<now()) and (${event ?? null}::text is null or event_id=${event ?? null})
    order by attempts,received_at limit 1 for update skip locked)
    update wa_seen w set lease_id=${lease},lease_until=now()+interval '6 minutes',attempts=w.attempts+1 from job
    where w.instance=${instance} and w.event_id=job.event_id returning user_id,payload,received_at,attempts`;
  return r ? { uid: Number(r.user_id), event: r.payload as WaEvent, lease, received: new Date(r.received_at), attempts: Number(r.attempts) } : null;
}

export async function finishWa(instance: string, event: string, lease: string) {
  await sql`update wa_seen set payload=null,lease_id=null,lease_until=null where instance=${instance} and event_id=${event} and lease_id=${lease}`;
}

// Checkpoint each externally visible or paid operation separately. A lost response may already have
// cost money. Preserve that receipt for reconciliation and never dispatch the same operation twice.
export async function waEffect(c: WAChat, key: string, perform: () => Promise<void>, interrupted?: () => Promise<void>) {
  if (!c.incoming) return perform();
  const effect = createHash('sha256').update(key).digest('hex');
  const args = [c.instance, c.incoming, effect] as const;
  const rows = await sql`insert into wa_effects(instance,event_id,effect) values(${args[0]},${args[1]},${args[2]})
    on conflict do nothing returning effect`;
  if (!rows.length) {
    const [old] = await sql`select finished from wa_effects where instance=${args[0]} and event_id=${args[1]} and effect=${args[2]}`;
    if (old?.finished || !interrupted) return;
    await interrupted();
  } else await perform();
  await sql`update wa_effects set finished=true where instance=${args[0]} and event_id=${args[1]} and effect=${args[2]}`;
}
