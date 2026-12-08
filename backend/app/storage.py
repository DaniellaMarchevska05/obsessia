import os
import unicodedata
import uuid
from collections import defaultdict

from sqlalchemy import JSON, URL, Float, ForeignKey, String, Text, select, text
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    pass


class Record(Base):
    __tablename__ = "records"
    key: Mapped[str] = mapped_column(String(512), primary_key=True)
    owner: Mapped[str] = mapped_column(String(100), index=True)
    kind: Mapped[str] = mapped_column(String(30), index=True)
    data: Mapped[dict] = mapped_column(JSON)


class Account(Base):
    __tablename__ = "accounts"
    id: Mapped[str] = mapped_column(String(40), primary_key=True, default=lambda: str(uuid.uuid4()))
    email: Mapped[str] = mapped_column(String(254), unique=True)
    password: Mapped[str] = mapped_column(String(512))
    display_name: Mapped[str] = mapped_column(String(100))


class UsernameClaim(Base):
    __tablename__ = "username_claims"
    normalized_key: Mapped[str] = mapped_column(
        Text().with_variant(Text(collation="C"), "postgresql"), primary_key=True
    )
    # NULL reserves a colliding legacy name without arbitrarily selecting an owner.
    account_id: Mapped[str | None] = mapped_column(
        ForeignKey("accounts.id", ondelete="CASCADE"), unique=True, nullable=True
    )


class SchemaMigration(Base):
    __tablename__ = "schema_migrations"
    name: Mapped[str] = mapped_column(String(100), primary_key=True)


def username_key(value: str) -> str:
    return unicodedata.normalize("NFKC", unicodedata.normalize("NFKC", value).strip().casefold())


def username_display(value: str) -> str:
    value = unicodedata.normalize("NFKC", value).strip()
    if not value or len(value) > 100:
        raise ValueError("Username must contain 1 to 100 characters.")
    if any(
        unicodedata.category(char) in {"Cc", "Cf", "Cs"}
        or char in "\u034f\u115f\u1160\u17b4\u17b5"
        or 0xFE00 <= ord(char) <= 0xFE0F
        or 0xE0100 <= ord(char) <= 0xE01EF
        for char in value
    ) or not any(unicodedata.category(char)[0] not in {"M", "Z", "C"} for char in value):
        raise ValueError("Username cannot contain control or invisible characters.")
    return value


async def initialize_database(engine):
    """Add the registry once, under a database-wide migration lock, without renaming accounts."""
    async with engine.connect() as conn:
        try:
            if engine.dialect.name == "sqlite":
                await conn.exec_driver_sql("BEGIN IMMEDIATE")
            else:
                await conn.begin()
                await conn.execute(text("SELECT pg_advisory_xact_lock(726892184217)"))
            await conn.run_sync(Base.metadata.create_all)
            revision = "username_registry_v1"
            migrated = await conn.scalar(
                select(SchemaMigration.name).where(SchemaMigration.name == revision)
            )
            if not migrated:
                if engine.dialect.name == "postgresql":
                    await conn.execute(text("LOCK TABLE accounts IN SHARE ROW EXCLUSIVE MODE"))
                groups = defaultdict(list)
                for account_id, name in await conn.execute(
                    select(Account.id, Account.display_name)
                ):
                    try:
                        username_display(name)
                    except ValueError:
                        # Keep invalid legacy values untouched, requiring an explicit choice.
                        continue
                    groups[username_key(name)].append(account_id)
                for key, owners in groups.items():
                    await conn.execute(
                        UsernameClaim.__table__.insert().values(
                            normalized_key=key, account_id=owners[0] if len(owners) == 1 else None
                        )
                    )
                await conn.execute(SchemaMigration.__table__.insert().values(name=revision))
            await conn.commit()
        except BaseException:
            await conn.rollback()
            raise


class Session(Base):
    __tablename__ = "sessions"
    token: Mapped[str] = mapped_column(String(64), primary_key=True)
    owner: Mapped[str] = mapped_column(String(40), index=True)
    expires: Mapped[float] = mapped_column(Float)


def database(url=None):
    if url is None and os.getenv("POSTGRES_HOST"):
        url = URL.create(
            "postgresql+asyncpg",
            username=os.getenv("POSTGRES_USER", "obsessia"),
            password=os.getenv("POSTGRES_PASSWORD", ""),
            host=os.environ["POSTGRES_HOST"],
            port=int(os.getenv("POSTGRES_PORT", "5432")),
            database=os.getenv("POSTGRES_DB", "obsessia"),
        )
    url = url or os.getenv("DATABASE_URL", "sqlite+aiosqlite:///./obsessia.db")
    if isinstance(url, str) and url.startswith("postgresql://"):
        url = url.replace("postgresql://", "postgresql+asyncpg://", 1)
    engine = create_async_engine(url)
    return engine, async_sessionmaker(engine, expire_on_commit=False)
