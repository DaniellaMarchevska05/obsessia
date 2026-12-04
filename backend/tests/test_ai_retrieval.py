import asyncio
import math
from types import SimpleNamespace

import httpx
import pytest
from app.ai import retrieval
from app.ai.retrieval import CandidateRetriever, cosine
from app.domain import Title
from qdrant_client import AsyncQdrantClient


@pytest.fixture
def candidates():
    return [
        Title(id="mu:1", title="Fixture Romance", genres=["Romance"]),
        Title(id="mu:2", title="Fixture Action", genres=["Action"]),
    ]


def configure(monkeypatch, respx_mock, vectors=None):
    monkeypatch.setenv("AI_BASE_URL", "http://local-embeddings/v1")
    monkeypatch.setenv("AI_EMBEDDING_MODEL", "fixture-embedding")
    monkeypatch.delenv("AI_API_KEY", raising=False)
    vectors = vectors or [[1.0, 0.0], [1.0, 0.0], [0.0, 1.0]]
    respx_mock.post("http://local-embeddings/v1/embeddings").mock(
        return_value=httpx.Response(
            200,
            json={
                "data": [{"index": i, "embedding": v} for i, v in enumerate(vectors)],
                "usage": {"prompt_tokens": 11},
            },
        )
    )


def test_actual_cosine():
    assert cosine([1, 0], [1, 0]) == 1
    assert cosine([1, 0], [0, 1]) == 0
    assert cosine([1, 0], [-1, 0]) == -1
    assert cosine([1, 1], [1, 0]) == pytest.approx(1 / math.sqrt(2))
    with pytest.raises(ValueError):
        cosine([0, 0], [1, 0])


async def test_no_model_is_literal_lexical_fallback(monkeypatch, candidates):
    monkeypatch.delenv("AI_EMBEDDING_MODEL", raising=False)
    result = await CandidateRetriever().score("Romance", candidates)
    assert result.strategy == "lexical" and result.scores["mu:1"] > result.scores["mu:2"]


async def test_real_embedding_response_cosine_and_usage(monkeypatch, respx_mock, candidates):
    configure(monkeypatch, respx_mock)
    monkeypatch.delenv("QDRANT_URL", raising=False)
    usages = []
    monkeypatch.setattr(retrieval, "record_model_usage", lambda *a: usages.append(a))
    result = await CandidateRetriever().score("love", candidates)
    assert result.strategy == "embedding_cosine_local"
    assert result.scores == {"mu:1": 1.0, "mu:2": 0.0}
    assert usages == [("fixture-embedding", 11, 0)]


async def test_invalid_embedding_response_falls_back_lexically(monkeypatch, respx_mock, candidates):
    configure(monkeypatch, respx_mock, [[1.0, 0.0], [1.0], [0.0, 1.0]])
    result = await CandidateRetriever().score("Romance", candidates)
    assert result.strategy == "lexical" and result.warnings


async def test_actual_qdrant_local_cosine_and_collection_deleted(
    monkeypatch, respx_mock, candidates
):
    configure(monkeypatch, respx_mock)
    monkeypatch.setenv("QDRANT_URL", "http://fixture-qdrant")
    client = AsyncQdrantClient(location=":memory:")
    monkeypatch.setattr(retrieval, "AsyncQdrantClient", lambda **kwargs: client)
    closed = []
    real_close = client.close

    async def close():
        assert (await client.get_collections()).collections == []
        closed.append(True)
        await real_close()

    monkeypatch.setattr(client, "close", close)
    result = await CandidateRetriever().score("love", candidates)
    assert result.strategy == "embedding_cosine_qdrant"
    assert result.scores["mu:1"] == pytest.approx(1) and result.scores["mu:2"] == pytest.approx(0)
    assert closed == [True]


@pytest.mark.parametrize("fail_query,fail_cleanup", [(True, False), (False, True), (True, True)])
async def test_qdrant_error_and_cleanup_warnings_survive(
    monkeypatch, respx_mock, candidates, fail_query, fail_cleanup
):
    configure(monkeypatch, respx_mock)
    monkeypatch.setenv("QDRANT_URL", "http://fixture-qdrant")
    actions = []

    class Client:
        async def create_collection(self, **kwargs):
            actions.append("create")

        async def upsert(self, **kwargs):
            actions.append("upsert")

        async def query_points(self, **kwargs):
            if fail_query:
                raise RuntimeError("PRIVATE_QUERY")
            return SimpleNamespace(
                points=[
                    SimpleNamespace(payload={"title_id": "mu:1"}, score=1),
                    SimpleNamespace(payload={"title_id": "mu:2"}, score=0),
                ]
            )

        async def delete_collection(self, **kwargs):
            actions.append("delete")
            if fail_cleanup:
                raise RuntimeError("PRIVATE_CLEANUP")

        async def close(self):
            actions.append("close")

    monkeypatch.setattr(retrieval, "AsyncQdrantClient", lambda **kwargs: Client())
    result = await CandidateRetriever().score("love", candidates)
    assert actions == ["create", "upsert", "delete", "close"]
    assert result.strategy == (
        "embedding_cosine_local" if fail_query else "embedding_cosine_qdrant"
    )
    assert any("cleanup" in warning for warning in result.warnings) is fail_cleanup
    assert "PRIVATE" not in str(result.warnings)


async def test_qdrant_cancellation_still_deletes_and_logs_cleanup_failure(
    monkeypatch, caplog, candidates
):
    started = asyncio.Event()
    actions = []

    class Client:
        async def create_collection(self, **kwargs):
            pass

        async def upsert(self, **kwargs):
            pass

        async def query_points(self, **kwargs):
            started.set()
            await asyncio.Event().wait()

        async def delete_collection(self, **kwargs):
            actions.append("delete")
            raise RuntimeError("PRIVATE_DELETE_CANARY")

        async def close(self):
            actions.append("close")

    monkeypatch.setattr(retrieval, "AsyncQdrantClient", lambda **kwargs: Client())
    task = asyncio.create_task(
        CandidateRetriever()._qdrant([1.0, 0.0], [[1.0, 0.0], [0.0, 1.0]], candidates)
    )
    await started.wait()
    task.cancel()
    with pytest.raises(asyncio.CancelledError):
        await task
    assert actions == ["delete", "close"]
    assert "cleanup could not be confirmed" in caplog.text
    assert "PRIVATE_DELETE_CANARY" not in caplog.text
