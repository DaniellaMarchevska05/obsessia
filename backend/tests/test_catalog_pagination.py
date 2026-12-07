import asyncio
from types import SimpleNamespace

import pytest
from app.catalog.mcp_client import MCPConfig, ProviderUnavailable
from app.catalog.pagination import CatalogCursorError
from app.catalog.service import CatalogService
from app.domain import CatalogResult, TasteProfile, Title


def record(sid, genres=(), **extra):
    return {
        "series_id": sid,
        "title": f"Fixture {sid}",
        "type": "Manga",
        "genres": [{"genre": g} for g in genres],
        "rank": {"lists": {"reading": 100000 - sid}},
        **extra,
    }


def page(records=(), next_page=None):
    return SimpleNamespace(
        structuredContent={
            "results": [{"record": r} for r in records],
            "next_page": next_page,
        },
        content=[],
    )


@pytest.fixture
async def catalog():
    service = CatalogService()
    service.mu.config = MCPConfig(command="unused-fixture")
    service.md.config = MCPConfig()
    yield service
    await service.close()


async def browse(catalog, **kwargs):
    return await catalog.browse(
        **{
            "profile": TasteProfile(allow_unknown=True),
            "principal": "reader:session-1",
            **kwargs,
        }
    )


@pytest.mark.parametrize(
    "options",
    [{}, {"query": "Fixture"}, {"category": "manga"}, {"shelf": "shoujo"}, {"hidden_gems": True}],
)
async def test_progresses_beyond_200_without_skipping_buffered_records(
    catalog, monkeypatch, options
):
    calls = []

    async def call(name, args):
        r = args["request"]
        calls.append(r)
        number = r["page"]
        return page(
            [record(i, r["genres"]) for i in range((number - 1) * 50 + 1, number * 50 + 1)],
            number + 1 if number < 7 else None,
        )

    monkeypatch.setattr(catalog.mu, "call", call)
    ids, cursor = [], None
    for _ in range(20):
        before = len(calls)
        result = await browse(catalog, cursor=cursor, **options)
        assert len(calls) - before <= 4 and len(result.items) <= 24
        assert result.has_more == bool(result.next_cursor)
        assert all(t.sources[0].attribution for t in result.items)
        ids.extend(t.id for t in result.items)
        cursor = result.next_cursor
        if not cursor:
            break
    assert ids == [f"mu:{i}" for i in range(1, 351)]
    assert len(calls) == 7
    assert all(r["per_page"] == 50 for r in calls)
    expected_order = (
        "list_reading" if "shelf" in options else "score" if "query" in options else "date_added"
    )
    assert all(r["order_by"] == expected_order for r in calls)
    if options.get("hidden_gems"):
        assert all(r["max_rating_votes"] == 100 for r in calls)


async def test_filters_before_batch_and_keeps_following_eligible_buffer(catalog, monkeypatch):
    calls = []

    async def call(name, args):
        number = args["request"]["page"]
        calls.append(number)
        return page(
            [
                record(i, ["Adult"] if i <= 100 else [])
                for i in range((number - 1) * 50 + 1, number * 50 + 1)
            ],
            number + 1 if number < 4 else None,
        )

    monkeypatch.setattr(catalog.mu, "call", call)
    first = await browse(catalog)
    assert [t.id for t in first.items] == [f"mu:{i}" for i in range(101, 125)]
    second = await browse(catalog, cursor=first.next_cursor)
    assert [t.id for t in second.items] == [f"mu:{i}" for i in range(125, 149)]
    assert calls == [1, 2, 3]


async def test_empty_filtered_pages_can_continue_after_request_budget(catalog, monkeypatch):
    calls = []

    async def call(name, args):
        number = args["request"]["page"]
        calls.append(number)
        return page([] if number < 5 else [record(1)], number + 1 if number < 5 else None)

    monkeypatch.setattr(catalog.mu, "call", call)
    first = await browse(catalog)
    assert not first.items and first.has_more and calls == [1, 2, 3, 4]
    second = await browse(catalog, cursor=first.next_cursor)
    assert [t.id for t in second.items] == ["mu:1"]
    assert not second.has_more and second.next_cursor is None


