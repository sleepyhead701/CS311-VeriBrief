import { createContext, createElement, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { en } from "./i18n/en.ts";
import { vi } from "./i18n/vi.ts";

export { vi, en };

export type Lang = "vi" | "en";
export const LANG_STORAGE_KEY = "veribrief-lang";
export type MessageKey = keyof typeof vi;
export type TranslateParams = Record<string, string | number>;
export type TranslateFn = (key: MessageKey, params?: TranslateParams) => string;

const DICTIONARIES: Record<Lang, Record<MessageKey, string>> = { vi, en };

const LOCALE_BY_LANG: Record<Lang, string> = {
  vi: "vi-VN",
  en: "en-US",
};

const DATE_FORMATTERS: Record<Lang, Intl.DateTimeFormat> = {
  vi: new Intl.DateTimeFormat("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }),
  en: new Intl.DateTimeFormat("en-US", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }),
};

const NUMBER_FORMATTERS: Record<Lang, Intl.NumberFormat> = {
  vi: new Intl.NumberFormat("vi-VN"),
  en: new Intl.NumberFormat("en-US"),
};

export function localeForLang(lang: Lang): string {
  return LOCALE_BY_LANG[lang];
}

export function translate(lang: Lang, key: MessageKey, params?: TranslateParams): string {
  const dict = DICTIONARIES[lang] ?? vi;
  let template = dict[key] ?? vi[key];
  if (params) {
    for (const [name, value] of Object.entries(params)) {
      template = template.replaceAll(`{${name}}`, String(value));
    }
  }
  return template;
}

export function formatDateForLang(iso: string | null | undefined, lang: Lang): string {
  if (!iso) {
    return translate(lang, "common.unknownTime");
  }
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return DATE_FORMATTERS[lang].format(date);
}

export function formatNumberForLang(value: number, lang: Lang): string {
  return NUMBER_FORMATTERS[lang].format(value);
}

export function readStoredLang(): Lang {
  if (typeof window === "undefined") return "vi";
  try {
    const value = window.localStorage.getItem(LANG_STORAGE_KEY);
    return value === "en" || value === "vi" ? value : "vi";
  } catch {
    return "vi";
  }
}

export function setStoredLang(lang: Lang): void {
  if (typeof document !== "undefined") {
    document.documentElement.lang = lang;
  }
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(LANG_STORAGE_KEY, lang);
  } catch {
    // Ignore storage quota/privacy failures; in-memory preference still applies.
  }
}

export interface I18nContextValue {
  lang: Lang;
  setLang: (lang: Lang) => void;
  t: TranslateFn;
  formatDate: (iso: string | null | undefined) => string;
  formatNumber: (n: number) => string;
}

const DEFAULT_I18N: I18nContextValue = {
  lang: "vi",
  setLang: () => {},
  t: (key, params) => translate("vi", key, params),
  formatDate: (iso) => formatDateForLang(iso, "vi"),
  formatNumber: (n) => formatNumberForLang(n, "vi"),
};

const I18nContext = createContext<I18nContextValue>(DEFAULT_I18N);

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(readStoredLang);

  useEffect(() => {
    if (typeof document !== "undefined") {
      document.documentElement.lang = lang;
    }
  }, [lang]);

  const setLang = useCallback((next: Lang) => {
    setStoredLang(next);
    setLangState(next);
  }, []);

  const value = useMemo<I18nContextValue>(
    () => ({
      lang,
      setLang,
      t: (key, params) => translate(lang, key, params),
      formatDate: (iso) => formatDateForLang(iso, lang),
      formatNumber: (n) => formatNumberForLang(n, lang),
    }),
    [lang, setLang],
  );

  return createElement(I18nContext.Provider, { value }, children);
}

export function useI18n(): I18nContextValue {
  return useContext(I18nContext);
}
