import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import type { AuthModalMode } from "../src/components/AuthModal.tsx";
import { AuthModal } from "../src/components/AuthModal.tsx";
import { SharedBriefView } from "../src/components/SharedBriefView.tsx";
import { I18nProvider, LANG_STORAGE_KEY, translate } from "../src/lib/i18n.ts";
import { LANDING_SAMPLE_BRIEFS, getLandingSampleBrief } from "../src/lib/landingSample.ts";
import { isAllowedLocalStorageKey } from "../src/lib/savedArticles.ts";
import { THEME_STORAGE_KEY } from "../src/lib/theme.ts";
import { health, makeDiscoverResponse, makeResult, sampleCorpusStats } from "./fixtures.ts";

const { createClient } = vi.hoisted(() => ({ createClient: vi.fn() }));
vi.mock("@supabase/supabase-js", () => ({ createClient }));

const TOKEN = "q3V9mJ0xR2b8LwT5nY7cK1aZ4sD6fH0e";

function defer<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function mockSupabaseEnv(url = "https://p10-gate.invalid") {
  vi.stubEnv("VITE_SUPABASE_URL", url);
  vi.stubEnv("VITE_SUPABASE_ANON_KEY", "public-fixture");
}

function installViewportMatchMedia(mobile: boolean, initialDark = false) {
  let dark = initialDark;
  const darkListeners = new Set<(event: MediaQueryListEvent) => void>();

  vi.stubGlobal(
    "matchMedia",
    vi.fn((query: string) => ({
      get matches() {
        if (query === "(prefers-color-scheme: dark)") return dark;
        if (query === "(max-width: 900px)") return mobile;
        if (query === "(max-width: 1023px)") return mobile;
        if (query === "(max-width: 1120px)") return mobile;
        return false;
      },
      media: query,
      onchange: null,
      addEventListener: (_event: string, cb: (event: MediaQueryListEvent) => void) => {
        if (query === "(prefers-color-scheme: dark)") darkListeners.add(cb);
      },
      removeEventListener: (_event: string, cb: (event: MediaQueryListEvent) => void) => {
        darkListeners.delete(cb);
      },
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    })),
  );

  return {
    setDark(next: boolean) {
      dark = next;
      const event = { matches: next, media: "(prefers-color-scheme: dark)" } as MediaQueryListEvent;
      for (const listener of darkListeners) listener(event);
    },
  };
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  document.documentElement.lang = "vi";
  document.documentElement.removeAttribute("data-theme");
  document.documentElement.setAttribute("data-mode", "user");
});

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  createClient.mockReset();
  window.history.replaceState(null, "", "/");
});

