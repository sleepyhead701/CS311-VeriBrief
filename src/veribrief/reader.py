"""Reader-facing copy and explicit processing choices, separate from research traces."""

from __future__ import annotations

import re
from typing import Any

from .text import tokens

DATASET_CHOICES = [("Dữ liệu mẫu", "demo"), ("Tin thật đã thu", "live")]
PROCESSING_CHOICES = [
    ("Local — không gọi API", "demo"),
    ("Dùng API — cần key", "live"),
    ("Tự động — có thể gọi API", "auto"),
]


def validate_reader_selection(mode: str, backend: str, translate: bool = False) -> None:
    """A local selection must never secretly activate a paid decision backend."""
    if mode not in {"demo", "live", "auto"}:
        raise ValueError("Chọn cách xử lý Local, Dùng API hoặc Tự động trước khi tạo bản tin.")
    if backend not in {"auto", "local", "llm", "cross_encoder", "jev"}:
        raise ValueError("Chọn lại bộ xử lý trong phần Tuỳ chọn thực nghiệm.")
    if mode == "demo" and backend in {"llm", "jev"}:
        raise ValueError(
            "Bạn đang chọn Local nhưng bộ quyết định cần API. Chọn bộ quyết định Tự động/Local, "
            "hoặc đổi cách xử lý sang Dùng API."
        )
    if mode == "demo" and translate:
        raise ValueError("Dịch tiếng Việt cần API. Hãy tắt bản dịch hoặc chọn Dùng API và nhập key.")


def mode_hint(dataset: str, mode: str) -> str:
    source = (
        "Dữ liệu mẫu gồm các bài giả lập để trải nghiệm ứng dụng."
        if dataset == "demo"
        else "Tin thật lấy từ kho bài đã thu; đổi lựa chọn này không tự thu thêm tin."
    )
    processing = {
        "demo": "Xử lý trên máy, không gọi API. Key đã lưu không tự bật API ở lựa chọn này.",
        "live": "Gửi nội dung bài tới nhà cung cấp API bạn cấu hình; cần key và có thể phát sinh chi phí.",
        "auto": (
            "Phần viết tự động dùng API khi có LLM key, kể cả với dữ liệu mẫu; nếu không có LLM key thì viết local. "
            "Bộ quyết định LLM/Jev chọn riêng trong Thực nghiệm vẫn cần key tương ứng và có thể gọi API."
        ),
    }.get(mode, "Chọn cách xử lý để tiếp tục.")
    return source + " " + processing


def processing_label(run: dict[str, Any]) -> str:
    remote = (
        run.get("mode") == "live"
        or run.get("backend") in {"llm", "jev"}
        or any(usage.get("provider") in {"openai-compatible", "typesafe"} for usage in run.get("usage", []))
    )
    return "Xử lý bằng API" if remote else "Xử lý local"


def status_label(value: str) -> str:
    return {
        "completed": "Đã hoàn tất",
        "running": "Đang xử lý",
        "failed": "Chưa hoàn tất",
        "source_checked": "Đã đối chiếu nguồn",
        "withheld": "Chưa xuất bản",
        "unverified": "Chưa kiểm chứng",
    }.get(value, "Chưa có kết quả")


def relevance_reason(profile: dict[str, Any], item: dict[str, Any]) -> str:
    """Describe literal interest overlap; never invent usefulness or news significance."""
    text = " ".join([str(item.get("title", "")), str(item.get("summary", ""))])
    words = set(tokens(text))
    matches = []
    for interest in profile.get("interests", []):
        overlap = words & set(tokens(str(interest)))
        if overlap:
            matches.append((len(overlap), str(interest)))
    if matches:
        matches.sort(key=lambda value: (-value[0], value[1]))
        return "Liên quan đến mối quan tâm: " + matches[0][1] + "."
    return "Được chọn theo hồ sơ “" + str(profile.get("name") or "của bạn") + "”."


def reader_summary(item: dict[str, Any], verified: bool = True, completed: bool = True) -> str:
    """Only expose finalized claims in a checked run; do not resurface a failed writer draft."""
    if not completed:
        return ""
    claims = item.get("claims") or []
    if verified:
        return " ".join(
            str(claim.get("text", ""))
            for claim in claims
            if claim.get("verdict") == "supported" and claim.get("evidence")
        )
    return " ".join(str(claim.get("text", "")) for claim in claims)


