import assert from 'node:assert/strict';
import test from 'node:test';
import {
  LANGUAGE_STORAGE_KEY,
  SUPPORTED_LANGUAGES,
  hasSavedLanguagePreference,
  normalizeLanguage,
  resolveTranslation,
} from './i18nLogic.ts';

test('normalizeLanguage maps locale tags and defaults safely to ru', () => {
  assert.equal(normalizeLanguage('hy'), 'hy');
  assert.equal(normalizeLanguage('hy-AM'), 'hy');
  assert.equal(normalizeLanguage('FR_fr'), 'fr');
  assert.equal(normalizeLanguage('en-US'), 'en');
  assert.equal(normalizeLanguage('ru-RU'), 'ru');
  assert.equal(normalizeLanguage('unknown'), 'ru');
  assert.equal(normalizeLanguage(null), 'ru');
  assert.equal(SUPPORTED_LANGUAGES.length, 4);
});

test('resolveTranslation falls back to Russian then English then key, and interpolates vars', () => {
  type TestKey = 'greeting' | 'fallbackOnlyRu' | 'fallbackOnlyEn';
  const dict: Record<'hy' | 'ru' | 'fr' | 'en', Partial<Record<TestKey, string>>> = {
    hy: { greeting: 'Բարև, {{name}}!' },
    ru: { greeting: 'Привет, {{name}}!', fallbackOnlyRu: 'Только RU' },
    fr: {},
    en: {
      greeting: 'Hello, {{name}}!',
      fallbackOnlyEn: 'Only EN {{count}}',
    },
  };

  assert.equal(resolveTranslation(dict, 'hy', 'greeting', { name: 'Арам' }), 'Բարև, Арам!');
  assert.equal(resolveTranslation(dict, 'fr', 'fallbackOnlyRu'), 'Только RU');
  assert.equal(
    resolveTranslation(dict, 'fr', 'fallbackOnlyEn', { count: 5 }),
    'Only EN 5'
  );
  assert.equal(resolveTranslation(dict, 'hy', 'missingKey' as TestKey), 'missingKey');
});

test('hasSavedLanguagePreference reflects whether a supported language is stored locally', () => {
  const originalWindow = (globalThis as { window?: unknown }).window;
  const store = new Map<string, string>();
  (globalThis as { window?: unknown }).window = {
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
    },
  };
  try {
    assert.equal(hasSavedLanguagePreference(), false);
    store.set(LANGUAGE_STORAGE_KEY, 'xx');
    assert.equal(hasSavedLanguagePreference(), false);
    store.set(LANGUAGE_STORAGE_KEY, 'en');
    assert.equal(hasSavedLanguagePreference(), true);
  } finally {
    if (originalWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = originalWindow;
    }
  }
});