async def test_duplicate_only_page_does_not_skip_the_next_real_page(catalog, monkeypatch):
    async def call(name, args):
        number = args["request"]["page"]
        start = 1 if number < 3 else 51
        return page(
            [record(i) for i in range(start, start + 50)], number + 1 if number < 3 else None
        )

    monkeypatch.setattr(catalog.mu, "call", call)
    first = await browse(catalog, limit=50)
    second = await browse(catalog, limit=50, cursor=first.next_cursor)
    assert [t.id for t in first.items + second.items] == [f"mu:{i}" for i in range(1, 101)]
    assert not second.has_more


async def test_repeated_provider_pages_fail_explicitly_instead_of_infinite_continuation(
    catalog, monkeypatch
):
    calls = []

    async def call(name, args):
        number = args["request"]["page"]
        calls.append(number)
        return page([record(1)], number + 1)

    monkeypatch.setattr(catalog.mu, "call", call)
    first = await browse(catalog, limit=1)
    with pytest.raises(CatalogCursorError, match="repeated") as error:
        await browse(catalog, limit=1, cursor=first.next_cursor)
    assert error.value.status_code == 410 and calls == [1, 2, 3, 4]
    assert not catalog._pager.streams and not catalog._pager.tokens


@pytest.mark.parametrize("options", [{"shelf": "bl"}, {"category": "bl"}])
async def test_shared_bl_pages_advance_independently_and_merge_evidence(
    catalog, monkeypatch, options
):
    calls = []

    async def call(name, args):
        r = args["request"]
        calls.append(r)
        number = r["page"]
        genres = r["genres"]
        return page(
            [
                record(i, genres + (["Adult"] if i == 1 and genres == ["Shounen Ai"] else []))
                for i in range((number - 1) * 50 + 1, number * 50 + 1)
            ],
            number + 1 if number < 6 else None,
        )

    monkeypatch.setattr(catalog.mu, "call", call)
    ids, cursor = [], None
    for _ in range(20):
        result = await browse(catalog, cursor=cursor, **options)
        assert all({"Yaoi", "Shounen Ai"} <= set(t.genres) for t in result.items)
        ids.extend(t.id for t in result.items)
        cursor = result.next_cursor
        if not cursor:
            break
    assert ids == [f"mu:{i}" for i in range(2, 301)]
    assert len(calls) == 12


async def test_bl_popularity_merge_is_stable_across_batch_boundaries(catalog, monkeypatch):
    async def call(name, args):
        r = args["request"]
        start = (r["page"] - 1) * 100 + (1 if r["genres"] == ["Yaoi"] else 2)
        return page(
            [record(i, r["genres"]) for i in range(start, start + 100, 2)],
            r["page"] + 1 if r["page"] < 3 else None,
        )

    monkeypatch.setattr(catalog.mu, "call", call)
    ids, cursor = [], None
    for _ in range(20):
        result = await browse(catalog, shelf="bl", cursor=cursor)
        ids.extend(t.id for t in result.items)
        cursor = result.next_cursor
        if not cursor:
            break
    assert ids == [f"mu:{i}" for i in range(1, 301)]


async def test_duplicate_bl_popularity_uses_lower_observed_count_before_selection(
    catalog, monkeypatch
):
    async def call(name, args):
        genre = args["request"]["genres"][0]
        values = [(1, 100), (2, 90)] if genre == "Yaoi" else [(3, 80), (1, 1)]
        return page(
            [record(sid, [genre], rank={"lists": {"reading": count}}) for sid, count in values]
        )

    monkeypatch.setattr(catalog.mu, "call", call)
    first = await browse(catalog, shelf="bl", limit=1)
    second = await browse(catalog, shelf="bl", limit=1, cursor=first.next_cursor)
    third = await browse(catalog, shelf="bl", limit=1, cursor=second.next_cursor)
    assert [r.items[0].id for r in (first, second, third)] == ["mu:2", "mu:3", "mu:1"]
    assert {"Yaoi", "Shounen Ai"} <= set(third.items[0].genres)
    assert not third.has_more


