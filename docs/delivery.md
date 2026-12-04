# Delivery evidence snapshot

As of 2026-12-04: the MVP implementation, local validation and recorded CI runs are complete. [PR #1](https://github.com/DaniellaMarchevska05/obsessia/pull/1) in the [private repository](https://github.com/DaniellaMarchevska05/obsessia) is the authoritative record of the final revision, current checks and merge status. No public hosting or container publication was performed.

## Recorded local evidence

- [x] Lead-reported full Python test run: **88 passed, 88% coverage**, including real PostgreSQL.
- [x] Final root-observed browser run: **40 passed, zero skips**, with real fixture API on 8001 through frontend port 5175. Production build passed; standard harness instructions use 5174.
- [x] [Synthetic ranking report](../evaluation/reports/ranking-2026-12-04.json): gate passed; six cases, NDCG@5 0.99714, MRR 1.0, zero constraint/grounding/spoiler-canary failures.
- [x] [Live catalog report](../evaluation/reports/catalog-2026-12-04.json): 19 cases, 18/19 top-1, 19/19 recall@10, zero errors. Editorial bounded-page evidence only.
- [x] [BL-category report](../evaluation/reports/catalog-bl-2026-12-04.json): nine cases, 7/9 top-1, 8/9 recall@10, zero errors, p95 2.50 s. Shimanami was absent under bounded upstream category/tag filtering. Distinguish this from global-query 19/19 recall.
- [x] [Live HTTP lifecycle](../evaluation/reports/lifecycle-2026-12-04.json): real API/PostgreSQL/MangaUpdates registration, taste, BL search, reading progress/rating, collections, DNA, recommendations, verified title finder and logout denial passed in 17.81 s.
- [x] [Retrieval/agent strategy report](../evaluation/reports/strategies-2026-12-04.json): three synthetic cases compare direct lexical retrieval and verified graph. Graph has zero violations, NDCG@5/MRR 1.0 on two relevance cases, and abstains on the unsupported constraint; latency/tool-call measurements are local fixture costs. Three parameterized strategy regression gates run through CI pytest.
- [x] [Original OCR image report](../evaluation/reports/images-2026-12-04.json): two title-card candidate hits plus blank abstention; three OCR text checks passed. No real-panel benchmark or vision-model validation.
- [x] Scoped independent review evidence exists: [catalog/AI/observability/infra](review-backend-independent.md) , [API](review-api-independent.md), and [frontend](review-ui-independent.md). Read their final checkpoints and limitations; approvals do not certify every deployment environment.
- [x] Local OTEL exporter privacy canary passed, as reported by lead and independently exercised in the backend review.

Commands, metric definitions and evidence limitations are in [evaluation](evaluation.md).

## CI and delivery record

- Implementation revision `5a0c6626261b7bfe3a90d923da2723720e5ab30f` passed backend, frontend and containers in [CI run 47380281855](https://github.com/DaniellaMarchevska05/obsessia/actions/runs/47380281855). Downloaded artifacts confirmed the ranking gate passed and backend line coverage was 88.26%.
- The full Compose check builds the independent MangaUpdates checkout at its recorded revision, starts PostgreSQL/API/nginx/MCP, verifies actual MCP `list_tools`, and registers an account through nginx. Docker was unavailable locally; the successful remote job is the container evidence.
- Two final browser recovery fixes were validated locally in the 40-test run above. Each subsequent PR revision must pass its own backend/frontend/container checks before merge; the PR's checks tab records that final gate rather than inheriting an older green result.
- Work was committed and pushed on `feat/obsessia-mvp`. Independent Herdr agent findings and resolution evidence are retained in the linked review reports. Implementation was never pushed directly to main.

The [release workflow](../.github/workflows/release.yml) checks successful backend/frontend/containers checks on the release commit before publishing immutable SHA-tagged images. It was not invoked. Launch instructions are in the [README](../README.md); deployment hardening and the single-worker restriction are in [operations](operations.md).

## Unverified optional services

Model, remote vision, web-search and Langfuse credentials were absent. No live paid-model call, remote vision benchmark, live web-search validation or hosted Langfuse experiment is claimed. The Langfuse runner now includes ranking and retrieval/agent strategy comparisons, but none were uploaded: credentials are absent. Qdrant was exercised only through in-memory tests, not a deployed service. Semantic capability is bounded candidate reranking, not an indexed full catalog.

Configured token-rate estimates share rates between generation and embeddings; they are not reconciled provider bills. Review [operations](operations.md) before deployment, including content opt-ins, attribution, retention, secure cookies and the supported single-worker topology.
