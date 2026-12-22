import { Check, Copy, Download, FileCode2, Share2 } from "lucide-react";
import { useState } from "react";
import type { BriefResult } from "../api/types.ts";
import {
  canExportBrief,
  copyTextToClipboard,
  downloadTextFile,
  getExportMarkdown,
  jsonFilename,
  markdownFilename,
  serializeExportJson,
} from "../lib/export.ts";
import { useI18n } from "../lib/i18n.ts";
import { shareBrief } from "../lib/share.ts";

interface ExportToolbarProps {
  result: BriefResult;
  hideShare?: boolean;
  onNotify?: (message: string) => void;
}

export function ExportToolbar({ result, hideShare = false, onNotify }: ExportToolbarProps) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  const exportEnabled = canExportBrief(result);

  const handleCopyMarkdown = async () => {
    if (!exportEnabled) return;
    const markdown = getExportMarkdown(result);
    const ok = await copyTextToClipboard(markdown);
    if (ok) {
      setCopied(true);
      onNotify?.(t("export.copySuccessToast"));
      window.setTimeout(() => setCopied(false), 2000);
    } else {
      onNotify?.(t("export.copyFallbackToast"));
    }
  };

  const handleDownloadMarkdown = () => {
    if (!exportEnabled) return;
    const filename = markdownFilename(result.run_id);
    downloadTextFile(filename, getExportMarkdown(result), "text/markdown;charset=utf-8");
    onNotify?.(t("export.downloadingToast", { filename }));
  };

  const handleDownloadJson = () => {
    if (!exportEnabled) return;
    const filename = jsonFilename(result.run_id);
    downloadTextFile(filename, serializeExportJson(result), "application/json;charset=utf-8");
    onNotify?.(t("export.downloadingToast", { filename }));
  };

  const handleShareBrief = async () => {
    if (!exportEnabled) return;
    const outcome = await shareBrief(result);
    if (outcome === "copied") {
      onNotify?.(t("share.copiedBriefToast"));
    } else if (outcome === "failed") {
      onNotify?.(t("share.failedToast"));
    }
  };

  return (
    <div
      className="export-group"
      data-testid="export-toolbar"
      aria-label={t("export.toolbarAria")}
    >
      <button
        type="button"
        className="btn btn-sm"
        data-testid="export-copy-md"
        disabled={!exportEnabled}
        title={exportEnabled ? t("export.copyMdTitle") : t("export.disabledTitle")}
        onClick={() => void handleCopyMarkdown()}
      >
        {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
        <span>{copied ? t("common.copied") : t("export.copyMd")}</span>
      </button>

      <button
        type="button"
        className="btn btn-sm"
        data-testid="export-download-md"
        disabled={!exportEnabled}
        onClick={handleDownloadMarkdown}
      >
        <Download size={14} aria-hidden="true" />
        <span>{t("export.downloadMd")}</span>
      </button>

      <button
        type="button"
        className="btn btn-sm"
        data-testid="export-download-json"
        disabled={!exportEnabled}
        onClick={handleDownloadJson}
      >
        <FileCode2 size={14} aria-hidden="true" />
        <span>{t("export.downloadJson")}</span>
      </button>

      {!hideShare && (
        <>
          <button
            type="button"
            className="btn btn-sm btn-touch"
            data-testid="export-share-btn"
            disabled={!exportEnabled}
            aria-label={t("share.briefAria")}
            title={exportEnabled ? t("share.briefAria") : t("share.briefDisabledReason")}
            aria-describedby={!exportEnabled ? "export-share-disabled-reason" : undefined}
            onClick={() => void handleShareBrief()}
          >
            <Share2 size={14} aria-hidden="true" />
            <span>{t("share.button")}</span>
          </button>
          {!exportEnabled && (
            <span id="export-share-disabled-reason" className="sr-only">
              {t("share.briefDisabledReason")}
            </span>
          )}
        </>
      )}
    </div>
  );
}
