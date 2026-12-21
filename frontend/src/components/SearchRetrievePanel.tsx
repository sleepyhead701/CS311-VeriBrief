import {
  AlertCircle,
  Bookmark,
  BookmarkCheck,
  Loader2,
  RefreshCw,
  Search,
  Share2,
  ShieldCheck,
  X,
} from "lucide-react";
import { useEffect, useRef } from "react";
import type { FormEvent, KeyboardEvent, RefObject } from "react";
import type { DiscoverTopic, RetrieveHit, RetrieveResponse } from "../api/types.ts";
import {
  DISCOVER_TOPIC_PILLS,
  MAX_SELECTED_ARTICLES,
  formatRelativeTime,
} from "../lib/discover.ts";
import { useI18n } from "../lib/i18n.ts";
import { SafeHighlight } from "./SafeHighlight.tsx";
import type { SaveableArticle } from "./SavedView.tsx";

export interface SearchState {
  query: string;
  topic: DiscoverTopic;
  days: number;
  loading: boolean;
  response: RetrieveResponse | null;
  error: {
    code: string;
    stage: string | null;
    errorKind: string | null;
    message: string;
  } | null;
}

interface SearchRetrievePanelProps {
  open: boolean;
  modal: boolean;
  profileReady: boolean;
  profileNotice?: string | null;
  state: SearchState;
  selectedArticleIds: readonly string[];
  savedIds?: ReadonlySet<string>;
  serverAiUnavailable: boolean;
  devMode: boolean;
  returnFocusRef: RefObject<HTMLElement | null>;
  fallbackFocusRef: RefObject<HTMLElement | null>;
  onQueryChange: (query: string) => void;
  onTopicChange: (topic: DiscoverTopic) => void;
  onDaysChange: (days: number) => void;
  onSubmitSearch: () => void;
  onToggleSelectArticle: (articleId: string) => void;
  onClearSelection: () => void;
  onVerifySingle: (hit: RetrieveHit) => void;
  onVerifySelected: () => void;
  onToggleSave?: (article: SaveableArticle) => void;
  onShareArticle?: (article: { title: string; url: string | null }) => void;
  onClose: () => void;
}

