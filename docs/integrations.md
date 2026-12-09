# Catalog and discovery integrations

Implementation and source inspection date: 2026-12-04. Provider metadata is never seeded into the running application. Test fixtures are synthetic and remain under tests. No dependency or source import crosses into the sibling MangaUpdates repository.

## MangaUpdates: normal no-key provider

Obsessia uses the official Python MCP client, including initialization and `call_tool`, over a retained stdio or Streamable HTTP session. The adapter was checked against the actual sibling `../mangaupdates-mcp/README.md`, `docs/tools.md`, `src/mangaupdates_mcp/models.py`, `server.py`, and `examples/client.py`. It invokes:

- `discover_series({request: {search, search_type, genres, categories, publication_types, page, per_page, ...}})` for both title and lexical description search.
- `get_series({series_id: integer})` for fresh identity/detail verification. Results use `record`; searches use `results[].record` and `next_page`.

The sibling remains independently installed and versioned. Obsessia neither modifies it nor imports its package. Its MIT code license does not license manga metadata or cover art. Sources retain “Data provided by MangaUpdates.” Covers are upstream links, not copied assets or a representation that Obsessia owns their rights. [Provider repository and policy references](https://github.com/DaniellaMarchevska05/mangaupdates-mcp).

### Configuration

| Environment variable | Behavior |
| --- | --- |
| `MU_MCP_URL` | Explicit MCP HTTP URL; takes precedence over stdio. Blank means use local configuration. |
| `MU_MCP_COMMAND` | Explicit executable, invoked without a shell. |
| `MU_MCP_ARGS` | JSON array of executable arguments, default `[]`. |
| `MU_MCP_PROJECT` | Independent project location. Blank/unset auto-detects `../mangaupdates-mcp` relative to the Obsessia checkout. |
| `MU_MCP_HOST_HEADER` | Optional deployment-controlled Host header for trusted internal HTTP transport only. No user request headers are forwarded. |

Local auto-detection uses `uv run --frozen --project /absolute/path/to/mangaupdates-mcp mangaupdates-mcp`. `uv` is found on PATH or in `~/.local/bin/uv`. Missing checkout/executable reports unconfigured; startup/tool failures report unavailable, without fictional fallback records.

The inspected sibling restricts HTTP Host to localhost/loopback. An internal Docker deployment can use `MU_MCP_URL=http://mangaupdates:8000/mcp` and `MU_MCP_HOST_HEADER=localhost:8000`. This is a fixed operator configuration for the trusted internal service, not an arbitrary proxy feature. Sibling source remains unchanged. Actual Docker networking has not been exercised by the AI/catalog tests; header propagation has an isolated regression.

### Bounds, content controls, and pagination

One retained MCP process keeps the provider's shared rate limiter/cache alive. A task owns entry and exit of the SDK's anyio contexts. Calls queue serially per provider, at most 32 queued, with bounded call/initialization/shutdown deadlines. Distinct retrieval branches/providers run concurrently. Cancellation does not reuse an SDK context from another task.

Each MangaUpdates search branch scans at most two pages of 25, following `next_page` even after an empty locally filtered page. BL is the union of separate Yaoi and Shounen Ai requests, never their implicit intersection. Branches interleave before limiting results; exact title/alias matches are promoted before truncation. Empty browse requests use recent additions without a vote-based ordering. Hidden-gem discovery asks for at most 100 observed votes; the ranking label describes this heuristic, not verified quality or obscurity. Additional pages are reported as potentially available.

Editorial home shelves use a separate `CatalogService.editorial(shelf_id, limit=24)` seam: `shoujo` (Shoujo), `bl` (Yaoi OR Shounen Ai), `historical-romance` (Historical AND Romance), `josei-romance` (Josei AND Romance), and `fantasy-adventure` (Fantasy AND Adventure). These canonical genres and the Doujinshi exclusion were verified through the sibling server's real `list_genres` and `discover_series` MCP tools. Native `list_reading` ordering worked in live probes and supplied comparable `record.rank.lists.reading` counts; the documented `rank` ordering failed both with and without the genre exclusion, so it is not used. Shelves merge by descending observed reading-list counts, preserving native order for ties; missing counts follow measured counts with a warning. This is provider-list popularity, not an editorial quality score or a promise of current trending status. No iconic titles or metadata are seeded.

Each editorial branch requests 50 records and follows at most one further page when local validation leaves fewer than 50 distinct eligible candidates: at most two MCP calls per shelf, or four for the BL union. Doujinshi is excluded natively by genre and locally by genre/publication type. Historical romance additionally excludes canonical Harem, Martial Arts and Shounen tags, both natively and locally, to keep the hook romance-focused; Action alone is not excluded, and other shelves retain their original cohorts. One actual snapshot must contain every required genre; combining incomplete snapshots cannot fabricate an intersection. All snapshots merge before API content filtering, retaining stricter rating evidence and attribution. Successful candidate pools are cached for five minutes under only five fixed shelf keys; concurrent same-shelf requests share retrieval, returned objects are detached, and failed/partial retrieval is not cached. The API requests up to 200 candidates, applies the effective saved/default content policy, then truncates for display. Catalog sources and per-title attribution remain in metadata; the interface credits MangaUpdates once in plain text in its footer, without outbound MangaUpdates links in title sources or synopses. Other publisher/provider links and cover images remain available.

MangaUpdates supplies no authoritative safe-content rating. Absent explicit Adult/Hentai/Smut genre evidence, classification is **unknown**, including BL titles. Web browsing includes unrated titles by default for anonymous visitors and accounts without a saved taste record, while known adult content remains off. Saved filters are preserved, including an explicit unknown-content exclusion; partial saved records and direct domain callers retain the conservative `TasteProfile` defaults. Unknown and adult controls remain separate: unknown requires `allow_unknown`; erotica/explicit require `allow_adult`. The interface explains the unrated-content setting. The API independently filters all responses; the workflow and pure ranker also enforce controls. A missing rating never means safe content. Dislikes operate on available provider tags, not an assurance that untagged themes are absent.

## MangaDex: inspected reuse, optional only

The following GitHub implementations were inspected directly, including source, manifests, repository trees, and commit IDs. Directory listings were used for discovery, not as evidence of licensing or security.

| Implementation | License evidence and reliability | Decision |
| --- | --- | --- |
| [mrfentmen/mangadex-mcp](https://github.com/mrfentmen/mangadex-mcp/tree/8b74b3ee510b005d7c172f9c182669402e5b3c76) | [Manifest](https://github.com/mrfentmen/mangadex-mcp/blob/8b74b3ee510b005d7c172f9c182669402e5b3c76/package.json) declares MIT; repository has no LICENSE file and GitHub's license field was null. Source emits formatted text, loses content rating/cover metadata, lacks request timeout/retry/rate-limit handling. `get_manga` indexes an object response as an array. No automated test script found. | Reuse only an explicitly installed/configured server's `search_manga` through MCP, then verify candidate UUIDs against official metadata. No vendoring, auto-install, or claim that all server capabilities work. |
| [kenhendricks00/mangadex-mcp](https://github.com/kenhendricks00/mangadex-mcp/tree/423fa280beaf5f007e9c316411dab9d9bd20fe99) | No license file or manifest license declaration found. Includes chapter CBZ/PDF export and a smoke script. | Not copied or integrated. Chapter downloading/export is outside Obsessia's catalog scope. |

Set `MD_MCP_URL`, or `MD_MCP_COMMAND` with JSON `MD_MCP_ARGS`, only after separately installing and reviewing the chosen implementation. The supported search schema is `search_manga({title,limit})`, with bracketed MangaDex UUIDs in its text response. Other implementations are not assumed compatible. A downstream operator should resolve licensing/package-provenance questions before distributing that server; Obsessia distributes none of its code.

Search returns at most eight candidate UUIDs. Obsessia verifies each using `https://api.mangadex.org/manga/{uuid}?includes[]=cover_art`, a 12-second HTTP timeout, and spaced requests. The adapter does not invoke chapter tools. It maps authoritative `contentRating`, language-derived publication kind, tags, aliases and linked cover metadata; missing rating/vote counts remain absent. It does not interpret formatted stars or follower counts as ratings. Empty browse is explicitly unavailable in this MCP implementation. No production MangaDex MCP server was installed/run during this work; protocol-shape and verification tests use controlled responses. [Inspected API adapter](https://github.com/mrfentmen/mangadex-mcp/blob/8b74b3ee510b005d7c172f9c182669402e5b3c76/src/api.ts).

## Identity, attribution, and retention

Normalization sanitizes HTML display text and HTTP(S) links, preserves Unicode aliases and source attribution, and rejects malformed identities/non-finite ratings. Exact source IDs merge. Cross-provider alias merging requires at least two strong normalized alias matches, equal known year/kind, and no contradictory IDs from the same provider. A single shared title never establishes identity. Merges retain all source references and the most restrictive available content classification; absent classification is never upgraded to safe by guessing.

Catalog snapshots use a process-local LRU of at most 256 records, expiring after 300 seconds, cleared on shutdown. There is no bulk provider mirror. Library/collection persistence belongs to the API and stores only user-referenced snapshots with attribution. Uploaded images are neither cached nor written to disk by image analysis. Conversation transcript/intent persistence is user-scoped API database storage, not a global in-memory graph checkpoint.

## Discovery graph and persistent handoff

The compiled LangGraph has real nodes/edges: parse → parallel title/description retrieval → joined verification → rank → respond. Empty verification routes through one fallback refinement/search pass and returns to retrieval. Clarification exits without fetching. The graph permits at most three concurrent retrieval/verification operations, at most two query terms per branch, six detail verifications per round, two rounds and 16 graph steps. A 180-second total deadline yields an honest unavailable result. The API's outer deadline must leave time for graph completion and resource cleanup.

Deterministic parsing recognizes canonical lexical genres/tropes, quoted titles and scoped negative clauses. Unsupported exclusions request clarification rather than silently proceeding. Negative BL does not select positive BL; positive clauses after “but” are preserved. Effective query exclusions union with every stored dislike without dropping either when the persisted profile is at its field limit. New substantive queries reset conversational intent; “more”, “another”, “without”, and similar refinements preserve it.

`DiscoveryResult.memory` holds the effective `ParsedQuery.model_dump()` and is excluded from public serialization by the shared domain. API storage persists it as thread intent and supplies `{role: "discovery_state", plan: saved_intent}` in history. The engine validates this plan defensively. A compact `{role: "feedback", signals: {title_id: signal}}` entry preserves room for transcript context. The same contract works after constructing a new engine/process; no user-state cache exists. Tests exercise more than twelve turns and exclusion of memory from response serialization. The legacy `state_handoff(query,result,history)` helper also returns a serializable envelope, but the normal API uses `result.memory`.

Verification refreshes catalog detail and checks exact identity, attribution, category, explicit query genres, feedback suppression, adult/unknown controls and dislikes. Provider/model/search text cannot bypass these checks. Search leads and vision hypotheses never become invented catalog records. Title-finder/image responses say “candidates”, not confirmed identification.

Pure `rank_titles` assigns transparent contributions: genre overlap up to 3, trope overlap up to 4, settings/archetypes up to 2 each, positive feedback 1.5, unseen/seen novelty ±2 times the configured novelty weight, and a small vote-supported rating contribution. Hidden-gem mode adds a decreasing vote-count contribution only when votes exist. Dislike/not-interested/dropped suppress before scoring. Workflow retrieval can add up to 2 times lexical overlap or actual cosine similarity. These are engineering ranking weights, not percentages, enjoyment probabilities, or calibrated predictions. Spoiler-safe explanations use user-requested tags, not synopsis/review text.

## Optional structured models, OCR, search, and vectors

| Variables/capability | Requirements and behavior |
| --- | --- |
| `AI_BASE_URL`, `AI_API_KEY`, `AI_MODEL` | OpenAI-compatible `/chat/completions` with JSON-schema response format. Model name plus key or explicit base URL enables parsing. A custom local endpoint may need no key. Blank base URL uses the OpenAI URL only when other settings explicitly enable it. |
| `AI_VISION_MODEL` | Same endpoint/key rules; actual image bytes are supplied to a vision model. Independent from text-model configuration. |
| `ocr` | Real local `tesseract` executable on PATH and English language data. No API key required. |
| `SEARCH_MCP_URL`, or `SEARCH_MCP_COMMAND` + `SEARCH_MCP_ARGS`; `SEARCH_MCP_TOOL` | Optional read-only search MCP, tool default `search`. Input `{query}`; expected JSON/structured output `{results:[{title,url}]}`. Incompatible providers report unavailable. URLs are leads, not catalog evidence, and are not fetched. |
| `AI_EMBEDDING_MODEL` | Real `/embeddings` calls using `AI_BASE_URL`/`AI_API_KEY`. Enables semantic candidate retrieval; no hash/random vectors. |
| `QDRANT_URL`, `QDRANT_API_KEY` | Optional Qdrant vector query over the bounded current candidates, using actual embedding vectors and COSINE distance. Qdrant alone does not enable semantic capability. |

Structured model parsing may suggest only grounded user-text terms; it cannot change safety controls, modes or exclusions. Model failures fall back to deterministic lexical parsing. Prompt/image text is not logged. Real provider token usage goes to `record_model_usage`; cost is unknown unless the deployment supplies pricing. Fixed operation names instrument graph, catalog and embedding/model work.

Image validation checks bytes, declared MIME, PNG/JPEG/WebP format, 5 MB maximum and 20 megapixels maximum. OCR runs `tesseract stdin stdout --psm 11 -l eng` without a shell, with an eight-second deadline; cancellation kills and reaps it. No temporary image files are created. Empty OCR and empty visual evidence abstain. OCR handles visible text, not semantic recognition of manga panels. English OCR and ambiguous/no-text art remain limitations.

Image identification keeps observed text, visual description, user context and model title hypotheses separate; it does not concatenate them into ordinary title-finder intent. Only the user's query supplies exclusions, relationship intent and requested genres. An explicit Smut clue requires catalog support but never enables adult content. The small deterministic clue vocabulary recognizes age direction from user text and glasses from visual descriptions, binding glasses to a subject only when the phrase is clear. Negated clues do not supply positive evidence. Other contextual details use short literal phrases; this is not unrestricted semantic panel recognition. Minor trailing-letter typos in older/younger immediately before person nouns are tolerated.

Canonical category names are resolved through the sibling MCP's `search_categories` with supported `per_page=25`; broad lookup hits are checked for exact concept identity before becoming filters. Category lookup failure retains description-search fallback. One request makes at most three category lookups, nine separate one-page searches (three OCR, three hypotheses, three contextual), and eight detail reads, with concurrency three and a single 175-second deadline covering analysis and queue waits. These image-only seams do not change ordinary search, discovery or browsing page budgets. Missing aliases/tropes in summaries can proceed to bounded detail hydration. An unknown summary rating can be resolved by fresh authoritative detail in this image path; known restricted evidence is retained, common deduplication policy is unchanged, and final content/dislike controls still apply.

Only an exact refreshed title/alias match to observed text, or refreshed catalog support for the supplied contextual clues, can retain a candidate. A model guess matching an existing title is insufficient by itself. Requested genres are checked locally; known incompatible relationship tags and novel media are rejected. Candidate ordering uses observed-title, user-context, visual-feature and requested-genre evidence weights, never popularity, novelty or reader preferences. Explanations keep context distinct from visual observations and do not expose synopsis excerpts by default. Every result remains an unconfirmed candidate: catalog existence and matching character tags do not establish that the uploaded panel depicts that work. Analysis unavailability, catalog failures, timeouts, policy exclusions and unsupported matches have distinct reader-facing outcomes. Raw prompts/images remain absent from telemetry. No new dependency or public HTTP/domain contract was required.

Embedding retrieval handles at most 24 eligible candidates and 8,192 vector dimensions, using title/alias/tag metadata rather than plot synopses. Without configured embeddings, ranking uses explicitly labeled lexical token overlap. Failed embedding calls fall back to lexical overlap. With embeddings but unavailable Qdrant, actual cosine similarity is calculated locally. Semantic retrieval covers the bounded fetched candidates, not an indexed full catalog.

Each Qdrant request uses a unique `obsessia_ephemeral_*` collection containing only vectors and opaque title IDs. A bounded cleanup runs on success, failure and cancellation. Cleanup failures are both warned and logged even when query fallback succeeds. A hard process crash or unreachable Qdrant can leave collections: deployments must periodically remove stale collections with this prefix. There is no claim of guaranteed deletion after remote failure and no permanent catalog index.

## Verification scope

Owned tests cover normalization/dedup/attribution, separate content controls, weighted rank signals, actual stdio MCP transport/lifecycle, the Docker Host header seam, saturated shutdown/initialization cancellation, paging after empty pages, BL union, provider schema failures, live LangGraph branches/fallback/detail filtering, persistent state, OCR/vision exclusions, structured-model response grounding, lexical/embedding strategies, real in-memory Qdrant cosine/query/deletion and failed cleanup warnings.

Real local Tesseract tests use an original rendered text card and a blank image. They are OCR plumbing tests, not a manga-panel identification benchmark. A real no-key graph smoke on `"ナルト"` completed through the independent MangaUpdates MCP and returned Naruto (`mu:17360452316`) first with verified source evidence. This is one smoke case, not an accuracy estimate. Lead-owned `evaluation/` records any broader live catalog measurements independently.

Initial integration validation did not configure a paid model, production vision, search MCP or remote Qdrant service. Later bounded image-identification reproduction with real vision and catalog access is performed and recorded separately by the lead; a single supplied panel is not an accuracy benchmark. Controlled provider/workflow tests cover these optional paths, but general live reliability remains unmeasured. No extra Python dependencies beyond the agreed manifest were required. Tesseract is an optional system dependency installed/packaged by the lead.

```sh
.venv/bin/pytest -q backend/tests/test_ai* backend/tests/test_catalog*
.venv/bin/ruff check backend/app/ai backend/app/catalog backend/tests/test_ai* backend/tests/test_catalog*
.venv/bin/ruff format --check backend/app/ai backend/app/catalog backend/tests/test_ai* backend/tests/test_catalog*
```
