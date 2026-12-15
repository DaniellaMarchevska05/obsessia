import asyncio
import time
from concurrent.futures import ThreadPoolExecutor

import pytest
from app.domain import DiscoveryResult
from app.main import create_app
from app.security import BodyLimitMiddleware, RequestDeadlineMiddleware
from app.storage import Record
from fastapi.testclient import TestClient
from sqlalchemy import select
from test_api_security import FixtureCatalog, FixtureDiscovery, register


def make_client(tmp_path, discovery=None):
    app = create_app(
        f"sqlite+aiosqlite:///{tmp_path}/regress.db",
        FixtureCatalog(),
        discovery or FixtureDiscovery(),
    )
    return app, TestClient(app)


def test_recommendations_retrieve_bounded_preference_pools_then_enforce_dislikes(tmp_path):
    from app.domain import CatalogResult, Title

    class PreferenceCatalog(FixtureCatalog):
        calls = []

        async def search(self, *args):
            return CatalogResult(
                items=[
                    Title(
                        id="conflict",
                        title="Fixture conflict",
                        genres=["Fantasy"],
                        content_rating="unknown",
                    )
                ]
            )

        async def retrieve(self, query, category, hidden_gems, limit, filters):
            self.calls.append((category, hidden_gems, limit, filters))
            genre = filters["genres"][0]
            return CatalogResult(
                items=[
                    Title(id="conflict", title="Fixture conflict", content_rating="explicit"),
                    Title(
                        id=genre, title=f"Fixture {genre}", genres=[genre], content_rating="safe"
                    ),
                    Title(
                        id="excluded",
                        title="Fixture excluded",
                        genres=[genre],
                        tropes=["Cheating"],
                        content_rating="safe",
                    ),
                ]
            )

    catalog = PreferenceCatalog()
    app = create_app(f"sqlite+aiosqlite:///{tmp_path}/pools.db", catalog, FixtureDiscovery())
    with TestClient(app) as c:
        register(c)
        c.headers["Origin"] = "http://localhost:5173"
        c.put(
            "/api/taste",
            json={
                "preferred_genres": ["Fantasy", "Romance", "Comedy"],
                "disliked_tropes": ["Cheating"],
                "allow_unknown": True,
            },
        )
        result = c.get("/api/recommendations?category=manhwa&hidden_gems=true").json()
        ids = [r["title"]["id"] for r in result["items"]]
        assert set(ids[:2]) == {"Fantasy", "Romance"}
        assert "excluded" not in ids
        assert "conflict" not in ids
        assert catalog.calls == [
            ("manhwa", True, 25, {"genres": ["Fantasy"]}),
            ("manhwa", True, 25, {"genres": ["Romance"]}),
        ]


def test_saved_snapshots_obey_tightened_content_controls(tmp_path):
    app, client = make_client(tmp_path)
    with client as c:
        register(c)
        c.headers["Origin"] = "http://localhost:5173"
        c.put("/api/taste", json={"allow_adult": True, "allow_unknown": True})
        collection = c.post("/api/collections", json={"name": "Private shelf"}).json()
        path = f"/api/collections/{collection['id']}"
        for id in ("adult", "unknown"):
            assert c.put(f"/api/library/{id}", json={"status": "reading"}).status_code == 200
            assert c.put(path + f"/titles/{id}").status_code == 200
        c.put("/api/taste", json={})
        assert c.get("/api/library").json()["items"] == []
        assert c.get("/api/collections").json()["items"][0]["titles"] == []
        assert c.patch(path, json={"name": "Renamed"}).json()["titles"] == []
        assert c.delete(path + "/titles/safe").json()["titles"] == []
        assert c.get("/api/dna").json()["reading_count"] == 0
        c.put("/api/taste", json={"allow_adult": True, "allow_unknown": True})
        assert len(c.get("/api/library").json()["items"]) == 2


def test_atomic_first_writes_and_serial_thread_turns(tmp_path):
    class SlowDiscovery(FixtureDiscovery):
        histories = []

        async def run(self, query, profile, mode, id, history):
            self.histories.append([h["content"] for h in history if h.get("role") == "user"])
            await asyncio.sleep(0.03)
            return DiscoveryResult(message=f"answer {query}")

    discovery = SlowDiscovery()
    app, client = make_client(tmp_path, discovery)
    with client as c:
        register(c)
        c.headers["Origin"] = "http://localhost:5173"
        with ThreadPoolExecutor(4) as pool:
            responses = list(
                pool.map(lambda n: c.put("/api/library/safe", json={"progress": n}), range(4))
            )
        assert all(r.status_code == 200 for r in responses)
        id = c.post("/api/discover", json={"query": "start"}).json()["thread_id"]
        with ThreadPoolExecutor(2) as pool:
            responses = list(
                pool.map(
                    lambda q: c.post("/api/discover", json={"query": q, "thread_id": id}),
                    ["turn A", "turn B"],
                )
            )
        assert all(r.status_code == 200 for r in responses)
        assert len(discovery.histories[-1]) == 2

        async def saved():
            async with app.state.sessions() as db:
                row = await db.scalar(select(Record).where(Record.kind == "thread"))
                return row.data

        history = c.portal.call(saved)["history"]
        assert {r["content"] for r in history if r["role"] == "user"} == {
            "start",
            "turn A",
            "turn B",
        }


def test_deadline_cancels_engine_without_late_persistence(tmp_path):
    class SlowDiscovery(FixtureDiscovery):
        entered = False
        finished = False
        cancelled = False

        async def run(self, *args):
            self.entered = True
            try:
                # Stay pending until cancellation; elapsed time must not let this
                # fixture finish on a busy CI runner.
                await asyncio.Event().wait()
                self.finished = True
                return DiscoveryResult(message="late")
            except asyncio.CancelledError:
                self.cancelled = True
                raise

    discovery = SlowDiscovery()
    app, client = make_client(tmp_path, discovery)
    for m in app.user_middleware:
        if m.cls is RequestDeadlineMiddleware:
            # Include authentication/database setup in the request budget without
            # letting it consume the entire deadline before the engine starts.
            m.kwargs["discovery_seconds"] = 1
    with client as c:
        register(c)
        c.headers["Origin"] = "http://localhost:5173"
        start = time.monotonic()
        assert c.post("/api/discover", json={"query": "slow"}).status_code == 504
        assert time.monotonic() - start < 3
        assert discovery.entered and discovery.cancelled and not discovery.finished

        async def threads():
            async with app.state.sessions() as db:
                return list(await db.scalars(select(Record).where(Record.kind == "thread")))

        assert c.portal.call(threads) == []


@pytest.mark.asyncio
async def test_fragmented_body_is_coalesced_once():
    count = 0
    replies = []

    async def receive():
        nonlocal count
        count += 1
        return {"type": "http.request", "body": b"x", "more_body": count < 10000}

    async def downstream(scope, receive, send):
        replies.append(await receive())

    await BodyLimitMiddleware(downstream)({"type": "http"}, receive, None)
    assert replies == [{"type": "http.request", "body": b"x" * 10000, "more_body": False}]
