import { AlertCircle, Clock, Cloud, Loader2, RefreshCw, RotateCcw, X } from "lucide-react";
import { useState } from "react";
import type { RunSummary } from "../api/types.ts";
import { DEFAULT_DISCOVER_PROFILE, DEFAULT_PROFILE_SELECTION, profileSelectionKey } from "../lib/discover.ts";
import type { ProfileSelection } from "../lib/discover.ts";
import { useI18n } from "../lib/i18n.ts";
import type { MessageKey } from "../lib/i18n.ts";
import { getUserDefaultEngineLabel } from "../lib/llmProviders.ts";
import { formatDateTime, formatDurationMs } from "../lib/messages.ts";
import type { ProfileDetails, SessionRunRecord, UserProfile } from "../lib/presets.ts";
import { PROFILE_TOPIC_LENGTH, PROFILE_TOPIC_LIMIT, profileListIssue, profileRepairNotice } from "../lib/profileLimits.ts";
import { ShareLinkControls } from "./ShareLinkControls.tsx";
import { SlidingTabs } from "./SlidingTabs.tsx";

type ProfileSubTab = "profiles" | "history";

interface ProfileHistoryViewProps {
  profiles: readonly UserProfile[];
  activeSelection: ProfileSelection;
  profileReady: boolean;
  history: readonly SessionRunRecord[];
  isSignedIn?: boolean;
  syncing?: boolean;
  syncError?: string | null;
  serverRuns?: readonly RunSummary[];
  nextCursor?: string | null;
  loadingRuns?: boolean;
  loadingMoreRuns?: boolean;
  runsError?: string | null;
  restoringRunId?: string | null;
  onRetrySync?: () => void;
  onRefreshRuns?: () => void;
  onLoadMoreRuns?: () => void;
  onRestoreServerRun?: (runId: string) => void;
  shareControls?: {
    warningAcknowledged: boolean;
    onAcknowledgeWarning: () => void;
    onCreateShare: (runId: string) => Promise<string | null>;
    onRevokeShare: (runId: string) => Promise<boolean>;
  };
  onSelectProfile: (selection: ProfileSelection) => void;
  onRepairProfile: (selection: ProfileSelection, trigger: HTMLElement) => void;
  onUpdateProfile: (selection: ProfileSelection, updater: (prev: ProfileDetails) => ProfileDetails) => Promise<boolean>;
  onRestoreHistoryRun: (record: SessionRunRecord) => void;
  onNotify: (message: string) => void;
}

const RUN_STATUS_LABELS: Record<string, { labelKey: MessageKey; badgeClass: string }> = {
  completed: { labelKey: "history.status.completed", badgeClass: "meta-badge verified" },
  running: { labelKey: "history.status.running", badgeClass: "meta-badge ttl" },
  cancelled: { labelKey: "history.status.cancelled", badgeClass: "meta-badge warning" },
  failed: { labelKey: "history.status.failed", badgeClass: "meta-badge contradicted" },
};

