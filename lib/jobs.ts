// The three scheduled jobs. On Vercel, Vercel Schedules call them through their private routes (app/api/daily,
// app/api/digest, app/api/whatsapp-retry; see vercel.ts). Elsewhere, scripts/scheduler.mjs calls them on the same
// clock. Each is safe to run twice: a user gets at most one morning and one digest per 20 hours.
import { getSetting, setSetting } from './db.ts';
import { cardText, sendDigest } from './bot.ts';
import { forMorningUsers, runDaily } from './daily.ts';
import { say } from './i18n/bot.ts';
import { counts, markResurfaced, resurfaceKept, unviewed } from './items.ts';
import { esc, siteUrl } from './telegram.ts';
import { digestDay, speechSetup, whatsAppSetup } from './config.ts';
import { scheduledChat, send } from './chat.ts';
import { checkInstance, queueSchedule, runScheduleQueue } from './wa-schedule.ts';
import { reconcileCard } from './wa-storage.ts';
import { drainWa } from './wa-handler.ts';
import { waText } from './whatsapp.ts';
import { localDate, localWeekday, timeZone } from './when.ts';

const HOURS_20 = 20 * 3_600_000;

/** Hourly: each user's morning at 09:00 on their own clock. */
export async function dailyJob(now = new Date()) {
  await forMorningUsers('daily', now, async (user) => {
    const last = Number((await getSetting(user.id, 'last_daily_at')) ?? 0);
    if (now.getTime() - last < HOURS_20) return;
    // Recorded first: a half-finished run should not repeat its messages, and tomorrow's run picks up the rest.
    await setSetting(user.id, 'last_daily_at', String(now.getTime()));
    const log = await runDaily(user, now);
    console.log(`daily for user ${user.id}:`, log.join(', ') || 'nothing to do');
  });
}

/** Hourly: each user's digest at 09:00 on their own clock, on their digest day (SIFT_DIGEST_DAY by default). */
export async function digestJob(now = new Date()) {
  await forMorningUsers('digest', now, async (user) => {
    const day = digestDay(user);
    if (day === null || day !== localWeekday(now, timeZone(user.timezone))) return; // off, or not today
    const chat = scheduledChat(user);
    if (!chat) return;
    const t = say();
    const last = Number((await getSetting(user.id, 'last_digest_at')) ?? 0);
    if (now.getTime() - last < HOURS_20) return;
    if (typeof chat !== 'number') {
      // WhatsApp: queued, one per user and day (queueSchedule ignores a repeat), sent by the retry job.
      const date = localDate(now, timeZone(user.timezone));
      const waiting = await unviewed(user.id);
      const shown = waiting.slice(0, 25);
      const total = (await counts(user.id)).new;
      const lines = shown.map(i => '• ' + waText(esc(i.title ?? t.untitled)).slice(0, 100));
      const body = [t.week, total ? t.waiting(total) : t.nothingWaitingShort, ...lines];
      if (total > shown.length) body.push(t.andMoreDot(total - shown.length));
      if (shown.length) body.push(t.sendNext);
      await queueSchedule(chat, date, 'digest', shown.map(i => i.id), body.join('\n'));
      const kept = await resurfaceKept(user.id);
      if (kept) await queueSchedule(chat, date, 'resurface', [kept.id], waText(cardText(kept, t.fromFavorites)));
      return;
    }
    await sendDigest(user.id, chat);
    // Recorded only after a successful send, so a failed digest is not counted as delivered.
    await setSetting(user.id, 'last_digest_at', String(now.getTime()));
    // One thing you kept, brought back so kept items do not just pile up.
    const kept = await resurfaceKept(user.id);
    if (kept) {
      await send(chat, cardText(kept, t.remember), [
        [...(speechSetup() ? [{ text: t.listen, callback_data: `listen:${kept.id}` }] : []), { text: t.open, url: `${siteUrl()}/item/${kept.id}` }],
      ]);
      await markResurfaced(user.id, kept.id);
    }
  });
}

const failed = (error: unknown) => console.error('whatsapp-retry:', error instanceof Error ? error.message.slice(0, 200) : 'unknown error');

/** Hourly on Vercel, every 10 minutes with Docker: WhatsApp work that was queued or interrupted. Does nothing without WhatsApp. */
export async function whatsAppRetryJob() {
  const cfg = whatsAppSetup();
  if (!cfg) return;
  // One failing part must not cut the others short. A single save can take minutes, so new events are
  // started only in the first two; one left unfinished keeps its lease for the next run.
  await Promise.all([
    // The check goes first, so a number found down is reported in this same run.
    checkInstance(cfg.instance).catch(failed).then(() => runScheduleQueue(cfg.instance)).catch(failed),
    reconcileCard(cfg.instance).catch(failed),
    drainWa(cfg.instance, 120_000).catch(failed),
  ]);
}
