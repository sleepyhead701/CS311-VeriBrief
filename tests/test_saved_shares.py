import json
import sqlite3
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing, contextmanager
from datetime import timedelta
from threading import Barrier

import psycopg
import pytest
from test_api import NOW, assert_error, parse_sse
from test_api_accounts import OTHER_USER
from test_api_accounts import accounts as accounts
from test_api_accounts import auth_server as auth_server
from test_api_accounts import signing_keys as signing_keys
from test_api_discover import BRIEF, DISCOVER, article, selected
from test_storage_contract import digest, snapshot_run
from test_supabase_auth import USER_ID

from veribrief.core.models import Claim, Evidence, Profile, RunOptions, Source, Trace, Usage
from veribrief.core.text import sentences
from veribrief.services import WorkbenchError, runtime, shares
from veribrief.services.accounts import get_personal_run, list_personal_runs
from veribrief.services.export import export_json
from veribrief.storage.base import SAVED_LIMIT, SavedLimitReached
from veribrief.storage.memory import MemoryRepository
from veribrief.storage.sqlite import SQLiteRepository

SAVED = "/api/me/saved"
RUNS = "/api/me/runs"
PUBLIC = "/api/share"
MISSING = "L" * 32
HOUR = timedelta(hours=1)


@pytest.fixture(params=["memory", "sqlite"])
def social(accounts, monkeypatch, request):
    database, alice, bob = accounts
    current = [NOW]

    def clock():
        return current[0]

    shared = [
        article("shared"), article("expires"), article("future", age=-1), article("demo", is_demo=True),
        article("demo-kind", content_kind="demo"), article("unsafe", url="https://example.org/path with spaces"),
    ]
    shared = [item.model_copy(update={"metadata": {"owner_id": None}}) for item in shared]
    private = article("other-private")
    reads = []
    backend = request.param
    if backend == "memory":
        owner = MemoryRepository(
            [*shared, private.model_copy(update={"metadata": {"owner_id": str(OTHER_USER)}})],
            owner_id=USER_ID, clock=clock, retention=HOUR,
        )
        other = MemoryRepository(shared, owner_id=OTHER_USER, clock=clock, retention=HOUR)
        reader = MemoryRepository(shared, clock=clock, retention=HOUR)
        monkeypatch.setattr(reader, "shared_payload", owner.shared_payload)
        repos = {USER_ID: owner, OTHER_USER: other, None: reader}
    else:
        with SQLiteRepository(database, clock=clock, retention=HOUR) as repository:
            repository.upsert_articles(shared)
        with SQLiteRepository(database, owner_id=OTHER_USER, clock=clock) as repository:
            repository.upsert_articles([private])

    @contextmanager
    def connect(_dsn, *, scope, owner_id=None, **_kwargs):
        reads.append(scope)
        assert (owner_id is None) == (scope == "reader")
        if backend == "memory":
            yield repos[owner_id]
        else:
            with SQLiteRepository(database, owner_id=owner_id, clock=clock, retention=HOUR) as repository:
                yield repository

    monkeypatch.setattr(runtime.SupabasePostgresRepository, "connect", connect)

    @contextmanager
    def session(owner_id=USER_ID):
        with connect("fake-dsn", scope="user" if owner_id is not None else "reader", owner_id=owner_id) as repo:
            yield repo

    return session, alice, bob, current, reads


def no_store(response, status):
    assert response.status_code == status, response.text
    assert response.headers["cache-control"] == "no-store"
    return response


def public_headers(response, status):
    assert no_store(response, status).headers["x-robots-tag"] == "noindex"
    return response


