import { FileCheck2 } from "lucide-react";
import { useMemo } from "react";
import { useI18n } from "../../lib/i18n.ts";
import { getLandingSampleBrief } from "../../lib/landingSample.ts";
import { SplitWorkbench } from "../SplitWorkbench.tsx";

interface LandingDemoSectionProps {
  onNotify?: (message: string) => void;
}

export function LandingDemoSection({ onNotify }: LandingDemoSectionProps) {
  const { lang, t } = useI18n();
  const sampleResult = useMemo(() => getLandingSampleBrief(lang), [lang]);

  return (
    <section
      id="features"
      className="landing-section"
      data-testid="landing-section-features"
    >
      <div className="landing-section-head">
        <span className="landing-sample-badge" data-testid="landing-demo-badge">
          <FileCheck2 size={14} aria-hidden="true" />
          <span>{t("landing.demoBadge")}</span>
        </span>
        <h2 className="landing-section-title">{t("landing.demoTitle")}</h2>
        <p className="landing-section-subtitle" data-testid="landing-demo-hint">
          {t("landing.demoHint")}
        </p>
      </div>

      <div className="landing-demo-frame" data-testid="landing-demo-frame">
        <SplitWorkbench
          key={sampleResult.run_id}
          result={sampleResult}
          readOnly
          selectEvidenceFromClaim
          onNotify={onNotify}
        />
      </div>
    </section>
  );
}
