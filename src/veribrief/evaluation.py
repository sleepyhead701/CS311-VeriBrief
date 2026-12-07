"""Metrics with explicit denominators, paired labels and deterministic resampling."""

from __future__ import annotations

import itertools
import math
import random
from collections import Counter, defaultdict

import numpy as np

from .config import Credentials
from .decisions import DecisionEngine, local_verify
from .models import Claim, Profile
from .providers import ProviderSession
from .retrieval import CorpusIndex
from .text import sentences


def ndcg_at_k(ranking: list[str], relevance: dict[str, float], k: int = 10) -> float:
    if k < 1 or len(ranking) != len(set(ranking)):
        raise ValueError("k must be positive; ranking IDs must be unique")
    if any(r < 0 for r in relevance.values()):
        raise ValueError("Relevance must be nonnegative")

    def dcg(values):
        return sum((2 ** float(rel) - 1) / math.log2(i + 2) for i, rel in enumerate(values))

    actual = dcg([relevance.get(aid, 0) for aid in ranking[:k]])
    ideal = dcg(sorted(relevance.values(), reverse=True)[:k])
    return actual / ideal if ideal else 0.0


def precision_at_k(
    ranking: list[str], relevance: dict[str, float], k: int = 10, threshold: float = 2
) -> float:
    if k < 1 or len(ranking) != len(set(ranking)):
        raise ValueError("k must be positive; ranking IDs must be unique")
    return sum(relevance.get(aid, 0) >= threshold for aid in ranking[:k]) / k


def binary_metrics(gold: list[bool], predicted: list[bool]) -> dict:
    if len(gold) != len(predicted):
        raise ValueError("Prediction and gold arrays must align")
    tp = sum(g and p for g, p in zip(gold, predicted, strict=True))
    fp = sum(not g and p for g, p in zip(gold, predicted, strict=True))
    fn = sum(g and not p for g, p in zip(gold, predicted, strict=True))
    tn = len(gold) - tp - fp - fn
    precision = tp / (tp + fp) if tp + fp else 0.0
    recall = tp / (tp + fn) if tp + fn else 0.0
    return {
        "n": len(gold),
        "tp": tp,
        "fp": fp,
        "fn": fn,
        "tn": tn,
        "precision": precision,
        "recall": recall,
        "f1": 2 * precision * recall / (precision + recall) if precision + recall else 0.0,
        "accuracy": (tp + tn) / len(gold) if gold else None,
    }


def cohen_kappa(first: list[str], second: list[str]) -> float | None:
    if len(first) != len(second):
        raise ValueError("Rater labels must align by task ID")
    if not first:
        return None
    a, b = Counter(first), Counter(second)
    n = len(first)
    observed = sum(x == y for x, y in zip(first, second, strict=True)) / n
    expected = sum(a[c] * b[c] for c in a.keys() | b.keys()) / (n * n)
    # Degenerate all-one-label samples carry no chance-corrected information.
    return (observed - expected) / (1 - expected) if expected < 1 else None


def bootstrap_binary(gold: list[bool], predicted: list[bool], samples: int = 1000, seed: int = 311) -> dict:
    if len(gold) != len(predicted):
        raise ValueError("Arrays must align")
    if not gold:
        return {"f1_95ci": None, "accuracy_95ci": None, "n": 0}
    rng = random.Random(seed)
    f1 = []
    accuracy = []
    for _ in range(samples):
        ids = [rng.randrange(len(gold)) for _ in gold]
        metrics = binary_metrics([gold[i] for i in ids], [predicted[i] for i in ids])
        f1.append(metrics["f1"])
        accuracy.append(metrics["accuracy"])
    return {
        "f1_95ci": np.quantile(f1, [0.025, 0.975]).tolist(),
        "accuracy_95ci": np.quantile(accuracy, [0.025, 0.975]).tolist(),
        "n": len(gold),
        "method": "paired nonparametric item bootstrap; seed=311; independence assumption may fail for shared events",
    }


