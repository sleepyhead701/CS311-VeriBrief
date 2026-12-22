import { ShieldCheck } from "lucide-react";
import type { RefObject } from "react";
import type {
  DiscoverCard as DiscoverCardDto,
  DiscoverResponse,
  DiscoverTopic,
} from "../api/types.ts";
import { DISCOVER_TOPIC_PILLS, MAX_SELECTED_ARTICLES } from "../lib/discover.ts";
import { useI18n } from "../lib/i18n.ts";
import { DiscoverCard } from "./DiscoverCard.tsx";
import { DiscoverEmptyState, DiscoverErrorState } from "./EmptyState.tsx";
import type { SaveableArticle } from "./SavedView.tsx";
import { TopicPillsBar } from "./TopicPillsBar.tsx";

export type DiscoverFeedState =
  | { kind: "loading" }
  | { kind: "ready"; data: DiscoverResponse }
  | { kind: "error"; code: string; message: string };

interface DiscoverViewProps {
  feedState: DiscoverFeedState;
  activeTopic: DiscoverTopic;
  days: number;
  excludedCount: number;
  hasCustomFilters: boolean;
  selectedArticleIds: readonly string[];
  savedIds?: ReadonlySet<string>;
  serverAiUnavailable: boolean;
  personalizeBtnRef?: RefObject<HTMLButtonElement | null>;
  onSelectTopic: (topic: DiscoverTopic) => void;
  onOpenPersonalize: (trigger?: HTMLElement | null) => void;
  onRetryDiscover: (trigger: HTMLElement) => void;
  onToggleSelectArticle: (articleId: string) => void;
  onClearSelection: () => void;
  onVerifySingle: (card: DiscoverCardDto) => void;
  onVerifySelected: () => void;
  onToggleSave?: (article: SaveableArticle) => void;
  onShareArticle?: (article: { title: string; url: string | null }) => void;
}

function DiscoverSkeleton({ ariaLabel }: { ariaLabel: string }) {
  return (
    <div
      className="discover-grid"
      data-testid="discover-skeleton"
      aria-busy="true"
      aria-label={ariaLabel}
    >
      <div className="discover-card is-featured" aria-hidden="true">
        <div className="discover-featured-main">
          <div className="skeleton-line" style={{ width: "42%", height: "16px" }} />
          <div className="skeleton-line" style={{ width: "90%", height: "30px" }} />
          <div className="skeleton-line" style={{ width: "74%", height: "30px" }} />
          <div className="skeleton-line" style={{ width: "100%", height: "16px" }} />
          <div className="skeleton-line" style={{ width: "86%", height: "16px" }} />
        </div>
        <div className="discover-featured-inset">
          <div className="skeleton-line" style={{ width: "55%", height: "16px" }} />
          <div className="skeleton-line" style={{ width: "85%", height: "28px" }} />
          <div className="skeleton-line" style={{ width: "100%", height: "40px" }} />
        </div>
      </div>

      {Array.from({ length: 6 }, (_, index) => (
        <div key={index} className="discover-card" aria-hidden="true">
          <div className="skeleton-line" style={{ width: "55%", height: "14px" }} />
          <div className="skeleton-line" style={{ width: "92%", height: "20px" }} />
          <div className="skeleton-line" style={{ width: "78%", height: "20px" }} />
          <div className="skeleton-line" style={{ width: "100%", height: "14px" }} />
          <div className="skeleton-line" style={{ width: "82%", height: "14px" }} />
        </div>
      ))}
    </div>
  );
}

export function DiscoverView({
  feedState,
  activeTopic,
  days,
  excludedCount,
  hasCustomFilters,
  selectedArticleIds,
  savedIds,
  serverAiUnavailable,
  personalizeBtnRef,
  onSelectTopic,
  onOpenPersonalize,
  onRetryDiscover,
  onToggleSelectArticle,
  onClearSelection,
  onVerifySingle,
  onVerifySelected,
  onToggleSave,
  onShareArticle,
}: DiscoverViewProps) {
  const { t } = useI18n();
  const topicMeta =
    DISCOVER_TOPIC_PILLS.find((pill) => pill.id === activeTopic) ?? DISCOVER_TOPIC_PILLS[0];
  const selectedSet = new Set(selectedArticleIds);
  const atLimit = selectedArticleIds.length >= MAX_SELECTED_ARTICLES;

  return (
    <section
      className="view-section"
      data-testid="discover-view"
      aria-label={t("discover.viewAria")}
    >
      <TopicPillsBar
        activeTopic={activeTopic}
        hasCustomFilters={hasCustomFilters}
        personalizeBtnRef={personalizeBtnRef}
        onSelectTopic={onSelectTopic}
        onOpenPersonalize={onOpenPersonalize}
      />

      {feedState.kind === "loading" && <DiscoverSkeleton ariaLabel={t("discover.skeletonAria")} />}

      {feedState.kind === "error" && (
        <DiscoverErrorState
          code={feedState.code}
          message={feedState.message}
          onRetry={onRetryDiscover}
        />
      )}

      {feedState.kind === "ready" &&
        (feedState.data.items.length === 0 ? (
          <DiscoverEmptyState
            topicLabel={t(topicMeta.labelKey)}
            days={days}
            excludedCount={excludedCount}
            onOpenPersonalize={() => onOpenPersonalize(personalizeBtnRef?.current)}
            onViewAllTopic={() => onSelectTopic("all")}
          />
        ) : (
          <div className="discover-grid" data-testid="discover-grid" aria-live="polite">
            {feedState.data.items.map((card, index) => (
              <DiscoverCard
                key={card.article_id}
                card={card}
                variant={feedState.data.items.length >= 4 && index === 0 ? "featured" : "grid"}
                selected={selectedSet.has(card.article_id)}
                selectionDisabled={atLimit}
                serverAiUnavailable={serverAiUnavailable}
                saved={savedIds?.has(card.article_id) ?? false}
                onToggleSelect={onToggleSelectArticle}
                onVerifySingle={onVerifySingle}
                onToggleSave={onToggleSave}
                onShare={onShareArticle}
              />
            ))}
          </div>
        ))}

      {selectedArticleIds.length > 0 && (
        <div
          className="basket-floating-bar"
          data-testid="discover-basket-bar"
          role="region"
          aria-label={t("discover.basketRegionAria")}
        >
          <div className="source-tag-group">
            <strong>
              {t("discover.basketCount", {
                count: selectedArticleIds.length,
                max: MAX_SELECTED_ARTICLES,
              })}
            </strong>
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              data-testid="discover-clear-selection-btn"
              onClick={onClearSelection}
            >
              {t("discover.clearSelection")}
            </button>
          </div>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            data-testid="discover-verify-selected-btn"
            disabled={serverAiUnavailable}
            aria-describedby={serverAiUnavailable ? "server-ai-unavailable-notice" : undefined}
            onClick={onVerifySelected}
          >
            <ShieldCheck size={15} aria-hidden="true" />
            <span>{t("discover.verifyAndSummarize")}</span>
          </button>
        </div>
      )}
    </section>
  );
}
