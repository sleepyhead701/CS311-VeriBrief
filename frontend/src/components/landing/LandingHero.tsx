import { ArrowDownRight, ArrowRight, Languages, Rss, Share2, ShieldCheck } from "lucide-react";
import { useI18n } from "../../lib/i18n.ts";
import type { MessageKey } from "../../lib/i18n.ts";
import type { AuthModalMode } from "../AuthModal.tsx";

interface LandingHeroProps {
  authEnabled: boolean;
  onOpenAuth: (mode: AuthModalMode, trigger?: HTMLElement | null) => void;
  onEnterLocalWorkspace: () => void;
}

const HIGHLIGHTS: ReadonlyArray<{
  id: string;
  titleKey: MessageKey;
  descKey: MessageKey;
  icon: "sources" | "verify" | "bilingual" | "export";
}> = [
  {
    id: "sources",
    titleKey: "landing.highlight1Title",
    descKey: "landing.highlight1Desc",
    icon: "sources",
  },
  {
    id: "verify",
    titleKey: "landing.highlight2Title",
    descKey: "landing.highlight2Desc",
    icon: "verify",
  },
  {
    id: "bilingual",
    titleKey: "landing.highlight3Title",
    descKey: "landing.highlight3Desc",
    icon: "bilingual",
  },
  {
    id: "export",
    titleKey: "landing.highlight4Title",
    descKey: "landing.highlight4Desc",
    icon: "export",
  },
];

function HighlightIcon({ icon }: { icon: (typeof HIGHLIGHTS)[number]["icon"] }) {
  if (icon === "sources") return <Rss size={18} strokeWidth={1.9} aria-hidden="true" />;
  if (icon === "verify") return <ShieldCheck size={18} strokeWidth={1.9} aria-hidden="true" />;
  if (icon === "bilingual") return <Languages size={18} strokeWidth={1.9} aria-hidden="true" />;
  return <Share2 size={18} strokeWidth={1.9} aria-hidden="true" />;
}

export function LandingHero({
  authEnabled,
  onOpenAuth,
  onEnterLocalWorkspace,
}: LandingHeroProps) {
  const { t } = useI18n();

  return (
    <section
      id="overview"
      className="landing-section landing-hero-section"
      data-testid="landing-section-overview"
    >
      <div className="landing-hero-copy">
        <span className="landing-eyebrow">{t("landing.heroEyebrow")}</span>
        <h1 className="landing-hero-title">{t("landing.heroTitle")}</h1>
        <p className="landing-hero-subtitle">{t("landing.heroSubtitle")}</p>

        <div className="landing-hero-cta-row">
          {authEnabled ? (
            <button
              type="button"
              className="btn btn-primary landing-cta-btn"
              data-testid="landing-hero-signup"
              onClick={(event) => onOpenAuth("signup", event.currentTarget)}
            >
              <span>{t("landing.heroSignUpCta")}</span>
              <ArrowRight size={16} aria-hidden="true" />
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-primary landing-cta-btn"
              data-testid="landing-hero-local"
              onClick={onEnterLocalWorkspace}
            >
              <span>{t("landing.enterLocal")}</span>
              <ArrowRight size={16} aria-hidden="true" />
            </button>
          )}

          <a
            href="#features"
            className="btn landing-cta-btn"
            data-testid="landing-hero-demo"
          >
            <span>{t("landing.heroDemoCta")}</span>
            <ArrowDownRight size={16} aria-hidden="true" />
          </a>
        </div>

        {!authEnabled && (
          <p className="landing-local-note" data-testid="landing-local-mode-note">
            {t("landing.localModeNote")}
          </p>
        )}
      </div>

      <div
        className="landing-highlights-grid"
        role="list"
        aria-label={t("landing.highlightsAria")}
      >
        {HIGHLIGHTS.map((item) => (
          <article key={item.id} role="listitem" className="editorial-surface landing-highlight-card">
            <span className="landing-icon-badge" aria-hidden="true">
              <HighlightIcon icon={item.icon} />
            </span>
            <h2 className="landing-card-title">{t(item.titleKey)}</h2>
            <p className="landing-card-desc">{t(item.descKey)}</p>
          </article>
        ))}
      </div>
    </section>
  );
}
