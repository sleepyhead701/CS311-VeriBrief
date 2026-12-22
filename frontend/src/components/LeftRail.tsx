import {
  Bookmark,
  ChevronRight,
  Code2,
  Compass,
  Cpu,
  History,
  LogIn,
  Monitor,
  Moon,
  PanelLeftClose,
  Rss,
  Search,
  ShieldCheck,
  Sun,
  UserCheck,
} from "lucide-react";
import { useEffect, useRef } from "react";
import type { KeyboardEvent as ReactKeyboardEvent, RefObject } from "react";
import { useI18n } from "../lib/i18n.ts";
import type { Lang, MessageKey } from "../lib/i18n.ts";
import { getUserDefaultEngineLabel } from "../lib/llmProviders.ts";
import { handleRovingTabKeyDown } from "../lib/rovingTab.ts";
import type { AuthUser } from "../lib/supabaseAuth.ts";
import type { ResolvedTheme, ThemePreference } from "../lib/theme.ts";

export type UserNavTab = "discover" | "saved" | "sources" | "profile";

const RAIL_FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]):not(.rail-collapse-btn), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

interface LeftRailProps {
  activeNav: UserNavTab;
  isDevOpen: boolean;
  devMode: boolean;
  railCollapsed: boolean;
  searchOpen: boolean;
  inert?: boolean;
  isMobileDrawerOpen?: boolean;
  themePreference: ThemePreference;
  resolvedTheme: ResolvedTheme;
  serverAiUnavailable?: boolean;
  authEnabled?: boolean;
  authLoading?: boolean;
  authUser?: AuthUser | null;
  authTriggerRef?: RefObject<HTMLButtonElement | null>;
  searchTriggerRef?: RefObject<HTMLButtonElement | null>;
  savedCount?: number;
  activeFeedCount: number;
  historyCount: number;
  onSelectNav: (nav: UserNavTab) => void;
  onToggleSearch: (trigger?: HTMLElement | null) => void;
  onToggleCollapse: (collapsed: boolean) => void;
  onSelectThemePreference: (pref: ThemePreference) => void;
  onOpenAuth?: (trigger?: HTMLElement | null) => void;
  onToggleDevStudio: () => void;
}

const NAV_ITEMS: ReadonlyArray<{
  id: UserNavTab;
  labelKey: MessageKey;
  testId: string;
}> = [
  { id: "discover", labelKey: "rail.discover", testId: "rail-nav-discover" },
  { id: "saved", labelKey: "rail.saved", testId: "rail-nav-saved" },
  { id: "sources", labelKey: "rail.sources", testId: "rail-nav-sources" },
  { id: "profile", labelKey: "rail.profile", testId: "rail-nav-profile" },
];

const LANG_OPTIONS: ReadonlyArray<{ code: Lang; labelKey: MessageKey; ariaKey: MessageKey }> = [
  { code: "vi", labelKey: "lang.vi", ariaKey: "lang.viAria" },
  { code: "en", labelKey: "lang.en", ariaKey: "lang.enAria" },
];

