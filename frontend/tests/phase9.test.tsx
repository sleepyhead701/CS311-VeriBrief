import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import type { OwnedBriefResult, SavedArticle } from "../src/api/types.ts";
import { AuthModal } from "../src/components/AuthModal.tsx";
import { SharedBriefView } from "../src/components/SharedBriefView.tsx";
import { buildExportJson, serializeExportJson } from "../src/lib/export.ts";
import { I18nProvider, LANG_STORAGE_KEY, en, translate, useI18n, vi as viDict } from "../src/lib/i18n.ts";
import { formatErrorMessage } from "../src/lib/messages.ts";
import {
  GUEST_SAVED_KEY,
  isAllowedLocalStorageKey,
  migrateGuestSaved,
  readGuestSaved,
  writeGuestSaved,
} from "../src/lib/savedArticles.ts";
import type { GuestSavedEntry } from "../src/lib/savedArticles.ts";
import { shareArticle, shareBrief } from "../src/lib/share.ts";
import { readOAuthRedirectError, scrubAuthParams, useSupabaseAuth } from "../src/lib/supabaseAuth.ts";
import { useAccountSync } from "../src/lib/useAccountSync.ts";
import { useSavedArticles } from "../src/lib/useSavedArticles.ts";
import { renderLocalWorkspace } from "./appTestHelpers.tsx";
import { health, makeDiscoverCards, makeDiscoverResponse, makeResult, sampleCorpusStats } from "./fixtures.ts";

const { createClient } = vi.hoisted(() => ({ createClient: vi.fn() }));
vi.mock("@supabase/supabase-js", () => ({ createClient }));

const TOKEN = "q3V9mJ0xR2b8LwT5nY7cK1aZ4sD6fH0e";

beforeEach(() => {
  localStorage.clear();
  document.documentElement.lang = "vi";
});

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  createClient.mockReset();
  window.history.replaceState(null, "", "/");
});

function entry(id: string, savedAt: string): GuestSavedEntry {
  return { article_id: id, title: `T ${id}`, url: `https://example.com/${id}`, source: "Ex", saved_at: savedAt };
}

function deferResponse() {
  let resolve!: (response: Response) => void;
  const promise = new Promise<Response>((done) => { resolve = done; });
  return { promise, resolve };
}

// --- D1 OAuth helpers -------------------------------------------------------------

it("maps OAuth redirect errors to localized keys and never to the description", () => {
  expect(readOAuthRedirectError({ search: "?error=access_denied&error_description=%3Cscript%3E", hash: "" }))
    .toBe("auth.oauth.cancelled");
  expect(readOAuthRedirectError({ search: "", hash: "#error=server_error&error_code=bad_oauth_state" }))
    .toBe("auth.oauth.failed");
  expect(readOAuthRedirectError({ search: "?q=x", hash: "#section" })).toBeNull();
});

it("scrubs auth params from query and hash but keeps the path and other params", () => {
  expect(scrubAuthParams(`https://app.invalid/s/${TOKEN}?q=x&code=abc#access_token=t&refresh_token=r`))
    .toBe(`https://app.invalid/s/${TOKEN}?q=x`);
  expect(scrubAuthParams("/?error=access_denied&error_description=nope")).toBe("/");
  expect(scrubAuthParams("/s/abc?q=x#keep=1")).toBe("/s/abc?q=x#keep=1");
});

function mockAuthClient(extra: Record<string, unknown> = {}) {
  vi.stubEnv("VITE_SUPABASE_URL", "https://oauth-unit.invalid");
  vi.stubEnv("VITE_SUPABASE_ANON_KEY", "public-fixture");
  const signInWithOAuth = vi.fn().mockResolvedValue({ error: null });
  createClient.mockReturnValue({ auth: {
    getSession: vi.fn().mockResolvedValue({ data: { session: null } }),
    onAuthStateChange: vi.fn().mockReturnValue({ data: { subscription: { unsubscribe: vi.fn() } } }),
    signInWithOAuth,
    ...extra,
  } });
  return signInWithOAuth;
}

it("calls signInWithOAuth with the exact options per provider", async () => {
  const signInWithOAuth = mockAuthClient();
  const { result } = renderHook(() => useSupabaseAuth(true));
  await waitFor(() => expect(result.current.status).toBe("signed_out"));
  const redirectTo = window.location.origin + window.location.pathname;
  await act(async () => { await result.current.signInWithOAuth("google"); });
  await act(async () => { await result.current.signInWithOAuth("azure"); });
  expect(signInWithOAuth.mock.calls).toEqual([
    [{ provider: "google", options: { redirectTo } }],
    [{ provider: "azure", options: { redirectTo, scopes: "email" } }],
  ]);
  expect(createClient).toHaveBeenCalledWith(expect.any(String), expect.any(String), {
    auth: expect.objectContaining({ flowType: "pkce", detectSessionInUrl: true }),
  });
});

