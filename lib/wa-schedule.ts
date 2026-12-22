// Scheduled work is reserved per local day before any provider call. Green-API's queue
// acceptance identifies a send. Only its delivered/read webhook advances the user's clocks.
import { randomBytes } from 'node:crypto';
import { getSetting, setSetting, sql } from './db.ts';
import { applyScheduledReceipt } from './items.ts';
import { getUser } from './users.ts';
import { OWNER_ID } from './auth.ts';
import { send as telegramSend, siteUrl } from './telegram.ts';
import { preferredChat, whatsAppSchedules } from './config.ts';
import { confirmCard, recordCard, type WAChat } from './wa-storage.ts';
import { green, waSend } from './whatsapp.ts';
import { botStrings } from './i18n/bot.ts';
import { language } from './config.ts';

export type ScheduleKind = 'pick' | 'wake' | 'warn' | 'digest' | 'resurface' | 'notice';
const cards = new Set<ScheduleKind>(['pick', 'wake', 'resurface']);

export async function queueSchedule(c: WAChat, day: string, kind: ScheduleKind, ids: number[], body: string, slot: string = kind) {
  const nonce = randomBytes(16).toString('hex');
  const link = cards.has(kind) ? `${siteUrl()}/item/${ids[0]}` : `${siteUrl()}/#wa-${nonce}`;
  await sql`insert into wa_schedule(nonce,instance,chat,user_id,slot,kind,item_ids,body)
    select ${nonce},${c.instance},${c.chat},id,${day + ':' + slot},${kind},${ids}::bigint[],${body + '\n' + link}
    from users where id=${c.uid} and status='active' and wa_chat_id=${c.chat} and wa_instance=${c.instance}
    on conflict(user_id,slot) do nothing`;
}

export async function bindScheduled(c: WAChat, nonce: string, id: string) {
  const [r] = await sql`update wa_schedule set message_id=${id},body=null where nonce=${nonce} and instance=${c.instance}
    and chat=${c.chat} and user_id=${c.uid} and started_at is not null and (message_id is null or message_id=${id}) returning kind`;
  if (!r) return;
  if (cards.has(r.kind)) await confirmCard(c, nonce, id);
  await applyScheduledReceipt(c.uid, c.instance, c.chat, id);
}

export async function recordDelivery(instance: string, chat: string, id: string, seconds: number) {
  // Only retain unmatched receipts while a send to this same active recipient awaits its ID.
  const [r] = await sql`insert into wa_delivery(instance,chat,message_id,user_id,delivered_at)
    select ${instance},${chat},${id},u.id,least(now(),to_timestamp(${seconds})) from users u
    where u.status='active' and u.wa_instance=${instance} and u.wa_chat_id=${chat}
      and exists(select from wa_schedule s where s.user_id=u.id and s.instance=${instance} and s.chat=${chat}
        and s.started_at is not null and (s.message_id=${id} or (s.message_id is null and s.body is not null))
        and s.applied_at is null and s.created_at < to_timestamp(${seconds}+1))
    on conflict(instance,chat,message_id) do update set delivered_at=least(wa_delivery.delivered_at,excluded.delivered_at)
      where wa_delivery.user_id=excluded.user_id returning user_id`;
  if (r) await applyScheduledReceipt(Number(r.user_id), instance, chat, id);
}

export async function setInstanceState(instance: string, state: string, seconds: number) {
  const alert = ['blocked','notAuthorized','yellowCard','suspended','sleepMode'].includes(state);
  await sql`insert into wa_instance_state(instance,state,changed_at,alert_pending) values(${instance},${state},${seconds},${alert})
    on conflict(instance) do update set state=excluded.state,changed_at=excluded.changed_at,
      alerted=case when excluded.state='authorized' then false else wa_instance_state.alerted end,
      alert_pending=case when excluded.state='authorized' then false else wa_instance_state.alert_pending or (excluded.alert_pending and not wa_instance_state.alerted) end
    where wa_instance_state.changed_at < excluded.changed_at or
      (wa_instance_state.changed_at=excluded.changed_at and wa_instance_state.state<>excluded.state and excluded.state<>'authorized')`;
}

