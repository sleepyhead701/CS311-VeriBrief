import pytest

from veribrief.reader import (
    error_text,
    processing_label,
    reader_summary,
    validate_reader_selection,
    warning_text,
)


@pytest.mark.parametrize("backend", ["llm", "jev"])
def test_local_choice_rejects_remote_decisions(backend):
    with pytest.raises(ValueError, match="Local"):
        validate_reader_selection("demo", backend)
    validate_reader_selection("live", backend)


def test_local_translation_requires_explicit_api_choice():
    with pytest.raises(ValueError, match="Dịch tiếng Việt cần API"):
        validate_reader_selection("demo", "auto", translate=True)
    validate_reader_selection("demo", "auto")
    validate_reader_selection("auto", "auto", translate=True)


def test_reading_summary_never_exposes_unchecked_or_failed_writer_draft():
    item = {
        "summary": "An unsupported draft must never be shown as the final summary.",
        "claims": [
            {"text": "Supported sentence.", "verdict": "supported", "evidence": [{"quote": "source"}]},
            {"text": "Contradicted sentence.", "verdict": "contradicted", "evidence": [{"quote": "source"}]},
            {"text": "Missing evidence.", "verdict": "supported", "evidence": []},
        ],
    }
    assert reader_summary(item) == "Supported sentence."
    assert reader_summary(item, completed=False) == ""
    assert reader_summary({"summary": item["summary"], "claims": []}) == ""


def test_dataset_label_cannot_hide_actual_api_processing():
    assert processing_label({"options": {"dataset": "demo"}, "mode": "live"}) == "Xử lý bằng API"
    assert processing_label({"mode": "demo", "backend": "jev"}) == "Xử lý bằng API"
    assert processing_label({"mode": "demo", "backend": "local"}) == "Xử lý local"


def test_actionable_vietnamese_errors_do_not_repeat_remote_error_text():
    assert "Cấu hình API" in error_text("API returned HTTP 401; token=do-not-echo")
    assert "do-not-echo" not in error_text("API returned HTTP 401; token=do-not-echo")
    assert "hạn mức" in error_text("API returned HTTP 429")
    assert "giả lập" in warning_text("SYNTHETIC DATA: not real news")