def smoke_evaluation(articles, profiles: list[Profile]) -> dict:
    # Metadata gold is used ONLY here, after inference, never in the retrieval/decision code.
    current = [a for a in articles if not a.metadata.get("fixture_event", "").startswith("old-")]
    index = CorpusIndex(current)
    ranking = []
    for p in profiles:
        topic = "ai" if p.id == "llm-student" else "backend"
        gold = {a.id: (3 if a.metadata.get("fixture_topic") == topic else 0) for a in current}
        for name, ids in [
            ("recency", [a.id for a in sorted(current, key=lambda a: a.published_at, reverse=True)]),
            ("bm25", [r["article_id"] for r in index.search(p.query, limit=len(current), method="bm25")]),
            ("hybrid_lsa", [r["article_id"] for r in index.search(p.query, limit=len(current))]),
        ]:
            ranking.append(
                {
                    "profile": p.id,
                    "method": name,
                    "nDCG@10": ndcg_at_k(ids, gold),
                    "precision@10": precision_at_k(ids, gold),
                    "n_labeled": len(gold),
                }
            )
    rng = random.Random(311)
    all_pairs = list(itertools.combinations(current, 2))
    positive = [
        pair for pair in all_pairs if pair[0].metadata["fixture_event"] == pair[1].metadata["fixture_event"]
    ]
    negative = [pair for pair in all_pairs if pair not in positive]
    pairs = positive + rng.sample(negative, min(196, len(negative)))
    session = ProviderSession(Credentials())
    engine = DecisionEngine("local", session, Credentials())
    try:
        actual = [a.metadata["fixture_event"] == b.metadata["fixture_event"] for a, b in pairs]
        predictions = [engine.same_event(a, b) for a, b in pairs]
    finally:
        session.close()
    source_claims = []
    seen = set()
    for a in current:
        for s in sentences(a.content):
            if s not in seen and "fictional" not in s.lower():
                source_claims.append((a, s))
                seen.add(s)
    supported = source_claims[:150]
    numeric = [(a, s) for a, s in source_claims if any(c.isdigit() for c in s)]
    injected = []
    import re

    for i in range(30):
        a, s = numeric[i % len(numeric)]
        wrong = re.sub(r"\d+", lambda m, delta=100 + i: str(int(m.group()) + delta), s, count=1)
        injected.append((a, wrong))
    gold = [False] * len(supported) + [True] * len(injected)
    pred = []
    for i, (a, s) in enumerate(supported + injected):
        pred.append(local_verify(Claim(id=str(i), text=s), [a]).verdict != "supported")
    return {
        "dataset": "synthetic_fixture",
        "warning": "Controlled software smoke test, NOT human-labeled research results. "
        "Extractive source copying makes faithfulness trivial; 30 injected errors reuse a small set of source sentences.",
        "ranking": ranking,
        "dedup": {**binary_metrics(actual, predictions), **bootstrap_binary(actual, predictions)},
        "claim_error_detection": {**binary_metrics(gold, pred), **bootstrap_binary(gold, pred)},
        "injected_error_count": len(injected),
        "injected_unique_source_sentences": len(set(s for _, s in numeric)),
        "supported_probe_count": len(supported),
        "injected_error_recall": sum(pred[len(supported) :]) / len(injected),
        "rank_confidence_interval": None,
        "rank_ci_note": "Only two synthetic reader profiles; too few independent queries for a meaningful CI",
    }


