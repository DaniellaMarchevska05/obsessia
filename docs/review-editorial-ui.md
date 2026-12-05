# Independent editorial UI review

Status: **approved within the editorial UI scope**, 2026-12-04, including the final focused-view polish and compact footer copy. No remaining actionable blockers found. This excludes the reviewer's own API implementation and does not approve release/merge or replace final CI.

## Findings and resolution verification

- **Resolved P3, identified by lead — focused shelf spacing.** `frontend/src/App.tsx:440` now uses `back-to-browse`; `frontend/src/style.css:1059` supplies the shared spacing. Independent browser measurements found exactly **8px** between Back to browse and the search input for all five shelves at 320, 390, 768 and 1440 pixels.
- **Resolved P3, identified by lead — repeated focused heading.** `frontend/src/App.tsx:556` retains a named results region and right-aligned count, while omitting the duplicate focused H2. All twenty shelf/width combinations have exactly one heading bearing the shelf name, an H1, and a named 24-card region. Returning home restores all five headings and 35 cards.
- **Final copy verified.** `frontend/src/App.tsx:674` renders exactly “Metadata: MangaUpdates” in the footer credit, with the MangaUpdates link intact. A final intercepted browser check confirmed both MangaUpdates and another provider's source-specific title links remain; the repeated title attribution sentence and deleted footer explanation are absent.

## Independent checks completed

Read `CatalogShelves.tsx`, relevant `App.tsx` navigation/hydration paths, `api.ts`, `requests.ts`, `Cover.tsx`, `TitleDialog.tsx`, styles and existing shelf/bootstrap/ownership tests. Used the browser-acceptance and interface-guidelines review skills plus the repository design system; made no frontend edits.

- Intercepted Chromium checks at **320, 390, 768 and 1440 pixels** observed exactly five initial catalog requests with distinct shelf IDs, no general homepage catalog fetch, default unknown inclusion and adult exclusion, and seven cards per row. View all retained the selected cohort; submitted search and category changes removed the shelf parameter. Existing author tests additionally cover independent shelf retry.
- Long historical headings and their View all controls did not overlap at those widths; document width stayed within the viewport. Horizontal row scrolling is local to the shelves. Initial fixture screenshots are `/tmp/obsessia-editorial-{320,390,768,1440}.png`; they exercise cover fallbacks. Final focused screenshots are `/tmp/obsessia-editorial-final-focus-{320,390,768,1440}.png`; they verify the repaired layout and predate only the final footer sentence deletion.
- Separate adversarial browser probes used successfully loaded image fixtures and held the BL response pending. Both anonymous opt-out and login to an account with saved `allow_unknown=false` immediately removed existing artwork, issued five restricted shelf requests, and rejected the late old response. A DOM mutation observer saw no artwork reappear. Both probes had zero browser exceptions. Code inspection confirms session/policy remount keys and request generation invalidation guard these transitions.
- Independently exercised the restarted live preview: five successful shelf responses, 24 returned titles each, 35 homepage cards, all with adult disabled; refined historical titles matched the author's evidence. Geometry passed at **1440, 768 and 390**. Screenshots `/tmp/obsessia-editorial-live-{1440,768,390}.png` captured layout while covers were loading. For actual cover rendering, independently inspected lead's refreshed `.runtime/editorial-{1440,768,390}.png`: aligned rows, readable headings, no page overflow and the refined historical cohort. Those screenshots predate only the final footer copy deletion.
- Opened a real title dialog: the provider-name MangaUpdates link and footer metadata link remained, while the repeated “Data provided by” sentence was absent. No browser exceptions occurred in the live check. Synopsis remains behind its spoiler-labeled disclosure. The final footer-only fixture check then verified the latest copy and both source links again.

## Evidence boundaries

Independent verification comprises the scripted browser assertions above, including twenty final focused shelf/width combinations, two delayed-response artwork probes, a live catalog pass and the final footer/detail check. An initial count-alignment assertion expected a particular computed CSS keyword; Chromium serialized it differently. Replacing that assertion with actual right-edge geometry passed across every viewport; no implementation defect was indicated.

Author/lead reported evidence, not suites rerun by this reviewer: **64 frontend tests before the focused polish**, **12 focused tests and build after polish**, and **132 backend tests with 89% coverage**. Final full frontend CI is pending the lead's final commit. No claim is made that unrated metadata is verified safe or that View all provides exhaustive upstream coverage; see the catalog review's bounded-candidate caveat.

Only the two assigned review reports were edited. Lead relays coordination; no frontend implementation, Git operation or additional agent was used.
