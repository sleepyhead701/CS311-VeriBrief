import type {
  ByokProbeResult,
  FilterContentKind,
  NodeName,
  OriginType,
} from "../api/types.ts";
import {
  formatDateForLang,
  formatNumberForLang,
  translate,
} from "./i18n.ts";
import type { Lang, MessageKey, TranslateFn } from "./i18n.ts";
import { modelIdForLabel } from "./llmProviders.ts";

export const DEFAULT_PIPELINE_NODES: readonly NodeName[] = [
  "ingest",
  "load",
  "retrieve",
  "deduplicate",
  "rank",
  "history",
  "writer",
  "claim_extractor",
  "verifier",
  "editor",
  "finalize",
];

export const NODE_LABEL_KEYS: Record<NodeName, MessageKey> = {
  ingest: "pipeline.node.ingest",
  load: "pipeline.node.load",
  retrieve: "pipeline.node.retrieve",
  deduplicate: "pipeline.node.deduplicate",
  rank: "pipeline.node.rank",
  history: "pipeline.node.history",
  writer: "pipeline.node.writer",
  claim_extractor: "pipeline.node.claim_extractor",
  verifier: "pipeline.node.verifier",
  editor: "pipeline.node.editor",
  finalize: "pipeline.node.finalize",
};

export const NODE_LABELS: Record<NodeName, string> = {
  ingest: translate("vi", "pipeline.node.ingest"),
  load: translate("vi", "pipeline.node.load"),
  retrieve: translate("vi", "pipeline.node.retrieve"),
  deduplicate: translate("vi", "pipeline.node.deduplicate"),
  rank: translate("vi", "pipeline.node.rank"),
  history: translate("vi", "pipeline.node.history"),
  writer: translate("vi", "pipeline.node.writer"),
  claim_extractor: translate("vi", "pipeline.node.claim_extractor"),
  verifier: translate("vi", "pipeline.node.verifier"),
  editor: translate("vi", "pipeline.node.editor"),
  finalize: translate("vi", "pipeline.node.finalize"),
};

export const ORIGIN_LABEL_KEYS: Record<OriginType, MessageKey> = {
  upload: "origin.upload",
  paste: "origin.paste",
  web: "origin.web",
};

export const ORIGIN_LABELS: Record<OriginType, string> = {
  upload: translate("vi", "origin.upload"),
  paste: translate("vi", "origin.paste"),
  web: translate("vi", "origin.web"),
};

export const CONTENT_KIND_LABEL_KEYS: Record<FilterContentKind, MessageKey> = {
  full_text: "contentKind.full_text",
  abstract: "contentKind.abstract",
  feed_summary: "contentKind.feed_summary",
  release_notes: "contentKind.release_notes",
};

export const CONTENT_KIND_LABELS: Record<FilterContentKind, string> = {
  full_text: translate("vi", "contentKind.full_text"),
  abstract: translate("vi", "contentKind.abstract"),
  feed_summary: translate("vi", "contentKind.feed_summary"),
  release_notes: translate("vi", "contentKind.release_notes"),
};

export const MISSING_SOURCES_MESSAGE = translate("vi", "sources.missingSources");

export const ARTICLE_IDS_STALE_MESSAGE = translate("vi", "detail.staleSelection");

function resolveTranslator(langOrT?: Lang | TranslateFn): TranslateFn {
  if (typeof langOrT === "function") return langOrT;
  const lang: Lang = langOrT ?? "vi";
  return (key, params) => translate(lang, key, params);
}

const RETRIEVE_KIND_KEYS: Record<string, MessageKey> = {
  rate_limit: "error.retrieve.kind.rate_limit",
  timeout: "error.retrieve.kind.timeout",
  schema_error: "error.retrieve.kind.schema_error",
  http_error: "error.retrieve.kind.http_error",
  budget: "error.retrieve.kind.budget",
};