it("captures the redirect error, scrubs the URL, clears on a new attempt and logs no tokens", async () => {
  const logs = [vi.spyOn(console, "log"), vi.spyOn(console, "error"), vi.spyOn(console, "warn")];
  window.history.replaceState(null, "", "/?error=access_denied&error_description=secret-desc&code=code-fixture");
  mockAuthClient();
  const { result } = renderHook(() => useSupabaseAuth(true));
  expect(result.current.oauthError).toBe("auth.oauth.cancelled");
  await waitFor(() => expect(window.location.search).toBe(""));
  await act(async () => { await result.current.sendMagicLink("bad"); });
  expect(result.current.oauthError).toBeNull();
  const logged = JSON.stringify(logs.flatMap((spy) => spy.mock.calls));
  expect(logged).not.toContain("code-fixture");
  expect(logged).not.toContain("secret-desc");
});

it("opens AuthModal with the cancel message after an OAuth redirect and does not reopen after close", async () => {
  window.history.replaceState(null, "", "/?error=access_denied&error_description=%3Cscript%3Ealert(1)%3C/script%3E");
  mockAuthClient();
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    if (url === "/api/health") return Response.json(health(false));
    if (url === "/api/corpus/stats") return Response.json(sampleCorpusStats);
    if (url.startsWith("/api/discover")) return Response.json(makeDiscoverResponse("for_you"));
    return Response.json({}, { status: 404 });
  }));
  render(<App />);
  const alert = await screen.findByTestId("auth-error");
  expect(alert.textContent).toBe(translate("vi", "auth.oauth.cancelled"));
  expect(document.body.textContent).not.toContain("<script>");
  await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId("auth-oauth-google")));
  fireEvent.click(screen.getByTestId("auth-close-btn"));
  await waitFor(() => expect(screen.queryByTestId("auth-error")).toBeNull());
  expect(screen.queryByTestId("auth-oauth-google")).toBeNull();
});
it("renders OAuth buttons first and calls the provider handler", async () => {
  const onSignInWithOAuth = vi.fn().mockResolvedValue({ ok: true });
  render(
    <AuthModal
      open
      user={null}
      onSendMagicLink={vi.fn()}
      onSignInWithOAuth={onSignInWithOAuth}
      onClearOAuthError={vi.fn()}
      onSignOut={vi.fn()}
      onClose={vi.fn()}
      returnFocusRef={{ current: null }}
    />,
  );
  const buttons = screen.getAllByRole("button").map((button) => button.dataset.testid);
  expect(buttons.indexOf("auth-oauth-google")).toBeLessThan(buttons.indexOf("auth-submit-btn"));
  expect(screen.getByTestId("auth-oauth-azure").textContent).toContain("Tiếp tục với Microsoft");
  fireEvent.click(screen.getByTestId("auth-oauth-azure"));
  await waitFor(() => expect(onSignInWithOAuth).toHaveBeenCalledWith("azure"));
});

// --- D5 i18n ----------------------------------------------------------------------

it("keeps EN in key parity with VI and fills params", () => {
  expect(Object.keys(en).sort()).toEqual(Object.keys(viDict).sort());
  // @ts-expect-error a dictionary missing a key must not type-check
  const missing: Record<keyof typeof viDict, string> = { "common.close": "Close" };
  void missing;
  expect(translate("en", "discover.basketCount", { count: 2, max: 10 })).toBe(en["discover.basketCount"]
    .replace("{count}", "2").replace("{max}", "10"));
  expect(translate("vi", "view.basketBtn", { count: 3 })).toBe("Đã chọn 3 bài · Kiểm chứng");
});

it("shows the server message for unknown error codes in both languages", () => {
  for (const lang of ["vi", "en"] as const) {
    const t = (key: Parameters<typeof translate>[1]) => translate(lang, key);
    expect(formatErrorMessage("brand_new_code", "Server says hi", t)).toBe("Server says hi");
    expect(formatErrorMessage("not_found", "x", t)).toBe(translate(lang, "error.not_found"));
  }
});

