"""Bounded provider responses, administrative endpoints and SDK environment isolation."""

import asyncio

import httpx
import pytest
from app.catalog.http_json import read_json
from app.catalog.mcp_client import MCPConfig
from app.catalog.service import CatalogService
from mcp.client.stdio import get_default_environment


class Stream(httpx.AsyncByteStream):
    def __init__(self, chunks, *, wait=False):
        self.chunks, self.wait, self.read, self.closed = chunks, wait, 0, False

    async def __aiter__(self):
        if self.wait:
            await asyncio.Event().wait()
        for chunk in self.chunks:
            self.read += 1
            yield chunk

    async def aclose(self):
        self.closed = True


async def test_streamed_body_limit_stops_reading_and_closes_response():
    stream = Stream([b"x" * 65536] * 5)
    async with httpx.AsyncClient(
        transport=httpx.MockTransport(lambda r: httpx.Response(200, stream=stream))
    ) as client:
        with pytest.raises(ValueError, match="permitted size"):
            await read_json(client, "GET", "http://fixture.test", max_bytes=65536)
    assert stream.closed and stream.read == 2


@pytest.mark.parametrize("headers", [{"Content-Length": "999999"}, {"Content-Encoding": "gzip"}])
async def test_oversized_or_compressed_response_rejected_before_body_read(headers):
    stream = Stream([b"not actually gzip"])

    def respond(request):
        assert request.headers["accept-encoding"] == "identity"
        return httpx.Response(200, headers=headers, stream=stream)

    async with httpx.AsyncClient(transport=httpx.MockTransport(respond)) as client:
        with pytest.raises(ValueError):
            await read_json(client, "GET", "http://fixture.test", max_bytes=100)
    assert stream.closed and stream.read == 0


async def test_total_http_deadline_closes_stream():
    stream = Stream([], wait=True)
    async with httpx.AsyncClient(
        transport=httpx.MockTransport(lambda r: httpx.Response(200, stream=stream))
    ) as client:
        with pytest.raises(TimeoutError):
            await read_json(client, "GET", "http://fixture.test", deadline=0.01)
    assert stream.closed


async def test_redirect_is_not_followed_and_invalid_json_error_is_sanitized():
    seen = []

    def redirect(request):
        seen.append(str(request.url))
        return httpx.Response(302, headers={"Location": "http://127.0.0.1/private"})

    async with httpx.AsyncClient(
        transport=httpx.MockTransport(redirect), follow_redirects=False
    ) as client:
        with pytest.raises(httpx.HTTPStatusError):
            await read_json(client, "GET", "http://fixture.test")
    assert seen == ["http://fixture.test"]
    async with httpx.AsyncClient(
        transport=httpx.MockTransport(lambda r: httpx.Response(200, text="PRIVATE_BODY_CANARY"))
    ) as client:
        with pytest.raises(ValueError) as error:
            await read_json(client, "GET", "http://fixture.test")
    assert "PRIVATE_BODY_CANARY" not in str(error.value)


async def test_user_catalog_ids_cannot_become_outbound_urls(monkeypatch):
    service = CatalogService()
    service.md.config = MCPConfig(command="unused-fixture")
    calls = []

    async def get(url, **kwargs):
        calls.append(url)
        raise AssertionError("Unexpected HTTP request")

    monkeypatch.setattr(service._http, "stream", get)
    try:
        for sid in (
            "http://127.0.0.1/private",
            "md:http://127.0.0.1/private",
            "mu:1/../../private",
        ):
            assert await service.get(sid) is None
        assert not calls
    finally:
        await service.close()


def test_mcp_sdk_default_environment_does_not_forward_app_credentials(monkeypatch):
    monkeypatch.setenv("AI_API_KEY", "SYNTHETIC_AI_CANARY")
    monkeypatch.setenv("DATABASE_URL", "SYNTHETIC_DB_CANARY")
    env = get_default_environment()
    assert "AI_API_KEY" not in env and "DATABASE_URL" not in env


@pytest.mark.parametrize(
    "field,value",
    [
        ("genres", {"genre": "Adult"}),
        ("genres", ["Adult"]),
        ("genres", [{"genre": None}]),
        ("genres", [{"wrong_key": "Adult"}]),
        ("categories", {"category": "Smut"}),
    ],
)
def test_malformed_classification_never_becomes_unknown(field, value):
    from app.catalog.normalize import from_mu

    with pytest.raises(ValueError):
        from_mu({"series_id": 1, "title": "Synthetic record", field: value})


def test_absent_classification_still_remains_unknown():
    from app.catalog.normalize import from_mu

    assert from_mu({"series_id": 1, "title": "Synthetic record"}).content_rating == "unknown"
