import {
  AlertCircle,
  BookmarkCheck,
  ExternalLink,
  Info,
  LogIn,
  RefreshCw,
  Share2,
  ShieldCheck,
} from "lucide-react";
import type { SavedArticle } from "../api/types.ts";
import { MAX_SELECTED_ARTICLES, formatRelativeTime } from "../lib/discover.ts";
import { useI18n } from "../lib/i18n.ts";
import { GUEST_SAVED_LIMIT } from "../lib/savedArticles.ts";
import type { GuestSavedEntry } from "../lib/savedArticles.ts";
import { safeHttpUrl } from "../lib/urls.ts";
import { DiscoverCard } from "./DiscoverCard.tsx";

export interface SaveableArticle {
  article_id: string;
  title: string;
  url: string;
  source: string;
}

export type ServerSavedState =
  | { kind: "loading" }
  | { kind: "ready"; items: SavedArticle[] }
  | { kind: "error"; message: string };

interface SavedViewProps {
  isSignedIn: boolean;
  authEnabled: boolean;
  serverState: ServerSavedState;
  guestEntries: readonly GuestSavedEntry[];
  savedIds: ReadonlySet<string>;
  selectedArticleIds: readonly string[];
  serverAiUnavailable: boolean;
  onRetryLoad: () => void;
  onOpenAuth: (trigger?: HTMLElement | null) => void;
  onToggleSave: (article: SaveableArticle) => void;
  onShareArticle: (article: { title: string; url: string | null }) => void;
  onToggleSelectArticle: (articleId: string) => void;
  onClearSelection: () => void;
  onVerifySingle: (article: { article_id: string; title: string }) => void;
  onVerifySelected: () => void;
}

function SavedSkeleton({ ariaLabel }: { ariaLabel: string }) {
  return (
    <div className="discover-grid" data-testid="saved-loading" aria-busy="true" aria-label={ariaLabel}>
      {Array.from({ length: 3 }, (_, index) => (
        <div key={index} className="discover-card" aria-hidden="true">
          <div className="skeleton-line" style={{ width: "50%", height: "14px" }} />
          <div className="skeleton-line" style={{ width: "90%", height: "20px" }} />
          <div className="skeleton-line" style={{ width: "75%", height: "14px" }} />
        </div>
      ))}
    </div>
  );
}

