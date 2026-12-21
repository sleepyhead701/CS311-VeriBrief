from contextlib import closing, contextmanager

import httpx
import pytest
from test_api import (
    NOW,
    assert_error,
    install_fakes,
    llm_success_handler,
    parse_sse,
    paste_payload,
    patch_public_dns,
)
from test_api_discover import BRIEF, BYOK, DISCOVER, RETRIEVE, article, rank_response, selected
from test_supabase_auth import USER_ID

from veribrief.services import BriefRequest, Workbench, WorkbenchError, runtime
from veribrief.services.auth import AuthenticatedUser
from veribrief.storage.memory import MemoryRepository


class Sessions:
    def __init__(self, *, fail_open=None):
        self.repository = MemoryRepository([article("paper")], owner_id=USER_ID, clock=lambda: NOW)
        self.events = []
        self.open_count = self.close_count = 0
        self.fail_open = fail_open

    @contextmanager
    def connect(self, *_args, **_kwargs):
        index = self.open_count + 1
        if self.fail_open == index:
            self.events.append(("open_failed", index))
            raise OSError("private database diagnostic")
        self.open_count += 1
        self.events.append(("open", index))
        try:
            yield self.repository
        finally:
            self.close_count += 1
            self.events.append(("close", index))

    def transport(self, handler):
        def respond(request):
            assert self.open_count == self.close_count == 1
            return handler(request)
        return httpx.MockTransport(respond)


READ = [("open", 1), ("close", 1)]
SAVE = [("open", 2), ("close", 2)]
USER = AuthenticatedUser(owner_id=USER_ID, claims={"sub": str(USER_ID)})
REQUEST = BriefRequest.model_validate(selected("paper"))


def configure(monkeypatch, sessions):
    monkeypatch.setenv("DATABASE_URL", "fake-dsn")
    monkeypatch.setattr(runtime, "_postgres_session", sessions.connect)
    patch_public_dns(monkeypatch)


@pytest.mark.parametrize("user", [USER, None])
def test_stream_provider_observes_closed_session(monkeypatch, user):
    sessions = Sessions()
    configure(monkeypatch, sessions)
    monkeypatch.setenv("OPENAI_API_KEY", "sk-test-server-provider-fixture")
    monkeypatch.setenv("DEFAULT_LLM_PROVIDER", "openai")
    calls = []
    transport = sessions.transport(llm_success_handler(calls))
    with runtime.brief_session(user=user, clock=lambda: NOW, provider_transport=transport) as workbench:
        assert sessions.events == []
        stream = workbench.stream_brief(REQUEST, {})
        assert sessions.events == READ
        frames = dict(parse_sse("".join(stream)))
    assert calls
    result = frames["result"]
    assert frames["done"]["status"] == "completed" and result["workspace"] == "user"
    assert "share_path" not in result
    saved = sessions.repository.get_run(result["run_id"])
    if user is None:
        assert saved is None and sessions.events == READ
    else:
        assert saved.status == "completed" and saved.workspace == "user"
        assert sessions.events == READ + SAVE


@pytest.mark.parametrize("failure", [None, "open", "write"])
@pytest.mark.parametrize("cancelled", [False, True])
def test_terminal_save_uses_new_session(monkeypatch, caplog, failure, cancelled):
    sessions = Sessions(fail_open=2 if failure == "open" else None)
    configure(monkeypatch, sessions)
    if failure == "write":
        def fail(_snapshot):
            assert sessions.open_count == 2 and sessions.close_count == 1
            raise OSError("private database diagnostic")

        monkeypatch.setattr(sessions.repository, "save_run", fail)

    with runtime.brief_session(user=USER, clock=lambda: NOW) as workbench, closing(
        workbench.stream_brief(REQUEST, {})
    ) as stream:
        first = next(stream)
        run_id = parse_sse(first)[0][1]["run_id"]
        assert sessions.events == READ
        if cancelled:
            stream.cancel()
        frames = parse_sse("".join(stream))

    assert sessions.events == READ + ([("open_failed", 2)] if failure == "open" else SAVE)
    assert sessions.open_count == sessions.close_count
    snapshot = sessions.repository.get_run(run_id)
    if cancelled:
        assert not frames
        if failure is None:
            assert (snapshot.status, snapshot.error) == ("cancelled", "Run cancelled")
        else:
            assert snapshot is None and "Could not save the cancelled run" in caplog.text
    elif failure is None:
        assert frames[-1][1]["status"] == "completed" and snapshot.status == "completed"
    else:
        assert snapshot is None
        assert [kind for kind, _ in frames[-2:]] == ["error", "done"]
        assert frames[-2][1]["error"]["code"] == "internal_error"
        assert frames[-1][1]["status"] == "failed"
    assert "private database diagnostic" not in caplog.text


