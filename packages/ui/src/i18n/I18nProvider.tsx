import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import { translate, type Dictionary, type Vars } from './translate';
export { translate, type Dictionary, type Vars } from './translate';
import { UI_EN } from './ui-en';
import { UI_UR } from './ui-ur';

export type Language = 'en' | 'ur';
export const LANGUAGES: Array<{ code: Language; label: string }> = [
  { code: 'en', label: 'English' },
  { code: 'ur', label: 'اردو' },
];

const STORAGE_KEY = 'oyoo.language';

/** First run follows the phone's language; afterwards the person's choice is remembered. */
function deviceLanguage(): Language {
  try {
    const locale = Intl.DateTimeFormat().resolvedOptions().locale ?? '';
    return locale.toLowerCase().startsWith('ur') ? 'ur' : 'en';
  } catch {
    return 'en';
  }
}

async function readSaved(): Promise<Language | null> {
  try {
    const v =
      Platform.OS === 'web'
        ? globalThis.localStorage?.getItem(STORAGE_KEY)
        : await SecureStore.getItemAsync(STORAGE_KEY);
    return v === 'en' || v === 'ur' ? v : null;
  } catch {
    return null;
  }
}

async function save(language: Language): Promise<void> {
  try {
    if (Platform.OS === 'web') globalThis.localStorage?.setItem(STORAGE_KEY, language);
    else await SecureStore.setItemAsync(STORAGE_KEY, language);
  } catch {
    // Not critical: the choice just will not survive a restart.
  }
}

interface I18nValue {
  language: Language;
  /** Urdu reads right to left: text aligns right and input fields type from the right. */
  isRTL: boolean;
  /** False until the saved choice has been read on startup. */
  ready: boolean;
  setLanguage: (language: Language) => void;
  t: (key: string, vars?: Vars) => string;
}

const I18nContext = createContext<I18nValue | null>(null);

export function I18nProvider({
  dictionaries,
  children,
}: {
  /** English is complete and used as the fallback for any missing Urdu key. */
  dictionaries: { en: Dictionary; ur: Dictionary };
  children: ReactNode;
}) {
  const [language, setLang] = useState<Language>(deviceLanguage);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    void readSaved().then((saved) => {
      if (saved) setLang(saved);
      setReady(true);
    });
  }, []);

  const setLanguage = useCallback((next: Language) => {
    setLang(next);
    void save(next);
  }, []);

  // App strings are layered over the shared UI strings, so an app can also reword a shared one.
  const merged = useMemo(
    () => ({
      en: { ...UI_EN, ...dictionaries.en } as Dictionary,
      ur: { ...UI_UR, ...dictionaries.ur } as Dictionary,
    }),
    [dictionaries],
  );

  const t = useCallback(
    (key: string, vars?: Vars) => translate(merged[language], merged.en, key, vars),
    [merged, language],
  );

  const value = useMemo<I18nValue>(
    () => ({ language, isRTL: language === 'ur', ready, setLanguage, t }),
    [language, ready, setLanguage, t],
  );
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

/** Outside a provider (e.g. tests) the shared screens render in English. */
const englishOnly: I18nValue = {
  language: 'en',
  isRTL: false,
  ready: true,
  setLanguage: () => undefined,
  t: (key, vars) => translate(UI_EN, UI_EN, key, vars),
};

export function useI18n(): I18nValue {
  return useContext(I18nContext) ?? englishOnly;
}

/** Shorthand for components that only need the translate function. */
export function useT(): I18nValue['t'] {
  return useI18n().t;
}
