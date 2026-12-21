import { isAbortError } from "../api/sse.ts";
import type { BriefResult } from "../api/types.ts";
import { canExportBrief, copyTextToClipboard, getExportMarkdown } from "./export.ts";
import { safeHttpUrl } from "./urls.ts";

export type ShareOutcome = "shared" | "copied" | "failed";

export async function shareArticle({
  title,
  url,
}: {
  title: string;
  url: string | null | undefined;
}): Promise<ShareOutcome> {
  const cleanTitle = title.trim();
  const safeUrl = safeHttpUrl(url);

  if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
    try {
      await navigator.share(safeUrl ? { title: cleanTitle, url: safeUrl } : { title: cleanTitle });
      return "shared";
    } catch (error: unknown) {
      if (isAbortError(error)) {
        return "shared";
      }
      // Fall through to clipboard copy if Web Share is unavailable or rejected.
    }
  }

  const text = safeUrl ? (cleanTitle ? `${cleanTitle}\n${safeUrl}` : safeUrl) : cleanTitle;
  if (!text) return "failed";
  const copied = await copyTextToClipboard(text);
  return copied ? "copied" : "failed";
}

export async function shareBrief(result: BriefResult | null): Promise<ShareOutcome> {
  if (!canExportBrief(result)) {
    return "failed";
  }

  const text = getExportMarkdown(result);
  const title = result.items[0]?.title || result.profile.name || "VeriBrief";

  if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
    try {
      await navigator.share({ title, text });
      return "shared";
    } catch (error: unknown) {
      if (isAbortError(error)) {
        return "shared";
      }
      // Fall through to clipboard copy.
    }
  }

  const copied = await copyTextToClipboard(text);
  return copied ? "copied" : "failed";
}
