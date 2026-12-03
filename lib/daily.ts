// The morning run: archive what was warned and ignored, warn what is about to go, bring back snoozed
// items, send today's pick, and fill in missing search-by-meaning vectors. No summaries are made here.
import { embed, embedAll, embedKey } from './ai.ts';
import { cardText, sendCard } from './bot.ts';
import { forUser } from './usage.ts';
import {
  archiveExpired,
  counts,
  dueForLastCall,
  markPicked,
  markWarned,
  missingEmbeddings,
  pickForToday,
  setEmbedding,
  wakeSnoozed,
  warnDays,
} from './items.ts';
import { esc, noLinks, send, siteUrl } from './telegram.ts';
import { scheduledChat } from './chat.ts';
import { queueSchedule } from './wa-schedule.ts';
import { waText } from './whatsapp.ts';
import { localDate, localHour, localWeekday, timeZone } from './when.ts';
import { dailyPick, digestDay, expireDays } from './config.ts';
import { activeUsers, type User } from './users.ts';

/** The morning run and the digest go out at this hour, on each user's own clock. */
export const MORNING_HOUR = 9;

/**
 * The scheduled routes fire every hour; this runs `fn` for every active user whose clock shows the morning
 * hour right now, one user at a time. One user's failure is logged and never stops the others.
 */
// ponytail: users one after another in one function run. Fan out over Vercel Queues when that outgrows its time limit.
export async function forMorningUsers(label: string, now: Date, fn: (user: User) => Promise<void>): Promise<void> {
  for (const user of await activeUsers()) {
    if (localHour(now, timeZone(user.timezone)) !== MORNING_HOUR) continue;
    try {
      await forUser(user.id, () => fn(user));
    } catch (e) {
      console.error(`${label} for user ${user.id} failed:`, (e as Error)?.message);
    }
  }
}

/** How many items today's pick sends: more when more is waiting, never more than three. */
export const pickCount = (waiting: number) => (waiting >= 10 ? 3 : waiting >= 4 ? 2 : waiting > 0 ? 1 : 0);

// ponytail: at most four item cards a morning (returning snoozes first, then picks), so the chat stays readable.
const MAX_CARDS = 4;
// Names per "last call" message. Only the items named are counted as warned; the rest wait for tomorrow's.
const WARN_LIST = 25;

