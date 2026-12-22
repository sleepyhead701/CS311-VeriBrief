import type { MessageKey, TranslateParams } from "./i18n.ts";

export const MAX_WEB_URL_LENGTH = 2048;
export type UrlValidationError = { key: MessageKey; params?: TranslateParams };

export function safeHttpUrl(raw: string | null | undefined): string | null {
  if (!raw) {
    return null;
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return null;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return parsed.href;
    }
    return null;
  } catch {
    return null;
  }
}

export function validateWebUrl(raw: string): UrlValidationError | null {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { key: "sources.urlEmpty" };
  }
  if (trimmed.length > MAX_WEB_URL_LENGTH) {
    return { key: "sources.urlTooLong", params: { limit: MAX_WEB_URL_LENGTH } };
  }
  if (safeHttpUrl(trimmed) === null) {
    return { key: "sources.urlInvalid" };
  }
  return null;
}
