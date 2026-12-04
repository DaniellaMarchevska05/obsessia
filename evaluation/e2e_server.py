"""Deterministic real-API browser test harness, NEVER the production app entrypoint.

Run with uvicorn evaluation.e2e_server:app --port 8001. All catalog records are visibly synthetic.
Uses real authentication, persistence, ranker and LangGraph; only external catalog IO is substituted.
"""

import os

from app.domain import CatalogResult
from app.main import create_app

from evaluation.cases import CANDIDATES, title

CATALOG = [
    *CANDIDATES,
    title("shoujo-essential", genres=["Shoujo", "Romance"], votes=9000),
    title("historical-romance", genres=["Historical", "Romance"], votes=8000),
    title("josei-romance", genres=["Josei", "Romance"], votes=7000),
    title("fantasy-adventure", genres=["Fantasy", "Adventure"], votes=6000),
]


class TestCatalog:
    def capabilities(self):
        return {"catalog": True, "catalog_status": "synthetic_test_fixture"}

    async def search(self, query="", category="all", hidden_gems=False, limit=24):
        items = [t.model_copy(deep=True) for t in CATALOG]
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

    async def editorial(self, shelf, limit=50):
        required = {
            "shoujo": {"Shoujo"},
            "bl": set(),
            "historical-romance": {"Historical", "Romance"},
            "josei-romance": {"Josei", "Romance"},
            "fantasy-adventure": {"Fantasy", "Adventure"},
        }[shelf]
        items = [
            t.model_copy(deep=True)
            for t in CATALOG
            if required <= set(t.genres)
            and (shelf != "bl" or {"Yaoi", "Shounen Ai"} & set(t.genres))
        ]
        items.sort(key=lambda t: -(t.rating_votes or 0))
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
        return next((t.model_copy(deep=True) for t in CATALOG if t.id == title_id), None)

    async def close(self):
        pass


app = create_app(
    database_url=os.getenv("TEST_DATABASE_URL", "sqlite+aiosqlite:///./.runtime/e2e.db"),
    catalog=TestCatalog(),
)
