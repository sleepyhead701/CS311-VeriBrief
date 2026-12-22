import { Monitor, Moon, Sun } from "lucide-react";
import { useI18n } from "../lib/i18n.ts";
import type { ThemePreference } from "../lib/theme.ts";

interface ThemeSwitcherProps {
  themePreference: ThemePreference;
  onSelectThemePreference: (pref: ThemePreference) => void;
  disabled?: boolean;
  className?: string;
}

export function ThemeSwitcher({
  themePreference,
  onSelectThemePreference,
  disabled = false,
  className,
}: ThemeSwitcherProps) {
  const { t } = useI18n();

  return (
    <div
      className={className ? `theme-switcher ${className}` : "theme-switcher"}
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
        disabled={disabled}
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
        disabled={disabled}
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
        disabled={disabled}
        onClick={() => onSelectThemePreference("system")}
      >
        <Monitor size={14} aria-hidden="true" />
        <span>{t("rail.themeSystem")}</span>
      </button>
    </div>
  );
}
