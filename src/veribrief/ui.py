"""Local Gradio workbench: editorial digest, source evidence and research tools.

UI callbacks delegate all business logic to Workbench. API credentials exist only
in Gradio's server-side session State and are never included in rendered records.
"""

from __future__ import annotations

import html
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

import gradio as gr

from .reader import (
    DATASET_CHOICES,
    PROCESSING_CHOICES,
    claim_explanation,
    error_text,
    mode_hint,
    processing_label,
    reader_summary,
    relevance_reason,
    status_label,
    validate_reader_selection,
    warning_text,
)
from .text import sentences

CSS = Path(__file__).with_name("ui.css").read_text(encoding="utf-8")
VERDICTS = {
    "supported": ("Khớp với nguồn", "supported"),
    "contradicted": ("Mâu thuẫn với nguồn", "contradicted"),
    "not_mentioned": ("Nguồn không đề cập", "not-mentioned"),
    "unclear": ("Chưa đủ rõ", "unclear"),
}
KINDS = {
    "full_text": "Toàn văn",
    "abstract": "Abstract",
    "feed_summary": "Tóm tắt RSS",
    "release_notes": "Release notes",
    "demo": "Giả lập",
}


def _e(value: Any) -> str:
    return html.escape(str(value if value is not None else ""), quote=True)


def _href(value: Any) -> str | None:
    """Only HTTP(S) links are rendered; strings never become raw attributes."""
    try:
        raw = str(value).strip()
        parts = urlsplit(raw)
        if parts.scheme in {"https", "http"} and parts.hostname and not parts.username and not parts.password:
            return html.escape(raw, quote=True)
    except (TypeError, ValueError):
        pass
    return None


def _link(url: Any, label: Any, css_class: str = "") -> str:
    target = _href(url)
    if target is None:
        return f'<span class="{_e(css_class)}">{_e(label)}</span>'
    return f'<a class="{_e(css_class)}" href="{target}" target="_blank" rel="noopener noreferrer">{_e(label)}</a>'


def _date(value: Any) -> str:
    return str(value or "")[:10]


def _number(value: Any, digits: int = 0) -> str:
    if value is None:
        return "—"
    try:
        return f"{float(value):,.{digits}f}"
    except (ValueError, TypeError):
        return "—"


def _cost(value: Any) -> str:
    return "Chưa biết" if value is None else f"${float(value):.5f}"


def _empty(title: str, message: str) -> str:
    return f'<section class="empty-state"><span class="eyebrow">VERIBRIEF / WORKSPACE</span><h2>{_e(title)}</h2><p>{_e(message)}</p></section>'


def _dashboard(stats: dict[str, Any]) -> str:
    return (
        '<div class="masthead"><div class="brand-lockup"><span class="brand-mark" aria-hidden="true">V</span>'
        '<div><div class="brand-name">VeriBrief<span class="brand-period">.</span></div>'
        '<div class="brand-caption">PERSONALIZED NEWS. VISIBLE EVIDENCE.</div></div></div>'
        '<div class="workspace-meta"><span class="eyebrow">CS311 / RESEARCH EDITION</span>'
        f"<span>{_number(stats.get('demo_count', 0))} bài giả lập · {_number(stats.get('live_count', 0))} bài thật"
        f" · {_number(stats.get('run_count', 0))} lần chạy</span></div></div>"
    )


def _profile_html(profile: dict[str, Any] | None) -> str:
    if not profile:
        return '<p class="profile-empty">Tạo hồ sơ trong Tuỳ chọn bản tin để bắt đầu.</p>'
    interests = profile.get("interests") or []
    first = str(interests[0]) if interests else "Chưa có mối quan tâm"
    short = first if len(first) <= 50 else first[:47].rsplit(" ", 1)[0] + "…"
    more = f" +{len(interests) - 1}" if len(interests) > 1 else ""
    return (
        '<details class="profile-brief"><summary>Mối quan tâm: '
        + _e(short + more)
        + "</summary><p>"
        + _e(" · ".join(interests))
        + "</p></details>"
    )


def _selection_hint(dataset: str, mode: str) -> str:
    short = {
        "demo": "Local không gọi API, kể cả khi bạn đã nhập key.",
        "live": "Đang chọn API: nội dung được gửi tới nhà cung cấp và có thể tính phí.",
        "auto": (
            "Tự động có thể gửi cả dữ liệu mẫu tới API tính phí khi có key."
            if dataset == "demo"
            else "Tự động dùng API khi có key; nếu không, xử lý local."
        ),
    }.get(mode, "Chọn cách xử lý trước khi tạo bản tin.")
    return (
        f'<div class="selection-hint {"api-hint" if mode != "demo" else "local-hint"}"><p>{_e(short)}</p>'
        "<details><summary>Về nguồn và cách xử lý</summary><p>"
        + _e(mode_hint(dataset, mode))
        + "</p></details></div>"
    )


def _claim_html(claim: dict[str, Any], index: int, archived: bool = False) -> str:
    label, state = VERDICTS.get(claim.get("verdict", "unclear"), ("Chưa kiểm tra", "unclear"))
    evidence = claim.get("evidence") or []
    quotes = []
    for ref in evidence:
        quotes.append(
            '<div class="source-quote"><blockquote>' + _e(ref.get("quote", "")) + "</blockquote>"
            '<div class="quote-origin">'
            + _link(ref.get("url"), "Mở bài gốc")
            + f" · Câu nguồn s{_e(ref.get('sentence_id', '—'))}</div></div>"
        )
    if not quotes:
        quotes.append('<p class="muted">Không có đoạn bằng chứng được chấp nhận cho nhận định này.</p>')
    reason = claim_explanation(claim)
    return (
        f'<li class="claim-row {"archived-claim" if archived else ""}">'
        f'<div class="claim-text"><span class="claim-index">{index:02d}</span><p>{_e(claim.get("text", ""))}</p></div>'
        f'<details class="evidence-drawer"><summary><span class="verdict verdict-{state}">{_e(label)}</span>'
        f'<span class="evidence-count">{len(evidence)} bằng chứng · xem đối chiếu</span></summary>'
        f'<div class="evidence-body"><p class="verification-reason">{_e(reason)}</p>{"".join(quotes)}'
        "</div></details></li>"
    )


