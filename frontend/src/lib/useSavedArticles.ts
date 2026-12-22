import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ApiError, getMySaved, saveMyArticle, unsaveMyArticle } from "../api/client.ts";
import { isAbortError } from "../api/sse.ts";
import type { SavedArticle } from "../api/types.ts";
import type { SaveableArticle, ServerSavedState } from "../components/SavedView.tsx";
import type { TranslateFn } from "./i18n.ts";
import { formatErrorMessage } from "./messages.ts";
import {
  GUEST_SAVED_LIMIT,
  migrateGuestSaved,
  readGuestSaved,
  writeGuestSaved,
} from "./savedArticles.ts";
import type { GuestSavedEntry } from "./savedArticles.ts";

interface SavedArticlesOptions {
  signedIn: boolean;
  getAccessToken: () => Promise<string | null>;
  notify: (message: string) => void;
  t: TranslateFn;
}

export interface SavedArticlesState {
  savedIds: ReadonlySet<string>;
  serverState: ServerSavedState;
  guestEntries: readonly GuestSavedEntry[];
  count: number;
  reload: () => void;
  toggleSave: (article: SaveableArticle) => void;
}

function saveErrorMessage(error: unknown, t: TranslateFn): string {
  if (error instanceof ApiError) {
    if (error.status === 404) return t("saved.unavailable");
    return formatErrorMessage(error.code, error.message, t);
  }
  return t("saved.loadError");
}

function applySavedWrite(items: SavedArticle[], id: string, saved: SavedArticle | null): SavedArticle[] {
  const remaining = items.filter((item) => item.article_id !== id);
  return saved ? [saved, ...remaining] : remaining;
}

/**
 * Saved ("Xem sau") list. The owning component is remounted per auth identity, so the
 * guest → account migration (API_CONTRACT §15.4) runs once per signed-in identity.
 */
export function useSavedArticles({
  signedIn,
  getAccessToken,
  notify,
  t,
}: SavedArticlesOptions): SavedArticlesState {
  const [loadState, setLoadState] = useState<"loading" | "ready" | { message: string }>("loading");
  const [items, setItems] = useState<SavedArticle[]>([]);
  const [optimistic, setOptimistic] = useState(() => new Map<string, boolean>());
  const [guestEntries, setGuestEntries] = useState<GuestSavedEntry[]>(readGuestSaved);
  const [reloadNonce, setReloadNonce] = useState(0);
  const pending = useRef(new Set<string>());
  const writesDuringRead = useRef<Map<string, SavedArticle | null> | null>(null);
  const migrated = useRef(false);
  const live = useRef({ getAccessToken, notify, t });
  live.current = { getAccessToken, notify, t };

  useEffect(() => {
    if (!signedIn) return;
    const controller = new AbortController();
    const { signal } = controller;
    const writes = new Map<string, SavedArticle | null>();
    writesDuringRead.current = writes;
    setLoadState("loading");
    void (async () => {
      try {
        const token = await live.current.getAccessToken();
        if (signal.aborted) return;
        if (!token) throw new Error("missing token");
        if (!migrated.current && readGuestSaved().length > 0) {
          migrated.current = true;
          const outcome = await migrateGuestSaved(token, signal);
          if (signal.aborted) return;
          setGuestEntries(readGuestSaved());
          if (outcome.limitReached) live.current.notify(live.current.t("error.saved_limit_reached"));
          else if (outcome.migrated > 0) {
            live.current.notify(live.current.t("saved.migratedToast", { count: outcome.migrated }));
          }
        }
        const page = await getMySaved(token, signal);
        if (signal.aborted) return;
        let refreshed = page.items;
        for (const [id, saved] of writes) refreshed = applySavedWrite(refreshed, id, saved);
        setItems(refreshed);
        setLoadState("ready");
      } catch (error: unknown) {
        if (signal.aborted || isAbortError(error)) return;
        const message = error instanceof ApiError
          ? formatErrorMessage(error.code, error.message, live.current.t)
          : live.current.t("saved.loadError");
        setLoadState({ message });
      } finally {
        if (writesDuringRead.current === writes) writesDuringRead.current = null;
      }
    })();
    return () => controller.abort();
  }, [signedIn, reloadNonce]);

  const toggleSave = useCallback(
    (article: SaveableArticle) => {
      const id = article.article_id;
      const { notify: toast, t: tr } = live.current;
      if (!signedIn) {
        const exists = guestEntries.some((entry) => entry.article_id === id);
        if (!exists && guestEntries.length >= GUEST_SAVED_LIMIT) {
          toast(tr("saved.guestLimitReached"));
          return;
        }
        const next = exists
          ? guestEntries.filter((entry) => entry.article_id !== id)
          : [{ article_id: id, title: article.title, url: article.url, source: article.source,
              saved_at: new Date().toISOString() }, ...guestEntries];
        writeGuestSaved(next);
        setGuestEntries(next);
        return;
      }
      if (pending.current.has(id)) return;
      pending.current.add(id);
      const wasSaved = items.some((item) => item.article_id === id);
      setOptimistic((prev) => new Map(prev).set(id, !wasSaved));
      void (async () => {
        try {
          const token = await live.current.getAccessToken();
          if (!token) throw new ApiError({ status: 401, code: "unauthorized", message: tr("error.unauthorized") });
          let saved: SavedArticle | null = null;
          if (wasSaved) await unsaveMyArticle(token, id);
          else saved = await saveMyArticle(token, id);
          writesDuringRead.current?.set(id, saved);
          setItems((prev) => applySavedWrite(prev, id, saved));
        } catch (error: unknown) {
          toast(saveErrorMessage(error, tr));
        } finally {
          pending.current.delete(id);
          setOptimistic((prev) => {
            const next = new Map(prev);
            next.delete(id);
            return next;
          });
        }
      })();
    },
    [signedIn, items, guestEntries],
  );

  const savedIds = useMemo<ReadonlySet<string>>(() => {
    if (!signedIn) return new Set(guestEntries.map((entry) => entry.article_id));
    const ids = new Set(items.map((item) => item.article_id));
    for (const [id, saved] of optimistic) {
      if (saved) ids.add(id);
      else ids.delete(id);
    }
    return ids;
  }, [signedIn, items, optimistic, guestEntries]);
  const serverState: ServerSavedState = loadState === "ready" ? { kind: "ready", items }
    : loadState === "loading" ? { kind: "loading" } : { kind: "error", message: loadState.message };

  return {
    savedIds,
    serverState,
    guestEntries,
    count: savedIds.size,
    reload: useCallback(() => setReloadNonce((n) => n + 1), []),
    toggleSave,
  };
}