async def test_partial_provider_failure_rolls_back_and_replay_is_idempotent(catalog, monkeypatch):
    calls, failed = [], False

    async def call(name, args):
        nonlocal failed
        number = args["request"]["page"]
        calls.append(number)
        if number == 4 and not failed:
            failed = True
            raise RuntimeError("SECRET_PROVIDER_BODY")
        return page(
            [record(i) for i in range((number - 1) * 50 + 1, number * 50 + 1)],
            number + 1 if number < 5 else None,
        )

    monkeypatch.setattr(catalog.mu, "call", call)
    first = await browse(catalog, limit=100)
    with pytest.raises(ProviderUnavailable) as error:
        await browse(catalog, limit=100, cursor=first.next_cursor)
    assert "SECRET" not in str(error.value)
    second = await browse(catalog, limit=100, cursor=first.next_cursor)
    assert [t.id for t in second.items] == [f"mu:{i}" for i in range(101, 201)]
    replay = await browse(catalog, limit=100, cursor=first.next_cursor)
    assert replay == second and calls == [1, 2, 3, 4, 4]
    replay.items.clear()
    assert len((await browse(catalog, limit=100, cursor=first.next_cursor)).items) == 100


@pytest.mark.parametrize(
    "change",
    [
        {"query": "different"},
        {"category": "bl"},
        {"shelf": "shoujo"},
        {"hidden_gems": True},
        {"limit": 25},
        {"principal": "other:session"},
        {"profile": TasteProfile(allow_unknown=False)},
        {"profile": TasteProfile(allow_unknown=True, disliked_tropes=["Cheating"])},
    ],
)
async def test_cursor_binding_rejects_changed_settings_or_session(catalog, monkeypatch, change):
    async def call(*args):
        return page([record(i) for i in range(1, 51)], 2)

    monkeypatch.setattr(catalog.mu, "call", call)
    first = await browse(catalog)
    with pytest.raises(CatalogCursorError) as error:
        await browse(catalog, cursor=first.next_cursor, **change)
    assert error.value.status_code == 422


async def test_expiry_eviction_cleanup_and_bounded_replay(catalog, monkeypatch):
    async def call(name, args):
        number = args["request"]["page"]
        return page([record(i) for i in range((number - 1) * 50 + 1, number * 50 + 1)], number + 1)

    monkeypatch.setattr(catalog.mu, "call", call)
    pager = catalog._pager
    pager.max_streams = 2
    first = await browse(catalog, query="one", limit=1)
    current = first.next_cursor
    for _ in range(5):
        current = (await browse(catalog, query="one", limit=1, cursor=current)).next_cursor
    assert len(pager.tokens) == 3 and len(next(iter(pager.streams.values())).replay) == 2
    with pytest.raises(CatalogCursorError) as old:
        await browse(catalog, query="one", limit=1, cursor=first.next_cursor)
    assert old.value.status_code == 410
    await browse(catalog, query="two")
    await browse(catalog, query="three")
    assert len(pager.streams) == 2
    with pytest.raises(CatalogCursorError) as evicted:
        await browse(catalog, query="one", limit=1, cursor=current)
    assert evicted.value.status_code == 410
    for stream in pager.streams.values():
        stream.expires = 0
    pager._prune()
    assert not pager.streams and not pager.tokens
    with pytest.raises(CatalogCursorError) as malformed:
        await browse(catalog, cursor="invalid")
    assert malformed.value.status_code == 422


async def test_concurrent_first_pages_and_cursor_replays_share_provider_reads(catalog, monkeypatch):
    calls = []

    async def call(name, args):
        calls.append(args)
        await asyncio.sleep(0)
        return page([record(i) for i in range(1, 51)], 2)

    monkeypatch.setattr(catalog.mu, "call", call)
    a, b = await asyncio.gather(browse(catalog), browse(catalog))
    assert len(calls) == 1 and a.next_cursor != b.next_cursor
    a2, retry = await asyncio.gather(
        browse(catalog, cursor=a.next_cursor), browse(catalog, cursor=a.next_cursor)
    )
    assert a2 == retry and len(calls) == 1
    await catalog.close()
    assert not catalog._pager.streams and not catalog._pager.page_cache


async def test_mangadex_only_uses_honest_nonpaged_fallback(catalog, monkeypatch):
    catalog.mu.config = MCPConfig()
    catalog.md.config = MCPConfig(command="unused-md")

    async def search(*args):
        return CatalogResult(items=[Title(id="md:fixture", title="Fixture")], has_more=True)

    monkeypatch.setattr(catalog, "_md_search", search)
    result = await browse(catalog, query="Fixture")
    assert len(result.items) == 1 and not result.has_more and result.next_cursor is None
    assert any("pagination is unavailable" in warning for warning in result.warnings)


