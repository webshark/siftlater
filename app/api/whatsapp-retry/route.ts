import { handleSchedule } from '@vercel/schedules';
import { whatsAppSetup } from '@/lib/config.ts';
import { reconcileCard } from '@/lib/wa-storage.ts';
import { runScheduleQueue } from '@/lib/wa-schedule.ts';
import { drainWa } from '@/lib/wa-handler.ts';

export const maxDuration = 300;

const failed = (error: unknown) => console.error('whatsapp-retry:', error instanceof Error ? error.message.slice(0, 200) : 'unknown error');

// One failing part must not cut the others short. A single save can take minutes, so new events are
// started only in the first two; one left unfinished keeps its lease for the next run.
export const POST = handleSchedule(async () => {
  const cfg = whatsAppSetup();
  if (!cfg) return;
  await Promise.all([
    runScheduleQueue(cfg.instance).catch(failed),
    reconcileCard(cfg.instance).catch(failed),
    drainWa(cfg.instance, 120_000).catch(failed),
  ]);
});
