"""Bounded feed/API ingestion with provenance, timestamps and URL safeguards."""

from __future__ import annotations

import calendar
import html
import ipaddress
import socket
import time
from datetime import UTC, datetime, timedelta
from pathlib import Path
from urllib.parse import urlencode, urljoin, urlsplit
from urllib.robotparser import RobotFileParser

import feedparser
import httpx
import trafilatura
import yaml

from .models import Article, stable_id, utcnow
from .text import canonical_url, normalize

USER_AGENT = "VeriBrief-CS311/0.1 (local academic reader; no redistribution)"


def public_url(url: str, resolve: bool = True) -> str:
    url = canonical_url(url)
    p = urlsplit(url)
    if p.port not in {None, 80, 443}:
        raise ValueError("Only standard public web ports are allowed for article collection")
    if p.hostname in {"localhost", "metadata.google.internal"} or p.hostname.endswith(
        (".local", ".internal", ".example")
    ):
        raise ValueError("Private and demonstration addresses cannot be collected")
    try:
        addresses = [ipaddress.ip_address(p.hostname)]
    except ValueError:
        if not resolve:
            return url
        try:
            addresses = [
                ipaddress.ip_address(item[4][0]) for item in socket.getaddrinfo(p.hostname, p.port or 443)
            ]
        except OSError:
            raise ValueError("Source hostname could not be resolved") from None
    if not addresses or any(not addr.is_global for addr in addresses):
        raise ValueError("Source resolves to a non-public address")
    return url


class SafeFetcher:
    def __init__(self, transport: httpx.BaseTransport | None = None, resolve: bool = True):
        self.client = httpx.Client(
            timeout=15,
            follow_redirects=False,
            trust_env=False,
            transport=transport,
            headers={"User-Agent": USER_AGENT},
        )
        self.resolve = resolve
        self.robots: dict[str, RobotFileParser] = {}
        self.last_request: dict[str, float] = {}

    def close(self):
        self.client.close()

    def get(self, url: str, max_bytes: int = 2_500_000) -> tuple[bytes, str, str]:
        for _ in range(4):
            url = public_url(url, resolve=self.resolve)
            host = urlsplit(url).netloc
            wait = 0.25 - (time.monotonic() - self.last_request.get(host, 0))
            if wait > 0:
                time.sleep(wait)
            self.last_request[host] = time.monotonic()
            try:
                with self.client.stream("GET", url) as response:
                    if response.status_code in {301, 302, 303, 307, 308}:
                        target = response.headers.get("location")
                        if not target:
                            raise ValueError("Source redirect has no location")
                        url = urljoin(url, target)
                        continue
                    response.raise_for_status()
                    chunks = []
                    size = 0
                    for chunk in response.iter_bytes():
                        size += len(chunk)
                        if size > max_bytes:
                            raise ValueError("Source response exceeds collection size limit")
                        chunks.append(chunk)
                    return b"".join(chunks), str(response.url), response.headers.get("content-type", "")
            except httpx.HTTPError:
                raise ValueError("Source request failed (network, rate limit or HTTP error)") from None
        raise ValueError("Source exceeded redirect limit")

    def page_text(self, url: str) -> tuple[str, str]:
        p = urlsplit(public_url(url, resolve=self.resolve))
        origin = f"{p.scheme}://{p.netloc}"
        if origin not in self.robots:
            robot = RobotFileParser(origin + "/robots.txt")
            try:
                response = self.client.get(origin + "/robots.txt")
                if response.status_code == 404:
                    robot.parse([])
                elif response.status_code == 200 and len(response.content) < 200_000:
                    robot.parse(response.text.splitlines())
                else:
                    raise ValueError("Cannot establish robots permission for linked page")
            except httpx.HTTPError:
                raise ValueError("Could not check linked page robots.txt") from None
            self.robots[origin] = robot
        if not self.robots[origin].can_fetch(USER_AGENT, url):
            raise ValueError("Linked page disallows collection in robots.txt")
        raw, final_url, kind = self.get(url)
        # Redirected article origin must also grant permission before the content is used.
        if urlsplit(final_url).netloc != p.netloc:
            raise ValueError("Article redirected to a different origin; skipped for manual review")
        if "html" not in kind and "text/plain" not in kind:
            raise ValueError("Linked content is not an HTML/text article")
        text = trafilatura.extract(raw, include_comments=False, include_tables=True) or ""
        if len(text) < 200:
            raise ValueError("Linked page has no substantial extractable article content")
        return text, final_url


def source_configs() -> list[dict]:
    path = Path(__file__).parent / "resources" / "sources.yaml"
    if not path.exists():
        path = Path(__file__).parents[2] / "config" / "sources.yaml"
    return yaml.safe_load(path.read_text(encoding="utf-8"))["sources"]


