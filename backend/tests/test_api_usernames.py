"""Real SQLite/PostgreSQL migration, reservation and registration race coverage."""

import asyncio
import hashlib
import os
import sqlite3
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier, Event

import pytest
from app import main, storage
from app.domain import CatalogResult
from fastapi.testclient import TestClient
from sqlalchemy import func, select, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine
from sqlalchemy.pool import NullPool

ORIGIN = {"Origin": "http://localhost:5173"}
PASSWORD = "a secure fixture password"


class Catalog:
    async def close(self):
        pass

    async def search(self, *args):
        return CatalogResult()


class Discovery:
    pass


@pytest.fixture(params=["sqlite", "postgres"])
def target(request, tmp_path, monkeypatch):
    if request.param == "sqlite":
        yield f"sqlite+aiosqlite:///{tmp_path}/users.db"
        return
    url = os.getenv("TEST_DATABASE_URL")
    if not url:
        pytest.skip("Set TEST_DATABASE_URL to an isolated PostgreSQL test database")
    from sqlalchemy.engine import make_url

    assert make_url(url).database != "obsessia", (
        "Never run username tests against the live database"
    )
    schema = "username_test_" + uuid.uuid4().hex

    async def schema_sql(command):
        engine = create_async_engine(url, poolclass=NullPool)
        try:
            async with engine.begin() as conn:
                await conn.execute(text(command))
        finally:
            await engine.dispose()

    asyncio.run(schema_sql(f'CREATE SCHEMA "{schema}"'))

    def isolated_engine(url, **kwargs):
        return create_async_engine(
            url,
            poolclass=NullPool,
            connect_args={"server_settings": {"search_path": schema}},
            **kwargs,
        )

    monkeypatch.setattr(storage, "create_async_engine", isolated_engine)
    try:
        yield url
    finally:
        asyncio.run(schema_sql(f'DROP SCHEMA "{schema}" CASCADE'))


def client(url):
    return TestClient(main.create_app(url, Catalog(), Discovery()))


def register(c, name, email="reader@example.test"):
    return c.post(
        "/api/auth/register",
        headers=ORIGIN,
        json={"email": email, "password": PASSWORD, "display_name": name},
    )


def cookie(index):
    return {**ORIGIN, "Cookie": f"obsessia_session=legacy-token-{index}"}


def seed_legacy(url, names):
    """Use only the pre-migration tables; preserve actual passwords, sessions and records."""
    password_hash = main.hasher.hash(PASSWORD)

    async def seed():
        engine, sessions = storage.database(url)
        try:
            async with engine.begin() as conn:
                for table in (
                    storage.Account.__table__,
                    storage.Session.__table__,
                    storage.Record.__table__,
                ):
                    await conn.run_sync(table.create)
            async with sessions() as db:
                for i, name in enumerate(names):
                    db.add(
                        storage.Account(
                            id=f"legacy-{i}",
                            email=f"legacy-{i}@example.test",
                            password=password_hash,
                            display_name=name,
                        )
                    )
                    db.add(
                        storage.Session(
                            token=hashlib.sha256(f"legacy-token-{i}".encode()).hexdigest(),
                            owner=f"legacy-{i}",
                            expires=time.time() + 3600,
                        )
                    )
                    db.add(
                        storage.Record(
                            key=f"legacy-{i}:taste:default",
                            owner=f"legacy-{i}",
                            kind="taste",
                            data={"allow_unknown": False},
                        )
                    )
                await db.commit()
        finally:
            await engine.dispose()

    asyncio.run(seed())
    return password_hash


def inspect(c):
    async def rows():
        async with c.app.state.sessions() as db:
            accounts = [
                (a.id, a.email, a.password, a.display_name)
                for a in (
                    await db.scalars(select(storage.Account).order_by(storage.Account.id))
                ).all()
            ]
            claims = [
                (r.normalized_key, r.account_id)
                for r in (await db.scalars(select(storage.UsernameClaim))).all()
            ]
            migrations = await db.scalar(select(func.count()).select_from(storage.SchemaMigration))
            sessions = await db.scalar(select(func.count()).select_from(storage.Session))
            records = await db.scalar(select(func.count()).select_from(storage.Record))
            return accounts, claims, migrations, sessions, records

    return c.portal.call(rows)