it("switches language, persists it and updates <html lang>", () => {
  function Probe() {
    const { lang, setLang, t, formatDate } = useI18n();
    return (
      <button type="button" onClick={() => setLang(lang === "vi" ? "en" : "vi")}>
        {t("rail.discover")}|{formatDate("2026-12-21T03:15:09Z")}
      </button>
    );
  }
  const { unmount } = render(<I18nProvider><Probe /></I18nProvider>);
  const button = screen.getByRole("button");
  expect(button.textContent).toContain("Khám phá");
  fireEvent.click(button);
  expect(button.textContent).toContain(en["rail.discover"]);
  expect(button.textContent).toContain(new Intl.DateTimeFormat("en-US", {
    day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit",
  }).format(new Date("2026-12-21T03:15:09Z")));
  expect(document.documentElement.lang).toBe("en");
  expect(localStorage.getItem(LANG_STORAGE_KEY)).toBe("en");
  unmount();
  render(<I18nProvider><Probe /></I18nProvider>);
  expect(screen.getByRole("button").textContent).toContain(en["rail.discover"]);
});

// --- localStorage allow-list (R15) --------------------------------------------------

it("allows only the Phase 9 localStorage keys", () => {
  for (const key of ["veribrief-theme", "veribrief-lang", "veribrief-guest-saved",
    "sb-abcd1234-auth-token", "sb-abcd1234-auth-token-code-verifier"]) {
    expect(isAllowedLocalStorageKey(key)).toBe(true);
  }
  for (const key of ["byok", "veribrief-byok", "sb-ABC-auth-token", "sb-x-auth-token-extra", "x-llm-api-key"]) {
    expect(isAllowedLocalStorageKey(key)).toBe(false);
  }
});

// --- Share A ------------------------------------------------------------------------

it("uses Web Share when present and treats a dismissed sheet as handled", async () => {
  const share = vi.fn().mockRejectedValueOnce(new DOMException("dismissed", "AbortError")).mockResolvedValue(undefined);
  vi.stubGlobal("navigator", { ...navigator, share });
  expect(await shareArticle({ title: "Tiêu đề", url: "https://example.com/a" })).toBe("shared");
  expect(await shareArticle({ title: "Tiêu đề", url: "javascript:alert(1)" })).toBe("shared");
  expect(share).toHaveBeenLastCalledWith({ title: "Tiêu đề" });
});

it("falls back to the clipboard with a safe URL only", async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal("navigator", { clipboard: { writeText } });
  expect(await shareArticle({ title: "Tiêu đề", url: "https://example.com/a" })).toBe("copied");
  expect(await shareArticle({ title: "Chỉ tiêu đề", url: "javascript:alert(1)" })).toBe("copied");
  expect(writeText.mock.calls).toEqual([["Tiêu đề\nhttps://example.com/a"], ["Chỉ tiêu đề"]]);
});

it("shares only verified briefs, using the Evidence-Gate Markdown export", async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal("navigator", { clipboard: { writeText } });
  const result = makeResult();
  expect(await shareBrief({ ...result, verified: false })).toBe("failed");
  expect(writeText).not.toHaveBeenCalled();
  expect(await shareBrief(result)).toBe("copied");
  expect(writeText).toHaveBeenCalledWith(result.export_markdown);
});

it("strips share_path (and trace) from the JSON export", () => {
  const owned: OwnedBriefResult = { ...makeResult(), share_path: `/s/${TOKEN}` };
  expect(buildExportJson(owned)).not.toHaveProperty("share_path");
  expect(serializeExportJson(owned)).not.toContain(TOKEN);
});

// --- Saved: guest storage and migration (R10) ----------------------------------------

it("validates guest entries, drops bad IDs and caps at 50", () => {
  localStorage.setItem(GUEST_SAVED_KEY, JSON.stringify([
    entry("ok", "2026-12-01T00:00:00Z"),
    { ...entry("bad", "x"), article_id: "a\u0000b" },
    { ...entry("long", "x"), article_id: "x".repeat(101) },
    { article_id: "missing-fields" },
    entry("ok", "dup"),
  ]));
  expect(readGuestSaved().map((item) => item.article_id)).toEqual(["ok"]);
  writeGuestSaved(Array.from({ length: 60 }, (_, index) => entry(`a${index}`, "2026-12-01T00:00:00Z")));
  expect(readGuestSaved()).toHaveLength(50);
  writeGuestSaved([]);
  expect(localStorage.getItem(GUEST_SAVED_KEY)).toBeNull();
});

function stubSaveResponses(statuses: Record<string, number | "network">) {
  const calls: string[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    const id = decodeURIComponent(url.split("/").pop() ?? "");
    calls.push(id);
    const status = statuses[id] ?? 201;
    if (status === "network") throw new TypeError("Failed to fetch");
    if (status >= 400) {
      return Response.json({ error: { code: status === 409 ? "saved_limit_reached" : "x", message: "m" } }, { status });
    }
    return Response.json({ article_id: id }, { status });
  }));
  return calls;
}

