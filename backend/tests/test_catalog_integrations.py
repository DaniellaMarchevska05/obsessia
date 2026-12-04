import asyncio
import sys
from contextlib import asynccontextmanager
from pathlib import Path
from types import SimpleNamespace

import httpx
import pytest
from app.catalog import mcp_client
from app.catalog.mcp_client import MCPConfig, MCPConnection, ProviderUnavailable, structured
from app.catalog.normalize import deduplicate, from_mangadex, from_mu
from app.catalog.service import CatalogService
from app.domain import Source, Title


def test_autodetect_sibling_and_blank_project(monkeypatch, tmp_path):
    project = tmp_path / "obsessia"
    module = project / "backend/app/catalog/mcp_client.py"
    sibling = tmp_path / "mangaupdates-mcp"
    sibling.mkdir()
    (sibling / "pyproject.toml").write_text("[project]\nname='test'\n")
    monkeypatch.setattr(mcp_client, "__file__", str(module))
    monkeypatch.setattr(mcp_client.shutil, "which", lambda _: sys.executable)
    for var in ("MU_MCP_URL", "MU_MCP_COMMAND", "MU_MCP_ARGS", "MU_MCP_PROJECT"):
        monkeypatch.delenv(var, raising=False)
    assert str(sibling) in MCPConfig.from_env("MU", autodetect=True).args
    monkeypatch.setenv("MU_MCP_PROJECT", "")
    assert str(sibling) in MCPConfig.from_env("MU", autodetect=True).args
    monkeypatch.setenv("MU_MCP_URL", "http://mangaupdates:8000/mcp")
    monkeypatch.setenv("MU_MCP_HOST_HEADER", "localhost:8000")
    config = MCPConfig.from_env("MU", autodetect=True)
    assert config.url == "http://mangaupdates:8000/mcp" and config.host_header == "localhost:8000"


def test_invalid_config(monkeypatch):
    monkeypatch.setenv("MU_MCP_ARGS", "{}")
    with pytest.raises(ValueError):
        MCPConfig.from_env("MU")
    monkeypatch.setenv("MU_MCP_ARGS", "[]")
    monkeypatch.setenv("MU_MCP_URL", "http://localhost/mcp")
    monkeypatch.setenv("MU_MCP_HOST_HEADER", "localhost\r\nAuthorization: secret")
    with pytest.raises(ValueError):
        MCPConfig.from_env("MU")


def test_mu_normalization_does_not_infer_safe_or_adult_from_bl():
    title = from_mu(
        {
            "series_id": 42,
            "title": "Ａ Test",
            "type": "Manhwa",
            "year": "2020",
            "genres": [{"genre": "Yaoi"}],
            "categories": None,
            "associated": [{"title": "A Test"}],
            "image": {"url": {"original": "https://example.com/cover.jpg"}},
            "bayesian_rating": float("nan"),
            "rating_votes": 0,
            "url": "javascript:alert(1)",
            "description": "<b>Synopsis</b>",
        }
    )
    assert title.content_rating == "unknown"
    assert title.rating is None and title.rating_votes == 0
    assert title.year == 2020 and title.cover_url
    assert title.description == "Synopsis"
    assert title.sources[0].attribution and title.sources[0].url.startswith("https:")
    assert (
        from_mu({"series_id": 42, "title": "Test", "genres": [{"genre": "Smut"}]}).content_rating
        == "erotica"
    )


@pytest.mark.parametrize("tag", ["Adult", "Hentai", "Smut", "Yaoi", "Shounen Ai", "Ecchi"])
def test_unknown_opt_in_does_not_override_upstream_adult_tag(tag):
    from app.ai.ranking import permitted
    from app.domain import TasteProfile

    title = from_mu({"series_id": 42, "title": "Fixture", "genres": [{"genre": tag}]})
    adult_tag = tag in {"Adult", "Hentai", "Smut"}
    assert permitted(title, TasteProfile(allow_unknown=True, allow_adult=False)) is not adult_tag
    assert permitted(title, TasteProfile(allow_unknown=True, allow_adult=True))
    if not adult_tag:
        assert title.content_rating == "unknown"
        assert not permitted(title, TasteProfile(allow_unknown=False, allow_adult=True))


