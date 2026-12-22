import { useI18n } from "../lib/i18n.ts";
import type { Lang, MessageKey } from "../lib/i18n.ts";
import { handleRovingTabKeyDown } from "../lib/rovingTab.ts";

const LANG_OPTIONS: ReadonlyArray<{ code: Lang; labelKey: MessageKey; ariaKey: MessageKey }> = [
  { code: "vi", labelKey: "lang.vi", ariaKey: "lang.viAria" },
  { code: "en", labelKey: "lang.en", ariaKey: "lang.enAria" },
];

interface LangSwitcherProps {
  className?: string;
}

export function LangSwitcher({ className }: LangSwitcherProps) {
  const { lang, setLang, t } = useI18n();

  return (
    <div
      className={className ? `lang-switcher ${className}` : "lang-switcher"}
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
  );
}
