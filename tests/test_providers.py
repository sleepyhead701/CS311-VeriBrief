import json

import httpx
import pytest

from veribrief.config import Credentials
from veribrief.providers import ProviderError, ProviderSession
from veribrief.service import Probe


def test_openai_compatible_contract_unknown_price_and_secret_absence():
    secret = "private-test-key"

    def handler(request):
        assert request.url.path == "/v1/chat/completions"
        assert request.headers["authorization"] == "Bearer " + secret
        body = json.loads(request.content)
        assert body["temperature"] == 0
        assert secret not in request.content.decode()
        return httpx.Response(
            200,
            json={
                "model": "test-model-pinned",
                "choices": [{"message": {"content": '{"ok":true}'}, "finish_reason": "stop"}],
                "usage": {"prompt_tokens": 100, "completion_tokens": 10},
            },
        )

    cfg = Credentials(llm_api_key=secret)
    session = ProviderSession(cfg, httpx.MockTransport(handler))
    assert session.structured("probe", "Return JSON", {}, Probe).ok
    assert session.usage[0].cost_usd is None
    assert secret not in str(session.usage) + str(session.responses)
    assert session.usage[0].model == "test-model-pinned"
    session.close()


def test_provider_rejects_malformed_json_and_does_not_echo_body():
    cfg = Credentials(llm_api_key="topsecret")
    session = ProviderSession(cfg, httpx.MockTransport(lambda r: httpx.Response(401, text="topsecret")))
    with pytest.raises(ProviderError, match="HTTP 401") as error:
        session.structured("probe", "test", {}, Probe)
    assert "topsecret" not in str(error.value)
    session.close()


def test_structured_validation_blocks_wrong_schema():
    session = ProviderSession(
        Credentials(llm_api_key="x"),
        httpx.MockTransport(
            lambda r: httpx.Response(
                200, json={"choices": [{"message": {"content": '{"invented_field":true}'}}]}
            )
        ),
    )
    with pytest.raises(ProviderError, match="schema"):
        session.structured("probe", "", {}, Probe)
    session.close()


def test_jev_exact_typed_request_and_model_version():
    def handler(request):
        body = json.loads(request.content)
        assert request.url.path == "/v1/systemone"
        assert body["questions"]["decision"]["type"] == "noul"
        return httpx.Response(
            200,
            json={
                "model": "jev-test-pinned",
                "answers": {"decision": {"type": "noul", "noul": 0.94}},
                "usage": {"input_tokens": 100, "output_tokens": 2},
            },
        )

    session = ProviderSession(Credentials(jev_api_key="test"), httpx.MockTransport(handler))
    assert session.jev("dedup", "state", {"type": "noul", "instructions": "same event"})["noul"] == 0.94
    assert session.usage[0].model == "jev-test-pinned"
    assert session.usage[0].cost_usd is None
    session.close()


def test_config_does_not_permit_secret_in_endpoint():
    with pytest.raises(ValueError):
        Credentials(llm_base_url="https://user:secret@api.example.org")
    with pytest.raises(ValueError):
        Credentials(llm_base_url="http://remote.example.org/v1")
    assert Credentials(llm_base_url="http://localhost:11434/v1").llm_base_url
