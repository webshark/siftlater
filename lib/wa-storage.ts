import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { OWNER_ID } from './auth.ts';
import { whatsAppNumber, whatsAppOwnerOnly, whatsAppOwnerCode, whatsAppSetup } from './config.ts';
import { sql } from './db.ts';
import { esc, isLinkCode } from './telegram.ts';
import type { User } from './users.ts';
import { green, waSend, waText, type ButtonId } from './whatsapp.ts';
import { botStrings, say } from './i18n/bot.ts';
import { language } from './config.ts';

export type WAChat = { uid: number; instance: string; chat: string; incoming?: string };
export type WaCard = { kind: 'item' | 'audio'; id: number; actions: ButtonId[]; revision?: string; nonce?: string };
export async function recordCard(c: WAChat, message: string, card: WaCard) {
  await sql`insert into wa_sent(instance,chat,message_id,user_id,kind,item_id,actions,revision,nonce,next_check)
    values (${c.instance},${c.chat},${message},${c.uid},${card.kind},${card.id},${card.actions}::text[],${card.revision ?? null}::timestamptz,
            ${card.nonce ?? null},case when ${Boolean(card.nonce)} then now()+interval '6 minutes' end)`;
}

export async function findCard(c: WAChat, message: string): Promise<WaCard | null> {
  const [r] = await sql`select s.kind,s.item_id,s.actions,s.nonce,s.revision::text from wa_sent s join users u on u.id=s.user_id
    where s.instance=${c.instance} and s.chat=${c.chat} and s.message_id=${message} and s.user_id=${c.uid}
      and u.wa_chat_id=s.chat and u.wa_instance=s.instance and u.status='active'`;
  return r ? { kind: r.kind, id: Number(r.item_id), actions: r.actions, revision: r.revision, nonce: r.nonce } : null;
}

const pairingMessage = 'Please connect this WhatsApp chat to my SiftLater account.';

export function waPairingCode(text: string) {
  const value = text.trim().replaceAll('\r\n', '\n');
  const prefix = pairingMessage + '\n\nPairing code: ';
  const code = value.startsWith(prefix) ? value.slice(prefix.length) : value;
  return isLinkCode(code) ? code : null;
}

export function canConnectWhatsApp(user: User) {
  return (!whatsAppOwnerOnly() || user.id === OWNER_ID) && user.status === 'active' && !user.wa_chat_id && Boolean(whatsAppNumber() && whatsAppSetup())
    && (user.id !== OWNER_ID || isLinkCode(whatsAppOwnerCode()));
}

async function waConnectCode(user: User) {
  if (!canConnectWhatsApp(user)) return null;
  let code = whatsAppOwnerCode();
  if (user.id !== OWNER_ID) {
    const [current] = await sql`select wa_link_code from users where id=${user.id} and status='active' and wa_chat_id is null`;
    if (!current) return null;
    code = current.wa_link_code;
    if (!code) {
      const [r] = await sql`update users set wa_link_code=coalesce(wa_link_code,${randomBytes(24).toString('base64url')})
        where id=${user.id} and wa_chat_id is null and status='active' returning wa_link_code`;
      code = r?.wa_link_code;
    }
  }
  return isLinkCode(code) ? code : null;
}

const hash = (code: string) => createHash('sha256').update(code).digest('hex');
export async function linkCandidate(code: string, chat: string) {
  if (!isLinkCode(code)) return null;
  const owner = code === whatsAppOwnerCode();
  const [r] = await sql`select id,email from users where status='active' and wa_chat_id is null
    and (id=${OWNER_ID} or ${!whatsAppOwnerOnly()}) and ((id=${OWNER_ID} and ${owner}) or (id<>${OWNER_ID} and wa_link_code=${code}))
    and not exists(select 1 from users where wa_chat_id=${chat})`;
  return r ? { id: Number(r.id), email: r.email as string | null } : null;
}

export async function startChallenge(c: WAChat, code: string) {
  const nonce = randomUUID();
  await sql`insert into wa_challenges(instance,chat,user_id,code_hash,nonce,expires_at)
    values(${c.instance},${c.chat},${c.uid},${hash(code)},${nonce},now()+interval '10 minutes')
    on conflict(instance,chat,user_id) do update set code_hash=excluded.code_hash,nonce=excluded.nonce,
    expires_at=excluded.expires_at,message_id=null,requested_at=null`;
  return nonce;
}

