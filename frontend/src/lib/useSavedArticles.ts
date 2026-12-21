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
  const [serverState, setServerState] = useState<ServerSavedState>({ kind: "loading" });
  const [serverIds, setServerIds] = useState<ReadonlySet<string>>(() => new Set());
  const [guestEntries, setGuestEntries] = useState<GuestSavedEntry[]>(readGuestSaved);
  const [reloadNonce, setReloadNonce] = useState(0);
  const pending = useRef(new Set<string>());
  const migrated = useRef(false);
  const live = useRef({ getAccessToken, notify, t });
  live.current = { getAccessToken, notify, t };

  useEffect(() => {
    if (!signedIn) return;
    const controller = new AbortController();
    const { signal } = controller;
    setServerState({ kind: "loading" });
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
        setServerState({ kind: "ready", items: page.items });
        setServerIds(new Set(page.items.map((item) => item.article_id)));
      } catch (error: unknown) {
        if (signal.aborted || isAbortError(error)) return;
        const message = error instanceof ApiError
          ? formatErrorMessage(error.code, error.message, live.current.t)
          : live.current.t("saved.loadError");
        setServerState({ kind: "error", message });
      }
    })();
    return () => controller.abort();
  }, [signedIn, reloadNonce]);

  const updateItems = useCallback((update: (items: SavedArticle[]) => SavedArticle[]) => {
    setServerState((prev) => (prev.kind === "ready" ? { kind: "ready", items: update(prev.items) } : prev));
  }, []);

  const toggleSave = useCallback(
    (article: SaveableArticle) => {
      const id = article.article_id;
      const { notify: toast, t: tr } = live.current;
      if (!signedIn) {
        setGuestEntries((prev) => {
          const exists = prev.some((entry) => entry.article_id === id);
          if (!exists && prev.length >= GUEST_SAVED_LIMIT) {
            toast(tr("saved.guestLimitReached"));
            return prev;
          }
          const next = exists
            ? prev.filter((entry) => entry.article_id !== id)
            : [{ article_id: id, title: article.title, url: article.url, source: article.source,
                saved_at: new Date().toISOString() }, ...prev];
          writeGuestSaved(next);
          return next;
        });
        return;
      }
      if (pending.current.has(id)) return;
      pending.current.add(id);
      const wasSaved = serverIds.has(id);
      const setSaved = (saved: boolean) =>
        setServerIds((prev) => {
          const next = new Set(prev);
          if (saved) next.add(id);
          else next.delete(id);
          return next;
        });
      setSaved(!wasSaved);
      void (async () => {
        try {
          const token = await live.current.getAccessToken();
          if (!token) throw new ApiError({ status: 401, code: "unauthorized", message: tr("error.unauthorized") });
          if (wasSaved) {
            await unsaveMyArticle(token, id);
            updateItems((items) => items.filter((item) => item.article_id !== id));
          } else {
            const saved = await saveMyArticle(token, id);
            updateItems((items) => [saved, ...items.filter((item) => item.article_id !== id)]);
          }
        } catch (error: unknown) {
          setSaved(wasSaved);
          toast(saveErrorMessage(error, tr));
        } finally {
          pending.current.delete(id);
        }
      })();
    },
    [signedIn, serverIds, updateItems],
  );

  const savedIds = useMemo<ReadonlySet<string>>(
    () => (signedIn ? serverIds : new Set(guestEntries.map((entry) => entry.article_id))),
    [signedIn, serverIds, guestEntries],
  );

  return {
    savedIds,
    serverState,
    guestEntries,
    count: savedIds.size,
    reload: useCallback(() => setReloadNonce((n) => n + 1), []),
    toggleSave,
  };
}
