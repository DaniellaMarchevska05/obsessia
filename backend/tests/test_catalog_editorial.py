"""Editorial cohort, evidence ordering and bounded MCP retrieval regressions."""

import asyncio
from types import SimpleNamespace

import pytest
from app.catalog.editorial import EDITORIAL_SHELVES, reading_count
from app.catalog.mcp_client import MCPConfig
from app.catalog.service import UNKNOWN_WARNING, CatalogService


def record(sid, genres, count=10, **extra):
    return {
        "series_id": sid,
        "title": f"Editorial fixture {sid}",
        "type": "Manga",
        "genres": [{"genre": g} for g in genres],
        "rank": {"lists": {"reading": count}},
        **extra,
    }


def response(records=(), next_page=None, **extra):
    return SimpleNamespace(
        structuredContent={
            "results": [{"record": r} for r in records],
            "next_page": next_page,
            **extra,
        },
        content=[],
    )


@pytest.fixture
async def catalog():
    service = CatalogService()
    service.mu.config = MCPConfig(command="unused-test-provider")
    service.md.config = MCPConfig()
    yield service
    await service.close()


@pytest.mark.parametrize("shelf", list(EDITORIAL_SHELVES))
async def test_fixed_native_requests_and_locally_verified_cohorts(catalog, monkeypatch, shelf):
    calls = []

    async def call(name, args):
        assert name == "discover_series"
        request = args["request"]
        calls.append(request)
        genres = request["genres"]
        return response(
            [
                record(1, genres, 10),
                record(2, [], 999, categories=[{"category": g} for g in genres]),
                record(3, genres, 998, type="Doujinshi"),
                record(4, genres + ["Doujinshi"], 997),
                record(5, genres + ["Adult"], 9),
                record(6, genres[:-1], 996),
            ]
        )

    monkeypatch.setattr(catalog.mu, "call", call)
    result = await catalog.editorial(shelf)
    assert [t.id for t in result.items] == ["mu:1", "mu:5"]
    assert result.items[0].content_rating == "unknown"
    assert result.items[1].content_rating == "explicit"  # API applies effective policy.
    assert result.sources == ["MangaUpdates"]
    assert all(
        t.sources[0].attribution and t.sources[0].url.startswith("https:") for t in result.items
    )
    assert [r["genres"] for r in calls] == [list(g) for g in EDITORIAL_SHELVES[shelf]]
    assert all(
        r
        == {
            "genres": r["genres"],
            "exclude_genres": ["Doujinshi", "Harem", "Martial Arts", "Shounen"]
            if shelf == "historical-romance"
            else ["Doujinshi"],
            "order_by": "list_reading",
            "per_page": 50,
            "page": 1,
        }
        for r in calls
    )
    assert UNKNOWN_WARNING in result.warnings and "hidden by default" not in UNKNOWN_WARNING


@pytest.mark.parametrize("excluded", ["Harem", "Martial Arts", "Shounen"])
async def test_historical_romance_excludes_incidental_cohorts_but_keeps_action(
    catalog, monkeypatch, excluded
):
    async def call(name, args):
        assert args["request"]["exclude_genres"] == [
            "Doujinshi",
            "Harem",
            "Martial Arts",
            "Shounen",
        ]
        return response(
            [
                record(1, ["Historical", "Romance", "Action"], 10),
                record(2, ["Historical", "Romance", excluded], 100),
                record(3, ["Historical", "Romance"], 90),
                # Even an incomplete alternate snapshot's exclusion must survive.
                record(3, [excluded], 80),
            ]
        )

    monkeypatch.setattr(catalog.mu, "call", call)
    result = await catalog.editorial("historical-romance")
    assert [t.id for t in result.items] == ["mu:1"]
    assert "Action" in result.items[0].genres


