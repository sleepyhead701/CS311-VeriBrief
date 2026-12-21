import { SlidersHorizontal } from "lucide-react";
import type { RefObject } from "react";
import type { DiscoverTopic } from "../api/types.ts";
import { DISCOVER_TOPIC_PILLS } from "../lib/discover.ts";
import { useI18n } from "../lib/i18n.ts";
import { handleRovingTabKeyDown } from "../lib/rovingTab.ts";

interface TopicPillsBarProps {
  activeTopic: DiscoverTopic;
  hasCustomFilters: boolean;
  personalizeBtnRef?: RefObject<HTMLButtonElement | null>;
  onSelectTopic: (topic: DiscoverTopic) => void;
  onOpenPersonalize: (trigger?: HTMLElement | null) => void;
}

export function TopicPillsBar({
  activeTopic,
  hasCustomFilters,
  personalizeBtnRef,
  onSelectTopic,
  onOpenPersonalize,
}: TopicPillsBarProps) {
  const { t } = useI18n();
  return (
    <div className="topic-pills-row" data-testid="topic-pills-row">
      <div
        className="topic-pills-scroll"
        role="tablist"
        aria-label={t("discover.topicBarAria")}
        data-testid="topic-pills-bar"
      >
        {DISCOVER_TOPIC_PILLS.map((pill, index) => {
          const selected = pill.id === activeTopic;
          return (
            <button
              key={pill.id}
              type="button"
              role="tab"
              tabIndex={selected ? 0 : -1}
              aria-selected={selected}
              data-testid={pill.testId}
              className={`topic-pill${selected ? " active" : ""}`}
              onClick={() => onSelectTopic(pill.id)}
              onKeyDown={(event) =>
                handleRovingTabKeyDown(event, index, DISCOVER_TOPIC_PILLS.length, (nextIndex) => {
                  const next = DISCOVER_TOPIC_PILLS[nextIndex];
                  if (next) {
                    onSelectTopic(next.id);
                  }
                })
              }
            >
              {t(pill.labelKey)}
            </button>
          );
        })}
      </div>

      <button
        ref={personalizeBtnRef}
        type="button"
        className="btn btn-sm personalize-trigger-btn"
        data-testid="personalize-btn"
        aria-label={t("discover.personalizeAria")}
        onClick={(event) => onOpenPersonalize(event.currentTarget)}
      >
        <SlidersHorizontal size={14} aria-hidden="true" />
        <span>{t("discover.personalize")}</span>
        {hasCustomFilters && <span className="custom-filter-dot" aria-hidden="true" />}
      </button>
    </div>
  );
}