def render_digest(run: dict[str, Any] | None) -> str:
    """Render concise finalized news; keep source checks available on demand."""
    if not run:
        return _empty(
            "Một bản tin, đúng điều bạn quan tâm.",
            "Chọn hồ sơ, nguồn bài và cách xử lý rồi nhấn Tạo bản tin. Dữ liệu mẫu và Local giúp bạn bắt đầu không cần key.",
        )
    options = run.get("options") or {}
    profile = run.get("profile") or {}
    verified = options.get("verify", True)
    completed = run.get("status") == "completed"
    is_demo = options.get("dataset") == "demo"
    data_badge = "DỮ LIỆU MẪU · GIẢ LẬP" if is_demo else "TIN THẬT ĐÃ THU"
    badge_style = "demo" if is_demo else "live"
    items = (run.get("items") or []) if completed else []
    evidence_note = (
        "Tóm tắt chỉ dùng nhận định có bằng chứng từ bài gốc. Đối chiếu nguồn không phải xác minh sự thật độc lập."
        if completed and verified
        else (
            "Các mục dưới đây là đầu ra thực nghiệm chưa được đối chiếu. Hãy đọc bài gốc trước khi sử dụng."
            if completed
            else "Lần chạy chưa hoàn tất; bản nháp chưa được công bố. Mở Thực nghiệm để xem bước cần xử lý."
        )
    )
    blocks = [
        '<header class="issue-header">'
        f'<div class="issue-topline"><span class="data-badge {badge_style}">{data_badge}</span>'
        f'<span class="processing-badge">{_e(processing_label(run))}</span>'
        f'<span class="issue-date">{_e(_date(run.get("created_at")))}</span></div>'
        f"<h1>Bản tin cho {_e(profile.get('name', 'bạn'))}</h1>"
        f'<p class="issue-overview">{len(items)} mục tin · {_e(status_label(run.get("status", "")))}</p></header>',
        '<p class="evidence-note">' + _e(evidence_note) + "</p>",
    ]
    if not verified:
        blocks.append(
            '<aside class="reader-alert">Kiểm chứng đang tắt. Nội dung này dành cho thực nghiệm, chưa được đối chiếu với nguồn.</aside>'
        )
    warnings = list(dict.fromkeys(warning_text(str(value)) for value in run.get("warnings") or []))
    if warnings:
        blocks.append(
            '<details class="run-notices"><summary>Lưu ý về bản tin này</summary>'
            + "".join(f"<p>{_e(warning)}</p>" for warning in warnings)
            + "</details>"
        )
    if run.get("error"):
        blocks.append(
            '<aside class="reader-alert error-message">' + _e(error_text(str(run["error"]))) + "</aside>"
        )
    if not items:
        message = (
            "Mở Kho bài & nguồn để thu tin thật, hoặc tăng khoảng ngày trong Tuỳ chọn bản tin rồi thử lại."
            if options.get("dataset") == "live" and completed
            else "Chưa có nội dung đạt yêu cầu để xuất bản. Kiểm tra lựa chọn và mở Thực nghiệm để xem bước cần xử lý; bản nháp chưa hoàn tất không được hiển thị ở đây."
        )
        blocks.append(_empty("Chưa có mục tin để đọc", message))
    for index, item in enumerate(items, 1):
        claims = item.get("claims") or []
        initial = item.get("initial_claims") or []
        current_ids = {claim.get("id") for claim in claims}
        removed = [claim for claim in initial if claim.get("id") not in current_ids]
        summary = " ".join(sentences(reader_summary(item, verified=verified, completed=completed))[:3])
        blocks.append(
            f'<article class="digest-story"><div class="story-meta"><span class="story-number">{index:02d}</span>'
            f"<span>{_e(item.get('source', ''))}</span><span>{_e(_date(item.get('published_at')))}</span>"
            f'<span class="content-kind">{_e(KINDS.get(item.get("content_kind"), item.get("content_kind", "")))}</span></div>'
            f"<h2>{_link(item.get('url'), item.get('title', 'Bài viết'))}</h2>"
        )
        if summary:
            blocks.append('<p class="story-summary">' + _e(summary) + "</p>")
        else:
            blocks.append(
                '<p class="withheld-notice">Chưa đủ bằng chứng để xuất bản tóm tắt. Mở phần đối chiếu hoặc đọc bài gốc để xem thêm.</p>'
            )
        blocks.append('<p class="interest-reason">' + _e(relevance_reason(profile, item)) + "</p>")
        review_claims = claims + removed
        source_urls = {
            ref.get("url") for claim in review_claims for ref in claim.get("evidence") or [] if ref.get("url")
        }
        if not source_urls and item.get("url"):
            source_urls.add(item["url"])
        blocks.append(
            f'<details class="story-evidence"><summary>Đối chiếu {len(review_claims)} nhận định · {len(source_urls)} nguồn</summary>'
            '<div class="story-evidence-body">'
        )
        if claims:
            blocks.append(
                '<ol class="claims-list">'
                + "".join(_claim_html(claim, i) for i, claim in enumerate(claims, 1))
                + "</ol>"
            )
        if removed:
            blocks.append(
                f'<details class="removed-drawer"><summary>Nhận định đã bỏ khỏi tóm tắt · {len(removed)}</summary><ol class="claims-list">'
                + "".join(_claim_html(claim, i, archived=True) for i, claim in enumerate(removed, 1))
                + "</ol></details>"
            )
        if not review_claims:
            blocks.append(
                "<p>Chưa có nhận định đạt yêu cầu. Xem dấu vết ở Thực nghiệm để biết bước chưa hoàn tất.</p>"
            )
        blocks.append("</div></details>")
        background = item.get("background") or []
        if background or item.get("what_changed"):
            blocks.append(
                '<details class="background-drawer"><summary>Bối cảnh từ các bài trước</summary><div class="background-body">'
            )
            if item.get("what_changed"):
                blocks.append("<p>" + _e(item["what_changed"]) + "</p>")
            for old in background:
                blocks.append(
                    '<div class="background-item">'
                    + _link(old.get("url"), old.get("title", "Bài cũ"))
                    + f"<span>{_e(_date(old.get('published_at')))}</span><p>{_e(old.get('excerpt', ''))}</p></div>"
                )
            blocks.append("</div></details>")
        if item.get("translation") and summary and verified:
            blocks.append(
                '<details class="translation-drawer"><summary>Bản dịch tiếng Việt</summary><p>'
                + _e(item["translation"])
                + '</p><p class="translation-caveat">Bản dịch bổ sung chưa được kiểm chứng song ngữ độc lập; hãy đối chiếu bản tiếng Anh khi cần.</p></details>'
            )
        blocks.append(
            '<div class="story-footer">'
            + _link(item.get("url"), "Đọc bài gốc")
            + "<span>"
            + _e(status_label(item.get("status", "")))
            + "</span></div></article>"
        )
    blocks.append('<div class="issue-end"><span>V.</span><p>Đọc gọn hơn. Hiểu rõ nguồn.</p></div>')
    return "".join(blocks)


def _article_rows(articles: list[dict[str, Any]]) -> list[list[Any]]:
    return [
        [
            a.get("title", ""),
            a.get("source", ""),
            _date(a.get("published_at")),
            KINDS.get(a.get("content_kind"), a.get("content_kind", "")),
            a.get("id", ""),
        ]
        for a in articles
    ]