async def test_bl_union_merges_comparable_popularity_and_strict_snapshots(catalog, monkeypatch):
    async def call(name, args):
        if args["request"]["genres"] == ["Yaoi"]:
            return response(
                [
                    record(1, ["Yaoi"], 50),
                    record(2, ["Yaoi"], 20),
                    record(4, ["Yaoi"], None),
                    record(5, ["Yaoi"], 1000),
                ]
            )
        return response(
            [
                record(3, ["Shounen Ai"], 80),
                # A stricter snapshot lacking the branch tag must still survive dedup.
                record(1, ["Adult"], 40),
                record(5, ["Doujinshi"], 1000),
                record(6, ["Shounen Ai"], 0),
            ]
        )

    monkeypatch.setattr(catalog.mu, "call", call)
    result = await catalog.editorial("bl", 50)
    assert [t.id for t in result.items] == ["mu:3", "mu:1", "mu:2", "mu:6", "mu:4"]
    assert result.items[1].content_rating == "explicit"
    assert len(result.items[1].sources) == 1
    assert any("counts are unavailable" in w for w in result.warnings)


async def test_intersection_cannot_be_fabricated_by_merging_incomplete_snapshots(
    catalog, monkeypatch
):
    async def call(name, args):
        return response([record(1, ["Historical"]), record(1, ["Romance"])])

    monkeypatch.setattr(catalog.mu, "call", call)
    assert (await catalog.editorial("historical-romance")).items == []


async def test_bl_full_candidates_preserve_eligible_tail_after_cached_small_reads(
    catalog, monkeypatch
):
    from app.ai.ranking import permitted
    from app.domain import TasteProfile

    calls = []

    async def call(name, args):
        request = args["request"]
        calls.append(request)
        assert name == "discover_series"
        assert request["per_page"] == 50 and request["page"] == 1
        if request["genres"] == ["Yaoi"]:
            return response([record(i, ["Yaoi", "Adult"], 1000 - i) for i in range(1, 51)])
        assert request["genres"] == ["Shounen Ai"]
        return response([record(i, ["Shounen Ai"], 1000 - i) for i in range(51, 101)])

    monkeypatch.setattr(catalog.mu, "call", call)
    profile = TasteProfile(allow_unknown=True, allow_adult=False)
    for limit in (7, 50):
        small = await catalog.editorial("bl", limit)
        assert len(small.items) == limit and small.has_more
        assert not any(permitted(t, profile) for t in small.items)
    full = await catalog.editorial("bl", 100)
    assert len(full.items) == 100 and not full.has_more
    assert sum(t.content_rating == "explicit" for t in full.items) == 50
    assert [t.id for t in full.items if permitted(t, profile)] == [
        f"mu:{i}" for i in range(51, 101)
    ]
    # Caller truncation/mutation cannot poison the cached full candidate pool.
    full.items.clear()
    assert len((await catalog.editorial("bl", 1000)).items) == 100
    assert len(calls) == 2  # Exactly one existing 50-record page per branch.


async def test_paginated_bl_passes_entire_pool_to_policy_without_extra_requests(
    catalog, monkeypatch
):
    from app.ai.ranking import permitted
    from app.domain import TasteProfile

    calls = []

    async def call(name, args):
        request = args["request"]
        calls.append(request)
        assert name == "discover_series" and request["per_page"] == 50
        genre = request["genres"][0]
        page = request["page"]
        offset = 0 if genre == "Yaoi" else 100
        ids = range(1, 50) if page == 1 else range(50, 100)
        records = [
            record(
                offset + i,
                [genre, "Adult"] if genre == "Yaoi" or i == 1 else [genre],
                1000 - offset - i,
            )
            for i in ids
        ]
        if page == 1:
            # One locally rejected hit triggers the existing second-page fetch.
            records.append(record(1000 + offset, [], 5000))
        return response(records, next_page=page + 1)

    monkeypatch.setattr(catalog.mu, "call", call)
    profile = TasteProfile(allow_unknown=True, allow_adult=False)
    small = await catalog.editorial("bl", 100)
    assert len(small.items) == 100
    assert not any(permitted(t, profile) for t in small.items)
    full = await catalog.editorial("bl", 200)
    assert len(full.items) == 198 and full.has_more
    assert [t.id for t in full.items if permitted(t, profile)] == [
        f"mu:{i}" for i in range(102, 200)
    ]
    assert [(r["genres"][0], r["page"]) for r in calls] == [
        ("Yaoi", 1),
        ("Yaoi", 2),
        ("Shounen Ai", 1),
        ("Shounen Ai", 2),
    ]


