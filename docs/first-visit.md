# First-visit discovery

The first-visit policy below remains in force. The later [editorial-shelf update](editorial-shelves.md) replaces the original home sections with genre-focused, popularity-ordered entry points; the screenshot counts here describe the earlier acceptance snapshot.

A fresh browser previously showed an empty catalog because the default excluded unrated records. MangaUpdates often lacks an authoritative content rating, so this filtered out the available shelves before a reader could discover anything.

Anonymous visitors and accounts without a saved taste record now include unrated titles, with known explicit and erotica titles still excluded. The browse toolbar visibly says “Unrated included”; readers can turn this off in Content controls. Unknown ratings stay unknown, and BL remains separate from adult-content settings. Existing saved preferences, including legacy partial records, retain their conservative defaults. No saved data is migrated.

Catalog requests and artwork wait for session resolution and the current account's taste. Only an authentication response of 401 establishes an anonymous visitor. Failed session checks offer retry; failed logout keeps browsing closed until logout succeeds or a subsequent login establishes a new session. Generation checks prevent delayed bootstrap or logout responses from restoring an older session.

## Verification

- Backend: 92 tests passed with PostgreSQL enabled, 88% coverage. Cases cover anonymous discovery, adult exclusions, saved restrictions across restart, legacy partial records and conservative omitted-field handling.
- Frontend: 66 Playwright tests passed with no skips against the fixture API; production build passed. Added cases cover delayed session/taste loading, failed bootstrap, failed logout, subsequent login and stale bootstrap responses.
- Real-provider visual acceptance: fresh isolated browsers at 1440×1000, 768×1024 and 390×844 each displayed 21 catalog cards across Recent additions, Boys’ love and Hidden gems. The lead viewed all three full-page screenshots after scrolling to load visible covers. No document-width overflow was measured. Horizontal shelves intentionally reveal the next card at narrow widths.
- Local evidence is in ignored `.runtime/first-visit-{1440,768,390}.png`; the empty baseline is `.runtime/first-visit-empty.png`. Live catalog contents can change. Third-party cover artwork is not redistributed in this repository.

The independent [review record](review-first-visit.md) documents findings and the final decision. This follow-up supplements the [full UI audit](ui-audit.md) and follows the [design system](design-system.md). Provider outages still produce honest loading/error/empty states; no fixture catalog is substituted in production.
