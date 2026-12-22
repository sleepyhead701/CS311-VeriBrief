import { BookOpen, FileText, GitCommitHorizontal, Rss } from "lucide-react";
import { useI18n } from "../../lib/i18n.ts";
import type { MessageKey } from "../../lib/i18n.ts";
import { INTEREST_PRESETS } from "../../lib/presets.ts";

const TOPIC_KEYS: readonly MessageKey[] = [
  "topic.ai_llm",
  "topic.systems",
  "topic.security",
  "topic.open_source",
  "topic.arxiv",
];

const CURATED_PRESET_TAGS = INTEREST_PRESETS.slice(0, 6).map((preset) => preset.label);

const SOURCE_GROUPS: ReadonlyArray<{
  id: string;
  titleKey: MessageKey;
  metaKey: MessageKey;
  descKey: MessageKey;
  icon: "rss" | "github" | "arxiv" | "text";
}> = [
  {
    id: "rss",
    titleKey: "landing.sourceGroup1Title",
    metaKey: "landing.sourceGroup1Meta",
    descKey: "landing.sourceGroup1Desc",
    icon: "rss",
  },
  {
    id: "github",
    titleKey: "landing.sourceGroup2Title",
    metaKey: "landing.sourceGroup2Meta",
    descKey: "landing.sourceGroup2Desc",
    icon: "github",
  },
  {
    id: "arxiv",
    titleKey: "landing.sourceGroup3Title",
    metaKey: "landing.sourceGroup3Meta",
    descKey: "landing.sourceGroup3Desc",
    icon: "arxiv",
  },
  {
    id: "text",
    titleKey: "landing.sourceGroup4Title",
    metaKey: "landing.sourceGroup4Meta",
    descKey: "landing.sourceGroup4Desc",
    icon: "text",
  },
];

function SourceGroupIcon({ icon }: { icon: (typeof SOURCE_GROUPS)[number]["icon"] }) {
  if (icon === "rss") return <Rss size={17} strokeWidth={1.9} aria-hidden="true" />;
  if (icon === "github") return <GitCommitHorizontal size={17} strokeWidth={1.9} aria-hidden="true" />;
  if (icon === "arxiv") return <BookOpen size={17} strokeWidth={1.9} aria-hidden="true" />;
  return <FileText size={17} strokeWidth={1.9} aria-hidden="true" />;
}

export function LandingSourcesSection() {
  const { t } = useI18n();

  return (
    <section
      id="sources"
      className="landing-section"
      data-testid="landing-section-sources"
    >
      <div className="landing-section-head">
        <span className="landing-eyebrow">{t("landing.sourcesEyebrow")}</span>
        <h2 className="landing-section-title">{t("landing.sourcesTitle")}</h2>
        <p className="landing-section-subtitle">{t("landing.sourcesSubtitle")}</p>
      </div>

      <div className="landing-topics-block">
        <h3 className="landing-subheading">{t("landing.topicsHeading")}</h3>
        <ul className="landing-topic-chips">
          {TOPIC_KEYS.map((key) => (
            <li key={key} className="landing-topic-chip landing-topic-chip-accent">
              {t(key)}
            </li>
          ))}
          {CURATED_PRESET_TAGS.map((label) => (
            <li key={label} className="landing-topic-chip">
              {label}
            </li>
          ))}
        </ul>
      </div>

      <div className="landing-sources-block">
        <h3 className="landing-subheading">{t("landing.sourceGroupsHeading")}</h3>
        <div className="landing-sources-grid">
          {SOURCE_GROUPS.map((group) => (
            <article key={group.id} className="editorial-surface landing-source-card">
              <div className="landing-source-card-head">
                <span className="landing-icon-badge" aria-hidden="true">
                  <SourceGroupIcon icon={group.icon} />
                </span>
                <div className="landing-source-card-titles">
                  <h4 className="landing-card-title">{t(group.titleKey)}</h4>
                  <span className="landing-source-meta">{t(group.metaKey)}</span>
                </div>
              </div>
              <p className="landing-card-desc">{t(group.descKey)}</p>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
