import { Bookmark, BookmarkCheck, Clock, ExternalLink, Share2, ShieldCheck } from "lucide-react";
import type { DiscoverCard as DiscoverCardDto, FilterContentKind } from "../api/types.ts";
import { formatRelativeTime } from "../lib/discover.ts";
import { useI18n } from "../lib/i18n.ts";
import type { TranslateFn } from "../lib/i18n.ts";
import { CONTENT_KIND_LABEL_KEYS } from "../lib/messages.ts";
import { safeHttpUrl } from "../lib/urls.ts";
import { SafeHighlight } from "./SafeHighlight.tsx";
import type { SaveableArticle } from "./SavedView.tsx";

interface DiscoverCardProps {
  card: DiscoverCardDto;
  variant: "featured" | "grid";
  selected: boolean;
  selectionDisabled?: boolean;
  serverAiUnavailable?: boolean;
  saved?: boolean;
  expired?: boolean;
  onToggleSelect: (articleId: string) => void;
  onVerifySingle: (card: DiscoverCardDto) => void;
  onToggleSave?: (article: SaveableArticle) => void;
  onShare?: (article: { title: string; url: string | null }) => void;
}

function formatContentKind(kind: string, t: TranslateFn): string {
  if (kind in CONTENT_KIND_LABEL_KEYS) {
    return t(CONTENT_KIND_LABEL_KEYS[kind as FilterContentKind]);
  }
  return kind || t("contentKind.fallback");
}

function formatLanguageLabel(language: string | null, t: TranslateFn): string {
  if (language === "vi") return t("discover.langVi");
  if (language === "en") return t("discover.langEn");
  return language ? language.toUpperCase() : t("discover.langUntagged");
}

