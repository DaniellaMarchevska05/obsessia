# Security and code-quality review — 2026-12-14–15

This review covers the API, authentication and private-data boundaries, frontend state and rendering, catalog/model integration, image processing, telemetry, deployment configuration and locked dependencies. Reproductions use synthetic inputs and isolated databases. No live user records were modified, and no paid model calls were needed.

## Findings addressed

- FastAPI validation responses could repeat submitted values, including passwords. Responses now retain error types and field locations without values or validator context. Security headers also cover early rejections, request deadlines and generic unexpected-error responses.
- Cancelled authentication requests could leave Argon2 workers running after their apparent concurrency slot was freed. Password work now has a process-wide bound per application instance that lasts until native work finishes. Application resources close even when startup or another cleanup callback fails.
- Previously loaded private results could remain visible after stricter content choices. Cached views are tied to the effective account and policy; library, collections, Reading DNA, personalized recommendations and discovery wait for confirmed content saves. Preference editing uses a separate draft, preserving edits made while an earlier save completes. Unexpected API response shapes become recoverable errors rather than render crashes.
- Implicit LangSmith tracing could serialize raw graph state when enabled through ambient configuration or inherited callbacks. Discovery runs in an isolated tracing context while preserving the explicit OTEL parent. Sanitized OTEL/Langfuse observations remain available. Telemetry export now uses an operational attribute allowlist and removes raw URLs, captured headers, SQL, arbitrary metadata, unknown path names, span-link attributes and propagated tracestate. Metric dimensions are allowlisted, and exemplars are disabled because they can retain filtered request attributes.
- OCR subprocesses inherited application credentials. They now receive only an allowlist of locale, executable-path, temporary-directory and OCR-data settings.
- Direct catalog/model HTTP JSON responses were unbounded before parsing. Streamed byte limits and total deadlines now bound them. Embedding similarity is stable for extreme finite inputs, invalid vectors are rejected, Qdrant cleanup is bounded, and negated model suggestions cannot become positive genre/trope preferences.
- The production CSP blocked local uploaded-image previews; `blob:` is now permitted only for images. Nginx overwrites client-supplied forwarding headers. Proxy trust remains explicit and conservative.
- Preference lists now bound individual terms as well as list length. Invalid or nonfinite model pricing remains unpriced rather than producing a misleading cost.
- Pillow was upgraded from 12.3.0 to 13.0.0, whose [release notes document the security fixes](https://pillow.readthedocs.io/en/stable/releasenotes/13.0.0.html). The post-upgrade scan no longer reports the 42 Pillow advisories found in the initial lockfile scan.

## Upstream limitation: orjson

The exact-lock Python audit still reports four advisories for `orjson==3.13.0`, required by LangGraph SDK/LangSmith. At review time, the advisory database lists no fixed version:

- [PYSEC-2026-4403](https://osv.dev/vulnerability/PYSEC-2026-4403): object-key cache collision.
- [PYSEC-2026-4404](https://osv.dev/vulnerability/PYSEC-2026-4404): compact serializer buffer overflow.
- [PYSEC-2026-4405](https://osv.dev/vulnerability/PYSEC-2026-4405): released-memoryview handling.
- [PYSEC-2026-4406](https://osv.dev/vulnerability/PYSEC-2026-4406): nested-array serializer overflow.

A synthetic tracing-enabled graph run reproduced calls to `orjson.dumps` and raw-prompt serialization. The workflow tracing isolation removes that observed path. Obsessia does not use the remote LangGraph SDK client, and no released-memoryview path was found in the application. This is mitigation of observed exposure, not a patched dependency or proof that every future path is safe.

`security/dependency-exceptions.json` records these four exact-version exceptions until 2027-01-14. CI emits warnings and retains the complete scan artifact. New vulnerabilities, changed package versions, published fixes and expired exceptions fail the dependency gate. The release workflow requires that gate. Update the dependency and remove the exceptions when upstream patches become available; do not extend the exception without re-reviewing exposure.

On 2026-12-22, the Python audit also reported [CVE-2026-137940](https://github.com/advisories/GHSA-rr9w-vmjp-9cg9) against Pillow 13.0.0. The advisory describes a crash in ImageMath integer division/modulo for a crafted integer TIFF. Obsessia opens uploaded images with Pillow but does not call ImageMath. PyPI still listed 13.0.0 as its latest release, so no patched version could be locked. CI records this separate exact-version exception through 2027-01-21 and will fail automatically when a fix is published. Upgrade promptly when Pillow 13.1.0 or another fixed release becomes available.

## Verification and limits

Regression coverage includes credential redaction, cancellation/resource cleanup, private-view invalidation, delayed preference saves, malformed responses, tracing privacy, OCR environment isolation, upstream byte limits, numerical ranking and the production CSP. Independent reviews covered API, AI/catalog, telemetry/infrastructure and frontend changes; browser replays confirmed pending/failed preference-save recovery. Full test results are recorded in the accompanying PR.

Final local validation: 315 backend tests passed with 90% application coverage; 212 Playwright tests passed against an isolated fixture API, including desktop/mobile flows and production-CSP previews. The production frontend build, Ruff, synthetic ranking gate and DeepEval gate passed. The Python dependency scan reports the four documented exceptions above; npm audit reports zero vulnerabilities. Synthetic evaluation results are regression checks, not real-world recognition benchmarks.

The tracked working tree scan found no matches for the tested private-key/API-token patterns; `.env` remains ignored. This is a targeted scan, not a guarantee that every possible secret format or Git-history revision is clean.

Docker is unavailable on the review machine, so actual container and Compose checks run in GitHub CI. Browser checks use the production build with the nginx CSP and mocked API responses in addition to the ordinary application tests. No live recognition benchmark was performed.

Public deployment still needs TLS, secure cookies, a maintained proxy trust configuration, backups and capacity planning. Rate limits remain process-local; the conservative Compose proxy default shares proxy IP buckets. Email verification and password reset remain outside the MVP. These are documented operational limitations, not features implemented by this review.
