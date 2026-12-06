// A social profile the owner saved: who the account is, from that profile's own public data. Only the saved link
// is looked up: never another network, never an account a video or post merely mentions.
import { detail, type DetailExtra, type Fact } from './details.ts';
import { webLink } from './catalog.ts';

export type ProfileSite = 'X' | 'Instagram' | 'TikTok' | 'Threads' | 'GitHub' | 'Bluesky' | 'YouTube';
export type ProfileLink = { site: ProfileSite; handle: string };

// First path segments on these sites that are pages of the site, not accounts.
export const GITHUB_PAGES = new Set([
  'orgs', 'features', 'topics', 'settings', 'marketplace', 'sponsors', 'about', 'pricing', 'collections', 'trending',
  'search', 'login', 'apps', 'enterprise', 'explore', 'notifications', 'pulls', 'issues',
]);
const X_PAGES = new Set(['home', 'explore', 'search', 'i', 'settings', 'notifications', 'messages', 'compose', 'login',
  'signup', 'tos', 'privacy', 'hashtag', 'intent', 'share', 'jobs', 'download']);
const INSTAGRAM_PAGES = new Set(['p', 'reel', 'reels', 'tv', 'explore', 'stories', 'accounts', 'direct', 'about',
  'legal', 'developer', 'web', 'challenge', 'privacy']);

/** The account a link is the profile page of, or null when it is a post, a video or any other page. */
export function profileLink(url: URL): ProfileLink | null {
  const host = url.hostname.toLowerCase().replace(/^(www|m|mobile)\./, '');
  const parts = url.pathname.split('/').filter(Boolean);
  const [first, second] = parts;
  const at = (re: RegExp) => (parts.length === 1 && first.startsWith('@') && re.test(first.slice(1)) ? first.slice(1) : null);
  let handle: string | null = null;
  let site: ProfileSite | null = null;
  if (host === 'x.com' || host === 'twitter.com') {
    site = 'X';
    handle = parts.length === 1 && /^\w{1,15}$/.test(first) && !X_PAGES.has(first.toLowerCase()) ? first : null;
  } else if (host === 'instagram.com') {
    site = 'Instagram';
    handle = parts.length === 1 && /^[\w.]{1,30}$/.test(first) && !INSTAGRAM_PAGES.has(first.toLowerCase()) ? first : null;
  } else if (host === 'tiktok.com') {
    site = 'TikTok';
    handle = at(/^[\w.]{2,24}$/);
  } else if (host === 'threads.net' || host === 'threads.com') {
    site = 'Threads';
    handle = at(/^[\w.]{1,30}$/);
  } else if (host === 'youtube.com') {
    site = 'YouTube';
    handle = at(/^[\w.-]{3,30}$/);
  } else if (host === 'github.com') {
    site = 'GitHub';
    handle = parts.length === 1 && /^[A-Za-z\d](?:[A-Za-z\d-]{0,38})$/.test(first) && !GITHUB_PAGES.has(first.toLowerCase()) ? first : null;
  } else if (host === 'bsky.app') {
    site = 'Bluesky';
    handle = parts.length === 2 && first === 'profile' && /^[\w.:-]{3,253}$/.test(second) ? second : null;
  }
  return site && handle ? { site, handle } : null;
}

// The public address of each account, for the Handle row. The saved link may carry tracking or a mobile host.
const HOME: Record<ProfileSite, (h: string) => string> = {
  X: h => `https://x.com/${h}`, Instagram: h => `https://www.instagram.com/${h}/`, TikTok: h => `https://www.tiktok.com/@${h}`,
  Threads: h => `https://www.threads.com/@${h}`, YouTube: h => `https://www.youtube.com/@${h}`,
  GitHub: h => `https://github.com/${h}`, Bluesky: h => `https://bsky.app/profile/${h}`,
};

/** What every site's answer comes down to. Counts are null when the answer did not give them. */
export type ProfileFields = {
  name?: unknown; handle?: unknown; bio?: unknown; followers?: unknown; posts?: unknown; avatar?: unknown;
  verified?: unknown; business?: unknown; hidden?: unknown; links?: unknown[];
};

const count = (v: unknown): number | null => {
  const n = typeof v === 'string' && /^\d+$/.test(v) ? Number(v) : v;
  return typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 ? n : null;
};
const compact = (n: number) => new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(n);

/**
 * The card for a profile. Counts are shown only for an account that presents itself to the public (verified, a
 * business or creator account, an organization): the card is also on the item's share page, and an ordinary
 * person's numbers are not ours to pass along. A private account gives its name and handle only.
 */
