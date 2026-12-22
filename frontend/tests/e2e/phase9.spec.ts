import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import type { RunSummary, SavedArticle } from "../../src/api/types.ts";
import { health, makeDiscoverCards, makeResult, sseForResult } from "../fixtures.ts";
import {
  defaultCorpusStats,
  enterLocalWorkspace,
  expectCleanCallback,
  expectContrast,
  expectMobileTargets,
  fixtureAuthCode,
  gotoWorkbench,
  mockDiscover,
  mockHealth,
  openLandingSignIn,
  openMobileRail,
  pkceSession,
  railClick,
  seedPkceVerifier,
  usePageChecks,
} from "./workbench.ts";

const accessToken = "phase9-access-token-fixture";
const authorization = `Bearer ${accessToken}`;
const shareToken = "q3V9mJ0xR2b8LwT5nY7cK1aZ4sD6fH0e";
const result = makeResult();
const card = makeDiscoverCards()[0];

const allowResourceError = usePageChecks(test, [404]);

async function stubClipboard(page: Page) {
  await page.addInitScript(() => {
    const copied: string[] = [];
    Object.defineProperty(window, "__copied", { value: copied });
    Object.defineProperty(navigator, "share", { value: undefined, configurable: true });
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: async (text: string) => { copied.push(text); } },
      configurable: true,
    });
  });
}

const copiedTexts = (page: Page) => page.evaluate(() => (window as unknown as { __copied: string[] }).__copied);

async function mockSignedIn(page: Page, appURL: string, {
  onExchange, rejectExchange = false, hasVerifier = true,
}: { onExchange?: () => void; rejectExchange?: boolean; hasVerifier?: boolean } = {}) {
  if (hasVerifier) await seedPkceVerifier(page);
  const account = { id: "21f800cb-bdfa-4a74-a4fa-c0de07653b43", email: "p9@example.invalid", accessToken };
  await page.route("https://wave2.invalid/**", (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const headers = {
      "access-control-allow-origin": appURL,
      "access-control-allow-headers": "authorization, apikey, content-type, x-client-info, x-supabase-api-version",
      "access-control-allow-methods": "GET, POST, OPTIONS",
    };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    if (url.pathname === "/auth/v1/token") {
      expect(url.searchParams.get("grant_type")).toBe("pkce");
      expect(Boolean(request.postDataJSON()?.code_verifier)).toBe(true);
      onExchange?.();
      if (rejectExchange) {
        return route.fulfill({ status: 400, json: { error_code: "bad_code_verifier", msg: "Fixture rejection" }, headers });
      }
      return route.fulfill({ json: pkceSession(account, "phase9-refresh-fixture"), headers });
    }
    if (url.pathname === "/auth/v1/user") {
      return route.fulfill({ json: { id: account.id, email: account.email }, headers });
    }
    return route.fulfill({ status: 404, json: {}, headers });
  });
  await page.route("**/api/health", (route) => route.fulfill({ json: { ...health(false), auth: { enabled: true } } }));
  await page.route("**/api/corpus/stats", (route) => route.fulfill({ json: defaultCorpusStats }));
  await page.route("**/api/me/profile", (route) => route.fulfill({ json: [] }));
  await page.route("**/api/me/sources", (route) => route.fulfill({ json: [] }));
  await mockDiscover(page);
}

function magicLink() {
  return `/?code=${fixtureAuthCode}`;
}