def annotation_evaluation(store) -> dict:
    tasks = {t["task_id"]: t for t in store.tasks()}
    annotations = store.annotations()
    by_kind = defaultdict(lambda: defaultdict(dict))
    for row in annotations:
        task = tasks.get(row["task_id"])
        if task:
            by_kind[task["kind"]][row["annotator"]][row["task_id"]] = row["label"]
    agreements = []
    benchmark = {}
    for kind, raters in by_kind.items():
        for first, second in itertools.combinations(sorted(raters), 2):
            ids = sorted(raters[first].keys() & raters[second].keys())
            agreements.append(
                {
                    "kind": kind,
                    "annotators": [first, second],
                    "paired_tasks": len(ids),
                    "cohen_kappa": cohen_kappa(
                        [raters[first][i] for i in ids], [raters[second][i] for i in ids]
                    ),
                    "live_tasks": sum(tasks[i]["payload"].get("dataset") == "live" for i in ids),
                    "interpretation": "unweighted Cohen's kappa; align by task_id, never file row order",
                }
            )
    # Consensus labels are retained for audit. Disagreements remain unresolved; no hidden adjudication.
    agreed = {}
    unresolved = 0
    for tid in tasks:
        values = [r["label"] for r in annotations if r["task_id"] == tid]
        if len(values) >= 2:
            if len(set(values)) == 1:
                agreed[tid] = values[0]
            else:
                unresolved += 1
    live = {tid: label for tid, label in agreed.items() if tasks[tid]["payload"].get("dataset") == "live"}
    for kind in {"relevance", "dedup", "claims"}:
        rows = [(tasks[tid], label) for tid, label in live.items() if tasks[tid]["kind"] == kind]
        if kind == "relevance":
            per_profile = defaultdict(list)
            for task, label in rows:
                per_profile[task["payload"]["profile"]["id"]].append((task, int(label)))
            result = []
            for pid, labeled in per_profile.items():
                if len(labeled) < 10:
                    continue
                articles = [store_article(store, t["payload"]["article"]["id"]) for t, _ in labeled]
                profile = Profile.model_validate(labeled[0][0]["payload"]["profile"])
                gold = {t["payload"]["article"]["id"]: label for t, label in labeled}
                index = CorpusIndex(articles)
                for method in ["recency", "bm25", "hybrid"]:
                    ids = (
                        [a.id for a in sorted(articles, key=lambda a: a.published_at, reverse=True)]
                        if method == "recency"
                        else [r["article_id"] for r in index.search(profile.query, len(articles), method)]
                    )
                    result.append(
                        {
                            "profile": pid,
                            "method": method,
                            "n": len(articles),
                            "nDCG@10": ndcg_at_k(ids, gold),
                            "precision@10": precision_at_k(ids, gold),
                        }
                    )
            benchmark[kind] = result
        elif kind == "dedup":
            session = ProviderSession(Credentials())
            engine = DecisionEngine("local", session, Credentials())
            keep = [(t, label) for t, label in rows if label != "unclear"]
            try:
                gold = [label == "same" for _, label in keep]
                pred = [
                    engine.same_event(
                        store_article(store, t["payload"]["first"]["id"]),
                        store_article(store, t["payload"]["second"]["id"]),
                    )
                    for t, _ in keep
                ]
                benchmark[kind] = {
                    **binary_metrics(gold, pred),
                    **bootstrap_binary(gold, pred),
                    "backend": "local",
                }
            finally:
                session.close()
        else:
            keep = [(t, label) for t, label in rows if label != "unclear"]
            gold = [label != "supported" for _, label in keep]
            pred = [
                local_verify(
                    Claim(id=t["task_id"], text=t["payload"]["claim"]),
                    [store_article(store, aid) for aid in t["payload"]["article_ids"]],
                ).verdict
                != "supported"
                for t, _ in keep
            ]
            benchmark[kind] = {
                **binary_metrics(gold, pred),
                **bootstrap_binary(gold, pred),
                "backend": "local",
            }
    return {
        "annotation_rows": len(annotations),
        "tasks": len(tasks),
        "agreements": agreements,
        "consensus_tasks": len(agreed),
        "live_consensus_tasks": len(live),
        "unresolved_disagreements": unresolved,
        "benchmarks_on_live_consensus": benchmark,
        "warning": "Consensus-only evaluation can bias results: adjudicate disagreements and preserve a held-out set. "
        "No LLM judge rubric scores are reported without human calibration.",
    }


def store_article(store, article_id):
    return next(a for a in store.articles() if a.id == article_id)
