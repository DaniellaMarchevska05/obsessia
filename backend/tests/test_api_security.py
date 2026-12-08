import pytest
from app.domain import CatalogResult, DiscoveryResult, Title
from app.main import create_app
from fastapi.testclient import TestClient


class FixtureCatalog:
    def capabilities(self):
        return {"catalog": False, "catalog_status": "fixture_unavailable"}

    async def close(self):
        pass

    async def search(self, *args):
        return CatalogResult(
            items=[
                Title(id="safe", title="Fixture safe", content_rating="safe"),
                Title(id="unknown", title="Fixture unknown"),
                Title(id="adult", title="Fixture adult", content_rating="explicit"),
                Title(id="erotica", title="Fixture erotica", content_rating="erotica"),
            ]
        )

    async def get(self, id):
        return next((t for t in (await self.search()).items if t.id == id), None)


class FixtureDiscovery:
    def capabilities(self):
        return {"vision": False, "web_search": False, "semantic_search": False}

    async def run(self, *args):
        return DiscoveryResult(message="Fixture answer")


def client(tmp_path):
    return TestClient(
        create_app(f"sqlite+aiosqlite:///{tmp_path}/test.db", FixtureCatalog(), FixtureDiscovery())
    )


def register(c, email="a@example.com"):
    return c.post(
        "/api/auth/register",
        json={"email": email, "password": "a secure password", "display_name": email.split("@")[0]},
        headers={"Origin": "http://localhost:5173"},
    )


def test_content_defaults_and_optins(tmp_path):
    with client(tmp_path) as c:
        assert [x["id"] for x in c.get("/api/catalog").json()["items"]] == ["safe", "unknown"]
        assert c.get("/api/catalog/unknown").status_code == 200
        assert c.get("/api/catalog/unknown?allow_unknown=false").status_code == 404
        assert [x["id"] for x in c.get("/api/catalog?allow_unknown=false").json()["items"]] == [
            "safe"
        ]
        for id in ("adult", "erotica"):
            assert c.get(f"/api/catalog/{id}").status_code == 404
            assert c.get(f"/api/catalog/{id}?allow_unknown=true").status_code == 404
            assert c.get(f"/api/catalog/{id}?allow_adult=true").status_code == 200
        recommendations = c.get("/api/recommendations").json()["items"]
        assert {r["title"]["id"] for r in recommendations} == {"safe", "unknown"}


@pytest.mark.parametrize("saved", [{"allow_unknown": False}, {}, {"spoiler_safe": True}])
def test_saved_taste_remains_authoritative_across_restart(tmp_path, saved):
    from app.storage import Record

    with client(tmp_path) as c:
        account = register(c).json()["user"]["id"]
        c.headers["Origin"] = "http://localhost:5173"
        assert c.get("/api/taste").json()["allow_unknown"] is True
        assert c.get("/api/taste").json()["allow_adult"] is False
        assert c.put("/api/library/unknown", json={"status": "reading"}).status_code == 200
        assert c.get("/api/library").json()["items"][0]["title"]["id"] == "unknown"
        if "allow_unknown" in saved:
            assert c.put("/api/taste", json=saved).json()["allow_unknown"] is False
        else:
            # Simulate existing legacy rows that predate allow_unknown, including empty data.
            async def save_legacy():
                async with c.app.state.sessions() as db:
                    await db.merge(
                        Record(
                            key=f"{account}:taste:default", owner=account, kind="taste", data=saved
                        )
                    )
                    await db.commit()

            c.portal.call(save_legacy)
        token = c.cookies.get("obsessia_session")
    with client(tmp_path) as c:
        c.cookies.set("obsessia_session", token)
        assert c.get("/api/taste").json()["allow_unknown"] is False
        assert [x["id"] for x in c.get("/api/catalog").json()["items"]] == ["safe"]
        assert c.get("/api/catalog/unknown").status_code == 404
        assert c.get("/api/library").json()["items"] == []


def test_put_taste_omitted_field_keeps_conservative_model_default(tmp_path):
    from app.domain import TasteProfile

    assert TasteProfile().allow_unknown is False
    with client(tmp_path) as c:
        register(c)
        c.headers["Origin"] = "http://localhost:5173"
        assert c.get("/api/taste").json()["allow_unknown"] is True
        assert c.put("/api/taste", json={}).json()["allow_unknown"] is False
        assert c.get("/api/catalog/unknown").status_code == 404


