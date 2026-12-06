"""Fixed genre shelves using verified MangaUpdates reading-list popularity.

Sibling docs/tools.md and live list_genres confirm native AND genre filters,
exclude_genres and list_reading. Live discover_series probes returned descending
record.rank.lists.reading counts; the documented rank sort failed upstream.
No sibling imports, copied catalog records or inferred popularity are used here.
"""

from types import MappingProxyType

from app.domain import CatalogResult, Title

from .mcp_client import MCPConnection, ProviderUnavailable, structured
from .normalize import deduplicate, from_mu, key

EDITORIAL_SHELVES = MappingProxyType(
    {
        "shoujo": (("Shoujo",),),
        "bl": (("Yaoi",), ("Shounen Ai",)),
        "historical-romance": (("Historical", "Romance"),),
        "josei-romance": (("Josei", "Romance"),),
        "fantasy-adventure": (("Fantasy", "Adventure"),),
    }
)
EDITORIAL_EXCLUSIONS = MappingProxyType(
    {"historical-romance": ("Doujinshi", "Harem", "Martial Arts", "Shounen")}
)
POOL_SIZE = 50
MAX_PAGES = 2
POPULARITY_WARNING = (
    "Some MangaUpdates reading-list counts are unavailable; those titles follow measured counts."
)


def reading_count(record: dict) -> int | None:
    """Keep a missing, malformed or negative count unknown, never invent zero."""
    rank = record.get("rank")
    lists = rank.get("lists") if isinstance(rank, dict) else None
    count = lists.get("reading") if isinstance(lists, dict) else None
    return count if type(count) is int and count >= 0 else None


def is_doujinshi(title: Title) -> bool:
    return key(title.kind) == "doujinshi" or "doujinshi" in {key(g) for g in title.genres}


async def editorial_pool(mu: MCPConnection, shelf_id: str) -> tuple[CatalogResult, bool]:
    """At most two 50-record pages per branch; BL has exactly two branches.

    Eligibility must be established by one actual snapshot containing every
    required genre. Merge all snapshots before policy filtering so stricter
    content evidence from another branch/page cannot disappear. Content policy
    itself belongs to the API; this layer does not exclude adult/unknown titles.
    """
    snapshots, warnings = [], []
    eligible, excluded = set(), set()
    excluded_genres = EDITORIAL_EXCLUSIONS.get(shelf_id, ("Doujinshi",))
    excluded_keys = {key(g) for g in excluded_genres}
    counts: dict[str, int] = {}
    has_more, complete = False, True
    for genres in EDITORIAL_SHELVES[shelf_id]:
        page = 1
        branch_ids = set()
        for _ in range(MAX_PAGES):
            try:
                result = structured(
                    await mu.call(
                        "discover_series",
                        {
                            "request": {
                                "genres": list(genres),
                                "exclude_genres": list(excluded_genres),
                                "order_by": "list_reading",
                                "per_page": POOL_SIZE,
                                "page": page,
                            }
                        },
                    )
                )
                if not isinstance(result.get("results"), list):
                    raise ProviderUnavailable("Unsupported editorial response")
            except Exception:
                warnings.append("MangaUpdates editorial retrieval is unavailable or incomplete.")
                complete = False
                has_more = True
                break
            for hit in result["results"][:POOL_SIZE]:
                try:
                    record = hit["record"]
                    title = from_mu(record)
                except (KeyError, ValueError, TypeError, AttributeError):
                    warnings.append("Skipped an invalid MangaUpdates record.")
                    continue
                snapshots.append(title)
                if is_doujinshi(title) or excluded_keys & {key(g) for g in title.genres}:
                    excluded.add(title.id)
                if {key(g) for g in genres} <= {key(g) for g in title.genres}:
                    eligible.add(title.id)
                    branch_ids.add(title.id)
                count = reading_count(record)
                if count is not None:
                    # Conflicting snapshots use the lower observed count, never
                    # sum duplicate list membership or manufacture popularity.
                    counts[title.id] = min(counts.get(title.id, count), count)
            if result.get("warnings"):
                warnings.append("MangaUpdates reports a partial or limited editorial response.")
                complete = False
            next_page = result.get("next_page")
            more = type(next_page) is int and next_page > page
            if len(result["results"]) > POOL_SIZE:
                has_more = True
            if not more:
                break
            if len(branch_ids - excluded) >= POOL_SIZE or page >= MAX_PAGES:
                has_more = True
                break
            # Do not accept arbitrary next_page jumps from an unexpected server.
            if next_page != page + 1:
                has_more = True
                warnings.append("MangaUpdates returned an unsupported editorial page sequence.")
                complete = False
                break
            page = next_page
    titles = [
        t
        for t in deduplicate(snapshots)
        if t.id in eligible and t.id not in excluded and not is_doujinshi(t)
    ]
    # Python's stable sort preserves native order for ties/missing counts.
    titles.sort(key=lambda t: (t.id not in counts, -counts.get(t.id, 0)))
    if any(t.id not in counts for t in titles):
        warnings.append(POPULARITY_WARNING)
    if has_more:
        warnings.append("Editorial retrieval is bounded; additional provider titles may exist.")
    return CatalogResult(
        items=titles,
        warnings=list(dict.fromkeys(warnings)),
        sources=["MangaUpdates"] if snapshots or complete else [],
        has_more=has_more,
    ), complete
