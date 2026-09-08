import { useState, useCallback } from 'react';

export interface LangOption {
  code: string;
  label: string;
  flag: string;
}

export const LANG_OPTIONS: LangOption[] = [
  { code: 'pt', label: 'Português', flag: '🇧🇷' },
  { code: 'en', label: 'English',   flag: '🇺🇸' },
  { code: 'es', label: 'Español',   flag: '🇪🇸' },
  { code: 'fr', label: 'Français',  flag: '🇫🇷' },
  { code: 'it', label: 'Italiano',  flag: '🇮🇹' },
  { code: 'de', label: 'Deutsch',   flag: '🇩🇪' },
];

const STORAGE_KEY = 'preferred_search_lang';

function getDeviceLang(): string {
  try {
    const raw =
      (typeof navigator !== 'undefined' && navigator.language) ||
      Intl.DateTimeFormat().resolvedOptions().locale;
    return raw.split(/[-_]/)[0].toLowerCase();
  } catch {
    return 'pt';
  }
}

function readStored(): string {
  try {
    return localStorage.getItem(STORAGE_KEY) ?? getDeviceLang();
  } catch {
    return getDeviceLang();
  }
}

function writeStored(lang: string) {
  try { localStorage.setItem(STORAGE_KEY, lang); } catch { /* ignorar */ }
}

/** Idioma preferencial para buscas — persiste em localStorage. */
export function usePreferredLang() {
  const [lang, setLangState] = useState<string>(readStored);

  const setLang = useCallback((code: string) => {
    writeStored(code);
    setLangState(code);
  }, []);

  const option = LANG_OPTIONS.find((o) => o.code === lang) ?? LANG_OPTIONS[0];

  return { lang, option, setLang, options: LANG_OPTIONS };
}