export function formatRetrieveError(
  code: string,
  stage?: string | null,
  errorKind?: string | null,
  serverMessage?: string,
  langOrT?: Lang | TranslateFn,
): string {
  const t = resolveTranslator(langOrT);
  if (code === "provider_error" && stage === "rerank") {
    const kindKey = errorKind ? RETRIEVE_KIND_KEYS[errorKind] : undefined;
    const kindText = kindKey ? ` (${t(kindKey)})` : "";
    return t("error.retrieve.rerank", { kind: kindText });
  }
  if (code === "option_unavailable") {
    return t("error.retrieve.option_unavailable");
  }
  if (code === "storage_unavailable") {
    return t("error.retrieve.storage_unavailable");
  }
  return formatErrorMessage(code, serverMessage, false, errorKind, t);
}

export function sourceOverflowMessage(limit: number, langOrT?: Lang | TranslateFn): string {
  const t = resolveTranslator(langOrT);
  return t("sources.overflowMessage", { limit });
}

const PROVIDER_ERROR_KIND_KEYS: Record<string, MessageKey> = {
  rate_limit: "error.providerKind.rate_limit",
  timeout: "error.providerKind.timeout",
  schema_error: "error.providerKind.schema_error",
  http_error: "error.providerKind.http_error",
  budget: "error.providerKind.budget",
};

const BYOK_ERROR_KEYS: Record<string, MessageKey> = {
  byok_required: "error.byok.byok_required",
  invalid_llm_endpoint: "error.byok.invalid_llm_endpoint",
  provider_error: "error.byok.provider_error",
};

const ERROR_KEYS: Record<string, MessageKey> = {
  byok_required: "error.byok_required",
  invalid_llm_endpoint: "error.invalid_llm_endpoint",
  option_not_allowed: "error.option_not_allowed",
  option_unavailable: "error.option_unavailable",
  unauthorized: "error.unauthorized",
  invalid_token: "error.invalid_token",
  not_found: "error.not_found",
  source_limit_reached: "error.source_limit_reached",
  saved_limit_reached: "error.saved_limit_reached",
  run_not_shareable: "error.run_not_shareable",
  export_unverified: "error.export_unverified",
  cron_unavailable: "error.cron_unavailable",
  storage_unavailable: "error.storage_unavailable",
  payload_too_large: "error.payload_too_large",
  unsupported_media_type: "error.unsupported_media_type",
  invalid_request: "error.invalid_request",
  invalid_encoding: "error.invalid_encoding",
  no_articles: "error.no_articles",
  internal_error: "error.internal_error",
  provider_error: "error.provider_error",
  pipeline_error: "error.pipeline_error",
  stream_incomplete: "error.stream_incomplete",
  timeout: "error.timeout",
  cancelled: "error.cancelled",
};

const WARNING_KEYS: Record<string, MessageKey> = {
  translation_requires_byok: "warning.translation_requires_byok",
  content_too_short: "warning.content_too_short",
  future_dated: "warning.future_dated",
  fetch_blocked: "warning.fetch_blocked",
  robots_disallowed: "warning.robots_disallowed",
  fetch_failed: "warning.fetch_failed",
  feed_rejected: "warning.feed_rejected",
  corpus_miss: "warning.corpus_miss",
  llm_crawl_unverifiable: "warning.llm_crawl_unverifiable",
  local_verification: "warning.local_verification",
  synthetic_data: "warning.synthetic_data",
  verification_disabled: "warning.verification_disabled",
  verifier_blocked: "warning.verifier_blocked",
  no_eligible_articles: "warning.no_eligible_articles",
  dedup_budget_reached: "warning.dedup_budget_reached",
  supplementary_translation: "warning.supplementary_translation",
};

export const NOTICE_CODES: ReadonlySet<string> = new Set([
  "supplementary_translation",
  "local_verification",
  "translation_requires_byok",
]);