def test_conservative_alias_dedup_and_attribution():
    a = Title(
        id="mu:1",
        title="Fixture Story",
        alternative_titles=["Other Alias"],
        year=2020,
        content_rating="unknown",
        sources=[
            Source(provider="MangaUpdates", id="1", url="https://example.com/1", attribution="MU")
        ],
    )
    b = a.model_copy(
        update={
            "id": "md:2",
            "content_rating": "safe",
            "sources": [
                Source(provider="MangaDex", id="2", url="https://example.com/2", attribution="MD")
            ],
        }
    )
    merged = deduplicate([a, b])
    assert len(merged) == 1 and len(merged[0].sources) == 2
    assert merged[0].content_rating == "unknown"
    assert len(a.sources) == 1  # Caller objects remain unchanged.
    assert len(deduplicate([a, b.model_copy(update={"year": 2021})])) == 2
    assert len(deduplicate([a, b.model_copy(update={"alternative_titles": []})])) == 2
    c = a.model_copy(
        update={"id": "mu:3", "sources": [a.sources[0].model_copy(update={"id": "3"})]}
    )
    assert len(deduplicate([a, c])) == 2


def test_mangadex_upstream_rating_and_no_invented_statistics():
    title = from_mangadex(
        {
            "id": "00000000-0000-0000-0000-000000000001",
            "attributes": {
                "title": {"ja": "日本語"},
                "altTitles": [{"en": "Fixture"}],
                "originalLanguage": "ko",
                "contentRating": "pornographic",
                "tags": [],
            },
        }
    )
    assert title.content_rating == "explicit" and title.kind == "Manhwa"
    assert title.rating is None and title.rating_votes is None and title.cover_url is None


async def test_real_mcp_stdio_session_lifecycle_and_tool_errors():
    peer = Path(__file__).with_name("test_catalog_mcp_server.py")
    conn = MCPConnection(MCPConfig(command=sys.executable, args=(str(peer),)), "Test", timeout=3)
    try:
        first, second = await asyncio.gather(
            conn.call("discover_series", {"request": {}}), conn.call("get_series", {"series_id": 1})
        )
        assert structured(first)["results"][0]["record"]["series_id"] == 1
        assert structured(second)["record"]["series_id"] == 1
        owner = conn._owner
        with pytest.raises(ProviderUnavailable):
            await conn.call("nonexistent", {})
        assert conn._owner is owner
    finally:
        await conn.close()
    assert owner.done()
    with pytest.raises(ProviderUnavailable):
        await conn.call("get_series", {"series_id": 1})


async def test_provider_pagination_bl_union_and_partial_failures(monkeypatch):
    catalog = CatalogService()
    catalog.mu.config = MCPConfig(command="unused")
    catalog.md.config = MCPConfig()
    calls = []

    async def call(name, args):
        req = args["request"]
        calls.append(req)
        record = {"series_id": 1, "title": "Fixture", "genres": [{"genre": req["genres"][0]}]}
        return SimpleNamespace(
            structuredContent={
                "results": [] if req["page"] == 1 else [{"record": record}],
                "next_page": 2 if req["page"] == 1 else None,
            },
            content=[],
        )

    monkeypatch.setattr(catalog.mu, "call", call)
    try:
        result = await catalog.search(category="bl", hidden_gems=True)
        assert len(result.items) == 1
        assert [c["genres"] for c in calls] == [["Yaoi"], ["Yaoi"], ["Shounen Ai"], ["Shounen Ai"]]
        assert all(c["max_rating_votes"] == 100 for c in calls)
        assert any("unknown" in w.lower() for w in result.warnings)

        async def fail(*args):
            raise RuntimeError("secret upstream body")

        monkeypatch.setattr(catalog.mu, "call", fail)
        result = await catalog.search("x")
        assert result.items == [] and "secret" not in str(result.warnings)
    finally:
        await catalog.close()


async def test_md_mcp_search_candidates_verified_via_official_api(monkeypatch, respx_mock):
    catalog = CatalogService()
    catalog.mu.config = MCPConfig()
    catalog.md.config = MCPConfig(command="user-installed")
    sid = "00000000-0000-0000-0000-000000000001"

    async def call(name, args):
        assert name == "search_manga" and args["title"] == "Fixture"
        return SimpleNamespace(
            content=[SimpleNamespace(type="text", text=f"1. [{sid}] Untrusted wording")]
        )

    monkeypatch.setattr(catalog.md, "call", call)
    respx_mock.get(f"https://api.mangadex.org/manga/{sid}").mock(
        return_value=httpx.Response(
            200,
            json={
                "result": "ok",
                "data": {
                    "id": sid,
                    "attributes": {
                        "title": {"en": "Verified Fixture"},
                        "contentRating": "safe",
                        "originalLanguage": "ja",
                        "tags": [],
                    },
                },
            },
        )
    )
    try:
        result = await catalog.search("Fixture")
        assert result.items[0].title == "Verified Fixture"
        assert result.items[0].content_rating == "safe"
    finally:
        await catalog.close()


