"""Bounded, session-bound continuation over actual MangaUpdates provider pages."""

import asyncio
import copy
import hashlib
import json
import secrets
import time
from collections import OrderedDict
from dataclasses import dataclass, field

from app.ai.ranking import permitted
from app.domain import CatalogResult, Title

from .editorial import EDITORIAL_EXCLUSIONS, EDITORIAL_SHELVES, is_doujinshi, reading_count
from .mcp_client import ProviderUnavailable, structured
from .normalize import deduplicate, from_mu, key


class CatalogCursorError(ValueError):
    def __init__(self, status_code: int, message: str):
        super().__init__(message)
        self.status_code = status_code


@dataclass
class Candidate:
    title: Title
    count: int | None


@dataclass
class Branch:
    request: dict
    page: int | None = 1
    buffer: list[Candidate] = field(default_factory=list)
    duplicate_pages: int = 0
    signatures: list[str] = field(default_factory=list)


@dataclass
class Progress:
    branches: list[Branch]
    emitted: set[str] = field(default_factory=set)
    observed: set[str] = field(default_factory=set)
    blocked: set[str] = field(default_factory=set)
    turn: int = 0


@dataclass
class Stream:
    binding: str
    expires: float
    progress: Progress
    cursor: str | None = None
    replay: OrderedDict[str, CatalogResult] = field(default_factory=OrderedDict)
    lock: asyncio.Lock = field(default_factory=asyncio.Lock)