/** One user's morning, in their own chat, by their own preferences. */
export async function runDaily(user: User, now = new Date()): Promise<string[]> {
  const log: string[] = [];
  const uid = user.id;
  const owner = scheduledChat(user);
  const day = localDate(now, timeZone(user.timezone));
  const wokenIds: number[] = [];
  const days = expireDays(user);
  // Each step stands alone: one failed Telegram send must not stop the others.
  const step = async (name: string, fn: () => Promise<void>) => {
    try {
      await fn();
    } catch (e) {
      console.error(`daily ${name} failed:`, (e as Error)?.message);
      log.push(`${name} failed`);
    }
  };

  {
    let cards = 0;
    // Snoozes end first, so an item coming back is never warned or archived on its return morning.
    await step('wake', async () => {
      const woken = await wakeSnoozed(uid, typeof owner === 'number');
      wokenIds.push(...woken.map(i => i.id));
      if (!owner) return;
      for (const item of woken.slice(0, MAX_CARDS)) {
        if (typeof owner === 'number') await sendCard(owner, item, 'Back from Later');
        else await queueSchedule(owner, day, 'wake', [item.id], waText(cardText(item, 'Back from Later')), 'wake:' + item.id);
        cards++;
      }
      if (typeof owner === 'number' && woken.length > MAX_CARDS) await send(owner, `And ${woken.length - MAX_CARDS} more are back in New.`);
      if (woken.length) log.push(`woke ${woken.length}`);
    });

    // Archive only what was warned at least warnDays() ago, so nothing disappears without notice.
    await step('archive', async () => {
      const archived = await archiveExpired(uid, days);
      if (!archived) return;
      log.push(`archived ${archived}`);
      if (!owner) return;
      if (typeof owner !== 'number') {
        await queueSchedule(owner, day, 'notice', [], `Moved ${archived} unopened items to Archive. You can still find them in SiftLater.`);
        return;
      }
      await send(owner, `Moved ${archived} ${archived === 1 ? 'item' : 'items'} you did not open in ${days} days to Archive. Search still finds ${archived === 1 ? 'it' : 'them'}.`, [
        [{ text: 'Open Archive', url: `${siteUrl()}/?tab=archive` }],
      ]);
    });

    await step('last call', async () => {
      if (!owner) return;
      const warn = (await dueForLastCall(uid, days)).slice(0, WARN_LIST);
      if (typeof owner !== 'number') {
        if (!warn.length) return;
        const lines = warn.map(i => '• ' + waText(esc(i.title ?? 'Untitled')).slice(0, 100));
        const head = `Last call\nThese items move to Archive in ${warnDays(days)} days unless you open, favorite or snooze them.`;
        await queueSchedule(owner, day, 'warn', warn.map(i => i.id), [head, ...lines, 'Send /next to go through them.'].join('\n'));
        return;
      }
      if (!warn.length) return;
      const lines = warn.map((i) => `• <a href="${siteUrl()}/item/${i.id}">${esc(noLinks(i.title ?? 'Untitled').slice(0, 100))}</a>`);
      await send(
        owner,
        `<b>Last call</b>\nThese have waited ${days - warnDays(days)} days. They move to Archive in ${warnDays(days)} ${warnDays(days) === 1 ? 'day' : 'days'} unless you open them, add them to Favorites or snooze them.\n\n${lines.join('\n')}`,
        [[{ text: 'Go through them here', callback_data: 'next' }]],
      );
      // Recorded only after the warning went out, and only for the items it named: no warning, no archiving.
      await markWarned(uid, warn.map((i) => i.id));
      log.push(`warned ${warn.length}`);
    });

    // The digest's day has the digest instead of a pick.
    if (owner && dailyPick(user) && localWeekday(now, timeZone(user.timezone)) !== digestDay(user))
      await step('pick', async () => {
        const n = Math.min(pickCount((await counts(uid)).new), MAX_CARDS - cards);
        const picks = n > 0 ? await pickForToday(uid, n, wokenIds) : [];
        for (const [i, item] of picks.entries()) {
          const heading = picks.length > 1 ? `Today's pick, ${i + 1} of ${picks.length}` : "Today's pick";
          if (typeof owner !== 'number') {
            await queueSchedule(owner, day, 'pick', [item.id], waText(cardText(item, heading)), 'pick:' + i);
            continue;
          }
          await sendCard(owner, item, heading);
          await markPicked(uid, item.id); // only once it was actually sent
        }
        if (picks.length) log.push(`picked ${picks.length}`);
      });
  }

  // Items saved while embeddings failed, or before search by meaning existed. One request for all of them;
  // if the batch is refused, a few one at a time (the plan allows 5 requests a minute), so one bad row cannot block the rest.
  // After a change of embedding model, this re-makes the vectors 50 a morning until all are done.
  const model = embedKey();
  if (model) await step('embed', async () => {
    const missing = await missingEmbeddings(uid, 50, model);
    if (!missing.length) return;
    try {
      const vectors = await embedAll(missing.map((m) => m.text));
      for (const [i, m] of missing.entries()) await setEmbedding(uid, m.id, vectors[i], model);
      log.push(`embedded ${missing.length}`);
    } catch {
      let done = 0;
      for (const m of missing.slice(0, 4)) await embed(m.text).then((v) => setEmbedding(uid, m.id, v, model)).then(() => done++, () => {});
      log.push(`embedded ${done} of ${missing.length} one by one`);
    }
  });
  return log;
}
