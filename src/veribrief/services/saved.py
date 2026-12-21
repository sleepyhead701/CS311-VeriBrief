"""Saved article operations for the owner's default collection."""

from datetime import datetime

from veribrief.core.models import Record, Source
from veribrief.core.text import is_safe_article_url
from veribrief.storage.base import SAVED_LIMIT, Repository, SavedEntry, SavedLimitReached

from .discover import _card
from .dto import DiscoverCard
from .errors import WorkbenchError


class SavedArticle(DiscoverCard):
    saved_at: datetime
    expired: bool


class SavedArticles(Record):
    items: list[SavedArticle]


def _saved_card(entry: SavedEntry, sources: dict[str, Source]) -> SavedArticle:
    card = _card(entry.article, sources.get(entry.article.source_id), score=None, keywords=[])
    return SavedArticle(**card.model_dump(), saved_at=entry.saved_at, expired=entry.expired)


def list_saved(repository: Repository) -> SavedArticles:
    entries = repository.saved_articles(SAVED_LIMIT)
    sources = {source.id: source for source in repository.list_sources()}
    return SavedArticles(items=[
        _saved_card(entry, sources) for entry in entries if is_safe_article_url(entry.article.url)
    ])


def save(repository: Repository, article_id: str) -> tuple[SavedArticle, bool]:
    try:
        entry, created = repository.save_article(article_id, limit=SAVED_LIMIT)
    except LookupError:
        raise WorkbenchError("not_found", message="Không tìm thấy bài viết.") from None
    except SavedLimitReached:
        raise WorkbenchError("saved_limit_reached") from None
    sources = {source.id: source for source in repository.list_sources()}
    return _saved_card(entry, sources), created


def unsave(repository: Repository, article_id: str) -> None:
    repository.unsave_article(article_id)
