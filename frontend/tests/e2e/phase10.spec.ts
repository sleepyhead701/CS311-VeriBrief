import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { getLandingSampleBrief } from "../../src/lib/landingSample.ts";
import { health, makeResult } from "../fixtures.ts";
import {
  defaultCorpusStats,
  enterLocalWorkspace,
  expectActiveSentence,
  expectCleanCallback,
  expectContrast,
  expectMobileTargets,
  mockDiscover,
  mockHealth,
  openLandingMenu,
  openLandingSignIn,
  pkceSession,
  railClick,
  sourceSentence,
  usePageChecks,
} from "./workbench.ts";

const shareToken = "q3V9mJ0xR2b8LwT5nY7cK1aZ4sD6fH0e";
const missingToken = "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
const landingLinks = [
  ["features", "Tính năng"],
  ["verification", "Quy trình xác thực"],
  ["sources", "Nguồn tin"],
  ["overview", "Tổng quan"],
] as const;

const allowResourceError = usePageChecks(test);

function mockEnabledHealth(page: Page) {
  return page.route("**/api/health", (route) =>
    route.fulfill({ json: { ...health(false), auth: { enabled: true } } }));
}

for (const theme of ["light", "dark"] as const) {
  test(`guest Landing navigation, preferences and evidence in ${theme}`, async ({ page }) => {
    const workspaceRequests: string[] = [];
    page.on("request", (request) => {
      const path = new URL(request.url()).pathname;
      if (/^\/api\/(discover|me|briefs)(?:\/|$)/.test(path)) workspaceRequests.push(path);
    });
    await mockEnabledHealth(page);
    await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
    await page.goto("/");
    const landing = page.getByTestId("landing-page");
    const navbar = page.getByTestId("landing-navbar");
    const menu = page.getByTestId("landing-mobile-menu-btn");
    const html = page.locator("html");

    await expect(landing.getByRole("heading", { level: 1 })).toHaveCount(1);
    await expect(navbar.getByTestId("landing-brand")).toContainText("VeriBrief");
    await expect(navbar.getByTestId("landing-nav-signup")).toHaveText("Đăng ký");
    const skip = landing.getByRole("link", { name: "Chuyển đến nội dung chính" });
    await page.keyboard.press("Tab");
    await expect(skip).toBeFocused();
    expect((await skip.boundingBox())?.height).toBeGreaterThanOrEqual(44);
    await expectContrast(skip);
    await openLandingMenu(page);
    await expect(navbar.getByTestId("landing-nav-signin")).toHaveText("Đăng nhập");
    await expectMobileTargets(navbar);
    await expectMobileTargets(page.getByTestId("landing-section-overview"));

    if (await menu.isVisible()) {
      await expect(menu).toHaveAttribute("aria-expanded", "true");
      await expect(navbar.getByTestId("landing-nav-overview")).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(page.getByTestId("landing-mobile-panel")).toHaveCount(0);
      await expect(menu).toHaveAttribute("aria-expanded", "false");
      await expect(menu).toBeFocused();
    }

    for (const [id, label] of landingLinks) {
      await openLandingMenu(page);
      const link = navbar.getByRole("link", { name: label, exact: true });
      await expect(link).toHaveAttribute("href", `#${id}`);
      await link.click();
      await expect(page).toHaveURL(new RegExp(`#${id}$`));
      await expect(page.locator(`#${id}`).getByRole("heading").first()).toBeInViewport();
    }

    await expect(html).toHaveAttribute("data-theme", theme);
    await openLandingMenu(page);
    const manualTheme = theme === "light" ? "dark" : "light";
    await navbar.getByTestId(`theme-btn-${manualTheme}`).click();
    await expect(html).toHaveAttribute("data-theme", manualTheme);
    await navbar.getByTestId("lang-btn-en").click();
    await expect(navbar.getByTestId("landing-nav-signup")).toHaveText("Sign up");
    await expect(html).toHaveAttribute("lang", "en");
    await page.reload();
    await expect(html).toHaveAttribute("lang", "en");
    await expect(html).toHaveAttribute("data-theme", manualTheme);
    await expect(navbar.getByTestId("landing-nav-signup")).toHaveText("Sign up");
    await openLandingMenu(page);
    await expect(navbar.getByTestId("lang-btn-en")).toHaveAttribute("aria-checked", "true");
    await navbar.getByTestId("theme-btn-system").click();
    await expect(html).toHaveAttribute("data-theme", theme);
    await navbar.getByTestId("lang-btn-vi").click();
    await expect(html).toHaveAttribute("lang", "vi");
    await page.reload();
    await expect(navbar.getByTestId("landing-nav-signup")).toHaveText("Đăng ký");
    await expect(html).toHaveAttribute("lang", "vi");

    await page.getByTestId("landing-hero-demo").click();
    const demo = page.getByTestId("landing-demo-frame");
    await expect(page.getByTestId("landing-demo-badge")).toHaveText("Minh họa");
    const claim = getLandingSampleBrief("vi").items[0].claims[0];
    await demo.getByRole("button", { name: claim.text, exact: true }).click();
    await expectActiveSentence(page, claim.evidence[0]);
    const digestTab = demo.getByTestId("mobile-pane-digest");
    if (await digestTab.isVisible()) await digestTab.click();
    const item = getLandingSampleBrief("vi").items.find(({ contradicted_claims }) => contradicted_claims.length > 0)!;
    const [contradicted] = item.contradicted_claims;
    await demo.getByTestId(`contradicted-toggle-${item.id}`).click();
    await expectMobileTargets(demo);
    const blockedText = demo.getByTestId(`claim-${contradicted.id}`).getByRole("button", { name: /Bản nháp/ });
    await blockedText.click();
    await expectActiveSentence(page, contradicted.evidence[0]);
    await expect(sourceSentence(page, contradicted.evidence[0])).toHaveClass(/is-contra-active/);
    await expectMobileTargets(demo);
    await expect(page.getByTestId("app-shell")).toHaveCount(0);
    expect(workspaceRequests).toEqual([]);
  });
}