def test_registration_normalization_conflicts_and_generic_login(target):
    with client(target) as c:
        first = register(c, "  Ａlice  ")
        assert first.status_code == 200
        assert first.json()["user"]["display_name"] == "Alice"
        assert first.json()["user"]["needs_username"] is False
        assert (
            register(c, "alice", "other@example.test").json()["detail"]["code"] == "username_taken"
        )
        assert register(c, "different").json()["detail"]["code"] == "email_taken"
        # Email takes precedence when both fields conflict.
        assert register(c, "ALICE").json()["detail"]["code"] == "email_taken"
        assert register(c, "Straße", "street@example.test").status_code == 200
        assert (
            register(c, "STRASSE", "street2@example.test").json()["detail"]["code"]
            == "username_taken"
        )
        assert register(c, "Café", "cafe@example.test").status_code == 200
        assert register(c, "Cafe\u0301", "cafe2@example.test").status_code == 409
        errors = [
            c.post(
                "/api/auth/login",
                headers=ORIGIN,
                json={"email": email, "password": "wrong fixture password"},
            )
            for email in ("reader@example.test", "missing@example.test")
        ]
        assert all(r.status_code == 401 for r in errors)
        assert errors[0].json() == errors[1].json() == {"detail": "Invalid credentials"}
        response = c.post(
            "/api/auth/login",
            headers=ORIGIN,
            json={"email": "reader@example.test", "password": PASSWORD},
        )
        assert response.status_code == 200
        assert response.json()["user"]["needs_username"] is False
        assert c.get("/api/auth/me").json() == response.json()


def test_required_username_and_normalized_bounds(target):
    with client(target) as c:
        assert (
            c.post(
                "/api/auth/register",
                headers=ORIGIN,
                json={"email": "missing@example.test", "password": PASSWORD},
            ).status_code
            == 422
        )
        for i, name in enumerate(
            ["", "   ", "name\x00", "name\u200b", "\u034f", "\u3164", "\ufdfa" * 100, "x" * 101]
        ):
            assert register(c, name, f"bad-{i}@example.test").status_code == 422
        assert register(c, "名" * 100).status_code == 200
        accounts, claims, _, sessions, _ = inspect(c)
        assert len(accounts) == len(claims) == sessions == 1


def test_legacy_migration_preserves_data_and_is_idempotent(target):
    names = [" Alice ", "ＡＬＩＣＥ", "Unique", "", "\u200b", "\ufdfa" * 100]
    password_hash = seed_legacy(target, names)
    for _ in range(2):
        with client(target) as c:
            accounts, claims, migrations, sessions, records = inspect(c)
            assert [a[3] for a in accounts] == names
            assert all(a[2] == password_hash for a in accounts)
            assert dict(claims) == {"alice": None, "unique": "legacy-2"}
            assert migrations == 1
            assert sessions == records == len(names)
            for i in range(len(names)):
                response = c.get("/api/auth/me", headers=cookie(i))
                assert response.status_code == 200
                assert response.json()["user"]["needs_username"] is (i != 2)
                assert c.get("/api/taste", headers=cookie(i)).json()["allow_unknown"] is False
            login = c.post(
                "/api/auth/login",
                headers=ORIGIN,
                json={"email": "legacy-0@example.test", "password": PASSWORD},
            )
            assert login.status_code == 200 and login.json()["user"]["needs_username"] is True
            # Remove only this test-created login session so the next restart checks legacy counts.
            assert c.post("/api/auth/logout", headers=ORIGIN).status_code == 200


