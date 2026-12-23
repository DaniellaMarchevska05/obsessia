# Evaluation

Run commands from the repository root unless noted. Install the locked evaluation dependencies first:

For the full local validation sequence, including the browser suite against the deterministic fixture API, run `./scripts/check.sh`. The individual commands below are useful when iterating on one evaluation stage.

```sh
uv sync --frozen --group evaluation --python 3.12
uv run --group evaluation pytest --cov=app --cov-report=term-missing --cov-report=xml -q
uv run --group evaluation python -m evaluation.run --gate --output evaluation/results/ranking.json
DEEPEVAL_TELEMETRY_OPT_OUT=YES uv run --group evaluation python -m evaluation.deepeval_gate
```

Set `TEST_DATABASE_URL` to an isolated PostgreSQL database to include PostgreSQL persistence/concurrency tests. Install Tesseract for local OCR tests; those tests skip when it is absent. Never point tests at a production database.

The ranking gate uses six original synthetic cases. It requires mean NDCG@5 and MRR of at least 0.80, with no constraint violations, ungrounded IDs or spoiler-canary leaks. The DeepEval integration uses a deterministic custom `BaseMetric`, requiring NDCG@5 ≥0.80 and the same safety checks per case; it does not call a paid LLM judge. See [implementation](../evaluation/deepeval_gate.py) and [DeepEval custom metrics documentation](https://deepeval.com/docs/metrics-custom).

## Live catalog and OCR probes

Configure the real MangaUpdates MCP provider as described in [operations](operations.md). These commands contact the catalog; they are separate from deterministic CI gates:

```sh
uv run python -m evaluation.live --limit 19 --output evaluation/results/live.json
uv run python -m evaluation.live --limit 19 --bl-category --output evaluation/results/catalog-bl.json
uv run python -m evaluation.images --live --output evaluation/results/images.json
```

The [19-case catalog sample](../evaluation/catalog.json) is editorial, not a random population benchmark. Publication kind must match; a declared source ID must match MangaUpdates attribution. Otherwise matching uses expected title/aliases plus kind, which can still be ambiguous. Failures stay in the denominator. Recall measures presence within the returned ten results, not full-catalog coverage or recommendation enjoyment.

The image evaluator renders two original title cards and one blank image, runs local Tesseract, and with `--live` resolves clues through the actual discovery/catalog path. It explicitly allows unknown-rated catalog candidates. Omit `--live` for OCR-only measurement. Keep optional model/vision/search/embedding configuration unset when reproducing the recorded OCR-only pipeline. This is **not a real manga-panel benchmark**, and a catalog candidate is not confirmed visual identification.

For a supplied panel, configure the catalog and vision environment, then run:

```sh
uv run --env-file .env python -m evaluation.panel --live \
  --image /path/to/your/panel.jpg \
  --query 'het romance about an older woman and younger male lead, with some smut' \
  --expected-title "I Shouldn't Have Slept With You" \
  --allow-adult --allow-unknown --output evaluation/results/panel.json
```

The expected title is used only after discovery to score returned titles and aliases; it is never passed to the model or retrieval. Content flags affect only this evaluation, not saved reader preferences. The report records the image hash, clue text, candidate rank, model, and latency, without copying the image or its private path. Use an image you have permission to supply. A hit means the expected title appeared among candidates, not that visual identity was established. This opt-in command contacts the configured model and catalog; it is separate from offline CI. Do not describe a single panel result as an accuracy benchmark.

The [2026-12-09 supplied-panel report](../evaluation/reports/panel-2026-12-09.json) records the reported failure: six unrelated candidates before the fix, then the expected title as the only candidate through the real upload endpoint in 21.99 seconds. The final request retained the user's `olderv women` typo; the baseline used `older women`. Both explicitly allowed adult and unknown-rated content in isolated test profiles. Partial catalog-detail failures remained visible in the response. This single case tests contextual retrieval, not general image-recognition accuracy; neither run used reverse-image search. The copyrighted panel is not included in the repository.

## Recorded results: 2026-12-04

| Evidence | Measured result | Limit |
| --- | --- | --- |
| [Synthetic ranking report](../evaluation/reports/ranking-2026-12-04.json) | Hybrid NDCG@5 0.99714, MRR 1.0; zero constraint, grounding and spoiler-canary failures | Six synthetic cases; popularity comparator NDCG@5 0.38867, MRR 0.43333, eight constraint violations |
| [Live catalog report](../evaluation/reports/catalog-2026-12-04.json) | 18/19 top-1; 19/19 recall@10; MRR 0.95322; zero errors; p95 1,165.83 ms | Global-query BL subset: 8/9 top-1, 9/9 recall@10; `19-days` ranked ninth |
| [BL-category report](../evaluation/reports/catalog-bl-2026-12-04.json) | 7/9 top-1; 8/9 recall@10; MRR 0.80556; zero errors; p95 2,499.55 ms | Category-filtered retrieval missed Shimanami; upstream tag/category and bounded-page limitation |
| [Live HTTP lifecycle](../evaluation/reports/lifecycle-2026-12-04.json) | Nine flow checks passed in 17.81 s with real API/PostgreSQL/MangaUpdates | Registration through library, collections, DNA, recommendations, title finder and logout denial; no paid model |
| [Original image report](../evaluation/reports/images-2026-12-04.json) | OCR text checks 3/3; both title-card candidate hits and blank abstention succeeded | Reported hit rate 3/3 includes blank abstention; vision model not tested |

Global-query recall of 19/19 must not be presented as BL-category recall: the separate BL-category run achieved 8/9. These are different retrieval settings, and zero provider errors does not imply complete coverage.

The ranking and catalog reports record zero model tokens/cost. Optional semantic processing reranks bounded retrieved candidates using actual embeddings when configured; it is not a full semantic catalog index. Shared configured token rates are cost estimates, not model-specific billing reconciliation.

## Retrieval/agent strategy comparison

```sh
uv run python -m evaluation.strategies
```

This writes `evaluation/results/strategies.json`; use `--output` to choose another destination. Three synthetic cases compare direct lexical retrieval against the actual verified graph, with model, embedding and web-search calls disabled. Tool counts are calls to the synthetic catalog, and latency measures local fixture execution, not live upstream performance.

The [recorded strategy report](../evaluation/reports/strategies-2026-12-04.json) measures:

| Case | Direct lexical: latency / calls / violations | Verified graph: latency / calls / violations |
| --- | --- | --- |
| Romance exclusion | 0.174 ms / 1 / 3 | 9.041 ms / 6 / 0 |
| Fantasy novelty | 0.128 ms / 1 / 1 | 6.277 ms / 7 / 0 |
| Unsupported constraint | 0.113 ms / 1 / 5 | 4.361 ms / 0 / 0; abstained |

The graph has NDCG@5 and MRR of 1.0 on the two relevance cases. Both metrics are null for the unsupported-constraint case, where abstention is the intended behavior. All six strategy/case runs report zero model tokens/cost. These are three synthetic regressions, not real-world accuracy or semantic-index measurements. Three parameterized strategy regression gates now run through CI pytest; the standalone reporting command has no `--gate` option.

## Optional Langfuse experiment

```sh
uv run python -m evaluation.langfuse_experiments
```

When credentials are configured and the command is invoked, this uploads synthetic inputs/results for popularity versus hybrid ranking and direct lexical versus verified-graph retrieval/agent alternatives. Set `LANGFUSE_PUBLIC_KEY`, `LANGFUSE_SECRET_KEY` and the appropriate `LANGFUSE_BASE_URL` first. With missing credentials it exits with “Langfuse credentials missing; no experiment was uploaded or run.” No remote experiment was run in the current evidence snapshot. See [implementation](../evaluation/langfuse_experiments.py) and [Langfuse SDK experiments documentation](https://langfuse.com/docs/evaluation/experiments/experiments-via-sdk).

## Browser and CI checks

Start the real API test harness in one terminal:

```sh
mkdir -p .runtime
ALLOWED_ORIGINS=http://localhost:5174 uv run uvicorn evaluation.e2e_server:app --host 127.0.0.1 --port 8001 --no-access-log
```

In another terminal:

```sh
npm --prefix frontend ci
cd frontend
npx playwright install chromium
npm run test:e2e
```

Playwright starts Vite on port 5174 and proxies to the API on 8001; keep both ports free beforehand. The harness uses real auth/persistence/ranking/discovery with visibly synthetic catalog fixtures, not a live upstream catalog. Final root-observed browser run: **40 passed, zero skips**, using the real fixture API on 8001 through frontend port 5175; production build passed. The commands/configuration above describe the standard 5174 harness; the final run used 5175. Root full Python verification: **88 passed, 88% coverage**, including real PostgreSQL.

[CI](../.github/workflows/ci.yml) runs Ruff, pytest with PostgreSQL and coverage, ranking and DeepEval gates, frontend build/Playwright, and container builds plus API health smoke test. Live catalog/model experiments are not required CI gates. Backend/frontend/containers succeeded for commit `eb49758661a7b23ffe89d4c21da122bc0d443000` in [run 47378866480](https://github.com/DaniellaMarchevska05/obsessia/actions/runs/47378866480), as verified by lead. Its [container job](https://github.com/DaniellaMarchevska05/obsessia/actions/runs/47378866480/job/145201214128) also exercised full Compose with real PostgreSQL, real MCP `list_tools`, and nginx registration. The subsequent [implementation CI run 47380281855](https://github.com/DaniellaMarchevska05/obsessia/actions/runs/47380281855) also passed all three jobs. Final revision checks and merge status are recorded in [PR #1](https://github.com/DaniellaMarchevska05/obsessia/pull/1); see [delivery evidence](delivery.md) for the measured limits.
