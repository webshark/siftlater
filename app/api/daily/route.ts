import { handleSchedule } from '@vercel/schedules';
import { getSetting, setSetting } from '@/lib/db.ts';
import { forMorningUsers, runDaily } from '@/lib/daily.ts';

export const maxDuration = 300;

// Fires every hour (see vercel.ts) and runs each user's morning at 09:00 on their own clock. A private scheduled
// function: only Vercel's scheduler can call it. At most one run per user per 20 hours, so a repeated delivery
// cannot send things twice.
export const POST = handleSchedule(async () => {
  const now = new Date();
  await forMorningUsers('daily', now, async (user) => {
    const last = Number((await getSetting(user.id, 'last_daily_at')) ?? 0);
    if (now.getTime() - last < 20 * 3_600_000) return;
    // Recorded first: a half-finished run should not repeat its messages, and tomorrow's run picks up the rest.
    await setSetting(user.id, 'last_daily_at', String(now.getTime()));
    const log = await runDaily(user, now);
    console.log(`daily for user ${user.id}:`, log.join(', ') || 'nothing to do');
  });
});