for (const provider of ["google", "azure"]) {
  test(`${provider} PKCE callback keeps browser history free of credential parameters`, async ({ page, baseURL }) => {
    let exchanges = 0;
    await mockSignedIn(page, baseURL!, { onExchange: () => { exchanges++; } });
    await page.route("**/api/me/saved", (route) => route.fulfill({ json: { items: [] } }));
    await page.route("**/api/me/runs?*", (route) => route.fulfill({ json: { items: [], next_cursor: null } }));
    await page.route("https://wave2.invalid/auth/v1/authorize?*", async (route) => {
      const url = new URL(route.request().url());
      expect(url.searchParams.get("provider")).toBe(provider);
      expect(url.searchParams.get("code_challenge_method")?.toLowerCase()).toBe("s256");
      const callback = new URL(url.searchParams.get("redirect_to") ?? "");
      callback.searchParams.set("code", "fixture-oauth-code");
      callback.searchParams.set("keep", "1");
      callback.hash = "section";
      await route.fulfill({ status: 302, headers: { location: callback.href } });
    });
    await page.goto("/?before=1");
    await openLandingSignIn(page);
    await page.getByTestId(`auth-oauth-${provider}`).click();
    await page.waitForURL((url) => url.searchParams.has("keep"));
    await expectCleanCallback(page);
    await openMobileRail(page);
    await expect(page.getByTestId("rail-account-btn")).toBeVisible();
    await expect(page.getByTestId("auth-error")).toHaveCount(0);
    expect(new URL(page.url()).hash).toBe("#section");
    expect(await page.evaluate(() => Object.keys(localStorage).filter((key) => key.endsWith("-code-verifier")))).toEqual([]);
    await page.goBack();
    await expectCleanCallback(page);
    expect(new URL(page.url()).searchParams.has("before")).toBe(true);
    await page.goForward();
    await expectCleanCallback(page);
    expect(new URL(page.url()).searchParams.has("keep")).toBe(true);
    expect(exchanges).toBe(1);
  });
}

