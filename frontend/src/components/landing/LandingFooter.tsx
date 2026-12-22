import { ArrowRight, ShieldCheck } from "lucide-react";
import { useI18n } from "../../lib/i18n.ts";
import type { AuthModalMode } from "../AuthModal.tsx";
import { LANDING_NAV_ANCHORS } from "./LandingNavbar.tsx";

interface LandingBottomCtaProps {
  authEnabled: boolean;
  onOpenAuth: (mode: AuthModalMode, trigger?: HTMLElement | null) => void;
  onEnterLocalWorkspace: () => void;
}

export function LandingBottomCta({
  authEnabled,
  onOpenAuth,
  onEnterLocalWorkspace,
}: LandingBottomCtaProps) {
  const { t } = useI18n();

  return (
    <section className="landing-section landing-bottom-cta" data-testid="landing-bottom-cta">
      <div className="editorial-surface landing-cta-card">
        <div className="landing-cta-card-copy">
          <h2 className="landing-section-title">{t("landing.bottomCtaTitle")}</h2>
          <p className="landing-section-subtitle">{t("landing.bottomCtaSubtitle")}</p>
        </div>

        <div className="landing-cta-card-actions">
          {authEnabled ? (
            <>
              <button
                type="button"
                className="btn btn-primary landing-cta-btn"
                data-testid="landing-bottom-signup"
                onClick={(event) => onOpenAuth("signup", event.currentTarget)}
              >
                <span>{t("landing.heroSignUpCta")}</span>
                <ArrowRight size={16} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="btn landing-cta-btn"
                data-testid="landing-bottom-signin"
                onClick={(event) => onOpenAuth("signin", event.currentTarget)}
              >
                {t("landing.navSignIn")}
              </button>
            </>
          ) : (
            <button
              type="button"
              className="btn btn-primary landing-cta-btn"
              data-testid="landing-bottom-local"
              onClick={onEnterLocalWorkspace}
            >
              <span>{t("landing.enterLocal")}</span>
              <ArrowRight size={16} aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
    </section>
  );
}

export function LandingFooter() {
  const { t } = useI18n();

  return (
    <footer className="landing-footer" aria-label={t("landing.footerAria")}>
      <div className="landing-footer-inner">
        <div className="landing-footer-brand">
          <span className="brand-mark" aria-hidden="true">
            <ShieldCheck size={16} strokeWidth={2.1} />
          </span>
          <div>
            <div className="brand-name">VeriBrief</div>
            <p className="landing-footer-tagline">{t("landing.footerTagline")}</p>
          </div>
        </div>

        <nav className="landing-footer-links" aria-label={t("landing.footerAria")}>
          {LANDING_NAV_ANCHORS.map((item) => (
            <a key={item.href} href={item.href} className="landing-footer-link">
              {t(item.labelKey)}
            </a>
          ))}
        </nav>

        <span className="landing-footer-project">{t("landing.footerProject")}</span>
      </div>
    </footer>
  );
}
