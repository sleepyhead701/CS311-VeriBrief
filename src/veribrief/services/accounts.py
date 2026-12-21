"""Personal source writes and run history for an owner-bound repository."""

import json
from base64 import b64decode, urlsafe_b64encode
from datetime import datetime
from typing import Self
from uuid import UUID, uuid4

from pydantic import Field, model_validator

from veribrief.core.models import DigestRun, Record, Source
from veribrief.storage.base import Repository, SourceLimitReached, SourceQuota

from .dto import MAX_WEB_SOURCES, BriefResult, ProfileInput, WebSourceInput, _web_url
from .errors import WorkbenchError
from .seed_sources import DEFAULT_FOLLOWED_SOURCES
from .workbench import Workbench

_SOURCE_QUOTA = SourceQuota(
    MAX_WEB_SOURCES, frozenset((source.kind, source.locator) for source in DEFAULT_FOLLOWED_SOURCES),
)


class PersonalProfileInput(ProfileInput):
    name: str = Field(default="Bản tin của tôi", min_length=1, max_length=100)


class PersonalSourceInput(WebSourceInput):
    locator: str = Field(min_length=1, max_length=2048)
    name: str = Field(default="", max_length=100)
    retention_hours: int | None = Field(default=None, gt=0, le=2_147_483_647)
    enabled: bool = True

    @model_validator(mode="after")
    def valid_web_locator(self) -> Self:
        if self.kind in {"rss", "web"}:
            _web_url(self.locator)
        return self

    def to_source(self) -> Source:
        return Source(id=str(uuid4()), **self.model_dump())


class RunSummary(Record):
    run_id: str
    created_at: datetime
    status: str
    supported_count: int
    contradicted_count: int
    share_path: str | None = None

    @classmethod
    def from_run(cls, run: DigestRun, token: str | None = None) -> Self:
        return cls(
            run_id=run.run_id, created_at=run.created_at, status=run.status,
            supported_count=run.metrics.get("supported_claims", 0),
            contradicted_count=run.metrics.get("contradicted_claims", 0),
            share_path=share_path(token) if token is not None else None,
        )


class RunPage(Record):
    items: list[RunSummary]
    next_cursor: str | None


class OwnedBriefResult(BriefResult):
    share_path: str | None = None


def share_path(token: str) -> str:
    return f"/s/{token}"


def list_personal_sources(repository: Repository) -> list[Source]:
    return [source for source in repository.list_sources() if not source.shared]


def save_personal_source(repository: Repository, source: Source) -> Source:
    try:
        return repository.upsert_source(source, quota=_SOURCE_QUOTA)
    except SourceLimitReached:
        raise WorkbenchError("source_limit_reached") from None


def delete_personal_source(repository: Repository, source_id: UUID) -> None:
    try:
        deleted = repository.delete_source(str(source_id), quota=_SOURCE_QUOTA)
    except SourceLimitReached:
        raise WorkbenchError("source_limit_reached") from None
    if not deleted:
        raise WorkbenchError("not_found", message="Không tìm thấy nguồn theo dõi.")


def list_personal_runs(repository: Repository, limit: int, cursor: str | None) -> RunPage:
    key = _parse_cursor(cursor) if cursor is not None else None
    runs = repository.list_runs_with_share(limit + 1, key, workspace="user")
    items = [RunSummary.from_run(run, token) for run, token in runs[:limit]]
    next_cursor = None
    if len(runs) > limit:
        last = items[-1]
        key = json.dumps([last.created_at.isoformat(), last.run_id], separators=(",", ":"))
        next_cursor = urlsafe_b64encode(key.encode()).decode().rstrip("=")
    return RunPage(items=items, next_cursor=next_cursor)


def _parse_cursor(cursor: str) -> tuple[datetime, str]:
    try:
        if len(cursor) > 512:
            raise ValueError
        raw = b64decode(cursor + "=" * (-len(cursor) % 4), altchars=b"-_", validate=True)
        key = json.loads(raw)
        if not isinstance(key, list) or len(key) != 2 or not all(isinstance(field, str) for field in key):
            raise ValueError
        created_at, run_id = datetime.fromisoformat(key[0]), key[1]
        if created_at.tzinfo is None or not run_id or "\x00" in run_id:
            raise ValueError
        run_id.encode("utf-8")
    except (ValueError, RecursionError):
        raise WorkbenchError("invalid_request", message="Mã phân trang không hợp lệ.") from None
    return created_at, run_id


def run_not_found() -> WorkbenchError:
    return WorkbenchError("not_found", message="Không tìm thấy phiên tổng hợp.")


def validate_run_id(run_id: str) -> None:
    if "\x00" in run_id or len(run_id) > 128:
        raise run_not_found()


def require_owned_run(repository: Repository, run_id: str) -> DigestRun:
    validate_run_id(run_id)
    run = repository.get_run(run_id)
    if run is None:
        raise run_not_found()
    return run


def get_personal_run(repository: Repository, run_id: str) -> OwnedBriefResult | RunSummary:
    run = require_owned_run(repository, run_id)
    if run.workspace != "user" or not run.options.verify:
        raise run_not_found()
    if run.status == "completed":
        result = Workbench(repository).brief_result(run)
        share = repository.get_share(run_id)
        return OwnedBriefResult(**result.model_dump(), share_path=share_path(share.token) if share else None)
    return RunSummary.from_run(run)
