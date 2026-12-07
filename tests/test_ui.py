import json

from veribrief.service import Workbench
from veribrief.ui import build_app, render_digest


def test_renderer_escapes_untrusted_text_and_refuses_javascript_links():
    run = {
        "options": {"dataset": "demo"},
        "profile": {"name": "<script>alert(1)</script>", "interests": []},
        "items": [
            {
                "title": "<img src=x onerror=alert(1)>",
                "url": "javascript:alert(1)",
                "claims": [{"id": "c", "text": "<script>bad</script>", "evidence": []}],
            }
        ],
    }
    rendered = render_digest(run)
    assert "<script>" not in rendered
    assert "<img src=x" not in rendered
    assert 'href="javascript:' not in rendered
    assert "&lt;script&gt;" in rendered


def test_app_builds_offline_with_private_callbacks_and_no_keys(tmp_path):
    app = build_app(Workbench(tmp_path))
    config = json.dumps(app.config, default=str)
    assert "VeriBrief" in config
    assert len(app.blocks) > 100
    assert not app.analytics_enabled
    save = next(item.fn for item in app.fns.values() if item.fn.__name__ == "save_settings")
    secret = "test-local-private-key"
    state, password, jev_password, status = save(
        secret,
        "https://api.openai.com/v1",
        "test-model",
        "large-model",
        "",
        "",
        "",
        "https://api.typesafe.ai/v1",
        "jev-latest",
        "",
        {},
    )
    assert state["llm_api_key"] == secret
    assert password == jev_password == ""
    assert secret not in status
    assert secret not in json.dumps(app.config, default=str)


def test_annotation_payload_hides_fixture_gold_from_ui_and_csv(tmp_path):
    w = Workbench(tmp_path)
    w.seed_demo()
    tasks = w.annotation_tasks("relevance", 5)
    assert "fixture_event" not in json.dumps(tasks)
    assert "fixture_topic" not in json.dumps(tasks)
    from pathlib import Path

    paths = w.export_annotations()
    assert "fixture_event" not in Path(paths["tasks"]).read_text(encoding="utf-8-sig")
