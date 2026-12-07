# Progressive catalog browsing

Homepage shelves render the full fetched batch in a horizontal row with Previous/Next controls. View all opens the same category in a grid. Load more appends another batch without replacing existing cards or resetting the reading position. The default 24 is a batch size, not the end of the catalog.

## Provider traversal

`CatalogService.browse` is separate from the bounded AI retrieval methods. It follows actual MangaUpdates `next_page` values through the existing MCP integration. Each request reads at most four provider pages of 50 records; unconsumed candidates remain buffered. Filtered empty pages may still produce a continuation. Editorial cohorts and exclusions remain the same. BL reads both Yaoi and Shounen Ai: editorial shelves merge by observed reading-list counts, while ordinary BL browsing interleaves the branches. Duplicate source IDs are emitted once; distinct IDs from the same provider remain distinct editions under the existing identity rules.

The API applies the effective reading/content profile before returning a visible batch. Retries advance state transactionally: a failed provider read leaves the current continuation usable. The two most recent completed cursor responses can be replayed without skipping a batch. Titles retain original source attribution and known content restrictions.

MangaDex-only search retains its existing bounded fallback; its configured MCP adapter has no verified pagination capability, so it returns no continuation. Progressive traversal uses MangaUpdates. Catalog source ordering can change between upstream calls; this is a live browse session rather than a permanently frozen catalog snapshot.

## State and recovery

Opaque random cursors reference in-memory state, bound to the query, category, shelf, batch size, full effective profile and authenticated account/session. Profile changes or a different principal cannot reuse the continuation. A mismatch returns 422; expiry or eviction returns 410. The UI offers Refresh stories. Ordinary failures retain existing covers and offer retry. Known partial-result notices remain visible without displaying provider diagnostics.

The store retains at most 64 streams for ten minutes, with a 20,000-observed-ID safety bound per stream. Provider reads share a 32-page cache for 60 seconds; incomplete responses are not cached there. Repeated provider-page signatures trigger explicit recovery instead of an endless loop. The upstream MCP accepts page numbers through 10,000. These operational bounds do not silently label a partial result set complete.

State is local to the API process. A restart can expire a cursor. The current single-process deployment supports this model; multiple API workers or replicas require shared cursor storage or sticky routing. No credentials or raw session cookies appear in cursors.

## Verification

`backend/tests/test_catalog_pagination.py` exercises production traversal and continuation. `frontend/tests/pagination.spec.ts` covers shelf navigation, appending, retries, expiry, context changes and responsive behavior. Its real-API case uses the production pager against the explicitly synthetic MCP transport in `evaluation/e2e_server.py`, traversing 24 → 48 → 72 → 80 titles. No fixture records are used by the production app.

Run the existing backend and Playwright commands in the README. See [the independent review](review-pagination.md) for the final results and limitations, and [the design system](design-system.md) for interaction rules.