def _article_html(article: dict[str, Any] | None) -> str:
    if not article:
        return _empty(
            "Kho bài của bạn",
            "Chọn một bài trong danh sách để đọc toàn bộ nội dung đang lưu và kiểm tra xuất xứ.",
        )
    marker = "DỮ LIỆU GIẢ LẬP" if article.get("is_demo") else "NGUỒN THẬT"
    content = "".join(
        "<p>" + _e(p) + "</p>" for p in str(article.get("content", "")).splitlines() if p.strip()
    )
    return (
        '<article class="article-reader"><span class="eyebrow">'
        + marker
        + "</span><h2>"
        + _e(article.get("title", ""))
        + '</h2><p class="reader-meta">'
        + _e(article.get("source", ""))
        + " · "
        + _e(_date(article.get("published_at")))
        + " · "
        + _e(KINDS.get(article.get("content_kind"), article.get("content_kind", "")))
        + "</p>"
        + _link(article.get("url"), "Mở nguồn gốc")
        + '<div class="reader-content">'
        + content
        + "</div></article>"
    )


def _run_choices(runs: list[dict[str, Any]]) -> list[tuple[str, str]]:
    return [
        (
            f"{_date(r.get('created_at'))} · {r.get('profile_name', '')} · {r.get('dataset', '')} · {str(r.get('run_id', ''))[:10]}",
            r["run_id"],
        )
        for r in runs
    ]


def _trace_rows(run: dict[str, Any] | None) -> list[list[Any]]:
    return [
        [
            t.get("stage", ""),
            t.get("status", ""),
            round(float(t.get("duration_ms") or 0), 2),
            t.get("message", ""),
        ]
        for t in (run or {}).get("trace", [])
    ]


RUBRICS = {
    "relevance": [
        ("0", "Không liên quan", "Không giúp người đọc theo hồ sơ đã nêu."),
        ("1", "Liên quan ít", "Có nhắc chủ đề nhưng chỉ bên lề hoặc ít giá trị thực tế."),
        ("2", "Hữu ích", "Nội dung liên quan rõ và đáng đọc cho hồ sơ."),
        ("3", "Rất phù hợp", "Thông tin mới, quan trọng hoặc có thể áp dụng trực tiếp cho hồ sơ."),
    ],
    "dedup": [
        ("same", "Cùng sự kiện", "Cùng một lần ra mắt, phiên bản, thông báo hoặc sự cố cụ thể."),
        ("different", "Khác sự kiện", "Khác lần cập nhật, hoặc một bài ra mắt và một bài đánh giá sau đó."),
        ("unclear", "Chưa rõ", "Thiếu thông tin để xác định hai bài có cùng sự kiện hay không."),
    ],
    "claims": [
        (
            "supported",
            "Được nguồn ủng hộ",
            "Bài gốc cung cấp bằng chứng cho toàn bộ nhận định, kể cả số liệu và điều kiện.",
        ),
        ("contradicted", "Mâu thuẫn với nguồn", "Bài gốc đưa thông tin trực tiếp trái với nhận định."),
        (
            "not_mentioned",
            "Nguồn không đề cập",
            "Bài gốc không cung cấp bằng chứng ủng hộ hoặc bác bỏ nhận định.",
        ),
        ("unclear", "Chưa rõ", "Nhận định hoặc bằng chứng mơ hồ, không đủ để chọn ba nhãn còn lại."),
    ],
}


def _rubric_html(kind: str) -> str:
    rows = "".join(
        f"<li><strong>{_e(code)} · {_e(label)}</strong><p>{_e(description)}</p></li>"
        for code, label, description in RUBRICS.get(kind, [])
    )
    return (
        '<aside class="annotation-rubric"><span class="eyebrow">HƯỚNG DẪN CHẤM CHUNG</span>'
        "<ol>" + rows + '</ol><p class="rubric-rule">Chấm độc lập theo nội dung đang đọc. '
        "Không suy đoán từ tên mẫu hoặc dùng kiến thức bên ngoài để thay thế bằng chứng.</p></aside>"
    )


def _label_choices(kind: str, labels: list[str]) -> list[tuple[str, str]]:
    descriptions = {code: label for code, label, _ in RUBRICS.get(kind, [])}
    return [(f"{code} · {descriptions.get(str(code), str(code))}", str(code)) for code in labels]


def _task_article(article: dict[str, Any], section: str) -> str:
    # Only reading fields are included. Fixture/gold/event metadata stays hidden.
    return (
        '<section class="task-article"><span class="eyebrow">' + _e(section) + "</span>"
        "<h3>" + _e(article.get("title", "Bài nguồn")) + "</h3>"
        '<p class="task-source-meta">'
        + _e(article.get("source", ""))
        + " · "
        + _e(_date(article.get("published_at")))
        + " · "
        + _e(KINDS.get(article.get("content_kind"), article.get("content_kind", "")))
        + "</p>"
        + _link(article.get("url"), "Mở bài gốc")
        + '<div class="task-source-text">'
        + _e(article.get("content", ""))
        + "</div></section>"
    )


def _task_html(task: dict[str, Any] | None) -> str:
    if not task:
        return _empty(
            "Chưa có mẫu gán nhãn",
            "Tạo bản tin hoặc nạp thêm bài, sau đó tải mẫu. Dùng tên người chấm riêng để đo độ đồng thuận độc lập.",
        )
    payload = task.get("payload") or {}
    blocks = ['<div class="annotation-payload"><span class="eyebrow">MẪU GÁN NHÃN ĐỘC LẬP</span>']
    if payload.get("dataset") == "demo":
        blocks.append(
            '<p class="task-demo-notice">Dữ liệu giả lập để tập sử dụng công cụ; không dùng làm nhãn tin thật.</p>'
        )
    profile = payload.get("profile")
    if isinstance(profile, dict):
        blocks.append(
            '<section class="task-profile"><span class="eyebrow">HỒ SƠ NGƯỜI ĐỌC</span><h3>'
            + _e(profile.get("name", ""))
            + "</h3><p>"
            + _e(" · ".join(profile.get("interests") or []))
            + "</p>"
        )
        if profile.get("description"):
            blocks.append("<p>" + _e(profile["description"]) + "</p>")
        if profile.get("excluded_topics"):
            blocks.append(
                "<p><strong>Loại trừ:</strong> " + _e(", ".join(profile["excluded_topics"])) + "</p>"
            )
        blocks.append("</section>")
    if payload.get("claim"):
        blocks.append(
            '<section class="task-claim"><span class="eyebrow">NHẬN ĐỊNH CẦN ĐỐI CHIẾU</span>'
            "<blockquote>" + _e(payload["claim"]) + "</blockquote></section>"
        )
    if isinstance(payload.get("article"), dict):
        blocks.append(_task_article(payload["article"], "NỘI DUNG BÀI VIẾT"))
    for key, section in (("first", "BÀI A"), ("second", "BÀI B")):
        if isinstance(payload.get(key), dict):
            blocks.append(_task_article(payload[key], section))
    for index, article in enumerate(payload.get("articles") or [], 1):
        if isinstance(article, dict):
            blocks.append(_task_article(article, f"NGUỒN ĐỐI CHIẾU {index}"))
    blocks.append('<p class="task-reference">Mã mẫu: ' + _e(task.get("task_id", "")) + "</p></div>")
    return "".join(blocks)