test("provider denial keeps its localized dialog and scrubs only auth parameters", async ({ page, baseURL }) => {
  await mockSignedIn(page, baseURL!, { onExchange: () => { throw new Error("Unexpected token exchange"); } });
  const [healthRequest] = await Promise.all([
    page.waitForRequest("**/api/health"),
    page.goto("/?keep=1&error=access_denied&error_description=fixture-description#tab=one"),
  ]);
  await expect(page.locator('head meta[name="referrer"]')).toHaveAttribute("content", "no-referrer");
  expect(await healthRequest.headerValue("referer") === null).toBe(true);
  await expect(page.getByRole("alert")).toHaveText("Bạn đã hủy đăng nhập.");
  await expectCleanCallback(page);
  await expect(page).toHaveURL(/\/\?keep=1#tab=one$/);
});

for (const hasVerifier of [true, false]) {
  test(`PKCE ${hasVerifier ? "rejection" : "without a verifier"} opens one retryable sign-in alert`, async ({ page, baseURL }) => {
    let exchanges = 0;
    if (hasVerifier) allowResourceError(page, 400, "https://wave2.invalid/auth/v1/token?grant_type=pkce");
    await mockSignedIn(page, baseURL!, { onExchange: () => { exchanges++; }, rejectExchange: true, hasVerifier });
    if (!hasVerifier) await page.addInitScript(() => localStorage.setItem("veribrief-lang", "en"));

    await page.goto(`${magicLink()}&keep=1#tab=one`);
    const dialog = page.getByTestId("auth-modal");
    await expect(dialog).toBeVisible();
    await expect(page.getByRole("alert")).toContainText(hasVerifier
      ? "Không thể hoàn tất đăng nhập. Vui lòng thử lại."
      : "open it in the same browser that requested it");
    await expect(dialog.getByTestId("auth-oauth-google")).toBeEnabled();
    await expect(dialog.getByTestId("auth-oauth-azure")).toBeEnabled();
    await expect(dialog.getByTestId("auth-submit-btn")).toBeEnabled();
    await expectCleanCallback(page);
    await expect(page).toHaveURL(/\/\?keep=1#tab=one$/);
    expect(exchanges).toBe(hasVerifier ? 1 : 0);

    await dialog.getByTestId("auth-close-btn").click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole("alert")).toHaveCount(0);
  });
}

test("source validation follows the selected UI language", async ({ page }) => {
  await mockHealth(page);
  await page.goto("/");
  await enterLocalWorkspace(page);
  await railClick(page, "rail-nav-sources");
  await page.getByTestId("custom-source-url-input").fill("malformed-url");
  await page.getByTestId("add-source-submit-btn").click();
  const error = page.getByTestId("custom-source-error");
  await expect(error).toHaveText("URL phải là địa chỉ http:// hoặc https:// hợp lệ.");
  await openMobileRail(page);
  await page.getByTestId("lang-btn-en").click();
  await expect(error).toHaveText("Enter a valid http:// or https:// URL.");
});

for (const path of ["/", `/s/${shareToken}`]) {
  test(`scrubs callback parameters at ${path === "/" ? "the auth-disabled app" : "a shared brief"}`, async ({ page }) => {
    await mockHealth(page);
    await page.route(`**/api/share/${shareToken}`, (route) => route.fulfill({ json: result }));
    await page.route("https://wave2.invalid/**", () => { throw new Error("Unexpected auth request"); });
    await page.goto(`${path}?keep=1&code=fixture-unused#tab=one&access_token=fixture&refresh_token=fixture&provider_token=fixture`);
    await expectCleanCallback(page);
    expect(new URL(page.url()).pathname).toBe(path);
    expect(new URL(page.url()).search).toBe("?keep=1");
    expect(new URL(page.url()).hash).toBe("#tab=one");
    if (path === "/") {
      await enterLocalWorkspace(page);
    } else {
      await expect(page.getByTestId("shared-brand-link")).toHaveAccessibleName("Về trang chủ VeriBrief");
      await expect(page.getByTestId("left-rail")).toHaveCount(0);
    }
  });
}

for (const theme of ["light", "dark"] as const) {
  test.describe(theme, () => {
    test("guest saves an article, sees it in Xem sau with the sign-in banner, and only the guest key is stored", async ({ page }) => {
      await mockHealth(page);
      await gotoWorkbench(page, theme);
      const save = page.getByTestId(`discover-save-${card.article_id}`);
      await expect(save).toHaveAttribute("aria-pressed", "false");
      await save.click();
      await expect(save).toHaveAttribute("aria-pressed", "true");
      expect(await page.evaluate(() => Object.keys(localStorage).sort())).toEqual(["veribrief-guest-saved"]);
      const stored = await page.evaluate(() => JSON.parse(localStorage.getItem("veribrief-guest-saved") ?? "[]"));
      expect(Object.keys(stored[0]).sort()).toEqual(["article_id", "saved_at", "source", "title", "url"]);

      await railClick(page, "rail-nav-saved");
      await expect(page.getByTestId("topbar-title")).toHaveText("Xem sau");
      await expect(page.getByTestId("saved-guest-banner")).toContainText("Đăng nhập để đồng bộ Xem sau");
      const savedCard = page.getByTestId(`saved-guest-card-${card.article_id}`);
      await expect(savedCard).toContainText(card.title);
      if (page.viewportSize()!.width <= 390) await expectMobileTargets(page.getByTestId("saved-view"));

      await page.reload();
      await enterLocalWorkspace(page);
      await railClick(page, "rail-nav-saved");
      await page.getByTestId(`saved-remove-${card.article_id}`).click();
      await expect(page.getByTestId("saved-empty")).toBeVisible();
      expect(await page.evaluate(() => Object.keys(localStorage))).toEqual([]);
    });

    test("language switch updates labels and <html lang> and persists across reload", async ({ page }) => {
      await mockHealth(page);
      await gotoWorkbench(page, theme);
      await openMobileRail(page);
      await page.getByTestId("lang-btn-en").click();
      await expect(page.locator("html")).toHaveAttribute("lang", "en");
      await expect(page.getByTestId("lang-btn-en")).toHaveAttribute("aria-checked", "true");
      await expect(page.getByTestId("rail-nav-saved")).toContainText("Saved");
      await expect(page.getByText(card.title).first()).toBeVisible();
      if (page.viewportSize()!.width <= 390) await expectMobileTargets(page.getByTestId("lang-switcher"));
      await page.reload();
      await enterLocalWorkspace(page);
      await expect(page.locator("html")).toHaveAttribute("lang", "en");
      await expect(page.getByTestId("topbar-title")).toHaveText("Discover");
      expect(await page.evaluate(() => localStorage.getItem("veribrief-lang"))).toBe("en");
    });

    test("public /s/<token> renders read-only without account or BYOK controls", async ({ page }) => {
      await page.route(`**/api/share/${shareToken}`, (route) => route.fulfill({ json: result }));
      await page.emulateMedia({ colorScheme: theme });
      await page.goto(`/s/${shareToken}`);
      const language = page.getByTestId("shared-lang-toggle");
      const size = await language.boundingBox();
      expect(size?.height).toBeGreaterThanOrEqual(44);
      expect(size?.width).toBeGreaterThanOrEqual(44);
      await expectContrast(language, null, true);
      await expect(page.getByTestId("shared-brief-banner")).toContainText("Bản tin được chia sẻ · chỉ đọc");
      await expect(page.getByTestId("split-workbench")).toBeVisible();
      await expect(page.getByTestId("export-download-json")).toBeVisible();
      for (const hidden of ["export-share-btn", "left-rail", "rail-auth-btn", "dev-studio-btn"]) {
        await expect(page.getByTestId(hidden)).toHaveCount(0);
      }
      await expect(page.locator('[data-testid^="source-save-"]')).toHaveCount(0);
      const rels = await page.locator('a[target="_blank"]').evaluateAll((links) =>
        links.map((link) => link.getAttribute("rel")));
      expect(rels.every((rel) => rel?.includes("noopener") && rel.includes("noreferrer"))).toBe(true);
      await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "noindex");
      const home = page.getByTestId("shared-home-btn");
      await expect(home).toHaveAccessibleName("Về trang chủ VeriBrief");
      await language.click();
      await expect(home).toHaveAccessibleName("Back to VeriBrief");
    });
  });
}