const SERVER_WARNING_TEXT_TO_CODE: Record<string, string> = {
  "Skipped article text shorter than 30 characters.": "content_too_short",
  "Skipped an article dated after the run time.": "future_dated",
  "The URL is blocked by the fetch policy.": "fetch_blocked",
  "The site does not permit fetching this resource.": "robots_disallowed",
  "The resource could not be fetched.": "fetch_failed",
  "The feed could not be parsed safely.": "feed_rejected",
  "The source feed could not be parsed.": "feed_rejected",
  "Kho dùng chung chưa có bài phù hợp cho nguồn này. Đang lấy bài trực tiếp từ nguồn.": "corpus_miss",
  "The model extraction contained too little verifiable source text.": "llm_crawl_unverifiable",
  "Vietnamese translation needs an LLM API key. English text was retained.":
    "translation_requires_byok",
  "Vietnamese translation requires an LLM API key; English source-checked text retained.":
    "translation_requires_byok",
  "SYNTHETIC DATA: fictional classroom fixtures; never report these scores as real-world quality.":
    "synthetic_data",
  "Local verification checks exact source consistency and abstains on paraphrases; it is not an independent truth detector.":
    "local_verification",
  "ABLATION: verification is disabled; output is explicitly unverified.": "verification_disabled",
  "The verifier blocked claims with missing, duplicate or invalid source decisions.":
    "verifier_blocked",
  "No eligible articles in this time window. Collect sources or widen the date range.":
    "no_eligible_articles",
  "Dedup pair budget reached; remaining articles kept separate conservatively.":
    "dedup_budget_reached",
  "Vietnamese translation is supplementary and has not received an independent bilingual verification.":
    "supplementary_translation",
};

const CROSS_ENCODER_WARNING_RE =
  /^Cross-encoder ranks\/deduplicates only\. Claims are verified separately by (.+)\.$/;
const UNSAFE_URLS_WARNING_RE = /^Skipped (\d+) articles with unsafe source URLs\.$/;

export interface DisplayWarning {
  key: string;
  code: string;
  message: string;
}

function resolveKnownWarning(
  code: string,
  message: string,
  t: TranslateFn,
): DisplayWarning | null {
  if (code && WARNING_KEYS[code]) {
    return { key: `known:${code}`, code, message: t(WARNING_KEYS[code]) };
  }
  if (message && WARNING_KEYS[message]) {
    return { key: `known:${message}`, code: message, message: t(WARNING_KEYS[message]) };
  }
  const candidate = message || code;
  const mappedCode = SERVER_WARNING_TEXT_TO_CODE[candidate];
  if (mappedCode && WARNING_KEYS[mappedCode]) {
    return { key: `known:${mappedCode}`, code: mappedCode, message: t(WARNING_KEYS[mappedCode]) };
  }
  const crossEncoderMatch = CROSS_ENCODER_WARNING_RE.exec(candidate);
  if (crossEncoderMatch) {
    const verifier = crossEncoderMatch[1];
    return {
      key: `known:cross_encoder_scope:${verifier}`,
      code: "cross_encoder_scope",
      message: t("warning.cross_encoder_scope", { verifier }),
    };
  }
  const unsafeUrlsMatch = UNSAFE_URLS_WARNING_RE.exec(candidate);
  if (unsafeUrlsMatch) {
    const count = unsafeUrlsMatch[1];
    return {
      key: `known:unsafe_source_urls:${count}`,
      code: "unsafe_source_urls",
      message: t("warning.unsafe_source_urls", { count }),
    };
  }
  return null;
}

export function formatErrorMessage(
  code: string,
  serverMessage?: string,
  useByokAdviceOrT: boolean | TranslateFn = false,
  errorKind?: string | null,
  langOrT?: Lang | TranslateFn,
): string {
  const useByokAdvice = typeof useByokAdviceOrT === "boolean" ? useByokAdviceOrT : false;
  const t = resolveTranslator(typeof useByokAdviceOrT === "function" ? useByokAdviceOrT : langOrT);

  if (code === "provider_error" && errorKind) {
    const kindKey = PROVIDER_ERROR_KIND_KEYS[errorKind];
    if (kindKey) {
      return t(kindKey);
    }
  }
  const mappedKey = (useByokAdvice ? BYOK_ERROR_KEYS[code] : undefined) ?? ERROR_KEYS[code];
  if (mappedKey) {
    return t(mappedKey);
  }
  return serverMessage
    ? serverMessage
    : t("error.unknown");
}

