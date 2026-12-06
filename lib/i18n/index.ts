// The languages the site's interface comes in. Adding one: copy en.ts to <code>.ts, translate every string,
// and add a line to LANGUAGES below. The README's "Languages" section walks through it.
import { en, type Strings } from './en.ts';
import { he } from './he.ts';

export type { Strings };

/** Each language: its code (ISO 639-1), its own name for the menu, and which way it reads. */
export const LANGUAGES = [
  { code: 'en', name: 'English', dir: 'ltr', strings: en },
  { code: 'he', name: 'עברית', dir: 'rtl', strings: he },
] as const;

export type Lang = (typeof LANGUAGES)[number]['code'];

export const isLang = (v: unknown): v is Lang => LANGUAGES.some((l) => l.code === v);
const find = (lang: string | null | undefined) => LANGUAGES.find((l) => l.code === lang) ?? LANGUAGES[0];

export const strings = (lang: string | null | undefined): Strings => find(lang).strings;
export const dirOf = (lang: string | null | undefined): 'ltr' | 'rtl' => find(lang).dir;

/**
 * The first language in a browser's Accept-Language header that the site has, for visitors who are not
 * signed in (the sign-in and share pages). Browsers list languages in the visitor's order of preference.
 */
export function fromBrowser(header: string | null | undefined): Lang | null {
  for (const part of (header ?? '').split(',')) {
    const code = part.split(';')[0].trim().split('-')[0].toLowerCase();
    if (isLang(code)) return code;
  }
  return null;
}
