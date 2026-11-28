import { useMemo, useSyncExternalStore } from 'react';
import { en, type Messages, type MsgKey, type Plural } from './ui.en';
import { kk } from './ui.kk';
import { ru } from './ui.ru';
import { applyContent, EN_CONTENT, type ContentPack } from './content';
import { KK_CONTENT } from './content.kk';
import { RU_CONTENT } from './content.ru';

/**
 * Interface language for the whole app (child screens and the grown-up area), chosen on the
 * grown-up dashboard and remembered on this device. Without a saved choice the browser's language
 * is used when it is Kazakh or Russian, otherwise English.
 */
export type Lang = 'kk' | 'ru' | 'en';
export type { MsgKey } from './ui.en';

export const LANGS: { id: Lang; short: string; name: string }[] = [
  { id: 'kk', short: 'ҚАЗ', name: 'Қазақша' },
  { id: 'ru', short: 'РУС', name: 'Русский' },
  { id: 'en', short: 'ENG', name: 'English' },
];

const UI: Record<Lang, Messages> = { en, kk, ru };
const CONTENT: Record<Lang, ContentPack> = { en: EN_CONTENT, kk: KK_CONTENT, ru: RU_CONTENT };
/** For dates: English keeps the browser's own format, as before. */
const LOCALE: Record<Lang, string | undefined> = { en: undefined, kk: 'kk-KZ', ru: 'ru-RU' };
const KEY = 'lexino:lang';
const isLang = (v: unknown): v is Lang => v === 'en' || v === 'kk' || v === 'ru';

function initial(): Lang {
  try {
    const saved = localStorage.getItem(KEY);
    if (isLang(saved)) return saved;
  } catch {
    /* private mode or no storage (tests) */
  }
  // browsers only: Node (unit tests) also has `navigator`, with the machine's locale
  const nav = typeof document !== 'undefined' && typeof navigator !== 'undefined' ? (navigator.language || '').toLowerCase() : '';
  if (nav.startsWith('kk')) return 'kk';
  if (nav.startsWith('ru')) return 'ru';
  return 'en';
}

let lang: Lang = initial();
const subs = new Set<() => void>();

function activate(l: Lang): void {
  applyContent(CONTENT[l]);
  if (typeof document !== 'undefined') document.documentElement.lang = l;
}
activate(lang);

export const getLang = (): Lang => lang;
export const dateLocale = (): string | undefined => LOCALE[lang];

export function setLang(l: Lang): void {
  if (l === lang) return;
  lang = l;
  try {
    localStorage.setItem(KEY, l);
  } catch {
    /* private mode */
  }
  activate(l);
  subs.forEach((f) => f());
}

const rules = new Map<Lang, Intl.PluralRules>();
function pluralForm(m: Plural, n: number): string {
  let r = rules.get(lang);
  if (!r) rules.set(lang, (r = new Intl.PluralRules(lang)));
  const cat = r.select(n) as keyof Plural;
  return m[cat] ?? m.other;
}

/**
 * Text for `key` in the current language, with `{name}` placeholders filled from `vars`.
 * Plural messages pick their form by `vars.n`. Placeholders without a value stay, for tx().
 */
export function t(key: MsgKey, vars?: Record<string, string | number>): string {
  const m = UI[lang][key] ?? en[key];
  const s = typeof m === 'string' ? m : pluralForm(m, Number(vars?.n ?? 0));
  if (!vars) return s;
  return s.replace(/\{(\w+)\}/g, (all, k: string) => (k in vars ? String(vars[k]) : all));
}

export const fmtDate = (d: Date | string): string => new Date(d).toLocaleDateString(dateLocale());

const subscribe = (f: () => void) => {
  subs.add(f);
  return () => {
    subs.delete(f);
  };
};

/** The current language; the component re-renders when it changes. */
export function useLang(): Lang {
  return useSyncExternalStore(subscribe, () => lang, () => lang);
}

/** `t` for components: re-renders on a language change, and its identity changes with the language (safe in hook deps). */
export function useT(): typeof t {
  const l = useLang();
  return useMemo(() => ((key, vars) => t(key, vars)) as typeof t, [l]);
}