def test_saved_api_lifecycle_and_expired_selection(client, social):
    session, alice, bob, current, _ = social
    assert no_store(client.get(SAVED, headers=alice), 200).json() == {"items": []}
    url = f"{SAVED}/shared"
    saved = no_store(client.post(url, headers=alice, content=b"ignored"), 201).json()
    assert saved["score"] is saved["match_tier"] is None
    assert saved["matched_keywords"] == saved["matched_clusters"] == []
    assert "content" not in saved and "source_sentences" not in saved and not saved["expired"]
    assert no_store(client.post(url, headers=alice), 200).json() == saved

    current[0] += timedelta(minutes=1)
    no_store(client.post(f"{SAVED}/expires", headers=alice), 201)
    listed = no_store(client.get(SAVED, headers=alice), 200).json()["items"]
    assert [item["article_id"] for item in listed] == ["expires", "shared"]
    assert listed[0]["saved_at"] > listed[1]["saved_at"]
    current[0] += HOUR
    assert no_store(client.post(url, headers=alice), 200).json() == saved | {"expired": True}
    assert client.get(DISCOVER, headers=alice).json()["items"] == []
    assert no_store(client.get(SAVED, headers=bob), 200).json() == {"items": []}
    for headers in (bob, {}):
        assert_error(client.post(BRIEF, json=selected("shared"), headers=headers), 422, "invalid_request")
    brief = client.post(BRIEF, json=selected("shared"), headers=alice)
    assert brief.status_code == 200
    result = dict(parse_sse(brief.text))["result"]
    assert result["sources"][0]["article_id"] == "shared" and result["sources"][0]["source_sentences"]
    with session() as repository:
        assert repository.saved_articles(1)[0].article.id == "expires"
        assert repository.unsave_article("expires")
        assert not repository.unsave_article("expires")
    for _ in range(2):
        no_store(client.delete(url, headers=alice), 204)
    assert_error(client.post(BRIEF, json=selected("shared"), headers=alice), 422, "invalid_request")


def test_saved_rejects_ineligible_and_validates_before_storage(client, social):
    session, alice, _, _, reads = social
    with session() as repository:
        repository.upsert_articles([article("expired-unsaved", fetched_at=NOW - HOUR)])
    for article_id in ("future", "demo", "demo-kind", "other-private", "unsafe", "expired-unsaved", "missing-id"):
        response = no_store(client.post(f"{SAVED}/{article_id}", headers=alice), 404)
        assert assert_error(response, 404, "not_found")["message"] == "Không tìm thấy bài viết."
        assert article_id not in response.text
    reads.clear()
    for bad_path in ("x" * 101, "bad%00id"):
        for method in ("POST", "DELETE"):
            response = client.request(method, f"{SAVED}/{bad_path}", headers=alice)
            assert_error(no_store(response, 422), 422, "invalid_request")
    for method, path in (("GET", SAVED), ("POST", f"{SAVED}/a"), ("DELETE", f"{SAVED}/a")):
        assert_error(no_store(client.request(method, path), 401), 401, "unauthorized")
    assert not reads
    assert client.get(SAVED, headers=alice).json() == {"items": []}


def test_saved_quota_is_idempotent_and_serialized(client, social):
    session, alice, _, _, _ = social
    items = [article(f"quota-{index:03}") for index in range(SAVED_LIMIT + 1)]
    with session() as repository:
        repository.upsert_articles(items)
        for item in items[:SAVED_LIMIT - 1]:
            _, created = repository.save_article(item.id)
            assert created
    barrier = Barrier(2, timeout=5)

    def attempt(item):
        barrier.wait()
        return client.post(f"{SAVED}/{item.id}", headers=alice)

    with ThreadPoolExecutor(max_workers=2) as executor:
        responses = sorted(executor.map(attempt, items[-2:]), key=lambda response: response.status_code)
    accepted, rejected = responses
    no_store(accepted, 201)
    assert_error(no_store(rejected, 409), 409, "saved_limit_reached")
    no_store(client.post(f"{SAVED}/{items[0].id}", headers=alice), 200)
    listed = no_store(client.get(SAVED, headers=alice), 200).json()["items"]
    assert len(listed) == SAVED_LIMIT
    assert [item["article_id"] for item in listed] == sorted(item["article_id"] for item in listed)
    accepted_id = accepted.json()["article_id"]
    rejected_id = next(item.id for item in items[-2:] if item.id != accepted_id)
    with session() as repository, pytest.raises(SavedLimitReached):
        repository.save_article(rejected_id)


