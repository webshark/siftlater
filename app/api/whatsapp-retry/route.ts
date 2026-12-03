import { handleSchedule } from '@vercel/schedules';
import { whatsAppSetup } from '@/lib/config.ts';
import { reconcileCard } from '@/lib/wa-storage.ts';
import { runScheduleQueue } from '@/lib/wa-schedule.ts';
import { runWaJob } from '@/lib/wa-handler.ts';

export const maxDuration = 300;

// A single save can use the whole function window. Other pending events keep their own leases.
export const POST = handleSchedule(async () => {
  const cfg = whatsAppSetup();
  if (cfg) await Promise.all([runScheduleQueue(cfg.instance), reconcileCard(cfg.instance), runWaJob(cfg.instance)]);
});
