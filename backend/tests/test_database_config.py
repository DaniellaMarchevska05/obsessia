import pytest
from app.storage import database


@pytest.mark.asyncio
async def test_separate_postgres_credentials_preserve_reserved_characters(monkeypatch):
    monkeypatch.setenv("POSTGRES_HOST", "db")
    monkeypatch.setenv("POSTGRES_USER", "obsessia")
    monkeypatch.setenv("POSTGRES_PASSWORD", "test@pass:word/#")
    engine, _ = database()
    assert engine.url.password == "test@pass:word/#"
    assert engine.url.host == "db"
    await engine.dispose()