async def test_detail_identity_mismatch_rejected(monkeypatch):
    catalog = CatalogService()

    async def call(*args):
        return SimpleNamespace(structuredContent={"record": {"series_id": 2, "title": "Wrong"}})

    monkeypatch.setattr(catalog.mu, "call", call)
    try:
        with pytest.raises(ProviderUnavailable):
            await catalog.get("mu:1")
    finally:
        await catalog.close()


def fake_transport(
    monkeypatch, *, initialization=None, call_started=None, release=None, seen_headers=None
):
    @asynccontextmanager
    async def transport(*args, **kwargs):
        if seen_headers is not None:
            seen_headers.append(dict(kwargs["http_client"].headers))
        yield (None, None, None)

    class Session:
        def __init__(self, *args):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            pass

        async def initialize(self):
            if initialization:
                await initialization.wait()

        async def call_tool(self, *args):
            if call_started:
                call_started.set()
            if release:
                await release.wait()
            return SimpleNamespace(isError=False, structuredContent={"ok": True})

    monkeypatch.setattr(mcp_client, "stdio_client", transport)
    monkeypatch.setattr(mcp_client, "streamable_http_client", transport)
    monkeypatch.setattr(mcp_client, "ClientSession", Session)


async def test_saturated_queue_shutdown_is_bounded_and_settles_all_calls(monkeypatch):
    started, release = asyncio.Event(), asyncio.Event()
    fake_transport(monkeypatch, call_started=started, release=release)
    conn = MCPConnection(MCPConfig(command="unused"), "Test")
    conn._shutdown_timeout = 0.02
    tasks = [asyncio.create_task(conn.call("read", {})) for _ in range(33)]
    await started.wait()
    for _ in range(100):
        if conn._queue.full():
            break
        await asyncio.sleep(0.001)
    assert conn._queue.full()
    async with asyncio.timeout(0.5):
        await conn.close()
        results = await asyncio.gather(*tasks, return_exceptions=True)
    assert conn._owner.done() and conn._queue.empty()
    assert all(isinstance(r, ProviderUnavailable) for r in results)


async def test_cancel_during_initialize_and_configured_host_header(monkeypatch):
    initialize = asyncio.Event()
    headers = []
    fake_transport(monkeypatch, initialization=initialize, seen_headers=headers)
    conn = MCPConnection(
        MCPConfig(url="http://mangaupdates:8000/mcp", host_header="localhost:8000"), "Test"
    )
    conn._shutdown_timeout = 0.02
    request = asyncio.create_task(conn.call("read", {}))
    for _ in range(100):
        if headers:
            break
        await asyncio.sleep(0.001)
    request.cancel()
    await asyncio.gather(request, return_exceptions=True)
    async with asyncio.timeout(0.5):
        await conn.close()
    assert headers[0]["host"] == "localhost:8000"
    assert conn._owner.done() and conn._ready.done()


async def test_bl_branches_share_limit_and_exact_alias_wins(monkeypatch):
    catalog = CatalogService()
    catalog.mu.config = MCPConfig(command="unused")
    catalog.md.config = MCPConfig()

    async def call(name, args):
        genre = args["request"]["genres"][0]
        start = 1 if genre == "Yaoi" else 10
        return SimpleNamespace(
            structuredContent={
                "results": [
                    {
                        "record": {
                            "series_id": start + i,
                            "title": f"Fixture {start + i}",
                            "associated": [{"title": "Exact remembered alias"}]
                            if start == 10 and i == 0
                            else [],
                            "genres": [{"genre": genre}],
                        }
                    }
                    for i in range(3)
                ]
            },
            content=[],
        )

    monkeypatch.setattr(catalog.mu, "call", call)
    try:
        browse = await catalog.search(category="bl", limit=2)
        assert [t.id for t in browse.items] == ["mu:1", "mu:10"]
        search = await catalog.search("Exact remembered alias", category="bl", limit=1)
        assert [t.id for t in search.items] == ["mu:10"]
    finally:
        await catalog.close()