/** Asks Green-API for the state itself, because the webhook that reports a logout can get lost. */
export async function checkInstance(instance: string) {
  const state = (await green('getStateInstance'))?.stateInstance;
  if (!states.has(state)) return;
  const [known] = await sql`select state from wa_instance_state where instance=${instance}`;
  // Only a change is written, so changed_at keeps saying when the number went down.
  if (known?.state !== state) await setInstanceState(instance, state, Math.floor(Date.now() / 1000));
}

// One message is easy to miss among the day's cards, so it repeats for as long as the number is down.
const REMIND_MS = 3 * 3_600_000;

async function alertOwner(instance: string) {
  const remind = Date.now() - Number((await getSetting(OWNER_ID, 'wa_alert_at')) ?? 0) >= REMIND_MS;
  const [r] = await sql`update wa_instance_state set alerted=true,alert_pending=false where instance=${instance}
    and (alert_pending or (${remind} and alerted and state<>'authorized')) returning changed_at`;
  if (!r) return;
  console.warn('WhatsApp instance unavailable. Scheduled sends paused.');
  try {
    await setSetting(OWNER_ID, 'wa_alert_at', String(Date.now()));
    const owner = await getUser(OWNER_ID);
    if (owner?.status === 'active' && owner.chat_id) await telegramSend(owner.chat_id, botStrings(language(owner)).whatsAppDown);
  } catch { await sql`update wa_instance_state set alerted=false,alert_pending=true where instance=${instance} and changed_at=${r.changed_at}`; }
}

// The webhook for an API send and the outgoing journal carry our unique link or button ID.
// A lost HTTP response can be reconciled without sending the same message a second time.
export function scheduleNonce(text: unknown, button: unknown): string | undefined {
  if (typeof button === 'string') return /^keep:([a-f0-9]{32})$/.exec(button)?.[1];
  if (typeof text !== 'string') return;
  const link = text.trimEnd().split('\n').at(-1);
  if (link?.startsWith(siteUrl() + '/#wa-')) return /#wa-([a-f0-9]{32})$/.exec(link)?.[1];
}

// After an ambiguous API response the journal is the fallback when the outgoing webhook
// also went missing. Match our nonce, never a title or the recipient's most recent message.
async function reconcileSchedule(instance: string) {
  const [r] = await sql`with candidate as (
    select s.nonce from wa_schedule s join users u on u.id=s.user_id
    where s.instance=${instance} and s.body is not null and s.started_at < now()-interval '5 minutes'
      and s.created_at>now()-interval '1 day' and (checked_at is null or checked_at<now()-interval '1 hour')
      and u.status='active' and u.wa_instance=s.instance and u.wa_chat_id=s.chat
    order by checked_at nulls first,s.started_at limit 1 for update of s skip locked)
    update wa_schedule s set checked_at=now() from candidate where s.nonce=candidate.nonce returning s.*`;
  if (!r) return;
  const history = await green('getChatHistory', {chatId:r.chat,count:100});
  const found = Array.isArray(history) && history.find(m => m.type==='outgoing' && m.sendByApi===true &&
    m.chatId===r.chat && typeof m.idMessage==='string' &&
    scheduleNonce(m.textMessage, m.interactiveButtons?.buttons?.[0]?.buttonId)===r.nonce);
  if (found) await bindScheduled({instance,chat:r.chat,uid:Number(r.user_id)},r.nonce,found.idMessage);
}

