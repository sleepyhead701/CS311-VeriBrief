import type { RefObject } from "react";
import { useI18n } from "../lib/i18n.ts";
import type { ThemePreference } from "../lib/theme.ts";
import type { AuthModalMode } from "./AuthModal.tsx";
import { LandingDemoSection } from "./landing/LandingDemoSection.tsx";
import { LandingBottomCta, LandingFooter } from "./landing/LandingFooter.tsx";
import { LandingHero } from "./landing/LandingHero.tsx";
import { LandingNavbar } from "./landing/LandingNavbar.tsx";
import { LandingSourcesSection } from "./landing/LandingSourcesSection.tsx";
import { LandingVerificationSection } from "./landing/LandingVerificationSection.tsx";

interface LandingPageProps {
  authEnabled: boolean;
  authModalOpen: boolean;
  themePreference: ThemePreference;
  primaryCtaRef: RefObject<HTMLButtonElement | null>;
  onSelectThemePreference: (pref: ThemePreference) => void;
  onOpenAuth: (mode: AuthModalMode, trigger?: HTMLElement | null) => void;
  onEnterLocalWorkspace: () => void;
  onNotify?: (message: string) => void;
}

export function LandingPage({
  authEnabled,
  authModalOpen,
  themePreference,
  primaryCtaRef,
  onSelectThemePreference,
  onOpenAuth,
  onEnterLocalWorkspace,
  onNotify,
}: LandingPageProps) {
  const { t } = useI18n();

  return (
    <div
      className="landing-shell"
      data-testid="landing-page"
      inert={authModalOpen}
    >
      <a href="#landing-main" className="skip-link">
        {t("landing.skipToMain")}
      </a>

      <LandingNavbar
        authEnabled={authEnabled}
        authModalOpen={authModalOpen}
        themePreference={themePreference}
        primaryCtaRef={primaryCtaRef}
        onSelectThemePreference={onSelectThemePreference}
        onOpenAuth={onOpenAuth}
        onEnterLocalWorkspace={onEnterLocalWorkspace}
      />

      <main id="landing-main" className="landing-main">
        <LandingHero
          authEnabled={authEnabled}
          onOpenAuth={onOpenAuth}
          onEnterLocalWorkspace={onEnterLocalWorkspace}
        />
        <LandingDemoSection onNotify={onNotify} />
        <LandingVerificationSection />
        <LandingSourcesSection />
        <LandingBottomCta
          authEnabled={authEnabled}
          onOpenAuth={onOpenAuth}
          onEnterLocalWorkspace={onEnterLocalWorkspace}
        />
      </main>

      <LandingFooter />
    </div>
  );
}
