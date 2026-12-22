import type { BriefResult, ClaimView, DigestItemView, SourceView } from "../api/types.ts";
import type { Lang } from "./i18n.ts";

const SAMPLE_TIMESTAMP = "2026-12-15T09:00:00Z";

function makeSampleSource(
  articleId: string,
  url: string,
  title: string,
  source: string,
  contentKind: SourceView["content_kind"],
  sentences: readonly string[],
): SourceView {
  return {
    article_id: articleId,
    title,
    url,
    source,
    origin_type: "web",
    published_at: SAMPLE_TIMESTAMP,
    content_kind: contentKind,
    source_sentences: sentences.map((text, sentence_id) => ({ sentence_id, text })),
    source_expired: false,
  };
}

function makeSampleClaim(
  id: string,
  source: SourceView,
  sentenceId: number,
  options?: {
    text?: string;
    verdict?: "supported" | "contradicted";
    reason?: string;
  },
): ClaimView {
  const sentence = source.source_sentences[sentenceId];
  const verdict = options?.verdict ?? "supported";
  const quote = sentence.text;
  return {
    id,
    text: options?.text ?? quote,
    verdict,
    confidence: verdict === "supported" ? 0.96 : 0.91,
    reason: options?.reason ?? "Exact sentence verification",
    evidence: [
      {
        article_id: source.article_id,
        sentence_id: sentenceId,
        quote,
        url: source.url,
      },
    ],
    verifier: "local",
    published: verdict === "supported",
  };
}

