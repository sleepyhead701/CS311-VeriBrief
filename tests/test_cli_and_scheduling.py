import json

from veribrief.cli import main
from veribrief.experiments import compare_backends
from veribrief.scheduling import add_schedule, run_due
from veribrief.service import Workbench


def test_cli_demo_and_no_api_comparison(tmp_path, capsys):
    assert main(["--data-dir", str(tmp_path), "demo"]) == 0
    result = json.loads(capsys.readouterr().out)
    assert result["run"]["status"] == "completed"
    assert result["run"]["metrics"]["api_calls"] == 0
    assert main(["--data-dir", str(tmp_path), "generate", "--dataset", "live", "--mode", "demo"]) == 0
    assert json.loads(capsys.readouterr().out)["run"]["items"] == []
    comparison = compare_backends(Workbench(tmp_path), ["local", "llm", "jev"])
    assert comparison["sample_counts"] == {"relevance": 0, "dedup": 0, "claims": 0}
    assert comparison["backends"][0]["status"] == "pending_labels"
    assert all(r["status"] == "skipped" for r in comparison["backends"][1:])


def test_schedule_due_is_exported_once_and_survives_restart(tmp_path):
    w = Workbench(tmp_path)
    schedule = add_schedule(w, "llm-student")
    first = run_due(w)
    assert first[0]["schedule_id"] == schedule["id"]
    assert "exports" in first[0]
    assert run_due(Workbench(tmp_path)) == []


def test_consensus_comparison_does_not_use_demo_as_research(tmp_path):
    w = Workbench(tmp_path)
    w.seed_demo()
    task = w.annotation_tasks("claims", 1)[0]
    for person in ["first", "second"]:
        w.save_annotation(task["task_id"], person, "supported")
    result = compare_backends(w, ["local"])
    assert result["sample_counts"]["claims"] == 0


def test_complete_link_dedup_prevents_transitive_merging(tmp_path):
    import numpy as np

    from veribrief.config import Credentials
    from veribrief.models import RunOptions
    from veribrief.pipeline import Pipeline

    w = Workbench(tmp_path)
    w.seed_demo()
    pipeline = Pipeline(w.store, w.store.profile("llm-student"), RunOptions(), Credentials())
    articles = w.store.articles("demo")[:3]
    ids = [a.id for a in articles]
    pipeline.by_id = {a.id: a for a in articles}
    pipeline.candidates = [{"article_id": a.id, "score": 1} for a in articles]

    class Index:
        def article_vector(self, aid):
            return np.array([1.0])

    pipeline.index = Index()
    pipeline.engine.same_event = lambda a, b: {a.id, b.id} != {ids[0], ids[2]}
    pipeline.deduplicate({})
    assert sorted(map(len, pipeline.groups.values())) == [1, 2]
    pipeline.session.close()