def _price(value: Any) -> float | None:
    if value is None or str(value).strip() == "":
        return None
    result = float(value)
    if result < 0:
        raise ValueError("Giá API không được âm.")
    return result


def _error_message(exc: Exception, credentials: dict[str, Any] | None = None) -> str:
    message = (
        str(exc)[:700]
        if isinstance(exc, (ValueError, RuntimeError))
        else "Thao tác chưa hoàn tất. Kiểm tra cấu hình và nhật ký local để biết thêm chi tiết."
    )
    for key in ("llm_api_key", "jev_api_key"):
        secret = str((credentials or {}).get(key) or "")
        if secret:
            message = message.replace(secret, "[KEY ĐÃ CHE]")
    return "Chưa thực hiện được: " + error_text(message)


def build_app(workbench: Any = None) -> gr.Blocks:
    """Create the app without starting a server, fetching news or using API keys."""
    if workbench is None:
        from veribrief.service import Workbench

        workbench = Workbench()
    stats = workbench.dashboard()
    if not stats.get("demo_count"):
        workbench.seed_demo()
        stats = workbench.dashboard()
    profiles = workbench.profiles()
    profile_choices = [(p["name"], p["id"]) for p in profiles]
    profile_id = profiles[0]["id"] if profiles else None
    latest = None
    if stats.get("latest_run_id"):
        try:
            latest = workbench.get_run(stats["latest_run_id"])
        except (ValueError, RuntimeError):
            pass
    latest_profile_id = ((latest or {}).get("profile") or {}).get("id")
    if any(profile["id"] == latest_profile_id for profile in profiles):
        profile_id = latest_profile_id
    selected_profile = next((profile for profile in profiles if profile["id"] == profile_id), None)
    initial_dataset = ((latest or {}).get("options") or {}).get("dataset", "demo")
    if initial_dataset not in {"demo", "live"}:
        initial_dataset = "demo"
    sources = workbench.sources()
    source_choices = [(f"{s.get('name', s['id'])} · {s.get('kind', '')}", s["id"]) for s in sources]
    initial_articles = workbench.articles(dataset="demo", limit=200)
    run_choices = _run_choices(workbench.runs())

    with gr.Blocks(title="VeriBrief · CS311", analytics_enabled=False, fill_width=True) as app:
        credentials_state = gr.State({}, time_to_live=3600)
        current_run = gr.State(latest)
        articles_state = gr.State(initial_articles)
        tasks_state = gr.State([])
        masthead = gr.HTML(_dashboard(stats), elem_id="masthead")
        with gr.Tabs(elem_id="workspace-tabs"):
            with gr.Tab("Bản tin", id="digest"):  # noqa: SIM117 -- preserve visible layout hierarchy
                with gr.Row(elem_classes="digest-layout", equal_height=False):
                    with gr.Column(scale=1, min_width=285, elem_id="control-desk"):
                        gr.HTML(
                            '<div class="desk-heading"><span class="eyebrow">TUYỂN CHỌN CHO BẠN</span><h2>Đọc có chọn lọc.</h2></div>'
                        )
                        profile_select = gr.Dropdown(
                            profile_choices, value=profile_id, label="Hồ sơ người đọc", interactive=True
                        )
                        profile_note = gr.HTML(_profile_html(selected_profile), elem_classes="profile-note")
                        with gr.Row(elem_id="reader-selection-row"):
                            dataset = gr.Radio(
                                DATASET_CHOICES,
                                value=initial_dataset,
                                label="Nguồn bài",
                                elem_id="reader-dataset",
                                scale=1,
                                min_width=140,
                            )
                            mode = gr.Dropdown(
                                PROCESSING_CHOICES,
                                value="demo",
                                label="Cách xử lý",
                                elem_id="reader-processing",
                                scale=1,
                                min_width=140,
                            )
                        selection_hint = gr.HTML(
                            _selection_hint(initial_dataset, "demo"), elem_id="reader-selection-hint"
                        )
                        generate_button = gr.Button(
                            "Tạo bản tin", variant="primary", elem_id="generate-button"
                        )
                        digest_status = gr.Markdown("", elem_id="digest-status")
                        with gr.Accordion(
                            "Tuỳ chọn bản tin · số mục, ngày, hồ sơ", open=False, elem_id="reader-options"
                        ):
                            with gr.Row():
                                top_k = gr.Slider(1, 20, value=10, step=1, label="Số mục tin")
                                days = gr.Slider(1, 30, value=7, step=1, label="Trong số ngày")
                            with gr.Accordion("Tạo / sửa hồ sơ", open=False):
                                profile_name = gr.Textbox(
                                    label="Tên hồ sơ", placeholder="Ví dụ: Lập trình viên backend"
                                )
                                profile_interests = gr.Textbox(
                                    label="Mối quan tâm bằng tiếng Anh",
                                    lines=3,
                                    placeholder="Python, databases, distributed systems",
                                )
                                profile_excluded = gr.Textbox(
                                    label="Chủ đề loại trừ", placeholder="gaming, advertising"
                                )
                                profile_edit = gr.Checkbox(False, label="Cập nhật hồ sơ đang chọn")
                                save_profile_button = gr.Button("Lưu hồ sơ")
                                profile_save_status = gr.Markdown("")
                    with gr.Column(scale=3, min_width=320, elem_id="reading-column"):
                        digest_html = gr.HTML(render_digest(latest), elem_id="digest-reader")
                        with gr.Accordion("Xuất bản tin & phản hồi", open=False):
                            gr.Markdown(
                                "Xuất file local để lưu và trình bày. Ứng dụng không tự gửi email hoặc đăng công khai."
                            )
                            export_button = gr.Button("Chuẩn bị file tải xuống")
                            with gr.Row():
                                export_html = gr.File(label="HTML", interactive=False)
                                export_md = gr.File(label="Markdown", interactive=False)
                                export_json = gr.File(label="JSON + dấu vết", interactive=False)
                            feedback_rating = gr.Slider(
                                1, 5, value=4, step=1, label="Bản tin này hữu ích thế nào?"
                            )
                            feedback_comment = gr.Textbox(
                                label="Góp ý", placeholder="Tin nào còn thiếu hoặc chưa phù hợp?"
                            )
                            feedback_button = gr.Button("Lưu phản hồi")
                            feedback_status = gr.Markdown("")

            with gr.Tab("Kho bài & nguồn", id="sources"):
                gr.HTML(
                    '<div class="section-heading"><span class="eyebrow">THE SOURCE DESK</span><h1>Đọc được nguồn, mới tin được bản tóm tắt.</h1><p>Dữ liệu thật và giả lập được lưu riêng. Abstract, RSS summary và toàn văn luôn có nhãn phân biệt.</p></div>'
                )
                with gr.Row(equal_height=False):
                    with gr.Column(scale=1, min_width=300):
                        library_dataset = gr.Radio(
                            [("Giả lập", "demo"), ("Tin thật", "live")], value="demo", label="Kho đang xem"
                        )
                        library_search = gr.Textbox(
                            label="Tìm trong kho", placeholder="Tiêu đề, nội dung, chủ đề…"
                        )
                        library_refresh = gr.Button("Lọc / tải lại kho")
                        seed_button = gr.Button("Nạp lại corpus demo")
                        library_status = gr.Markdown(f"{len(initial_articles)} bài trong kho giả lập.")
                        with gr.Accordion("Thu thập tin thật", open=False):
                            source_select = gr.CheckboxGroup(
                                source_choices, value=[s["id"] for s in sources], label="Nguồn thu thập"
                            )
                            collection_limit = gr.Slider(1, 50, value=10, step=1, label="Tối đa mỗi nguồn")
                            collection_days = gr.Slider(1, 90, value=7, step=1, label="Khoảng ngày")
                            collect_button = gr.Button("Thu thập vào SQLite", variant="primary")
                            collection_result = gr.JSON(label="Kết quả theo nguồn")
                        with gr.Accordion("Danh mục và ghi chú nguồn", open=False):
                            gr.JSON(value=sources, label="Nguồn đã cấu hình")
                    with gr.Column(scale=3, min_width=320):
                        article_table = gr.Dataframe(
                            headers=["Tiêu đề", "Nguồn", "Ngày", "Nội dung", "ID"],
                            value=_article_rows(initial_articles),
                            datatype=["str"] * 5,
                            interactive=False,
                            wrap=True,
                            label="Chọn một hàng để đọc bài",
                            elem_id="article-table",
                        )
                        article_reader = gr.HTML(_article_html(None), elem_id="article-reader")

            with gr.Tab("Thực nghiệm", id="experiments"):
                gr.HTML(
                    '<div class="section-heading"><span class="eyebrow">MEASURE, THEN CLAIM</span><h1>Mỗi kết luận cần một phép đo.</h1><p>So sánh chất lượng, độ trễ và chi phí trên cùng dữ liệu. Smoke benchmark giả lập chỉ kiểm tra đường chạy.</p></div>'
                )
                with gr.Accordion("Tuỳ chọn thực nghiệm cho lần tạo tiếp theo", open=False):
                    backend = gr.Dropdown(
                        [
                            ("Tự động", "auto"),
                            ("Local baseline", "local"),
                            ("LLM structured output", "llm"),
                            ("BGE cross-encoder", "cross_encoder"),
                            ("Jev", "jev"),
                        ],
                        value="auto",
                        label="Backend quyết định",
                    )
                    embedding = gr.Dropdown(
                        [
                            ("LSA dense — local", "lsa"),
                            ("Sentence Transformers", "sentence_transformer"),
                        ],
                        value="lsa",
                        label="Embedding",
                    )
                    candidate_k = gr.Slider(10, 100, value=50, step=5, label="Số ứng viên trước rerank")
                    dedup = gr.Checkbox(True, label="Gộp cùng sự kiện")
                    history = gr.Checkbox(True, label="Truy hồi bối cảnh bài cũ")
                    verify = gr.Checkbox(True, label="Kiểm chứng từng nhận định")
                    routing = gr.Checkbox(True, label="Định tuyến mô hình")
                    multi_agent = gr.Checkbox(True, label="Tách vai trò agent")
                    translate = gr.Checkbox(False, label="Dịch tiếng Việt sau kiểm chứng (cần LLM)")
                    gr.Markdown(
                        "BGE dùng cho xếp hạng và gộp trùng; bộ kiểm chứng được ghi riêng trong mỗi lần chạy. "
                        "BGE và Sentence Transformers có thể tải trọng số lần đầu; chọn LSA/Local để tránh tải mô hình. "
                        "Nếu đang chọn Local ở tab Bản tin, không chọn bộ quyết định LLM/Jev hoặc bật dịch tiếng Việt."
                    )
                with gr.Row():
                    history_select = gr.Dropdown(
                        run_choices, value=(latest or {}).get("run_id"), label="Lịch sử lần chạy", scale=4
                    )
                    history_refresh = gr.Button("Tải lại lịch sử", scale=1)
                    history_open = gr.Button("Mở lần chạy", scale=1, variant="primary")
                history_status = gr.Markdown(
                    "Các chỉ số verifier bên dưới là dự đoán của hệ thống, không thay thế nhãn người."
                )
                with gr.Row(equal_height=False):
                    run_metrics = gr.JSON(
                        value=(latest or {}).get("metrics", {}), label="Metric của lần chạy", scale=1
                    )
                    trace_table = gr.Dataframe(
                        headers=["Bước", "Trạng thái", "Thời gian (ms)", "Kết quả"],
                        value=_trace_rows(latest),
                        datatype=["str", "str", "number", "str"],
                        interactive=False,
                        wrap=True,
                        label="Dấu vết từng bước",
                        scale=2,
                    )
                with gr.Accordion("Bản ghi đầy đủ: cấu hình, quyết định, usage", open=False):
                    run_record = gr.JSON(value=latest or {}, label="Run record (không chứa API key)")
                with gr.Row(equal_height=False):
                    with gr.Column():
                        gr.Markdown(
                            "### Kiểm tra pipeline local\nChạy bộ mẫu giả lập có đáp án cố định để phát hiện lỗi triển khai. Không dùng kết quả này làm benchmark trên tin thật."
                        )
                        eval_demo_button = gr.Button("Chạy smoke benchmark giả lập")
                        demo_evaluation = gr.JSON(label="Kết quả smoke benchmark")
                    with gr.Column():
                        gr.Markdown(
                            "### Nhãn độc lập của người\nTổng hợp nhãn đã lưu, kiểm tra độ đồng thuận và chỉ tính metric khi có dữ liệu hợp lệ. Không tự sinh nhãn người."
                        )
                        eval_human_button = gr.Button("Đánh giá từ nhãn đã lưu")
                        human_evaluation = gr.JSON(label="Độ đồng thuận & đánh giá")

            with gr.Tab("Gán nhãn", id="annotation"):
                gr.HTML(
                    '<div class="section-heading"><span class="eyebrow">HUMAN GROUND TRUTH</span><h1>Đáp án chuẩn bắt đầu từ người đọc.</h1><p>Hai người chấm độc lập, cùng một hướng dẫn. Không xem dự đoán của mô hình để quyết định nhãn.</p></div>'
                )
                with gr.Row(equal_height=False):
                    with gr.Column(scale=1, min_width=290):
                        annotation_kind = gr.Radio(
                            [
                                ("Độ liên quan", "relevance"),
                                ("Cùng sự kiện", "dedup"),
                                ("Kiểm chứng nhận định", "claims"),
                            ],
                            value="relevance",
                            label="Bộ nhãn",
                        )
                        task_refresh = gr.Button("Tải mẫu gán nhãn", variant="primary")
                        task_select = gr.Dropdown([], label="Mẫu đang chấm", interactive=True)
                        annotator = gr.Textbox(label="Mã người chấm", placeholder="Ví dụ: annotator_A")
                        annotation_label = gr.Radio([], label="Nhãn của bạn", interactive=True)
                        with gr.Accordion("Thang điểm và quy tắc gán nhãn", open=True):
                            annotation_rubric = gr.HTML(
                                _rubric_html("relevance"), elem_id="annotation-rubric"
                            )
                        annotation_notes = gr.Textbox(label="Giải thích / điểm mơ hồ", lines=3)
                        annotation_save = gr.Button("Lưu nhãn")
                        annotation_status = gr.Markdown(
                            "Mỗi người chấm dùng một mã ổn định. Mẫu đã chấm có thể cập nhật bằng cùng mã."
                        )
                        annotation_export = gr.Button("Xuất bộ nhãn CSV")
                        annotation_tasks_file = gr.File(label="Các mẫu", interactive=False)
                        annotation_labels_file = gr.File(label="Nhãn người chấm", interactive=False)
                    with gr.Column(scale=3, min_width=320):
                        task_payload = gr.HTML(_task_html(None), elem_id="annotation-reader")

            with gr.Tab("Cấu hình API", id="settings"):
                gr.HTML(
                    '<div class="section-heading"><span class="eyebrow">LOCAL FIRST / MODEL READY</span><h1>Không có key? Vẫn chạy trọn luồng.</h1><p>Nhập key khi muốn dùng mô hình thật. Key được che, giữ trong bộ nhớ phiên và không lưu vào SQLite, file xuất hay lịch sử trình duyệt của ứng dụng.</p></div>'
                )
                gr.Markdown(
                    "Để lưu cấu hình qua các lần khởi động, tự tạo `.env` theo `.env.example`. Không đưa key vào bài báo cáo hoặc commit Git. Giá để trống được ghi là **chưa biết**."
                )
                with gr.Row(equal_height=False):
                    with gr.Column(elem_classes="settings-panel"):
                        gr.Markdown(
                            "### LLM · OpenAI-compatible\nDùng cho viết, tách nhận định, kiểm chứng và biên tập. Endpoint có thể trỏ tới mô hình local tương thích `/v1`."
                        )
                        llm_key = gr.Textbox(
                            type="password",
                            label="API key LLM",
                            placeholder="Để trống nếu dùng .env hoặc demo",
                        )
                        llm_url = gr.Textbox(value="https://api.openai.com/v1", label="Base URL")
                        with gr.Row():
                            llm_model = gr.Textbox(value="gpt-4.1-mini", label="Mô hình mặc định")
                            llm_large = gr.Textbox(value="gpt-4.1", label="Mô hình cho bài phức tạp")
                        with gr.Row():
                            llm_input_price = gr.Textbox(
                                label="USD / triệu input token", placeholder="Không bắt buộc"
                            )
                            llm_output_price = gr.Textbox(
                                label="USD / triệu output token", placeholder="Không bắt buộc"
                            )
                    with gr.Column(elem_classes="settings-panel"):
                        gr.Markdown(
                            "### Jev · TypeSafe\nBackend quyết định bổ sung cho xếp hạng, gộp trùng và kiểm chứng. Không cần Jev để chạy đề tài."
                        )
                        jev_key = gr.Textbox(
                            type="password", label="API key TypeSafe", placeholder="Không bắt buộc"
                        )
                        jev_url = gr.Textbox(value="https://api.typesafe.ai/v1", label="Base URL Jev")
                        jev_model = gr.Textbox(value="jev-latest", label="Mô hình Jev")
                        jev_input_price = gr.Textbox(
                            label="USD / triệu input token Jev", placeholder="Không bắt buộc"
                        )
                        gr.Markdown(
                            "BGE và Sentence Transformers chạy cục bộ, cần cài extras `models` và tải trọng số lần đầu. Chọn LSA để demo hoàn toàn offline."
                        )
                with gr.Row():
                    settings_save = gr.Button("Dùng cấu hình trong phiên này", variant="primary")
                    settings_clear = gr.Button("Xoá key khỏi phiên")
                    settings_probe = gr.Button("Kiểm tra kết nối API")
                settings_status = gr.Markdown(
                    "Chưa nhập key trong phiên. Demo local sẵn sàng; `.env` nếu có sẽ do backend đọc."
                )
                probe_result = gr.JSON(label="Trạng thái kết nối (lệnh này gọi API thật)")
        gr.HTML(
            '<footer class="app-footer"><strong>VeriBrief.</strong><span>CS311 · Python / SQLite / LangGraph / Gradio</span><span>Local workspace · Evidence before confidence</span></footer>'
        )

        def choose_profile(selected: str):
            match = next((p for p in workbench.profiles() if p["id"] == selected), None)
            return _profile_html(match)

        def save_profile(name, interests, excluded, edit, selected):
            try:
                saved = workbench.save_profile(name, interests, excluded, selected if edit else "")
                updated = workbench.profiles()
                return (
                    gr.Dropdown(choices=[(p["name"], p["id"]) for p in updated], value=saved["id"]),
                    "Đã lưu hồ sơ.",
                    _profile_html(saved),
                )
            except Exception as exc:  # noqa: BLE001 -- sanitize every UI boundary
                raise gr.Error(_error_message(exc)) from None

        def generate(
            selected,
            data,
            processing,
            decision,
            embed,
            count,
            candidates,
            period,
            do_dedup,
            do_history,
            do_verify,
            do_route,
            do_multi,
            do_translate,
            credentials,
            previous,
        ):
            if not selected:
                raise gr.Error("Tạo hoặc chọn một hồ sơ trước khi chạy.")
            try:
                validate_reader_selection(processing, decision, do_translate)
            except ValueError as exc:
                yield (
                    previous,
                    gr.skip(),
                    _error_message(exc, credentials),
                    gr.skip(),
                    gr.skip(),
                    gr.skip(),
                    gr.skip(),
                    gr.skip(),
                )
                return
            yield (
                previous,
                gr.skip(),
                "Đang tạo bản tin và đối chiếu nguồn. Kết quả sẽ xuất hiện khi hoàn tất.",
                gr.skip(),
                gr.skip(),
                gr.skip(),
                gr.skip(),
                gr.skip(),
            )
            options = {
                "dataset": data,
                "mode": processing,
                "backend": decision,
                "embedding": embed,
                "top_k": int(count),
                "candidate_k": int(candidates),
                "days": int(period),
                "deduplicate": do_dedup,
                "history": do_history,
                "verify": do_verify,
                "routing": do_route,
                "multi_agent": do_multi,
                "translate": do_translate,
                "max_rounds": 2,
            }
            try:
                result = workbench.generate(selected, options, credentials or None)
                message = "Bản tin đã sẵn sàng. Mở phần đối chiếu khi cần xem nguồn, hoặc xuất file để lưu."
                if result.get("status") == "failed":
                    message = "**Chưa tạo được bản tin.** " + error_text(str(result.get("error") or ""))
                yield (
                    result,
                    render_digest(result),
                    message,
                    _dashboard(workbench.dashboard()),
                    result.get("metrics", {}),
                    _trace_rows(result),
                    result,
                    gr.Dropdown(choices=_run_choices(workbench.runs()), value=result["run_id"]),
                )
            except Exception as exc:  # noqa: BLE001 -- sanitize every UI boundary
                yield (
                    previous,
                    gr.skip(),
                    _error_message(exc, credentials),
                    _dashboard(workbench.dashboard()),
                    gr.skip(),
                    gr.skip(),
                    gr.skip(),
                    gr.Dropdown(choices=_run_choices(workbench.runs())),
                )

        def export_digest(run):
            if not run:
                raise gr.Error("Tạo hoặc mở một lần chạy trước khi xuất bản tin.")
            try:
                paths = workbench.export(run["run_id"])
                return paths["html"], paths["markdown"], paths["json"]
            except Exception as exc:  # noqa: BLE001 -- sanitize every UI boundary
                raise gr.Error(_error_message(exc)) from None

        def save_feedback(run, rating, comment):
            if not run:
                raise gr.Error("Chưa có bản tin để phản hồi.")
            try:
                return workbench.feedback(run["run_id"], int(rating), comment).get(
                    "message", "Đã lưu phản hồi."
                )
            except Exception as exc:  # noqa: BLE001 -- sanitize every UI boundary
                raise gr.Error(_error_message(exc)) from None

        def load_articles(data, query):
            try:
                articles = workbench.articles(dataset=data, query=query, limit=200)
                label = "giả lập" if data == "demo" else "tin thật"
                return (
                    articles,
                    _article_rows(articles),
                    f"{len(articles)} bài trong kho {label} (hiển thị tối đa 200).",
                    _article_html(None),
                    _dashboard(workbench.dashboard()),
                )
            except Exception as exc:  # noqa: BLE001 -- sanitize every UI boundary
                raise gr.Error(_error_message(exc)) from None

        def select_article(articles, event: gr.SelectData):
            try:
                row = event.index[0] if isinstance(event.index, (list, tuple)) else event.index
                return _article_html(articles[int(row)])
            except (IndexError, KeyError, ValueError, TypeError):
                return _article_html(None)

        def seed_and_reload(data, query):
            try:
                workbench.seed_demo()
                return load_articles(data, query)
            except Exception as exc:  # noqa: BLE001 -- sanitize every UI boundary
                raise gr.Error(_error_message(exc)) from None

        def collect(selected, limit, period):
            if not selected:
                raise gr.Error("Chọn ít nhất một nguồn thu thập.")
            try:
                result = workbench.collect(selected, limit_per_source=int(limit), days=int(period))
                articles = workbench.articles(dataset="live", limit=200)
                return (
                    result,
                    "live",
                    articles,
                    _article_rows(articles),
                    result.get("message", "Đã thu thập; xem kết quả từng nguồn."),
                    _dashboard(workbench.dashboard()),
                )
            except Exception as exc:  # noqa: BLE001 -- sanitize every UI boundary
                raise gr.Error(_error_message(exc)) from None

        def refresh_runs():
            return gr.Dropdown(choices=_run_choices(workbench.runs()))

        def open_run(identifier):
            if not identifier:
                raise gr.Error("Chọn một lần chạy trong lịch sử.")
            try:
                result = workbench.get_run(identifier)
                return (
                    result,
                    render_digest(result),
                    result.get("metrics", {}),
                    _trace_rows(result),
                    result,
                    "Đã mở kết quả lưu trước đó ở tab Bản tin. Lần tạo tiếp theo vẫn theo lựa chọn xử lý hiện tại.",
                )
            except Exception as exc:  # noqa: BLE001 -- sanitize every UI boundary
                raise gr.Error(_error_message(exc)) from None

        def evaluate_demo():
            try:
                return workbench.evaluate_demo()
            except Exception as exc:  # noqa: BLE001 -- sanitize every UI boundary
                raise gr.Error(_error_message(exc)) from None

        def evaluate_human():
            try:
                return workbench.evaluate_annotations()
            except Exception as exc:  # noqa: BLE001 -- sanitize every UI boundary
                raise gr.Error(_error_message(exc)) from None

        def refresh_tasks(kind):
            try:
                tasks = workbench.annotation_tasks(kind=kind, limit=50)
                first = tasks[0] if tasks else None
                choices = [
                    (f"{index + 1:02d} · {task['task_id']}", task["task_id"])
                    for index, task in enumerate(tasks)
                ]
                return (
                    tasks,
                    gr.Dropdown(choices=choices, value=first["task_id"] if first else None),
                    _task_html(first),
                    gr.Radio(choices=_label_choices(kind, (first or {}).get("labels", [])), value=None),
                    f"{len(tasks)} mẫu được tải. Nhãn của người khác không hiển thị trong workspace này.",
                    _rubric_html(kind),
                )
            except Exception as exc:  # noqa: BLE001 -- sanitize every UI boundary
                raise gr.Error(_error_message(exc)) from None

        def select_task(identifier, tasks):
            found = next((t for t in tasks if t["task_id"] == identifier), None)
            return (
                _task_html(found),
                gr.Radio(
                    choices=_label_choices((found or {}).get("kind", ""), (found or {}).get("labels", [])),
                    value=None,
                ),
                "",
            )

        def save_annotation(identifier, person, label, notes):
            if not identifier or not person or label is None:
                raise gr.Error("Chọn mẫu, nhập mã người chấm và chọn nhãn trước khi lưu.")
            try:
                return workbench.save_annotation(identifier, person.strip(), str(label), notes).get(
                    "message", "Đã lưu nhãn."
                )
            except Exception as exc:  # noqa: BLE001 -- sanitize every UI boundary
                raise gr.Error(_error_message(exc)) from None

        def export_annotations():
            try:
                paths = workbench.export_annotations()
                return paths["tasks"], paths["annotations"]
            except Exception as exc:  # noqa: BLE001 -- sanitize every UI boundary
                raise gr.Error(_error_message(exc)) from None

        def save_settings(key, base, model, large, inp, out, jev, jbase, jmodel, jprice, previous):
            try:
                settings = {
                    "llm_base_url": base.strip(),
                    "llm_model": model.strip(),
                    "llm_large_model": large.strip(),
                    "llm_input_price": _price(inp),
                    "llm_output_price": _price(out),
                    "jev_base_url": jbase.strip(),
                    "jev_model": jmodel.strip(),
                    "jev_input_price": _price(jprice),
                }
                for name, supplied in (("llm_api_key", key), ("jev_api_key", jev)):
                    effective = str(supplied or (previous or {}).get(name) or "").strip()
                    if effective:
                        settings[name] = effective
                llm_status = "đã có key phiên" if settings.get("llm_api_key") else "dùng .env nếu có"
                jev_status = "đã có key phiên" if settings.get("jev_api_key") else "chưa nhập key phiên"
                return (
                    settings,
                    "",
                    "",
                    f"Đã áp dụng trong phiên này. LLM: {llm_status}; Jev: {jev_status}. Key không được ghi xuống file.",
                )
            except Exception as exc:  # noqa: BLE001 -- sanitize every UI boundary
                raise gr.Error(_error_message(exc, previous)) from None

        def clear_settings():
            return (
                {},
                "",
                "",
                "Đã xoá key và cấu hình khỏi phiên. `.env` trên máy nếu có vẫn được backend sử dụng.",
            )

        def probe(settings):
            try:
                result = workbench.probe(settings or {})
                return {
                    name: {
                        **record,
                        "message": (
                            "Kết nối thành công."
                            if record.get("ok")
                            else error_text(
                                "Missing API key"
                                if "key" in str(record.get("message", "")).lower()
                                else str(record.get("message", ""))
                            )
                        ),
                    }
                    for name, record in result.items()
                }
            except Exception as exc:  # noqa: BLE001 -- sanitize every UI boundary
                raise gr.Error(_error_message(exc, settings)) from None

        private = {"api_visibility": "private"}
        profile_select.change(choose_profile, profile_select, profile_note, **private)
        dataset.change(_selection_hint, [dataset, mode], selection_hint, **private)
        mode.change(_selection_hint, [dataset, mode], selection_hint, **private)
        save_profile_button.click(
            save_profile,
            [profile_name, profile_interests, profile_excluded, profile_edit, profile_select],
            [profile_select, profile_save_status, profile_note],
            **private,
        )
        generate_button.click(
            generate,
            [
                profile_select,
                dataset,
                mode,
                backend,
                embedding,
                top_k,
                candidate_k,
                days,
                dedup,
                history,
                verify,
                routing,
                multi_agent,
                translate,
                credentials_state,
                current_run,
            ],
            [
                current_run,
                digest_html,
                digest_status,
                masthead,
                run_metrics,
                trace_table,
                run_record,
                history_select,
            ],
            concurrency_limit=1,
            **private,
        )
        export_button.click(export_digest, current_run, [export_html, export_md, export_json], **private)
        feedback_button.click(
            save_feedback, [current_run, feedback_rating, feedback_comment], feedback_status, **private
        )
        library_refresh.click(
            load_articles,
            [library_dataset, library_search],
            [articles_state, article_table, library_status, article_reader, masthead],
            **private,
        )
        library_search.submit(
            load_articles,
            [library_dataset, library_search],
            [articles_state, article_table, library_status, article_reader, masthead],
            **private,
        )
        library_dataset.change(
            load_articles,
            [library_dataset, library_search],
            [articles_state, article_table, library_status, article_reader, masthead],
            **private,
        )
        article_table.select(select_article, articles_state, article_reader, **private)
        seed_button.click(
            seed_and_reload,
            [library_dataset, library_search],
            [articles_state, article_table, library_status, article_reader, masthead],
            **private,
        )
        collect_button.click(
            collect,
            [source_select, collection_limit, collection_days],
            [collection_result, library_dataset, articles_state, article_table, library_status, masthead],
            concurrency_limit=1,
            **private,
        )
        history_refresh.click(refresh_runs, None, history_select, **private)
        history_open.click(
            open_run,
            history_select,
            [current_run, digest_html, run_metrics, trace_table, run_record, history_status],
            **private,
        )
        eval_demo_button.click(evaluate_demo, None, demo_evaluation, **private)
        eval_human_button.click(evaluate_human, None, human_evaluation, **private)
        task_refresh.click(
            refresh_tasks,
            annotation_kind,
            [tasks_state, task_select, task_payload, annotation_label, annotation_status, annotation_rubric],
            **private,
        )
        annotation_kind.change(
            refresh_tasks,
            annotation_kind,
            [tasks_state, task_select, task_payload, annotation_label, annotation_status, annotation_rubric],
            **private,
        )
        task_select.change(
            select_task,
            [task_select, tasks_state],
            [task_payload, annotation_label, annotation_notes],
            **private,
        )
        annotation_save.click(
            save_annotation,
            [task_select, annotator, annotation_label, annotation_notes],
            annotation_status,
            **private,
        )
        annotation_export.click(
            export_annotations, None, [annotation_tasks_file, annotation_labels_file], **private
        )
        settings_save.click(
            save_settings,
            [
                llm_key,
                llm_url,
                llm_model,
                llm_large,
                llm_input_price,
                llm_output_price,
                jev_key,
                jev_url,
                jev_model,
                jev_input_price,
                credentials_state,
            ],
            [credentials_state, llm_key, jev_key, settings_status],
            **private,
        )
        settings_clear.click(
            clear_settings, None, [credentials_state, llm_key, jev_key, settings_status], **private
        )
        settings_probe.click(probe, credentials_state, probe_result, concurrency_limit=1, **private)
    app.queue(max_size=16, default_concurrency_limit=2)
    return app


