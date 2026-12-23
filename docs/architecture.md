# Architecture

Obsessia is a React/TypeScript application served by Vite during development and nginx in Docker. A FastAPI application owns authentication, user records, catalog access and discovery. Provider adapters stay independent of user storage and ranking.

```mermaid
flowchart LR
  UI[React reading room] --> API[FastAPI]
  API --> DB[(PostgreSQL / local SQLite)]
  API --> Graph[LangGraph discovery]
  API --> Catalog[Unified catalog]
  Graph --> Catalog
  Graph --> Rank[Deterministic ranker]
  Graph --> Optional[Optional OCR / model / retrieval]
  Catalog --> MU[Independent MangaUpdates MCP]
  Catalog --> MD[Optional existing MangaDex MCP]
  API --> OTEL[Opt-in OTLP / Langfuse]
```

## Boundaries

`backend/app/domain.py` is the provider-independent contract. Each title contains its source identities, public provider URLs and attribution. `catalog/` handles MCP connections, transport lifecycle, pagination budgets, normalized records and conservative deduplication. `ai/` handles query intent, orchestration, optional model/retrieval calls and ranking. `storage.py` uses SQLAlchemy's async engines with PostgreSQL in deployment and SQLite for local trials. API authentication, validation and ownership checks never depend on an LLM.

Browser catalog requests use an opaque continuation into a bounded, transient cursor store. A batch advances provider pages while preserving filtered buffers, duplicate tracking and replayable results. Query, effective profile and session bindings prevent a continuation from crossing browsing contexts. AI retrieval retains its existing independent request budgets. See [progressive catalog browsing](catalog-pagination.md) for caching, expiry and multi-worker requirements.

User accounts, hashed sessions and owner-scoped JSON records are persisted. Library entries and collections retain snapshots of titles the user explicitly saves so personal records remain usable during provider outages. These are bounded by user actions, not a catalog mirror. Removing a library/collection record removes its snapshot when no other record retains it. Conversations retain a bounded window; uploads are not stored as permanent assets. Provider caches are transient and expire independently of personal records.

## Ranking

Recommendation retrieval mixes a broad bounded pool with up to two independently filtered preferred-genre pools. Empty browse queries use recent additions rather than alphabetical relevance ties. Duplicate snapshots merge conservatively before hard content/disliked-trope/dealbreaker/negative-feedback exclusions run and before scoring. The transparent score is a sum of normalized genre, trope, setting and archetype agreement; positive feedback; novelty/history signals; a capped vote-shrunk rating signal; and an optional low-vote discovery boost. Missing popularity evidence never counts as proof of obscurity. Stable tie-breaks make regression tests reproducible.

This is a heuristic starting point, not a calibrated probability of enjoyment. It needs broader human relevance judgments and prospective user feedback before claiming real-world recommendation quality. Synthetic unit judgments establish implementation properties, not external validity. Optional semantic retrieval contributes candidate similarity when configured, while the metadata safety filter remains authoritative.

## Discovery and memory

LangGraph routes intent into catalog queries, joins bounded parallel retrieval, performs a second retrieval when evidence is inadequate, verifies candidates and applies final ranking. Structured model outputs can assist parsing but are not accepted as catalog facts. Model suggestions need provider-backed candidates. Default explanations use requested metadata and avoid synopsis-based spoilers.

The database stores user-scoped conversation windows and passes them back to the graph. The selected mode and server-side content permissions cannot be changed by model output. Each request starts a new bounded graph execution; durable mid-node checkpoints and crash resumption are outside this MVP.

## Operational choices

One API worker and one persistent connection per provider avoid multiplying upstream rate limits. The independent MangaUpdates MCP supplies its existing retries, spacing and cache. Obsessia caps graph fanout, query count, image sizes, HTTP duration and retained context. Failures produce partial-result warnings or explicit unavailable states.

Application startup registers database, catalog, discovery and password-work resources with a cleanup stack, so later startup failures still close resources already opened. Argon2 calls run in a bounded worker pool; cancelling an HTTP request does not free capacity while its native hash is still running. These bounds are per API process and do not replace deployment-wide request limits.

OTLP and Langfuse are opt-in. Application telemetry emits fixed operation names, latency, success/error counts, token usage and configured cost estimates; it excludes prompts, images, passwords and reading-history payloads. Model prices are configuration: missing prices mean unknown cost, not zero. Zero-model deterministic evaluation runs legitimately report zero model tokens/cost.