it("migrates oldest first and drops 200/201/404/422 entries", async () => {
  writeGuestSaved([entry("new", "2026-12-03T00:00:00Z"), entry("gone", "2026-12-02T00:00:00Z"),
    entry("bad", "2026-12-01T12:00:00Z"), entry("old", "2026-12-01T00:00:00Z")]);
  const calls = stubSaveResponses({ gone: 404, bad: 422 });
  const outcome = await migrateGuestSaved("fixture-token");
  expect(calls).toEqual(["old", "bad", "gone", "new"]);
  expect(outcome).toMatchObject({ migrated: 2, dropped: 2, remaining: 0, limitReached: false, stoppedOnError: false });
  expect(localStorage.getItem(GUEST_SAVED_KEY)).toBeNull();
});

it("drops the rest on 409 and shows the limit", async () => {
  writeGuestSaved([entry("c", "2026-12-03T00:00:00Z"), entry("b", "2026-12-02T00:00:00Z"), entry("a", "2026-12-01T00:00:00Z")]);
  stubSaveResponses({ b: 409 });
  expect(await migrateGuestSaved("fixture-token")).toMatchObject({ migrated: 1, limitReached: true, remaining: 0 });
  expect(localStorage.getItem(GUEST_SAVED_KEY)).toBeNull();
});

it.each([401, 503, "network"] as const)("stops on %s and keeps the remaining entries", async (failure) => {
  writeGuestSaved([entry("c", "2026-12-03T00:00:00Z"), entry("b", "2026-12-02T00:00:00Z"), entry("a", "2026-12-01T00:00:00Z")]);
  stubSaveResponses({ b: failure });
  expect(await migrateGuestSaved("fixture-token")).toMatchObject({ migrated: 1, stoppedOnError: true, remaining: 2 });
  expect(readGuestSaved().map((item) => item.article_id).sort()).toEqual(["b", "c"]);
});

// --- Share B public view ------------------------------------------------------------

function renderShared() {
  return render(<I18nProvider><SharedBriefView token={TOKEN} /></I18nProvider>);
}

it("renders the shared brief read-only with safe source links and no account actions", async () => {
  const result = makeResult();
  const fetchMock = vi.fn(async () => Response.json(result));
  vi.stubGlobal("fetch", fetchMock);
  renderShared();
  expect(screen.getByTestId("shared-brief-loading").getAttribute("aria-busy")).toBe("true");
  expect(await screen.findByTestId("shared-brief-banner")).toBeTruthy();
  const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
  expect(url).toBe(`/api/share/${TOKEN}`);
  expect(init.credentials).toBe("omit");
  expect(new Headers(init.headers).has("Authorization")).toBe(false);
  expect(screen.getByTestId("export-download-json")).toBeTruthy();
  expect(screen.queryByTestId("export-share-btn")).toBeNull();
  expect(document.querySelector('[data-testid^="source-save-"]')).toBeNull();
  expect(screen.queryByTestId("rail-auth-btn")).toBeNull();
  for (const link of document.querySelectorAll<HTMLAnchorElement>('a[target="_blank"]')) {
    expect(link.rel).toContain("noopener");
    expect(link.rel).toContain("noreferrer");
  }
  expect(document.querySelector('meta[name="robots"]')?.getAttribute("content")).toBe("noindex");
});

it("shows the 404 view for a revoked link", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ error: { code: "not_found", message: "x" } }, { status: 404 })));
  renderShared();
  expect((await screen.findByTestId("shared-brief-404")).textContent).toContain(
    translate("vi", "share.publicNotFoundTitle"));
  expect(screen.getByTestId("shared-brief-home-link").getAttribute("href")).toBe("/");
});

it("offers a retry on 503 and never shows demo content", async () => {
  const fetchMock = vi.fn()
    .mockResolvedValueOnce(Response.json({ error: { code: "storage_unavailable", message: "x" } }, { status: 503 }))
    .mockResolvedValueOnce(Response.json(makeResult()));
  vi.stubGlobal("fetch", fetchMock);
  renderShared();
  await screen.findByTestId("shared-brief-error");
  expect(screen.queryByTestId("split-workbench")).toBeNull();
  fireEvent.click(screen.getByTestId("shared-brief-retry"));
  expect(await screen.findByTestId("shared-brief-banner")).toBeTruthy();
});

