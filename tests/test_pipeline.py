from datetime import timedelta

import pytest

from veribrief.config import Credentials
from veribrief.decisions import validate_evidence
from veribrief.demo import demo_corpus
from veribrief.models import DigestRun
from veribrief.service import Workbench


def test_full_demo_persists_exports_and_personalizes(tmp_path):
    w = Workbench(tmp_path)
    assert w.seed_demo()["inserted"] == 38
    assert w.seed_demo()["inserted"] == 0
    first = w.generate("llm-student", {})
    second = w.generate("backend-engineer", {})
    assert first["status"] == second["status"] == "completed"
    assert first["metrics"]["duplicate_count"] == 4
    assert first["metrics"]["api_calls"] == 0
    assert first["metrics"]["published_claim_count"] > 0
    assert {i["title"] for i in first["items"]} != {i["title"] for i in second["items"]}
    assert all(i["claims"] for i in first["items"])
    lookup = {a.id: a for a in w.store.articles()}
    run = DigestRun.model_validate(first)
    assert all(validate_evidence(c, lookup) for item in run.items for c in item.claims)
    paths = w.export(first["run_id"])
    from pathlib import Path

    assert all(Path(p).is_file() for p in paths.values())
    page = Path(paths["html"]).read_text(encoding="utf-8")
    assert "SYNTHETIC CLASSROOM DEMO" in page and "Source evidence" in page
    assert Workbench(tmp_path).get_run(first["run_id"])["run_id"] == first["run_id"]


def test_history_and_future_filters(tmp_path):
    w = Workbench(tmp_path)
    w.seed_demo()
    future = demo_corpus()[0].model_copy(
        update={
            "id": "future",
            "url": "https://future.example/item",
            "published_at": max(a.published_at for a in w.store.articles()) + timedelta(days=10),
        }
    )
    w.store.upsert_articles([future])
    # Explicit as_of prevents a later fixture from moving the timeline.
    anchor = max(a.published_at for a in w.store.articles() if a.id != "future")
    run = w.generate("llm-student", {"as_of": anchor.isoformat()})
    assert all("future" not in item["article_ids"] for item in run["items"])
    for item in run["items"]:
        for old in item["background"]:
            from datetime import datetime

            assert datetime.fromisoformat(old["published_at"]) < anchor - timedelta(days=7)


def test_no_verify_ablation_is_explicitly_unverified(tmp_path):
    w = Workbench(tmp_path)
    run = w.generate("llm-student", {"verify": False, "top_k": 2})
    assert all(i["status"] == "unverified" for i in run["items"])
    assert run["metrics"]["unsupported_rate_after"] is None
    assert any("verification is disabled" in warning for warning in run["warnings"])


def test_empty_live_dataset_is_not_filled_with_demo(tmp_path):
    w = Workbench(tmp_path)
    run = w.generate("llm-student", {"dataset": "live", "mode": "demo"})
    assert run["status"] == "completed" and run["items"] == []
    assert run["options"]["dataset"] == "live"
    assert w.dashboard()["demo_count"] == 0


def test_missing_key_fails_explicitly_and_never_calls_network(tmp_path):
    w = Workbench(tmp_path)
    with pytest.raises(ValueError, match="API key"):
        w.generate("llm-student", {"mode": "live"}, Credentials())


def test_annotation_labels_are_independent_and_kappa_aligns_by_task_id(tmp_path):
    w = Workbench(tmp_path)
    w.seed_demo()
    tasks = w.annotation_tasks("relevance", 2)
    w.save_annotation(tasks[0]["task_id"], "A", "3")
    w.save_annotation(tasks[1]["task_id"], "A", "0")
    w.save_annotation(tasks[1]["task_id"], "B", "0")
    w.save_annotation(tasks[0]["task_id"], "B", "3")
    result = w.evaluate_annotations()
    assert result["agreements"][0]["cohen_kappa"] == 1
    assert result["live_consensus_tasks"] == 0
    with pytest.raises(ValueError):
        w.save_annotation(tasks[0]["task_id"], "A", "invented-label")


def test_live_writer_errors_never_escape_two_round_guardrail(tmp_path):
    import json

    import httpx

    from veribrief.models import RunOptions
    from veribrief.pipeline import Pipeline
    from veribrief.providers import ProviderSession

    w = Workbench(tmp_path)
    w.seed_demo()
    calls = []

    def handler(request):
        payload = json.loads(request.content)
        schema = json.loads(payload["messages"][1]["content"])["output_schema"]["title"]
        calls.append(schema)
        if schema in {"DraftOutput", "EditOutput"}:
            result = {"summary": "Atlas Embed has 9999 dimensions and costs 800 dollars."}
        elif schema == "ClaimOutput":
            result = {"claims": ["Atlas Embed has 9999 dimensions and costs 800 dollars."]}
        else:
            pytest.fail(schema)
        return httpx.Response(
            200,
            json={
                "model": "fake-live-contract",
                "choices": [{"message": {"content": json.dumps(result)}, "finish_reason": "stop"}],
                "usage": {"prompt_tokens": 20, "completion_tokens": 10},
            },
        )

    cfg = Credentials(llm_api_key="contract-test-only")
    session = ProviderSession(cfg, httpx.MockTransport(handler))
    pipeline = Pipeline(
        w.store,
        w.store.profile("llm-student"),
        RunOptions(mode="live", backend="local", candidate_k=1, top_k=1, deduplicate=False, history=False),
        cfg,
        session,
    )
    run = pipeline.execute()
    session.close()
    assert run.status == "completed"
    assert calls.count("EditOutput") == 2
    assert run.metrics["correction_rounds"] == 2
    assert all(not i.claims and i.status == "withheld" for i in run.items)
    assert run.metrics["cost_usd"] is None
