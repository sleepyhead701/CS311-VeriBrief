import { ApiError, saveMyArticle } from "../api/client.ts";
import { isAbortError } from "../api/sse.ts";
import { LANG_STORAGE_KEY } from "./i18n.ts";
import { THEME_STORAGE_KEY } from "./theme.ts";

export const GUEST_SAVED_KEY = "veribrief-guest-saved";
export const GUEST_SAVED_LIMIT = 50;
export const SERVER_SAVED_LIMIT = 500;

export const ALLOWED_STATIC_STORAGE_KEYS: ReadonlySet<string> = new Set([
  THEME_STORAGE_KEY,
  LANG_STORAGE_KEY,
  GUEST_SAVED_KEY,
]);

export const SUPABASE_AUTH_STORAGE_RE = /^sb-[a-z0-9-]+-auth-token(-code-verifier)?$/;

export function isAllowedLocalStorageKey(key: string): boolean {
  return ALLOWED_STATIC_STORAGE_KEYS.has(key) || SUPABASE_AUTH_STORAGE_RE.test(key);
}

export interface GuestSavedEntry {
  article_id: string;
  title: string;
  url: string;
  source: string;
  saved_at: string;
}

export function isValidArticleId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length >= 1 &&
    value.length <= 100 &&
    !value.includes("\0")
  );
}

function sanitizeGuestEntry(raw: unknown): GuestSavedEntry | null {
  if (typeof raw !== "object" || raw === null) return null;
  const record = raw as Record<string, unknown>;
  if (!isValidArticleId(record.article_id)) return null;
  if (typeof record.title !== "string") return null;
  if (typeof record.url !== "string") return null;
  if (typeof record.source !== "string") return null;
  if (typeof record.saved_at !== "string") return null;
  return {
    article_id: record.article_id,
    title: record.title,
    url: record.url,
    source: record.source,
    saved_at: record.saved_at,
  };
}

export function readGuestSaved(): GuestSavedEntry[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(GUEST_SAVED_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<string>();
    const valid: GuestSavedEntry[] = [];
    for (const item of parsed) {
      const entry = sanitizeGuestEntry(item);
      if (!entry || seen.has(entry.article_id)) continue;
      seen.add(entry.article_id);
      valid.push(entry);
      if (valid.length >= GUEST_SAVED_LIMIT) break;
    }
    return valid;
  } catch {
    return [];
  }
}

export function writeGuestSaved(entries: readonly GuestSavedEntry[]): void {
  if (typeof window === "undefined") return;
  try {
    const cleaned: GuestSavedEntry[] = [];
    const seen = new Set<string>();
    for (const item of entries) {
      const entry = sanitizeGuestEntry(item);
      if (!entry || seen.has(entry.article_id)) continue;
      seen.add(entry.article_id);
      cleaned.push(entry);
      if (cleaned.length >= GUEST_SAVED_LIMIT) break;
    }
    if (cleaned.length === 0) {
      window.localStorage.removeItem(GUEST_SAVED_KEY);
    } else {
      window.localStorage.setItem(GUEST_SAVED_KEY, JSON.stringify(cleaned));
    }
  } catch {
    // Ignore storage quota/privacy failures; in-memory state still applies.
  }
}

export interface GuestMigrationOutcome {
  migrated: number;
  dropped: number;
  remaining: number;
  limitReached: boolean;
  stoppedOnError: boolean;
}

export async function migrateGuestSaved(
  accessToken: string,
  signal?: AbortSignal,
): Promise<GuestMigrationOutcome> {
  const entries = readGuestSaved();
  if (entries.length === 0) {
    return { migrated: 0, dropped: 0, remaining: 0, limitReached: false, stoppedOnError: false };
  }

  // Oldest first per API_CONTRACT §15.4
  const ordered = entries
    .map((entry, idx) => ({ entry, idx, ts: Date.parse(entry.saved_at) }))
    .sort((a, b) => {
      const ta = Number.isNaN(a.ts) ? 0 : a.ts;
      const tb = Number.isNaN(b.ts) ? 0 : b.ts;
      return ta !== tb ? ta - tb : a.idx - b.idx;
    })
    .map((item) => item.entry);

  let migrated = 0;
  let dropped = 0;
  let limitReached = false;
  let stoppedOnError = false;
  let remaining = [...ordered];

  for (let i = 0; i < ordered.length; i += 1) {
    if (signal?.aborted) {
      stoppedOnError = true;
      break;
    }
    const current = ordered[i];
    try {
      await saveMyArticle(accessToken, current.article_id, signal);
      migrated += 1;
      remaining = ordered.slice(i + 1);
      writeGuestSaved(remaining);
    } catch (error: unknown) {
      if (signal?.aborted || isAbortError(error)) {
        stoppedOnError = true;
        break;
      }
      if (error instanceof ApiError) {
        if (error.status === 404 || error.status === 422) {
          dropped += 1;
          remaining = ordered.slice(i + 1);
          writeGuestSaved(remaining);
          continue;
        }
        if (error.status === 409 || error.code === "saved_limit_reached") {
          limitReached = true;
          dropped += ordered.length - i;
          remaining = [];
          writeGuestSaved([]);
          break;
        }
      }
      // 401, 5xx, network error -> stop and keep remaining entries
      stoppedOnError = true;
      break;
    }
  }

  return {
    migrated,
    dropped,
    remaining: remaining.length,
    limitReached,
    stoppedOnError,
  };
}
