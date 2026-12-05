// Which saved links can be played or shown right on the item page, and the player address for each.
// Only fixed, well-known player hosts are used; the saved link itself is never put in a frame.

export type Embed = {
  /** The player's address, always on one of EMBED_HOSTS. */
  src: string;
  /** Shapes the frame: wide video, tall video (shorts, reels, TikToks), a post, or an audio player. */
  shape: 'wide' | 'tall' | 'post' | 'audio';
  /** What the button says before the player is loaded. */
  action: string;
  provider: string;
};

// The only hosts a frame on the item page may load (contentPolicy below puts the same list in the security header).
export const EMBED_HOSTS = [
  'www.youtube-nocookie.com',
  'player.vimeo.com',
  'www.tiktok.com',
  'www.instagram.com',
  'www.facebook.com',
  'platform.twitter.com',
  'open.spotify.com',
  'www.loom.com',
  'www.dailymotion.com',
  'player.twitch.tv',
  'w.soundcloud.com',
];

const id = (s: string | undefined, pattern: RegExp) => (s && pattern.test(s) ? s : null);

/** The player for a saved link, or null when the site has none we know. `site` is this SiftLater's own host (Twitch needs it). */
export function embedFor(raw: string | null | undefined, site = ''): Embed | null {
  let url: URL;
  try {
    url = new URL(raw ?? '');
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  const host = url.hostname.replace(/^(www|m|mobile)\./, '');
  const parts = url.pathname.split('/').filter(Boolean);

  if (host === 'youtube.com' || host === 'music.youtube.com' || host === 'youtu.be') {
    const short = parts[0] === 'shorts';
    const v = id(host === 'youtu.be' ? parts[0] : ['shorts', 'live', 'embed'].includes(parts[0]) ? parts[1] : (url.searchParams.get('v') ?? undefined), /^[\w-]{6,20}$/);
    if (!v) return null;
    const start = Number.parseInt(url.searchParams.get('t') ?? url.searchParams.get('start') ?? '', 10);
    return { src: `https://www.youtube-nocookie.com/embed/${v}?autoplay=1${start > 0 ? `&start=${start}` : ''}`, shape: short ? 'tall' : 'wide', action: 'Play video', provider: 'YouTube' };
  }
  if (host === 'vimeo.com') {
    const v = id(parts.at(-1), /^\d{5,12}$/);
    return v ? { src: `https://player.vimeo.com/video/${v}?autoplay=1&dnt=1`, shape: 'wide', action: 'Play video', provider: 'Vimeo' } : null;
  }
  if (host === 'tiktok.com') {
    const v = id(parts[1] === 'video' ? parts[2] : undefined, /^\d{10,25}$/);
    return v ? { src: `https://www.tiktok.com/player/v1/${v}?autoplay=1`, shape: 'tall', action: 'Play video', provider: 'TikTok' } : null;
  }
  if (host === 'instagram.com') {
    // Profiles sometimes sit in front: /user/reel/CODE/
    const at = parts.findIndex((p) => ['reel', 'reels', 'p', 'tv'].includes(p));
    const code = at >= 0 ? id(parts[at + 1], /^[\w-]{5,20}$/) : null;
    if (!code) return null;
    const post = parts[at] === 'p';
    return { src: `https://www.instagram.com/${post ? 'p' : 'reel'}/${code}/embed/`, shape: post ? 'post' : 'tall', action: post ? 'Show post' : 'Play video', provider: 'Instagram' };
  }
  if (host === 'facebook.com') {
    // Facebook's player takes the video's own address; it is rebuilt here from checked pieces only.
    const reel = parts[0] === 'reel' ? id(parts[1], /^\d{5,25}$/) : null;
    const video = parts[1] === 'videos' ? id(parts.at(-1), /^\d{5,25}$/) : null;
    const owner = video ? id(parts[0], /^[\w.-]{1,80}$/) : null;
    const watch = parts[0] === 'watch' ? id(url.searchParams.get('v') ?? undefined, /^\d{5,25}$/) : null;
    const href = reel ? `https://www.facebook.com/reel/${reel}` : video && owner ? `https://www.facebook.com/${owner}/videos/${video}` : watch ? `https://www.facebook.com/watch/?v=${watch}` : null;
    return href ? { src: `https://www.facebook.com/plugins/video.php?href=${encodeURIComponent(href)}&show_text=false&autoplay=true`, shape: reel ? 'tall' : 'wide', action: 'Play video', provider: 'Facebook' } : null;
  }
  if (host === 'x.com' || host === 'twitter.com') {
    const v = id(parts[1] === 'status' ? parts[2] : undefined, /^\d{5,25}$/);
    return v ? { src: `https://platform.twitter.com/embed/Tweet.html?id=${v}&dnt=true`, shape: 'post', action: 'Show post', provider: 'X' } : null;
  }
  if (host === 'open.spotify.com') {
    const kind = id(parts.at(-2), /^(track|episode|show|album|artist|playlist)$/);
    const v = id(parts.at(-1), /^[A-Za-z0-9]{10,30}$/);
    return kind && v ? { src: `https://open.spotify.com/embed/${kind}/${v}`, shape: 'audio', action: 'Listen here', provider: 'Spotify' } : null;
  }
  if (host === 'loom.com') {
    const v = id(parts[0] === 'share' ? parts[1] : undefined, /^[a-f0-9]{20,40}$/);
    return v ? { src: `https://www.loom.com/embed/${v}?autoplay=1`, shape: 'wide', action: 'Play video', provider: 'Loom' } : null;
  }
  if (host === 'dailymotion.com') {
    const v = id(parts[0] === 'video' ? parts[1] : undefined, /^[a-z0-9]{5,12}$/i);
    return v ? { src: `https://www.dailymotion.com/embed/video/${v}?autoplay=1`, shape: 'wide', action: 'Play video', provider: 'Dailymotion' } : null;
  }
  if (host === 'twitch.tv' && /^[\w.-]+$/.test(site)) {
    const video = parts[0] === 'videos' ? id(parts[1], /^\d{5,15}$/) : null;
    const clip = parts[1] === 'clip' ? id(parts[2], /^[\w-]{5,80}$/) : null;
    if (video) return { src: `https://player.twitch.tv/?video=${video}&parent=${site}&autoplay=true`, shape: 'wide', action: 'Play video', provider: 'Twitch' };
    if (clip) return null; // clips use another host (clips.twitch.tv); left out until someone saves one
  }
  if (host === 'soundcloud.com' && parts.length >= 2 && parts.every((p) => /^[\w-]+$/.test(p))) {
    const track = encodeURIComponent(`https://soundcloud.com/${parts.join('/')}`);
    return { src: `https://w.soundcloud.com/player/?url=${track}&auto_play=true`, shape: 'audio', action: 'Listen here', provider: 'SoundCloud' };
  }
  return null;
}

/**
 * The Content-Security-Policy every page is sent with (set in proxy.ts, with a new nonce for each request).
 * - Scripts: only the app's own files and the ones Next.js marks with this request's nonce, so text that
 *   reached a page from outside can never run as a script.
 * - Images: thumbnails come from the pages people save; only https, nothing from plain http or other schemes.
 * - Frames: only the known players the item page can embed.
 * - Forms and the page's own requests go only to this site, so injected markup could not send anything away.
 *   (Development's live reload and the preview toolbar connect elsewhere, so they are not limited there.)
 * Styles are not limited: the pages use style attributes, which a nonce cannot cover. For the same reason
 * there is no default-src: it would also cover styles.
 */
export function contentPolicy(nonce: string, env: { dev?: boolean; preview?: boolean } = {}): string {
  // Development needs eval for React's error overlays; preview deployments load Vercel's toolbar.
  const scripts = ["'self'", `'nonce-${nonce}'`, env.dev && "'unsafe-eval'", env.preview && 'https://vercel.live'].filter(Boolean).join(' ');
  const frames = [...EMBED_HOSTS.map((h) => `https://${h}`), 'https://vercel.live'].join(' ');
  const connect = env.dev || env.preview ? '' : "; connect-src 'self'";
  return `script-src ${scripts}; img-src 'self' https:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; frame-src ${frames}${connect}`;
}
