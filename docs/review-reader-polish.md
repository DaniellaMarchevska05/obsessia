# Independent reader-polish review

Status: **approved within the reader-polish scope**, 2026-12-06. The final backend and UI wording corrections are verified. No remaining actionable blockers found in these changes. This is not approval of commits, deployment or remote CI.

## Finding resolved and verified

**Resolved P2 — Saved/feedback-only stories were described as reading history.** `backend/app/ai/ranking.py:59–64` includes `wishlist`, `seen`, `like` and `favorite` in `seen`; the initial copy therefore claimed reading history without reading evidence. Independent ranker calls reproduced it. The final backend reason now says “This story is already in your library or feedback history.” `frontend/src/StoryGrid.tsx:13–14` uses the same accurate wording when translating the older combined reading/feedback reason. Existing scores and novelty behavior are unchanged. Independently reran the expanded ranking-copy suite: **6 passed**, including wishlist/seen cases and score assertions. The updated recommendation-copy browser regression passed in both projects: **2 passed**. No part of this finding remains open.

## Resolved during review

- Discovery originally dropped every warning. The final UI translates recognized retrieval failures into a short availability notice while suppressing raw diagnostic strings. Empty outages have retry controls, distinct from an empty search or restrictive content choices. Partial results remain usable.
- Image capability wording now says “We can try” rather than presenting configuration flags as a successful service health check. Unavailable capabilities and identification uncertainty remain explicit. The backend unavailable-image response states that no image analysis occurred.

## Code and rendered checks

Reviewed the assigned frontend files (`api`, `Cover`, `App`, `CatalogShelves`, `readerNotices`, `StoryGrid`, `ReadingDNA`, `TastePage`, `DiscoveryPage`, `LibraryPage`, `TitleDialog`) and the ranking/workflow copy changes. Implementation remained read-only; the final reader-language guidance in `docs/design-system.md` was also checked.

- HTTP errors use fixed status-based messages instead of reflecting server bodies. Connection failures and malformed successful JSON become useful errors. Status handling, session generation, request cancellation and preference serialization remain intact. Private responses cannot repopulate a later account, and expired sessions still clear private UI.
- Catalog warning canaries and configuration text do not appear in the rendered notices. Recommendation cards omit scores/signals and technical ranking explanations, while keeping useful preference reasons and content cautions. Unknown ratings remain unconfirmed rather than being presented as safe. DNA retains accessible preference values without mislabeling them as title counts.
- Workflow copy keeps title/image matches tentative, clarification actionable, timeouts honest, and unavailable analysis distinct from a successful identification. Focused AI regressions preserve ranking signals, spoiler boundaries and content gates.
- Library search matches the displayed title and supplied alternative titles, including mixed-case/trimmed Latin text and Japanese aliases, while respecting the selected reading-status filter. Detail aliases are factual supplied metadata. Source-specific links, footer provider credit, spoiler disclosure and privacy/terms copy remain present.
- Cover failure is associated with its failed URL. A different URL loads successfully without remounting the enclosing title; missing/failed covers retain a title-specific accessible fallback.
- Inspected generated screenshots of the mobile title/alias dialog, mobile image help and desktop DNA. Text fits, uncertainty and rating labels remain readable, and the modal controls are usable. The focused suites also assert no document overflow at 1440, 768 and 390 pixels. Screenshots are under `/tmp/obsessia-reader-review-copy/`; fixtures do not establish live provider quality or artwork licensing.

## Independently executed evidence

All commands used isolated generated output outside repository source files.

- Playwright `request-errors.spec.ts` and `cover-recovery.spec.ts`: **8 passed**. Covers error-body sanitization, retries, malformed JSON, transport failure, validation/throttling/auth messages and changed-URL recovery.
- Playwright `catalog-copy.spec.ts`, `recommendation-copy.spec.ts`, `discovery-copy.spec.ts`, `library-aliases.spec.ts`: **14 passed**. Includes diagnostic canaries, outage/empty/restricted recovery, content cautions, alias filtering and multi-viewport rendering.
- Playwright `ownership.spec.ts`, selected with `late discovery|expired auth|content opt-outs`: **6 passed**. Exercises account isolation, expiration and serialized restrictions after the transport changes.
- `PYTHONDONTWRITEBYTECODE=1 .venv/bin/python -m pytest backend/tests/test_ai_discovery_copy.py backend/tests/test_ai_ranking_copy.py backend/tests/test_ai_workflow.py -q -p no:cacheprovider`: **42 passed in 3.31 seconds**.
- Independent ranker probe confirmed the initial saved/seen wording finding. After correction, the expanded ranking-copy suite passed **6 tests in 0.02 seconds**, and the final recommendation-copy browser regression passed **2 tests in 1.8 seconds**. These are targeted reruns, not additional full suites.

Browser commands used `E2E_PORT=5196`, the repository Playwright configuration, `--reporter=line`, and output paths `/tmp/obsessia-reader-review-errors`, `/tmp/obsessia-reader-review-copy` `/tmp/obsessia-reader-review-security` and `/tmp/obsessia-reader-review-final`.

Lead reports the full browser suite **88 passed** before the final legacy-wording assertion, latest backend **150 passed / 89% coverage** after the wishlist/seen cases, and production build plus ranking/DeepEval gates passed. Those broader results were not rerun by this reviewer. Lead also verified 35 live homepage cards, zero developer-note sections and no overflow at three widths; evidence is under `.runtime/reader-polish/`. Independently inspected its `live-home-390.png`: real cover rows, headings and linked footer credit remain readable, with no developer-note panels visible. Two shelf bodies are blank in that screenshot, so it alone is not evidence that every card was painted; the 35-card count is the lead’s separate runtime observation. No external model, search or vision service was exercised, and no claim is made about remote CI, live semantic coverage or exhaustive provider retrieval. Only this assigned report was edited; no implementation, Git operation or additional agent was used.