test("unknown share token shows the 404 view with a link home", async ({ page }) => {
  await page.route("**/api/share/*", (route) => route.fulfill({
    status: 404,
    headers: { "cache-control": "no-store", "x-robots-tag": "noindex" },
    json: { error: { code: "not_found", message: "Liên kết chia sẻ không tồn tại hoặc đã bị thu hồi." } },
  }));
  await page.goto("/s/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA");
  await expect(page.getByTestId("shared-brief-404")).toContainText("Liên kết không tồn tại hoặc đã bị thu hồi");
  await expect(page.getByTestId("shared-brief-home-link")).toHaveAttribute("href", "/");
});

test("share A falls back to the clipboard with the article URL", async ({ page }) => {
  await stubClipboard(page);
  await mockHealth(page);
  await gotoWorkbench(page, "light");
  await page.getByTestId(`discover-share-${card.article_id}`).click();
  await expect(page.getByTestId("toast-host")).toContainText("Đã sao chép liên kết bài viết.");
  expect(await copiedTexts(page)).toEqual([`${card.title}\n${card.url}`]);
});

test("search hits and web sources in the brief offer Save and Share; pasted sources do not", async ({ page }) => {
  await mockHealth(page);
  await page.route("**/api/briefs/stream", (route) =>
    route.fulfill({ contentType: "text/event-stream", body: sseForResult(result) }));
  await gotoWorkbench(page, "light");
  await page.keyboard.press("Control+k");
  await page.getByTestId("search-query-input").fill("rag");
  await page.getByTestId("search-submit-btn").click();
  const firstHit = page.locator('[data-testid^="search-hit-"]').first();
  await expect(firstHit.locator('[data-testid^="search-save-"]')).toBeVisible();
  await expect(firstHit.locator('[data-testid^="search-share-"]')).toBeVisible();
  await page.keyboard.press("Escape");

  await page.getByTestId(`discover-verify-${card.article_id}`).click();
  await expect(page.getByTestId("split-workbench")).toBeVisible();
  const mobilePane = page.getByTestId("mobile-pane-source");
  if (await mobilePane.isVisible()) await mobilePane.click();
  await page.getByTestId("source-tab-a_web").click();
  await expect(page.getByTestId("source-save-a_web")).toBeVisible();
  await page.getByTestId("source-save-a_web").click();
  await expect(page.getByTestId("source-save-a_web")).toHaveAttribute("aria-pressed", "true");
  await page.getByTestId("source-tab-a_paste").click();
  await expect(page.getByTestId("source-pane-actions")).toHaveCount(0);
});

