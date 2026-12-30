import { handleSchedule } from '@vercel/schedules';
import { whatsAppRetryJob } from '@/lib/jobs.ts';

export const maxDuration = 300;

// Fires every hour, at 3 minutes past (see vercel.ts). A private scheduled function: only Vercel's scheduler can call it.
// Outside Vercel, scripts/scheduler.mjs runs the same job.
export const POST = handleSchedule(() => whatsAppRetryJob());
