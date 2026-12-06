# Independent editorial catalog review

Status: **approved within the editorial catalog scope**, 2026-12-04, after author readiness and the frozen historical-romance refinement. No remaining actionable blockers found. This is not approval of the API route, which this reviewer authored, or a release/merge approval.

## Findings and resolutions

- **Resolved P2: obsolete unknown-rating warning.** `backend/app/catalog/service.py:18` now describes missing authoritative ratings and effective user settings, rather than incorrectly saying all unknown titles are hidden by default. Verified in code, catalog tests and live responses. BL remains independent of adult classification.
- **Verified lead-requested historical refinement.** `backend/app/catalog/editorial.py:25` and `:95` exclude Harem, Martial Arts and Shounen both in the native request and locally, only for historical-romance. Action remains eligible. A conflicting duplicate snapshot cannot erase exclusion evidence. Three parameterized regression cases pass; the refreshed live cohort contains Otoyomegatari, Kusuriya no Hitorigoto, Bride of the Water God, Shinobi Life, Bokura no Kiseki, Chang Ge Xing and The Fantasie of a Stepmother.

## Contract and correctness evidence

Read the actual sibling MCP `models.py`, `service.py`, `server.py` and `docs/tools.md` without editing or importing that repository. `SeriesQuery` supports genre AND, excluded genres, `list_reading`, 50-record pages and sequential pagination; it rejects unsupported fields. There is no negative publication-type parameter. Native genre exclusions therefore supplement local Doujinshi type exclusion.

- The five fixed mappings are Shoujo; Yaoi OR Shounen Ai; Historical AND Romance; Josei AND Romance; Fantasy AND Adventure. Each AND requires one actual snapshot containing every required genre. Merging incomplete snapshots cannot manufacture eligibility.
- BL branches are globally sorted by observed `rank.lists.reading`. Missing/malformed counts follow measured counts with a warning; zero is a valid observation. Duplicate conflicting counts use the lower observation. Ties retain provider encounter order. This establishes ordering within the bounded retrieved candidates, not an exhaustive catalog ranking.
- All observed snapshots participate in deduplication before eligibility/output truncation. Same-provider distinct IDs do not merge on title similarity. Sources remain attributed; Adult/Hentai and Smut evidence retain explicit/erotica classification across duplicate snapshots. Missing ratings remain unknown, and BL tags do not establish adult classification.
- At most two 50-record pages per branch: two MCP calls for a single-branch shelf, four for BL, twelve across a completely cold five-shelf homepage. No detail crawling or silent alternate-provider replacement. Locally empty pages can advance within that budget. Provider failures preserve successful branches, expose generic warnings and are not cached as successful pools.
- `service.py:172–204` uses five fixed cache keys, five-minute TTL, detached full pools, per-shelf miss coalescing and the existing semaphore. Different caller limits and mutations cannot truncate or poison later cached responses. Effective user policy remains outside this cache. Cancellation propagates, releases the shelf lock, does not cache partial work and permits immediate retry; independently exercised.

## Accepted bounded-coverage limitation

`service.py:202–203` truncates the merged candidate pool to at most 50 before API content filtering. An independent adversarial fixture with 50 high-ranked adult Yaoi records and 50 lower-ranked unknown Shounen Ai records reproduced an empty adult-disabled result despite eligible candidates lower in the cached pool. `has_more` remains true. This is a coverage limitation, not a content-gate bypass; the agreed bounded semantics do not promise a full shelf under every preference combination. No broader crawling is requested.

The observed production snapshot is populated: `.runtime/editorial-live.json` records 32 default-visible BL titles among its first 50 candidates; `.runtime/editorial-historical-refined.json` records 43 for the refined historical cohort. The older historical entry in `editorial-live.json` predates the refinement and is superseded. Independent browser requests against the restarted live preview returned 24 eligible titles for each shelf and rendered seven per homepage row with `allow_adult=false`. These are snapshot checks, not guarantees about future provider metadata or authoritative safety ratings.

## Validation and scope

Independently ran:

```sh
PYTHONDONTWRITEBYTECODE=1 .venv/bin/python -m pytest backend/tests/test_catalog_integrations.py backend/tests/test_catalog_editorial.py -q -p no:cacheprovider
```

**41 passed in 0.72 seconds.** Additional in-memory cancellation/retry and saturated-BL probes passed, with the latter confirming the limitation above. Live browser verification confirmed the refined historical exclusions, all five populated shelves, no returned explicit/erotica records under the default adult gate, linked provider credit and no browser exceptions.

Only review reports were edited. No catalog/API implementation, sibling repository, Git operation or additional agent was used. Herdr environment variables are absent; findings and completion are relayed through lead as instructed. Lead's full-suite and CI results remain separate evidence.