def test_reserved_legacy_names_cannot_be_stolen_and_claims_preserve_sessions(target):
    seed_legacy(target, ["Old name", "OLD NAME", ""])
    with client(target) as c:
        assert (
            c.post("/api/auth/username", headers=ORIGIN, json={"display_name": "Free"}).status_code
            == 401
        )
        assert (
            c.post(
                "/api/auth/username",
                headers={"Cookie": cookie(0)["Cookie"]},
                json={"display_name": "Free"},
            ).status_code
            == 403
        )
        assert register(c, "old name").json()["detail"]["code"] == "username_taken"
        denied = c.post("/api/auth/username", headers=cookie(2), json={"display_name": "old name"})
        assert denied.status_code == 409 and denied.json()["detail"]["code"] == "username_taken"
        claimed = c.post(
            "/api/auth/username", headers=cookie(0), json={"display_name": " OLD NAME "}
        )
        assert claimed.status_code == 200
        assert claimed.json()["user"]["needs_username"] is False
        assert claimed.json()["user"]["display_name"] == "OLD NAME"
        assert "set-cookie" not in claimed.headers
        assert c.get("/api/auth/me", headers=cookie(0)).json() == claimed.json()
        # A lost successful response, another tab, or a different proposed name never renames.
        for name in ("OLD NAME", "A completely different name"):
            assert (
                c.post("/api/auth/username", headers=cookie(0), json={"display_name": name}).json()
                == claimed.json()
            )
        assert (
            c.post(
                "/api/auth/username", headers=cookie(1), json={"display_name": "old name"}
            ).status_code
            == 409
        )
        assert c.get("/api/auth/me", headers=cookie(1)).json()["user"]["needs_username"] is True
        assert (
            c.post(
                "/api/auth/username", headers=cookie(1), json={"display_name": "Fresh name"}
            ).status_code
            == 200
        )
        assert (
            c.post(
                "/api/auth/username", headers=cookie(2), json={"display_name": "Valid name"}
            ).status_code
            == 200
        )
        assert inspect(c)[3:] == (3, 3)


@pytest.mark.parametrize("collision", ["email", "username"])
def test_registration_races_are_atomic(target, monkeypatch, collision):
    delegate = main.hasher
    barrier = Barrier(2)

    class RacingHasher:
        def hash(self, value):
            barrier.wait(timeout=10)  # Both requests passed the preliminary conflict queries.
            return delegate.hash(value)

    monkeypatch.setattr(main, "hasher", RacingHasher())
    with client(target) as c, ThreadPoolExecutor(2) as pool:
        args = [
            ("Name A", "one@example.test"),
            (
                "Name A" if collision == "username" else "Name B",
                "one@example.test" if collision == "email" else "two@example.test",
            ),
        ]
        responses = list(pool.map(lambda pair: register(c, *pair), args))
        assert sorted(r.status_code for r in responses) == [200, 409]
        assert (
            next(r for r in responses if r.status_code == 409).json()["detail"]["code"]
            == f"{collision}_taken"
        )
        accounts, claims, _, sessions, _ = inspect(c)
        assert len(accounts) == len(claims) == sessions == 1


@pytest.mark.parametrize("same_account", [False, True])
@pytest.mark.parametrize("reserved", [False, True])
def test_concurrent_claims_first_choice_wins(target, same_account, reserved):
    seed_legacy(target, ["Legacy", "LEGACY"])
    with client(target) as c, ThreadPoolExecutor(2) as pool:
        barrier = Barrier(2)

        def claim(i):
            barrier.wait(timeout=10)
            return c.post(
                "/api/auth/username",
                headers=cookie(0 if same_account else i),
                json={
                    "display_name": "Legacy"
                    if reserved
                    else (f"Choice {i}" if same_account else "Shared choice")
                },
            )

        responses = list(pool.map(claim, range(2)))
        if same_account:
            assert [r.status_code for r in responses] == [200, 200]
            assert responses[0].json() == responses[1].json()
            assert c.get("/api/auth/me", headers=cookie(0)).json() == responses[0].json()
        else:
            assert sorted(r.status_code for r in responses) == [200, 409]
            assert (
                next(r for r in responses if r.status_code == 409).json()["detail"]["code"]
                == "username_taken"
            )
        accounts, claims, _, sessions, records = inspect(c)
        assert len(accounts) == sessions == records == 2
        assert len([owner for _, owner in claims if owner is not None]) == 1