for (const lang of ["vi", "en"] as const) {
  for (const authEnabled of [true, false]) {
    test(`navbar fits intermediate and narrow widths in ${lang} with ${authEnabled ? "auth" : "Local mode"}`, async ({ page }) => {
      await page.addInitScript((language) => localStorage.setItem("veribrief-lang", language), lang);
      if (authEnabled) await mockEnabledHealth(page);
      else await mockHealth(page);
      await page.goto("/");
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      const navbar = page.getByTestId("landing-navbar");

      for (const width of [1280, 1121, 960, 912, 901, 390]) {
        await page.setViewportSize({ width, height: 844 });
        const menu = navbar.getByTestId("landing-mobile-menu-btn");
        if (width <= 1120) {
          await expect(menu).toBeVisible();
          await openLandingMenu(page);
        } else {
          await expect(menu).toHaveCount(0);
          await expect(navbar.getByTestId("landing-nav-overview")).toBeVisible();
        }
        const controls = await navbar.locator("a:visible, button:visible").evaluateAll((elements) =>
          elements.map((element) => {
            const box = element.getBoundingClientRect();
            const range = document.createRange();
            range.selectNodeContents(element);
            const content = range.getBoundingClientRect();
            return {
              label: element.getAttribute("aria-label") ?? element.textContent?.trim(),
              left: content.width ? Math.min(box.left, content.left) : box.left,
              right: content.width ? Math.max(box.right, content.right) : box.right,
              top: box.top,
              bottom: box.bottom,
            };
          }));
        expect(controls.length).toBeGreaterThan(4);
        for (const [index, control] of controls.entries()) {
          expect(control.right, `${control.label} at ${width}px`).toBeLessThanOrEqual(width);
          expect(control.left, `${control.label} at ${width}px`).toBeGreaterThanOrEqual(0);
          for (const neighbor of controls.slice(index + 1)) {
            if (control.top >= neighbor.bottom || neighbor.top >= control.bottom) continue;
            expect(
              Math.min(control.right, neighbor.right) - Math.max(control.left, neighbor.left),
              `${control.label} and ${neighbor.label} at ${width}px`,
            ).toBeLessThanOrEqual(0);
          }
        }
        if (width <= 1120) await page.keyboard.press("Escape");
      }
    });
  }
}