describe("P10 Auth Gate & AppSplash", () => {
  it("shows AppSplash while health is loading with no Landing text and no feed fetch", async () => {
    const pendingHealth = defer<Response>();
    const fetchMock = vi.fn((url: string) => {
      if (url === "/api/health") return pendingHealth.promise;
      throw new Error(`Unexpected fetch while loading: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<App />);
    const splash = screen.getByTestId("app-splash");
    expect(within(splash).getByRole("status").textContent).toContain("Đang tải…");
    expect(screen.queryByTestId("landing-page")).toBeNull();
    expect(screen.queryByTestId("app-shell")).toBeNull();
    expect(fetchMock.mock.calls.map(([u]) => u)).toEqual(["/api/health"]);

    await act(async () => {
      pendingHealth.resolve(Response.json({ ...health(false), auth: { enabled: false } }));
    });
    expect(await screen.findByTestId("landing-page")).toBeTruthy();
  });

  it("shows AppSplash while auth session is loading and then shows Landing with zero feed/account fetches for guests", async () => {
    installViewportMatchMedia(false);
    mockSupabaseEnv("https://p10-auth-loading.invalid");
    const pendingSession = defer<{ data: { session: null } }>();
    const getSession = vi.fn(() => pendingSession.promise);
    createClient.mockReturnValue({
      auth: {
        getSession,
        onAuthStateChange: vi.fn().mockReturnValue({ data: { subscription: { unsubscribe: vi.fn() } } }),
      },
    });
    const fetchMock = vi.fn(async (url: string) => {
      if (url === "/api/health") return Response.json({ ...health(false), auth: { enabled: true } });
      throw new Error(`Unexpected guest fetch: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<App />);
    expect(screen.getByTestId("app-splash")).toBeTruthy();
    await waitFor(() => expect(getSession).toHaveBeenCalled());
    // Still splash while getSession is pending
    expect(screen.getByTestId("app-splash")).toBeTruthy();
    expect(screen.queryByTestId("landing-page")).toBeNull();
    expect(screen.queryByTestId("app-shell")).toBeNull();
    expect(fetchMock.mock.calls.map(([u]) => u)).toEqual(["/api/health"]);

    await act(async () => {
      pendingSession.resolve({ data: { session: null } });
    });
    expect(await screen.findByTestId("landing-page")).toBeTruthy();
    expect(screen.getByTestId("landing-nav-signin")).toBeTruthy();
    expect(screen.getByTestId("landing-nav-signup")).toBeTruthy();
    expect(screen.queryByTestId("landing-nav-local")).toBeNull();
    expect(screen.queryByTestId("app-shell")).toBeNull();
    // Strictly no feed or account calls for guests
    expect(fetchMock.mock.calls.map(([u]) => u)).toEqual(["/api/health"]);
  });

  it("shows Local workspace button when auth is disabled, enters workspace on click, and keeps choice RAM-only (D3)", async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url === "/api/health") return Response.json({ ...health(false), auth: { enabled: false } });
      if (url === "/api/corpus/stats") return Response.json(sampleCorpusStats);
      if (url.startsWith("/api/discover")) return Response.json(makeDiscoverResponse("for_you"));
      throw new Error(`Unexpected fetch: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    const { unmount } = render(<App />);
    expect(await screen.findByTestId("landing-page")).toBeTruthy();
    expect(screen.getByTestId("landing-nav-local")).toBeTruthy();
    expect(screen.getByTestId("landing-local-mode-note")).toBeTruthy();
    expect(screen.queryByTestId("landing-nav-signin")).toBeNull();
    expect(fetchMock.mock.calls.map(([u]) => u)).toEqual(["/api/health"]);

    fireEvent.click(screen.getByTestId("landing-nav-local"));
    expect(await screen.findByTestId("discover-grid")).toBeTruthy();
    // Local-mode choice must never write to localStorage
    expect(localStorage.length).toBe(0);

    // Simulating reload (remount) returns to Landing again
    unmount();
    render(<App />);
    expect(await screen.findByTestId("landing-page")).toBeTruthy();
    expect(screen.queryByTestId("app-shell")).toBeNull();
  });

  it("shows Landing on health fetch error and still allows entering Local workspace with its health badge (D4)", async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url === "/api/health") throw new TypeError("Network down");
      if (url === "/api/corpus/stats") return Response.json(sampleCorpusStats);
      if (url.startsWith("/api/discover")) return Response.json(makeDiscoverResponse("for_you"));
      return Response.json({}, { status: 404 });
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<App />);
    expect(await screen.findByTestId("landing-page")).toBeTruthy();
    fireEvent.click(screen.getByTestId("landing-nav-local"));
    expect(await screen.findByTestId("app-shell")).toBeTruthy();
    expect(screen.getByText(translate("vi", "view.serverUnreachable"))).toBeTruthy();
  });

  it("mounts workspace directly for signed-in users, returns to Landing on sign-out with toast, and wipes in-memory BYOK key (D2, D5)", async () => {
    mockSupabaseEnv("https://p10-signedin.invalid");
    type SessionShape = { user: { id: string; email: string }; access_token: string };
    const signedInSession: SessionShape = {
      user: { id: "user_p10", email: "reader@example.com" },
      access_token: "token_p10",
    };
    let currentSession: SessionShape | null = signedInSession;
    let authListener: ((event: string, session: SessionShape | null) => void) | null = null;

    createClient.mockReturnValue({
      auth: {
        getSession: vi.fn(async () => ({ data: { session: currentSession }, error: null })),
        onAuthStateChange: vi.fn((cb: (event: string, session: SessionShape | null) => void) => {
          authListener = cb;
          return { data: { subscription: { unsubscribe: vi.fn() } } };
        }),
        signOut: vi.fn(async () => {
          currentSession = null;
          authListener?.("SIGNED_OUT", null);
          return { error: null };
        }),
      },
    });

    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "/api/health") return Response.json({ ...health(true), auth: { enabled: true } });
        if (url === "/api/corpus/stats") return Response.json(sampleCorpusStats);
        if (url.startsWith("/api/discover")) return Response.json(makeDiscoverResponse("for_you"));
        if (url === "/api/me/profile") return Response.json([]);
        if (url === "/api/me/sources") return Response.json([]);
        if (url.startsWith("/api/me/runs")) return Response.json({ items: [], next_cursor: null });
        if (url === "/api/me/saved") return Response.json({ items: [] });
        if (url.startsWith("/api/dev/")) return Response.json({ series: [] });
        return Response.json({}, { status: 404 });
      }),
    );

    render(<App />);
    // Goes directly to workspace without Landing
    expect(await screen.findByTestId("discover-grid")).toBeTruthy();
    expect(screen.queryByTestId("landing-page")).toBeNull();

    // Enter Dev Studio and store an in-memory BYOK key
    fireEvent.click(screen.getByTestId("dev-studio-btn"));
    fireEvent.click(screen.getByTestId("dev-byok-btn"));
    fireEvent.click(screen.getByTestId("engine-option-byok"));
    fireEvent.change(screen.getByTestId("byok-api-key-input"), {
      target: { value: "fixture-secret-key-p10-ram" },
    });
    fireEvent.click(screen.getByTestId("byok-save-btn"));
    expect(document.documentElement.getAttribute("data-mode")).toBe("dev");

    // Sign out from LeftRail account button
    fireEvent.click(screen.getByTestId("rail-account-btn"));
    fireEvent.click(await screen.findByTestId("auth-signout-btn"));

    // Returned to Landing with sign-out notice visible and data-mode restored to user
    expect(await screen.findByTestId("landing-page")).toBeTruthy();
    expect(screen.queryByTestId("app-shell")).toBeNull();
    await waitFor(() => {
      expect(document.documentElement.getAttribute("data-mode")).toBe("user");
      expect(screen.getByTestId("toast-host").textContent).toContain(translate("vi", "auth.signOutOk"));
    });

    // Simulate signing back in: workspace starts on Discover (not Dev Studio) and BYOK key is gone
    await act(async () => {
      currentSession = signedInSession;
      authListener?.("SIGNED_IN", signedInSession);
    });
    expect(await screen.findByTestId("discover-grid")).toBeTruthy();
    expect(screen.getByTestId("topbar-title").textContent).toBe(translate("vi", "view.discover"));

    fireEvent.click(screen.getByTestId("dev-studio-btn"));
    fireEvent.click(screen.getByTestId("dev-byok-btn"));
    fireEvent.click(screen.getByTestId("engine-option-byok"));
    expect(screen.getByTestId<HTMLInputElement>("byok-api-key-input").value).toBe("");
  });

  it("syncs theme and language directly on the Landing page and preserves localStorage allow-list (D6, D7)", async () => {
    installViewportMatchMedia(false, false);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "/api/health") return Response.json({ ...health(false), auth: { enabled: false } });
        throw new Error(`Unexpected fetch: ${url}`);
      }),
    );

    render(<App />);
    expect(await screen.findByTestId("landing-page")).toBeTruthy();
    expect(document.documentElement.getAttribute("data-theme")).toBe("light");

    fireEvent.click(screen.getByTestId("theme-btn-dark"));
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe("dark");

    fireEvent.click(screen.getByTestId("lang-btn-en"));
    expect(document.documentElement.lang).toBe("en");
    expect(localStorage.getItem(LANG_STORAGE_KEY)).toBe("en");
    expect(screen.getByTestId("landing-demo-badge").textContent).toContain("Illustrative sample");

    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i)!;
      expect(isAllowedLocalStorageKey(key)).toBe(true);
    }
  });

  it("manages mobile disclosure menu open/Escape close with focus return and single switcher instances", async () => {
    installViewportMatchMedia(true, false);
    mockSupabaseEnv("https://p10-mobile.invalid");
    createClient.mockReturnValue({
      auth: {
        getSession: vi.fn().mockResolvedValue({ data: { session: null } }),
        onAuthStateChange: vi.fn().mockReturnValue({ data: { subscription: { unsubscribe: vi.fn() } } }),
      },
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "/api/health") return Response.json({ ...health(false), auth: { enabled: true } });
        throw new Error(`Unexpected fetch: ${url}`);
      }),
    );

    render(<App />);
    expect(await screen.findByTestId("landing-page")).toBeTruthy();
    const menuBtn = screen.getByTestId("landing-mobile-menu-btn");
    expect(menuBtn.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByTestId("landing-mobile-panel")).toBeNull();
    expect(screen.queryByTestId("lang-switcher")).toBeNull();

    fireEvent.click(menuBtn);
    expect(menuBtn.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByTestId("landing-mobile-panel")).toBeTruthy();
    expect(screen.getAllByTestId("lang-switcher")).toHaveLength(1);
    expect(screen.getAllByTestId("theme-switcher")).toHaveLength(1);
    expect(document.activeElement).toBe(screen.getByTestId("landing-nav-overview"));

    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByTestId("landing-mobile-panel")).toBeNull();
    expect(menuBtn.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(menuBtn);
  });

  it("opens AuthModal in signin or signup mode from Landing navbar and restores focus on Escape", async () => {
    installViewportMatchMedia(false, false);
    mockSupabaseEnv("https://p10-modal-focus.invalid");
    createClient.mockReturnValue({
      auth: {
        getSession: vi.fn().mockResolvedValue({ data: { session: null } }),
        onAuthStateChange: vi.fn().mockReturnValue({ data: { subscription: { unsubscribe: vi.fn() } } }),
      },
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "/api/health") return Response.json({ ...health(false), auth: { enabled: true } });
        throw new Error(`Unexpected fetch: ${url}`);
      }),
    );

    render(<App />);
    const signInBtn = await screen.findByTestId("landing-nav-signin");
    fireEvent.click(signInBtn);
    expect(screen.getByTestId("auth-modal")).toBeTruthy();
    expect(screen.getByRole("heading", { level: 2, name: translate("vi", "auth.modalTitleSignedOut") })).toBeTruthy();

    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => expect(screen.queryByTestId("auth-modal")).toBeNull());
    expect(document.activeElement).toBe(signInBtn);

    const signUpBtn = screen.getByTestId("landing-nav-signup");
    fireEvent.click(signUpBtn);
    expect(screen.getByRole("heading", { level: 2, name: translate("vi", "auth.modalTitleSignUp") })).toBeTruthy();

    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => expect(screen.queryByTestId("auth-modal")).toBeNull());
    expect(document.activeElement).toBe(signUpBtn);
  });
});

describe("P10 AuthModal signin/signup modes (D8)", () => {
  it.each(["vi", "en"] as const)(
    "renders distinct signin vs signup copy in %s, toggles mode, and keeps all providers",
    (lang) => {
      localStorage.setItem(LANG_STORAGE_KEY, lang);
      const onSendMagicLink = vi.fn().mockResolvedValue({ ok: true });
      const onSignInWithOAuth = vi.fn().mockResolvedValue({ ok: true });

      function Harness({ initialMode }: { initialMode: AuthModalMode }) {
        return (
          <I18nProvider>
            <AuthModal
              open
              mode={initialMode}
              user={null}
              onSendMagicLink={onSendMagicLink}
              onSignInWithOAuth={onSignInWithOAuth}
              onClearOAuthError={vi.fn()}
              onSignOut={vi.fn()}
              onClose={vi.fn()}
              returnFocusRef={{ current: null }}
            />
          </I18nProvider>
        );
      }

      render(<Harness initialMode="signin" />);
      const signInTitle = screen.getByRole("heading", { level: 2 }).textContent;
      const signInSubmit = screen.getByTestId("auth-submit-btn").textContent;
      expect(signInTitle).toBe(translate(lang, "auth.modalTitleSignedOut"));
      expect(screen.getByText(translate(lang, "auth.modalDescSignedOut"))).toBeTruthy();
      expect(signInSubmit).toContain(translate(lang, "auth.sendLink"));
      expect(screen.getByTestId("auth-oauth-google")).toBeTruthy();
      expect(screen.getByTestId("auth-oauth-azure")).toBeTruthy();
      expect(screen.getByTestId("auth-email-input")).toBeTruthy();

      fireEvent.click(screen.getByTestId("auth-mode-toggle"));
      const signUpTitle = screen.getByRole("heading", { level: 2 }).textContent;
      const signUpSubmit = screen.getByTestId("auth-submit-btn").textContent;
      expect(signUpTitle).toBe(translate(lang, "auth.modalTitleSignUp"));
      expect(signUpTitle).not.toBe(signInTitle);
      expect(screen.getByText(translate(lang, "auth.modalDescSignUp"))).toBeTruthy();
      expect(signUpSubmit).toContain(translate(lang, "auth.sendSignUpLink"));
      expect(signUpSubmit).not.toBe(signInSubmit);
      expect(screen.getByTestId("auth-oauth-google")).toBeTruthy();
      expect(screen.getByTestId("auth-oauth-azure")).toBeTruthy();
      expect(screen.getByTestId("auth-email-input")).toBeTruthy();

      // Toggle back to signin
      fireEvent.click(screen.getByTestId("auth-mode-toggle"));
      expect(screen.getByRole("heading", { level: 2 }).textContent).toBe(signInTitle);
    },
  );
});

describe("P10 landingSample 0-based evidence invariant (D9)", () => {
  it.each(["vi", "en"] as const)(
    "enforces exact 0-based source_sentences and example.com placeholder URLs in %s",
    (lang) => {
      const sample = getLandingSampleBrief(lang);
      expect(sample).toBe(LANDING_SAMPLE_BRIEFS[lang]);
      expect(sample.verified).toBe(true);
      expect(sample.sources.length).toBeGreaterThanOrEqual(2);
      expect(sample.items.length).toBeGreaterThanOrEqual(2);

      const sourceMap = new Map(sample.sources.map((src) => [src.article_id, src]));
      for (const src of sample.sources) {
        const parsed = new URL(src.url);
        expect(parsed.protocol).toBe("https:");
        expect(parsed.hostname).toBe("example.com");
        expect(src.source_sentences.length).toBeGreaterThan(0);
        src.source_sentences.forEach((sentence, index) => {
          expect(sentence.sentence_id).toBe(index);
          expect(sentence.text.trim().length).toBeGreaterThan(0);
        });
      }

      let checkedEvidence = 0;
      for (const item of sample.items) {
        expect(new URL(item.url).hostname).toBe("example.com");
        for (const claim of [...item.claims, ...item.contradicted_claims]) {
          expect(claim.evidence.length).toBeGreaterThan(0);
          for (const ev of claim.evidence) {
            const source = sourceMap.get(ev.article_id);
            expect(source).toBeDefined();
            const targetSentence = source!.source_sentences[ev.sentence_id];
            expect(targetSentence).toBeDefined();
            expect(ev.quote).toBe(targetSentence.text);
            expect(ev.url).toBe(source!.url);
            expect(new URL(ev.url).hostname).toBe("example.com");
            checkedEvidence += 1;
          }
        }
      }
      expect(checkedEvidence).toBeGreaterThanOrEqual(4);
    },
  );

  it("renders interactive split-view demo on Landing with safe external links and sentence highlighting", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "/api/health") return Response.json({ ...health(false), auth: { enabled: false } });
        throw new Error(`Unexpected fetch: ${url}`);
      }),
    );

    render(<App />);
    expect(await screen.findByTestId("landing-page")).toBeTruthy();
    expect(screen.getByTestId("landing-demo-badge").textContent).toContain("Minh họa");

    const demoFrame = screen.getByTestId("landing-demo-frame");
    for (const link of demoFrame.querySelectorAll<HTMLAnchorElement>('a[target="_blank"]')) {
      expect(link.rel).toContain("noopener");
      expect(link.rel).toContain("noreferrer");
      expect(new URL(link.href).hostname).toBe("example.com");
    }

    fireEvent.click(screen.getByTestId("citation-cl_sample_rag_2-sample_rag_01-4"));
    await waitFor(() => {
      const highlighted = demoFrame.querySelector('[data-source-id="sample_rag_01"][data-sentence-id="4"]');
      expect(highlighted?.getAttribute("data-active")).toBe("true");
    });
  });
});

describe("P10 SharedBriefView CTA (D10)", () => {
  it("renders the plain <a href='/'> CTA in ready state", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json(makeResult())));
    render(
      <I18nProvider>
        <SharedBriefView token={TOKEN} />
      </I18nProvider>,
    );

    await screen.findByTestId("shared-brief-banner");
    const cta = screen.getByTestId("shared-brief-cta");
    expect(cta.textContent).toContain(translate("vi", "share.publicCtaLead"));
    const link = screen.getByTestId<HTMLAnchorElement>("shared-brief-cta-link");
    expect(link.tagName).toBe("A");
    expect(link.getAttribute("href")).toBe("/");
    expect(link.textContent).toContain(translate("vi", "share.publicCtaAction"));
  });

  it("renders the plain <a href='/'> CTA in 404 state", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ error: { code: "not_found", message: "x" } }, { status: 404 })),
    );
    render(
      <I18nProvider>
        <SharedBriefView token={TOKEN} />
      </I18nProvider>,
    );

    await screen.findByTestId("shared-brief-404");
    const cta = screen.getByTestId("shared-brief-cta");
    expect(cta.textContent).toContain(translate("vi", "share.publicCtaLead"));
    const link = screen.getByTestId<HTMLAnchorElement>("shared-brief-cta-link");
    expect(link.tagName).toBe("A");
    expect(link.getAttribute("href")).toBe("/");
  });
});