test("signed-in save uses /api/me/saved and the Saved view lists server items", async ({ page, baseURL }) => {
  await mockSignedIn(page, baseURL!);
  await page.route("**/api/me/runs?*", (route) => route.fulfill({ json: { items: [], next_cursor: null } }));
  let saved: SavedArticle[] = [];
  const writes: string[] = [];
  await page.route("**/api/me/saved**", (route) => {
    const request = route.request();
    expect(request.headers().authorization).toBe(authorization);
    if (request.method() === "GET") return route.fulfill({ json: { items: saved } });
    writes.push(`${request.method()} ${new URL(request.url()).pathname}`);
    if (request.method() === "POST") {
      const item: SavedArticle = { ...card, score: null, match_tier: null, matched_keywords: [], matched_clusters: [],
        saved_at: "2026-12-21T03:00:00Z", expired: false };
      saved = [item];
      return route.fulfill({ status: 201, json: item });
    }
    saved = [];
    return route.fulfill({ status: 204 });
  });
  await page.goto(magicLink());
  const save = page.getByTestId(`discover-save-${card.article_id}`);
  await save.click();
  await expect(save).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => saved.length).toBe(1);
  saved = saved.map((article) => ({ ...article, expired: true }));
  await page.reload();
  await railClick(page, "rail-nav-saved");
  await expect(page.getByTestId("saved-guest-banner")).toHaveCount(0);
  await expect(page.getByTestId(`saved-expired-${card.article_id}`)).toContainText("Đã hết hạn trong kho");
  await page.getByTestId(`discover-save-${card.article_id}`).click();
  await expect.poll(() => writes).toEqual([
    `POST /api/me/saved/${card.article_id}`, `DELETE /api/me/saved/${card.article_id}`,
  ]);
  expect(await page.evaluate(() => Object.keys(localStorage).filter((key) => !/^sb-[a-z0-9-]+-auth-token(-code-verifier)?$/.test(key))))
    .toEqual([]);
});

