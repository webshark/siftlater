import { handleSchedule } from '@vercel/schedules';
import { digestJob } from '@/lib/jobs.ts';

export const maxDuration = 300;

// Fires every hour (see vercel.ts). A private scheduled function: only Vercel's scheduler can call it.
// Outside Vercel, scripts/scheduler.mjs runs the same job.
export const POST = handleSchedule(() => digestJob());
