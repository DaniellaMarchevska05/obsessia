import pytest
from app.domain import CatalogResult, Source, Title
from app.main import create_app
from fastapi.testclient import TestClient
from test_api_security import FixtureDiscovery, register


class EditorialFixture:
    def __init__(self):
        self.calls = []

    async def close(self):
        pass

    async def editorial(self, shelf, *, limit):
        self.calls.append(("editorial", shelf, limit))
        return CatalogResult(
            items=[
                Title(
                    id=rating,
                    title=f"Synthetic {rating}",
                    content_rating=rating,
                    sources=[
                        Source(
                            provider="fixture",
                            id=rating,
                            url="https://example.invalid/title",
                            attribution="Fixture attribution",
                        )
                    ],
                )
                for rating in ("explicit", "erotica", "unknown", "safe", "suggestive")
            ],
            warnings=["Fixture warning"],
            sources=["fixture"],
        )

    async def search(self, *args):
        self.calls.append(("search", *args))
        return CatalogResult()


@pytest.fixture
def shelf_client(tmp_path):
    catalog = EditorialFixture()
    with TestClient(
        create_app(f"sqlite+aiosqlite:///{tmp_path}/shelves.db", catalog, FixtureDiscovery())
    ) as c:
        yield c, catalog


@pytest.mark.parametrize(
    "shelf", ["shoujo", "bl", "historical-romance", "josei-romance", "fantasy-adventure"]
)
def test_editorial_dispatch_filters_before_limit_and_preserves_sources(shelf_client, shelf):
    c, catalog = shelf_client
    response = c.get("/api/catalog", params={"shelf": shelf, "limit": 2})
    assert response.status_code == 200
    data = response.json()
    assert catalog.calls == [("editorial", shelf, 200)]
    assert [t["id"] for t in data["items"]] == ["unknown", "safe"]
    # This injected legacy adapter has no browse seam or resumable state.
    assert data["has_more"] is False and data["next_cursor"] is None
    assert data["sources"] == ["fixture"] and data["warnings"] == ["Fixture warning"]
    assert all(t["sources"][0]["attribution"] == "Fixture attribution" for t in data["items"])


def test_shelf_content_overrides_and_saved_preferences(shelf_client):
    c, _ = shelf_client
    path = "/api/catalog?shelf=bl"
    data = c.get(path + "&allow_unknown=false").json()
    assert [t["id"] for t in data["items"]] == ["safe", "suggestive"]
    assert any("unknown content ratings were hidden" in w for w in data["warnings"])
    assert data["has_more"] is False
    data = c.get(path + "&allow_adult=true&allow_unknown=false").json()
    assert [t["id"] for t in data["items"]] == ["explicit", "erotica", "safe", "suggestive"]
    assert register(c).status_code == 200
    c.headers["Origin"] = "http://localhost:5173"
    assert c.put("/api/taste", json={"allow_unknown": False}).status_code == 200
    assert [t["id"] for t in c.get(path).json()["items"]] == ["safe", "suggestive"]


def test_bl_filter_keeps_eligible_candidates_beyond_first_fifty(shelf_client, monkeypatch):
    c, catalog = shelf_client
    pool = [
        Title(id=f"{rating}-{i}", title=f"Synthetic {rating} {i}", content_rating=rating)
        for rating in ("explicit", "unknown")
        for i in range(50)
    ]

    async def editorial(shelf, *, limit):
        return CatalogResult(items=pool[:limit], has_more=len(pool) > limit)

    monkeypatch.setattr(catalog, "editorial", editorial)
    data = c.get("/api/catalog?shelf=bl&limit=24").json()
    assert [t["id"] for t in data["items"]] == [f"unknown-{i}" for i in range(24)]
    assert data["has_more"] is False and data["next_cursor"] is None
    assert c.get("/api/catalog?shelf=bl&allow_unknown=false").json()["items"] == []


@pytest.mark.parametrize(
    "params",
    [
        {"shelf": "unknown"},
        {"shelf": ""},
        {"shelf": "BL"},
        {"shelf": "bl", "category": "bl"},
        {"shelf": "bl", "category": "manga"},
        {"shelf": "bl", "query": "romance"},
        {"shelf": "bl", "query": " "},
        {"shelf": "bl", "hidden_gems": "true"},
        {"shelf": "bl", "limit": 0},
        {"shelf": "bl", "limit": 101},
    ],
)
def test_invalid_or_conflicting_shelf_requests_do_not_call_provider(shelf_client, params):
    c, catalog = shelf_client
    response = c.get("/api/catalog", params=params)
    assert response.status_code == 422 and response.json()["detail"]
    assert catalog.calls == []


def test_neutral_defaults_and_existing_search_dispatch(shelf_client):
    c, catalog = shelf_client
    assert (
        c.get("/api/catalog?shelf=shoujo&category=all&query=&hidden_gems=false").status_code == 200
    )
    assert (
        c.get("/api/catalog?query=fixture&category=manga&hidden_gems=true&limit=7").status_code
        == 200
    )
    assert catalog.calls == [("editorial", "shoujo", 200), ("search", "fixture", "manga", True, 7)]
