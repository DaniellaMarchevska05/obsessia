import asyncio
import hashlib
import io
import os
import secrets
import time
import uuid
from collections import Counter, defaultdict, deque
from contextlib import AsyncExitStack, asynccontextmanager
from typing import Annotated, Literal

from app.domain import TasteProfile, Title
from app.storage import (
    Account,
    Record,
    Session,
    UsernameClaim,
    database,
    initialize_database,
    username_display,
    username_key,
)
from argon2 import PasswordHasher
from argon2.exceptions import VerificationError
from fastapi import FastAPI, File, Form, HTTPException, Query, Request, Response, UploadFile
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from PIL import Image, UnidentifiedImageError
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import delete, select, text, update
from sqlalchemy.exc import IntegrityError

hasher = PasswordHasher()
DUMMY_HASH = hasher.hash("dummy authentication timing password")


class Credentials(BaseModel):
    email: str = Field(max_length=254)
    password: str = Field(min_length=10, max_length=128)
    display_name: str = Field(default="", max_length=100)

    @field_validator("email")
    @classmethod
    def email_valid(cls, value):
        value = value.strip().lower()
        if (
            value.count("@") != 1
            or "." not in value.split("@")[1]
            or any(c.isspace() for c in value)
        ):
            raise ValueError("Invalid email")
        return value


class UsernameInput(BaseModel):
    display_name: str = Field(min_length=1, max_length=100)

    @field_validator("display_name")
    @classmethod
    def valid_username(cls, value):
        return username_display(value)


def account_conflict(code):
    messages = {
        "email_taken": "This email address is already registered. Sign in or use a different email.",
        "username_taken": "This username is already taken. Choose a different username.",
    }
    return HTTPException(409, {"code": code, "message": messages[code]})


class LibraryInput(BaseModel):
    status: Literal["reading", "completed", "on_hold", "dropped", "wishlist"] = "wishlist"
    progress: int = Field(default=0, ge=0, le=1000000)
    rating: int | None = Field(default=None, ge=1, le=10)
    favorite: bool = False