def _workbench_theme():
    """Use the same editorial palette for both OS preferences.

    Gradio applies a separate set of dark variables even when custom HTML uses
    white paper. Resolve each dark token from its light counterpart to avoid a
    mixed palette, without changing the user's OS or relying on a query string.
    """
    theme = gr.themes.Base(
        primary_hue="blue",
        secondary_hue="slate",
        neutral_hue="slate",
        font=["Segoe UI", "Helvetica Neue", "sans-serif"],
        font_mono=["Cascadia Code", "Consolas", "monospace"],
        text_size=gr.themes.sizes.text_md,
        radius_size=gr.themes.sizes.radius_sm,
    )
    theme.set(
        body_background_fill="#f3f6fa",
        body_text_color="#14243c",
        body_text_color_subdued="#52647b",
        block_background_fill="#ffffff",
        block_border_color="#dce3ed",
        block_label_background_fill="#ffffff",
        block_label_text_color="#14243c",
        block_title_text_color="#14243c",
        input_background_fill="#ffffff",
        input_border_color="#c5d1e2",
        input_placeholder_color="#64748b",
        button_primary_background_fill="#1854db",
        button_primary_background_fill_hover="#1042b5",
        button_primary_text_color="#ffffff",
        button_secondary_background_fill="#ffffff",
        button_secondary_background_fill_hover="#edf3ff",
        button_secondary_text_color="#14243c",
        button_secondary_border_color="#cbd5e1",
        link_text_color="#1854db",
    )
    for token in list(vars(theme)):
        if token.endswith("_dark") and hasattr(theme, token[:-5]):
            setattr(theme, token, theme._get_computed_value(token[:-5]))
    return theme


def launch(data_dir: str | Path | None = None, host: str = "127.0.0.1", port: int = 7860):
    """Launch the local workbench; never create a public Gradio share tunnel."""
    from veribrief.service import Workbench

    app = build_app(Workbench(data_dir=data_dir))
    return app.launch(
        server_name=host,
        server_port=port,
        share=False,
        inbrowser=False,
        theme=_workbench_theme(),
        css=CSS,
        footer_links=[],
        show_error=False,
        run_history=False,
        blocked_paths=[str(Path(".env").resolve())],
    )