export function internationalNumber(input: unknown) {
  if (typeof input !== 'string' || input.length > 40) return null;
  // "+44 (0)20 ..." is how some countries print a number: the bracketed zero is not dialled from abroad.
  const digits = input.trim().replace('(0)', '').replace(/[ ()-]/g, '').match(/^(?:\+|00)([1-9]\d{6,14})$/);
  return digits?.[1] ?? null;
}

/** The prompt, and its button, in the account's own language: its owner asked for it. */
export async function sendConnectPrompt(c: WAChat, nonce: string, who: Pick<User, 'email'> & Partial<Pick<User, 'language'>>) {
  // Without the account's row at hand (a pairing message), the language of the work running for it (forUser).
  const t = who.language === undefined ? say() : botStrings(language(who));
  const account = who.email ? waText(esc(who.email)) : c.uid === OWNER_ID ? null : t.accountNumber(c.uid);
  const message = await waSend(c.chat, t.connectWhatsApp(account), ['connect'], undefined, t);
  return bindPrompt(c, nonce, message);
}

// Every request makes the shared number message someone who may never have heard of SiftLater.
export const DAILY_REQUESTS = 5;

export async function requestWaConnection(user: User, input: unknown) {
  const number = internationalNumber(input);
  if (!number || number === whatsAppNumber()) return 'invalid';
  const setup = whatsAppSetup();
  const code = await waConnectCode(user);
  if (!setup || !code) return 'unavailable';
  const c = { uid: user.id, instance: setup.instance, chat: number + '@c.us' };
  const nonce = randomUUID();
  // Serialize requests per account: one a minute, DAILY_REQUESTS a day. A correction invalidates the
  // earlier prompt, even if its recipient taps later. Each account holds its own request for a number,
  // so nobody can keep a number's owner from connecting it.
  const [r] = await sql`with requester as (
    update users set wa_request_at=now(), wa_request_day=current_date,
      wa_request_count=case when wa_request_day=current_date then wa_request_count+1 else 1 end
    where id=${user.id} and status='active' and wa_chat_id is null
      and (wa_request_at is null or wa_request_at <= now()-interval '1 minute')
      and (wa_request_day is distinct from current_date or wa_request_count < ${DAILY_REQUESTS})
      and (id=${OWNER_ID} or wa_link_code=${code})
    returning id,wa_request_at
  ), swept as (
    delete from wa_challenges q using requester where (q.expires_at<=now() or q.user_id=requester.id)
      and not (q.user_id=requester.id and q.instance=${c.instance} and q.chat=${c.chat})
  ), reserved as (
    insert into wa_challenges(instance,chat,user_id,code_hash,nonce,expires_at,requested_at)
    select ${c.instance},${c.chat},id,${hash(code)},${nonce},now()+interval '10 minutes',wa_request_at
    from requester where not exists(select 1 from users where wa_chat_id=${c.chat})
    on conflict(instance,chat,user_id) do update set code_hash=excluded.code_hash,
      nonce=excluded.nonce,expires_at=excluded.expires_at,requested_at=excluded.requested_at,message_id=null
    returning user_id
  ) select exists(select from requester) as attempted, exists(select from reserved) as reserved,
      coalesce((select wa_request_day=current_date and wa_request_count>=${DAILY_REQUESTS} from users where id=${user.id}), false) as capped,
      exists(select from users where wa_chat_id=${c.chat} and wa_instance=${c.instance} and status='active') as taken`;
  if (!r.attempted) return r.capped ? 'limit' : 'wait';
  if (!r.reserved) {
    // The number already belongs to an account. The answer is the same as for any other number, so this
    // form cannot be used to look numbers up; the chat that holds it is told instead.
    if (r.taken)
      await waSend(c.chat, say().numberTaken).catch(() => {});
    return 'sent';
  }
  return await sendConnectPrompt(c, nonce, user) ? 'sent' : 'unavailable';
}

/** Unlinks a user's WhatsApp chat; with `chat`, only when that is the chat linked. Saved items stay. */
export async function disconnectWhatsApp(uid: number, chat?: string) {
  // Queued sends, cards and waiting events each check the linked chat again before acting, so they lapse.
  const rows = await sql`update users set wa_chat_id=null, wa_instance=null where id=${uid} and wa_chat_id is not null
    and (${chat ?? null}::text is null or wa_chat_id=${chat ?? null}) returning id`;
  return rows.length > 0;
}

