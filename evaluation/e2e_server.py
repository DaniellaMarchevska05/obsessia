"""Deterministic real-API browser test harness, NEVER the production app entrypoint.

Run with uvicorn evaluation.e2e_server:app --port 8001. All catalog records are visibly synthetic.
Uses real authentication, persistence, ranker and LangGraph; only external catalog IO is substituted.
"""

import os
from types import SimpleNamespace

from app.catalog.mcp_client import MCPConfig
from app.catalog.normalize import from_mu
from app.catalog.service import CatalogService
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

# Enough synthetic provider pages to exercise the production cursor engine.
# No remote MCP process is launched by this test entrypoint.
PAGED_RECORDS = [
    {
        "series_id": 900000 + group * 100 + index,
        "title": f"Synthetic pagination record {group}-{index:03d}",
        "type": "Manga",
        "genres": [{"genre": genre} for genre in genres],
        "rank": {"lists": {"reading": 10000 - index * 6 - group}},
        "rating_votes": 20,
        "url": f"https://example.invalid/pagination/{group}/{index}",
    }
    for group, genres in enumerate(
        [
            ["Shoujo", "Romance"],
            ["Yaoi", "Romance"],
            ["Shounen Ai", "Romance"],
            ["Historical", "Romance"],
            ["Josei", "Romance"],
            ["Fantasy", "Adventure"],
        ]
    )
    for index in range(1, 81)
]


class TestCatalog(CatalogService):
    def __init__(self):
        super().__init__()
        self.mu.config = MCPConfig(command="synthetic-test-only")
        self.md.config = MCPConfig()
        self.mu.call = self._fixture_call

    async def _fixture_call(self, name, args):
        if name != "discover_series":
            raise AssertionError(f"Unexpected fixture tool: {name}")
        request = args["request"]
        items = PAGED_RECORDS
        required = set(request.get("genres", []))
        excluded = set(request.get("exclude_genres", []))
        items = [
            r
            for r in items
            if required <= {g["genre"] for g in r["genres"]}
            and not excluded & {g["genre"] for g in r["genres"]}
        ]
        if request.get("search"):
            query = request["search"].casefold()
            items = [r for r in items if query in r["title"].casefold()]
        if request.get("publication_types"):
            items = [r for r in items if r["type"] in request["publication_types"]]
        if request.get("order_by") == "list_reading":
            items = sorted(items, key=lambda r: -r["rank"]["lists"]["reading"])
        page, size = request["page"], request["per_page"]
        stop = page * size
        return SimpleNamespace(
            structuredContent={
                "results": [{"record": r} for r in items[stop - size : stop]],
                "next_page": page + 1 if stop < len(items) else None,
            },
            content=[],
        )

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
        if record := next(
            (r for r in PAGED_RECORDS if f"mu:{r['series_id']}" == title_id), None
        ):
            return from_mu(record)
        return next((t.model_copy(deep=True) for t in CATALOG if t.id == title_id), None)

    async def close(self):
        await super().close()


app = create_app(
    database_url=os.getenv("TEST_DATABASE_URL", "sqlite+aiosqlite:///./.runtime/e2e.db"),
    catalog=TestCatalog(),
)
