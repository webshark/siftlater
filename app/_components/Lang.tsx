'use client';

import { createContext, useContext, type ReactNode } from 'react';
import { strings, type Lang, type Strings } from '@/lib/i18n/index.ts';

// The interface language for components that run in the browser, set once by the root layout.
// ponytail: every language's words ship to the browser (a few kilobytes each). Load only the active one if many are added.
const LangContext = createContext<Lang>('en');

export function LangProvider({ lang, children }: { lang: Lang; children: ReactNode }) {
  return <LangContext.Provider value={lang}>{children}</LangContext.Provider>;
}

export const useText = (): Strings => strings(useContext(LangContext));