def test_purge_preserves_saved_until_unsave(social):
    session, _, _, current, _ = social
    with session() as repository:
        repository.upsert_articles([article("saved-private"), article("unsaved-private")])
        saved, created = repository.save_article("saved-private")
        assert created and not saved.expired and saved.saved_at == NOW
        current[0] += HOUR
        assert repository.purge_expired(current[0]) == 1
        assert repository.articles("live") == []
        entry, = repository.saved_articles()
        assert entry.expired and entry.article.id == "saved-private"
        assert repository.unsave_article("saved-private")
        assert repository.purge_expired(current[0]) == 1


def test_saved_verify_reuses_normalized_source_filters_and_date_range(client, social, monkeypatch):
    session, alice, _, current, _ = social
    shared = Source(id="shared-feed", kind="rss", locator="https://example.org/feed")
    owned = shared.model_copy(update={"id": "owned-feed"})
    with session(None) as repo:
        repo.upsert_source(shared)
    with session() as repo:
        if not any(source.shared and source.locator == shared.locator for source in repo.list_sources()):
            # The Memory adapter has isolated instances. Seed the default catalog row in its owner view.
            repo._sources[None, shared.kind, shared.locator] = shared.model_copy(update={"shared": True})
        repo.upsert_source(owned)
        repo.upsert_articles([article("override", source=shared), article("ancient", age=91)])
        repo.save_article("override")
        repo.save_article("ancient")
    current[0] += HOUR
    profile = {"interests": ["RAG"], "filters": {"source_ids": [owned.id]}}
    response = client.post(BRIEF, headers=alice, json=selected("override", profile=profile))
    assert dict(parse_sse(response.text))["done"]["status"] == "completed"
    monkeypatch.setenv("VERIBRIEF_DEV_MODE", "true")
    for body in (
        selected("override", profile=profile | {"excluded_topics": ["RAG"]}),
        selected("override", profile=profile | {"filters": {"source_ids": ["unrelated"]}}),
        selected("override", as_of=(NOW - 2 * timedelta(days=1)).isoformat()),
        selected("ancient"),
    ):
        assert_error(client.post(BRIEF, headers=alice, json=body), 422, "invalid_request")


def _verified_run(run_id="verified", **updates):
    return digest(run_id, **({"workspace": "user", "status": "completed"} | updates))


def test_share_api_lifecycle_history_and_json_export(client, social):
    session, alice, bob, _, _ = social
    with session() as repository:
        repository.save_run(_verified_run())
        repository.save_run(_verified_run("unshared"))
    url = f"{RUNS}/verified/share"
    assert no_store(client.get(f"{RUNS}/verified", headers=alice), 200).json()["share_path"] is None
    first = no_store(client.post(url, headers=alice), 201).json()
    assert shares.TOKEN_RE.fullmatch(first["token"])
    assert first["path"] == f"/s/{first['token']}"
    assert no_store(client.post(url, headers=alice), 200).json() == first
    assert_error(no_store(client.post(url, headers=bob), 404), 404, "not_found")
    assert_error(no_store(client.delete(url, headers=bob), 404), 404, "not_found")
    detail = no_store(client.get(f"{RUNS}/verified", headers=alice), 200).json()
    assert detail["share_path"] == first["path"]
    page = no_store(client.get(RUNS, headers=alice, params={"limit": 1}), 200).json()
    assert page["items"][0]["share_path"] == first["path"]
    next_page = client.get(RUNS, headers=alice, params={"cursor": page["next_cursor"]}).json()
    assert next_page["items"][0]["share_path"] is None
    public_url = f"{PUBLIC}/{first['token']}"
    response = public_headers(client.get(public_url, headers={"Authorization": "invalid-token-ignored"}), 200)
    assert response.json()["run_id"] == "verified" and "share_path" not in response.json()
    with session() as repository:
        result = get_personal_run(repository, "verified")
        exported = export_json(result)
        assert "share_path" not in exported and first["token"] not in json.dumps(exported)
    for _ in range(2):
        no_store(client.delete(url, headers=alice), 204)
    error = assert_error(public_headers(client.get(public_url), 404), 404, "not_found")
    assert error["message"] == shares.SHARE_NOT_FOUND
    second = no_store(client.post(url, headers=alice), 201).json()
    assert second["token"] != first["token"]