def parsed_time(entry) -> datetime | None:
    value = entry.get("published_parsed") or entry.get("updated_parsed")
    return datetime.fromtimestamp(calendar.timegm(value), UTC) if value else None


class Collector:
    def __init__(self, fetcher: SafeFetcher | None = None):
        self.fetcher = fetcher or SafeFetcher()

    def _article(
        self, source: dict, url: str, title: str, published: datetime, content: str, kind: str, **metadata
    ) -> Article:
        url = canonical_url(url)
        return Article(
            id=stable_id(url, "a_"),
            url=url,
            title=normalize(title),
            source=source["name"],
            published_at=published,
            content=content.strip(),
            content_kind=kind,
            metadata={"source_id": source["id"], "feed_url": source["url"], **metadata},
        )

    def collect(self, source: dict, limit: int = 10, days: int = 7) -> tuple[list[Article], list[str]]:
        if not 1 <= limit <= 100 or not 1 <= days <= 90:
            raise ValueError("Collection limit must be 1–100; days 1–90")
        articles = []
        errors = []
        now = utcnow()
        cutoff = now - timedelta(days=days)
        try:
            kind = source["kind"]
            if kind in {"rss", "arxiv"}:
                url = source["url"]
                if kind == "arxiv":
                    # Deliberately one API request and a 3-second delay, per arXiv guidance.
                    time.sleep(3)
                    url += "?" + urlencode(
                        {
                            "search_query": "cat:cs.CL",
                            "sortBy": "submittedDate",
                            "sortOrder": "descending",
                            "max_results": limit,
                        }
                    )
                raw, _, _ = self.fetcher.get(url)
                feed = feedparser.parse(raw)
                if feed.bozo and not feed.entries:
                    raise ValueError("Feed was not valid RSS/Atom")
                for entry in feed.entries[:limit]:
                    date = parsed_time(entry)
                    if date is None:
                        errors.append("Skipped entry with missing publication timestamp")
                        continue
                    if not cutoff <= date <= now:
                        continue
                    try:
                        content = (entry.get("content") or [{}])[0].get("value", "")
                        summary = entry.get("summary", "")
                        if kind == "arxiv":
                            text = normalize(summary)
                            ckind = "abstract"
                        else:
                            raw_text = content or summary
                            text = (
                                (trafilatura.html2txt(raw_text) or "")
                                if "<" in raw_text
                                else html.unescape(raw_text)
                            )
                            ckind = "feed_summary"
                            # A long RSS field can still be an excerpt. Only a fetched article page is full_text.
                            try:
                                text, _ = self.fetcher.page_text(entry.link)
                                ckind = "full_text"
                            except ValueError as exc:
                                errors.append(f"Linked page not used: {exc}")
                        if len(text) < 100:
                            errors.append("Skipped title-only or very short entry")
                            continue
                        articles.append(self._article(source, entry.link, entry.title, date, text, ckind))
                    except (KeyError, AttributeError, ValueError):
                        errors.append("Skipped malformed feed entry")
            elif kind == "github":
                import json

                raw, _, _ = self.fetcher.get(source["url"] + "?per_page=" + str(limit))
                entries = json.loads(raw)
                if not isinstance(entries, list):
                    raise ValueError("GitHub did not return a release list")
                for e in entries:
                    if e.get("draft") or not e.get("published_at"):
                        continue
                    date = datetime.fromisoformat(e["published_at"].replace("Z", "+00:00"))
                    if cutoff <= date <= now and len(e.get("body") or "") >= 100:
                        articles.append(
                            self._article(
                                source,
                                e["html_url"],
                                e.get("name") or e["tag_name"],
                                date,
                                e["body"],
                                "release_notes",
                                tag=e.get("tag_name"),
                            )
                        )
            elif kind == "hackernews":
                import json

                raw, _, _ = self.fetcher.get(source["url"] + "/newstories.json")
                ids = json.loads(raw)[: min(limit * 3, 100)]
                for story_id in ids:
                    if len(articles) >= limit:
                        break
                    raw, _, _ = self.fetcher.get(source["url"] + f"/item/{int(story_id)}.json")
                    story = json.loads(raw)
                    if (
                        not story
                        or story.get("type") != "story"
                        or not story.get("url")
                        or not story.get("time")
                    ):
                        continue
                    date = datetime.fromtimestamp(story["time"], UTC)
                    if not cutoff <= date <= now:
                        continue
                    try:
                        text, final_url = self.fetcher.page_text(story["url"])
                        articles.append(
                            self._article(
                                source,
                                final_url,
                                story["title"],
                                date,
                                text,
                                "full_text",
                                hn_id=story_id,
                                publication_time_basis="HN submission time; original article date not confirmed",
                            )
                        )
                    except ValueError as exc:
                        errors.append(str(exc))
            else:
                raise ValueError("Unknown source adapter")
        except (ValueError, KeyError, TypeError) as exc:
            errors.append(str(exc))
        return articles, errors
