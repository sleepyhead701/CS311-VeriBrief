import { AlertCircle, Compass, RefreshCw, SlidersHorizontal } from "lucide-react";
import { useI18n } from "../lib/i18n.ts";

interface ZeroItemsStateProps {
  onAdjustFilters?: () => void;
}

export function ZeroItemsState({ onAdjustFilters }: ZeroItemsStateProps) {
  const { t } = useI18n();
  return (
    <section
      className="editorial-surface article-card"
      data-testid="zero-items-state"
      aria-label={t("empty.zeroItemsAria")}
    >
      <h2 className="article-headline">{t("empty.zeroItemsTitle")}</h2>
      <p className="feed-desc">{t("empty.zeroItemsDesc")}</p>
      {onAdjustFilters && (
        <div className="source-tag-group">
          <button type="button" className="btn btn-sm" onClick={onAdjustFilters}>
            <SlidersHorizontal size={14} aria-hidden="true" />
            <span>{t("detail.backToDiscover")}</span>
          </button>
        </div>
      )}
    </section>
  );
}

interface DiscoverEmptyStateProps {
  topicLabel: string;
  days: number;
  excludedCount: number;
  onOpenPersonalize: () => void;
  onViewAllTopic: () => void;
}

export function DiscoverEmptyState({
  topicLabel,
  days,
  excludedCount,
  onOpenPersonalize,
  onViewAllTopic,
}: DiscoverEmptyStateProps) {
  const { t } = useI18n();
  return (
    <section
      className="editorial-surface article-card"
      data-testid="discover-empty"
      aria-label={t("empty.discoverEmptyAria")}
    >
      <h2 className="article-headline">{t("empty.discoverEmptyTitle")}</h2>
      <p className="feed-desc" style={{ maxWidth: "66ch" }}>
        {t("empty.discoverEmptyDesc", {
          topic: topicLabel,
          days,
          excluded: excludedCount > 0 ? t("empty.discoverEmptyExcluded", { count: excludedCount }) : "",
        })}
      </p>
      <div className="source-tag-group">
        <button
          type="button"
          className="btn btn-sm"
          data-testid="discover-empty-personalize-btn"
          onClick={onOpenPersonalize}
        >
          <SlidersHorizontal size={14} aria-hidden="true" />
          <span>{t("empty.openPersonalize")}</span>
        </button>
        <button
          type="button"
          className="btn btn-primary btn-sm"
          data-testid="discover-empty-all-btn"
          onClick={onViewAllTopic}
        >
          <Compass size={14} aria-hidden="true" />
          <span>{t("empty.viewAll")}</span>
        </button>
      </div>
    </section>
  );
}

interface DiscoverErrorStateProps {
  code: string;
  message: string;
  onRetry: (trigger: HTMLElement) => void;
}

export function DiscoverErrorState({ code, message, onRetry }: DiscoverErrorStateProps) {
  const { t } = useI18n();
  const needsRepair = code === "profile_needs_repair";
  return (
    <section
      role="alert"
      className="status-banner error"
      data-testid="discover-error"
      aria-label={t("empty.discoverErrorAria")}
    >
      <AlertCircle size={18} style={{ flexShrink: 0, marginTop: "2px" }} aria-hidden="true" />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div className="source-tag-group" style={{ marginBottom: "4px" }}>
          <strong>{t("empty.discoverErrorTitle")}</strong>
          <span className="meta-badge contradicted" translate="no">
            {code}
          </span>
        </div>
        <p style={{ margin: "0 0 10px" }}>{message}</p>
        <button
          type="button"
          className="btn btn-sm"
          data-testid="discover-retry-btn"
          onClick={(event) => onRetry(event.currentTarget)}
        >
          <RefreshCw size={14} aria-hidden="true" />
          <span>{needsRepair ? t("profile.repairBtn") : t("common.retry")}</span>
        </button>
      </div>
    </section>
  );
}
