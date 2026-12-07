import json

import httpx
import numpy as np
import pytest

from veribrief.config import Credentials
from veribrief.decisions import DecisionEngine
from veribrief.demo import default_profiles, demo_corpus
from veribrief.models import Claim
from veribrief.providers import ProviderError, ProviderSession


def test_llm_ranking_pair_decision_and_verifier_contract():
    articles = demo_corpus()[:2]

    def handler(request):
        payload = json.loads(request.content)
        data = json.loads(payload["messages"][1]["content"])
        title = data["output_schema"]["title"]
        if title == "RankedOutput":
            out = {
                "scores": [
                    {"article_id": a.id, "score": 0.9 - i * 0.1, "reason": "Relevant"}
                    for i, a in enumerate(articles)
                ]
            }
        elif title == "PairOutput":
            out = {"same_event": True, "reason": "Same release"}
        else:
            assert title == "VerificationOutput"
            out = {
                "decisions": [
                    {
                        "claim_id": "claim1",
                        "verdict": "supported",
                        "confidence": 0.9,
                        "reason": "Explicit source sentence",
                        "evidence": [{"article_id": articles[0].id, "sentence_id": 0}],
                    }
                ]
            }
        return httpx.Response(
            200,
            json={
                "choices": [{"message": {"content": json.dumps(out)}, "finish_reason": "stop"}],
                "usage": {"prompt_tokens": 20, "completion_tokens": 10},
            },
        )

    cfg = Credentials(llm_api_key="test", llm_input_price=1, llm_output_price=2)
    session = ProviderSession(cfg, httpx.MockTransport(handler))
    engine = DecisionEngine("llm", session, cfg)
    assert engine.rank(default_profiles()[0], articles, {})[0]["article_id"] == articles[0].id
    assert engine.same_event(*articles)
    c = engine.verify([Claim(id="claim1", text="A release was announced.")], articles)[0]
    assert c.verdict == "supported" and c.evidence[0].article_id == articles[0].id
    assert session.usage[0].cost_usd == pytest.approx(0.00004)
    session.close()


def test_llm_verifier_cannot_invent_source_pointer():
    response = {
        "decisions": [
            {
                "claim_id": "c",
                "verdict": "supported",
                "confidence": 1,
                "reason": "invented source",
                "evidence": [{"article_id": "not-in-corpus", "sentence_id": 0}],
            }
        ]
    }
    session = ProviderSession(
        Credentials(llm_api_key="test"),
        httpx.MockTransport(
            lambda r: httpx.Response(200, json={"choices": [{"message": {"content": json.dumps(response)}}]})
        ),
    )
    engine = DecisionEngine("llm", session, session.credentials)
    with pytest.raises(ProviderError, match="source pointer"):
        engine.verify([Claim(id="c", text="An invented fact.")], demo_corpus()[:1])
    session.close()


def test_jev_score_noul_and_choice_contracts():
    def handler(request):
        body = json.loads(request.content)
        kind = body["questions"]["decision"]["type"]
        out = (
            {"type": "score", "score": 2.4, "confidence": 0.8}
            if kind == "score"
            else {"type": "noul", "noul": 0.95}
            if kind == "noul"
            else {
                "type": "choice",
                "choice": "supported",
                "confidence": 0.9,
                "probabilities": {"supported": 0.9},
            }
        )
        return httpx.Response(
            200,
            json={
                "model": "jev-test",
                "answers": {"decision": out},
                "usage": {"input_tokens": 40, "output_tokens": 2},
            },
        )

    cfg = Credentials(jev_api_key="test")
    session = ProviderSession(cfg, httpx.MockTransport(handler))
    engine = DecisionEngine("jev", session, cfg)
    articles = demo_corpus()[:2]
    assert engine.rank(default_profiles()[0], articles, {})[0]["score"] == pytest.approx(0.8)
    assert engine.same_event(*articles)
    assert (
        engine.verify([Claim(id="c", text="Northstar Labs released Atlas Embed.")], articles)[0].verdict
        == "supported"
    )
    session.close()


def test_cross_encoder_is_separate_from_verification(monkeypatch):
    from veribrief import decisions

    class Model:
        def predict(self, pairs, **kwargs):
            return np.array([3.0 for _ in pairs])

    monkeypatch.setattr(decisions, "cross_encoder", lambda name: Model())
    cfg = Credentials()
    session = ProviderSession(cfg)
    engine = DecisionEngine("cross_encoder", session, cfg)
    articles = demo_corpus()[:2]
    assert engine.rank(default_profiles()[0], articles, {})[0]["score"] > 0.9
    assert engine.same_event(*articles)
    assert engine.verification_backend == "local"
    assert engine.verify([Claim(id="c", text="Unstated fact")], articles)[0].verdict != "supported"
    session.close()


def test_sentence_transformer_adapter_is_not_lsa_fallback(monkeypatch):
    from veribrief import retrieval

    class Model:
        def encode(self, texts, **kwargs):
            return np.array([[1.0, 0.0] if "embedding" in t.lower() else [0.0, 1.0] for t in texts])

    monkeypatch.setattr(retrieval, "sentence_model", lambda name: Model())
    encoder = retrieval.DenseEncoder(
        ["embedding model", "database server"], "sentence_transformer", "test-model"
    )
    assert encoder.vectors.shape == (2, 2)
    assert (encoder.vectors @ encoder.encode("embedding query")).tolist() == [1.0, 0.0]