async def test_bounded_empty_pages_and_duplicate_pages(catalog, monkeypatch):
    calls = []

    async def call(name, args):
        r = args["request"]
        calls.append(r)
        records = [] if r["page"] == 1 else [record(1, r["genres"])] * 50
        return response(records, next_page=r["page"] + 1)

    monkeypatch.setattr(catalog.mu, "call", call)
    result = await catalog.editorial("bl", 10000)
    assert len(calls) == 4 and [r["page"] for r in calls] == [1, 2, 1, 2]
    assert len(result.items) == 1 and result.has_more


async def test_successful_pool_coalesces_caches_and_isolates_caller_mutation(catalog, monkeypatch):
    calls = 0

    async def call(name, args):
        nonlocal calls
        calls += 1
        await asyncio.sleep(0)
        return response([record(i, ["Shoujo"], 100 - i) for i in range(1, 51)], next_page=2)

    monkeypatch.setattr(catalog.mu, "call", call)
    results = await asyncio.gather(catalog.editorial("shoujo", 1), catalog.editorial("shoujo", 50))
    assert calls == 1 and [len(r.items) for r in results] == [1, 50]
    results[0].items[0].genres.clear()
    results[1].warnings.clear()
    cached = await catalog.editorial("shoujo", 1000)
    assert len(cached.items) == 50 and cached.items[0].genres == ["Shoujo"]
    assert UNKNOWN_WARNING in cached.warnings and calls == 1
    assert (await catalog.editorial("shoujo", 0)).items[0].id == "mu:1"
    expires, pool = catalog._editorial_cache["shoujo"]
    catalog._editorial_cache["shoujo"] = (0, pool)
    await catalog.editorial("shoujo")
    assert calls == 2 and expires > 0


async def test_provider_failure_preserves_other_branch_and_does_not_cache_failure(
    catalog, monkeypatch
):
    calls = 0

    async def call(name, args):
        nonlocal calls
        calls += 1
        if args["request"]["genres"] == ["Yaoi"]:
            raise RuntimeError("private upstream failure body")
        return response([record(1, ["Shounen Ai"])])

    monkeypatch.setattr(catalog.mu, "call", call)
    result = await catalog.editorial("bl")
    assert result.items[0].id == "mu:1" and result.has_more
    assert "incomplete" in " ".join(result.warnings)
    assert "private" not in str(result)
    await catalog.editorial("bl")
    assert calls == 4


@pytest.mark.parametrize("next_page", [100, True, "2"])
async def test_untrusted_pagination_never_expands_request_budget(catalog, monkeypatch, next_page):
    calls = []

    async def call(name, args):
        calls.append(args)
        return response([record(1, ["Shoujo"])], next_page=next_page)

    monkeypatch.setattr(catalog.mu, "call", call)
    assert len((await catalog.editorial("shoujo")).items) == 1
    assert len(calls) == 1


async def test_invalid_shelf_and_missing_mu_never_relabel_other_provider(catalog):
    with pytest.raises(ValueError, match="Unsupported editorial shelf"):
        await catalog.editorial("recent")
    catalog.mu.config = MCPConfig()
    catalog.md.config = MCPConfig(command="unused")
    result = await catalog.editorial("shoujo")
    assert not result.items and not result.sources and result.warnings


@pytest.mark.parametrize("value", [None, -1, True, 1.5, "100", float("nan")])
def test_missing_or_malformed_popularity_is_not_a_measured_zero(value):
    assert reading_count({"rank": {"lists": {"reading": value}}}) is None
    assert reading_count({"rank": None}) is None
    assert reading_count({"rank": {"lists": []}}) is None
    assert reading_count({"rank": {"lists": {"reading": 0}}}) == 0
