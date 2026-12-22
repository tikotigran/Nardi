export type AppLanguage = 'hy' | 'ru' | 'fr' | 'en';

export interface LanguageOption {
  code: AppLanguage;
  shortLabel: string;
  nativeLabel: string;
  intlLocale: string;
}

export const DEFAULT_LANGUAGE: AppLanguage = 'ru';
export const LANGUAGE_STORAGE_KEY = 'narde_language_v1';

export const SUPPORTED_LANGUAGES: LanguageOption[] = [
  { code: 'hy', shortLabel: 'HY', nativeLabel: 'Հայերեն', intlLocale: 'hy-AM' },
  { code: 'ru', shortLabel: 'RU', nativeLabel: 'Русский', intlLocale: 'ru-RU' },
  { code: 'fr', shortLabel: 'FR', nativeLabel: 'Français', intlLocale: 'fr-FR' },
  { code: 'en', shortLabel: 'EN', nativeLabel: 'English', intlLocale: 'en-US' },
];

export function normalizeLanguage(raw: unknown): AppLanguage {
  if (typeof raw !== 'string') return DEFAULT_LANGUAGE;
  const cleaned = raw.trim().toLowerCase();
  if (cleaned === 'hy' || cleaned.startsWith('hy-') || cleaned.startsWith('hy_')) {
    return 'hy';
  }
  if (cleaned === 'ru' || cleaned.startsWith('ru-') || cleaned.startsWith('ru_')) {
    return 'ru';
  }
  if (cleaned === 'fr' || cleaned.startsWith('fr-') || cleaned.startsWith('fr_')) {
    return 'fr';
  }
  if (cleaned === 'en' || cleaned.startsWith('en-') || cleaned.startsWith('en_')) {
    return 'en';
  }
  return DEFAULT_LANGUAGE;
}

export function isSupportedLanguage(raw: unknown): raw is AppLanguage {
  return raw === 'hy' || raw === 'ru' || raw === 'fr' || raw === 'en';
}

export function getIntlLocale(lang: AppLanguage): string {
  return (
    SUPPORTED_LANGUAGES.find((item) => item.code === lang)?.intlLocale ?? 'ru-RU'
  );
}

export function resolveTranslation<K extends string>(
  dictionary: Record<AppLanguage, Partial<Record<K, string>>>,
  lang: AppLanguage,
  key: K,
  vars?: Record<string, string | number>
): string {
  const raw =
    dictionary[lang]?.[key] ??
    dictionary.ru?.[key] ??
    dictionary.en?.[key] ??
    String(key);

  if (!vars) return raw;

  return raw.replace(/\{\{(\w+)\}\}/g, (_, token: string) => {
    const val = vars[token];
    return val === undefined || val === null ? '' : String(val);
  });
}

export function loadSavedLanguage(preferredFromProfile?: unknown): AppLanguage {
  if (isSupportedLanguage(preferredFromProfile)) {
    return preferredFromProfile;
  }
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      const stored = window.localStorage.getItem(LANGUAGE_STORAGE_KEY);
      if (isSupportedLanguage(stored)) {
        return stored;
      }
    } catch {
      // Ignore storage access errors
    }
  }
  if (typeof navigator !== 'undefined' && navigator.language) {
    return normalizeLanguage(navigator.language);
  }
  return DEFAULT_LANGUAGE;
}

export function hasSavedLanguagePreference(): boolean {
  if (typeof window === 'undefined' || !window.localStorage) {
    return false;
  }
  try {
    return isSupportedLanguage(window.localStorage.getItem(LANGUAGE_STORAGE_KEY));
  } catch {
    return false;
  }
}

export function saveLanguagePreference(lang: AppLanguage): void {
  if (typeof window === 'undefined') return;
  if (window.localStorage) {
    try {
      window.localStorage.setItem(LANGUAGE_STORAGE_KEY, lang);
    } catch {
      // Ignore quota errors
    }
  }
  if (typeof document !== 'undefined' && document.documentElement) {
    document.documentElement.lang = lang;
  }
}