test("Landing opens sign-in and registration, toggles modes and restores focus", async ({ page }) => {
  await mockEnabledHealth(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const menu = page.getByTestId("landing-mobile-menu-btn");
  const signIn = page.getByTestId("landing-nav-signin");
  const signUp = page.getByTestId("landing-nav-signup");
  const dialog = page.getByRole("dialog");
  const title = dialog.getByRole("heading");

  await openLandingSignIn(page);
  await expect(title).toHaveText("Đăng nhập VeriBrief");
  await expect(dialog.getByTestId("auth-oauth-google")).toBeFocused();
  await expectMobileTargets(dialog);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(await menu.isVisible() ? menu : signIn).toBeFocused();

  await signUp.click();
  await expect(title).toHaveText("Tạo tài khoản VeriBrief");
  await expectMobileTargets(dialog);
  const toggle = dialog.getByTestId("auth-mode-toggle");
  await toggle.click();
  await expect(title).toHaveText("Đăng nhập VeriBrief");
  await toggle.click();
  await expect(title).toHaveText("Tạo tài khoản VeriBrief");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(signUp).toBeFocused();
});

test("OAuth denial opens a single sign-in dialog on Landing", async ({ page }) => {
  await mockEnabledHealth(page);
  await page.goto("/?error=access_denied&error_description=fixture-denial");
  await expect(page.getByTestId("landing-page")).toBeVisible();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toHaveCount(1);
  await expect(dialog.getByRole("heading")).toHaveText("Đăng nhập VeriBrief");
  await expect(dialog.getByRole("alert")).toHaveText("Bạn đã hủy đăng nhập.");
  await expectCleanCallback(page);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(page.getByTestId("landing-nav-signup")).toBeFocused();
});

test("a stored Supabase session skips Landing, loads Discover and signs out to Landing", async ({ page, baseURL }) => {
  const account = {
    id: "21f800cb-bdfa-4a74-a4fa-c0de07653b43",
    email: "phase10@example.invalid",
    accessToken: "phase10-access-fixture",
  };
  const session = { ...pkceSession(account, "phase10-refresh-fixture"), expires_at: Math.floor(Date.now() / 1000) + 3600 };
  const sessionKey = "sb-wave2-auth-token";
  const flashSelector = '[data-testid="landing-page"]';
  await page.addInitScript(({ session, sessionKey, flashSelector }) => {
    localStorage.setItem(sessionKey, JSON.stringify(session));
    new MutationObserver((records) => {
      for (const { addedNodes } of records) {
        for (const node of addedNodes) {
          if (node instanceof Element && (node.matches(flashSelector) || node.querySelector(flashSelector))) {
            document.documentElement.dataset.landingMounted = "true";
          }
        }
      }
    }).observe(document, { childList: true, subtree: true });
  }, { session, sessionKey, flashSelector });

  let releaseHealth!: () => void;
  const healthGate = new Promise<void>((resolve) => { releaseHealth = resolve; });
  await page.route("**/api/health", async (route) => {
    await healthGate;
    await route.fulfill({ json: { ...health(false), auth: { enabled: true } } });
  });
  await mockDiscover(page);
  await page.route("**/api/corpus/stats", (route) => route.fulfill({ json: defaultCorpusStats }));
  await page.route("**/api/me/{profile,sources}", (route) => route.fulfill({ json: [] }));
  await page.route("**/api/me/saved", (route) => route.fulfill({ json: { items: [] } }));
  await page.route("**/api/me/runs?*", (route) => route.fulfill({ json: { items: [], next_cursor: null } }));
  await page.route("https://wave2.invalid/auth/v1/logout?*", (route) => route.fulfill({
    status: 204,
    headers: {
      "access-control-allow-origin": baseURL!,
      "access-control-allow-headers": "authorization, apikey, content-type, x-client-info, x-supabase-api-version",
      "access-control-allow-methods": "POST, OPTIONS",
    },
  }));

  const feed = page.waitForRequest("**/api/discover?*");
  try {
    await page.goto("/");
    await expect(page.getByTestId("app-splash").getByRole("status")).toBeVisible();
    await expect(page.locator(flashSelector)).toHaveCount(0);
  } finally {
    releaseHealth();
  }
  expect((await feed).headers().authorization).toBe(`Bearer ${account.accessToken}`);
  await expect(page.getByTestId("discover-verify-a_disc_1")).toBeVisible();
  await expect(page.getByTestId("app-splash")).toHaveCount(0);
  await expect(page.locator("html")).not.toHaveAttribute("data-landing-mounted", "true");
  await railClick(page, "rail-account-btn");
  await expect(page.getByTestId("auth-user-email")).toHaveText(account.email);
  await page.getByTestId("auth-signout-btn").click();
  await expect(page.getByTestId("landing-page")).toBeVisible();
  await expect(page.getByTestId("app-shell")).toHaveCount(0);
  await expect.poll(() => page.evaluate((key) => localStorage.getItem(key), sessionKey)).toBeNull();
});

test("Local workspace requires explicit entry again after reload", async ({ page }) => {
  await mockHealth(page);
  await page.goto("/");
  await expect(page.getByTestId("landing-nav-local")).toHaveText("Vào Workspace (Local)");
  await expect(page.getByTestId("app-shell")).toHaveCount(0);
  await enterLocalWorkspace(page);
  await expect(page.getByTestId("discover-grid")).toBeVisible();
  await expect(page.getByTestId("landing-page")).toHaveCount(0);
  await page.reload();
  await expect(page.getByTestId("landing-nav-local")).toBeVisible();
  await expect(page.getByTestId("app-shell")).toHaveCount(0);
});

test("public share and missing share show the home CTA without starting auth", async ({ page, baseURL }) => {
  const authRequests: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.hostname === "wave2.invalid" || /^\/api\/(health$|me\/)/.test(url.pathname)) {
      authRequests.push(url.pathname);
    }
  });
  await page.route(`**/api/share/${shareToken}`, (route) => route.fulfill({ json: makeResult() }));
  await page.route(`**/api/share/${missingToken}`, (route) => route.fulfill({
    status: 404, json: { error: { code: "not_found", message: "Fixture share not found" } },
  }));

  const cta = page.getByRole("link", { name: "Dùng thử VeriBrief" });
  await page.goto(`/s/${shareToken}`);
  await expect(page.getByTestId("shared-brief-banner")).toBeVisible();
  await expect(page.getByTestId("split-workbench")).toBeVisible();
  await expect(cta).toBeVisible();
  await expect(cta).toHaveAttribute("href", "/");

  allowResourceError(page, 404, `${baseURL}/api/share/${missingToken}`);
  await page.goto(`/s/${missingToken}`);
  await expect(page.getByTestId("shared-brief-404")).toBeVisible();
  await expect(cta).toBeVisible();
  await expect(cta).toHaveAttribute("href", "/");
  expect(authRequests).toEqual([]);
  await mockEnabledHealth(page);
  await cta.click();
  await expect(page.getByTestId("landing-page")).toBeVisible();
});