export function DiscoverCard({
  card,
  variant,
  selected,
  selectionDisabled = false,
  serverAiUnavailable = false,
  saved = false,
  expired = false,
  onToggleSelect,
  onVerifySingle,
  onToggleSave,
  onShare,
}: DiscoverCardProps) {
  const { lang, t, formatDate } = useI18n();
  const safeHref = safeHttpUrl(card.url);
  const relativeTime = formatRelativeTime(card.published_at, lang);
  const fullTime = formatDate(card.published_at);

  const chipSource =
    card.matched_keywords.length > 0 ? card.matched_keywords : card.matched_clusters;
  const visibleChips = chipSource.slice(0, 3);
  const overflowCount = Math.max(0, chipSource.length - visibleChips.length);

  const hasKeywordMetadata =
    card.matched_clusters.length > 0 || card.matched_keywords.length > 0;

  const saveButton = onToggleSave ? (
    <button
      type="button"
      className={`icon-action-btn${saved ? " is-saved" : ""}`}
      data-testid={`discover-save-${card.article_id}`}
      aria-pressed={saved}
      aria-label={
        saved
          ? t("saved.removeAria", { title: card.title })
          : t("saved.addAria", { title: card.title })
      }
      onClick={() =>
        onToggleSave({
          article_id: card.article_id,
          title: card.title,
          url: card.url,
          source: card.source,
        })
      }
    >
      {saved ? (
        <BookmarkCheck size={16} aria-hidden="true" />
      ) : (
        <Bookmark size={16} aria-hidden="true" />
      )}
      <span className="action-btn-text">{saved ? t("saved.saved") : t("saved.save")}</span>
    </button>
  ) : null;

  const shareButton = onShare ? (
    <button
      type="button"
      className="icon-action-btn"
      data-testid={`discover-share-${card.article_id}`}
      aria-label={t("share.articleAria", { title: card.title })}
      onClick={() => onShare({ title: card.title, url: card.url })}
    >
      <Share2 size={16} aria-hidden="true" />
      <span className="action-btn-text">{t("share.button")}</span>
    </button>
  ) : null;

  if (variant === "featured") {
    return (
      <article
        className={`discover-card is-featured${selected ? " is-selected" : ""}`}
        data-testid={`discover-card-featured-${card.article_id}`}
        data-article-id={card.article_id}
      >
        <div className="discover-featured-main">
          <div className="discover-card-meta">
            <span className="discover-source-name">{card.source}</span>
            {card.source_kind && (
              <span className="discover-kind-tag" translate="no">
                {card.source_kind}
              </span>
            )}
            <span aria-hidden="true">·</span>
            <time dateTime={card.published_at} title={fullTime}>
              {relativeTime}
            </time>
            <span className="meta-badge verified">
              {card.match_tier === "in_profile"
                ? t("discover.inProfileBadge")
                : t("discover.highlightBadge")}
            </span>
          </div>

          <h2 className="discover-featured-title">
            <button
              type="button"
              className="discover-title-btn"
              disabled={serverAiUnavailable}
              aria-describedby={serverAiUnavailable ? "server-ai-unavailable-notice" : undefined}
              onClick={() => onVerifySingle(card)}
            >
              <SafeHighlight text={card.title} keywords={card.matched_keywords} />
            </button>
          </h2>

          <p className="discover-card-excerpt">{card.excerpt}</p>

          <div className="discover-card-footer">
            {safeHref ? (
              <a
                href={safeHref}
                target="_blank"
                rel="noopener noreferrer"
                className="external-source-link"
                aria-label={t("discover.readOriginalAria", { title: card.title })}
              >
                <span>{t("discover.readOriginal")}</span>
                <ExternalLink size={13} aria-hidden="true" />
              </a>
            ) : (
              <span className="feed-domain">{card.source}</span>
            )}

            <div className="card-action-group">
              {saveButton}
              {shareButton}
              <button
                type="button"
                className="btn btn-primary btn-sm"
                data-testid={`discover-verify-${card.article_id}`}
                disabled={serverAiUnavailable}
                aria-describedby={serverAiUnavailable ? "server-ai-unavailable-notice" : undefined}
                onClick={() => onVerifySingle(card)}
              >
                <ShieldCheck size={15} aria-hidden="true" />
                <span>{t("discover.verify")}</span>
              </button>
            </div>
          </div>
        </div>

        <div className="discover-featured-inset" data-testid="discover-featured-inset">
          {hasKeywordMetadata ? (
            <div>
              <h3 className="discover-inset-heading">{t("discover.matchedClustersHeading")}</h3>
              <div className="discover-chips-row">
                {(card.matched_clusters.length > 0
                  ? card.matched_clusters
                  : card.matched_keywords
                )
                  .slice(0, 6)
                  .map((item, idx) => (
                    <span
                      key={`${card.article_id}-fc-${idx}-${item}`}
                      className="discover-kw-chip"
                    >
                      {item}
                    </span>
                  ))}
              </div>
              {card.matched_clusters.length > 0 && card.matched_keywords.length > 0 && (
                <div className="discover-chips-row" style={{ marginTop: "8px" }}>
                  {card.matched_keywords.slice(0, 5).map((kw, idx) => (
                    <span
                      key={`${card.article_id}-fkw-${idx}-${kw}`}
                      className="discover-kw-chip"
                    >
                      {kw}
                    </span>
                  ))}
                </div>
              )}
              <dl className="discover-inset-meta-list" style={{ marginTop: "12px" }}>
                <div className="discover-inset-meta-row">
                  <dt>{t("discover.contentKindLabel")}</dt>
                  <dd>{formatContentKind(card.content_kind, t)}</dd>
                </div>
              </dl>
            </div>
          ) : (
            <dl className="discover-inset-meta-list" data-testid="discover-featured-fallback-meta">
              <div className="discover-inset-meta-row">
                <dt>{t("discover.sourceLabel")}</dt>
                <dd>
                  {card.source}
                  {card.source_kind ? ` (${card.source_kind})` : ""}
                </dd>
              </div>
              <div className="discover-inset-meta-row">
                <dt>{t("discover.contentKindLabel")}</dt>
                <dd>{formatContentKind(card.content_kind, t)}</dd>
              </div>
              <div className="discover-inset-meta-row">
                <dt>{t("discover.articleLanguageLabel")}</dt>
                <dd>{formatLanguageLabel(card.language, t)}</dd>
              </div>
              <div className="discover-inset-meta-row">
                <dt>{t("discover.publishedLabel")}</dt>
                <dd>{fullTime}</dd>
              </div>
            </dl>
          )}

          <label className="discover-select-label inline">
            <input
              type="checkbox"
              className="discover-checkbox"
              data-testid={`discover-select-${card.article_id}`}
              checked={selected}
              disabled={!selected && selectionDisabled}
              onChange={() => onToggleSelect(card.article_id)}
            />
            <span>{t("discover.addToVerifyList")}</span>
          </label>
        </div>
      </article>
    );
  }

  return (
    <article
      className={`discover-card${selected ? " is-selected" : ""}`}
      data-testid={`discover-card-${card.article_id}`}
      data-article-id={card.article_id}
    >
      <div className="discover-card-head">
        <div className="discover-card-meta">
          <span className="discover-source-name">{card.source}</span>
          {card.source_kind && (
            <span className="discover-kind-tag" translate="no">
              {card.source_kind}
            </span>
          )}
          <span aria-hidden="true">·</span>
          <time dateTime={card.published_at} title={fullTime}>
            {relativeTime}
          </time>
        </div>

        <label
          className="discover-select-label"
          aria-label={t("discover.selectArticleAria", { title: card.title })}
        >
          <input
            type="checkbox"
            className="discover-checkbox"
            data-testid={`discover-select-${card.article_id}`}
            checked={selected}
            disabled={!selected && selectionDisabled}
            onChange={() => onToggleSelect(card.article_id)}
          />
        </label>
      </div>

      {expired && (
        <div className="saved-expired-block" data-testid={`saved-expired-${card.article_id}`}>
          <span className="meta-badge warning">
            <Clock size={12} aria-hidden="true" />
            <span>{t("saved.expiredBadge")}</span>
          </span>
          <p className="saved-expired-helper">{t("saved.expiredHelper")}</p>
        </div>
      )}

      <h3 className="discover-card-title">
        <button
          type="button"
          className="discover-title-btn"
          disabled={serverAiUnavailable}
          aria-describedby={serverAiUnavailable ? "server-ai-unavailable-notice" : undefined}
          onClick={() => onVerifySingle(card)}
        >
          <SafeHighlight text={card.title} keywords={card.matched_keywords} />
        </button>
      </h3>

      <p className="discover-card-excerpt">{card.excerpt}</p>

      {visibleChips.length > 0 && (
        <div className="discover-chips-row">
          {visibleChips.map((chip, idx) => (
            <span key={`${card.article_id}-kw-${idx}-${chip}`} className="discover-kw-chip">
              {chip}
            </span>
          ))}
          {overflowCount > 0 && <span className="discover-kw-chip">+{overflowCount}</span>}
        </div>
      )}

      <div className="discover-card-footer">
        {safeHref ? (
          <a
            href={safeHref}
            target="_blank"
            rel="noopener noreferrer"
            className="external-source-link"
            aria-label={t("discover.readOriginalAria", { title: card.title })}
          >
            <ExternalLink size={14} aria-hidden="true" />
            <span>{t("discover.sourceShort")}</span>
          </a>
        ) : (
          <span className="feed-domain">{card.source}</span>
        )}

        <div className="card-action-group">
          {saveButton}
          {shareButton}
          <button
            type="button"
            className="discover-verify-btn"
            data-testid={`discover-verify-${card.article_id}`}
            disabled={serverAiUnavailable}
            aria-describedby={serverAiUnavailable ? "server-ai-unavailable-notice" : undefined}
            onClick={() => onVerifySingle(card)}
          >
            <ShieldCheck size={14} aria-hidden="true" />
            <span>{t("discover.verify")}</span>
          </button>
        </div>
      </div>
    </article>
  );
}
