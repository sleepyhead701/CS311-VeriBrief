import { Cpu, GitBranch, KeyRound, Lock, Rss, ShieldCheck } from "lucide-react";
import { useI18n } from "../../lib/i18n.ts";
import type { MessageKey } from "../../lib/i18n.ts";

const STEPS: ReadonlyArray<{
  num: string;
  titleKey: MessageKey;
  descKey: MessageKey;
  icon: "sources" | "pipeline" | "verifier";
}> = [
  { num: "01", titleKey: "landing.step1Title", descKey: "landing.step1Desc", icon: "sources" },
  { num: "02", titleKey: "landing.step2Title", descKey: "landing.step2Desc", icon: "pipeline" },
  { num: "03", titleKey: "landing.step3Title", descKey: "landing.step3Desc", icon: "verifier" },
];

const COMMITMENTS: ReadonlyArray<{
  id: string;
  titleKey: MessageKey;
  descKey: MessageKey;
  icon: "gate" | "ram" | "ssrf" | "local";
}> = [
  { id: "gate", titleKey: "landing.commit1Title", descKey: "landing.commit1Desc", icon: "gate" },
  { id: "ram", titleKey: "landing.commit2Title", descKey: "landing.commit2Desc", icon: "ram" },
  { id: "ssrf", titleKey: "landing.commit3Title", descKey: "landing.commit3Desc", icon: "ssrf" },
  { id: "local", titleKey: "landing.commit4Title", descKey: "landing.commit4Desc", icon: "local" },
];

function StepIcon({ icon }: { icon: (typeof STEPS)[number]["icon"] }) {
  if (icon === "sources") return <Rss size={17} strokeWidth={1.9} aria-hidden="true" />;
  if (icon === "pipeline") return <GitBranch size={17} strokeWidth={1.9} aria-hidden="true" />;
  return <ShieldCheck size={17} strokeWidth={1.9} aria-hidden="true" />;
}

function CommitmentIcon({ icon }: { icon: (typeof COMMITMENTS)[number]["icon"] }) {
  if (icon === "gate") return <ShieldCheck size={17} strokeWidth={1.9} aria-hidden="true" />;
  if (icon === "ram") return <KeyRound size={17} strokeWidth={1.9} aria-hidden="true" />;
  if (icon === "ssrf") return <Lock size={17} strokeWidth={1.9} aria-hidden="true" />;
  return <Cpu size={17} strokeWidth={1.9} aria-hidden="true" />;
}

export function LandingVerificationSection() {
  const { t } = useI18n();

  return (
    <section
      id="verification"
      className="landing-section"
      data-testid="landing-section-verification"
    >
      <div className="landing-section-head">
        <span className="landing-eyebrow">{t("landing.verifyEyebrow")}</span>
        <h2 className="landing-section-title">{t("landing.verifyTitle")}</h2>
        <p className="landing-section-subtitle">{t("landing.verifySubtitle")}</p>
      </div>

      <ol className="landing-steps-grid">
        {STEPS.map((step) => (
          <li key={step.num} className="editorial-surface landing-step-card">
            <div className="landing-step-head">
              <span className="landing-step-num" translate="no">
                {step.num}
              </span>
              <span className="landing-icon-badge" aria-hidden="true">
                <StepIcon icon={step.icon} />
              </span>
            </div>
            <h3 className="landing-card-title">{t(step.titleKey)}</h3>
            <p className="landing-card-desc">{t(step.descKey)}</p>
          </li>
        ))}
      </ol>

      <div className="landing-commitments-wrap">
        <h3 className="landing-subheading">{t("landing.commitmentsTitle")}</h3>
        <div className="landing-commitments-grid">
          {COMMITMENTS.map((item) => (
            <article key={item.id} className="editorial-subtle landing-commitment-card">
              <div className="landing-commitment-head">
                <span className="landing-commitment-icon" aria-hidden="true">
                  <CommitmentIcon icon={item.icon} />
                </span>
                <h4 className="landing-card-title">{t(item.titleKey)}</h4>
              </div>
              <p className="landing-card-desc">{t(item.descKey)}</p>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