def test_origin_cookie_logout_and_isolation(tmp_path):
    with client(tmp_path) as c:
        assert (
            c.post(
                "/api/auth/register",
                json={"email": "a@example.com", "password": "a secure password"},
            ).status_code
            == 403
        )
        response = register(c)
        assert response.status_code == 200
        assert "HttpOnly" in response.headers["set-cookie"]
        assert "SameSite=lax" in response.headers["set-cookie"]
        c.headers["Origin"] = "http://localhost:5173"
        assert c.put("/api/library/safe", json={"rating": 11}).status_code == 422
        assert c.put("/api/library/safe", json={"rating": 8}).status_code == 200
        thread = c.post("/api/discover", json={"query": "fixture"}).json()["thread_id"]
        token = c.cookies.get("obsessia_session")
        assert c.post("/api/auth/logout").status_code == 200
        assert c.get("/api/library").status_code == 401
        c.cookies.set("obsessia_session", token)
        assert c.get("/api/auth/me").status_code == 401
        c.cookies.clear()
        assert register(c, "b@example.com").status_code == 200
        assert c.get("/api/library").json() == {"items": []}
        assert (
            c.post("/api/discover", json={"query": "fixture", "thread_id": thread}).status_code
            == 404
        )


def test_persistent_account_and_library(tmp_path):
    with client(tmp_path) as c:
        register(c)
        c.headers["Origin"] = "http://localhost:5173"
        c.put("/api/library/safe", json={"favorite": True, "status": "reading"})
    with client(tmp_path) as c:
        c.headers["Origin"] = "http://localhost:5173"
        assert (
            c.post(
                "/api/auth/login", json={"email": "a@example.com", "password": "a secure password"}
            ).status_code
            == 200
        )
        assert c.get("/api/library").json()["items"][0]["favorite"] is True
        assert c.get("/api/dna").json()["reading_count"] == 1


def test_invalid_upload(tmp_path):
    with client(tmp_path) as c:
        register(c)
        c.headers["Origin"] = "http://localhost:5173"
        assert (
            c.post(
                "/api/identify-image", files={"image": ("x.png", b"not an image", "image/png")}
            ).status_code
            == 422
        )


def test_capabilities_and_suppression(tmp_path):
    with client(tmp_path) as c:
        assert c.get("/api/capabilities").json()["catalog"] is False
        response = c.get("/api/catalog?allow_unknown=false")
        assert any("hidden" in w for w in response.json()["warnings"])
        assert response.headers["referrer-policy"] == "no-referrer"


def test_shared_normalized_content_filter():
    from app.domain import TasteProfile
    from app.main import allowed

    t = Title(
        id="fixture", title="Fixture", content_rating="safe", tropes=["Non-consensual relationship"]
    )
    assert not allowed(t, TasteProfile(disliked_tropes=["non consensual"]))


def test_weighted_history_and_wishlist(tmp_path):
    with client(tmp_path) as c:
        register(c)
        c.headers["Origin"] = "http://localhost:5173"
        c.put("/api/library/safe", json={"status": "wishlist"})
        assert c.get("/api/dna").json()["reading_count"] == 0
        c.put("/api/library/safe", json={"status": "dropped", "rating": 1})
        assert {r["title"]["id"] for r in c.get("/api/recommendations").json()["items"]} == {
            "unknown"
        }


def test_streamed_body_limit(tmp_path):
    with client(tmp_path) as c:

        def chunks():
            for _ in range(7):
                yield b"x" * (1024 * 1024)

        response = c.post(
            "/api/auth/register",
            content=chunks(),
            headers={"Origin": "http://localhost:5173", "Content-Type": "application/json"},
        )
        assert response.status_code == 413


def check_concurrent_collections(c):
    import uuid
    from concurrent.futures import ThreadPoolExecutor

    assert register(c, f"{uuid.uuid4()}@example.com").status_code == 200
    c.headers["Origin"] = "http://localhost:5173"
    c.put("/api/taste", json={"allow_unknown": True})
    collection = c.post("/api/collections", json={"name": "Original"}).json()
    path = "/api/collections/" + collection["id"]
    with ThreadPoolExecutor(3) as pool:
        futures = [pool.submit(c.put, path + "/titles/" + id) for id in ("safe", "unknown")]
        futures.append(pool.submit(c.patch, path, json={"description": "Changed"}))
        assert all(f.result().status_code == 200 for f in futures)
    saved = c.get("/api/collections").json()["items"][0]
    assert set(saved["title_ids"]) == {"safe", "unknown"}
    assert saved["name"] == "Original"
    assert saved["description"] == "Changed"


def test_concurrent_collection_sqlite(tmp_path):
    with client(tmp_path) as c:
        check_concurrent_collections(c)


def test_postgres_persistence_and_concurrency():
    import os

    import pytest

    url = os.getenv("TEST_DATABASE_URL")
    if not url:
        pytest.skip("Set TEST_DATABASE_URL to an isolated PostgreSQL test database")
    with TestClient(create_app(url, FixtureCatalog(), FixtureDiscovery())) as c:
        check_concurrent_collections(c)
        token = c.cookies.get("obsessia_session")
    with TestClient(create_app(url, FixtureCatalog(), FixtureDiscovery())) as c:
        c.cookies.set("obsessia_session", token)
        assert c.get("/api/auth/me").status_code == 200
        assert len(c.get("/api/collections").json()["items"][0]["title_ids"]) == 2
