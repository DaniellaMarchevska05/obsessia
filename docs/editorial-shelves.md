# Editorial discovery shelves

The home page should help a new reader recognize something they want to read. Its introductory shelves use distinct genre cohorts and familiar, widely read series rather than recent catalog additions or low-vote discovery.

| Shelf                        | Reader intent                                         | Required provider genres   |
| ---------------------------- | ----------------------------------------------------- | -------------------------- |
| Shoujo essentials            | A recognizable starting point for shoujo              | Shoujo                     |
| Popular BL                   | Widely read boys' love across both catalog categories | Yaoi **or** Shounen Ai     |
| Historical romance favorites | Romance in historical settings                        | Historical **and** Romance |
| Josei romance                | Romance within the josei demographic                  | Josei **and** Romance      |
| Fantasy & adventure          | An entry point beyond romance                         | Fantasy **and** Adventure  |

These are live catalog cohorts, not invented handpicked lists or claims about current trends. MangaUpdates reading-list counts supply the popularity signal. The BL branches merge by that same signal. Genre matching is verified locally, and doujinshi are excluded from these introductory shelves. Ordinary search and hidden-gem discovery remain available separately. Josei and BL are demographic/genre choices, not adult-content permissions.

Historical romance additionally excludes Harem, Martial Arts and Shounen tags. A live review found that an unrestricted genre intersection brought incidental-romance action series into the introductory row. This is a declared editorial boundary, not a title-by-title exception; Action itself remains allowed so romantic adventure is not excluded wholesale.

Each homepage shelf shows the fetched batch (normally 24 covers) in a horizontal row. “View all” opens a progressive result grid with Load more and keeps the same cohort and ordering; “Back to browse” returns to the home shelves. Searching or selecting a normal category exits the shelf view. Independent loading and retry states prevent one failed shelf from blocking the others. Saved content restrictions apply before results are limited, and session/profile readiness still gates requests and artwork.

Browser pagination now follows provider continuation instead of treating a fixed candidate pool as the whole catalog. Each request filters candidates before filling its visible batch and preserves unused candidates for the next request. Per-request work stays bounded, while repeated Load more requests can reach later provider pages. The original bounded `editorial` method remains available for non-browser callers. Search submission trims surrounding whitespace and an empty search restores the home shelves while retaining explicit category and hidden-gem choices. See [the pagination contract](contract.md) for continuation and recovery behavior.

The repeated “Data provided by MangaUpdates” sentence is removed from title details. A compact plain-text footer credit preserves visible attribution. MangaUpdates navigation links are omitted from title details and rendered as ordinary text in synopses; original source records and other publisher/provider links remain intact. This follows the credit requirement in the [official API documentation](https://mangaupdates.apidocumentation.com/), without repeating a data-provider sentence throughout the reading experience.

Follow the existing [design system](design-system.md): this is a change to discovery content, not a new marketing page. Keep the compact navigation, cover density, responsive shelf scrolling and shared type/spacing tokens.

## Original editorial-release evidence

The following records the original seven-cover release; progressive browsing supersedes that preview limit. New acceptance is recorded in [the pagination review](review-pagination.md).

The lead opened fresh real-provider contexts at 1440×1000, 768×1024 and 390×844. Each rendered all five shelves with seven cards, no document overflow, and first covers at 276, 313 and 353px respectively. Historical romance's focused view returned 24 eligible titles at all three sizes. Title dialogs retained provider links and contained no “Data provided by” sentence. Screenshots are local-only in `.runtime/editorial-*.png`; catalog contents may change.

The backend suite passed 132 tests with PostgreSQL enabled and 89% coverage. The frontend suite passed 64 tests with no skips, including real fixture-API flows, shelf navigation, independent retries, credit presentation and existing session protections. Obsolete recent-shelf assertions were replaced with editorial-shelf behavior tests; no production catalog fixtures were introduced.

See the independent [catalog review](review-editorial-catalog.md) and [UI review](review-editorial-ui.md) for their findings and decisions. Lead review separately checked the API whitelist, conflicting-parameter rejection, content filtering before visible limits and source preservation; the independent catalog reviewer authored that API route and does not approve their own implementation.