it("routes /s/<token> to the shared view and other /s/ paths to the app", async () => {
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    if (url.startsWith("/api/share/")) return Response.json({ error: { code: "not_found", message: "x" } }, { status: 404 });
    if (url === "/api/health") return Response.json(health(false));
    if (url === "/api/corpus/stats") return Response.json(sampleCorpusStats);
    if (url.startsWith("/api/discover")) return Response.json(makeDiscoverResponse("for_you"));
    return Response.json({}, { status: 404 });
  }));
  window.history.replaceState(null, "", `/s/${TOKEN}`);
  const { unmount } = render(<App />);
  expect(await screen.findByTestId("shared-brief-404")).toBeTruthy();
  expect(screen.queryByTestId("left-rail")).toBeNull();
  unmount();
  window.history.replaceState(null, "", "/s/short");
  await renderLocalWorkspace();
  expect(await screen.findByTestId("left-rail")).toBeTruthy();
});

it("renders a public brief with an expired source whose ID is constructor", async () => {
  const result = makeResult();
  const quote = result.items[0].claims[0].evidence[0].quote;
  result.sources[0].article_id = "constructor";
  result.sources[0].source_expired = true;
  result.sources[0].source_sentences = [];
  result.items[0].article_ids = ["constructor"];
  result.items[0].claims[0].evidence[0].article_id = "constructor";
  vi.stubGlobal("fetch", vi.fn(async () => Response.json(result)));
  const { container } = renderShared();
  await screen.findByTestId("shared-brief-banner");
  expect(container.querySelector("blockquote")?.textContent).toContain(quote);
});

it.each(["read", "write"] as const)("keeps a Saved write when the %s finishes first", async (first) => {
  const read = deferResponse();
  const write = deferResponse();
  const card = makeDiscoverCards()[0];
  const saved: SavedArticle = { ...card, score: null, match_tier: null, matched_keywords: [], matched_clusters: [],
    saved_at: "2026-12-21T00:00:00Z", expired: false };
  const fetch = vi.fn((_url: string, init?: RequestInit) => init?.method === "POST" ? write.promise : read.promise);
  vi.stubGlobal("fetch", fetch);
  const { result } = renderHook(() => useSavedArticles({
    signedIn: true, getAccessToken: async () => "fixture", notify: vi.fn(), t: (key) => key,
  }));
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
  act(() => result.current.toggleSave(card));
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
  const finishRead = () => act(async () => { read.resolve(Response.json({ items: [] })); });
  const finishWrite = () => act(async () => { write.resolve(Response.json(saved, { status: 201 })); });
  if (first === "read") {
    await finishRead();
    expect(result.current.savedIds.has(card.article_id)).toBe(true);
    await finishWrite();
  } else {
    await finishWrite();
    await finishRead();
  }
  expect(result.current.savedIds.has(card.article_id)).toBe(true);
  expect(result.current.serverState).toEqual({ kind: "ready", items: [saved] });
});

it.each(["read", "write"] as const)("reconciles a share revoke when the %s finishes first", async (first) => {
  const run = makeResult();
  const oldPath = `/s/${TOKEN}`;
  const newPath = `/s/${"B".repeat(32)}`;
  const summary = { run_id: run.run_id, created_at: run.created_at, status: run.status,
    supported_count: 1, contradicted_count: 0, share_path: oldPath };
  const held = deferResponse();
  const original = { items: [summary], next_cursor: null };
  let lists = 0;
  const fetch = vi.fn(async (url: string) => {
    if (url.startsWith("/api/me/runs?")) return ++lists === 2 ? held.promise : Response.json(original);
    if (url === `/api/me/runs/${run.run_id}`) return Response.json({ ...run, workspace: "user", share_path: newPath });
    return Response.json([]);
  });
  vi.stubGlobal("fetch", fetch);
  const callback = vi.fn();
  const { result } = renderHook(() => useAccountSync({
    signedIn: true, userId: "account", getAccessToken: async () => "fixture",
    onProfilesHydrated: callback, onSourcesHydrated: callback, onSourceServerIdLinked: callback, onNotify: callback,
  }));
  await waitFor(() => expect(result.current.runSharePaths.get(run.run_id)).toBe(oldPath));
  act(() => result.current.refreshRuns());
  await waitFor(() => expect(lists).toBe(2));
  const finishRead = () => act(async () => { held.resolve(Response.json(original)); });
  const finishRevoke = () => act(() => result.current.updateRunSharePath(run.run_id, null));
  if (first === "read") {
    await finishRead();
    finishRevoke();
  } else {
    finishRevoke();
    await finishRead();
  }
  expect(result.current.runSharePaths.get(run.run_id)).toBeNull();
  await act(async () => { await result.current.openServerRun(run.run_id, new AbortController().signal); });
  expect(result.current.runSharePaths.get(run.run_id)).toBe(newPath);
});
