"""Application facade used by both the Gradio UI and CLI."""

from __future__ import annotations

import csv
import itertools
import json
import random
import re
import uuid
from pathlib import Path

from .config import Credentials, data_directory
from .demo import default_profiles, demo_corpus
from .evaluation import annotation_evaluation, smoke_evaluation
from .exports import atomic_text, export_run
from .ingestion import Collector, source_configs
from .models import Article, Profile, Record, RunOptions, stable_id
from .pipeline import Pipeline
from .providers import ProviderError, ProviderSession
from .storage import Store
from .text import sentences


class Probe(Record):
    ok: bool


class Workbench:
    def __init__(self, data_dir: str | Path | None = None):
        self.data_dir = data_directory(data_dir)
        self.store = Store(self.data_dir / "veribrief.sqlite3")
        existing = {p.id for p in self.store.profiles()}
        for p in default_profiles():
            if p.id not in existing:
                self.store.save_profile(p)

    def dashboard(self) -> dict:
        articles = self.store.articles()
        runs = self.store.runs()
        return {
            "article_count": len(articles),
            "demo_count": sum(a.is_demo for a in articles),
            "live_count": sum(not a.is_demo for a in articles),
            "run_count": len(runs),
            "latest_run_id": runs[0].run_id if runs else None,
        }

    def profiles(self) -> list[dict]:
        return [p.model_dump(mode="json") for p in self.store.profiles()]

    def save_profile(
        self, name: str, interests: str, excluded_topics: str = "", profile_id: str = ""
    ) -> dict:
        def split(text):
            return [s.strip() for s in re.split(r"[,\n]", text) if s.strip()]

        if not name.strip():
            raise ValueError("Please provide a profile name")
        profile = Profile(
            id=profile_id or "profile_" + uuid.uuid4().hex[:10],
            name=name.strip(),
            interests=split(interests),
            excluded_topics=split(excluded_topics),
        )
        self.store.save_profile(profile)
        return profile.model_dump(mode="json")

    def seed_demo(self) -> dict:
        # Idempotent: do not move fixture timestamps every day, preserving reproducible saved experiments.
        old = self.store.articles("demo")
        inserted = self.store.upsert_articles(demo_corpus()) if not old else 0
        total = len(self.store.articles("demo"))
        return {
            "inserted": inserted,
            "total": total,
            "message": f"{total} fictional demo articles ready; {inserted} newly inserted",
        }

    def articles(self, dataset: str = "demo", query: str = "", limit: int = 200) -> list[dict]:
        if dataset not in {"demo", "live"}:
            raise ValueError("Dataset must be demo or live")
        values = self.store.articles(dataset)
        if query.strip():
            words = query.casefold().split()
            values = [
                a
                for a in values
                if all(w in (a.title + " " + a.content + " " + a.source).casefold() for w in words)
            ]
        return [a.model_dump(mode="json") for a in values[: max(1, min(limit, 1000))]]

    def sources(self) -> list[dict]:
        return source_configs()

    def collect(self, source_ids: list[str], limit_per_source: int = 10, days: int = 7) -> dict:
        selected = {s["id"]: s for s in self.sources()}
        if not source_ids or any(s not in selected for s in source_ids):
            raise ValueError("Choose at least one configured source")
        collector = Collector()
        reports = []
        total = 0
        try:
            for sid in dict.fromkeys(source_ids):
                articles, errors = collector.collect(selected[sid], int(limit_per_source), int(days))
                count = self.store.upsert_articles(articles)
                total += count
                reports.append(
                    {
                        "source": sid,
                        "fetched": len(articles),
                        "inserted": count,
                        "errors": errors,
                        "content_kinds": {
                            k: sum(a.content_kind == k for a in articles)
                            for k in sorted({a.content_kind for a in articles})
                        },
                    }
                )
        finally:
            collector.fetcher.close()
        result = {
            "inserted": total,
            "sources": reports,
            "message": f"Collected {total} new articles; inspect per-source results for skipped/failed entries",
        }
        self.store.log_collection(result)
        atomic_text(
            self.data_dir / "collections" / "latest.json", json.dumps(result, ensure_ascii=False, indent=2)
        )
        return result

    @staticmethod
    def credentials(values: dict | Credentials | None = None) -> Credentials:
        if isinstance(values, Credentials):
            return values
        base = Credentials.from_env()
        if not values:
            return base
        # Blank UI fields retain .env settings; runtime secrets never leave this object.
        clean = {k: v for k, v in values.items() if v is not None and v != ""}
        return Credentials.model_validate({**base.model_dump(), **clean})

    def generate(self, profile_id: str, options: dict, credentials: dict | Credentials | None = None) -> dict:
        opts = RunOptions.model_validate(options)
        if opts.dataset == "demo" and not self.store.articles("demo"):
            self.seed_demo()
        # Demo fixtures have a stable creation date; auto as-of follows the saved fixture day, not a future wall clock.
        if opts.dataset == "demo" and opts.as_of is None:
            latest = max(a.published_at for a in self.store.articles("demo"))
            opts = opts.model_copy(update={"as_of": latest})
        result = Pipeline(
            self.store, self.store.profile(profile_id), opts, self.credentials(credentials)
        ).execute()
        return result.model_dump(mode="json")

    def runs(self) -> list[dict]:
        return [
            {
                "run_id": r.run_id,
                "created_at": r.created_at.isoformat(),
                "profile_name": r.profile.name,
                "dataset": r.options.dataset,
                "backend": r.backend,
                "status": r.status,
            }
            for r in self.store.runs()
        ]

    def get_run(self, run_id: str) -> dict:
        return self.store.run(run_id).model_dump(mode="json")

    def export(self, run_id: str) -> dict:
        return export_run(self.store.run(run_id), self.data_dir / "exports")

    def feedback(self, run_id: str, rating: int, comment: str = "") -> dict:
        if not 1 <= int(rating) <= 5:
            raise ValueError("Rating must be between 1 and 5")
        self.store.feedback(run_id, int(rating), comment)
        return {"message": "Feedback saved locally"}

    def _prepare_tasks(self) -> None:
        dataset = "live" if self.store.articles("live") else "demo"
        corpus = self.store.articles(dataset)
        if not corpus:
            return
        for p in self.store.profiles()[:2]:
            for a in corpus[:150]:
                self.store.save_task(
                    stable_id(dataset + "rel" + p.id + a.id, "task_"),
                    "relevance",
                    {
                        "dataset": dataset,
                        "profile": p.model_dump(mode="json"),
                        "article": a.model_dump(mode="json"),
                    },
                )
        rng = random.Random(311)
        pairs = list(itertools.combinations(corpus[:300], 2))
        rng.shuffle(pairs)
        # A reproducible mix of random and near-title pairs; no presumed labels are shown to annotators.
        from .text import overlap

        near = sorted(pairs, key=lambda pair: -overlap(pair[0].title, pair[1].title))[:100]
        selected = near + [pair for pair in pairs if pair not in near][:100]
        for a, b in selected:
            ids = sorted([a.id, b.id])
            self.store.save_task(
                stable_id(dataset + "dup" + "".join(ids), "task_"),
                "dedup",
                {"dataset": dataset, "first": a.model_dump(mode="json"), "second": b.model_dump(mode="json")},
            )
        lookup = {a.id: a for a in corpus}
        claims = []
        for run in self.store.runs():
            if run.options.dataset != dataset:
                continue
            for item in run.items:
                for c in item.initial_claims:
                    if all(aid in lookup for aid in item.article_ids):
                        claims.append((c.text, item.article_ids))
        seen = set()
        for text, article_ids in claims[:150]:
            tid = stable_id(dataset + text + "".join(article_ids), "task_")
            if tid in seen:
                continue
            seen.add(tid)
            self.store.save_task(
                tid,
                "claims",
                {
                    "dataset": dataset,
                    "claim": text,
                    "article_ids": article_ids,
                    "articles": [lookup[aid].model_dump(mode="json") for aid in article_ids],
                },
            )
        # 30 deliberately corrupted claims are mixed blindly; this flag is never included in a labeling payload.
        numeric = [(a, s) for a in corpus for s in sentences(a.content) if re.search(r"\b\d+\b", s)]
        for i in range(min(30, len(numeric))):
            a, text = numeric[i]
            wrong = re.sub(r"\b\d+\b", lambda m, delta=17 + i: str(int(m.group()) + delta), text, count=1)
            self.store.save_task(
                stable_id(dataset + wrong + a.id, "task_"),
                "claims",
                {
                    "dataset": dataset,
                    "claim": wrong,
                    "article_ids": [a.id],
                    "articles": [a.model_dump(mode="json")],
                },
            )

    def annotation_tasks(self, kind: str = "relevance", limit: int = 50) -> list[dict]:
        labels = {
            "relevance": ["0", "1", "2", "3"],
            "dedup": ["same", "different", "unclear"],
            "claims": ["supported", "contradicted", "not_mentioned", "unclear"],
        }
        if kind not in labels:
            raise ValueError("Unknown annotation kind")
        self._prepare_tasks()
        return [{**t, "labels": labels[kind]} for t in self.store.tasks(kind, limit)]

    def save_annotation(self, task_id: str, annotator: str, label: str, notes: str = "") -> dict:
        self.store.annotate(task_id, annotator, str(label), notes)
        return {"message": "Annotation saved. Independent annotators should not view each other's labels."}

    def export_annotations(self) -> dict:
        self._prepare_tasks()
        dest = self.data_dir / "exports" / "annotations"
        dest.mkdir(parents=True, exist_ok=True)
        tasks = dest / "tasks.csv"
        annotations = dest / "annotations.csv"
        for path, fields, rows in [
            (
                tasks,
                ["task_id", "kind", "payload"],
                [{**t, "payload": json.dumps(t["payload"], ensure_ascii=False)} for t in self.store.tasks()],
            ),
            (annotations, ["task_id", "annotator", "label", "notes", "updated_at"], self.store.annotations()),
        ]:
            with path.open("w", encoding="utf-8-sig", newline="") as f:
                writer = csv.DictWriter(f, fieldnames=fields)
                writer.writeheader()
                for row in rows:
                    # Prevent spreadsheet formula execution from free-text names/notes.
                    writer.writerow(
                        {
                            k: ("'" + str(v) if str(v).startswith(("=", "+", "-", "@")) else v)
                            for k, v in row.items()
                        }
                    )
        return {"tasks": str(tasks.resolve()), "annotations": str(annotations.resolve())}

    def evaluate_demo(self) -> dict:
        self.seed_demo()
        result = smoke_evaluation(self.store.articles("demo"), default_profiles())
        atomic_text(
            self.data_dir / "exports" / "demo_evaluation.json",
            json.dumps(result, ensure_ascii=False, indent=2),
        )
        return result

    def evaluate_annotations(self) -> dict:
        result = annotation_evaluation(self.store)
        atomic_text(
            self.data_dir / "exports" / "annotation_evaluation.json",
            json.dumps(result, ensure_ascii=False, indent=2),
        )
        return result

    def probe(self, credentials: dict | Credentials | None = None) -> dict:
        cfg = self.credentials(credentials)
        result = {}
        session = ProviderSession(cfg)
        try:
            if cfg.has_llm:
                try:
                    response = session.structured(
                        "probe", 'Return the JSON object {"ok":true}.', {"test": "connectivity"}, Probe
                    )
                    result["llm"] = {"ok": response.ok, "model": cfg.llm_model}
                except ProviderError as exc:
                    result["llm"] = {"ok": False, "message": str(exc)}
            else:
                result["llm"] = {
                    "ok": False,
                    "message": "No LLM key configured; local demo remains available",
                }
            if cfg.has_jev:
                try:
                    answer = session.jev(
                        "probe",
                        "A technology article discusses a database release.",
                        {"type": "noul", "instructions": "The text discusses a database release."},
                    )
                    probability = float(answer["noul"])
                    result["jev"] = {"ok": 0 <= probability <= 1, "model": cfg.jev_model}
                except (ProviderError, ValueError, KeyError, TypeError) as exc:
                    result["jev"] = {
                        "ok": False,
                        "message": str(exc) if isinstance(exc, ProviderError) else "Invalid Jev response",
                    }
            else:
                result["jev"] = {"ok": False, "message": "No TypeSafe key configured; Jev is optional"}
        finally:
            session.close()
        return result

    def import_articles(self, path: str | Path) -> dict:
        file = Path(path)
        if file.stat().st_size > 25_000_000:
            raise ValueError("Import is limited to 25 MB per file")
        content = json.loads(file.read_text(encoding="utf-8-sig"))
        entries = content if isinstance(content, list) else content.get("articles", [])
        from .text import canonical_url

        articles = []
        for entry in entries:
            a = Article.model_validate(entry)
            url = canonical_url(a.url)
            a = a.model_copy(update={"url": url, "id": stable_id(url, "a_")})
            articles.append(a)
        return {"inserted": self.store.upsert_articles(articles), "validated": len(articles)}