function buildViSample(): BriefResult {
  const ragSource = makeSampleSource(
    "sample_rag_01",
    "https://example.com/blog/evidence-first-rag-eval",
    "Đánh giá đối chiếu câu nguồn cho hệ thống RAG kỹ thuật",
    "Example Tech Notes",
    "full_text",
    [
      "Nhóm kỹ thuật công bố bộ kiểm thử VeriBench-Lite gồm 120 tài liệu phát hành và ghi chú kiến trúc.",
      "Mỗi nhận định xuất bản đều phải gắn con trỏ chỉ số câu gốc đánh số từ 0 và khớp nguyên văn với tài liệu nguồn.",
      "Bộ truy xuất lai kết hợp BM25 và LSA hoàn thành xếp hạng ứng viên trong trung bình 42 mili giây trên máy chủ không GPU.",
      "Chế độ Local không gửi dữ liệu ra API ngoài nhưng giữ nguyên ngôn ngữ gốc và từ chối diễn đạt lại thiếu bằng chứng.",
      "Cổng kiểm chứng Evidence Gate đã chặn 18% câu nháp có số liệu không trùng khớp trước khi xuất bản tin.",
      "Toàn bộ báo cáo kiểm thử có thể xuất trực tiếp sang định dạng Markdown hoặc JSON đã lọc bỏ bản nháp chưa kiểm chứng.",
    ],
  );

  const secSource = makeSampleSource(
    "sample_sec_02",
    "https://example.com/security/egress-dns-pinning",
    "Phòng thủ SSRF khi thu thập nguồn tin bằng DNS pinning",
    "Example Systems Journal",
    "full_text",
    [
      "Trình thu thập bài viết công khai phải kiểm tra địa chỉ IP sau phân giải DNS trước khi mở kết nối mạng.",
      "Cơ chế kiểm tra dải IP công khai được áp dụng trên mọi bước chuyển hướng HTTP nhằm chặn truy cập mạng nội bộ và địa chỉ loopback.",
      "Tệp robots.txt được tôn trọng mặc định với các trang web bài viết, trong khi feed RSS và API phát hành được đọc trực tiếp.",
      "Các tài liệu lưu trong kho có thể đặt thời hạn tự động dọn dẹp theo chính sách TTL theo giờ hoặc theo ngày.",
    ],
  );

  const ragClaim1 = makeSampleClaim("cl_sample_rag_1", ragSource, 1, {
    text: "Mỗi nhận định xuất bản đều gắn chỉ số câu gốc đánh số từ 0 và khớp nguyên văn với nguồn.",
    reason: "Trích dẫn nguyên văn từ câu #1 của bài nguồn.",
  });
  const ragClaim2 = makeSampleClaim("cl_sample_rag_2", ragSource, 4, {
    text: "Evidence Gate chặn 18% câu nháp có số liệu không trùng khớp trước khi xuất bản tin.",
    reason: "Khớp chính xác với câu #4 trong tài liệu nguồn.",
  });
  const ragContra = makeSampleClaim("cl_sample_rag_contra", ragSource, 3, {
    text: "Chế độ Local tự động dịch toàn bộ tài liệu sang tiếng Việt bằng mô hình đám mây.",
    verdict: "contradicted",
    reason: "Câu gốc #3 nêu rõ chế độ Local không gửi API ngoài và giữ nguyên ngôn ngữ gốc.",
  });

  const secClaim1 = makeSampleClaim("cl_sample_sec_1", secSource, 1, {
    text: "Kiểm tra dải IP công khai chạy trên mọi bước chuyển hướng HTTP để chặn mạng nội bộ và loopback.",
    reason: "Khớp nguyên văn với câu #1 của bài nguồn.",
  });
  const secClaim2 = makeSampleClaim("cl_sample_sec_2", secSource, 3, {
    text: "Tài liệu lưu trữ hỗ trợ tự động hết hạn theo chính sách TTL theo giờ hoặc theo ngày.",
    reason: "Khớp nguyên văn với câu #3 của bài nguồn.",
  });

  const items: DigestItemView[] = [
    {
      id: "sample_item_rag",
      title: ragSource.title ?? "",
      article_ids: [ragSource.article_id],
      url: ragSource.url,
      source: ragSource.source ?? "",
      published_at: SAMPLE_TIMESTAMP,
      content_kind: "full_text",
      rank_score: 0.94,
      ranking_reason: "Khớp chủ đề RAG & Kiểm chứng bằng chứng",
      summary: ragClaim1.text,
      claims: [ragClaim1, ragClaim2],
      contradicted_claims: [ragContra],
      match_tier: "in_profile",
      matched_keywords: ["RAG", "Evidence Gate", "BM25"],
      matched_clusters: ["rag", "verification"],
      background: [],
      what_changed:
        "Bổ sung cổng đối chiếu từng câu giúp loại bỏ số liệu lệch nguồn trước khi xuất bản.",
      translation: "",
      status: "verified",
    },
    {
      id: "sample_item_sec",
      title: secSource.title ?? "",
      article_ids: [secSource.article_id],
      url: secSource.url,
      source: secSource.source ?? "",
      published_at: SAMPLE_TIMESTAMP,
      content_kind: "full_text",
      rank_score: 0.88,
      ranking_reason: "Khớp chủ đề Bảo mật & Thu thập nguồn",
      summary: secClaim1.text,
      claims: [secClaim1, secClaim2],
      contradicted_claims: [],
      match_tier: "in_profile",
      matched_keywords: ["SSRF", "DNS pinning", "TTL"],
      matched_clusters: ["security"],
      background: [],
      what_changed:
        "Chuẩn hóa kiểm tra IP công khai ở từng bước chuyển hướng HTTP tách biệt với robots.txt.",
      translation: "",
      status: "verified",
    },
  ];

  return {
    workspace: "user",
    run_id: "sample_landing_vi",
    created_at: SAMPLE_TIMESTAMP,
    status: "completed",
    verified: true,
    run_mode: "local",
    backend: "local",
    verification_backend: "local",
    profile: {
      id: "sample_profile_vi",
      name: "Kỹ sư AI & Hệ thống (Minh họa)",
      interests: ["RAG", "Evidence Gate", "SSRF"],
      excluded_topics: ["quảng cáo"],
      description: "Dữ liệu minh họa tĩnh cho trang giới thiệu VeriBrief.",
      filters: { source_ids: [], content_kinds: [], languages: [] },
    },
    items,
    sources: [ragSource, secSource],
    warnings: [],
    metrics: {},
    trace: [],
    export_markdown: [
      "# Bản tin minh họa VeriBrief",
      "",
      `- ${ragClaim1.text} [sample_rag_01 · #1]`,
      `- ${ragClaim2.text} [sample_rag_01 · #4]`,
      `- ${secClaim1.text} [sample_sec_02 · #1]`,
      `- ${secClaim2.text} [sample_sec_02 · #3]`,
    ].join("\n"),
  };
}

