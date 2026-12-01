import type { MetadataRoute } from 'next';

// Lets SiftLater be added to a phone's home screen and open full-screen like an app.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'SiftLater',
    short_name: 'SiftLater',
    description: 'Your private read and watch later list.',
    start_url: '/',
    display: 'standalone',
    background_color: '#F5F4FA',
    theme_color: '#F5F4FA',
    // Once installed on Android, SiftLater appears in the phone's Share menu and the link opens app/save.
    // (Safari on iPhone does not support this; Telegram or WhatsApp is the way in there.)
    share_target: { action: '/save', method: 'GET', params: { url: 'url', text: 'text', title: 'title' } },
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
      { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