def test_share_concurrent_posts_converge(client, social):
    session, alice, _, _, _ = social
    with session() as repository:
        repository.save_run(_verified_run())
    barrier = Barrier(2, timeout=5)

    def share(_index):
        barrier.wait()
        return client.post(f"{RUNS}/verified/share", headers=alice)

    with ThreadPoolExecutor(max_workers=2) as executor:
        first, second = sorted(executor.map(share, range(2)), key=lambda response: response.status_code)
    assert no_store(first, 200).json() == no_store(second, 201).json()


def test_share_errors_and_headers(client, social, monkeypatch):
    session, alice, _, _, reads = social
    with session() as repository:
        for run in (
            _verified_run("dev", workspace="dev"),
            _verified_run("failed", status="failed"),
            _verified_run("unverified", options=RunOptions(verify=False)),
            _verified_run("legacy", workspace=None),
        ):
            repository.save_run(run)
    for run_id in ("dev", "failed", "unverified", "legacy"):
        error = assert_error(no_store(client.post(f"{RUNS}/{run_id}/share", headers=alice), 409), 409,
                             "run_not_shareable")
        assert error["message"] == "Chỉ có thể chia sẻ bản tin đã hoàn tất và đã kiểm chứng."
    for method in ("POST", "DELETE"):
        assert_error(no_store(client.request(method, f"{RUNS}/absent/share", headers=alice), 404), 404, "not_found")
        assert_error(no_store(client.request(method, f"{RUNS}/absent/share"), 401), 401, "unauthorized")
    reads.clear()
    for run_id in ("bad%00id", "x" * 129):
        for method, path in (("POST", "/share"), ("DELETE", "/share"), ("GET", "")):
            assert_error(no_store(client.request(method, f"{RUNS}/{run_id}{path}", headers=alice), 404),
                         404, "not_found")
    for token in ("bad", "x" * 31 + "!", "x" * 31 + "%00", ""):
        response = public_headers(client.get(f"{PUBLIC}/{token}"), 404)
        assert assert_error(response, 404, "not_found")["message"] == shares.SHARE_NOT_FOUND
    assert not reads
    assert_error(public_headers(client.get(f"{PUBLIC}/{MISSING}"), 404), 404, "not_found")
    assert reads == ["reader"]

    def offline(*_args, **_kwargs):
        raise psycopg.OperationalError("private diagnostics")

    monkeypatch.setattr(runtime.SupabasePostgresRepository, "connect", offline)
    response = public_headers(client.get(f"{PUBLIC}/{MISSING}"), 503)
    assert_error(response, 503, "storage_unavailable")
    assert "private diagnostics" not in response.text
    for method, path in (
        ("GET", SAVED), ("POST", f"{SAVED}/shared"), ("DELETE", f"{SAVED}/shared"),
        ("POST", f"{RUNS}/verified/share"), ("DELETE", f"{RUNS}/verified/share"),
    ):
        response = client.request(method, path, headers=alice)
        assert_error(no_store(response, 503), 503, "storage_unavailable")


