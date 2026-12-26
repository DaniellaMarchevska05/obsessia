# Obsessia

Find your next obsession.

A personal manga, manhwa and manhua discovery platform with first-class BL discovery, a reading library, visual collections, and grounded recommendations.

Homepage shelves scroll through their fetched titles. Open a category with View all, then use Load more to keep browsing beyond the first batch.

## Run locally

Requires Python 3.12+, [uv](https://docs.astral.sh/uv/), Node 22+, and Git. PostgreSQL is the deployment database; SQLite lets you try the full app without running additional services.

```sh
git clone https://github.com/DaniellaMarchevska05/obsessia.git
git clone https://github.com/DaniellaMarchevska05/mangaupdates-mcp.git
cd mangaupdates-mcp && uv sync --frozen && cd ../obsessia
cp .env.example .env
./scripts/dev.sh
```

Open **http://127.0.0.1:5174**. API docs: **http://127.0.0.1:8010/docs**. Keep the two repositories as siblings, or set `MU_MCP_PROJECT` to the absolute MCP checkout path. The app starts the real, independent MangaUpdates MCP server over stdio and reuses its connection, cache and rate limiter.

Browse immediately without an account; create one to save your library and preferences. No model key is needed for catalog search, library/collection management, deterministic conversational retrieval or ranking. New visitors see unrated titles by default, while known adult content stays off. Use **Content controls** to hide unrated titles; existing saved restrictions are preserved. These settings are separate from BL preferences. MangaUpdates does not supply authoritative safe-content ratings; the app does not infer them from BL tags.

For optional free screenshot text recognition, install Tesseract (`brew install tesseract` on macOS, `apt-get install tesseract-ocr` on Debian/Ubuntu). Vision-based panel interpretation needs a separately configured compatible model. Neither path claims a certain identification from an uncertain image.

## What works

- Start with popular shoujo, BL, historical romance, josei romance and fantasy/adventure shelves. Search real catalog records, alternative titles, manga/manhwa/manhua categories and bounded low-vote discovery.
- Save reading status, chapter progress, 1–10 ratings, favorites, dropped titles and wishlists; edit visual collections.
- Set preferred/disliked tropes, genres, settings, character archetypes and dealbreakers independently of content permissions.
- Get personalized ranked candidates with grounded explanations. The ranker combines weighted metadata, reading history, feedback and novelty; scores are **ranking signals, not match probabilities**.
- Use conversational discovery and a forgotten-title finder with a bounded LangGraph workflow, parallel retrieval, verification and fallbacks. User-scoped conversation history persists in the database.
- Search from a screenshot with optional OCR or configured vision, plus any story clues you remember. Image and text evidence guide candidate retrieval; uncertain artwork can return no match rather than a claimed identification.
- View Reading DNA calculated from actual reading history. Empty histories stay empty.
- Keep synopses hidden until opened and generate default explanations from requested metadata rather than plot text.

Optional integrations are explicitly reported through `/api/capabilities`. Configuration is not proof of provider health. See [integration research](docs/integrations.md) for MangaDex MCP evaluation and supported optional model/search/vector paths. No catalog mock or fictional title database is used in the production application.

## PostgreSQL and Docker

For a local PostgreSQL instance, set `DATABASE_URL=postgresql+asyncpg://USER:PASSWORD@HOST:5432/obsessia` before launch. Startup creates missing tables and applies the locked, transactional `username_registry_v1` backfill once. Back up the database before upgrading, stop old API writers, then start the updated API; do not mix old and new authentication versions during this migration. Existing accounts, sessions and reading data are retained. Unique existing names are reserved for their owners; accounts sharing a name choose a unique username on their next sign-in. See [username migration details](docs/usernames.md).

For Docker, retain the sibling `mangaupdates-mcp` checkout, set a random URL-safe `POSTGRES_PASSWORD` in `.env`, then:

```sh
docker compose up --build -d
```

Open **http://localhost:3000**. PostgreSQL and MCP are private to the Compose network. Only the web service is bound to loopback. `docker compose down` stops services without deleting the database volume. The optional `semantic` and `telemetry` profiles start Qdrant and an OpenTelemetry collector; see [operations](docs/operations.md).

Use HTTPS, `COOKIE_SECURE=true`, and exact `ALLOWED_ORIGINS` when deploying beyond localhost. One API worker is the supported MVP topology so process-local rate limits and provider queues remain coherent. No paid infrastructure is required or provisioned.

## Validation

Run the complete local validation sequence, including Python checks, evaluation gates, the frontend build and browser flows, with `./scripts/check.sh` from the repository root. For a faster targeted run, use the individual commands below.

```sh
uv sync --frozen --group evaluation
uv run --group evaluation pytest -q
uv run --group evaluation ruff check backend evaluation scripts
uv run python -m evaluation.run --gate
DEEPEVAL_TELEMETRY_OPT_OUT=YES uv run --group evaluation python -m evaluation.deepeval_gate
npm --prefix frontend ci
npm --prefix frontend run build
```

See [evaluation instructions](docs/evaluation.md) for browser tests, live catalog probes, screenshot fixtures and Langfuse experiments. CI gates unit/integration tests, ranking constraints, DeepEval checks, the production frontend build, Playwright flows and container builds. Live external calls are opt-in and never silently substituted with fixtures.

## Architecture and limitations

[Architecture](docs/architecture.md) · [Operations and security](docs/operations.md) · [Evaluation](docs/evaluation.md) · [Integration research](docs/integrations.md) · [Design system](docs/design-system.md) · [Catalog pagination](docs/catalog-pagination.md) · [UI audit](docs/ui-audit.md) · [Delivery evidence](docs/delivery.md)

The MVP is a discovery and personal tracking tool, not a chapter reader. It does not scrape chapters or promise licensed reading availability. Catalog metadata, external cover images and provider uptime remain upstream concerns. Provider attribution stays attached to every title; cover rights belong to their owners. No external covers are bundled in the repository. The editorial evaluation sample is small and must not be interpreted as population-wide quality evidence.

There is no email verification/password recovery service, social sharing, billing, production hosting, or scheduled catalog crawl. Model/vision, search, Qdrant and Langfuse require explicit configuration; missing credentials are reported rather than simulated. Intermediate graph execution is not resumed after a server crash; persisted user conversation history is reused on the next request.
