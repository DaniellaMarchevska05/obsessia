"""Synthetic trust-boundary probes; no provider credentials or real user data."""

import asyncio
import io
import sys

import httpx
import pytest
import requests
from app.ai import images, retrieval
from app.ai.models import ModelGateway
from app.ai.parsing import parse_query
from app.ai.retrieval import CandidateRetriever, cosine
from app.ai.workflow import DiscoveryEngine
from app.domain import CatalogResult, TasteProfile, Title
from langchain_core.callbacks.base import BaseCallbackHandler
from langchain_core.runnables.config import set_config_context
from langsmith import Client, tracing_context
from langsmith.schemas import LangSmithInfo
from PIL import Image


@pytest.fixture(autouse=True)
def offline(monkeypatch):
    for name in (
        "AI_API_KEY",
        "AI_BASE_URL",
        "AI_MODEL",
        "AI_VISION_MODEL",
        "AI_EMBEDDING_MODEL",
        "SEARCH_MCP_URL",
        "SEARCH_MCP_COMMAND",
        "QDRANT_URL",
    ):
        monkeypatch.delenv(name, raising=False)


async def test_ocr_process_does_not_inherit_application_secrets(monkeypatch):
    monkeypatch.setenv("AI_API_KEY", "SYNTHETIC_AI_CANARY")
    monkeypatch.setenv("DATABASE_URL", "SYNTHETIC_DB_CANARY")
    monkeypatch.setenv("LD_PRELOAD", "SYNTHETIC_LOADER_CANARY")
    monkeypatch.setenv("TESSDATA_PREFIX", "/fixture/languages")
    monkeypatch.setattr(images.shutil, "which", lambda _: "/fixture/tesseract")
    calls = []

    class Process:
        returncode = 0

        async def communicate(self, data):
            return b"Fixture title", b""

    async def spawn(*args, **kwargs):
        calls.append((args, kwargs))
        return Process()

    monkeypatch.setattr(images.asyncio, "create_subprocess_exec", spawn)
    assert await images.extract_text(b"fixture") == "Fixture title"
    args, kwargs = calls[0]
    assert args[:3] == ("/fixture/tesseract", "stdin", "stdout")
    assert kwargs["env"]["TESSDATA_PREFIX"] == "/fixture/languages"
    assert not {"AI_API_KEY", "DATABASE_URL", "LD_PRELOAD"} & kwargs["env"].keys()
    assert "shell" not in kwargs


@pytest.mark.parametrize("scale", [1e308, 1e-308])
def test_cosine_extreme_finite_values_preserve_direction(scale):
    assert cosine([scale, 0], [-scale, 0]) == -1
    assert cosine([scale, 0], [0, scale]) == 0
    assert cosine([scale, scale], [scale, scale]) == pytest.approx(1)


@pytest.mark.parametrize("value", [float("inf"), float("nan"), True])
def test_cosine_rejects_non_numeric_or_non_finite_values(value):
    with pytest.raises(ValueError):
        cosine([value], [1.0])


async def test_qdrant_close_timeout_is_bounded_and_cleanup_warning_retained(monkeypatch):
    actions = []

    class Client:
        async def create_collection(self, **kwargs):
            pass

        async def upsert(self, **kwargs):
            pass

        async def query_points(self, **kwargs):
            raise RuntimeError("PRIVATE_QUERY")

        async def delete_collection(self, **kwargs):
            actions.append("delete")

        async def close(self):
            actions.append("close")
            try:
                await asyncio.Event().wait()
            finally:
                actions.append("close_cancelled")

    monkeypatch.setattr(retrieval, "AsyncQdrantClient", lambda **kwargs: Client())
    timeout = asyncio.timeout
    monkeypatch.setattr(
        retrieval.asyncio, "timeout", lambda seconds: timeout(0.01 if seconds == 3 else seconds)
    )
    async with timeout(0.5):
        scores, warnings = await CandidateRetriever()._qdrant(
            [1.0], [[1.0]], [Title(id="mu:1", title="Fixture")]
        )
    assert scores is None and actions == ["delete", "close", "close_cancelled"]
    assert any("shutdown could not be confirmed" in w for w in warnings)
    assert "PRIVATE_QUERY" not in str(warnings)


async def test_model_cannot_promote_negated_genre_or_trope(monkeypatch, respx_mock):
    monkeypatch.setenv("AI_BASE_URL", "http://model.test/v1")
    monkeypatch.setenv("AI_MODEL", "fixture")
    query = "romance without Horror or Cheating"
    plan = parse_query(query, TasteProfile(), "conversation", [])
    malicious = plan.model_copy(
        update={"search_terms": ["Horror"], "genres": ["Horror"], "preferred_tropes": ["Cheating"]}
    )
    respx_mock.post("http://model.test/v1/chat/completions").mock(
        return_value=httpx.Response(
            200,
            json={"choices": [{"message": {"content": malicious.model_dump_json()}}], "usage": {}},
        )
    )
    result = await ModelGateway().parse(query, plan)
    assert "Horror" not in result.genres and "Cheating" not in result.preferred_tropes
    assert "Horror" not in result.search_terms
    assert set(plan.excluded_tropes) <= set(result.excluded_tropes)


async def test_graph_disables_ambient_raw_tracing_and_orjson_path(monkeypatch):
    requests_seen = []

    def send(self, request, **kwargs):
        requests_seen.append(request)
        response = requests.Response()
        response.status_code = 200
        response._content = b"{}"
        response.request = request
        return response

    monkeypatch.setattr(requests.Session, "send", send)
    monkeypatch.setenv("LANGSMITH_TRACING", "true")
    client = Client(
        api_url="http://trace.test",
        api_key="fixture",
        auto_batch_tracing=False,
        info=LangSmithInfo(),
    )

    class Catalog:
        async def search(self, **kwargs):
            return CatalogResult()

        async def get(self, sid):
            return None

    calls = []
    inherited_calls = []

    class InheritedCallback(BaseCallbackHandler):
        def on_chain_start(self, serialized, inputs, **kwargs):
            inherited_calls.append(inputs)

    def profile(frame, event, arg):
        if event == "c_call" and getattr(arg, "__module__", "") == "orjson":
            calls.append(arg.__name__)

    engine = DiscoveryEngine(Catalog())
    original_profile = sys.getprofile()
    try:
        sys.setprofile(profile)
        with tracing_context(enabled=True, client=client):
            with set_config_context({"callbacks": [InheritedCallback()]}) as context:
                result = await asyncio.create_task(
                    engine.run("romance SYNTHETIC_PRIVATE_QUERY", TasteProfile()), context=context
                )
        client.flush()
        assert result.route == "recommendation"
        assert requests_seen == [] and calls == [] and inherited_calls == []
    finally:
        sys.setprofile(original_profile)
        await engine.close()
        client.close()


def test_current_pillow_validates_and_rejects_fake_image_bytes():
    image = io.BytesIO()
    Image.new("RGB", (5, 5), "white").save(image, format="PNG")
    images.validate_image(image.getvalue(), "image/png")
    with pytest.raises(ValueError):
        images.validate_image(b"not an image", "image/png")