class CollectionInput(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    description: str = Field(default="", max_length=2000)
    color: str = Field(default="#75364b", pattern=r"^#[0-9a-fA-F]{6}$")


class CollectionPatch(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=100)
    description: str | None = Field(default=None, max_length=2000)
    color: str | None = Field(default=None, pattern=r"^#[0-9a-fA-F]{6}$")


class FeedbackInput(BaseModel):
    title_id: str = Field(min_length=1, max_length=200)
    signal: Literal["like", "dislike", "not_interested"]


class DiscoverInput(BaseModel):
    query: str = Field(min_length=1, max_length=4000)
    mode: Literal["conversation", "title_finder"] = "conversation"
    thread_id: str | None = Field(default=None, max_length=100)


Category = Literal["all", "bl", "manga", "manhwa", "manhua"]
Shelf = Literal["shoujo", "bl", "historical-romance", "josei-romance", "fantasy-adventure"]


def allowed(title, profile, feedback=None):
    from app.ai.ranking import permitted

    return permitted(title, profile, feedback)


def history_weight(data):
    if data["status"] == "wishlist":
        return 0.0
    if data["status"] == "dropped":
        return -1.0
    rating = data.get("rating")
    return (rating - 5.5) / 4.5 if rating is not None else (1.0 if data["favorite"] else 0.25)


def history_tags(rows):
    genres, tropes = Counter(), Counter()
    for row in rows:
        weight = history_weight(row.data)
        for tag in set(row.data["title"]["genres"]):
            genres[tag] += weight
        for tag in set(row.data["title"]["tropes"]):
            tropes[tag] += weight
    return genres, tropes


def suppression_warning(result, profile):
    if not profile.allow_unknown and any(t.content_rating == "unknown" for t in result.items):
        result.warnings.append(
            "Titles with unknown content ratings were hidden. Explicitly enable Allow unknown content ratings to include them; BL is independent of adult controls."
        )


def create_app(database_url=None, catalog=None, discovery=None):
    engine, sessions = database(database_url)
    origins = [
        s.strip()
        for s in os.getenv("ALLOWED_ORIGINS", "http://localhost:5173").split(",")
        if s.strip()
    ]
    secure = os.getenv("COOKIE_SECURE", "false").lower() == "true"
    from app.security import SECURITY_HEADERS, PasswordWork

    password_work = PasswordWork()

    @asynccontextmanager
    async def lifespan(app):
        async with AsyncExitStack() as cleanup:
            cleanup.push_async_callback(engine.dispose)
            await initialize_database(engine)
            if catalog is None:
                from app.catalog.service import CatalogService

                app.state.catalog = CatalogService()
            else:
                app.state.catalog = catalog
            cleanup.push_async_callback(app.state.catalog.close)
            if discovery is None:
                from app.ai.workflow import DiscoveryEngine

                app.state.discovery = DiscoveryEngine(app.state.catalog)
            else:
                app.state.discovery = discovery
            if hasattr(app.state.discovery, "close"):
                cleanup.push_async_callback(app.state.discovery.close)
            cleanup.push_async_callback(password_work.close)
            yield

    app = FastAPI(lifespan=lifespan)

    @app.exception_handler(Exception)
    async def unexpected_failure(request, exc):
        # Starlette's outer error middleware bypasses application middleware.
        # Apply the same policy here without reflecting exception diagnostics.
        return JSONResponse(
            {"detail": "Internal server error"}, status_code=500, headers=SECURITY_HEADERS
        )

    @app.exception_handler(RequestValidationError)
    async def invalid_request(request, exc):
        # FastAPI's default includes rejected input (including passwords) and
        # validator context. Keep field locations and error types without values.
        errors = [
            {
                "type": error["type"],
                "loc": error["loc"],
                "msg": "Invalid request value",
            }
            for error in exc.errors()
        ]
        return JSONResponse({"detail": errors}, status_code=422)

    app.state.sessions = sessions
    # Fixed stripes bound memory while serializing updates to a conversation.
    thread_locks = [asyncio.Lock() for _ in range(128)]
    app.add_middleware(
        CORSMiddleware,
        allow_origins=origins,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
        allow_headers=["Content-Type"],
    )
    from app.security import BodyLimitMiddleware

    app.add_middleware(BodyLimitMiddleware)
    buckets = defaultdict(deque)

    @app.middleware("http")
    async def guards(request, call_next):
        if request.method not in ("GET", "HEAD", "OPTIONS"):
            if request.headers.get("origin") not in origins:
                return JSONResponse({"detail": "Trusted Origin required"}, status_code=403)
        try:
            content_length = int(request.headers.get("content-length", "0") or 0)
        except ValueError:
            return JSONResponse({"detail": "Invalid Content-Length"}, status_code=400)
        if content_length > 6 * 1024 * 1024:
            return JSONResponse({"detail": "Request too large"}, status_code=413)
        key = (
            request.client.host if request.client else "local",
            "auth" if "/auth/" in request.url.path else "api",
        )
        now = time.monotonic()
        if len(buckets) > 10000:
            for k in list(buckets):
                if not buckets[k] or buckets[k][-1] < now - 60:
                    del buckets[k]
        q = buckets[key]
        while q and q[0] < now - 60:
            q.popleft()
        if len(q) >= (20 if key[1] == "auth" else 120):
            return JSONResponse(
                {"detail": "Rate limit exceeded"}, status_code=429, headers={"Retry-After": "60"}
            )
        q.append(now)
        return await call_next(request)

    async def user(request, required=True):
        token = request.cookies.get("obsessia_session", "")
        async with sessions() as db:
            session = (
                await db.get(Session, hashlib.sha256(token.encode()).hexdigest()) if token else None
            )
            account = (
                await db.get(Account, session.owner)
                if session and session.expires > time.time()
                else None
            )
        if required and not account:
            raise HTTPException(401, "Authentication required")
        return account

    async def public(account):
        async with sessions() as db:
            owned = await db.scalar(
                select(UsernameClaim.normalized_key).where(UsernameClaim.account_id == account.id)
            )
        return {
            "id": account.id,
            "email": account.email,
            "display_name": account.display_name,
            "needs_username": owned is None,
        }

    async def records(owner, kind):
        async with sessions() as db:
            return list(
                (
                    await db.scalars(
                        select(Record).where(Record.owner == owner, Record.kind == kind)
                    )
                ).all()
            )

    async def get(owner, kind, id="default"):
        async with sessions() as db:
            row = await db.get(Record, f"{owner}:{kind}:{id}")
            return row.data if row else None

    async def put(owner, kind, id, data):
        from sqlalchemy.dialects.postgresql import insert as pg_insert
        from sqlalchemy.dialects.sqlite import insert as sqlite_insert

        insert = pg_insert if engine.dialect.name == "postgresql" else sqlite_insert
        async with sessions() as db:
            statement = insert(Record).values(
                key=f"{owner}:{kind}:{id}", owner=owner, kind=kind, data=data
            )
            await db.execute(
                statement.on_conflict_do_update(
                    index_elements=[Record.key], set_={"data": statement.excluded.data}
                )
            )
            await db.commit()
        return data

    async def remove(owner, kind, id):
        async with sessions() as db:
            await db.execute(delete(Record).where(Record.key == f"{owner}:{kind}:{id}"))
            await db.commit()
        return {"ok": True}

    async def history_feedback(owner):
        result = {}
        for row in await records(owner, "library"):
            d = row.data
            result[d["title"]["id"]] = (
                "dislike"
                if history_weight(d) < 0
                else ("favorite" if d["favorite"] else d["status"])
            )
        result.update(
            {r.data["title_id"]: r.data["signal"] for r in await records(owner, "feedback")}
        )
        return result

    async def edit_collection(owner, id, mutate):
        # SQLite needs a write reservation before reading; PostgreSQL locks this row.
        from sqlalchemy import text

        async with sessions() as db:
            if engine.dialect.name == "sqlite":
                await db.execute(text("BEGIN IMMEDIATE"))
            row = await db.scalar(
                select(Record).where(Record.key == f"{owner}:collection:{id}").with_for_update()
            )
            if row is None:
                raise HTTPException(404, "Collection not found")
            data = dict(row.data)
            mutate(data)
            row.data = data
            await db.commit()
            return data

    async def profile(request, allow_unknown=None, allow_adult=None, inferred=False):
        account = await user(request, False)
        saved = await get(account.id, "taste") if account else None
        # First-time browsing includes unrated catalog entries; known adult content stays off.
        # Any saved record (even {}) uses conservative model defaults for absent fields.
        p = (
            TasteProfile(allow_unknown=True)
            if saved is None
            else TasteProfile.model_validate(saved)
        )
        if inferred and account:
            history = await records(account.id, "library")
            genres, tropes = history_tags(history)
            p.preferred_genres = list(
                dict.fromkeys(p.preferred_genres + [t for t, w in genres.most_common() if w > 0])
            )[:50]
            p.preferred_tropes = list(
                dict.fromkeys(p.preferred_tropes + [t for t, w in tropes.most_common() if w > 0])
            )[:50]
            p.disliked_tropes = list(
                dict.fromkeys(
                    p.disliked_tropes
                    + [t for t, w in tropes.items() if w < 0 and t not in p.preferred_tropes]
                )
            )[:50]
        if allow_unknown is not None:
            p.allow_unknown = allow_unknown
        if allow_adult is not None:
            p.allow_adult = allow_adult
        return p

    def visible_collection(data, p):
        result = dict(data)
        result["titles"] = [t for t in result["titles"] if allowed(Title.model_validate(t), p)]
        result["title_ids"] = [t["id"] for t in result["titles"]]
        return result

    async def title(id, p):
        t = await app.state.catalog.get(id)
        if not t or not allowed(t, p):
            raise HTTPException(404, "Title unavailable under current content preferences")
        return t

    @app.get("/api/health")
    async def health():
        async with engine.connect() as conn:
            from sqlalchemy import text

            await conn.execute(text("SELECT 1"))
        return {"status": "ok", "database": "ready"}

    @app.post("/api/auth/{action}")
    async def auth(action: Literal["register", "login"], body: Credentials, response: Response):
        if action == "register":
            try:
                name = username_display(body.display_name)
            except ValueError as exc:
                raise HTTPException(422, str(exc)) from None
            key = username_key(name)
        async with sessions() as db:
            account = await db.scalar(select(Account).where(Account.email == body.email))
            if action == "register":
                if account:
                    raise account_conflict("email_taken")
                if await db.get(UsernameClaim, key):
                    raise account_conflict("username_taken")
                account = Account(
                    id=str(uuid.uuid4()),
                    email=body.email,
                    password=await password_work.run(hasher.hash, body.password),
                    display_name=name,
                )
                db.add(account)
                try:
                    await db.flush()
                    db.add(UsernameClaim(normalized_key=key, account_id=account.id))
                    await db.flush()
                except IntegrityError:
                    await db.rollback()
                    if await db.scalar(select(Account.id).where(Account.email == body.email)):
                        raise account_conflict("email_taken") from None
                    if await db.get(UsernameClaim, key):
                        raise account_conflict("username_taken") from None
                    raise
            else:
                try:
                    await password_work.run(
                        hasher.verify, account.password if account else DUMMY_HASH, body.password
                    )
                except VerificationError:
                    raise HTTPException(401, "Invalid credentials") from None
                if not account:
                    raise HTTPException(401, "Invalid credentials") from None
            token = secrets.token_urlsafe(32)
            db.add(
                Session(
                    token=hashlib.sha256(token.encode()).hexdigest(),
                    owner=account.id,
                    expires=time.time() + 604800,
                )
            )
            await db.commit()
        response.set_cookie(
            "obsessia_session",
            token,
            httponly=True,
            secure=secure,
            samesite="lax",
            max_age=604800,
            path="/",
        )
        return {"user": await public(account)}

    @app.get("/api/auth/me")
    async def me(request: Request):
        return {"user": await public(await user(request))}

    @app.post("/api/auth/username")
    async def claim_username(body: UsernameInput, request: Request):
        authenticated = await user(request)
        account_id = authenticated.id
        key = username_key(body.display_name)
        async with sessions() as db:
            if engine.dialect.name == "sqlite":
                # SQLite ignores FOR UPDATE. Lock before either ownership read so
                # a concurrent claim cannot commit between the check and CAS.
                await db.execute(text("BEGIN IMMEDIATE"))
            account = await db.scalar(
                select(Account).where(Account.id == account_id).with_for_update()
            )
            if account is None:
                raise HTTPException(401, "Authentication required")
            if (
                await db.scalar(
                    select(UsernameClaim.normalized_key).where(
                        UsernameClaim.account_id == account_id
                    )
                )
                is not None
            ):
                return {"user": await public(account)}
            claim = await db.get(UsernameClaim, key)
            try:
                if claim:
                    if claim.account_id is not None or key != username_key(account.display_name):
                        raise account_conflict("username_taken")
                    claimed = await db.execute(
                        update(UsernameClaim)
                        .where(
                            UsernameClaim.normalized_key == key,
                            UsernameClaim.account_id.is_(None),
                        )
                        .values(account_id=account_id)
                    )
                    if claimed.rowcount != 1:
                        if (
                            await db.scalar(
                                select(UsernameClaim.normalized_key).where(
                                    UsernameClaim.account_id == account_id
                                )
                            )
                            is not None
                        ):
                            await db.refresh(account)
                            return {"user": await public(account)}
                        raise account_conflict("username_taken")
                else:
                    db.add(UsernameClaim(normalized_key=key, account_id=account_id))
                await db.flush()
                account.display_name = body.display_name
                await db.commit()
            except IntegrityError:
                await db.rollback()
                if (
                    await db.scalar(
                        select(UsernameClaim.normalized_key).where(
                            UsernameClaim.account_id == account_id
                        )
                    )
                    is not None
                ):
                    account = await db.get(Account, account_id, populate_existing=True)
                    return {"user": await public(account)}
                if await db.get(UsernameClaim, key):
                    raise account_conflict("username_taken") from None
                raise
        return {"user": await public(account)}

    # Registered before the dynamic auth route is resolved via explicit route ordering below.
    @app.post("/api/auth/logout")
    async def logout(request: Request, response: Response):
        token = request.cookies.get("obsessia_session", "")
        async with sessions() as db:
            await db.execute(
                delete(Session).where(Session.token == hashlib.sha256(token.encode()).hexdigest())
            )
            await db.commit()
        response.delete_cookie("obsessia_session", path="/")
        return {"ok": True}

    @app.get("/api/catalog")
    async def catalog_route(
        request: Request,
        query: str = Query("", max_length=500),
        category: Category = "all",
        hidden_gems: bool = False,
        limit: int = Query(24, ge=1, le=100),
        shelf: Shelf | None = None,
        cursor: str | None = Query(None, min_length=1, max_length=128),
        allow_unknown: bool | None = None,
        allow_adult: bool | None = None,
    ):
        if shelf is not None and (query != "" or category != "all" or hidden_gems):
            raise HTTPException(
                422, "shelf cannot be combined with query, category, or hidden_gems"
            )
        p = await profile(request, allow_unknown, allow_adult)
        browse = getattr(app.state.catalog, "browse", None)
        if callable(browse):
            from app.catalog.mcp_client import ProviderUnavailable
            from app.catalog.pagination import CatalogCursorError

            account = await user(request, False)
            principal = (
                account.id
                + ":"
                + hashlib.sha256(request.cookies.get("obsessia_session", "").encode()).hexdigest()
                if account
                else "anonymous"
            )
            try:
                result = await browse(
                    query=query,
                    category=category,
                    hidden_gems=hidden_gems,
                    limit=limit,
                    shelf=shelf,
                    cursor=cursor,
                    profile=p,
                    principal=principal,
                )
            except CatalogCursorError as exc:
                raise HTTPException(exc.status_code, str(exc)) from exc
            except ProviderUnavailable as exc:
                raise HTTPException(
                    503, "The catalog could not load this page. Please retry."
                ) from exc
        else:
            # Explicit compatibility for injected legacy adapters, never false
            # continuation from the production provider's bounded AI seam.
            if cursor is not None:
                raise HTTPException(
                    410, "This catalog does not support continuation. Restart the search."
                )
            result = (
                await app.state.catalog.editorial(shelf, limit=200)
                if shelf is not None
                else await app.state.catalog.search(query, category, hidden_gems, limit)
            )
            result.has_more = False
            result.next_cursor = None
        suppression_warning(result, p)
        result.items = [t for t in result.items if allowed(t, p)][:limit]
        return result

    @app.get("/api/catalog/{id}")
    async def detail(
        id: str,
        request: Request,
        allow_unknown: bool | None = None,
        allow_adult: bool | None = None,
    ):
        return await title(id, await profile(request, allow_unknown, allow_adult))

    @app.get("/api/library")
    async def library(request: Request):
        a = await user(request)
        p = await profile(request)
        return {
            "items": [
                r.data
                for r in await records(a.id, "library")
                if allowed(Title.model_validate(r.data["title"]), p)
            ]
        }

    @app.put("/api/library/{id}")
    async def library_put(id: str, body: LibraryInput, request: Request):
        a = await user(request)
        t = await title(id, await profile(request))
        from datetime import datetime, timezone

        return await put(
            a.id,
            "library",
            id,
            dict(
                body.model_dump(),
                title=t.model_dump(),
                updated_at=datetime.now(timezone.utc).isoformat(),
            ),
        )

    @app.delete("/api/library/{id}")
    async def library_delete(id: str, request: Request):
        return await remove((await user(request)).id, "library", id)

    @app.get("/api/taste")
    async def taste(request: Request):
        await user(request)
        return await profile(request)

    @app.put("/api/taste")
    async def taste_put(body: TasteProfile, request: Request):
        if any(len(s) > 200 for v in body.model_dump().values() if isinstance(v, list) for s in v):
            raise HTTPException(422, "Preference too long")
        return await put((await user(request)).id, "taste", "default", body.model_dump())

    @app.get("/api/collections")
    async def collections(request: Request):
        p = await profile(request)
        items = []
        for row in await records((await user(request)).id, "collection"):
            items.append(visible_collection(row.data, p))
        return {"items": items}

    @app.post("/api/collections")
    async def collection_create(body: CollectionInput, request: Request):
        id = str(uuid.uuid4())
        return await put(
            (await user(request)).id,
            "collection",
            id,
            dict(body.model_dump(), id=id, title_ids=[], titles=[]),
        )

    @app.patch("/api/collections/{id}")
    async def collection_patch(id: str, body: CollectionPatch, request: Request):
        a = await user(request)
        data = await edit_collection(
            a.id,
            id,
            lambda data: data.update(body.model_dump(exclude_unset=True, exclude_none=True)),
        )
        return visible_collection(data, await profile(request))

    @app.delete("/api/collections/{id}")
    async def collection_delete(id: str, request: Request):
        return await remove((await user(request)).id, "collection", id)

    @app.api_route("/api/collections/{id}/titles/{title_id}", methods=["PUT", "DELETE"])
    async def collection_title(id: str, title_id: str, request: Request):
        a = await user(request)
        snapshot = (
            (await title(title_id, await profile(request))).model_dump()
            if request.method == "PUT"
            else None
        )

        def mutate(data):
            data["titles"] = [t for t in data["titles"] if t["id"] != title_id]
            if snapshot:
                data["titles"].append(snapshot)
            data["title_ids"] = [t["id"] for t in data["titles"]]

        data = await edit_collection(a.id, id, mutate)
        return visible_collection(data, await profile(request))

    @app.post("/api/feedback")
    async def feedback(body: FeedbackInput, request: Request):
        a = await user(request)
        await title(body.title_id, await profile(request))
        await put(a.id, "feedback", body.title_id, body.model_dump())
        return {"ok": True}

    @app.get("/api/recommendations")
    async def recommendations(
        request: Request,
        category: Category = "all",
        hidden_gems: bool = False,
        limit: int = Query(24, ge=1, le=100),
        allow_unknown: bool | None = None,
        allow_adult: bool | None = None,
    ):
        from app.ai.ranking import rank_titles

        a = await user(request, False)
        p = await profile(request, allow_unknown, allow_adult, inferred=True)
        feedback = await history_feedback(a.id) if a else {}
        # Mix a broad pool with up to two independently retrieved preference
        # pools. Filtering by all liked genres at once would require their
        # intersection and lose niche matches. Provider queues bound concurrency.
        searches = [app.state.catalog.search("", category, hidden_gems, 50)]
        if hasattr(app.state.catalog, "retrieve"):
            for genre in list(dict.fromkeys(p.preferred_genres))[:2]:
                searches.append(
                    app.state.catalog.retrieve(
                        "", category, hidden_gems, 25, filters={"genres": [genre]}
                    )
                )
        pools = await asyncio.gather(*searches)
        result = pools[0]
        for pool in pools[1:]:
            result.items.extend(pool.items)
            result.warnings.extend(pool.warnings)
        result.warnings = list(dict.fromkeys(result.warnings))
        suppression_warning(result, p)
        return {
            # Deduplicate before filtering so a stricter snapshot from any pool
            # cannot be discarded in favor of a permissive duplicate.
            "items": rank_titles(result.items, p, feedback, hidden_gems, limit),
            "warnings": result.warnings,
            "strategy": "Metadata and reading-history ranking signals",
        }

    @app.post("/api/discover")
    async def discover(body: DiscoverInput, request: Request):
        a = await user(request)
        id = body.thread_id or str(uuid.uuid4())
        async with thread_locks[hash((a.id, id)) % len(thread_locks)]:
            return await discover_turn(body, request, a, id)

    async def discover_turn(body, request, a, id):
        data = await get(a.id, "thread", id)
        if body.thread_id and data is None:
            raise HTTPException(404, "Thread not found")
        history = (data or {}).get("history", [])
        p = await profile(request, inferred=True)
        feedback = await history_feedback(a.id)
        memory = [
            {"role": "discovery_state", "plan": (data or {}).get("intent", {})},
            {"role": "feedback", "signals": feedback},
        ] + history[-16:]
        result = await app.state.discovery.run(body.query, p, body.mode, id, memory)
        result.items = [r for r in result.items if allowed(r.title, p, feedback)]
        result.thread_id = id
        history += [
            {"role": "user", "content": body.query},
            {"role": "assistant", "content": result.message[:8000]},
        ]
        await put(a.id, "thread", id, {"history": history[-20:], "intent": result.memory})
        return result

    @app.post("/api/identify-image")
    async def identify(
        request: Request,
        image: Annotated[UploadFile, File()],
        query: Annotated[str, Form(max_length=4000)] = "",
    ):
        account = await user(request)
        try:
            raw = await image.read(5 * 1024 * 1024 + 1)
        finally:
            await image.close()
        if len(raw) > 5 * 1024 * 1024:
            raise HTTPException(413, "Image exceeds 5MB")
        try:
            with Image.open(io.BytesIO(raw)) as im:
                if im.width * im.height > 20000000:
                    raise ValueError()
                mime = Image.MIME.get(im.format)
                if (
                    mime not in ("image/jpeg", "image/png", "image/webp")
                    or mime != image.content_type
                ):
                    raise ValueError()
                im.verify()
        except (UnidentifiedImageError, ValueError, OSError, Image.DecompressionBombError):
            raise HTTPException(422, "Invalid image") from None
        p = await profile(request, inferred=True)
        result = await app.state.discovery.identify_image(raw, mime, query, p)
        feedback = await history_feedback(account.id)
        result.items = [r for r in result.items if allowed(r.title, p, feedback)]
        return result

    @app.get("/api/dna")
    async def dna(request: Request):
        a = await user(request)
        p = await profile(request)
        rows = [
            r
            for r in await records(a.id, "library")
            if r.data["status"] != "wishlist" and allowed(Title.model_validate(r.data["title"]), p)
        ]
        genres, tropes = history_tags(rows)
        genres = +genres
        tropes = +tropes
        total_weight = sum(max(0, history_weight(r.data)) for r in rows)
        return {
            "axes": [{"name": g, "value": n / total_weight} for g, n in genres.most_common(6)]
            if total_weight
            else [],
            "reading_count": len(rows),
            "top_genres": [g for g, _ in genres.most_common(5)],
            "top_tropes": [g for g, _ in tropes.most_common(5)],
            "disliked_tropes": p.disliked_tropes,
            "summary": f"Based on {len(rows)} read titles, weighted by ratings and favorites."
            if rows
            else "Save and rate titles to build your reading DNA.",
        }

    @app.get("/api/capabilities")
    async def capabilities():
        import inspect

        result = {}
        for component in (app.state.catalog, app.state.discovery):
            status = component.capabilities()
            result.update(await status if inspect.isawaitable(status) else status)
        return result

    app.router.routes.sort(key=lambda r: "{action}" in getattr(r, "path", ""))
    from app.security import RequestDeadlineMiddleware, SecurityHeadersMiddleware

    app.add_middleware(RequestDeadlineMiddleware)
    app.add_middleware(SecurityHeadersMiddleware)
    from app.observability import configure_observability, instrument_app

    configure_observability(service_name="obsessia-api")
    instrument_app(app)
    return app


app = create_app()