def test_share_scrubs_serialized_payload_and_renders_reader_evidence(client, social, accounts):
    session, alice, _, _, _ = social
    shared = article("shared")
    paste = article("paste", origin_type="paste", url="veribrief://paste/paste")
    expired = article("expired", fetched_at=NOW - HOUR)
    run = _verified_run(
        mode="live", llm_provider_host="private-provider.example.org", llm_model="private-model",
        profile=Profile(id="private-id", name="owner@example.org", interests=["private-interest"],
                        description="private-description", excluded_topics=["private-exclusion"]),
        decisions=[{"private-decision": True}],
        metrics={"duration_ms": {"trace": "private-metric-trace"}, "supported_claims": 3, "private-metric": 4},
        usage=[Usage(stage="writer", provider="private-provider", model="private-model", duration_ms=1)],
        trace=[Trace(stage="writer", status="ok", message="private-trace", duration_ms=1)],
        error="private-error",
    )
    for source in (shared, paste, expired):
        quote = sentences(source.content)[0]
        item = snapshot_run().items[0].model_copy(update={
            "id": source.id, "url": source.url, "article_ids": [source.id], "title": source.title,
            "ranking_reason": "private-ranking", "matched_keywords": ["private-keyword"],
            "claims": [Claim(id=source.id, text=quote, verdict="supported", evidence=[
                Evidence(article_id=source.id, sentence_id=0, quote=quote, url=source.url),
            ]), Claim(id="unclear", text="private-unclear-claim", verdict="unclear")],
            "background": [{"id": "older", "title": "Earlier report", "excerpt": "Earlier findings.",
                            "owner_id": "private-owner", "email": "owner@example.org",
                            "decisions": ["private-background-decision"], "url": "https://example.org/older",
                            "published_at": {"trace": "private-background-trace"}}],
        })
        item.initial_claims = [Claim(id="raw", text="private-initial-claim")]
        run.items.append(item)
    with session() as repository:
        repository.upsert_articles([paste, expired])
        if isinstance(repository, SQLiteRepository):
            repository.save_run(run.model_copy(update={"metrics": run.metrics | {"duration_ms": 2}}))
            # Inject noncanonical payload metadata after the scalar column has been written.
            with closing(sqlite3.connect(accounts[0])) as connection, connection:
                connection.execute(
                    "update runs set payload = json_set(payload, '$.metrics.duration_ms', json(?)) where run_id = ?",
                    (json.dumps(run.metrics["duration_ms"]), run.run_id),
                )
        else:
            repository.save_run(run)
    link = client.post(f"{RUNS}/verified/share", headers=alice).json()
    with session(None) as repository:
        payload = repository.shared_payload(link["token"])
    assert payload is not None
    serialized = json.dumps(payload)
    markers = ("private-", "owner@example.org", '"owner_id"', '"email"', '"share_path"')
    assert all(marker not in serialized for marker in (*markers, '"excluded_topics"', '"description"', '"filters"'))
    assert payload["run_mode"] == "byok"
    snapshot = payload["run"]
    assert snapshot["profile"] == {"id": "shared", "name": "VeriBrief", "interests": []}
    assert snapshot["llm_provider_host"] is snapshot["llm_model"] is snapshot["error"] is None
    assert snapshot["decisions"] == snapshot["trace"] == snapshot["usage"] == []
    assert snapshot["metrics"] == {"supported_claims": 3}
    assert all(item["initial_claims"] == item["matched_keywords"] == [] and item["ranking_reason"] == ""
               for item in snapshot["items"])

    assert all(item["background"] == [{"id": "older", "title": "Earlier report", "excerpt": "Earlier findings.",
                                       "url": "https://example.org/older"}]
               for item in snapshot["items"])
    assert all(len(item["claims"]) == 1 for item in snapshot["items"])
    response = public_headers(client.get(f"{PUBLIC}/{link['token']}"), 200).json()
    sources = {source["article_id"]: source for source in response["sources"]}
    assert sources["shared"]["source_sentences"] and not sources["shared"]["source_expired"]
    for article_id in ("paste", "expired"):
        assert sources[article_id]["source_expired"] and sources[article_id]["source_sentences"] == []
    quotes = {item["id"]: item["claims"][0]["evidence"][0]["quote"] for item in response["items"]}
    assert quotes == {source.id: sentences(source.content)[0] for source in (shared, paste, expired)}
    assert all(marker not in json.dumps(response) for marker in markers)
    with session(None) as repository:
        repository.upsert_articles([shared.model_copy(update={
            "content": "The updated source now reports findings from a different study.",
        })])
    updated = public_headers(client.get(f"{PUBLIC}/{link['token']}"), 200).json()
    assert next(item for item in updated["items"] if item["id"] == shared.id)["claims"] == []


