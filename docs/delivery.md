# Delivery evidence snapshot

As of 2026-12-04: **local verification and recorded-commit CI passed; final delivery pending**. The [private repository](https://github.com/DaniellaMarchevska05/obsessia) has [draft PR #1](https://github.com/DaniellaMarchevska05/obsessia/pull/1), awaiting final fixes, final-commit CI, review and merge. Lead owns final status updates.

## Recorded local evidence

- [x] Lead-reported full Python test run: **88 passed, 88% coverage**, including real PostgreSQL.
- [x] Final root-observed browser run: **34 passed, zero skips**, with real fixture API on 8001 through frontend port 5175. Production build passed; standard harness instructions use 5174.
- [x] [Synthetic ranking report](../evaluation/reports/ranking-2026-12-04.json): gate passed; six cases, NDCG@5 0.99714, MRR 1.0, zero constraint/grounding/spoiler-canary failures.
- [x] [Live catalog report](../evaluation/reports/catalog-2026-12-04.json): 19 cases, 18/19 top-1, 19/19 recall@10, zero errors. Editorial bounded-page evidence only.
- [x] [BL-category report](../evaluation/reports/catalog-bl-2026-12-04.json): nine cases, 7/9 top-1, 8/9 recall@10, zero errors, p95 2.50 s. Shimanami was absent under bounded upstream category/tag filtering. Distinguish this from global-query 19/19 recall.
- [x] [Live HTTP lifecycle](../evaluation/reports/lifecycle-2026-12-04.json): real API/PostgreSQL/MangaUpdates registration, taste, BL search, reading progress/rating, collections, DNA, recommendations, verified title finder and logout denial passed in 17.81 s.
- [x] [Retrieval/agent strategy report](../evaluation/reports/strategies-2026-12-04.json): three synthetic cases compare direct lexical retrieval and verified graph. Graph has zero violations, NDCG@5/MRR 1.0 on two relevance cases, and abstains on the unsupported constraint; latency/tool-call measurements are local fixture costs. Three parameterized strategy regression gates run through CI pytest.
- [x] [Original OCR image report](../evaluation/reports/images-2026-12-04.json): two title-card candidate hits plus blank abstention; three OCR text checks passed. No real-panel benchmark or vision-model validation.
- [x] Scoped independent review evidence exists: [catalog/AI/observability/infra](review-backend-independent.md) and [API](review-api-independent.md). Read their final checkpoints and limitations; approvals do not certify every deployment environment.
- [x] Local OTEL exporter privacy canary passed, as reported by lead and independently exercised in the backend review.

Commands, metric definitions and evidence limitations are in [evaluation](evaluation.md).

## CI and delivery checklist — lead to finalize

- [x] Commit `eb49758661a7b23ffe89d4c21da122bc0d443000` pushed; [CI run 47378866480](https://github.com/DaniellaMarchevska05/obsessia/actions/runs/47378866480) passed backend, frontend and containers, as verified by lead.
- [x] [Container job 145201214128](https://github.com/DaniellaMarchevska05/obsessia/actions/runs/47378866480/job/145201214128) verified full Compose startup with real PostgreSQL, real MCP `list_tools`, and registration through nginx. Docker remained unavailable locally; this is remote CI evidence.
- [x] [Draft PR #1](https://github.com/DaniellaMarchevska05/obsessia/pull/1) exists in the private repository.
- [ ] Finish final fixes and record the final commit SHA.
- [ ] Verify backend/frontend/containers CI and artifacts on that exact final revision; do not carry forward an earlier commit's green status.
- [ ] Complete final review, mark PR ready as appropriate, and record merge status.
- [ ] Record any container publication or deployment separately. Neither is claimed here.

The [release workflow](../.github/workflows/release.yml) checks successful backend/frontend/containers checks on the release commit before publishing immutable SHA-tagged images. Configured workflows and a passing CI run do not mean the draft PR is merged or the application deployed.

## Unverified optional services

Model, remote vision, web-search and Langfuse credentials were absent. No live paid-model call, remote vision benchmark, live web-search validation or hosted Langfuse experiment is claimed. The Langfuse runner now includes ranking and retrieval/agent strategy comparisons, but none were uploaded: credentials are absent. Qdrant was exercised only through in-memory tests, not a deployed service. Semantic capability is bounded candidate reranking, not an indexed full catalog.

Configured token-rate estimates share rates between generation and embeddings; they are not reconciled provider bills. Review [operations](operations.md) before deployment, including content opt-ins, attribution, retention, secure cookies and the supported single-worker topology.