export async function bindPrompt(c: WAChat, nonce: string, message: string) {
  const rows = await sql`update wa_challenges set message_id=${message} where instance=${c.instance} and chat=${c.chat}
    and user_id=${c.uid} and nonce=${nonce} returning user_id`;
  return rows.length > 0;
}

export async function challengeUser(instance: string, chat: string, message: string) {
  const [r] = await sql`select user_id from wa_challenges where instance=${instance} and chat=${chat}
    and message_id=${message} and expires_at>now()`;
  return r ? Number(r.user_id) : null;
}

export async function acceptChallenge(c: WAChat, message: string) {
  const ownerCode = whatsAppOwnerCode();
  try {
    const rows = await sql`with linked as (
      update users u set wa_chat_id=${c.chat}, wa_instance=${c.instance}, wa_link_code=null
      from wa_challenges q where q.instance=${c.instance} and q.chat=${c.chat} and q.message_id=${message}
      and (u.id=${OWNER_ID} or ${!whatsAppOwnerOnly()}) and q.user_id=u.id and u.id=${c.uid} and u.status='active' and u.wa_chat_id is null and q.expires_at>now()
      and (q.requested_at is null or q.requested_at=u.wa_request_at)
      and q.code_hash=encode(sha256(convert_to(case when u.id=${OWNER_ID} then ${isLinkCode(ownerCode) ? ownerCode : null} else u.wa_link_code end,'UTF8')),'hex')
      and not exists(select 1 from users where wa_chat_id=${c.chat}) returning u.id)
      delete from wa_challenges q using linked where q.user_id=linked.id or (q.instance=${c.instance} and q.chat=${c.chat})
      returning q.user_id`;
    return rows.length > 0;
  } catch (e) {
    if ((e as { code?: string }).code === '23505') return false;
    throw e;
  }
}

// Reserve a send before contacting Green-API. Its opaque button IDs let a worker recover the
// provider message ID if the process died between acceptance and recording the response.
export async function confirmCard(c: WAChat, nonce: string, providerId: string) {
  await sql`update wa_sent set message_id=${providerId}, next_check=null where instance=${c.instance}
    and chat=${c.chat} and user_id=${c.uid} and message_id=${'pending:' + nonce}`;
}

function journalMatch(row: any, c: WAChat, nonce: string, actions: ButtonId[]) {
  const offered = row?.interactiveButtons?.buttons;
  return (
    row?.type === 'outgoing' &&
    row.sendByApi === true &&
    row.chatId === c.chat &&
    typeof row.idMessage === 'string' &&
    row.typeMessage === 'interactiveButtons' &&
    Array.isArray(offered) &&
    offered.length === actions.length &&
    actions.every((a) => offered.some((b) => b?.buttonId === `${a}:${nonce}`))
  );
}

export async function cardForTap(c: WAChat, message: string, selected: string) {
  const known = await findCard(c, message);
  if (known) return known;
  const nonce = selected.match(/^[a-z]+:([a-f0-9]{32})$/)?.[1];
  if (!nonce) return null;
  const pending = await findCard(c, 'pending:' + nonce);
  if (!pending) return null;
  const row = await green('getMessage', { chatId: c.chat, idMessage: message });
  if (row?.idMessage !== message || !journalMatch(row, c, nonce, pending.actions)) return null;
  await confirmCard(c, nonce, message);
  return pending;
}

export async function reconcileCard(instance: string) {
  const [p] = await sql`with candidate as (select s.chat,s.message_id from wa_sent s join users u on u.id=s.user_id
    where s.instance=${instance} and s.next_check<=now() and s.created_at>now()-interval '2 days'
      and u.status='active' and u.wa_chat_id=s.chat and u.wa_instance=s.instance
    order by s.next_check limit 1 for update of s skip locked)
    update wa_sent s set next_check=now()+interval '1 hour' from candidate
    where s.instance=${instance} and s.chat=candidate.chat and s.message_id=candidate.message_id
    returning s.chat,s.user_id,s.nonce,s.actions`;
  if (!p) return;
  const c = { instance, chat: p.chat, uid: Number(p.user_id) };
  const history = await green('getChatHistory', { chatId: c.chat, count: 100 });
  const found = Array.isArray(history) && history.find((row) => journalMatch(row, c, p.nonce, p.actions));
  if (found) await confirmCard(c, p.nonce, found.idMessage);
}