class CatalogPager:
    # Seen IDs are stored once per stream, not copied into every historic cursor.
    ttl = 600
    max_streams = 64
    max_seen = 20_000
    page_budget = 4
    page_size = 50
    replay_size = 2
    page_cache_size = 32
    page_cache_ttl = 60

    def __init__(self, mu):
        self.mu = mu
        self.streams: OrderedDict[str, Stream] = OrderedDict()
        self.tokens: dict[str, str] = {}
        self.page_cache: OrderedDict[str, tuple[float, dict]] = OrderedDict()
        self.page_lock = asyncio.Lock()

    def clear(self):
        self.streams.clear()
        self.tokens.clear()
        self.page_cache.clear()

    def _remove(self, sid):
        stream = self.streams.pop(sid, None)
        if stream:
            for token in [stream.cursor, *stream.replay]:
                self.tokens.pop(token, None)

    def _prune(self):
        now = time.monotonic()
        for sid, stream in list(self.streams.items()):
            if stream.expires <= now:
                self._remove(sid)
        for cache_key, (expires, _) in list(self.page_cache.items()):
            if expires <= now:
                self.page_cache.pop(cache_key, None)

    async def _page(self, request):
        cache_key = json.dumps(request, sort_keys=True)
        # MCP itself serializes calls. This lock also coalesces identical cold pages.
        async with self.page_lock:
            cached = self.page_cache.get(cache_key)
            if cached and cached[0] > time.monotonic():
                self.page_cache.move_to_end(cache_key)
                return copy.deepcopy(cached[1])
            try:
                result = structured(await self.mu.call("discover_series", {"request": request}))
            except Exception as exc:
                raise ProviderUnavailable(
                    "The catalog could not load this page. Please retry."
                ) from exc
            hits = result.get("results")
            if not isinstance(hits, list) or len(hits) > self.page_size:
                raise ProviderUnavailable("The catalog returned an unsupported page. Please retry.")
            next_page = result.get("next_page")
            if next_page is not None and (
                type(next_page) is not int or next_page != request["page"] + 1
            ):
                raise ProviderUnavailable(
                    "The catalog returned an invalid continuation. Please retry."
                )
            # Do not freeze partial results into the shared page cache.
            if not result.get("warnings"):
                self.page_cache[cache_key] = (
                    time.monotonic() + self.page_cache_ttl,
                    copy.deepcopy(result),
                )
                while len(self.page_cache) > self.page_cache_size:
                    self.page_cache.popitem(last=False)
            return result

    @staticmethod
    def _initial(query, category, hidden_gems, shelf):
        cohorts = (
            EDITORIAL_SHELVES[shelf]
            if shelf
            else ((("Yaoi",), ("Shounen Ai",)) if category == "bl" else ((),))
        )
        branches = []
        for genres in cohorts:
            request = {
                "search": query[:400],
                "search_type": "title",
                "genres": list(genres),
                "order_by": "list_reading"
                if shelf
                else ("score" if query.strip() else "date_added"),
                "per_page": CatalogPager.page_size,
            }
            if shelf:
                request["exclude_genres"] = list(EDITORIAL_EXCLUSIONS.get(shelf, ("Doujinshi",)))
            if category in {"manga", "manhwa", "manhua"}:
                request["publication_types"] = [category.capitalize()]
            if hidden_gems:
                request["max_rating_votes"] = 100
            branches.append(Branch(request))
        return Progress(branches)

    @staticmethod
    def _eligible(title, branch, category):
        genres = {key(g) for g in title.genres}
        return {key(g) for g in branch.request["genres"]} <= genres and (
            category not in {"manga", "manhwa", "manhua"} or key(title.kind) == category
        )

    async def _fetch(self, progress, branch, profile, category, shelf, evidence, counts, warnings):
        if branch.page > 10_000:
            raise CatalogCursorError(
                410, "This catalog search reached the provider's page limit. Restart the search."
            )
        result = await self._page({**branch.request, "page": branch.page})
        fresh_ids = set()
        excluded = {key(g) for g in branch.request.get("exclude_genres", [])}
        for hit in result["results"]:
            try:
                record = hit["record"]
                title = from_mu(record)
            except (KeyError, ValueError, TypeError, AttributeError):
                warnings.append("Skipped an invalid MangaUpdates record.")
                continue
            fresh_ids.add(title.id)
            previous = evidence.get(title.id)
            merged = deduplicate([previous, title])[0] if previous else title
            evidence[title.id] = merged
            count = reading_count(record)
            if count is not None:
                counts[title.id] = min(counts.get(title.id, count), count)
            if not permitted(merged, profile) or (
                shelf and (is_doujinshi(title) or excluded & {key(g) for g in title.genres})
            ):
                progress.blocked.add(title.id)
            if self._eligible(title, branch, category):
                branch.buffer.append(Candidate(merged, count))
        # One repeated page is tolerated (upstream catalog movement can overlap).
        # Repeated no-progress pages terminate explicitly, never loop indefinitely.
        signature = hashlib.sha256("|".join(sorted(fresh_ids)).encode()).hexdigest()
        if fresh_ids and signature in branch.signatures:
            branch.duplicate_pages += 1
        else:
            branch.duplicate_pages = 0
        if fresh_ids:
            branch.signatures = [*branch.signatures, signature][-8:]
        if branch.duplicate_pages >= 3:
            raise CatalogCursorError(410, "The catalog repeated its results. Restart this search.")
        progress.observed.update(fresh_ids)
        if len(progress.observed) > self.max_seen:
            raise CatalogCursorError(
                410, "This browsing session is full. Restart the search to continue."
            )
        branch.page = result.get("next_page")
        if result.get("warnings"):
            warnings.append("MangaUpdates reports a partial or limited response.")
        if shelf:
            branch.buffer.sort(key=lambda c: (c.count is None, -(c.count or 0)))

    async def _advance(self, progress, profile, category, shelf, limit):
        selected: list[str] = []
        evidence = {}
        counts = {}
        for branch in progress.branches:
            for candidate in branch.buffer:
                prior = evidence.get(candidate.title.id)
                evidence[candidate.title.id] = (
                    deduplicate([prior, candidate.title])[0] if prior else candidate.title
                )
                if candidate.count is not None:
                    sid = candidate.title.id
                    counts[sid] = min(counts.get(sid, candidate.count), candidate.count)
        warnings, reads = [], 0

        def prune():
            selected[:] = [sid for sid in selected if sid not in progress.blocked]
            for branch in progress.branches:
                branch.buffer[:] = [
                    c
                    for c in branch.buffer
                    if c.title.id not in progress.emitted
                    and c.title.id not in progress.blocked
                    and c.title.id not in selected
                    and permitted(evidence[c.title.id], profile)
                ]
                if shelf:
                    for candidate in branch.buffer:
                        candidate.count = counts.get(candidate.title.id)
                    branch.buffer.sort(key=lambda c: (c.count is None, -(c.count or 0)))

        while len(selected) < limit:
            prune()
            if len(selected) >= limit:
                break
            waiting = [b for b in progress.branches if not b.buffer and b.page is not None]
            if waiting:
                if reads >= self.page_budget:
                    break
                # Fetch a head from every active branch before merging. When the
                # budget runs out, retain other heads instead of skipping ahead.
                for branch in waiting:
                    if reads >= self.page_budget:
                        break
                    await self._fetch(
                        progress, branch, profile, category, shelf, evidence, counts, warnings
                    )
                    reads += 1
                continue
            available = [i for i, b in enumerate(progress.branches) if b.buffer]
            if not available:
                break
            if shelf:
                index = min(
                    available,
                    key=lambda i: (
                        progress.branches[i].buffer[0].count is None,
                        -(progress.branches[i].buffer[0].count or 0),
                        i,
                    ),
                )
            else:
                index = next(
                    i
                    for step in range(len(progress.branches))
                    if (i := (progress.turn + step) % len(progress.branches)) in available
                )
                progress.turn = (index + 1) % len(progress.branches)
            candidate = progress.branches[index].buffer.pop(0)
            selected.append(candidate.title.id)
        prune()
        # Any stricter evidence discovered while filling this batch wins.
        items = [evidence[sid] for sid in selected if permitted(evidence[sid], profile)]
        progress.emitted.update(t.id for t in items)
        for branch in progress.branches:
            for candidate in branch.buffer:
                candidate.title = evidence[candidate.title.id]
        more = any(b.buffer or b.page is not None for b in progress.branches)
        if more and len(items) < limit:
            warnings.append("More provider pages remain; continue to look for eligible titles.")
        return CatalogResult(
            items=items,
            warnings=list(dict.fromkeys(warnings)),
            sources=["MangaUpdates"],
            has_more=more,
        )

    async def browse(
        self, query, category, hidden_gems, limit, *, shelf, cursor, profile, principal
    ):
        self._prune()
        binding = hashlib.sha256(
            json.dumps(
                [
                    query,
                    category,
                    hidden_gems,
                    limit,
                    shelf,
                    profile.model_dump(mode="json"),
                    principal,
                ],
                sort_keys=True,
                separators=(",", ":"),
            ).encode()
        ).hexdigest()
        if cursor is not None:
            if (
                not isinstance(cursor, str)
                or len(cursor) != 43
                or any(
                    c not in "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_"
                    for c in cursor
                )
            ):
                raise CatalogCursorError(422, "Invalid catalog cursor. Restart the search.")
            sid = self.tokens.get(cursor)
            stream = self.streams.get(sid)
            if stream is None:
                raise CatalogCursorError(410, "This catalog page expired. Restart the search.")
            if stream.binding != binding:
                raise CatalogCursorError(
                    422, "This cursor belongs to different search or content settings."
                )
        else:
            sid = secrets.token_urlsafe(24)
            stream = Stream(
                binding,
                time.monotonic() + self.ttl,
                self._initial(query, category, hidden_gems, shelf),
            )
        async with stream.lock:
            if cursor is not None:
                if self.streams.get(sid) is not stream or stream.expires <= time.monotonic():
                    raise CatalogCursorError(410, "This catalog page expired. Restart the search.")
                if cursor in stream.replay:
                    return stream.replay[cursor].model_copy(deep=True)
                if cursor != stream.cursor:
                    raise CatalogCursorError(410, "This catalog page expired. Restart the search.")
            # Advance transactionally: a failed second branch/page never consumes
            # buffers or skips results. Successful provider pages remain cacheable.
            progress = copy.deepcopy(stream.progress)
            try:
                async with asyncio.timeout(90):
                    result = await self._advance(progress, profile, category, shelf, limit)
            except CatalogCursorError:
                self._remove(sid)
                raise
            except TimeoutError as exc:
                raise ProviderUnavailable("The catalog took too long. Retry this page.") from exc
            if cursor is not None and self.streams.get(sid) is not stream:
                raise CatalogCursorError(410, "This catalog page expired. Restart the search.")
            stream.progress = progress
            stream.cursor = secrets.token_urlsafe(32) if result.has_more else None
            result.next_cursor = stream.cursor
            if cursor is not None:
                stream.replay[cursor] = result.model_copy(deep=True)
                while len(stream.replay) > self.replay_size:
                    old, _ = stream.replay.popitem(last=False)
                    self.tokens.pop(old, None)
            if stream.cursor:
                self.tokens[stream.cursor] = sid
            if stream.cursor or stream.replay:
                self.streams[sid] = stream
                self.streams.move_to_end(sid)
                while len(self.streams) > self.max_streams:
                    self._remove(next(iter(self.streams)))
            return result