function buildEnSample(): BriefResult {
  const ragSource = makeSampleSource(
    "sample_rag_01",
    "https://example.com/blog/evidence-first-rag-eval",
    "Sentence-level evidence verification for technical RAG briefs",
    "Example Tech Notes",
    "full_text",
    [
      "The engineering team published the VeriBench-Lite suite covering 120 release notes and architecture posts.",
      "Every published claim carries a 0-based sentence pointer that must match the verbatim source sentence.",
      "Hybrid retrieval combining BM25 and LSA completes candidate ranking in 42 milliseconds on CPU-only servers.",
      "Local mode makes zero external API calls, retains the original language, and abstains on unsupported paraphrases.",
      "The Evidence Gate blocked 18% of drafted statements with mismatched numbers before publication.",
      "Verified briefs export cleanly to Markdown or JSON without ever exposing unverified draft text.",
    ],
  );

  const secSource = makeSampleSource(
    "sample_sec_02",
    "https://example.com/security/egress-dns-pinning",
    "Preventing SSRF during feed ingestion with DNS pinning",
    "Example Systems Journal",
    "full_text",
    [
      "Public article fetchers must inspect resolved IP addresses before opening any outbound network socket.",
      "Public-IP checks run on every HTTP redirect hop to block private networks and loopback addresses.",
      "Web article crawls honor robots.txt by default, while RSS feeds and release APIs are fetched directly.",
      "Stored corpus documents support automatic expiration through configurable hourly or daily TTL policies.",
    ],
  );

  const ragClaim1 = makeSampleClaim("cl_sample_rag_1", ragSource, 1, {
    text: "Every published claim carries a 0-based sentence pointer matching the verbatim source sentence.",
    reason: "Matches sentence #1 verbatim.",
  });
  const ragClaim2 = makeSampleClaim("cl_sample_rag_2", ragSource, 4, {
    text: "The Evidence Gate blocked 18% of drafted statements with mismatched numbers prior to publication.",
    reason: "Matches sentence #4 verbatim.",
  });
  const ragContra = makeSampleClaim("cl_sample_rag_contra", ragSource, 3, {
    text: "Local mode sends drafts to a cloud API to translate every article automatically.",
    verdict: "contradicted",
    reason: "Source sentence #3 states Local mode makes zero external API calls and retains original language.",
  });

  const secClaim1 = makeSampleClaim("cl_sample_sec_1", secSource, 1, {
    text: "Public-IP validation runs on every HTTP redirect hop to block private and loopback addresses.",
    reason: "Matches sentence #1 verbatim.",
  });
  const secClaim2 = makeSampleClaim("cl_sample_sec_2", secSource, 3, {
    text: "Stored documents support automatic cleanup via hourly or daily TTL policies.",
    reason: "Matches sentence #3 verbatim.",
  });

  const items: DigestItemView[] = [
    {
      id: "sample_item_rag",
      title: ragSource.title ?? "",
      article_ids: [ragSource.article_id],
      url: ragSource.url,
      source: ragSource.source ?? "",
      published_at: SAMPLE_TIMESTAMP,
      content_kind: "full_text",
      rank_score: 0.94,
      ranking_reason: "Matches RAG & Evidence Verification",
      summary: ragClaim1.text,
      claims: [ragClaim1, ragClaim2],
      contradicted_claims: [ragContra],
      match_tier: "in_profile",
      matched_keywords: ["RAG", "Evidence Gate", "BM25"],
      matched_clusters: ["rag", "verification"],
      background: [],
      what_changed:
        "Adds sentence-level verification gating to block mismatched metrics before export.",
      translation: "",
      status: "verified",
    },
    {
      id: "sample_item_sec",
      title: secSource.title ?? "",
      article_ids: [secSource.article_id],
      url: secSource.url,
      source: secSource.source ?? "",
      published_at: SAMPLE_TIMESTAMP,
      content_kind: "full_text",
      rank_score: 0.88,
      ranking_reason: "Matches Security & Ingestion",
      summary: secClaim1.text,
      claims: [secClaim1, secClaim2],
      contradicted_claims: [],
      match_tier: "in_profile",
      matched_keywords: ["SSRF", "DNS pinning", "TTL"],
      matched_clusters: ["security"],
      background: [],
      what_changed:
        "Enforces public-IP checks per redirect hop separately from robots.txt policy.",
      translation: "",
      status: "verified",
    },
  ];

  return {
    workspace: "user",
    run_id: "sample_landing_en",
    created_at: SAMPLE_TIMESTAMP,
    status: "completed",
    verified: true,
    run_mode: "local",
    backend: "local",
    verification_backend: "local",
    profile: {
      id: "sample_profile_en",
      name: "AI & Systems Engineer (Sample)",
      interests: ["RAG", "Evidence Gate", "SSRF"],
      excluded_topics: ["sponsored"],
      description: "Static illustrative fixture for the VeriBrief landing page.",
      filters: { source_ids: [], content_kinds: [], languages: [] },
    },
    items,
    sources: [ragSource, secSource],
    warnings: [],
    metrics: {},
    trace: [],
    export_markdown: [
      "# VeriBrief Illustrative Brief",
      "",
      `- ${ragClaim1.text} [sample_rag_01 · #1]`,
      `- ${ragClaim2.text} [sample_rag_01 · #4]`,
      `- ${secClaim1.text} [sample_sec_02 · #1]`,
      `- ${secClaim2.text} [sample_sec_02 · #3]`,
    ].join("\n"),
  };
}

export const LANDING_SAMPLE_BRIEFS: Readonly<Record<Lang, BriefResult>> = {
  vi: buildViSample(),
  en: buildEnSample(),
};

export function getLandingSampleBrief(lang: Lang): BriefResult {
  return LANDING_SAMPLE_BRIEFS[lang];
}
