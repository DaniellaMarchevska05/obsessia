# Independent first-visit review

**Current decision: APPROVED for the scoped first-visit change after independent verification of the frozen implementation.** The reproduced P1 logout issue and P2 login recovery issue are resolved. No outstanding blocker was observed in the reviewed defaults, authentication/profile transitions, content boundaries or affected responsive catalog UI.

## Scope and policy

Review the web default that includes unknown ratings for anonymous visitors and accounts without a saved taste record, with known adult content off. Existing saved restrictions, including partial records using conservative domain defaults, must survive. Missing ratings remain unknown, and BL remains independent of adult controls. Implementation changes belong to the authors; this reviewer owns this report and the specifically requested policy paragraph in `integrations.md`.

## Historical findings and resolution

- **P1, resolved — failed logout enabled anonymous overrides with an unresolved session.** Original reproduction in an isolated Playwright context: intercept `/auth/me` as account `saved-false`, return `allow_unknown=false` and `allow_adult=false` from `/taste`, and return 503 from `POST /auth/logout`. Click the topbar Sign out button. The first catalog request used `allow_unknown=false`; after logout failed, another request used `allow_unknown=true&allow_adult=false`, and the interface displayed “Unrated included.” The failed logout had not established that the authenticated cookie was cleared. The final `signOut()` closes auth readiness before clearing local state and restores it only after successful logout in the same generation. Independent replay confirmed zero new catalog/cover requests while logout was pending or failed. Retry restored anonymous browsing only after success; login as B discarded the old retry and waited for B's taste. This probe intercepts API responses and records requests; it does not claim a real-server cookie-deletion test.
- **Resolved — authentication and profile ownership.** The final request gate and both primary/secondary shelf rendering require auth readiness and the current taste owner. Independent delayed-auth and delayed-taste probes confirmed zero catalog/cover requests before resolution. During login, anonymous artwork and shelves disappeared while B's taste was pending; subsequent requests used B's saved false restrictions.
- **Resolved — bootstrap errors.** Only `/auth/me` 401 establishes an anonymous visitor. Independent network-failure and 500 probes remained closed with zero catalog/cover requests, then recovered through Retry session. Invalid successful payloads are rejected by the inspected code. Taste 500 remained closed with Retry preferences.
- **P2, resolved — successful login during failed or pending bootstrap.** Originally `acceptUser()` set the user without completing `authReady` or clearing `bootstrapError`, leaving catalog loading blocked. Final code does both. Independent replays of pending bootstrap and failed bootstrap followed by successful login loaded only B's restricted catalog after its taste resolved. Releasing the old bootstrap response for A did not replace B or enable unknown content. The bootstrap callback checks its captured session generation.

## Independent behavioral evidence

Thirteen isolated-browser scenarios passed against the final frontend, using independently written inline Node/Playwright probes and intercepted API/cover requests. They cover delayed auth, delayed taste after login, bootstrap network/500 failure and retry, taste failure, pending/failed bootstrap followed by login, failed logout followed by login, failed logout retry, pending logout, delayed shelves after unknown opt-out, HTTP 503 catalog outage and provider-warning empty results. Previously permitted artwork is cleared at account transitions; late denied shelf covers are neither rendered nor requested after opt-out. Adult remains unchecked when unknown is disabled. Fixtures are explicitly review data, not presented as real catalog evidence.

Backend verification:

- `uv run pytest backend/tests/test_api_security.py -q -k 'content_defaults or saved_taste or put_taste_omitted'`: **5 passed**. Covers no-record defaults, saved false, empty/partial saved records across restart, library filtering and conservative partial PUT/domain defaults.
- Separate inline TestClient matrix with a temporary database: all four unknown/adult boolean combinations passed for catalog, recommendations and individual title access. BL-tagged fixtures retained their rating boundaries; unknown did not authorize explicit/erotica, and adult did not authorize unknown when unknown was false.
- Code inspection confirms the fallback checks `saved is None`; no domain-default or metadata-classification change is needed for this web policy.

## Rendered real-provider review

Opened fresh, separate anonymous browser contexts at `http://localhost:5174`, scrolled the lazy-loaded shelves, captured and actually viewed all three full-page catalogs and their expanded content controls. Each viewport received 21 recent catalog candidates, 13 BL candidates and 21 hidden-gem candidates from MangaUpdates; displayed shelves remain bounded to seven entries. Returned ratings stayed `unknown`, with `allow_unknown=true` and `allow_adult=false`. No page errors were recorded. These counts describe the observed provider snapshot, not a catalog guarantee.

| Viewport | First cover Y | Document width | Visual result |
| --- | ---: | ---: | --- |
| 1440×1000 | 276px | 1440px | Compact header and aligned seven-cover shelf; indicator fits. |
| 768×1024 | 313px | 768px | Tablet navigation and filter row fit; shelves scroll locally. |
| 390×844 | 353px | 390px | Mobile controls wrap cleanly; honest indicator visible; approved density preserved. |

| Before | Final |
| --- | --- |
| Fresh anonymous unknown-excluding default left the MU catalog empty. | Real attributed catalog visible without creating an account; unrated inclusion is disclosed. |
| Failed logout reopened anonymous browsing before cookie removal was confirmed. | Catalog stays closed until confirmed logout or successful login plus current-owner taste. |
| Login during unresolved bootstrap could leave browsing permanently blocked. | Successful login establishes auth readiness; old bootstrap responses cannot replace the new account. |

Viewed outage screenshots also show an honest empty state, a retryable HTTP error or provider notes, and no fabricated artwork. The empty-state heading still offers content controls, but the body explicitly says no stories were found and the provider may be unavailable; it does not claim unknown content is safe or tell the visitor that unknown is currently excluded.

Evidence: `.runtime/review-first-visit/anonymous-{1440,768,390}.png`, `controls-{1440,768,390}.png`, `outage-{503,warnings}.png`, `live-evidence.json`, `transition-evidence.json`, and `boundary-evidence.json`. The outage probe initially used an overly exact text locator against an alert containing a Retry button; the corrected semantic alert assertion passed. This was a probe-selector correction, not an application change.

## Limits

Approval is scoped to this defaults/session change and its affected rendered states. Race/failure cases use intercepted responses; the live check is anonymous and read-only. This review did not create production accounts or simulate real server-side logout failure. Missing provider ratings still do not guarantee safe content, and provider availability can change. Lead/author reported 66/66 browser tests and build passing; this report's independent evidence is the focused work above, not a claim to have rerun that entire suite. Accessibility checks followed the existing design system and relevant [Web Interface Guidelines](https://raw.githubusercontent.com/vercel-labs/web-interface-guidelines/main/command.md); this is not a new whole-site accessibility audit.

No implementation or Git changes were made by this reviewer. Historical review reports remain unchanged.