export function SavedView({
  isSignedIn,
  authEnabled,
  serverState,
  guestEntries,
  savedIds,
  selectedArticleIds,
  serverAiUnavailable,
  onRetryLoad,
  onOpenAuth,
  onToggleSave,
  onShareArticle,
  onToggleSelectArticle,
  onClearSelection,
  onVerifySingle,
  onVerifySelected,
}: SavedViewProps) {
  const { lang, t, formatDate } = useI18n();
  const selectedSet = new Set(selectedArticleIds);
  const atLimit = selectedArticleIds.length >= MAX_SELECTED_ARTICLES;

  return (
    <section className="view-section" data-testid="saved-view" aria-label={t("saved.viewAria")}>
      {!isSignedIn && (
        <div className="status-banner neutral saved-guest-banner" role="status" data-testid="saved-guest-banner">
          <Info size={18} style={{ flexShrink: 0, marginTop: "2px" }} aria-hidden="true" />
          <span style={{ flex: 1 }}>{t("saved.guestBanner")}</span>
          {authEnabled && (
            <button
              type="button"
              className="btn btn-primary btn-sm btn-touch"
              data-testid="saved-guest-signin-btn"
              onClick={(event) => onOpenAuth(event.currentTarget)}
            >
              <LogIn size={14} aria-hidden="true" />
              <span>{t("saved.guestSignInBtn")}</span>
            </button>
          )}
        </div>
      )}

      {!isSignedIn && guestEntries.length >= GUEST_SAVED_LIMIT && (
        <div className="status-banner warning" role="status" data-testid="saved-guest-cap-notice">
          <AlertCircle size={18} style={{ flexShrink: 0, marginTop: "2px" }} aria-hidden="true" />
          <span>{t("saved.guestAtCap")}</span>
        </div>
      )}

      {isSignedIn ? (
        <>
          {serverState.kind === "loading" && <SavedSkeleton ariaLabel={t("saved.loadingAria")} />}

          {serverState.kind === "error" && (
            <section role="alert" className="status-banner error" data-testid="saved-error">
              <AlertCircle size={18} style={{ flexShrink: 0, marginTop: "2px" }} aria-hidden="true" />
              <div style={{ flex: 1, minWidth: 0 }}>
                <strong>{t("saved.errorTitle")}</strong>
                <p style={{ margin: "4px 0 10px" }}>{serverState.message}</p>
                <button
                  type="button"
                  className="btn btn-sm btn-touch"
                  data-testid="saved-retry-btn"
                  onClick={onRetryLoad}
                >
                  <RefreshCw size={14} aria-hidden="true" />
                  <span>{t("common.retry")}</span>
                </button>
              </div>
            </section>
          )}

          {serverState.kind === "ready" &&
            (serverState.items.length === 0 ? (
              <section className="editorial-surface article-card" data-testid="saved-empty">
                <h2 className="article-headline">{t("saved.emptyTitle")}</h2>
                <p className="feed-desc">{t("saved.emptyDesc")}</p>
              </section>
            ) : (
              <div className="discover-grid" data-testid="saved-grid" aria-live="polite">
                {serverState.items.map((item) => (
                  <DiscoverCard
                    key={item.article_id}
                    card={item}
                    variant="grid"
                    selected={selectedSet.has(item.article_id)}
                    selectionDisabled={atLimit}
                    serverAiUnavailable={serverAiUnavailable}
                    saved={savedIds.has(item.article_id)}
                    expired={item.expired}
                    onToggleSelect={onToggleSelectArticle}
                    onVerifySingle={onVerifySingle}
                    onToggleSave={onToggleSave}
                    onShare={onShareArticle}
                  />
                ))}
              </div>
            ))}
        </>
      ) : guestEntries.length === 0 ? (
        <section className="editorial-surface article-card" data-testid="saved-empty">
          <h2 className="article-headline">{t("saved.emptyTitle")}</h2>
          <p className="feed-desc">{t("saved.emptyDesc")}</p>
        </section>
      ) : (
        <div className="discover-grid" data-testid="saved-grid" aria-live="polite">
          {guestEntries.map((entry) => {
            const safeHref = safeHttpUrl(entry.url);
            const selected = selectedSet.has(entry.article_id);
            return (
              <article
                key={entry.article_id}
                className={`discover-card${selected ? " is-selected" : ""}`}
                data-testid={`saved-guest-card-${entry.article_id}`}
                data-article-id={entry.article_id}
              >
                <div className="discover-card-head">
                  <div className="discover-card-meta">
                    <span className="discover-source-name">{entry.source}</span>
                    <span aria-hidden="true">·</span>
                    <time dateTime={entry.saved_at} title={formatDate(entry.saved_at)}>
                      {t("saved.savedAtLabel", { time: formatRelativeTime(entry.saved_at, lang) })}
                    </time>
                  </div>

                  <label
                    className="discover-select-label"
                    aria-label={t("discover.selectArticleAria", { title: entry.title })}
                  >
                    <input
                      type="checkbox"
                      className="discover-checkbox"
                      data-testid={`saved-select-${entry.article_id}`}
                      checked={selected}
                      disabled={!selected && atLimit}
                      onChange={() => onToggleSelectArticle(entry.article_id)}
                    />
                  </label>
                </div>

                <h3 className="discover-card-title">
                  <button
                    type="button"
                    className="discover-title-btn"
                    disabled={serverAiUnavailable}
                    aria-describedby={serverAiUnavailable ? "server-ai-unavailable-notice" : undefined}
                    onClick={() => onVerifySingle(entry)}
                  >
                    {entry.title}
                  </button>
                </h3>

                <div className="discover-card-footer">
                  {safeHref ? (
                    <a
                      href={safeHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="external-source-link"
                      aria-label={t("discover.readOriginalAria", { title: entry.title })}
                    >
                      <ExternalLink size={14} aria-hidden="true" />
                      <span>{t("discover.sourceShort")}</span>
                    </a>
                  ) : (
                    <span className="feed-domain">{entry.source}</span>
                  )}

                  <div className="card-action-group">
                    <button
                      type="button"
                      className="icon-action-btn is-saved"
                      data-testid={`saved-remove-${entry.article_id}`}
                      aria-pressed="true"
                      aria-label={t("saved.removeAria", { title: entry.title })}
                      onClick={() => onToggleSave(entry)}
                    >
                      <BookmarkCheck size={16} aria-hidden="true" />
                      <span className="action-btn-text">{t("saved.removeBtn")}</span>
                    </button>

                    <button
                      type="button"
                      className="icon-action-btn"
                      data-testid={`saved-share-${entry.article_id}`}
                      aria-label={t("share.articleAria", { title: entry.title })}
                      onClick={() => onShareArticle({ title: entry.title, url: entry.url })}
                    >
                      <Share2 size={16} aria-hidden="true" />
                      <span className="action-btn-text">{t("share.button")}</span>
                    </button>

                    <button
                      type="button"
                      className="discover-verify-btn"
                      data-testid={`saved-verify-${entry.article_id}`}
                      disabled={serverAiUnavailable}
                      aria-describedby={serverAiUnavailable ? "server-ai-unavailable-notice" : undefined}
                      onClick={() => onVerifySingle(entry)}
                    >
                      <ShieldCheck size={14} aria-hidden="true" />
                      <span>{t("saved.verify0Based")}</span>
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {selectedArticleIds.length > 0 && (
        <div
          className="basket-floating-bar"
          data-testid="saved-basket-bar"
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
              className="btn btn-sm btn-ghost btn-touch"
              data-testid="saved-clear-selection-btn"
              onClick={onClearSelection}
            >
              {t("discover.clearSelection")}
            </button>
          </div>
          <button
            type="button"
            className="btn btn-primary btn-sm btn-touch"
            data-testid="saved-verify-selected-btn"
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