@pytest.mark.parametrize("invalid", [
    {"version": 2}, {"version": True}, {"run_mode": []}, {"run_mode": "other"}, {"run": None}, {},
    {"run": {"status": "failed"}}, {"run": {"workspace": "dev"}}, {"run": {"options": {"verify": False}}},
    {"run": {"options": {}}}, {"run": {"options": {"verify": "true"}}}, {"run": {"options": {"verify": 1}}},
])
def test_public_result_rechecks_stored_wrapper_and_gate(invalid):
    owner = MemoryRepository(owner_id=USER_ID, clock=lambda: NOW)
    run = _verified_run()
    owner.save_run(run)
    payload = shares.share_payload(run, [])
    if not invalid:
        del payload["run"]
    elif isinstance(invalid.get("run"), dict):
        payload["run"].update(invalid["run"])
    else:
        payload.update(invalid)
    owner.create_share(run.run_id, MISSING, payload)
    with pytest.raises(WorkbenchError) as error:
        shares.public_result(owner, MISSING)
    assert (error.value.status, error.value.message) == (404, shares.SHARE_NOT_FOUND)


def test_dev_sqlite_public_lookup_and_cascade(client, monkeypatch, tmp_path):
    monkeypatch.setenv("VERIBRIEF_DEV_MODE", "true")
    database = tmp_path / "veribrief.sqlite"
    with SQLiteRepository(database, owner_id=USER_ID, clock=lambda: NOW) as repository:
        repository.save_run(_verified_run())
        share, _ = shares.create(repository, "verified")
    url = f"{PUBLIC}/{share.token}"
    public_headers(client.get(url), 200)
    monkeypatch.delenv("VERIBRIEF_DEV_MODE")
    public_headers(client.get(url), 404)
    monkeypatch.setenv("VERIBRIEF_DEV_MODE", "true")
    with closing(sqlite3.connect(database)) as connection, connection:
        connection.execute("pragma foreign_keys = on")
        connection.execute("delete from runs where run_id = ?", ("verified",))
        assert connection.execute("select count(*) from shared_runs").fetchone() == (0,)
    public_headers(client.get(url), 404)


def test_system_scope_cannot_use_owner_methods(social):
    session, _, _, _, _ = social
    with session(None) as repository:
        for method, args in (
            (repository.saved_articles, ()), (repository.save_article, ("shared",)),
            (repository.unsave_article, ("shared",)), (repository.list_runs_with_share, (1,)),
            (repository.get_share, ("verified",)), (repository.create_share, ("verified", MISSING, {})),
            (repository.delete_share, ("verified",)),
        ):
            with pytest.raises(PermissionError):
                method(*args)


def test_history_list_uses_join_instead_of_per_run_lookups(social, monkeypatch):
    session, _, _, _, _ = social
    with session() as repository:
        for run_id in ("a", "b"):
            repository.save_run(_verified_run(run_id))
        link, _ = shares.create(repository, "b")
        queries = []
        if isinstance(repository, SQLiteRepository):
            repository._conn.set_trace_callback(queries.append)

        def unexpected_lookup(_run_id):
            pytest.fail("History list performed a per-run share lookup")

        monkeypatch.setattr(repository, "get_share", unexpected_lookup)
        page = list_personal_runs(repository, 2, None)
        assert [(item.run_id, item.share_path) for item in page.items] == [("b", link.path), ("a", None)]
        if isinstance(repository, SQLiteRepository):
            selects = [query for query in queries if query.strip().lower().startswith("select")]
            assert len(selects) == 1 and "left join main.shared_runs" in selects[0]
