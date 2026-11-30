import { afterEach, describe, expect, it, vi } from 'vitest';
import { detectLocale, getLocale, LOCALES, setLocale, t } from '../src/i18n';

afterEach(() => {
  setLocale('en');
  vi.unstubAllGlobals();
});

describe('i18n', () => {
  it('starts in English', () => {
    expect(getLocale()).toBe('en');
  });

  it('ships the six expected locales', () => {
    expect(LOCALES.map((l) => [l.code, l.label])).toEqual([
      ['en', 'English'],
      ['es', 'Español'],
      ['ca', 'Català'],
      ['gl', 'Galego'],
      ['eu', 'Euskara'],
      ['va', 'Valencià'],
    ]);
  });

  it.each([
    ['es-ES', 'es'],
    ['EU', 'eu'],
    ['fr-FR', 'en'],
    ['', 'en'],
  ])('detects %j as %s', (language, locale) => {
    vi.stubGlobal('navigator', { language });
    expect(detectLocale()).toBe(locale);
  });

  it('substitutes placeholders', () => {
    setLocale('en');
    expect(t('dead.bar', { n: 5, total: 10 })).toBe(
      '5 of 10 you follow get none of your attention',
    );
  });

  it('switches the active locale', () => {
    setLocale('es');
    expect(getLocale()).toBe('es');
    expect(t('verdict.title')).toBe('Salud de la red');
  });

  it('falls back to the key for unknown keys', () => {
    expect(t('nope.missing')).toBe('nope.missing');
  });

  it('ignores unknown locale codes', () => {
    setLocale('xx');
    expect(getLocale()).toBe('en');
  });
});
