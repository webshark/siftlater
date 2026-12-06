import type { Metadata, Viewport } from 'next';
import { Bricolage_Grotesque, Heebo, Inter, Noto_Sans_Arabic } from 'next/font/google';
import './globals.css';
import { NewVersion } from './_components/NewVersion.tsx';
import { LangProvider } from './_components/Lang.tsx';
import { uiLanguage } from '@/lib/session.ts';
import { dirOf } from '@/lib/i18n/index.ts';

const display = Bricolage_Grotesque({
  subsets: ['latin'],
  weight: ['600', '700', '800'],
  variable: '--font-display',
  display: 'swap',
});

const body = Inter({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  variable: '--font-body',
  display: 'swap',
});

// Hebrew and Arabic letters only: Inter and Bricolage have none, so those summaries take these fonts letter by letter.
const hebrew = Heebo({
  subsets: ['hebrew'],
  weight: ['400', '500', '700'],
  variable: '--font-hebrew',
  display: 'swap',
});

const arabic = Noto_Sans_Arabic({
  subsets: ['arabic'],
  weight: ['400', '500', '700'],
  variable: '--font-arabic',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'SiftLater',
  description: 'Your private read and watch later list.',
  robots: { index: false, follow: false },
  appleWebApp: { capable: true, title: 'SiftLater', statusBarStyle: 'default' },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#F5F4FA',
};

// The page reads in the signed-in user's language (Settings), else this SiftLater's (SIFT_LANGUAGE), and right to
// left for Hebrew. Saved content sets its own direction where it is shown, so an English item stays left to right.
export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const lang = await uiLanguage();
  return (
    <html lang={lang} dir={dirOf(lang)} className={`${display.variable} ${body.variable} ${hebrew.variable} ${arabic.variable}`}>
      <body>
        <LangProvider lang={lang}>
          {children}
          <NewVersion version={process.env.VERCEL_GIT_COMMIT_SHA} />
        </LangProvider>
      </body>
    </html>
  );
}
