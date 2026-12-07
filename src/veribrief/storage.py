"""SQLite persistence. Every operation gets its own connection for Gradio workers."""

from __future__ import annotations

import json
import sqlite3
from contextlib import contextmanager
from pathlib import Path
from typing import Any

from .models import Article, DigestRun, Profile, utcnow


class Store:
    def __init__(self, path: str | Path):
        self.path = Path(path)
        self.path.parent.mkdir(parents=True, exist_ok=True)
        with self.connect() as db:
            db.executescript("""
                PRAGMA journal_mode=WAL;
                CREATE TABLE IF NOT EXISTS articles (
                    id TEXT PRIMARY KEY, url TEXT UNIQUE NOT NULL, published_at TEXT NOT NULL,
                    source TEXT NOT NULL, is_demo INTEGER NOT NULL, payload TEXT NOT NULL);
                CREATE INDEX IF NOT EXISTS articles_window ON articles(is_demo, published_at);
                CREATE TABLE IF NOT EXISTS profiles (id TEXT PRIMARY KEY, payload TEXT NOT NULL);
                CREATE TABLE IF NOT EXISTS runs (
                    id TEXT PRIMARY KEY, created_at TEXT NOT NULL, payload TEXT NOT NULL);
                CREATE TABLE IF NOT EXISTS feedback (
                    id INTEGER PRIMARY KEY, run_id TEXT NOT NULL REFERENCES runs(id),
                    rating INTEGER NOT NULL CHECK(rating BETWEEN 1 AND 5), comment TEXT NOT NULL,
                    created_at TEXT NOT NULL);
                CREATE TABLE IF NOT EXISTS tasks (
                    id TEXT PRIMARY KEY, kind TEXT NOT NULL, payload TEXT NOT NULL);
                CREATE TABLE IF NOT EXISTS annotations (
                    task_id TEXT NOT NULL REFERENCES tasks(id), annotator TEXT NOT NULL,
                    label TEXT NOT NULL, notes TEXT NOT NULL, updated_at TEXT NOT NULL,
                    PRIMARY KEY(task_id, annotator));
                CREATE TABLE IF NOT EXISTS collections (
                    id INTEGER PRIMARY KEY, created_at TEXT NOT NULL, payload TEXT NOT NULL);
                CREATE TABLE IF NOT EXISTS schedules (
                    id TEXT PRIMARY KEY, payload TEXT NOT NULL);
                PRAGMA user_version=1;
            """)

    @contextmanager
    def connect(self):
        db = sqlite3.connect(self.path, timeout=30)
        db.row_factory = sqlite3.Row
        db.execute("PRAGMA foreign_keys=ON")
        try:
            yield db
            db.commit()
        except Exception:
            db.rollback()
            raise
        finally:
            db.close()

    def upsert_articles(self, articles: list[Article]) -> int:
        inserted = 0
        with self.connect() as db:
            for a in articles:
                old = db.execute("SELECT id FROM articles WHERE url=?", (a.url,)).fetchone()
                if old and old["id"] != a.id:
                    raise ValueError("An article URL cannot change its stable identifier")
                inserted += old is None
                db.execute(
                    """INSERT INTO articles VALUES (?,?,?,?,?,?)
                    ON CONFLICT(id) DO UPDATE SET published_at=excluded.published_at,
                    source=excluded.source,is_demo=excluded.is_demo,payload=excluded.payload""",
                    (a.id, a.url, a.published_at.isoformat(), a.source, int(a.is_demo), a.model_dump_json()),
                )
        return inserted

    def articles(self, dataset: str | None = None) -> list[Article]:
        with self.connect() as db:
            query = "SELECT payload FROM articles"
            args: tuple = ()
            if dataset in {"demo", "live"}:
                query += " WHERE is_demo=?"
                args = (int(dataset == "demo"),)
            rows = db.execute(query + " ORDER BY published_at DESC,id", args).fetchall()
        return [Article.model_validate_json(r["payload"]) for r in rows]

    def profile(self, profile_id: str) -> Profile:
        with self.connect() as db:
            row = db.execute("SELECT payload FROM profiles WHERE id=?", (profile_id,)).fetchone()
        if not row:
            raise ValueError("Reader profile does not exist")
        return Profile.model_validate_json(row["payload"])

    def profiles(self) -> list[Profile]:
        with self.connect() as db:
            rows = db.execute("SELECT payload FROM profiles ORDER BY id").fetchall()
        return [Profile.model_validate_json(r[0]) for r in rows]

    def save_profile(self, profile: Profile) -> None:
        with self.connect() as db:
            db.execute(
                "INSERT INTO profiles VALUES (?,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload",
                (profile.id, profile.model_dump_json()),
            )

    def save_run(self, run: DigestRun) -> None:
        with self.connect() as db:
            db.execute(
                "INSERT INTO runs VALUES (?,?,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload",
                (run.run_id, run.created_at.isoformat(), run.model_dump_json()),
            )

    def run(self, run_id: str) -> DigestRun:
        with self.connect() as db:
            row = db.execute("SELECT payload FROM runs WHERE id=?", (run_id,)).fetchone()
        if row is None:
            raise ValueError("Digest run does not exist")
        return DigestRun.model_validate_json(row[0])

    def runs(self, limit: int = 100) -> list[DigestRun]:
        with self.connect() as db:
            rows = db.execute(
                "SELECT payload FROM runs ORDER BY created_at DESC LIMIT ?", (limit,)
            ).fetchall()
        return [DigestRun.model_validate_json(r[0]) for r in rows]

    def feedback(self, run_id: str, rating: int, comment: str) -> None:
        self.run(run_id)
        with self.connect() as db:
            db.execute(
                "INSERT INTO feedback(run_id,rating,comment,created_at) VALUES (?,?,?,?)",
                (run_id, rating, comment[:4000], utcnow().isoformat()),
            )

    def save_task(self, task_id: str, kind: str, payload: dict) -> None:
        payload = self._blind_payload(payload)
        with self.connect() as db:
            db.execute(
                "INSERT OR IGNORE INTO tasks VALUES (?,?,?)",
                (task_id, kind, json.dumps(payload, ensure_ascii=False)),
            )

    def tasks(self, kind: str | None = None, limit: int = 10000) -> list[dict]:
        with self.connect() as db:
            rows = db.execute(
                "SELECT * FROM tasks" + (" WHERE kind=?" if kind else "") + " ORDER BY id LIMIT ?",
                ((kind, limit) if kind else (limit,)),
            ).fetchall()
        return [
            {"task_id": r["id"], "kind": r["kind"], "payload": self._blind_payload(json.loads(r["payload"]))}
            for r in rows
        ]

    @staticmethod
    def _blind_payload(value):
        """Never reveal synthetic gold event/topic labels in annotation UI or exports, including legacy tasks."""
        if isinstance(value, dict):
            return {k: Store._blind_payload(v) for k, v in value.items() if not k.startswith("fixture_")}
        if isinstance(value, list):
            return [Store._blind_payload(v) for v in value]
        return value

    def annotate(self, task_id: str, annotator: str, label: str, notes: str = "") -> None:
        allowed = {
            "relevance": {"0", "1", "2", "3"},
            "dedup": {"same", "different", "unclear"},
            "claims": {"supported", "contradicted", "not_mentioned", "unclear"},
        }
        if not annotator.strip() or len(annotator) > 100:
            raise ValueError("Provide an annotator identifier (1–100 characters)")
        with self.connect() as db:
            row = db.execute("SELECT kind FROM tasks WHERE id=?", (task_id,)).fetchone()
            if row is None or label not in allowed.get(row[0], set()):
                raise ValueError("Task does not exist or label is invalid for this task")
            db.execute(
                """INSERT INTO annotations VALUES (?,?,?,?,?) ON CONFLICT(task_id,annotator)
                DO UPDATE SET label=excluded.label,notes=excluded.notes,updated_at=excluded.updated_at""",
                (task_id, annotator.strip(), label, notes[:4000], utcnow().isoformat()),
            )

    def annotations(self) -> list[dict]:
        with self.connect() as db:
            return [dict(r) for r in db.execute("SELECT * FROM annotations ORDER BY task_id,annotator")]

    def log_collection(self, payload: dict) -> None:
        with self.connect() as db:
            db.execute(
                "INSERT INTO collections(created_at,payload) VALUES (?,?)",
                (utcnow().isoformat(), json.dumps(payload, ensure_ascii=False)),
            )

    def schedules(self) -> list[dict[str, Any]]:
        with self.connect() as db:
            return [json.loads(r[0]) for r in db.execute("SELECT payload FROM schedules ORDER BY id")]

    def save_schedule(self, schedule: dict) -> None:
        with self.connect() as db:
            db.execute(
                "INSERT INTO schedules VALUES (?,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload",
                (schedule["id"], json.dumps(schedule)),
            )
