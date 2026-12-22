import { AlertCircle, ArrowLeft, Ban, RefreshCw, ShieldCheck, Square } from "lucide-react";
import type { BriefResult } from "../api/types.ts";
import { useI18n } from "../lib/i18n.ts";
import { getUserDefaultEngineLabel } from "../lib/llmProviders.ts";
import { formatErrorMessage } from "../lib/messages.ts";
import type { PipelineRunState } from "../lib/pipelineState.ts";
import { ZeroItemsState } from "./EmptyState.tsx";
import { PipelineStepper } from "./PipelineStepper.tsx";
import type { SaveableArticle } from "./SavedView.tsx";
import { ShareLinkControls } from "./ShareLinkControls.tsx";
import { SplitWorkbench } from "./SplitWorkbench.tsx";

export interface OwnedShareProps {
  runId: string;
  sharePath: string | null;
  warningAcknowledged: boolean;
  onAcknowledgeWarning: () => void;
  onCreateShare: (runId: string) => Promise<string | null>;
  onRevokeShare: (runId: string) => Promise<boolean>;
}

interface ArticleDetailViewProps {
  title: string;
  runState: PipelineRunState;
  displayedResult: BriefResult | null;
  staleSelectionError: boolean;
  canRetry: boolean;
  backLabel?: string;
  savedIds?: ReadonlySet<string>;
  ownedShare?: OwnedShareProps | null;
  onToggleSaveSource?: (article: SaveableArticle) => void;
  onShareSource?: (article: { title: string; url: string | null }) => void;
  onBackToDiscover: () => void;
  onBackAndRefreshDiscover: () => void;
  onRetryVerify: () => void;
  onCancelRun: () => void;
  onNotify: (message: string) => void;
}

export function ArticleDetailView({
  title,
  runState,
  displayedResult,
  staleSelectionError,
  canRetry,
  backLabel,
  savedIds,
  ownedShare = null,
  onToggleSaveSource,
  onShareSource,
  onBackToDiscover,
  onBackAndRefreshDiscover,
  onRetryVerify,
  onCancelRun,
  onNotify,
}: ArticleDetailViewProps) {
  const { lang, t } = useI18n();
  const isRunning = runState.phase === "running";

  return (
    <section
      className="view-section"
      data-testid="article-detail-view"
      aria-label={t("detail.viewAria")}
    >
      <div className="detail-header">
        <div className="detail-header-left">
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            data-testid="detail-back-btn"
            onClick={onBackToDiscover}
          >
            <ArrowLeft size={15} aria-hidden="true" />
            <span>{backLabel ?? t("detail.backToDiscover")}</span>
          </button>

          <h2 className="detail-title" data-testid="detail-title">
            {title}
          </h2>
        </div>

        <div className="source-tag-group">
          {isRunning ? (
            <button
              type="button"
              className="btn btn-danger btn-sm"
              data-testid="cancel-run-btn"
              onClick={onCancelRun}
            >
              <Square size={14} aria-hidden="true" />
              <span>{t("detail.cancelRun")}</span>
            </button>
          ) : displayedResult ? (
            <span
              className={`meta-badge ${displayedResult.verified ? "verified" : "warning"}`}
              data-testid="detail-verify-status"
            >
              <ShieldCheck size={13} aria-hidden="true" />
              <span>{displayedResult.verified ? t("detail.verified") : t("detail.unverified")}</span>
            </span>
          ) : null}
        </div>
      </div>

      <PipelineStepper state={runState} idleEngineLabel={getUserDefaultEngineLabel(lang)} />

      {runState.error && (
        <div role="alert" data-testid="error-banner" className="status-banner error">
          <AlertCircle
            size={18}
            style={{ flexShrink: 0, marginTop: "2px" }}
            aria-hidden="true"
          />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="source-tag-group" style={{ marginBottom: "4px" }}>
              <strong>{t("detail.failedTitle")}</strong>
              <span className="meta-badge contradicted" translate="no">
                {runState.error.code}
              </span>
              {runState.error.stage && (
                <span className="meta-badge ttl" translate="no">
                  {t("detail.stageLabel", { stage: runState.error.stage })}
                </span>
              )}
            </div>
            <p style={{ margin: "0 0 10px" }}>
              {staleSelectionError
                ? t("detail.staleSelection")
                : (runState.localValidationMessage ??
                  formatErrorMessage(
                    runState.error.code,
                    runState.error.message,
                    false,
                    runState.error.error_kind,
                    t,
                  ))}
            </p>
            <div className="source-tag-group">
              {staleSelectionError ? (
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  data-testid="detail-refresh-discover-btn"
                  onClick={onBackAndRefreshDiscover}
                >
                  <RefreshCw size={14} aria-hidden="true" />
                  <span>{t("detail.backAndRefresh")}</span>
                </button>
              ) : (
                canRetry && (
                  <button
                    type="button"
                    className="btn btn-sm"
                    data-testid="detail-retry-btn"
                    onClick={onRetryVerify}
                  >
                    <RefreshCw size={14} aria-hidden="true" />
                    <span>{t("common.retry")}</span>
                  </button>
                )
              )}
            </div>
          </div>
        </div>
      )}

      {runState.phase === "cancelled" && (
        <div
          role="status"
          aria-live="polite"
          data-testid="cancelled-banner"
          className="status-banner neutral"
        >
          <Ban size={18} style={{ flexShrink: 0, marginTop: "2px" }} aria-hidden="true" />
          <div style={{ flex: 1 }}>
            <span>{t("detail.cancelledMessage")}</span>
          </div>
          {canRetry && (
            <button
              type="button"
              className="btn btn-sm"
              data-testid="detail-retry-after-cancel-btn"
              onClick={onRetryVerify}
            >
              {t("common.retry")}
            </button>
          )}
        </div>
      )}

      {ownedShare && !isRunning && displayedResult && (
        <div className="detail-share-row" data-testid="detail-share-controls">
          <ShareLinkControls {...ownedShare} onNotify={onNotify} />
        </div>
      )}

      {displayedResult &&
        (displayedResult.items.length === 0 ? (
          <ZeroItemsState onAdjustFilters={onBackToDiscover} />
        ) : (
          <SplitWorkbench
            key={displayedResult.run_id}
            result={displayedResult}
            savedIds={savedIds}
            onToggleSaveSource={onToggleSaveSource}
            onShareSource={onShareSource}
            onNotify={onNotify}
          />
        ))}
    </section>
  );
}