export function collectDisplayWarnings(
  streamWarnings: ReadonlyArray<{ code: string; message: string }>,
  resultWarnings?: readonly string[],
  langOrT?: Lang | TranslateFn,
): DisplayWarning[] {
  const t = resolveTranslator(langOrT);
  const output: DisplayWarning[] = [];
  const seenKeys = new Set<string>();
  const seenRawMessages = new Set<string>();

  const pushUnique = (item: DisplayWarning, rawMessage?: string) => {
    if (seenKeys.has(item.key)) {
      return;
    }
    seenKeys.add(item.key);
    if (rawMessage) {
      seenRawMessages.add(rawMessage);
    }
    output.push(item);
  };

  for (const warning of streamWarnings) {
    const rawCode = warning.code.trim();
    const rawMessage = warning.message.trim();
    const known = resolveKnownWarning(rawCode, rawMessage, t);
    if (known) {
      pushUnique(known, rawMessage || undefined);
      continue;
    }
    const text = rawMessage || rawCode;
    if (!text) {
      continue;
    }
    const badgeCode = rawCode && rawCode !== text ? rawCode : "warning";
    const key = badgeCode === "warning" ? `msg:${text}` : `pair:${badgeCode}:${text}`;
    pushUnique({ key, code: badgeCode, message: text }, text);
  }

  for (const entry of resultWarnings ?? []) {
    const text = entry.trim();
    if (!text) {
      continue;
    }
    const known = resolveKnownWarning(text, text, t);
    if (known) {
      pushUnique(known, text);
      continue;
    }
    if (seenRawMessages.has(text)) {
      continue;
    }
    pushUnique({ key: `msg:${text}`, code: "warning", message: text }, text);
  }

  return output;
}

export function formatDateTime(iso: string | null | undefined, lang: Lang = "vi"): string {
  return formatDateForLang(iso, lang);
}

export function formatDurationMs(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || Number.isNaN(ms)) {
    return "";
  }
  if (ms >= 1000) {
    return `${(ms / 1000).toFixed(2)} s`;
  }
  return `${Math.round(ms)} ms`;
}

export function formatFileSize(bytes: number, lang: Lang = "vi"): string {
  if (bytes < 1000) {
    return `${formatNumberForLang(bytes, lang)} B`;
  }
  if (bytes < 1_000_000) {
    return `${(bytes / 1000).toFixed(1)} KB`;
  }
  return `${(bytes / 1_000_000).toFixed(2)} MB`;
}

export function formatCount(value: number, lang: Lang = "vi"): string {
  return formatNumberForLang(value, lang);
}

export function formatRoundLabel(
  node: NodeName,
  round: number | null,
  langOrT?: Lang | TranslateFn,
): string | null {
  if (round === null || (node !== "verifier" && node !== "editor")) {
    return null;
  }
  const t = resolveTranslator(langOrT);
  const displayRound = node === "verifier" ? round + 1 : Math.max(1, round);
  return t("pipeline.roundLabel", { round: displayRound });
}

const PROBE_REASON_KEYS: Record<string, MessageKey> = {
  auth_failed: "byok.probeReason.auth_failed",
  not_found: "byok.probeReason.not_found",
  unreachable: "byok.probeReason.unreachable",
  timeout: "byok.probeReason.timeout",
  bad_response: "byok.probeReason.bad_response",
};

export function formatProbeResult(
  result: ByokProbeResult,
  langOrT?: Lang | TranslateFn,
): {
  ok: boolean;
  message: string;
} {
  const t = resolveTranslator(langOrT);
  const latency = formatDurationMs(result.latency_ms);
  if (result.ok) {
    const model = modelIdForLabel(result.model);
    const provider = model ? `${result.provider_host} · ${model}` : result.provider_host;
    const modelNote =
      result.model_listed === true
        ? t("byok.probeModelListed")
        : result.model_listed === false
          ? t("byok.probeModelMissing")
          : t("byok.probeReady");
    return {
      ok: true,
      message: t("byok.probeSuccess", { provider, modelNote, latency }),
    };
  }
  const reasonKey = PROBE_REASON_KEYS[result.reason];
  const reasonText = reasonKey
    ? t(reasonKey)
    : t("byok.probeFailFallback", { reason: result.reason });
  return {
    ok: false,
    message: latency ? `${reasonText} (${latency})` : reasonText,
  };
}