export function SearchRetrievePanel({
  open,
  modal,
  profileReady,
  profileNotice,
  state,
  selectedArticleIds,
  savedIds,
  serverAiUnavailable,
  devMode,
  returnFocusRef,
  fallbackFocusRef,
  onQueryChange,
  onTopicChange,
  onDaysChange,
  onSubmitSearch,
  onToggleSelectArticle,
  onClearSelection,
  onVerifySingle,
  onVerifySelected,
  onToggleSave,
  onShareArticle,
  onClose,
}: SearchRetrievePanelProps) {
  const { lang, t, formatDate } = useI18n();
  const inputRef = useRef<HTMLInputElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const wasOpenRef = useRef(false);

  useEffect(() => {
    const wasOpen = wasOpenRef.current;
    wasOpenRef.current = open;
    if (open && !wasOpen) {
      const frame = requestAnimationFrame(() => inputRef.current?.focus());
      return () => cancelAnimationFrame(frame);
    }
    if (!open && wasOpen) {
      const target = [returnFocusRef.current, fallbackFocusRef.current].find(
        (node) => node?.isConnected && !node.closest("[inert]") && node.getClientRects().length > 0,
      );
      target?.focus();
    }
  }, [open, returnFocusRef, fallbackFocusRef]);

  useEffect(() => {
    if (open && modal && !panelRef.current?.contains(document.activeElement)) inputRef.current?.focus();
  }, [open, modal]);

  if (!open) return null;

  const selectedSet = new Set(selectedArticleIds);
  const atLimit = selectedArticleIds.length >= MAX_SELECTED_ARTICLES;

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    onSubmitSearch();
  };

  const handleOverlayKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onClose();
    }
    if (event.key !== "Tab") return;
    const controls = [...event.currentTarget.querySelectorAll<HTMLElement>("a[href], button, input, select")]
      .filter((element) => !element.matches(":disabled") && element.tabIndex >= 0 && element.getClientRects().length > 0);
    const first = controls[0];
    const last = controls.at(-1);
    if (event.target === (event.shiftKey ? first : last)) {
      event.preventDefault();
      (event.shiftKey ? last : first)?.focus();
    }
  };

  return (
    <aside
      ref={panelRef}
      className="search-panel"
      data-testid="search-panel"
      role={modal ? "dialog" : undefined}
      aria-modal={modal || undefined}
      aria-label={t("search.panelAria")}
      onKeyDown={modal ? handleOverlayKeyDown : undefined}
    >
      <div className="search-panel-header">
        <h2 className="search-panel-title">{t("search.title")}</h2>
        <button
          type="button"
          className="btn btn-sm btn-ghost"
          data-testid="search-panel-close"
          aria-label={t("search.closeAria")}
          onClick={onClose}
        >
          <X size={16} aria-hidden="true" />
        </button>
      </div>

      <form className="search-form" onSubmit={handleSubmit} data-testid="search-form">
        <div className="search-input-row">
          <div className="search-input-wrap">
            <input
              ref={inputRef}
              type="text"
              role="searchbox"
              enterKeyHint="search"
              className="glass-input"
              data-testid="search-query-input"
              maxLength={500}
              value={state.query}
              onChange={(event) => onQueryChange(event.target.value)}
              placeholder={t("search.queryPlaceholder")}
              aria-label={t("search.queryAria")}
            />
            {state.query.length > 0 && (
              <button
                type="button"
                className="search-clear-btn"
                data-testid="search-clear-input-btn"
                aria-label={t("search.clearQueryAria")}
                onClick={() => {
                  onQueryChange("");
                  inputRef.current?.focus();
                }}
              >
                <X size={14} aria-hidden="true" />
              </button>
            )}
          </div>

          <button
            type="submit"
            className="btn btn-primary btn-sm"
            data-testid="search-submit-btn"
            disabled={!profileReady || state.loading || state.query.trim().length === 0}
          >
            <Search size={14} aria-hidden="true" />
            <span>{t("search.submit")}</span>
          </button>
        </div>

        {profileNotice && <p role="status" className="probe-result err">{profileNotice}</p>}

        <div className="search-filters-row">
          <select
            className="glass-select"
            data-testid="search-topic-select"
            aria-label={t("search.topicSelectAria")}
            value={state.topic}
            onChange={(event) => onTopicChange(event.target.value as DiscoverTopic)}
          >
            {DISCOVER_TOPIC_PILLS.map((pill) => (
              <option key={pill.id} value={pill.id}>
                {t(pill.labelKey)}
              </option>
            ))}
          </select>

          <select
            className="glass-select"
            data-testid="search-days-select"
            aria-label={t("search.daysSelectAria")}
            value={state.days}
            onChange={(event) => onDaysChange(Number(event.target.value))}
          >
            <option value={7}>{t("search.days7")}</option>
            <option value={30}>{t("search.days30")}</option>
            <option value={90}>{t("search.days90")}</option>
          </select>
        </div>
      </form>

      <div className="search-body" aria-live="polite">
        {state.loading && (
          <div className="editorial-subtle" style={{ padding: "14px" }} data-testid="search-loading">
            <div className="source-tag-group" style={{ marginBottom: "8px" }}>
              <Loader2 size={15} className="animate-spin motion-reduce:animate-none" aria-hidden="true" />
              <strong>{t("search.loadingTitle")}</strong>
            </div>
            <p className="feed-desc" style={{ margin: "0 0 4px" }}>
              {t("search.loadingStep1")}
            </p>
            <p className="feed-desc" style={{ margin: 0 }}>
              {t("search.loadingStep2")}
            </p>
          </div>
        )}

        {!state.loading && state.error && (
          <div role="alert" className="status-banner error" data-testid="search-error">
            <AlertCircle size={18} style={{ flexShrink: 0, marginTop: "2px" }} aria-hidden="true" />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="source-tag-group" style={{ marginBottom: "4px" }}>
                <strong>{t("search.failedTitle")}</strong>
                <span className="meta-badge contradicted" translate="no">
                  {state.error.code}
                </span>
                {state.error.stage && (
                  <span className="meta-badge ttl" translate="no">
                    {state.error.stage}
                  </span>
                )}
              </div>
              <p style={{ margin: "0 0 8px" }}>{state.error.message}</p>
              {devMode && state.error.code === "option_unavailable" && (
                <p className="feed-domain" style={{ margin: "0 0 8px" }}>
                  {t("search.devTipOptionUnavailable")}
                </p>
              )}
              <button
                type="button"
                className="btn btn-sm"
                data-testid="search-retry-btn"
                onClick={onSubmitSearch}
              >
                <RefreshCw size={14} aria-hidden="true" />
                <span>{t("common.retry")}</span>
              </button>
            </div>
          </div>
        )}

        {!state.loading && !state.error && state.response && (
          <>
            <div
              className="search-meta-strip"
              data-testid="search-meta"
              data-run-mode={state.response.run_mode}
              data-reranked={String(state.response.reranked)}
            >
              <span>
                {t("search.metaCandidates", {
                  count: state.response.candidates_considered,
                  mode: state.response.reranked
                    ? t("search.metaRerankedAi")
                    : t("search.metaLocalMatch"),
                })}
              </span>
              <span className="meta-badge ttl" translate="no">
                {state.response.run_mode}
              </span>
            </div>

            {state.response.items.length === 0 ? (
              <div className="editorial-subtle" style={{ padding: "16px" }} data-testid="search-empty">
                <p className="feed-desc" style={{ margin: 0 }}>
                  {t("search.emptyQuery", { query: state.response.query })}
                </p>
              </div>
            ) : (
              state.response.items.map((hit) => {
                const selected = selectedSet.has(hit.article_id);
                const isSaved = savedIds?.has(hit.article_id) ?? false;
                const scorePercent = Math.round(
                  Math.max(0, Math.min(1, hit.rerank_score ?? hit.local_score)) * 100,
                );
                return (
                  <article
                    key={hit.article_id}
                    className={`search-hit-card${selected ? " is-selected" : ""}`}
                    data-testid={`search-hit-${hit.article_id}`}
                  >
                    <div className="discover-card-head">
                      <label
                        className="discover-select-label"
                        style={{ margin: "-10px 0 -10px -10px" }}
                        aria-label={t("search.selectHitAria", { title: hit.title })}
                      >
                        <input
                          type="checkbox"
                          className="discover-checkbox"
                          data-testid={`search-select-${hit.article_id}`}
                          checked={selected}
                          disabled={!selected && atLimit}
                          onChange={() => onToggleSelectArticle(hit.article_id)}
                        />
                      </label>

                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div className="discover-card-meta">
                          <span className="discover-source-name">{hit.source}</span>
                          <span aria-hidden="true">·</span>
                          <time
                            dateTime={hit.published_at}
                            title={formatDate(hit.published_at)}
                          >
                            {formatRelativeTime(hit.published_at, lang)}
                          </time>
                          <span className="meta-badge verified" translate="no">
                            {scorePercent}%
                          </span>
                        </div>
                        <h3 className="discover-card-title" style={{ marginTop: "4px" }}>
                          <SafeHighlight text={hit.title} keywords={hit.matched_keywords} />
                        </h3>
                      </div>
                    </div>

                    {hit.reason && (
                      <div
                        className="search-hit-reason"
                        data-testid={`search-reason-${hit.article_id}`}
                      >
                        <span className="search-hit-reason-label">{t("search.matchReasonLabel")}</span>
                        <span>{hit.reason}</span>
                      </div>
                    )}

                    <div className="search-hit-actions">
                      {onToggleSave && (
                        <button
                          type="button"
                          className={`icon-action-btn${isSaved ? " is-saved" : ""}`}
                          data-testid={`search-save-${hit.article_id}`}
                          aria-pressed={isSaved}
                          aria-label={
                            isSaved
                              ? t("saved.removeAria", { title: hit.title })
                              : t("saved.addAria", { title: hit.title })
                          }
                          onClick={() =>
                            onToggleSave({
                              article_id: hit.article_id,
                              title: hit.title,
                              url: hit.url,
                              source: hit.source,
                            })
                          }
                        >
                          {isSaved ? (
                            <BookmarkCheck size={15} aria-hidden="true" />
                          ) : (
                            <Bookmark size={15} aria-hidden="true" />
                          )}
                          <span className="action-btn-text">
                            {isSaved ? t("saved.saved") : t("saved.save")}
                          </span>
                        </button>
                      )}

                      {onShareArticle && (
                        <button
                          type="button"
                          className="icon-action-btn"
                          data-testid={`search-share-${hit.article_id}`}
                          aria-label={t("share.articleAria", { title: hit.title })}
                          onClick={() => onShareArticle({ title: hit.title, url: hit.url })}
                        >
                          <Share2 size={15} aria-hidden="true" />
                          <span className="action-btn-text">{t("share.button")}</span>
                        </button>
                      )}

                      <button
                        type="button"
                        className="btn btn-sm btn-ghost"
                        data-testid={`search-verify-single-${hit.article_id}`}
                        disabled={serverAiUnavailable}
                        aria-describedby={
                          serverAiUnavailable ? "server-ai-unavailable-notice" : undefined
                        }
                        onClick={() => onVerifySingle(hit)}
                      >
                        <ShieldCheck size={14} aria-hidden="true" />
                        <span>{t("discover.verify")}</span>
                      </button>
                    </div>
                  </article>
                );
              })
            )}
          </>
        )}

        {!state.loading && !state.error && !state.response && (
          <div className="editorial-subtle" style={{ padding: "16px" }}>
            <p className="feed-desc" style={{ margin: 0 }}>
              {t("search.introHelp")}
            </p>
          </div>
        )}
      </div>

      <div className="search-tray" data-testid="search-selection-tray">
        <div className="search-tray-row">
          <span style={{ fontSize: "13px", fontWeight: 600 }}>
            {t("discover.basketCount", {
              count: selectedArticleIds.length,
              max: MAX_SELECTED_ARTICLES,
            })}
          </span>
          {selectedArticleIds.length > 0 && (
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              data-testid="search-clear-selection-btn"
              onClick={onClearSelection}
            >
              {t("discover.clearSelection")}
            </button>
          )}
        </div>
        {atLimit && (
          <span className="feed-domain">{t("search.maxSelectedHint")}</span>
        )}
        <button
          type="button"
          className="btn btn-primary"
          data-testid="search-verify-selected-btn"
          disabled={selectedArticleIds.length === 0 || serverAiUnavailable}
          aria-describedby={serverAiUnavailable ? "server-ai-unavailable-notice" : undefined}
          onClick={onVerifySelected}
        >
          <ShieldCheck size={16} aria-hidden="true" />
          <span>{t("discover.verifyAndSummarize")}</span>
        </button>
      </div>
    </aside>
  );
}
