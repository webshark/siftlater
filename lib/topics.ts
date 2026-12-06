// Colors and labels shared by the site and the bot. A topic always gets the same color.
import { en, type Strings } from './i18n/en.ts';

export const PALETTE = [
  { tile: '#FF5C39', ink: '#14121F', tint: '#FFE4DD', dot: '#FF5C39' }, // coral
  { tile: '#5B3DF5', ink: '#FFFFFF', tint: '#EAE5FF', dot: '#5B3DF5' }, // violet
  { tile: '#C6F432', ink: '#14121F', tint: '#EFFBC4', dot: '#9CC400' }, // lime
  { tile: '#1FA2FF', ink: '#14121F', tint: '#DDF0FF', dot: '#1FA2FF' }, // blue
  { tile: '#FFC533', ink: '#14121F', tint: '#FFF1CC', dot: '#FFC533' }, // yellow
  { tile: '#FF4FA3', ink: '#14121F', tint: '#FFE1EF', dot: '#FF4FA3' }, // pink
] as const;

const NEUTRAL = { tile: '#D8D4E8', ink: '#14121F', tint: '#ECEAF5', dot: '#6B6880' };

/** `index` is the color assigned when the topic was first seen; the hash is only a fallback. */
export function topicColor(topic: string | null | undefined, index?: number | null) {
  if (!topic) return NEUTRAL;
  if (index != null) return PALETTE[index % PALETTE.length];
  let h = 0;
  for (const ch of topic.toLowerCase()) h = (h * 31 + ch.codePointAt(0)!) >>> 0;
  return PALETTE[h % PALETTE.length];
}

// Starter categories. The model reuses the ones already in use first, then these, and adds a new broad one
// only when nothing fits. The specific subject ("cauliflower", "air fryer") belongs in tags.
export const CATEGORIES = [
  'Recipes', 'AI and dev', 'Business', 'Marketing', 'Design', 'Money', 'Health', 'Fitness', 'Music',
  'Science', 'Travel', 'Home', 'Parenting', 'Culture', 'Productivity', 'News', 'People',
];

export const KIND_LABEL: Record<string, string> = {
  video: 'Video',
  short: 'Short video',
  article: 'Article',
  post: 'Post',
  repo: 'Repo',
  image: 'Screenshot',
};

// 24x24 stroke icon paths, one per kind, used on thumbnail tiles when there is no real image.
export const KIND_ICON: Record<string, string> = {
  video: 'M6 4l14 8-14 8z',
  short: 'M7 2h10a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1z M10 9l5 3-5 3z',
  repo: 'M16 18l6-6-6-6 M8 6l-6 6 6 6',
  article: 'M4 6h16 M4 12h16 M4 18h10',
  post: 'M21 11.5a8.4 8.4 0 0 1-8.5 8.5 8.6 8.6 0 0 1-3.9-.9L3 21l1.9-5.6A8.5 8.5 0 1 1 21 11.5z',
  image: 'M3 5h18v14H3z M3 16l5-5 4 4 3-3 6 6',
};

export function savedAgo(iso: string, now = Date.now(), t: Strings = en): string {
  const days = Math.floor((now - new Date(iso).getTime()) / 86_400_000);
  if (days <= 0) return t.time.today;
  if (days === 1) return t.time.yesterday;
  if (days < 7) return t.time.daysAgo(days);
  if (days < 14) return t.time.lastWeek;
  return new Date(iso).toLocaleDateString(t.locale, { day: 'numeric', month: 'short', year: 'numeric' });
}
