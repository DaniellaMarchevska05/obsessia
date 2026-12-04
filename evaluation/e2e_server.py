"""Deterministic real-API browser test harness, NEVER the production app entrypoint.

Run with uvicorn evaluation.e2e_server:app --port 8001. All catalog records are visibly synthetic.
Uses real authentication, persistence, ranker and LangGraph; only external catalog IO is substituted.
"""

import os

from app.domain import CatalogResult
from app.main import create_app

from evaluation.cases import CANDIDATES


class TestCatalog:
    def capabilities(self):
        return {"catalog": True, "catalog_status": "synthetic_test_fixture"}

    async def search(self, query="", category="all", hidden_gems=False, limit=24):
        items = [t.model_copy(deep=True) for t in CANDIDATES]
        if category == "bl":
            items = [t for t in items if "Shounen Ai" in t.genres or "Yaoi" in t.genres]
        if query:
            terms = query.lower().split()
            matched = [
                t
                for t in items
                if any(term in " ".join([t.title, *t.genres, *t.tropes]).lower() for term in terms)
            ]
            items = matched
        return CatalogResult(items=items[:limit], sources=["synthetic-test"])

    async def retrieve(
        self,
        query="",
        category="all",
        hidden_gems=False,
        limit=24,
        search_type="title",
        filters=None,
    ):
        return await self.search(query, category, hidden_gems, limit)

    async def get(self, title_id):
        return next((t.model_copy(deep=True) for t in CANDIDATES if t.id == title_id), None)

    async def close(self):
        pass


app = create_app(
    database_url=os.getenv("TEST_DATABASE_URL", "sqlite+aiosqlite:///./.runtime/e2e.db"),
    catalog=TestCatalog(),
)