@pytest.mark.parametrize("failure", ["open", "read", "close"])
def test_phase_one_failure_precedes_sse(client, monkeypatch, failure):
    sessions = Sessions(fail_open=1 if failure == "open" else None)
    configure(monkeypatch, sessions)
    install_fakes(monkeypatch)

    def fail(*_args):
        raise OSError("private database diagnostic")

    @contextmanager
    def fail_close(*args, **kwargs):
        with sessions.connect(*args, **kwargs) as repository:
            yield repository
        raise ValueError("private database diagnostic")

    if failure == "read":
        monkeypatch.setattr(sessions.repository, "articles", fail)
    elif failure == "close":
        monkeypatch.setattr(runtime, "_postgres_session", fail_close)

    with runtime.brief_session(clock=lambda: NOW) as workbench, pytest.raises(WorkbenchError) as error:
        workbench.stream_brief(REQUEST, {})
    assert error.value.code == "storage_unavailable"
    response = client.post(BRIEF, json=selected("paper"))
    assert_error(response, 503, "storage_unavailable")
    assert "event:" not in response.text and "private database diagnostic" not in response.text
    assert sessions.open_count == sessions.close_count


def test_retrieve_reranks_after_close_and_discover_reads_once(client, monkeypatch):
    sessions = Sessions()
    configure(monkeypatch, sessions)
    install_fakes(monkeypatch, provider_transport=sessions.transport(rank_response))
    response = client.post(RETRIEVE, json={"query": "RAG"}, headers=BYOK)
    assert response.status_code == 200 and response.json()["reranked"]
    assert sessions.events == READ
    response = client.get(DISCOVER)
    assert response.status_code == 200 and response.json()["items"]
    assert sessions.events == READ + SAVE


def test_runtime_uses_one_memory_repository_per_request(client, monkeypatch):
    instances = []

    class TrackedMemory(MemoryRepository):
        def __init__(self, **kwargs):
            super().__init__(**kwargs)
            self.reads = 0
            instances.append(self)

        def articles(self, dataset=None):
            self.reads += 1
            return super().articles(dataset)

    monkeypatch.setattr("veribrief.services.workbench.MemoryRepository", TrackedMemory)
    for index in range(2):
        with runtime.brief_session(clock=lambda: NOW) as workbench:
            frames = dict(parse_sse("".join(workbench.stream_brief(BriefRequest.model_validate(paste_payload()), {}))))
            assert len(instances) == index + 1
            repository = instances[index]
            assert repository.reads == 1 and repository.get_run(frames["result"]["run_id"]).status == "completed"
    with pytest.raises(WorkbenchError) as error, runtime.brief_session(user=USER):
        pytest.fail("Signed-in requests must require a database")
    assert error.value.code == "storage_unavailable" and len(instances) == 2


def test_dev_reader_uses_annotation_store_for_anonymous_byok(monkeypatch):
    reader, dev_store = Sessions(), Sessions()
    configure(monkeypatch, reader)
    monkeypatch.setenv("VERIBRIEF_DEV_MODE", "true")
    monkeypatch.setattr(runtime, "annotation_store", dev_store.connect)
    transport = reader.transport(llm_success_handler([]))
    with runtime.brief_session(clock=lambda: NOW, provider_transport=transport) as workbench:
        frames = dict(parse_sse("".join(workbench.stream_brief(REQUEST, BYOK))))
    assert reader.events == dev_store.events == READ
    run_id = frames["result"]["run_id"]
    assert reader.repository.get_run(run_id) is None
    assert dev_store.repository.get_run(run_id).workspace == "dev"


def test_provider_failure_saves_failed_snapshot_after_read_session(monkeypatch):
    sessions = Sessions()
    configure(monkeypatch, sessions)
    transport = sessions.transport(lambda _request: httpx.Response(401))
    with runtime.brief_session(user=USER, clock=lambda: NOW, provider_transport=transport) as workbench:
        frames = dict(parse_sse("".join(workbench.stream_brief(REQUEST, BYOK))))
    assert frames["error"]["error"]["code"] == "provider_error"
    snapshot = sessions.repository.get_run(frames["done"]["run_id"])
    assert snapshot.status == "failed" and sessions.events == READ + SAVE


def test_body_value_error_keeps_its_original_type():
    sessions = Sessions()
    error = ValueError("work error")
    with pytest.raises(ValueError) as caught, runtime._storage(sessions.connect):
        raise error
    assert caught.value is error and sessions.events == READ


def test_factory_built_workbench_can_render_history():
    sessions = Sessions()
    workbench = Workbench(repository_session=sessions.connect, clock=lambda: NOW)
    frames = dict(parse_sse("".join(workbench.stream_brief(REQUEST, {}))))
    run = sessions.repository.get_run(frames["result"]["run_id"])
    assert workbench.brief_result(run).sources[0].source_sentences
    assert sessions.events == READ + SAVE + [("open", 3), ("close", 3)]