export async function runScheduleQueue(instance: string) {
  await alertOwner(instance);
  await sql`delete from wa_delivery where delivered_at < now()-interval '3 days'`;
  await sql`delete from wa_schedule where created_at < now()-interval '3 days'`;
  // Recovery also covers a process stopping after the send ID and receipt were
  // committed independently, before either worker finished applying them.
  const ready = await sql`select s.user_id,s.chat,s.message_id from wa_schedule s
    join wa_delivery d using(instance,chat,message_id,user_id) join users u on u.id=s.user_id
    where s.instance=${instance} and s.applied_at is null and u.status='active'
      and u.wa_instance=s.instance and u.wa_chat_id=s.chat limit 50`;
  for (const r of ready) await applyScheduledReceipt(Number(r.user_id), instance, r.chat, r.message_id);
  if (!whatsAppSchedules()) return;
  await reconcileSchedule(instance).catch(() => console.warn('WhatsApp journal unavailable.'));
  const until = Date.now() + 100_000;
  for (let n = 0; n < 40 && Date.now() < until; n++) {
    const [r] = await sql`with job as (
      select s.nonce from wa_schedule s join users u on u.id=s.user_id where s.instance=${instance}
        and s.body is not null and s.started_at is null and s.created_at>now()-interval '20 hours'
        and u.status='active' and u.wa_instance=s.instance and u.wa_chat_id=s.chat
        and (u.tg_chat_id is null or ${preferredChat() === 'whatsapp'})
        and not exists(select from wa_instance_state where instance=s.instance and state<>'authorized')
      order by s.created_at limit 1 for update of s skip locked)
      update wa_schedule s set started_at=now() from job where s.nonce=job.nonce
      returning s.*, (select language from users where id=s.user_id) as language`;
    if (!r) break;
    const c = { instance, chat: r.chat, uid: Number(r.user_id) };
    try {
      const actions = cards.has(r.kind) ? (['keep','later','drop'] as const) : [];
      if (actions.length) await recordCard(c, 'pending:' + r.nonce, { kind:'item', id:Number(r.item_ids[0]), actions:[...actions], nonce:r.nonce });
      // Sent later, outside the user's own work, so the buttons take their language from the row, like the body did.
      const id = await waSend(c.chat, r.body, [...actions], r.nonce, botStrings(language({ language: r.language })));
      await bindScheduled(c, r.nonce, id);
    } catch { console.warn('Scheduled WhatsApp send awaiting reconciliation.'); }
  }
}

const states = new Set(['authorized','notAuthorized','starting','blocked','suspended','yellowCard','sleepMode']);
export async function scheduleWebhook(body: any, instance: string) {
  if (!body || String(body.instanceData?.idInstance) !== instance) return;
  const seconds = body.timestamp;
  if (!Number.isSafeInteger(seconds) || seconds <= 0 || seconds > Date.now()/1000 + 300) return;
  if (body.typeWebhook === 'stateInstanceChanged' && states.has(body.stateInstance))
    return setInstanceState(instance, body.stateInstance, seconds);
  const outgoing = body.typeWebhook === 'outgoingAPIMessageReceived';
  const chat = outgoing ? body.senderData?.chatId : body.chatId;
  if (typeof chat !== 'string' || !/^\d{5,20}@(?:c\.us|lid)$/.test(chat) ||
      typeof body.idMessage !== 'string' || !/^[A-Za-z0-9_-]{1,160}$/.test(body.idMessage)) return;
  if (body.typeWebhook === 'outgoingMessageStatus' && body.sendByApi === true && ['delivered','read'].includes(body.status))
    return recordDelivery(instance, chat, body.idMessage, seconds);
  if (outgoing) {
    const m = body.messageData;
    const nonce = scheduleNonce(m?.textMessageData?.textMessage ?? m?.extendedTextMessageData?.text,
      m?.interactiveButtons?.buttons?.[0]?.buttonId);
    if (nonce) {
      const [user] = await sql`select id from users where status='active' and wa_instance=${instance} and wa_chat_id=${chat}`;
      if (user) await bindScheduled({instance,chat,uid:Number(user.id)}, nonce, body.idMessage);
    }
  }
}