export function ProfileHistoryView({
  profiles,
  activeSelection,
  profileReady,
  history,
  isSignedIn = false,
  syncing = false,
  syncError = null,
  serverRuns = [],
  nextCursor = null,
  loadingRuns = false,
  loadingMoreRuns = false,
  runsError = null,
  restoringRunId = null,
  onRetrySync,
  onRefreshRuns,
  onLoadMoreRuns,
  onRestoreServerRun,
  shareControls,
  onSelectProfile,
  onRepairProfile,
  onUpdateProfile,
  onRestoreHistoryRun,
  onNotify,
}: ProfileHistoryViewProps) {
  const { lang, t } = useI18n();
  const [subTab, setSubTab] = useState<ProfileSubTab>("profiles");
  const [interestInputs, setInterestInputs] = useState<Record<string, string>>({});
  const [excludeInputs, setExcludeInputs] = useState<Record<string, string>>({});

  const addInterest = async (selection: ProfileSelection) => {
    const key = profileSelectionKey(selection);
    const val = (interestInputs[key] ?? "").trim();
    if (!val || !profileReady) return;
    if (Array.from(val).length > PROFILE_TOPIC_LENGTH) {
      onNotify(t("profile.topicTooLong", { limit: PROFILE_TOPIC_LENGTH }));
      return;
    }
    const accepted = await onUpdateProfile(selection, (prev) => {
      if (prev.interests.includes(val)) return prev;
      return { ...prev, interests: [...prev.interests, val] };
    });
    if (!accepted) return;
    setInterestInputs((prev) => ({ ...prev, [key]: "" }));
    onNotify(t("profile.addedInterestToast", { val }));
  };

  const addExclude = async (selection: ProfileSelection) => {
    const key = profileSelectionKey(selection);
    const val = (excludeInputs[key] ?? "").trim();
    if (!val || !profileReady) return;
    if (Array.from(val).length > PROFILE_TOPIC_LENGTH) {
      onNotify(t("profile.excludeTooLong", { limit: PROFILE_TOPIC_LENGTH }));
      return;
    }
    const accepted = await onUpdateProfile(selection, (prev) => {
      if (prev.excludes.includes(val)) return prev;
      return { ...prev, excludes: [...prev.excludes, val] };
    });
    if (!accepted) return;
    setExcludeInputs((prev) => ({ ...prev, [key]: "" }));
    onNotify(t("profile.addedExcludeToast", { val }));
  };

  const historyTabLabel = t("profile.tabHistory", {
    count: isSignedIn ? `${serverRuns.length}${nextCursor ? "+" : ""}` : history.length,
  });
  const allLabel = t("common.all");
  const activeKey = profileSelectionKey(activeSelection);
  const cards = [
    { profile: DEFAULT_DISCOVER_PROFILE, selection: DEFAULT_PROFILE_SELECTION },
    ...profiles.map((profile) => ({ profile, selection: { kind: "saved" as const, id: profile.id } })),
  ];

  return (
    <section
      className="view-section"
      data-testid="profile-history-view"
      aria-label={t("profile.viewAria")}
    >
      <div className="digest-toolbar">
        <SlidingTabs<ProfileSubTab>
          ariaLabel={t("profile.subTabsAria")}
          testId="profile-sub-tabs"
          value={subTab}
          onChange={setSubTab}
          items={[
            { id: "profiles", label: t("profile.tabProfiles"), testId: "profile-tab-profiles" },
            {
              id: "history",
              label: historyTabLabel,
              testId: "profile-tab-history",
            },
          ]}
        />

        {isSignedIn && (
          <div className="source-tag-group">
            <span className="meta-badge verified" data-testid="profile-sync-badge">
              {syncing ? (
                <Loader2 size={13} className="animate-spin motion-reduce:animate-none" aria-hidden="true" />
              ) : (
                <Cloud size={13} aria-hidden="true" />
              )}
              <span>{syncing ? t("profile.syncing") : t("profile.synced")}</span>
            </span>
            {subTab === "history" && onRefreshRuns && (
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                data-testid="history-refresh-btn"
                disabled={loadingRuns}
                onClick={onRefreshRuns}
              >
                <RefreshCw size={14} aria-hidden="true" />
                <span>{t("common.refresh")}</span>
              </button>
            )}
          </div>
        )}
      </div>

      {isSignedIn && syncError && subTab === "profiles" && (
        <div role="alert" data-testid="profile-sync-error" className="status-banner error">
          <AlertCircle size={18} style={{ flexShrink: 0, marginTop: "2px" }} aria-hidden="true" />
          <div style={{ flex: 1 }}>
            <strong>{t("profile.syncErrorTitle")}</strong>
            <p style={{ margin: "2px 0 0" }}>{syncError}</p>
          </div>
          {onRetrySync && (
            <button type="button" className="btn btn-sm" onClick={onRetrySync}>
              {t("common.retry")}
            </button>
          )}
        </div>
      )}

      {subTab === "profiles" ? (
        <div className="profile-cards" data-testid="profile-cards-grid">
          {cards.map(({ profile: prof, selection }) => {
            const key = profileSelectionKey(selection);
            const isActive = key === activeKey;
            const issue = profileListIssue(prof, lang);
            return (
              <article
                key={key}
                className={`glass-surface profile-card${isActive ? " is-active" : ""}`}
                data-testid={selection.kind === "default" ? "discover-default-profile-card" : `profile-card-${selection.id}`}
              >
                <div className="article-meta-row">
                  <h2 className="source-doc-title">{prof.name}</h2>
                  {isActive ? (
                    <span className="meta-badge verified">{t("profile.activeBadge")}</span>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-sm"
                      disabled={!profileReady}
                      onClick={() => {
                        onSelectProfile(selection);
                        onNotify(t("profile.switchedToast", { name: prof.name }));
                      }}
                    >
                      {t("profile.selectBtn")}
                    </button>
                  )}
                </div>

                <p className="feed-desc">{prof.desc || t("profile.noDesc")}</p>

                {issue && (
                  <div className="status-banner error" role="status">
                    <div>
                      <p>{profileRepairNotice(issue, lang)}</p>
                      <p className="wrap-anywhere">{t("profile.savedSourcesLabel", { value: prof.filters?.source_ids.join(", ") || allLabel })}</p>
                      <p className="wrap-anywhere">{t("profile.savedLangsLabel", { value: prof.filters?.languages.join(", ") || allLabel })}</p>
                      <p className="wrap-anywhere">{t("profile.savedContentKindsLabel", { value: prof.filters?.content_kinds.join(", ") || allLabel })}</p>
                      <button type="button" className="btn btn-sm" disabled={!profileReady}
                        onClick={(event) => onRepairProfile(selection, event.currentTarget)}>
                        {t("profile.repairBtn")}
                      </button>
                    </div>
                  </div>
                )}

                <div className="field-label">{t("profile.interestsLabel", { count: prof.interests.length, limit: PROFILE_TOPIC_LIMIT })}</div>
                <div className="source-tag-group">
                  {prof.interests.map((tag, index) => (
                    <span key={`${index}-${tag}`} className="topic-chip wrap-anywhere">
                      <span>{tag}</span>
                      <button
                        type="button"
                        className="topic-chip-remove"
                        aria-label={t("profile.removeInterestAria", { tag })}
                          disabled={!profileReady}
                        onClick={() =>
                          onUpdateProfile(selection, (prev) => ({
                            ...prev,
                            interests: prev.interests.filter((_, i) => i !== index),
                          }))
                        }
                      >
                        <X size={13} aria-hidden="true" />
                      </button>
                    </span>
                  ))}
                </div>

                <div className="add-chip-row">
                  <input
                    type="text"
                    className="glass-input"
                    value={interestInputs[key] ?? ""}
                    onChange={(event) =>
                      setInterestInputs((prev) => ({
                        ...prev,
                        [key]: event.target.value,
                      }))
                    }
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        event.preventDefault();
                        addInterest(selection);
                      }
                    }}
                    placeholder={t("profile.addInterestPlaceholder")}
                    aria-label={t("profile.addInterestAria", { name: prof.name })}
                  />
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={!profileReady}
                    onClick={() => addInterest(selection)}
                  >
                    {t("common.add")}
                  </button>
                </div>

                <div className="field-label">{t("profile.excludesLabel", { count: prof.excludes.length, limit: PROFILE_TOPIC_LIMIT })}</div>
                <div className="source-tag-group">
                  {prof.excludes.map((tag, index) => (
                    <span key={`${index}-${tag}`} className="topic-chip exclude wrap-anywhere">
                      <span>− {tag}</span>
                      <button
                        type="button"
                        className="topic-chip-remove"
                        aria-label={t("profile.removeExcludeAria", { tag })}
                          disabled={!profileReady}
                        onClick={() =>
                          onUpdateProfile(selection, (prev) => ({
                            ...prev,
                            excludes: prev.excludes.filter((_, i) => i !== index),
                          }))
                        }
                      >
                        <X size={13} aria-hidden="true" />
                      </button>
                    </span>
                  ))}
                </div>

                <div className="add-chip-row">
                  <input
                    type="text"
                    className="glass-input"
                    value={excludeInputs[key] ?? ""}
                    onChange={(event) =>
                      setExcludeInputs((prev) => ({
                        ...prev,
                        [key]: event.target.value,
                      }))
                    }
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        event.preventDefault();
                        addExclude(selection);
                      }
                    }}
                    placeholder={t("profile.addExcludePlaceholder")}
                    aria-label={t("profile.addExcludeAria", { name: prof.name })}
                  />
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={!profileReady}
                    onClick={() => addExclude(selection)}
                  >
                    {t("profile.addExcludeBtn")}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      ) : isSignedIn ? (
        <div className="history-list" data-testid="server-history-list">
          {runsError && (
            <div role="alert" data-testid="server-history-error" className="status-banner error">
              <AlertCircle size={18} style={{ flexShrink: 0, marginTop: "2px" }} aria-hidden="true" />
              <div style={{ flex: 1 }}>
                <strong>{t("history.loadErrorTitle")}</strong>
                <p style={{ margin: "2px 0 0" }}>{runsError}</p>
              </div>
              {onRefreshRuns && (
                <button type="button" className="btn btn-sm" onClick={onRefreshRuns}>
                  {t("common.retry")}
                </button>
              )}
            </div>
          )}

          {loadingRuns && serverRuns.length === 0 ? (
            <div className="glass-surface article-card" data-testid="server-history-loading">
              <div className="source-tag-group">
                <Loader2 size={15} className="animate-spin motion-reduce:animate-none" aria-hidden="true" />
                <span className="feed-desc" style={{ margin: 0 }}>
                  {t("history.loadingRuns")}
                </span>
              </div>
            </div>
          ) : serverRuns.length === 0 ? (
            <div className="glass-surface article-card" data-testid="server-history-empty">
              <div className="source-tag-group">
                <span className="meta-badge verified">
                  <Cloud size={13} aria-hidden="true" />
                  <span>{t("history.savedOnAccountBadge")}</span>
                </span>
              </div>
              <h2 className="article-headline">{t("history.emptyServerTitle")}</h2>
              <p className="feed-desc">{t("history.emptyServerDesc")}</p>
            </div>
          ) : (
            <>
              {serverRuns.map((run) => {
                const known = RUN_STATUS_LABELS[run.status];
                const statusMeta = known
                  ? { label: t(known.labelKey), badgeClass: known.badgeClass }
                  : { label: run.status, badgeClass: "meta-badge" };
                const isRestoring = restoringRunId === run.run_id;
                return (
                  <article
                    key={run.run_id}
                    className="glass-surface history-row"
                    data-testid={`server-history-item-${run.run_id}`}
                  >
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div className="source-tag-group" style={{ marginBottom: "4px" }}>
                        <span className={statusMeta.badgeClass}>{statusMeta.label}</span>
                        <span className="feed-domain">{formatDateTime(run.created_at, lang)}</span>
                      </div>
                      <div
                        className="wrap-anywhere"
                        style={{
                          fontFamily: "var(--font-mono)",
                          fontWeight: 600,
                          fontSize: "14px",
                          marginTop: "2px",
                        }}
                        translate="no"
                      >
                        {run.run_id}
                      </div>
                      <div className="feed-desc">
                        {t("history.claimCounts", {
                          supported: run.supported_count,
                          contradicted: run.contradicted_count,
                        })}
                      </div>
                      {run.status === "completed" && shareControls && (
                        <div className="history-share-row">
                          <ShareLinkControls
                            {...shareControls}
                            runId={run.run_id}
                            sharePath={run.share_path}
                            onNotify={onNotify}
                          />
                        </div>
                      )}
                    </div>

                    {run.status === "completed" && onRestoreServerRun && (
                      <button
                        type="button"
                        className="btn btn-sm"
                        data-testid={`server-history-restore-${run.run_id}`}
                        disabled={restoringRunId !== null}
                        onClick={() => onRestoreServerRun(run.run_id)}
                      >
                        {isRestoring ? (
                          <Loader2
                            size={14}
                            className="animate-spin motion-reduce:animate-none"
                            aria-hidden="true"
                          />
                        ) : (
                          <RotateCcw size={14} aria-hidden="true" />
                        )}
                        <span>{isRestoring ? t("history.openingRun") : t("history.restoreRun")}</span>
                      </button>
                    )}
                  </article>
                );
              })}

              {nextCursor && onLoadMoreRuns && (
                <div style={{ display: "flex", justifyContent: "center" }}>
                  <button
                    type="button"
                    className="btn btn-sm"
                    data-testid="server-history-load-more"
                    disabled={loadingMoreRuns}
                    onClick={onLoadMoreRuns}
                  >
                    {loadingMoreRuns ? (
                      <Loader2
                        size={14}
                        className="animate-spin motion-reduce:animate-none"
                        aria-hidden="true"
                      />
                    ) : null}
                    <span>{loadingMoreRuns ? t("history.loadingMore") : t("history.loadMore")}</span>
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      ) : (
        <div className="history-list" data-testid="session-history-list">
          {history.length === 0 ? (
            <div className="glass-surface article-card" data-testid="session-history-empty">
              <div className="source-tag-group">
                <span className="meta-badge">
                  <Clock size={13} aria-hidden="true" />
                  <span>{t("history.ramOnlyBadge")}</span>
                </span>
              </div>
              <h2 className="article-headline">{t("history.emptySessionTitle")}</h2>
              <p className="feed-desc">{t("history.emptySessionDesc")}</p>
            </div>
          ) : (
            history.map((record) => (
              <article
                key={record.id}
                className="glass-surface history-row"
                data-testid={`history-item-${record.runId}`}
              >
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div className="feed-domain">
                    {formatDateTime(record.createdAt, lang)} · {t("history.sessionDays", { days: record.days })} ·{" "}
                    {record.engineLabel || (record.runMode === "byok" ? "BYOK" : getUserDefaultEngineLabel(lang))} ·{" "}
                    {formatDurationMs(record.durationMs)}
                  </div>
                  <div
                    className="wrap-anywhere"
                    style={{ fontWeight: 600, fontSize: "15px", marginTop: "3px" }}
                  >
                    {record.profileName} ({record.runId})
                  </div>
                  <div className="feed-desc">
                    {t("history.sessionCounts", {
                      items: record.itemCount,
                      supported: record.supportedCount,
                      contradicted: record.contradictedCount,
                    })}
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-sm"
                  data-testid={`history-restore-${record.runId}`}
                  onClick={() => onRestoreHistoryRun(record)}
                >
                  <RotateCcw size={14} aria-hidden="true" />
                  <span>{t("history.restoreRun")}</span>
                </button>
              </article>
            ))
          )}
        </div>
      )}
    </section>
  );
}
