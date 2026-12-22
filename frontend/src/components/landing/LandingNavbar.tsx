import { Menu, ShieldCheck, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { RefObject } from "react";
import { useI18n } from "../../lib/i18n.ts";
import type { MessageKey } from "../../lib/i18n.ts";
import type { ThemePreference } from "../../lib/theme.ts";
import type { AuthModalMode } from "../AuthModal.tsx";
import { LangSwitcher } from "../LangSwitcher.tsx";
import { ThemeSwitcher } from "../ThemeSwitcher.tsx";

export const LANDING_NAV_ANCHORS: ReadonlyArray<{
  href: string;
  labelKey: MessageKey;
  testId: string;
}> = [
  { href: "#overview", labelKey: "landing.navOverview", testId: "landing-nav-overview" },
  { href: "#features", labelKey: "landing.navFeatures", testId: "landing-nav-features" },
  { href: "#verification", labelKey: "landing.navVerification", testId: "landing-nav-verification" },
  { href: "#sources", labelKey: "landing.navSources", testId: "landing-nav-sources" },
];

interface LandingNavbarProps {
  authEnabled: boolean;
  authModalOpen: boolean;
  themePreference: ThemePreference;
  primaryCtaRef: RefObject<HTMLButtonElement | null>;
  onSelectThemePreference: (pref: ThemePreference) => void;
  onOpenAuth: (mode: AuthModalMode, trigger?: HTMLElement | null) => void;
  onEnterLocalWorkspace: () => void;
}

const MOBILE_QUERY = "(max-width: 1120px)";

export function LandingNavbar({
  authEnabled,
  authModalOpen,
  themePreference,
  primaryCtaRef,
  onSelectThemePreference,
  onOpenAuth,
  onEnterLocalWorkspace,
}: LandingNavbarProps) {
  const { t } = useI18n();
  const [isMobileViewport, setIsMobileViewport] = useState<boolean>(() =>
    typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia(MOBILE_QUERY).matches
      : false,
  );
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const mobileMenuBtnRef = useRef<HTMLButtonElement>(null);
  const mobilePanelRef = useRef<HTMLDivElement>(null);
  const restoreFocusRef = useRef(false);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const media = window.matchMedia(MOBILE_QUERY);
    const sync = () => {
      setIsMobileViewport(media.matches);
      if (!media.matches) {
        restoreFocusRef.current = false;
        setMobileMenuOpen(false);
      }
    };
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);

  useEffect(() => {
    if (authModalOpen && mobileMenuOpen) {
      restoreFocusRef.current = false;
      setMobileMenuOpen(false);
    }
  }, [authModalOpen, mobileMenuOpen]);

  const closeMenu = useCallback((restoreFocus: boolean) => {
    restoreFocusRef.current = restoreFocus;
    setMobileMenuOpen(false);
  }, []);

  useEffect(() => {
    if (mobileMenuOpen) {
      mobilePanelRef.current?.querySelector<HTMLElement>("a[href], button:not([disabled])")?.focus();
      return;
    }
    if (restoreFocusRef.current) {
      restoreFocusRef.current = false;
      if (!authModalOpen) mobileMenuBtnRef.current?.focus();
    }
  }, [mobileMenuOpen, authModalOpen]);

  useEffect(() => {
    if (!mobileMenuOpen || authModalOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeMenu(true);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mobileMenuOpen, authModalOpen, closeMenu]);

  const primaryCta = authEnabled ? (
    <button
      ref={primaryCtaRef}
      type="button"
      className="btn btn-primary landing-nav-btn"
      data-testid="landing-nav-signup"
      onClick={(event) => onOpenAuth("signup", event.currentTarget)}
    >
      {t("landing.navSignUp")}
    </button>
  ) : (
    <button
      ref={primaryCtaRef}
      type="button"
      className="btn btn-primary landing-nav-btn"
      data-testid="landing-nav-local"
      onClick={onEnterLocalWorkspace}
    >
      {t("landing.enterLocal")}
    </button>
  );

  return (
    <header className="landing-header" data-testid="landing-navbar">
      <div className="landing-header-inner">
        <a
          href="#overview"
          className={authEnabled ? "landing-brand" : "landing-brand landing-brand-local"}
          data-testid="landing-brand"
          aria-label={t("landing.brandHomeAria")}
        >
          <span className="brand-mark" aria-hidden="true">
            <ShieldCheck size={18} strokeWidth={2.1} />
          </span>
          <span className="brand-name">VeriBrief</span>
        </a>

        {!isMobileViewport ? (
          <>
            <nav className="landing-nav-links" aria-label={t("landing.navAria")}>
              {LANDING_NAV_ANCHORS.map((item) => (
                <a key={item.href} href={item.href} className="landing-nav-link" data-testid={item.testId}>
                  {t(item.labelKey)}
                </a>
              ))}
            </nav>

            <div className="landing-nav-controls">
              <LangSwitcher className="landing-lang-switcher" />
              <ThemeSwitcher
                className="landing-theme-switcher"
                themePreference={themePreference}
                onSelectThemePreference={onSelectThemePreference}
              />

              <div className="landing-auth-actions">
                {authEnabled && (
                  <button
                    type="button"
                    className="btn landing-nav-btn"
                    data-testid="landing-nav-signin"
                    onClick={(event) => onOpenAuth("signin", event.currentTarget)}
                  >
                    {t("landing.navSignIn")}
                  </button>
                )}
                {primaryCta}
              </div>
            </div>
          </>
        ) : (
          <div className="landing-mobile-actions">
            {primaryCta}
            <button
              ref={mobileMenuBtnRef}
              type="button"
              className="btn btn-ghost landing-menu-toggle"
              data-testid="landing-mobile-menu-btn"
              aria-expanded={mobileMenuOpen}
              aria-controls="landing-mobile-panel"
              aria-label={
                mobileMenuOpen ? t("landing.mobileMenuCloseAria") : t("landing.mobileMenuOpenAria")
              }
              onClick={() => (mobileMenuOpen ? closeMenu(true) : setMobileMenuOpen(true))}
            >
              {mobileMenuOpen ? <X size={20} aria-hidden="true" /> : <Menu size={20} aria-hidden="true" />}
            </button>
          </div>
        )}
      </div>

      {isMobileViewport && mobileMenuOpen && (
        <div
          id="landing-mobile-panel"
          ref={mobilePanelRef}
          className="landing-mobile-panel"
          data-testid="landing-mobile-panel"
        >
          <nav className="landing-mobile-links" aria-label={t("landing.mobileMenuAria")}>
            {LANDING_NAV_ANCHORS.map((item) => (
              <a
                key={item.href}
                href={item.href}
                className="landing-mobile-link"
                data-testid={item.testId}
                onClick={() => closeMenu(false)}
              >
                {t(item.labelKey)}
              </a>
            ))}
          </nav>

          <div className="landing-mobile-switches">
            <LangSwitcher />
            <ThemeSwitcher
              themePreference={themePreference}
              onSelectThemePreference={onSelectThemePreference}
            />
          </div>

          {authEnabled ? (
            <button
              type="button"
              className="btn landing-mobile-signin"
              data-testid="landing-nav-signin"
              onClick={() => {
                closeMenu(false);
                onOpenAuth("signin", mobileMenuBtnRef.current);
              }}
            >
              {t("landing.navSignIn")}
            </button>
          ) : (
            <p className="landing-mobile-local-note">{t("landing.localModeNote")}</p>
          )}
        </div>
      )}
    </header>
  );
}
