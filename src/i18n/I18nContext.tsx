import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  AppLanguage,
  getIntlLocale,
  hasSavedLanguagePreference,
  isSupportedLanguage,
  loadSavedLanguage,
  resolveTranslation,
  saveLanguagePreference,
} from './i18nLogic';
import { TRANSLATIONS, TranslationKey } from './translations';

interface I18nContextValue {
  language: AppLanguage;
  intlLocale: string;
  setLanguage: (lang: AppLanguage) => void;
  syncProfileLanguage: (preferredLanguage: unknown) => void;
  t: (key: TranslationKey, vars?: Record<string, string | number>) => string;
}

const I18nContext = createContext<I18nContextValue | null>(null);

export const I18nProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [language, setLanguageState] = useState<AppLanguage>(() => loadSavedLanguage());

  useEffect(() => {
    if (typeof document !== 'undefined' && document.documentElement) {
      document.documentElement.lang = language;
    }
  }, [language]);

  const setLanguage = useCallback((lang: AppLanguage) => {
    setLanguageState(lang);
    saveLanguagePreference(lang);
  }, []);

  const syncProfileLanguage = useCallback((preferredLanguage: unknown) => {
    if (isSupportedLanguage(preferredLanguage) && !hasSavedLanguagePreference()) {
      setLanguageState(preferredLanguage);
      saveLanguagePreference(preferredLanguage);
    }
  }, []);

  const t = useCallback(
    (key: TranslationKey, vars?: Record<string, string | number>) =>
      resolveTranslation<TranslationKey>(TRANSLATIONS, language, key, vars),
    [language]
  );

  return (
    <I18nContext.Provider
      value={{
        language,
        intlLocale: getIntlLocale(language),
        setLanguage,
        syncProfileLanguage,
        t,
      }}
    >
      {children}
    </I18nContext.Provider>
  );
};

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) {
    throw new Error('useI18n must be used within I18nProvider');
  }
  return ctx;
}