test("share B: create with warning, copy and revoke a link from history; state survives reload", async ({ page, baseURL }) => {
  await stubClipboard(page);
  await mockSignedIn(page, baseURL!);
  await page.route("**/api/me/saved", (route) => route.fulfill({ json: { items: [] } }));
  let sharePath: string | null = null;
  let rejectRevoke = false;
  const run: () => RunSummary = () => ({
    run_id: result.run_id, created_at: result.created_at, status: "completed",
    supported_count: 2, contradicted_count: 1, share_path: sharePath,
  });
  await page.route("**/api/me/runs?*", (route) => route.fulfill({ json: { items: [run()], next_cursor: null } }));
  await page.route(`**/api/me/runs/${result.run_id}`, (route) =>
    route.fulfill({ json: { ...result, workspace: "user", share_path: sharePath } }));
  await page.route(`**/api/me/runs/${result.run_id}/share`, (route) => {
    expect(route.request().headers().authorization).toBe(authorization);
    if (route.request().method() === "POST") {
      sharePath = `/s/${shareToken}`;
      return route.fulfill({ status: 201, json: { token: shareToken, path: sharePath, created_at: "2026-12-21T03:15:09Z" } });
    }
    if (rejectRevoke) return route.fulfill({ status: 404, json: { error: { code: "not_found", message: "Missing" } } });
    sharePath = null;
    return route.fulfill({ status: 204 });
  });
  await page.goto(magicLink());
  await railClick(page, "rail-nav-profile");
  await page.getByTestId("profile-tab-history").click();
  const create = page.getByTestId(`share-create-${result.run_id}`);
  const createSize = await create.boundingBox();
  expect(createSize?.height).toBeGreaterThanOrEqual(44);
  expect(createSize?.width).toBeGreaterThanOrEqual(44);
  await expectContrast(create, null, true);
  await create.click();
  const dialog = page.getByTestId(`share-confirm-dialog-${result.run_id}`);
  await expect(dialog).toContainText("kể cả văn bản bạn dán hoặc tải lên");
  await page.getByTestId(`share-confirm-proceed-${result.run_id}`).click();
  const url = page.getByTestId(`share-url-${result.run_id}`);
  await expect(url).toHaveText(`${baseURL}/s/${shareToken}`);
  const copy = page.getByTestId(`share-copy-${result.run_id}`);
  await expect(copy).toBeFocused();
  await copy.click();
  expect(await copiedTexts(page)).toEqual([`${baseURL}/s/${shareToken}`]);
  await expectMobileTargets(page.getByTestId(`share-panel-${result.run_id}`));
  await expectContrast(copy, null, true);

  await page.reload();
  await railClick(page, "rail-nav-profile");
  await page.getByTestId("profile-tab-history").click();
  await expect(page.getByTestId(`share-url-${result.run_id}`)).toBeVisible();
  const revoke = page.getByTestId(`share-revoke-${result.run_id}`);
  rejectRevoke = true;
  await revoke.click();
  await expect(revoke).toBeEnabled();
  await expect(revoke).toBeFocused();
  rejectRevoke = false;
  await revoke.click();
  await expect(create).toBeFocused();
  expect(sharePath).toBeNull();

  // The same controls appear in ArticleDetailView for the owned run opened from history.
  await page.getByTestId(`server-history-restore-${result.run_id}`).click();
  const detailControls = page.getByTestId("detail-share-controls");
  await detailControls.getByTestId(`share-create-${result.run_id}`).click();
  // The page reloaded above, so the in-memory warning acknowledgement is gone.
  await page.getByTestId(`share-confirm-proceed-${result.run_id}`).click();
  await expect(detailControls.getByTestId(`share-url-${result.run_id}`)).toHaveText(`${baseURL}/s/${shareToken}`);
  await detailControls.getByTestId(`share-revoke-${result.run_id}`).click();
  await expect(detailControls.getByTestId(`share-create-${result.run_id}`)).toBeFocused();

  sharePath = `/s/${"B".repeat(32)}`;
  await railClick(page, "rail-nav-profile");
  await page.getByTestId("profile-tab-history").click();
  await page.getByTestId("history-refresh-btn").click();
  await expect(url).toHaveText(`${baseURL}${sharePath}`);

  sharePath = `/s/${"C".repeat(32)}`;
  await page.getByTestId(`server-history-restore-${result.run_id}`).click();
  await expect(detailControls.getByTestId(`share-url-${result.run_id}`)).toHaveText(`${baseURL}${sharePath}`);
  await railClick(page, "rail-nav-profile");
  await page.getByTestId("profile-tab-history").click();
  await expect(url).toHaveText(`${baseURL}${sharePath}`);
});

test("collapsed desktop rail toggles VI and EN with one button", async ({ page }) => {
  test.skip(page.viewportSize()!.width <= 900, "the rail does not collapse on mobile");
  await mockHealth(page);
  await gotoWorkbench(page, "light");
  await page.getByTestId("rail-collapse-btn").click();
  await expect(page.getByTestId("lang-switcher")).toBeHidden();
  await page.getByTestId("lang-collapsed-btn").click();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.getByTestId("lang-collapsed-btn")).toContainText("EN");
});