@pytest.fixture
def api_client(tmp_path, monkeypatch):
    from app.main import create_app
    from fastapi.testclient import TestClient
    from test_api_security import FixtureDiscovery

    monkeypatch.setenv("ALLOWED_ORIGINS", "http://localhost:5173")
    monkeypatch.setenv("COOKIE_SECURE", "false")
    service = CatalogService()
    service.mu.config = MCPConfig(command="unused-fixture")
    service.md.config = MCPConfig()
    calls = []

    async def call(name, args):
        r = args["request"]
        calls.append(r["page"])
        number = r["page"]
        return page(
            [
                record(i, r["genres"] + (["Adult"] if i <= 3 else []))
                for i in range((number - 1) * 50 + 1, number * 50 + 1)
            ],
            number + 1 if number < 3 else None,
        )

    monkeypatch.setattr(service.mu, "call", call)
    with TestClient(
        create_app(f"sqlite+aiosqlite:///{tmp_path}/pagination.db", service, FixtureDiscovery())
    ) as client:
        client.headers["Origin"] = "http://localhost:5173"
        yield client, service, calls


@pytest.mark.parametrize("params", [{}, {"shelf": "shoujo"}])
def test_http_production_cursor_filters_then_traverses_more_than_100(api_client, params):
    client, _, calls = api_client
    ids, cursor = [], None
    for _ in range(10):
        response = client.get(
            "/api/catalog", params={**params, "limit": 24, **({"cursor": cursor} if cursor else {})}
        )
        assert response.status_code == 200
        data = response.json()
        assert data["has_more"] == bool(data["next_cursor"])
        assert all(
            t["content_rating"] == "unknown" and t["sources"][0]["attribution"]
            for t in data["items"]
        )
        ids.extend(t["id"] for t in data["items"])
        cursor = data["next_cursor"]
        if not cursor:
            break
    assert ids == [f"mu:{i}" for i in range(4, 151)] and calls == [1, 2, 3]


def test_http_cursor_binds_login_current_profile_and_rotated_session(api_client):
    from test_api_security import register

    client, _, _ = api_client

    def first():
        return client.get("/api/catalog?limit=2").json()["next_cursor"]

    def resume(cursor):
        return client.get("/api/catalog", params={"limit": 2, "cursor": cursor})

    anonymous_cursor = first()
    assert register(client).status_code == 200
    assert resume(anonymous_cursor).status_code == 422
    signed_in_cursor = first()
    assert client.put("/api/taste", json={"allow_unknown": False}).status_code == 200
    assert resume(signed_in_cursor).status_code == 422
    strict = client.get("/api/catalog").json()
    assert strict["items"] == [] and strict["next_cursor"] is None
    assert client.put("/api/taste", json={"allow_unknown": True}).status_code == 200
    before_new_session = first()
    assert client.post("/api/auth/logout").status_code == 200
    assert resume(before_new_session).status_code == 422
    assert (
        client.post(
            "/api/auth/login", json={"email": "a@example.com", "password": "a secure password"}
        ).status_code
        == 200
    )
    # Same account and profile, different authenticated session cookie.
    assert resume(before_new_session).status_code == 422
    account_a_cursor = first()
    assert register(client, "b@example.com").status_code == 200
    assert resume(account_a_cursor).status_code == 422


def test_http_cursor_statuses_and_provider_retry_preserve_page(api_client, monkeypatch):
    client, service, _ = api_client
    assert client.get("/api/catalog?cursor=malformed").status_code == 422
    assert client.get("/api/catalog", params={"cursor": "x" * 43}).status_code == 410
    first = client.get("/api/catalog").json()
    original = service.mu.call
    failed = False

    async def fail_once(name, args):
        nonlocal failed
        if args["request"]["page"] == 2 and not failed:
            failed = True
            raise RuntimeError("PRIVATE_PROVIDER_ERROR")
        return await original(name, args)

    monkeypatch.setattr(service.mu, "call", fail_once)
    params = {"cursor": first["next_cursor"]}
    failure = client.get("/api/catalog", params=params)
    assert failure.status_code == 503 and "PRIVATE" not in failure.text
    second = client.get("/api/catalog", params=params)
    assert second.status_code == 200
    assert [t["id"] for t in second.json()["items"]] == [f"mu:{i}" for i in range(28, 52)]
    assert client.get("/api/catalog", params=params).json() == second.json()
    for stream in service._pager.streams.values():
        stream.expires = 0
    assert (
        client.get("/api/catalog", params={"cursor": second.json()["next_cursor"]}).status_code
        == 410
    )