export function profileExtra(link: ProfileLink, f: ProfileFields): DetailExtra | null {
  const handle = typeof f.handle === 'string' && /^[\w.:-]{1,253}$/.test(f.handle) ? f.handle : link.handle;
  const hidden = f.hidden === true;
  const publicFacing = !hidden && (f.verified === true || f.business === true);
  const followers = publicFacing ? count(f.followers) : null;
  const posts = publicFacing ? count(f.posts) : null;
  // Bios often give an address without its scheme ("go.nasa.gov/x").
  const withScheme = (l: unknown) => (typeof l === 'string' && /^[\w-]+(\.[\w-]+)+(\/|$)/.test(l) ? `https://${l}` : l);
  const links = hidden ? [] : [...new Set((f.links ?? []).map(l => webLink(withScheme(l))).filter(l => l !== null))].slice(0, 3);
  const facts: Fact[] = [
    ['Handle', `@${handle}`, HOME[link.site](handle)],
    ['About', hidden ? null : f.bio],
    ['Followers', followers === null ? null : compact(followers)],
    [link.site === 'GitHub' ? 'Repositories' : 'Posts', posts === null ? null : compact(posts)],
    ['Verified', f.verified === true ? 'Yes' : null],
    ['Account', hidden ? 'Private' : null],
    ...links.map((l): Fact => [links.length === 1 ? 'Website' : 'Link', new URL(l).host.replace(/^www\./, ''), l]),
  ];
  return detail('profile', (typeof f.name === 'string' && f.name.trim()) || `@${handle}`, facts, link.site, hidden ? null : f.avatar);
}

const get = (o: any, path: string): unknown => path.split('.').reduce((v, k) => (v && typeof v === 'object' ? v[k] : undefined), o);
const first = (o: any, ...paths: string[]) => paths.map(p => get(o, p)).find(v => v !== undefined && v !== null && v !== '');

/** Reads each site's answer (ScrapeCreators for X, Instagram, TikTok and Threads; GitHub's and Bluesky's own APIs). */
export function profileFields(site: ProfileSite, raw: any): ProfileFields | null {
  if (!raw || typeof raw !== 'object') return null;
  switch (site) {
    case 'X': {
      const legacy = raw.legacy ?? {};
      return {
        name: first(raw, 'core.name', 'legacy.name', 'name'), handle: first(raw, 'core.screen_name', 'legacy.screen_name', 'screen_name'),
        bio: first(raw, 'legacy.description', 'description', 'profile_bio.description'),
        followers: first(raw, 'legacy.followers_count', 'followers_count'), posts: first(raw, 'legacy.statuses_count', 'statuses_count'),
        // X sends the 48px picture; the same address with _400x400 is the large one.
        avatar: (s => (typeof s === 'string' ? s.replace(/_normal(\.\w+)$/, '_400x400$1') : s))(first(raw, 'avatar.image_url', 'legacy.profile_image_url_https')),
        verified: raw.is_blue_verified === true || legacy.verified === true || get(raw, 'verification.verified') === true,
        business: typeof get(raw, 'verification.verified_type') === 'string',
        hidden: legacy.protected === true || get(raw, 'privacy.protected') === true,
        links: [first(raw, 'legacy.entities.url.urls.0.expanded_url', 'legacy.url')],
      };
    }
    case 'Instagram': {
      const u = raw.data?.user ?? raw.user ?? raw;
      return {
        name: u.full_name, handle: u.username, bio: u.biography,
        followers: first(u, 'follower_count', 'edge_followed_by.count'), posts: first(u, 'media_count', 'edge_owner_to_timeline_media.count'),
        avatar: first(u, 'hd_profile_pic_url_info.url', 'profile_pic_url_hd', 'profile_pic_url'),
        // account_type 2 is a business account and 3 a creator account; is_business alone misses both at times.
        verified: u.is_verified === true,
        business: u.account_type === 2 || u.account_type === 3 || u.is_business === true || u.is_business_account === true || u.is_professional_account === true,
        hidden: u.is_private === true,
        links: [...(Array.isArray(u.bio_links) ? u.bio_links.map((b: any) => b?.url) : []), u.external_url],
      };
    }
    case 'TikTok': {
      const u = raw.userInfo?.user ?? raw.user ?? {};
      // statsV2 has exact counts as text; stats rounds them.
      const stats = { ...(raw.userInfo?.stats ?? raw.stats), ...raw.statsV2 };
      return {
        name: u.nickname, handle: u.uniqueId, bio: u.signature, followers: stats.followerCount, posts: stats.videoCount,
        avatar: first(u, 'avatarLarger', 'avatarMedium'), verified: u.verified === true,
        business: u.isOrganization === 1 || u.commerceUserInfo?.commerceUser === true, hidden: u.privateAccount === true || u.secret === true,
        links: [u.bioLink?.link],
      };
    }
    case 'Threads': {
      const u = raw.user ?? raw.data?.user ?? raw;
      return {
        name: u.full_name, handle: u.username, bio: u.biography, followers: u.follower_count,
        avatar: first(u, 'hd_profile_pic_versions.0.url', 'profile_pic_url'), verified: u.is_verified === true,
        hidden: u.text_post_app_is_private === true || u.is_private === true,
        links: Array.isArray(u.bio_links) ? u.bio_links.map((b: any) => b?.url) : [],
      };
    }
    case 'GitHub':
      return {
        name: raw.name, handle: raw.login, bio: raw.bio, followers: raw.followers, posts: raw.public_repos, avatar: raw.avatar_url,
        // A GitHub account is a public portfolio, but a person's numbers still stay off unless it is an organization.
        business: raw.type === 'Organization', links: [raw.blog && !/^https?:/i.test(raw.blog) ? `https://${raw.blog}` : raw.blog],
      };
    case 'Bluesky':
      return {
        name: raw.displayName, handle: raw.handle, bio: raw.description, followers: raw.followersCount, posts: raw.postsCount,
        avatar: raw.avatar, verified: raw.verification?.verifiedStatus === 'valid',
      };
    case 'YouTube':
      return { name: raw.name, bio: raw.description, avatar: raw.avatar, business: true };
  }
}