def warning_text(value: str) -> str:
    mappings = [
        (
            "SYNTHETIC DATA:",
            "Đây là dữ liệu giả lập để trình diễn, không phải tin tức hoặc kết quả nghiên cứu thực tế.",
        ),
        (
            "Local verification checks",
            "Bộ local đối chiếu câu trích nguyên văn với nguồn; chưa xác nhận được các cách diễn đạt lại.",
        ),
        (
            "Cross-encoder ranks/deduplicates only",
            "Bộ xếp hạng và bộ kiểm chứng là hai thành phần riêng. Xem phương pháp của lần chạy ở tab Thực nghiệm.",
        ),
        (
            "ABLATION:",
            "Kiểm chứng đang tắt trong lần chạy thực nghiệm này. Nội dung bên dưới chưa được đối chiếu với nguồn.",
        ),
        (
            "No eligible articles",
            "Chưa có bài phù hợp trong khoảng ngày đã chọn. Hãy mở Kho bài & nguồn để thu tin hoặc tăng khoảng ngày.",
        ),
        (
            "Dedup pair budget reached",
            "Đã chạm giới hạn đối chiếu tin trùng; một số bài được giữ riêng để tránh gộp nhầm.",
        ),
        (
            "Vietnamese translation requires",
            "Chưa tạo bản dịch vì cần API. Bản tiếng Anh đã đối chiếu với nguồn vẫn được giữ lại.",
        ),
        (
            "Vietnamese translation is supplementary",
            "Bản dịch tiếng Việt là nội dung bổ sung, chưa được kiểm chứng song ngữ độc lập; đối chiếu bản tiếng Anh khi cần.",
        ),
    ]
    for prefix, message in mappings:
        if value.startswith(prefix):
            return message
    return "Lần chạy có thêm lưu ý về phương pháp. Mở tab Thực nghiệm để xem nội dung gốc."


def claim_explanation(claim: dict[str, Any]) -> str:
    verifier = str(claim.get("verifier", ""))
    verdict = claim.get("verdict")
    if verifier == "local-exact-sentence" and verdict == "supported":
        return "Nhận định trùng với câu được trích nguyên văn dưới đây."
    if verifier == "local-numeric-heuristic":
        return "Phát hiện số liệu khác với câu trong nguồn; nhận định này cần được xem lại."
    return {
        "supported": "Bộ kiểm tra xác định nguồn dưới đây ủng hộ nhận định. Bạn có thể đọc câu gốc để tự đối chiếu.",
        "contradicted": "Bộ kiểm tra phát hiện nội dung mâu thuẫn với nguồn.",
        "not_mentioned": "Chưa tìm được thông tin trong nguồn để xác nhận đầy đủ nhận định này.",
        "unclear": "Bằng chứng còn mơ hồ hoặc chưa đủ để xác nhận nhận định.",
    }.get(verdict, "Nhận định này chưa đi qua bước kiểm chứng.")


def error_text(value: str) -> str:
    if any(
        value.startswith(prefix)
        for prefix in ("Bạn đang chọn", "Dịch tiếng Việt cần", "Chọn cách xử lý", "Chọn lại bộ xử lý")
    ):
        return value
    code = re.search(r"HTTP (\d{3})", value)
    if code:
        number = int(code.group(1))
        if number in {401, 403}:
            return "API chưa chấp nhận key hoặc quyền truy cập. Mở Cấu hình API để kiểm tra key và mô hình."
        if number == 429:
            return (
                "API đang giới hạn lượt gọi hoặc tài khoản đã hết hạn mức. Kiểm tra hạn mức rồi thử lại sau."
            )
        if number >= 500:
            return "Nhà cung cấp API đang gặp lỗi. Hãy thử lại sau hoặc chọn Local để tiếp tục."
        return "API chưa chấp nhận cấu hình hiện tại. Kiểm tra endpoint, tên mô hình và hỗ trợ JSON trong Cấu hình API."
    if "API key" in value or "TypeSafe key" in value:
        return "Chưa có key phù hợp. Nhập key trong Cấu hình API hoặc chọn Local để chạy không cần key."
    if "connection failed" in value or "timed out" in value:
        return "Chưa kết nối được tới API. Kiểm tra mạng và endpoint, hoặc chọn Local để tiếp tục."
    if "call limit" in value:
        return "Đã đạt giới hạn gọi API của lần chạy. Hãy giảm số mục tin rồi thử lại."
    if "schema validation" in value or "invalid source pointer" in value or "output omitted" in value:
        return "Phản hồi mô hình chưa đạt yêu cầu kiểm tra. Bản tin chưa được xuất; xem dấu vết ở tab Thực nghiệm."
    if "not installed" in value or "requires: uv sync" in value:
        return "Mô hình local được chọn chưa sẵn sàng. Chọn LSA/Local hoặc chuẩn bị mô hình theo hướng dẫn Cấu hình API."
    if "profile" in value.lower():
        return "Chưa tìm thấy hồ sơ phù hợp. Chọn lại hoặc tạo một hồ sơ trước khi chạy."
    if any("\u00c0" <= char <= "\u1ef9" for char in value):
        return value
    return "Thao tác chưa hoàn tất. Kiểm tra lựa chọn và xem dấu vết ở tab Thực nghiệm để tiếp tục."
