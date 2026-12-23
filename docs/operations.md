# Operations and security

## Configuration

Start with `.env.example`. `scripts/dev.sh` loads it for the backend. Vite receives only the non-secret proxy target; never prefix an API key with `VITE_`. Docker Compose reads `.env`, supplies separate PostgreSQL credential fields and the MCP network URL, and preserves the database volume. SQLAlchemy constructs the database URL with proper escaping, including reserved password characters.

MangaUpdates MCP is an independent sibling checkout, tested against commit `e22ce5853b1b2f34fceb8dc3db5368077c6d074a`. Obsessia neither modifies nor vendors it. Local auto-detection starts `uv run --frozen --project ../mangaupdates-mcp mangaupdates-mcp`. Explicit `MU_MCP_URL` or command/JSON argument configuration takes precedence. Do not put credentials in command-line arguments.

The MCP's HTTP Host allowlist intentionally accepts loopback names. Compose configures the client to send `Host: localhost:8000` over its trusted internal connection. This does not disable upstream Host/Origin checks or expose MCP publicly. Use an authenticated TLS gateway if you make any provider service remotely reachable.

## Optional services

- Qdrant: use the `semantic` Compose profile and the provider/embedding variables described in `integrations.md`. A running vector database alone does not provide semantic embeddings.
- OTLP: use the `telemetry` Compose profile, `OTEL_ENABLED=true`, and `OTEL_EXPORTER_OTLP_ENDPOINT=http://otel-collector:4318` inside Compose. The bundled collector writes summaries to logs; replace its exporter for production retention.
- Langfuse: set `LANGFUSE_ENABLED=true`, public/secret keys, and `LANGFUSE_BASE_URL`. You can point to your own installation. The app does not provision an account or paid plan. Explicit experiment runs upload original synthetic test inputs, not private library data.
- Tesseract: installed in the API container; install locally for free OCR. The default language package is English. Artwork without readable title text usually needs the optional vision path and can still be unidentifiable.

## Authentication and boundaries

Passwords use Argon2. Random session tokens are stored as SHA-256 hashes, expire after seven days, and are invalidated on logout. The cookie is HttpOnly and SameSite=Lax. State-changing HTTP requests require an exact trusted Origin, including API scripts; send an `Origin` header matching `ALLOWED_ORIGINS`. CORS does not grant arbitrary origins access.

Per-user ownership is part of every personal-record key. Resource IDs from another account cannot access its library, collections or conversation history. The app validates JSON, images, content type, dimensions and request byte size; serves provider metadata as text; and does not execute content returned by catalog or search tools. It has request timeouts and process-local rate limits.

Nginx overwrites incoming forwarding headers at the proxy boundary. Uvicorn trusts only peers listed in `FORWARDED_ALLOW_IPS`, which defaults to loopback. For public deployment, configure the actual proxy IP or dedicated proxy network CIDR; do not use `*` on an API reachable by untrusted clients. With the conservative Compose default, nginx is not a trusted forwarding peer and clients share its IP rate-limit buckets, including authenticated clients. Limits separate authentication and general API requests, not individual accounts. Changing a proxy container's IP requires updating trust configuration.

Set `COOKIE_SECURE=true` and HTTPS origins when serving over TLS. Development defaults deliberately support loopback HTTP. Preference arrays are limited to 50 entries, each at most 200 characters, to bound stored and reused input.

The MVP has no email verification, password reset, administrator console or multi-worker distributed rate limiter. An external reverse proxy should enforce TLS, connection/body timeouts and request limits for public deployment. Add database migrations and a backup/restore routine before extending the schema. `create_all` initializes a new schema; it does not migrate an older one.

## Data retention and licensing

There is no bulk import or unauthorized scraping. The app keeps short-lived provider caches and user-requested saved-title snapshots with attribution. External cover images are loaded from provider URLs and not rehosted. Catalog data and cover art are not relicensed by the code. Review the applicable provider terms before a public/commercial deployment, and keep attribution visible.

Uploaded images are processed transiently. A configured remote vision service receives submitted images; the UI explains that capability. No remote model is enabled by default. Local OCR requires no external upload beyond the Obsessia API. Search queries sent to configured search/model providers are subject to those providers' policies. Do not enable provider debug logging containing payloads.

Application telemetry exports an allowlist of operational attributes, fixed operation names or framework route templates, and usage/cost data. Raw URLs, captured headers, SQL, arbitrary metadata and span-link attributes and propagated tracestate are dropped at the exporter. Metric dimensions are allowlisted and exemplars disabled to prevent filtered fields reappearing in samples. Implicit LangSmith graph tracing is disabled within the discovery workflow even if global tracing is enabled; explicit sanitized OTEL/Langfuse observations remain available.

## Delivery pipeline

CI runs on pull requests, pushes to `main`, and manual dispatch. Python lint covers application code, evaluations and maintenance scripts, including the dependency security gate. A separate manually triggered/tagged release workflow publishes immutable commit-addressed containers only after backend, frontend, container and dependency checks have passed for that commit. It does not deploy to paid infrastructure. Configure your own host to pull those containers if desired.

For local verification, `./scripts/check.sh` runs the full deterministic suite and starts its fixture API on port 8001. If `TEST_DATABASE_URL` is set in the shell, tests use that database; point it only at a dedicated disposable test database, never a development or production database.

The dependency job audits the exact Python and npm lockfiles and is also required for releases. Any temporary Python advisory exception is scoped to an exact package version and advisory ID in `security/dependency-exceptions.json`. Expired exceptions, newly fixable advisories and new vulnerabilities fail the check. Full scan results remain available as CI artifacts; warnings are not presented as a vulnerability-free scan. See [the security review](security-review.md) for the current upstream limitation.
