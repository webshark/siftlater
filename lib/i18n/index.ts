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
