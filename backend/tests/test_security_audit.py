"""Security boundary regressions using isolated fixtures, never live providers."""

import asyncio
import threading
from types import SimpleNamespace

import pytest
from app import main
from app.security import PasswordWork, RequestDeadlineMiddleware
from fastapi.testclient import TestClient
from test_api_security import FixtureCatalog, FixtureDiscovery, client

ORIGIN = {"Origin": "http://localhost:5173"}


@pytest.mark.parametrize("kind", ["password", "email", "json", "body", "query"])
def test_validation_never_echoes_submitted_values(tmp_path, kind):
    secret = "PRIVATE_VALUE_CANARY_" + "x" * 150
    with client(tmp_path) as c:
        if kind == "json":
            response = c.post(
                "/api/auth/login",
                content='{"password":"' + secret + '",',
                headers={**ORIGIN, "Content-Type": "application/json"},
            )
        elif kind == "body":
            response = c.post("/api/auth/login", json=[secret], headers=ORIGIN)
        elif kind == "query":
            response = c.get("/api/catalog", params={"category": secret})
        else:
            body = {"email": "fixture@example.test", "password": "valid fixture password"}
            body[kind] = secret
            response = c.post("/api/auth/login", json=body, headers=ORIGIN)
        assert response.status_code == 422
        assert secret not in response.text
        for error in response.json()["detail"]:
            assert set(error) == {"loc", "msg", "type"}
            assert error["loc"] and error["type"]


def assert_security_headers(response):
    assert response.headers["cache-control"] == "no-store"
    assert response.headers["x-content-type-options"] == "nosniff"
    assert response.headers["referrer-policy"] == "no-referrer"
    assert (
        response.headers["content-security-policy"] == "default-src 'none'; frame-ancestors 'none'"
    )


def test_unexpected_failure_returns_safe_json_and_security_headers(tmp_path):
    class BrokenCatalog(FixtureCatalog):
        async def search(self, *args):
            raise RuntimeError("PRIVATE_EXCEPTION_CANARY")

    app = main.create_app(
        f"sqlite+aiosqlite:///{tmp_path}/failure.db", BrokenCatalog(), FixtureDiscovery()
    )
    with TestClient(app, raise_server_exceptions=False) as c:
        response = c.get("/api/catalog")
        assert response.status_code == 500
        assert_security_headers(response)
        assert response.headers["content-type"] == "application/json"
        assert response.json() == {"detail": "Internal server error"}
        assert "PRIVATE_EXCEPTION_CANARY" not in response.text


def test_early_rejections_have_security_headers(tmp_path):
    with client(tmp_path) as c:
        responses = [
            c.post("/api/auth/login", json={}),
            c.get("/api/catalog", headers={"Content-Length": "invalid"}),
            c.post("/api/auth/login", content=b"", headers={**ORIGIN, "Content-Length": "7000000"}),
            c.post(
                "/api/auth/login",
                content=iter([b"x" * (1024 * 1024)] * 7),
                headers=ORIGIN,
            ),
        ]
        assert [response.status_code for response in responses] == [403, 400, 413, 413]
        for response in responses:
            assert_security_headers(response)


def test_forwarded_headers_do_not_change_rate_limit_identity(tmp_path):
    with client(tmp_path) as c:
        for index in range(20):
            response = c.get(
                "/api/auth/me",
                headers={
                    "X-Forwarded-For": f"192.0.2.{index + 1}",
                    "Forwarded": f"for=192.0.2.{index + 1}",
                    "X-Real-IP": f"192.0.2.{index + 1}",
                },
            )
            assert response.status_code == 401
        response = c.get("/api/auth/me", headers={"X-Forwarded-For": "198.51.100.1"})
        assert response.status_code == 429
        assert response.headers["retry-after"] == "60"
        assert_security_headers(response)


def test_deadline_response_has_security_headers(tmp_path):
    class SlowCatalog(FixtureCatalog):
        async def search(self, *args):
            await asyncio.Event().wait()

    app = main.create_app(
        f"sqlite+aiosqlite:///{tmp_path}/deadline.db", SlowCatalog(), FixtureDiscovery()
    )
    for middleware in app.user_middleware:
        if middleware.cls is RequestDeadlineMiddleware:
            middleware.kwargs["default_seconds"] = 0.05
    with TestClient(app) as c:
        response = c.get("/api/catalog")
        assert response.status_code == 504
        assert_security_headers(response)


