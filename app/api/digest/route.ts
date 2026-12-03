import { handleSchedule } from '@vercel/schedules';
import { getSetting, setSetting } from '@/lib/db.ts';
import { cardText, sendDigest } from '@/lib/bot.ts';
import { forMorningUsers } from '@/lib/daily.ts';
import { counts, markResurfaced, resurfaceKept, unviewed } from '@/lib/items.ts';
import { send, siteUrl } from '@/lib/telegram.ts';
import { digestDay, speechSetup } from '@/lib/config.ts';
import { scheduledChat } from '@/lib/chat.ts';
import { queueSchedule } from '@/lib/wa-schedule.ts';
import { waText } from '@/lib/whatsapp.ts';
import { esc } from '@/lib/telegram.ts';
import { localDate, localWeekday, timeZone } from '@/lib/when.ts';

export const maxDuration = 300;

// Fires every hour (see vercel.ts) and sends each user's digest at 09:00 on their own clock, on their digest day
// (SIFT_DIGEST_DAY by default, Sunday unless set), so changing the day needs no redeploy. It is a private
// scheduled function: only Vercel's scheduler can call it. At most one digest per user per 20 hours, so a
// repeated run cannot send it twice.
export const POST = handleSchedule(async () => {
  const now = new Date();
  await forMorningUsers('digest', now, async (user) => {
    const day = digestDay(user);
    if (day === null || day !== localWeekday(now, timeZone(user.timezone))) return; // off, or not today
    const chat = scheduledChat(user);
    if (!chat) return;
    const last = Number((await getSetting(user.id, 'last_digest_at')) ?? 0);
    if (now.getTime() - last < 20 * 3_600_000) return;
    if (typeof chat !== 'number') {
      const date = localDate(now, timeZone(user.timezone));
      const waiting = await unviewed(user.id);
      const shown = waiting.slice(0, 25);
      const total = (await counts(user.id)).new;
      const lines = shown.map(i => '• ' + waText(esc(i.title ?? 'Untitled')).slice(0, 100));
      const body = ['Your week in SiftLater', total ? `${total} waiting` : 'Nothing is waiting.', ...lines];
      if (total > shown.length) body.push(`And ${total - shown.length} more.`);
      if (shown.length) body.push('Send /next to open a card.');
      await queueSchedule(chat, date, 'digest', shown.map(i => i.id), body.join('\n'));
      const kept = await resurfaceKept(user.id);
      if (kept) await queueSchedule(chat, date, 'resurface', [kept.id], waText(cardText(kept, 'From your Favorites')));
      return;
    }
    await sendDigest(user.id, chat);
    // Recorded only after a successful send, so a failed digest is not counted as delivered.
    await setSetting(user.id, 'last_digest_at', String(now.getTime()));
    // One thing you kept, brought back so kept items do not just pile up.
    const kept = await resurfaceKept(user.id);
    if (kept) {
      await send(chat, cardText(kept, 'Remember this? You added it to Favorites a while ago'), [
        [...(speechSetup() ? [{ text: '🔊 Listen', callback_data: `listen:${kept.id}` }] : []), { text: 'Open in SiftLater', url: `${siteUrl()}/item/${kept.id}` }],
      ]);
      await markResurfaced(user.id, kept.id);
    }
  });
});
