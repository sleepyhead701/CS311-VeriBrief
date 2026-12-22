import { Bookmark, BookmarkCheck, BookOpen, Clock, ExternalLink, Share2 } from "lucide-react";
import { useEffect, useRef } from "react";
import type { SourceView } from "../api/types.ts";
import { useI18n } from "../lib/i18n.ts";
import { ORIGIN_LABEL_KEYS } from "../lib/messages.ts";
import { handleRovingTabKeyDown } from "../lib/rovingTab.ts";
import { safeHttpUrl } from "../lib/urls.ts";
import type { ActiveCitation } from "./DigestItemCard.tsx";
import { SafeHighlight } from "./SafeHighlight.tsx";
import type { SaveableArticle } from "./SavedView.tsx";

interface SourcePaneProps {
  sources: SourceView[];
  selectedArticleId: string | null;
  onSelectArticle: (articleId: string) => void;
  activeCitation: ActiveCitation | null;
  fallbackQuotesByArticle: ReadonlyMap<string, string[]>;
  highlightKeywords?: readonly string[];
  readOnly?: boolean;
  savedIds?: ReadonlySet<string>;
  onToggleSaveSource?: (article: SaveableArticle) => void;
  onShareSource?: (article: { title: string; url: string | null }) => void;
}

export function SourcePane({
  sources,
  selectedArticleId,
  onSelectArticle,
  activeCitation,
  fallbackQuotesByArticle,
  highlightKeywords = [],
  readOnly = false,
  savedIds,
  onToggleSaveSource,
  onShareSource,
}: SourcePaneProps) {
  const { t, formatDate } = useI18n();
  const scrollRef = useRef<HTMLDivElement>(null);
  const tablistRef = useRef<HTMLDivElement>(null);

  const activeSource =
    sources.find((item) => item.article_id === selectedArticleId) ?? sources[0] ?? null;

  useEffect(() => {
    const list = tablistRef.current;
    const activeTabEl = list?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (!list || !activeTabEl) return;
    const elLeft = activeTabEl.offsetLeft;
    const elRight = elLeft + activeTabEl.offsetWidth;
    if (elLeft < list.scrollLeft) {
      list.scrollLeft = elLeft;
    } else if (elRight > list.scrollLeft + list.clientWidth) {
      list.scrollLeft = elRight - list.clientWidth;
    }
  }, [activeSource?.article_id]);

  useEffect(() => {
    if (!activeCitation || !activeSource) return;
    if (activeSource.article_id !== activeCitation.articleId || activeSource.source_expired) {
      return;
    }
    const root = scrollRef.current;
    if (!root) return;
    const target = root.querySelector<HTMLElement>(
      `[data-sentence-id="${activeCitation.sentenceId}"]`,
    );
    if (!target || typeof target.scrollIntoView !== "function") return;

    const reducedMotion =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    target.scrollIntoView({
      behavior: reducedMotion ? "auto" : "smooth",
      block: "center",
    });
  }, [activeCitation, activeSource]);

  if (!activeSource) {
    return (
      <aside
        className="glass-surface source-pane"
        data-testid="source-pane"
        aria-label={t("workbench.sourcePaneAria")}
      >
        <div className="source-pane-head">
          <h2 className="source-doc-title">{t("workbench.noSourceTitle")}</h2>
          <div className="source-doc-meta">
            <BookOpen size={14} aria-hidden="true" />
            <span>{t("workbench.noSourceDesc")}</span>
          </div>
        </div>
      </aside>
    );
  }

  const safeHref = safeHttpUrl(activeSource.url);
  const expiredQuotes =
    activeCitation && activeCitation.articleId === activeSource.article_id
      ? [activeCitation.quote]
      : (fallbackQuotesByArticle.get(activeSource.article_id) ?? []);

  const isWebSource = activeSource.origin_type === "web";
  const showSourceActions = !readOnly && isWebSource && (Boolean(onToggleSaveSource) || Boolean(onShareSource));
  const isSaved = savedIds?.has(activeSource.article_id) ?? false;
  const displayTitle = activeSource.title || activeSource.source || t("workbench.sourceDocFallback");

  return (
    <aside
      className="glass-surface source-pane"
      data-testid="source-pane"
      aria-label={t("workbench.sourcePaneAria")}
    >
      <div className="source-pane-head">
        {sources.length > 0 && (
          <div
            ref={tablistRef}
            className="source-switcher"
            role="tablist"
            aria-label={t("workbench.sourceSwitcherAria")}
            data-testid="source-switcher"
          >
            {sources.map((src, index) => {
              const selected = src.article_id === activeSource.article_id;
              return (
                <button
                  key={src.article_id}
                  type="button"
                  role="tab"
                  tabIndex={selected ? 0 : -1}
                  aria-selected={selected}
                  data-testid={`source-tab-${src.article_id}`}
                  className={`source-tab${selected ? " active" : ""}`}
                  onClick={() => onSelectArticle(src.article_id)}
                  onKeyDown={(event) =>
                    handleRovingTabKeyDown(event, index, sources.length, (nextIndex) => {
                      const nextSource = sources[nextIndex];
                      if (nextSource) {
                        onSelectArticle(nextSource.article_id);
                      }
                    })
                  }
                >
                  {index + 1}. {src.source || src.title || src.article_id}
                </button>
              );
            })}
          </div>
        )}

        <div className="source-pane-title-row">
          <h2 className="source-doc-title">{displayTitle}</h2>
          {showSourceActions && (
            <div className="card-action-group" data-testid="source-pane-actions">
              {onToggleSaveSource && (
                <button
                  type="button"
                  className={`icon-action-btn${isSaved ? " is-saved" : ""}`}
                  data-testid={`source-save-${activeSource.article_id}`}
                  aria-pressed={isSaved}
                  aria-label={
                    isSaved
                      ? t("saved.removeAria", { title: displayTitle })
                      : t("saved.addAria", { title: displayTitle })
                  }
                  onClick={() =>
                    onToggleSaveSource({
                      article_id: activeSource.article_id,
                      title: displayTitle,
                      url: activeSource.url,
                      source: activeSource.source || displayTitle,
                    })
                  }
                >
                  {isSaved ? (
                    <BookmarkCheck size={16} aria-hidden="true" />
                  ) : (
                    <Bookmark size={16} aria-hidden="true" />
                  )}
                  <span className="action-btn-text">{isSaved ? t("saved.saved") : t("saved.save")}</span>
                </button>
              )}

              {onShareSource && (
                <button
                  type="button"
                  className="icon-action-btn"
                  data-testid={`source-share-${activeSource.article_id}`}
                  aria-label={t("share.articleAria", { title: displayTitle })}
                  onClick={() => onShareSource({ title: displayTitle, url: activeSource.url })}
                >
                  <Share2 size={16} aria-hidden="true" />
                  <span className="action-btn-text">{t("share.button")}</span>
                </button>
              )}
            </div>
          )}
        </div>

        <div className="source-doc-meta">
          {safeHref ? (
            <a
              href={safeHref}
              target="_blank"
              rel="noopener noreferrer"
              className="external-source-link"
              data-testid="source-pane-external-link"
            >
              <span>{activeSource.source || safeHref}</span>
              <ExternalLink size={13} style={{ flexShrink: 0 }} aria-hidden="true" />
            </a>
          ) : (
            <span className="wrap-anywhere">
              {activeSource.source ||
                (activeSource.origin_type
                  ? t(ORIGIN_LABEL_KEYS[activeSource.origin_type])
                  : t("workbench.internalOriginFallback"))}
            </span>
          )}
          <span aria-hidden="true">·</span>
          <span translate="no">{activeSource.article_id}</span>
          {activeSource.published_at && (
            <>
              <span aria-hidden="true">·</span>
              <span>{formatDate(activeSource.published_at)}</span>
            </>
          )}
        </div>
      </div>

      <div
        ref={scrollRef}
        className="sentences-scroll"
        data-testid={`source-${activeSource.article_id}`}
      >
        {activeSource.source_expired ? (
          <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
            <div className="warning-row" role="status">
              <Clock size={15} style={{ flexShrink: 0, marginTop: "2px" }} aria-hidden="true" />
              <span>{t("workbench.expiredNotice")}</span>
            </div>
            {expiredQuotes.length > 0 ? (
              expiredQuotes.map((quote, idx) => (
                <blockquote key={`exp-${idx}`} className="contra-quote">
                  “{quote}”
                </blockquote>
              ))
            ) : (
              <p className="feed-desc">{t("workbench.expiredFallbackHint")}</p>
            )}
          </div>
        ) : (
          activeSource.source_sentences.map((sentence) => {
            const isActive =
              activeCitation !== null &&
              activeCitation.articleId === activeSource.article_id &&
              activeCitation.sentenceId === sentence.sentence_id;

            const activeCls = isActive
              ? activeCitation.verdict === "contradicted"
                ? " is-contra-active cite-pulse"
                : " is-active cite-pulse"
              : "";

            return (
              <div
                key={`${activeSource.article_id}-${sentence.sentence_id}-${isActive ? activeCitation.nonce : "idle"}`}
                data-source-id={activeSource.article_id}
                data-sentence-id={sentence.sentence_id}
                data-active={isActive ? "true" : undefined}
                aria-current={isActive ? "true" : undefined}
                className={`sentence-row${activeCls}`}
              >
                <span className="sentence-id-tag" translate="no">
                  #{sentence.sentence_id}
                </span>
                <p className="sentence-text">
                  <SafeHighlight text={sentence.text} keywords={highlightKeywords} />
                </p>
              </div>
            );
          })
        )}
      </div>
    </aside>
  );
}
