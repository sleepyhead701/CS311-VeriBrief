import { useEffect, useMemo, useState } from "react";
import type { BriefResult, OriginType } from "../api/types.ts";
import { useI18n } from "../lib/i18n.ts";
import { DigestItemCard } from "./DigestItemCard.tsx";
import type { ActiveCitation } from "./DigestItemCard.tsx";
import { ExportToolbar } from "./ExportToolbar.tsx";
import type { SaveableArticle } from "./SavedView.tsx";
import { SlidingTabs } from "./SlidingTabs.tsx";
import { SourcePane } from "./SourcePane.tsx";

type DigestFilter = "all" | "contradicted" | "in_profile";
type MobilePane = "digest" | "source";

interface SplitWorkbenchProps {
  result: BriefResult;
  readOnly?: boolean;
  selectEvidenceFromClaim?: boolean;
  savedIds?: ReadonlySet<string>;
  onToggleSaveSource?: (article: SaveableArticle) => void;
  onShareSource?: (article: { title: string; url: string | null }) => void;
  onNotify?: (message: string) => void;
}

function inferOrigin(url: string, sourceOrigin: OriginType | null | undefined): OriginType {
  if (sourceOrigin) return sourceOrigin;
  if (url.startsWith("veribrief://upload/")) return "upload";
  if (url.startsWith("veribrief://paste/")) return "paste";
  return "web";
}

export function SplitWorkbench({
  result,
  readOnly = false,
  selectEvidenceFromClaim,
  savedIds,
  onToggleSaveSource,
  onShareSource,
  onNotify,
}: SplitWorkbenchProps) {
  const { t } = useI18n();
  const [digestFilter, setDigestFilter] = useState<DigestFilter>("all");
  const [mobilePane, setMobilePane] = useState<MobilePane>("digest");
  const [selectedArticleId, setSelectedArticleId] = useState<string | null>(
    result.sources[0]?.article_id ?? null,
  );
  const [activeCitation, setActiveCitation] = useState<ActiveCitation | null>(null);

  useEffect(() => {
    setDigestFilter("all");
    setSelectedArticleId(result.sources[0]?.article_id ?? null);
    setActiveCitation(null);
    setMobilePane("digest");
  }, [result.run_id, result.sources]);

  const originByArticle = useMemo(() => {
    const map = new Map<string, OriginType>();
    for (const src of result.sources) {
      map.set(src.article_id, inferOrigin(src.url, src.origin_type));
    }
    return map;
  }, [result.sources]);

  const fallbackQuotesByArticle = useMemo(() => {
    const record = new Map<string, string[]>();
    for (const item of result.items) {
      for (const claim of [...item.claims, ...item.contradicted_claims]) {
        for (const ev of claim.evidence) {
          const list = record.get(ev.article_id) ?? [];
          if (!list.includes(ev.quote)) {
            list.push(ev.quote);
          }
          record.set(ev.article_id, list);
        }
      }
    }
    return record;
  }, [result.items]);

  const contradictedCount = useMemo(
    () => result.items.filter((item) => item.contradicted_claims.length > 0).length,
    [result.items],
  );

  const inProfileCount = useMemo(
    () => result.items.filter((item) => item.match_tier === "in_profile").length,
    [result.items],
  );

  const visibleItems = useMemo(() => {
    if (digestFilter === "contradicted") {
      return result.items.filter((item) => item.contradicted_claims.length > 0);
    }
    if (digestFilter === "in_profile") {
      return result.items.filter((item) => item.match_tier === "in_profile");
    }
    return result.items;
  }, [result.items, digestFilter]);

  const activeSourceKeywords = useMemo(() => {
    if (!selectedArticleId) return [];
    const matched = result.items.find((item) => item.article_ids.includes(selectedArticleId));
    return matched?.matched_keywords ?? [];
  }, [result.items, selectedArticleId]);

  const handleSelectCitation = (citation: Omit<ActiveCitation, "nonce">) => {
    setSelectedArticleId(citation.articleId);
    setActiveCitation({
      ...citation,
      nonce: Date.now(),
    });
    if (typeof window !== "undefined" && window.innerWidth <= 1080) {
      setMobilePane("source");
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "18px" }} data-testid="split-workbench">
      {/* Digest Filter Sub-Tabs + Export Actions */}
      <div className="digest-toolbar">
        <SlidingTabs<DigestFilter>
          ariaLabel={t("workbench.filterTabsAria")}
          testId="digest-filter-tabs"
          value={digestFilter}
          onChange={setDigestFilter}
          items={[
            { id: "all", label: t("workbench.tabAll", { count: result.items.length }), testId: "digest-tab-all" },
            {
              id: "contradicted",
              label: t("workbench.tabContradicted", { count: contradictedCount }),
              testId: "digest-tab-contradicted",
            },
            {
              id: "in_profile",
              label: t("workbench.tabInProfile", { count: inProfileCount }),
              testId: "digest-tab-in-profile",
            },
          ]}
        />

        <ExportToolbar result={result} hideShare={readOnly} onNotify={onNotify} />
      </div>

      {/* Mobile-Only Split View Switcher */}
      <div className="mobile-split-tabs">
        <SlidingTabs<MobilePane>
          ariaLabel={t("workbench.mobileTabsAria")}
          testId="mobile-split-tabs"
          value={mobilePane}
          onChange={setMobilePane}
          items={[
            { id: "digest", label: t("workbench.mobileDigest"), testId: "mobile-pane-digest" },
            { id: "source", label: t("workbench.mobileSource"), testId: "mobile-pane-source" },
          ]}
        />
      </div>

      {/* Split Editorial Digest & 0-Based Source Verification */}
      <div className="split-editorial" data-mobile-pane={mobilePane}>
        <div className="digest-column" data-testid="digest-column">
          {visibleItems.length === 0 ? (
            <div className="glass-surface article-card">
              <h2 className="article-headline">{t("empty.filterNoItemsTitle")}</h2>
              <p className="feed-desc">{t("empty.filterNoItemsDesc")}</p>
              <div>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => setDigestFilter("all")}
                >
                  {t("empty.viewAllItems")}
                </button>
              </div>
            </div>
          ) : (
            visibleItems.map((item) => {
              const primaryArticleId = item.article_ids[0];
              const origin = inferOrigin(
                item.url,
                primaryArticleId ? originByArticle.get(primaryArticleId) : undefined,
              );
              return (
                <DigestItemCard
                  key={item.id}
                  item={item}
                  originType={origin}
                  verifiedRun={result.verified}
                  selectEvidenceFromClaim={selectEvidenceFromClaim}
                  activeCitation={activeCitation}
                  onSelectCitation={handleSelectCitation}
                />
              );
            })
          )}
        </div>

        <SourcePane
          sources={result.sources}
          selectedArticleId={selectedArticleId}
          onSelectArticle={setSelectedArticleId}
          activeCitation={activeCitation}
          fallbackQuotesByArticle={fallbackQuotesByArticle}
          highlightKeywords={activeSourceKeywords}
          readOnly={readOnly}
          savedIds={savedIds}
          onToggleSaveSource={onToggleSaveSource}
          onShareSource={onShareSource}
        />
      </div>
    </div>
  );
}
