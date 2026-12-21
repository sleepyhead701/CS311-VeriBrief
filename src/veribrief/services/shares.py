"""Create, revoke and render verified public brief snapshots."""

import re
import secrets
from datetime import datetime

from veribrief.core.models import DigestRun, ProfileSnapshot, Record, public_run
from veribrief.storage.base import Repository

from ._result import brief_result, history_run_mode
from .accounts import require_owned_run, run_not_found, share_path
from .dto import BriefResult
from .errors import SHARE_NOT_FOUND, ValidationError, WorkbenchError

TOKEN_RE = re.compile(r"[A-Za-z0-9_-]{32}")
_PUBLIC_METRICS = ("supported_claims", "contradicted_claims", "duration_ms")


class ShareLink(Record):
    token: str
    path: str
    created_at: datetime


def not_found() -> WorkbenchError:
    return WorkbenchError("not_found", message=SHARE_NOT_FOUND)


def _shareable(run: DigestRun) -> bool:
    return run.workspace == "user" and run.status == "completed" and run.options.verify


def _scrub_run(run: DigestRun) -> DigestRun:
    snapshot = public_run(run)
    snapshot.profile = ProfileSnapshot(id="shared", name="VeriBrief", interests=[])
    snapshot.trace = []
    snapshot.usage = []
    snapshot.llm_provider_host = None
    snapshot.llm_model = None
    snapshot.error = None
    snapshot.metrics = {key: snapshot.metrics[key] for key in _PUBLIC_METRICS if key in snapshot.metrics}
    for item in snapshot.items:
        item.ranking_reason = ""
        item.matched_keywords = []
    return snapshot


def share_payload(run: DigestRun) -> dict:
    snapshot = _scrub_run(run).model_dump(
        mode="json", exclude={"profile": {"excluded_topics", "description", "filters"}},
    )
    return {"version": 1, "run_mode": history_run_mode(run), "run": snapshot}


def create(repository: Repository, run_id: str) -> tuple[ShareLink, bool]:
    run = require_owned_run(repository, run_id)
    if not _shareable(run):
        raise WorkbenchError("run_not_shareable")
    share = repository.get_share(run_id)
    created = False
    if share is None:
        try:
            share, created = repository.create_share(run_id, secrets.token_urlsafe(24), share_payload(run))
        except LookupError:
            raise run_not_found() from None
    return ShareLink(token=share.token, path=share_path(share.token), created_at=share.created_at), created


def revoke(repository: Repository, run_id: str) -> None:
    require_owned_run(repository, run_id)
    repository.delete_share(run_id)


def public_result(repository: Repository, token: str) -> BriefResult:
    payload = repository.shared_payload(token)
    if not isinstance(payload, dict) or type(payload.get("version")) is not int or payload["version"] != 1:
        raise not_found()
    run_mode = payload.get("run_mode")
    if run_mode not in ("local", "byok"):
        raise not_found()
    try:
        run = DigestRun.model_validate(payload.get("run"))
    except (TypeError, ValidationError):
        raise not_found() from None
    if not _shareable(run):
        raise not_found()
    articles = repository.articles("live")
    try:
        return brief_result(_scrub_run(run), articles, run_mode=run_mode, allow_expired=True)
    except ValidationError:
        raise not_found() from None