@pytest.mark.parametrize("same_account", [False, True])
def test_sqlite_claim_serializes_before_reading_ownership(tmp_path, monkeypatch, same_account):
    path = tmp_path / "claims.db"
    url = f"sqlite+aiosqlite:///{path}"
    seed_legacy(url, ["Legacy", "LEGACY"])
    ownership_read = Event()
    release_first = Event()
    second_authenticated = Event()
    original_scalar = AsyncSession.scalar
    original_get = AsyncSession.get

    async def paused_scalar(self, statement, *args, **kwargs):
        value = await original_scalar(self, statement, *args, **kwargs)
        if (
            not ownership_read.is_set()
            and getattr(statement, "column_descriptions", [{}])[0].get("entity")
            is storage.UsernameClaim
        ):
            assert value is None
            ownership_read.set()
            assert await asyncio.to_thread(release_first.wait, 10)
        return value

    async def observed_get(self, entity, *args, **kwargs):
        value = await original_get(self, entity, *args, **kwargs)
        if entity is storage.Session and ownership_read.is_set() and not release_first.is_set():
            second_authenticated.set()
        return value

    monkeypatch.setattr(AsyncSession, "scalar", paused_scalar)
    monkeypatch.setattr(AsyncSession, "get", observed_get)
    with client(url) as c, ThreadPoolExecutor(2) as pool:

        def claim(index):
            return c.post(
                "/api/auth/username",
                headers=cookie(index),
                json={"display_name": "Legacy"},
            )

        first = pool.submit(claim, 0)
        try:
            assert ownership_read.wait(10)
            # The first request has only read unowned state, not mutated anything yet.
            # A competing writer must already be excluded here, otherwise it could
            # commit between that read and loading the reserved claim (the CI race).
            probe = sqlite3.connect(path, timeout=0)
            try:
                with pytest.raises(sqlite3.OperationalError, match="locked"):
                    probe.execute("BEGIN IMMEDIATE")
            finally:
                probe.rollback()
                probe.close()
            second = pool.submit(claim, 0 if same_account else 1)
            assert second_authenticated.wait(10)
        finally:
            release_first.set()
        winner, follower = first.result(timeout=10), second.result(timeout=10)
        assert winner.status_code == 200
        if same_account:
            assert follower.status_code == 200
            assert follower.json() == winner.json()
        else:
            assert follower.status_code == 409
            assert follower.json()["detail"]["code"] == "username_taken"
        assert dict(inspect(c)[1]) == {"legacy": "legacy-0"}


def test_registry_database_constraints(target):
    with client(target) as c:
        first = register(c, "First").json()["user"]
        second = register(c, "Second", "second@example.test").json()["user"]

        async def violate():
            async with c.app.state.sessions() as db:
                for key, owner in [("first", second["id"]), ("third", first["id"])]:
                    db.add(storage.UsernameClaim(normalized_key=key, account_id=owner))
                    with pytest.raises(IntegrityError):
                        await db.commit()
                    await db.rollback()

        c.portal.call(violate)
        assert len(inspect(c)[1]) == 2


def test_simultaneous_migration_startup(target):
    seed_legacy(target, ["A", "a", "B"])

    async def migrate_twice():
        engines = [storage.database(target)[0] for _ in range(2)]
        try:
            await asyncio.gather(*(storage.initialize_database(engine) for engine in engines))
        finally:
            for engine in engines:
                await engine.dispose()

    asyncio.run(migrate_twice())
    with client(target) as c:
        assert dict(inspect(c)[1]) == {"a": None, "b": "legacy-2"}
        assert inspect(c)[2] == 1