@pytest.mark.parametrize("failure", ["initialize", "construct", "discovery", "catalog", None])
async def test_lifespan_cleans_remaining_resources_after_failure(monkeypatch, failure):
    events = []

    async def dispose():
        events.append("dispose")

    async def initialize(engine):
        if failure == "initialize":
            raise RuntimeError("fixture failure")

    class Catalog(FixtureCatalog):
        async def close(self):
            events.append("catalog")
            if failure == "catalog":
                raise RuntimeError("fixture failure")

    class Discovery(FixtureDiscovery):
        async def close(self):
            events.append("discovery")
            if failure == "discovery":
                raise RuntimeError("fixture failure")

    monkeypatch.setattr(main, "database", lambda url: (SimpleNamespace(dispose=dispose), None))
    monkeypatch.setattr(main, "initialize_database", initialize)
    discovery = Discovery()
    if failure == "construct":
        from app.ai import workflow

        def fail_construction(catalog):
            raise RuntimeError("fixture failure")

        monkeypatch.setattr(workflow, "DiscoveryEngine", fail_construction)
        discovery = None
    app = main.create_app(catalog=Catalog(), discovery=discovery)

    async def run_lifespan():
        async with app.router.lifespan_context(app):
            pass

    if failure:
        with pytest.raises(RuntimeError, match="fixture failure"):
            await run_lifespan()
    else:
        await run_lifespan()
    expected = ["discovery", "catalog", "dispose"]
    if failure == "initialize":
        expected = ["dispose"]
    elif failure == "construct":
        expected = ["catalog", "dispose"]
    assert events == expected


async def test_password_workers_remain_bounded_after_request_cancellation():
    work = PasswordWork(concurrency=2)
    loop = asyncio.get_running_loop()
    started = asyncio.Queue()
    release = threading.Event()
    active = maximum = 0
    lock = threading.Lock()

    def native_job(number):
        nonlocal active, maximum
        with lock:
            active += 1
            maximum = max(maximum, active)
        loop.call_soon_threadsafe(started.put_nowait, number)
        try:
            if not release.wait(5):
                raise RuntimeError("test failed to release worker")
            return number
        finally:
            with lock:
                active -= 1

    tasks = [asyncio.create_task(work.run(native_job, n)) for n in range(3)]
    try:
        async with asyncio.timeout(2):
            assert {await started.get(), await started.get()} == {0, 1}
        tasks[0].cancel()
        with pytest.raises(asyncio.CancelledError):
            await tasks[0]
        # Cancelling the HTTP caller must not admit another 64 MiB Argon2 job.
        with pytest.raises(TimeoutError):
            await asyncio.wait_for(started.get(), 0.05)
        release.set()
        assert await tasks[1] == 1
        assert await tasks[2] == 2
        assert maximum == 2
    finally:
        release.set()
        await asyncio.gather(*tasks, return_exceptions=True)
        await work.close()


async def test_password_work_closes_detached_job_and_recovers_after_failure():
    work = PasswordWork(concurrency=1)
    loop = asyncio.get_running_loop()
    started = asyncio.Event()
    release = threading.Event()

    def failing_job():
        loop.call_soon_threadsafe(started.set)
        if not release.wait(5):
            raise RuntimeError("test failed to release worker")
        raise ValueError("fixture password verification failure")

    request = asyncio.create_task(work.run(failing_job))
    try:
        await asyncio.wait_for(started.wait(), 2)
        request.cancel()
        with pytest.raises(asyncio.CancelledError):
            await request
        queued = asyncio.create_task(work.run(lambda: "should not run"))
        await asyncio.sleep(0)
        queued.cancel()
        with pytest.raises(asyncio.CancelledError):
            await queued
        closing = asyncio.create_task(work.close())
        await asyncio.sleep(0)
        assert not closing.done()
    finally:
        release.set()
        await work.close()
    await closing
    assert await work.run(lambda: "available") == "available"
    await work.close()
