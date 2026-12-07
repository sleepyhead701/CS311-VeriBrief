from email.utils import format_datetime

import httpx
import pytest

from veribrief.ingestion import Collector, SafeFetcher, public_url
from veribrief.models import utcnow


@pytest.mark.parametrize(
    "url",
    [
        "http://127.0.0.1/x",
        "https://169.254.169.254/latest/meta-data",
        "file:///etc/passwd",
        "https://localhost/x",
        "https://private.internal/x",
        "https://demo.example/x",
        "https://[::1]/x",
        "https://example.org:9000/x",
    ],
)
def test_fetch_rejects_nonpublic_urls(url):
    with pytest.raises(ValueError):
        public_url(url, resolve=False)


def test_redirect_target_is_checked_before_request():
    requests = []

    def handler(request):
        requests.append(str(request.url))
        return httpx.Response(302, headers={"location": "http://127.0.0.1/secret"})

    f = SafeFetcher(httpx.MockTransport(handler), resolve=False)
    with pytest.raises(ValueError):
        f.get("https://public.example.org/article")
    assert len(requests) == 1
    f.close()


def test_collector_retains_rss_as_summary_when_robots_denies_page():
    date = format_datetime(utcnow())
    text = "The laboratory released a documented technology report with reproducible examples. " * 4
    xml = f'<rss version="2.0"><channel><title>Lab</title><item><title>Release</title><link>https://public.example.org/post</link><pubDate>{date}</pubDate><description>{text}</description></item></channel></rss>'

    def handler(request):
        if request.url.path == "/rss":
            return httpx.Response(200, text=xml)
        if request.url.path == "/robots.txt":
            return httpx.Response(200, text="User-agent: *\nDisallow: /")
        pytest.fail("Article page must not be fetched when robots denies it")

    fetcher = SafeFetcher(httpx.MockTransport(handler), resolve=False)
    collector = Collector(fetcher)
    articles, errors = collector.collect(
        {"id": "test", "name": "Test source", "kind": "rss", "url": "https://public.example.org/rss"}
    )
    assert len(articles) == 1 and articles[0].content_kind == "feed_summary"
    assert errors and "robots" in errors[0]
    fetcher.close()


def test_missing_timestamp_is_not_fabricated():
    xml = '<rss version="2.0"><channel><item><title>No date</title><link>https://public.example.org/x</link><description>Some description.</description></item></channel></rss>'
    fetcher = SafeFetcher(httpx.MockTransport(lambda r: httpx.Response(200, text=xml)), resolve=False)
    articles, errors = Collector(fetcher).collect(
        {"id": "t", "name": "T", "kind": "rss", "url": "https://public.example.org/rss"}
    )
    assert not articles and any("timestamp" in e for e in errors)
    fetcher.close()
