"""Reproducible ablations and decision-backend comparison on fixed human labels."""

from __future__ import annotations

import hashlib
import json
import time
from collections import defaultdict

from .decisions import DecisionEngine
from .evaluation import binary_metrics, bootstrap_binary, ndcg_at_k, precision_at_k
from .exports import atomic_text
from .models import Article, Claim, Profile
from .providers import ProviderSession
from .retrieval import CorpusIndex


def ablations(workbench, profile_id: str = "llm-student", dataset: str = "demo", credentials=None) -> dict:
    variants = {
        "full": {},
        "no_verification": {"verify": False},
        "no_archive": {"history": False},
        "single_agent": {"multi_agent": False},
        "no_dedup": {"deduplicate": False},
        "no_routing": {"routing": False},
    }
    results = []
    for name, change in variants.items():
        run = workbench.generate(profile_id, {"dataset": dataset, **change}, credentials)
        results.append(
            {
                "variant": name,
                "run_id": run["run_id"],
                "status": run["status"],
                "options": run["options"],
                "metrics": run["metrics"],
                "error": run["error"],
            }
        )
    result = {
        "dataset": dataset,
        "warning": "Local extractive mode does not execute an LLM writer/extractor. "
        "Single-agent and model-routing ablations only become meaningful with live LLM calls. "
        "Automated verifier rates are not human factuality labels.",
        "variants": results,
    }
    atomic_text(
        workbench.data_dir / "exports" / "ablations.json", json.dumps(result, ensure_ascii=False, indent=2)
    )
    return result


def compare_backends(workbench, backends: list[str], credentials=None, max_samples: int = 100) -> dict:
    cfg = workbench.credentials(credentials)
    tasks = {t["task_id"]: t for t in workbench.store.tasks()}
    annotations = workbench.store.annotations()
    labels = defaultdict(list)
    for row in annotations:
        labels[row["task_id"]].append(row["label"])
    selected = []
    for tid, values in labels.items():
        t = tasks[tid]
        if (
            len(values) >= 2
            and len(set(values)) == 1
            and t["payload"].get("dataset") == "live"
            and values[0] != "unclear"
        ):
            selected.append((t, values[0]))
    selected = sorted(selected, key=lambda x: x[0]["task_id"])
    # The same fixed task IDs are used for every backend; labels are never sent to a model.
    grouped = {
        kind: [row for row in selected if row[0]["kind"] == kind][:max_samples]
        for kind in ["relevance", "dedup", "claims"]
    }
    fingerprint = hashlib.sha256(json.dumps(grouped, sort_keys=True).encode()).hexdigest()
    output = []
    for backend in backends:
        if backend not in {"local", "llm", "cross_encoder", "jev"}:
            raise ValueError("Unknown comparison backend")
        if (backend == "llm" and not cfg.has_llm) or (backend == "jev" and not cfg.has_jev):
            output.append({"backend": backend, "status": "skipped", "reason": "No API key configured"})
            continue
        if not any(grouped.values()):
            output.append(
                {
                    "backend": backend,
                    "status": "pending_labels",
                    "reason": "Need at least two agreeing human labels per live task",
                }
            )
            continue
        session = ProviderSession(cfg)
        engine = DecisionEngine(backend, session, cfg)
        started = time.perf_counter()
        row = {"backend": backend, "status": "completed", "tasks": {}}
        try:
            ranking = defaultdict(list)
            for task, label in grouped["relevance"]:
                ranking[task["payload"]["profile"]["id"]].append((task, label))
            rank_result = []
            for pid, entries in ranking.items():
                articles = [Article.model_validate(t["payload"]["article"]) for t, _ in entries]
                profile = Profile.model_validate(entries[0][0]["payload"]["profile"])
                index = CorpusIndex(articles)
                candidates = index.search(profile.query, len(articles))
                scores = {r["article_id"]: r["score"] for r in candidates}
                ranked = engine.rank(profile, articles, scores)
                ids = [r["article_id"] for r in ranked]
                gold = {t["payload"]["article"]["id"]: int(label) for t, label in entries}
                rank_result.append(
                    {
                        "profile": pid,
                        "n": len(articles),
                        "nDCG@10": ndcg_at_k(ids, gold),
                        "precision@10": precision_at_k(ids, gold),
                        "note": "P@10 penalizes missing entries; collect >=10 labels per profile",
                    }
                )
            row["tasks"]["ranking"] = rank_result
            for kind in ["dedup", "claims"]:
                if kind == "claims" and backend == "cross_encoder":
                    row["tasks"][kind] = {
                        "status": "unsupported",
                        "reason": "Similarity model cannot provide three-way entailment",
                    }
                    continue
                gold = []
                pred = []
                for task, label in grouped[kind]:
                    p = task["payload"]
                    if kind == "dedup":
                        gold.append(label == "same")
                        pred.append(
                            engine.same_event(
                                Article.model_validate(p["first"]), Article.model_validate(p["second"])
                            )
                        )
                    else:
                        gold.append(label != "supported")
                        claim = Claim(id=task["task_id"], text=p["claim"])
                        pred.append(
                            engine.verify([claim], [Article.model_validate(a) for a in p["articles"]])[
                                0
                            ].verdict
                            != "supported"
                        )
                row["tasks"][kind] = {**binary_metrics(gold, pred), **bootstrap_binary(gold, pred)}
        except (ValueError, RuntimeError) as exc:
            row["status"] = "failed"
            row["error"] = str(exc)
        finally:
            row["duration_ms"] = (time.perf_counter() - started) * 1000
            row["usage"] = [u.model_dump(mode="json") for u in session.usage]
            row["raw_decisions"] = engine.records + session.responses
            row["api_calls"] = session.calls
            row["cost_usd"] = (
                sum(u.cost_usd or 0 for u in session.usage)
                if all(u.cost_usd is not None for u in session.usage)
                else None
            )
            session.close()
        output.append(row)
    result = {
        "dataset": "live_two_rater_consensus",
        "dataset_sha256": fingerprint,
        "sample_counts": {k: len(v) for k, v in grouped.items()},
        "backends": output,
        "warning": "Consensus filtering is not final adjudication. Keep a held-out set and report unresolved disagreements. "
        "Bootstrap treats pairs/claims as independent; use event-level clustering in the final study.",
    }
    atomic_text(
        workbench.data_dir / "exports" / "backend_comparison.json",
        json.dumps(result, ensure_ascii=False, indent=2),
    )
    return result
