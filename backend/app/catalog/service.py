"""Bounded attributed retrieval through independent MCP servers."""

import asyncio
import re
import time
from collections import OrderedDict
from itertools import zip_longest
from uuid import UUID

import httpx
from app.domain import CatalogResult, TasteProfile, Title
from app.observability import operation

from .editorial import EDITORIAL_SHELVES, editorial_pool
from .http_json import read_json
from .mcp_client import MCPConfig, MCPConnection, ProviderUnavailable, structured
from .normalize import deduplicate, from_mangadex, from_mu, key
from .pagination import CatalogPager

UNKNOWN_WARNING = (
    "MangaUpdates does not provide authoritative content ratings. Unclassified titles are "
    "unrated, not verified safe; their visibility follows your unknown-content setting. "
    "BL is independent of adult-content controls."
)


def category_matches(title: Title, category: str) -> bool:
    if category == "all":
        return True
    if category == "bl":
        return bool(
            {key(t) for t in title.genres + title.tropes}
            & {"yaoi", "shounen ai", "boys love", "boy s love", "bl"}
        )
    return key(title.kind) == category


class CatalogService:
    def __init__(self):
        self.mu = MCPConnection(MCPConfig.from_env("MU", autodetect=True), "MangaUpdates")
        self.md = MCPConnection(MCPConfig.from_env("MD"), "MangaDex")
        self._http = httpx.AsyncClient(
            timeout=12,
            follow_redirects=False,
            headers={"User-Agent": "Obsessia/0.1 (catalog metadata; no chapter downloads)"},
        )
        self._cache: OrderedDict[str, tuple[float, Title]] = OrderedDict()
        self._slots = asyncio.Semaphore(3)
        self._md_lock = asyncio.Lock()
        self._md_last = 0.0
        # Five fixed keys; cache detached candidate pools, never user policy decisions.
        self._editorial_cache: dict[str, tuple[float, CatalogResult]] = {}
        self._editorial_locks = {shelf: asyncio.Lock() for shelf in EDITORIAL_SHELVES}
        self._pager = CatalogPager(self.mu)

    def capabilities(self) -> dict:
        return {
            "catalog": self.mu.config.configured or self.md.config.configured,
            "mangaupdates": self.mu.config.configured,
            "mangadex": self.md.config.configured,
            "catalog_status": "configured_not_health_checked"
            if self.mu.config.configured or self.md.config.configured
            else "unavailable",
            "content_ratings": "MangaUpdates unknown unless explicit genre evidence; MangaDex upstream classification",
        }

    def _remember(self, title: Title):
        self._cache[title.id] = (time.monotonic() + 300, title.model_copy(deep=True))
        self._cache.move_to_end(title.id)
        while len(self._cache) > 256:
            self._cache.popitem(last=False)

    async def _mu_search(
        self, query, category, hidden_gems, limit, search_type, filters, *, page_budget=2
    ):
        genres = [["Yaoi"], ["Shounen Ai"]] if category == "bl" else [[]]
        branches, warnings = [], []
        has_more = False
        for selected in genres:
            items = []
            page = 1
            # At most two pages per branch, including empty locally filtered pages.
            for _ in range(page_budget):
                request = {
                    "search": query[:400],
                    "search_type": search_type,
                    "genres": list(dict.fromkeys(selected + filters.get("genres", [])))[:20],
                    "categories": filters.get("categories", [])[:20],
                    "per_page": 25,
                    "page": page,
                    # Empty relevance queries otherwise tie alphabetically. Recent
                    # additions provide a bounded browse pool without vote bias.
                    "order_by": "score" if query.strip() else "date_added",
                }
                if category in {"manga", "manhwa", "manhua"}:
                    request["publication_types"] = [category.capitalize()]
                if hidden_gems:
                    request.update(max_rating_votes=100)
                result = structured(await self.mu.call("discover_series", {"request": request}))
                if not isinstance(result.get("results"), list):
                    raise ProviderUnavailable("MangaUpdates returned an unsupported schema.")
                for hit in result["results"]:
                    try:
                        title = from_mu(hit["record"])
                        if category_matches(title, category):
                            items.append(title)
                    except (KeyError, ValueError, TypeError):
                        warnings.append("Skipped an invalid MangaUpdates record.")
                if result.get("warnings"):
                    warnings.append("MangaUpdates reports a partial or limited response.")
                next_page = result.get("next_page")
                has_more = has_more or bool(next_page)
                if not isinstance(next_page, int) or next_page <= page or len(items) >= limit:
                    break
                page = next_page
            branches.append(items)
        # Give both BL branches representation before the global result limit.
        items = [item for row in zip_longest(*branches) for item in row if item is not None]
        if has_more:
            warnings.append("Catalog retrieval is bounded; additional provider pages may exist.")
        return CatalogResult(
            items=items, warnings=warnings, sources=["MangaUpdates"], has_more=has_more
        )

    async def image_categories(self, phrase: str) -> list[str]:
        """One canonical-category lookup; broad hits require caller validation."""
        if not self.mu.config.configured:
            return []
        with operation("catalog.search", kind="tool"):
            async with self._slots:
                data = structured(
                    await self.mu.call(
                        "search_categories",
                        {
                            "request": {
                                "search": phrase[:100],
                                "per_page": 25,
                                "page": 1,
                                "order_by": "usage",
                            }
                        },
                    )
                )
        if not isinstance(data.get("results"), list):
            raise ProviderUnavailable("MangaUpdates returned an unsupported category schema.")
        return list(
            dict.fromkeys(
                hit["record"]["category"]
                for hit in data["results"][:100]
                if isinstance(hit, dict)
                and isinstance(hit.get("record"), dict)
                and isinstance(hit["record"].get("category"), str)
            )
        )

    async def image_search(self, query="", *, search_type="title", filters=None):
        """Image leads get one provider page, without changing ordinary AI retrieval."""
        if not self.mu.config.configured:
            if search_type == "title" and query:
                return await self.search(query=query, limit=24)
            return CatalogResult(
                warnings=["A catalog provider is unavailable; results may be incomplete."]
            )
        with operation("catalog.search", kind="tool"):
            async with self._slots:
                result = await self._mu_search(
                    query, "all", False, 24, search_type, filters or {}, page_budget=1
                )
        result.items = deduplicate(result.items)
        if any(t.content_rating == "unknown" for t in result.items):
            result.warnings.append(UNKNOWN_WARNING)
        return result

    async def _md_get(self, sid: str) -> Title | None:
        sid = str(UUID(sid))
        # MCP implementation exposes lossy text and has a broken get_manga adapter.
        # Reuse its candidate discovery, then independently verify official metadata.
        async with self._md_lock:
            delay = 0.25 - (time.monotonic() - self._md_last)
            if delay > 0:
                await asyncio.sleep(delay)
            self._md_last = time.monotonic()
            try:
                data = await read_json(
                    self._http,
                    "GET",
                    f"https://api.mangadex.org/manga/{sid}",
                    params={"includes[]": "cover_art"},
                    deadline=12,
                )
            except httpx.HTTPStatusError as exc:
                if exc.response.status_code == 404:
                    return None
                raise
        if data.get("result") != "ok" or not isinstance(data.get("data"), dict):
            raise ProviderUnavailable("MangaDex metadata unavailable.")
        title = from_mangadex(data["data"])
        if title.id != f"md:{sid}":
            raise ProviderUnavailable("MangaDex identity verification failed.")
        return title

    async def _md_search(self, query, category, limit):
        if not query:
            return CatalogResult(
                warnings=["MangaDex MCP requires a title query; browse is unavailable."]
            )
        response = await self.md.call(
            "search_manga", {"title": query[:400], "limit": min(limit, 15)}
        )
        text = "\n".join(b.text for b in response.content if b.type == "text")
        ids = list(
            dict.fromkeys(
                re.findall(r"\[([0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12})\]", text)
            )
        )[:8]
        if not ids and not text.startswith("No manga found"):
            raise ProviderUnavailable("MangaDex MCP returned an unsupported or error response.")
        results = await asyncio.gather(*(self._md_get(sid) for sid in ids), return_exceptions=True)
        return CatalogResult(
            items=[r for r in results if isinstance(r, Title) and category_matches(r, category)],
            warnings=["Some MangaDex candidates could not be verified."]
            if any(isinstance(r, Exception) for r in results)
            else [],
            sources=["MangaDex"],
            has_more=len(ids) >= 8,
        )

    async def search(self, query="", category="all", hidden_gems=False, limit=24) -> CatalogResult:
        return await self.retrieve(query, category, hidden_gems, limit)

    async def browse(
        self,
        query="",
        category="all",
        hidden_gems=False,
        limit=24,
        *,
        shelf: str | None = None,
        cursor: str | None = None,
        profile: TasteProfile,
        principal: str,
    ) -> CatalogResult:
        """Progressive web browsing; independent of the bounded AI retrieval seams."""
        if category not in {"all", "bl", "manga", "manhwa", "manhua"}:
            raise ValueError("Unsupported catalog category")
        if shelf is not None and (
            shelf not in EDITORIAL_SHELVES or query or category != "all" or hidden_gems
        ):
            raise ValueError("Unsupported editorial browsing combination")
        if not 1 <= limit <= 100:
            raise ValueError("Catalog batch size must be between 1 and 100")
        if not self.mu.config.configured:
            if cursor is not None:
                from .pagination import CatalogCursorError

                raise CatalogCursorError(
                    410, "This catalog source is unavailable. Restart the search."
                )
            if self.md.config.configured and shelf is None and query.strip():
                from app.ai.ranking import permitted

                try:
                    with operation("catalog.search", kind="tool"):
                        async with self._slots:
                            result = await self._md_search(query, category, limit)
                except Exception:
                    return CatalogResult(
                        warnings=["A catalog provider is unavailable; results may be incomplete."]
                    )
                result.items = [t for t in deduplicate(result.items) if permitted(t, profile)][
                    :limit
                ]
                result.has_more = False
                result.next_cursor = None
                result.warnings.append(
                    "MangaDex MCP search is bounded; provider pagination is unavailable."
                )
                for title in result.items:
                    self._remember(title)
                return result
            return CatalogResult(
                warnings=["Catalog unavailable: configure a MangaUpdates MCP server."]
            )
        with operation("catalog.search", kind="tool"):
            async with self._slots:
                result = await self._pager.browse(
                    query,
                    category,
                    hidden_gems,
                    limit,
                    shelf=shelf,
                    cursor=cursor,
                    profile=profile,
                    principal=principal,
                )
        for title in result.items:
            self._remember(title)
        if any(t.content_rating == "unknown" for t in result.items):
            result.warnings.append(UNKNOWN_WARNING)
        return result

    async def editorial(self, shelf_id: str, limit: int = 24) -> CatalogResult:
        """Popularity-ordered genre candidates; callers apply effective content policy.

        Fixed IDs only, limit 1..200 so all four bounded BL pages can reach API policy
        filtering before display truncation. A cache miss reads at most two pages per
        branch (four for the BL union) through the existing rate-limited MCP.
        Successful pools live for five minutes and concurrent same-shelf calls
        coalesce. No MangaDex fallback can silently replace these genre shelves.
        """
        if shelf_id not in EDITORIAL_SHELVES:
            raise ValueError("Unsupported editorial shelf")
        limit = max(1, min(int(limit), 200))
        if not self.mu.config.configured:
            return CatalogResult(warnings=["Editorial shelves require a MangaUpdates MCP server."])
        with operation("catalog.search", kind="tool"):
            async with self._editorial_locks[shelf_id]:
                cached = self._editorial_cache.get(shelf_id)
                if cached and cached[0] > time.monotonic():
                    pool = cached[1].model_copy(deep=True)
                else:
                    async with self._slots:
                        pool, complete = await editorial_pool(self.mu, shelf_id)
                    if any(t.content_rating == "unknown" for t in pool.items):
                        pool.warnings.append(UNKNOWN_WARNING)
                    if complete:
                        self._editorial_cache[shelf_id] = (
                            time.monotonic() + 300,
                            pool.model_copy(deep=True),
                        )
                for title in pool.items:
                    self._remember(title)
                pool.has_more = pool.has_more or len(pool.items) > limit
                pool.items = pool.items[:limit]
                return pool

    async def retrieve(
        self,
        query="",
        category="all",
        hidden_gems=False,
        limit=24,
        search_type="title",
        filters: dict | None = None,
    ) -> CatalogResult:
        if category not in {"all", "bl", "manga", "manhwa", "manhua"}:
            raise ValueError("Unsupported catalog category")
        limit = max(1, min(int(limit), 50))
        tasks = []
        if self.mu.config.configured:
            tasks.append(
                self._mu_search(query, category, hidden_gems, limit, search_type, filters or {})
            )
        if self.md.config.configured and search_type == "title":
            tasks.append(self._md_search(query, category, limit))
        if not tasks:
            return CatalogResult(
                warnings=["Catalog unavailable: configure a MangaUpdates MCP server."]
            )
        with operation("catalog.search", kind="tool"):
            async with self._slots:
                results = await asyncio.gather(*tasks, return_exceptions=True)
        items, warnings, sources = [], [], []
        has_more = False
        for result in results:
            if isinstance(result, BaseException):
                warnings.append("A catalog provider is unavailable; results may be incomplete.")
            else:
                items.extend(result.items)
                warnings.extend(result.warnings)
                sources.extend(result.sources)
                has_more = has_more or result.has_more
        normalized = deduplicate(items)
        if query.strip() and search_type == "title":
            query_key = key(query)
            normalized.sort(
                key=lambda title: (
                    query_key
                    not in {key(title.title), *(key(alias) for alias in title.alternative_titles)}
                )
            )
        for title in normalized:
            self._remember(title)
        if any(t.content_rating == "unknown" for t in normalized):
            warnings.append(UNKNOWN_WARNING)
        if hidden_gems:
            warnings.append(
                "Hidden gems use observed low vote counts, not a claim about quality or obscurity."
            )
        return CatalogResult(
            items=normalized[:limit],
            warnings=list(dict.fromkeys(warnings)),
            sources=list(dict.fromkeys(sources)),
            has_more=has_more or len(normalized) > limit,
        )

    async def verify(self, title_id: str) -> Title | None:
        return await self.get(title_id, refresh=True)

    async def get(self, title_id: str, *, refresh: bool = False) -> Title | None:
        cached = self._cache.get(title_id)
        if not refresh and cached and cached[0] > time.monotonic():
            self._cache.move_to_end(title_id)
            return cached[1].model_copy(deep=True)
        with operation("catalog.get", kind="tool"):
            if re.fullmatch(r"mu:[1-9]\d{0,19}", title_id):
                data = structured(
                    await self.mu.call("get_series", {"series_id": int(title_id[3:])})
                )
                title = from_mu(data["record"])
                if title.id != title_id:
                    raise ProviderUnavailable("MangaUpdates identity verification failed.")
            elif title_id.startswith("md:") and self.md.config.configured:
                try:
                    title = await self._md_get(title_id[3:])
                except ValueError:
                    return None
            else:
                return None
        if title:
            self._remember(title)
        return title

    async def close(self):
        await asyncio.gather(self.mu.close(), self.md.close())
        await self._http.aclose()
        self._cache.clear()
        self._editorial_cache.clear()
        self._pager.clear()