export function LeftRail({
  activeNav,
  isDevOpen,
  devMode,
  railCollapsed,
  searchOpen,
  inert = false,
  isMobileDrawerOpen = false,
  themePreference,
  resolvedTheme,
  serverAiUnavailable = false,
  authEnabled = false,
  authLoading = false,
  authUser = null,
  authTriggerRef,
  searchTriggerRef,
  savedCount = 0,
  activeFeedCount,
  historyCount,
  onSelectNav,
  onToggleSearch,
  onToggleCollapse,
  onSelectThemePreference,
  onOpenAuth,
  onToggleDevStudio,
}: LeftRailProps) {
  const { lang, setLang, t } = useI18n();
  const railRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!isMobileDrawerOpen) return;
    const rail = railRef.current;
    if (!rail) return;
    const target =
      rail.querySelector<HTMLElement>('[aria-current="page"]') ??
      rail.querySelector<HTMLElement>(RAIL_FOCUSABLE_SELECTOR);
    target?.focus();
  }, [isMobileDrawerOpen]);

  const handleRailKeyDown = (event: ReactKeyboardEvent<HTMLElement>) => {
    if (!isMobileDrawerOpen || event.key !== "Tab") return;
    const rail = railRef.current;
    if (!rail) return;
    const focusables = Array.from(
      rail.querySelectorAll<HTMLElement>(RAIL_FOCUSABLE_SELECTOR),
    ).filter((node) => node.tabIndex !== -1 && getComputedStyle(node).display !== "none");
    if (focusables.length === 0) {
      event.preventDefault();
      return;
    }
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    const active = document.activeElement as HTMLElement | null;
    if (event.shiftKey) {
      if (!active || active === first || !rail.contains(active)) {
        event.preventDefault();
        last.focus();
      }
    } else if (!active || active === last || !rail.contains(active)) {
      event.preventDefault();
      first.focus();
    }
  };

  const renderNavIcon = (id: UserNavTab) => {
    if (id === "discover") return <Compass size={19} strokeWidth={1.9} aria-hidden="true" />;
    if (id === "saved") return <Bookmark size={19} strokeWidth={1.9} aria-hidden="true" />;
    if (id === "sources") return <Rss size={19} strokeWidth={1.9} aria-hidden="true" />;
    return <History size={19} strokeWidth={1.9} aria-hidden="true" />;
  };

  const counts: Partial<Record<UserNavTab, number>> = {
    saved: savedCount,
    sources: activeFeedCount,
    profile: historyCount,
  };

  const defaultEngineLabel = getUserDefaultEngineLabel(lang);
  const currentThemeName =
    themePreference === "system"
      ? t("rail.themeSystemFull")
      : themePreference === "dark"
        ? t("rail.themeDark")
        : t("rail.themeLight");

  return (
    <aside
      ref={railRef}
      className="left-rail"
      data-testid="left-rail"
      aria-label={t("rail.ariaLabel")}
      inert={inert}
      onKeyDown={handleRailKeyDown}
    >
      <div className="rail-header">
        <button
          type="button"
          className="brand-trigger"
          data-testid="rail-brand-trigger"
          aria-label={railCollapsed ? t("rail.brandExpandAria") : t("rail.brandHomeAria")}
          onClick={() => {
            if (railCollapsed) {
              onToggleCollapse(false);
            } else {
              onSelectNav("discover");
            }
          }}
        >
          <span className="brand-icon-slot">
            <span className="brand-mark" aria-hidden="true">
              <ShieldCheck size={18} strokeWidth={2.1} />
            </span>
            <span className="brand-expand-chevron" aria-hidden="true">
              <ChevronRight size={16} strokeWidth={2.2} />
            </span>
          </span>
          <span className="brand-meta">
            <span className="brand-name">VeriBrief</span>
            <span className="brand-sub">
              {isDevOpen ? t("rail.brandSubDev") : t("rail.brandSubUser")}
            </span>
          </span>
          <span className="rail-tooltip">{t("rail.expandTooltip")}</span>
        </button>

        <button
          type="button"
          className="rail-collapse-btn"
          data-testid="rail-collapse-btn"
          aria-label={t("rail.collapseAria")}
          title={t("rail.collapseAria")}
          onClick={() => onToggleCollapse(true)}
        >
          <PanelLeftClose size={16} strokeWidth={2} aria-hidden="true" />
        </button>
      </div>

      {/* Collapsible / Hidable Search & Retrieve Entry */}
      {!isDevOpen && (
        <div className="rail-search-wrap">
          <button
            ref={searchTriggerRef}
            type="button"
            className={`rail-search-trigger${searchOpen ? " active" : ""}`}
            data-testid="rail-search-trigger"
            aria-label={t("rail.searchAria")}
            aria-expanded={searchOpen}
            onClick={(event) => onToggleSearch(event.currentTarget)}
          >
            <span className="rail-icon" aria-hidden="true">
              <Search size={18} strokeWidth={1.9} />
            </span>
            <span className="rail-label-wrap">
              <span>{t("rail.search")}</span>
            </span>
            <span className="rail-tooltip">{t("rail.searchTooltip")}</span>
          </button>
        </div>
      )}

      <nav className="rail-nav" aria-label={t("rail.navAria")}>
        {NAV_ITEMS.map((item) => {
          const isActive = !isDevOpen && activeNav === item.id;
          const badgeCount = counts[item.id];
          const label = t(item.labelKey);
          return (
            <button
              key={item.id}
              type="button"
              className={`rail-item${isActive ? " active" : ""}`}
              data-testid={item.testId}
              aria-current={isActive ? "page" : undefined}
              onClick={() => {
                if (railCollapsed) {
                  onToggleCollapse(false);
                }
                onSelectNav(item.id);
              }}
            >
              <span className="rail-icon" aria-hidden="true">
                {renderNavIcon(item.id)}
              </span>
              <span className="rail-label-wrap">
                <span>{label}</span>
                {badgeCount !== undefined && <span className="rail-count">{badgeCount}</span>}
              </span>
              <span className="rail-tooltip">{label}</span>
            </button>
          );
        })}
      </nav>

      <div className="rail-footer">
        <div
          className={`rail-status-item${serverAiUnavailable ? " is-unavailable" : ""}`}
          data-testid="rail-ai-status"
          role="status"
          aria-label={serverAiUnavailable ? t("rail.aiUnavailable") : defaultEngineLabel}
          title={
            railCollapsed
              ? serverAiUnavailable
                ? t("rail.aiUnavailable")
                : defaultEngineLabel
              : undefined
          }
        >
          <span className="rail-icon" aria-hidden="true">
            <Cpu size={18} strokeWidth={1.9} />
            <span className={`engine-dot${serverAiUnavailable ? " unavailable" : ""}`} />
          </span>
          <span className="rail-label-wrap">
            <span className="util-meta">
              <span className="util-title">{defaultEngineLabel}</span>
              {serverAiUnavailable && <span className="util-sub">{t("rail.aiUnavailableSub")}</span>}
            </span>
          </span>
          <span className="rail-tooltip">
            {serverAiUnavailable ? t("rail.aiUnavailable") : defaultEngineLabel}
          </span>
        </div>

        {/* UI Language Switcher (VI | EN) */}
        <div
          className="lang-switcher"
          role="radiogroup"
          aria-label={t("lang.ariaLabel")}
          data-testid="lang-switcher"
        >
          {LANG_OPTIONS.map((opt, index) => {
            const checked = lang === opt.code;
            return (
              <button
                key={opt.code}
                type="button"
                role="radio"
                tabIndex={checked ? 0 : -1}
                aria-checked={checked}
                aria-label={t(opt.ariaKey)}
                data-testid={`lang-btn-${opt.code}`}
                className={`lang-seg-btn${checked ? " active" : ""}`}
                onClick={() => setLang(opt.code)}
                onKeyDown={(event) =>
                  handleRovingTabKeyDown(event, index, LANG_OPTIONS.length, (nextIndex) => {
                    const next = LANG_OPTIONS[nextIndex];
                    if (next) setLang(next.code);
                  })
                }
              >
                {t(opt.labelKey)}
              </button>
            );
          })}
        </div>

        {/* Collapsed rail toggle for VI <-> EN */}
        <button
          type="button"
          className="rail-util-btn lang-collapsed-btn"
          data-testid="lang-collapsed-btn"
          aria-label={t("lang.collapsedAria", { lang: lang.toUpperCase() })}
          onClick={() => setLang(lang === "vi" ? "en" : "vi")}
        >
          <span className="rail-icon lang-collapsed-code" aria-hidden="true">
            {lang.toUpperCase()}
          </span>
          <span className="rail-tooltip">
            {t("lang.collapsedTooltip", { lang: lang.toUpperCase() })}
          </span>
        </button>

        {/* 3-State Editorial Theme Switcher */}
        <div
          className="theme-switcher"
          role="group"
          aria-label={t("rail.themeGroupAria")}
          data-testid="theme-switcher"
        >
          <button
            type="button"
            className={`theme-seg-btn${themePreference === "light" ? " active" : ""}`}
            data-testid="theme-btn-light"
            aria-pressed={themePreference === "light"}
            aria-label={t("rail.themeLightAria")}
            disabled={isDevOpen}
            onClick={() => onSelectThemePreference("light")}
          >
            <Sun size={14} aria-hidden="true" />
            <span>{t("rail.themeLight")}</span>
          </button>
          <button
            type="button"
            className={`theme-seg-btn${themePreference === "dark" ? " active" : ""}`}
            data-testid="theme-btn-dark"
            aria-pressed={themePreference === "dark"}
            aria-label={t("rail.themeDarkAria")}
            disabled={isDevOpen}
            onClick={() => onSelectThemePreference("dark")}
          >
            <Moon size={14} aria-hidden="true" />
            <span>{t("rail.themeDark")}</span>
          </button>
          <button
            type="button"
            className={`theme-seg-btn${themePreference === "system" ? " active" : ""}`}
            data-testid="theme-btn-system"
            aria-pressed={themePreference === "system"}
            aria-label={t("rail.themeSystemAria")}
            title={t("rail.themeSystemFull")}
            disabled={isDevOpen}
            onClick={() => onSelectThemePreference("system")}
          >
            <Monitor size={14} aria-hidden="true" />
            <span>{t("rail.themeSystem")}</span>
          </button>
        </div>

        {/* Collapsed rail icon fallback for theme */}
        <button
          type="button"
          className="rail-util-btn theme-collapsed-btn"
          data-testid="theme-collapsed-btn"
          aria-label={t("rail.themeCollapsedAria")}
          disabled={isDevOpen}
          onClick={() => onToggleCollapse(false)}
        >
          <span className="rail-icon" aria-hidden="true">
            {resolvedTheme === "dark" ? (
              <Moon size={18} strokeWidth={1.9} />
            ) : (
              <Sun size={18} strokeWidth={1.9} />
            )}
          </span>
          <span className="rail-tooltip">
            {t("rail.themeTooltip", { theme: currentThemeName })}
          </span>
        </button>

        {authEnabled && onOpenAuth && (
          <button
            ref={authTriggerRef}
            type="button"
            className={`rail-util-btn${authUser ? " auth-signed-in" : ""}`}
            data-testid={authUser ? "rail-account-btn" : "rail-auth-btn"}
            aria-label={
              authUser
                ? t("rail.authAccountAria", { email: authUser.email ?? t("rail.authUserFallback") })
                : t("rail.authSignInAria")
            }
            disabled={authLoading}
            onClick={(event) => onOpenAuth(event.currentTarget)}
          >
            <span className="rail-icon" aria-hidden="true">
              {authUser ? (
                <>
                  <UserCheck size={18} strokeWidth={1.9} />
                  <span className="engine-dot" />
                </>
              ) : (
                <LogIn size={18} strokeWidth={1.9} />
              )}
            </span>
            <span className="rail-label-wrap">
              <span className="util-meta">
                <span className="util-title">
                  {authLoading
                    ? t("rail.authChecking")
                    : authUser
                      ? authUser.email ?? t("rail.authMyAccount")
                      : t("rail.authSignIn")}
                </span>
                <span className="util-sub">
                  {authUser ? t("rail.authSyncedSub") : t("rail.authGuestSub")}
                </span>
              </span>
            </span>
            <span className="rail-tooltip">
              {authUser
                ? t("rail.authTooltipAccount", {
                    email: authUser.email ?? t("rail.authTooltipSignedIn"),
                  })
                : t("rail.authTooltipGuest")}
            </span>
          </button>
        )}

        {devMode && (
          <button
            type="button"
            className={`rail-util-btn${isDevOpen ? " dev-active" : ""}`}
            data-testid="dev-studio-btn"
            aria-label={t("rail.devStudioAria")}
            aria-pressed={isDevOpen}
            onClick={() => {
              if (railCollapsed) {
                onToggleCollapse(false);
              }
              onToggleDevStudio();
            }}
          >
            <span className="rail-icon" aria-hidden="true">
              <Code2 size={18} strokeWidth={1.9} />
            </span>
            <span className="rail-label-wrap">
              <span className="util-meta">
                <span className="util-title">Dev Studio</span>
                <span className="util-sub">{t("rail.devStudioSub")}</span>
              </span>
            </span>
            <span className="rail-tooltip">{t("rail.devStudioTooltip")}</span>
          </button>
        )}
      </div>
    </aside>
  );
}
