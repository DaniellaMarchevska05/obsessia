# Independent backend review

Reviewed 2026-12-04. Read-only review of catalog, available AI modules, observability, evaluation, Docker/Compose, infra and GitHub workflows. API files I authored are excluded. Only this report was edited. Findings refer to line numbers at review time; implementation is still changing.

Severity: P1 = fix before release (privacy or hard-constraint failure); P2 = correctness/reliability fix.

**Latest status — final checkpoint:** **Approved for the independently reviewed catalog/AI/observability/evaluation/infra code scope.** All ten reported findings are resolved for their reported failure paths; no actionable blockers remain in this review. Final verification: 55 tests passed, Ruff passed, and cancellation-cleanup probe passed. API integration, live external services, and actual container execution are not covered by this approval. Earlier checkpoints below are historical evidence.

## Findings

### RESOLVED — P1 Exception auto-recording bypasses telemetry privacy allowlist

**Location:** `backend/app/observability.py:141` (also Langfuse observation context at 135–138).

`start_as_current_span` defaults to recording escaping exception messages and stack traces. The later sanitized logger does not sanitize those span events. A local in-memory OTEL exporter confirmed that raising `ValueError('PRIVATE_PROMPT_CANARY')` inside `operation` exports the canary in both `exception.message` and `exception.stacktrace`. Validation/provider exceptions can contain upstream content or user-derived values. This contradicts the stated privacy boundary even though ordinary logging extras are restricted.

**Fix:** disable automatic exception recording/status descriptions on the span and explicitly record only exception type and a fixed safe status. Apply an equivalent scrubber to Langfuse observations and server exception instrumentation. Add an exporter-level canary test; testing formatted logs alone is insufficient.

### RESOLVED — P1 Parsed hard exclusions are silently truncated behind stored preferences

**Location:** `backend/app/ai/parsing.py:76–80`.

`apply_query` appends query exclusions to existing dislikes and slices to 50. A valid profile with 50 dislikes discards every new query exclusion. Reproduced: 50 existing dislikes + `romance without cheating` parses `Cheating` but the resulting profile omits it; `permitted` accepts a safe title tagged `Cheating`.

**Fix:** keep query hard constraints separately and enforce their union without truncation, or reject/clarify capacity overflow. Do not silently drop either old or newly requested hard constraints. Add a full-capacity regression.

### RESOLVED — P1 Unrecognized exclusions disappear, and negation changes requested category

**Location:** `backend/app/ai/parsing.py:45–55`, canonical lists at 11–18; `backend/app/ai/models.py:63–66` does not repair excluded terms.

Reproduced parser outputs:

- `BL without sexual assault` → category `bl`, **no exclusions**. `Sexual Assault` exists in the project's evaluation catalog but is absent from parser vocabulary. With adult content enabled the restriction is lost.
- `no BL please, recommend fantasy` → category `bl`, excludes `Fantasy`.
- `romance without cheating but with found family` → excludes `Cheating`, but drops positive `Found Family` because the whole negative regex match is removed rather than just its clause.

The optional parser gateway copies only search terms and positive tags into the deterministic result, so enabling a model does not resolve the missing exclusions.

**Fix:** scope negation before category extraction; preserve the positive side of `but`; map common safety terms and aliases. Unknown negative constraints should produce a clarification/explicit unsupported-constraint warning rather than be treated as satisfied. Test all three examples through the final graph when available.

### RESOLVED — P2 Full MCP queue bypasses bounded shutdown

**Location:** `backend/app/catalog/mcp_client.py:130–139`.

`close()` awaits `queue.put(None)` before entering its five-second timeout. With 32 queued jobs and a busy provider, shutdown blocks waiting for capacity, potentially for the remaining 65-second tool deadline; the owner is never canceled at five seconds. Reproduced with a full queue and a blocked owner: externally timing out `close()` leaves the owner alive. This matters when requests have already timed out but their provider work still occupies the queue.

**Fix:** bound the entire close sequence, including enqueue; cancel and await the owner on expiry; settle queued and active futures in every exit path. Add saturated-queue shutdown and cancellation-during-initialization tests. The dedicated task correctly owns normal transport entry/exit; preserve that design.

### RESOLVED — P2 Compose interpolates raw database passwords into a URL

**Location:** `compose.yaml:29`.

A valid PostgreSQL password containing `@` is accepted by the database service but corrupts the API connection URL. SQLAlchemy parses `postgresql+asyncpg://obsessia:pass@word@db:5432/obsessia` with host `word@db` and password `pass`, so API startup fails.

**Fix:** construct the URL from separate credential fields using SQLAlchemy `URL.create`, or require a separately URL-encoded DSN with explicit documentation. Do not require raw DB credentials and URL credentials to share the same interpolation slot. Test reserved characters.

### RESOLVED — P2 Live identification metrics ignore declared IDs and publication type

**Location:** `evaluation/live.py:38–43`; expected fields in `evaluation/catalog.json`.

Hits are counted solely by a title/alias match. The multilingual Naruto cases declare `expected_id`, and all cases declare `type`, but neither constrains success. An adaptation or another provider record with the same title can count as a correct identification. The denominator does retain failed cases correctly; the problem is an overly permissive numerator.

**Fix:** require expected source identity when supplied, with an explicit cross-provider identity policy; otherwise include publication type and document title-only ambiguity. Add a same-title/wrong-ID and same-title/wrong-kind regression.

### RESOLVED — P1 Conversation exclusions disappear on the second short follow-up

**Location:** `backend/app/ai/parsing.py:39–44`; `backend/app/ai/workflow.py:77–91`, `206–208`.

The parser reconstructs follow-up intent from only the immediately previous user message. The effective parsed constraints are not carried into the next run. Reproduced: history `BL without cheating` then query `more` preserves BL and Cheating; history `BL without cheating`, `more` then another `more` produces category `all`, no exclusions, and search text `more more`. Thus persisted transcript alone does not provide persistent constraint memory. Global stored preferences remain enforced, but conversation-specific dislikes silently disappear.

**Fix:** reconstruct a bounded effective intent from the relevant thread turns, or persist and restore structured query state including exclusions/category. Keep explicit reset behavior separate. Add a three-turn graph test asserting the same exclusions after each follow-up.

### RESOLVED — P2 Image lookup discards the user's textual constraints before ranking

**Location:** `backend/app/ai/workflow.py:223–256`, especially 238 and 251.

The optional image `query` reaches the vision model only as image-reading context. After clues are extracted, the graph receives just quoted candidate titles and the original profile. With OCR-only operation the query is ignored completely. A request such as `no cheating` is therefore never applied to the eventual candidate filter, even though the same exclusion works in ordinary discovery.

**Fix:** parse and apply the textual query's constraints before running candidate title retrieval; keep OCR/vision title hypotheses separate from user instructions. Add both OCR-only and vision-path regressions using a matching catalog candidate that violates the user query.

## Evidence and checks

- `PYTHONDONTWRITEBYTECODE=1 .venv/bin/python -m pytest evaluation/tests -q -p no:cacheprovider`: **4 passed**. These verify the six clearly labeled synthetic ranking regressions and metrics, not live quality or discovery behavior.
- In-memory parser/ranker probes reproduced the negation and truncation failures above.
- In-memory OTEL exporter reproduced raw exception export. Separately, a FastAPI request probe with `OTEL_SEMCONV_STABILITY_OPT_IN=http` confirmed query redaction for the installed instrumentation; no query-string leak finding is asserted.
- A bounded synthetic queue probe reproduced MCP close blocking before its timeout.
- SQLAlchemy URL parsing reproduced the Compose credential failure.
- No live provider/model calls, uploads, container runs, commits, or other agents used.

## Reviewed boundaries and pending verification

- Identity merging rejects distinct IDs within the same provider; cross-provider aliases require two normalized aliases plus equal known year/kind. Sources are retained and merged ratings take the conservative severity. No demonstrated false-positive merge is asserted from this review; same-year edition collisions remain worth fixture coverage.
- Ranker explanations use requested tags rather than synopsis text. Synthetic spoiler canaries are honestly scoped, not a general spoiler guarantee.
- Catalog capability status explicitly distinguishes configured from health-checked. Model gateway availability requires endpoint/key configuration plus a model name. Final workflow capability composition remains pending.
- Container MU transport propagates the configured `Host: localhost:8000` through the provided `httpx.AsyncClient`; Compose supplies this override. Docker is unavailable, so real container DNS/Host transport behavior and startup were not executed. The sibling MCP repository was not inspected or changed.
- CI builds both containers and smoke-tests the API but does not exercise Compose's real MU transport. A Compose integration check would cover this currently unverified boundary.
- Synthetic evaluation denominators include every configured case and label their scope. No fabricated real-world accuracy claim found in the reviewed gates.
- Revisited after `workflow.py` and `images.py` landed: reviewed both. The graph implements actual parallel lexical/description retrieval, one fallback, ID/source verification, and explicit unconfirmed-identification language. In-memory graph runs exercised clarification and empty-result fallback successfully.
- `semantic_search` is explicitly **false** (`workflow.py:74`); no actual vector path exists in these modules. No false semantic capability claim is asserted. The optional Qdrant container alone does not make semantic retrieval implemented.
- Image validation checks actual bytes/dimensions; OCR uses stdin/stdout and kills/reaps its subprocess on cancellation. Model vision results remain hypotheses and are resolved through catalog verification. The text-constraint omission is called out above.
- The workflow's model/branch/total deadlines can exceed the API deadline; end-to-end degraded-provider deadline behavior still needs integration testing. No production-provider or paid-model execution was performed.
- Workflow cancellation and MCP transport teardown were reviewed statically; only saturated-queue shutdown was reproduced. No claim is made that every cancellation interleaving was exercised.


## Follow-up verification (2026-12-04)

**Checkpoint 1 (superseded by checkpoint 2 below): not approved.** Three earlier findings were verified resolved at this checkpoint; remaining fixes landed during continued review. No changes were made to implementation files, including the lead's temporarily owned storage/main files.

| Earlier finding | Resolution verification |
| --- | --- |
| Exception payload privacy | Resolved for the reported leak. `observability.py:38–87` removes exception messages/stack traces and status descriptions at the export boundary; both configured OTLP and Langfuse exporters are wrapped. `operation` also exits observation contexts before reraising. Exporter canary test passes. This is not a blanket claim that arbitrary future span attributes are safe. |
| Wrong identity counted as live success | Resolved. `evaluation/live.py:20–29` requires publication kind and known MangaUpdates source ID; otherwise alias + kind. Wrong-ID and wrong-kind regressions pass; remaining alias ambiguity is disclosed. |
| Raw Compose password in DSN | Resolved. Compose now passes separate `POSTGRES_*` fields; lead's `URL.create` implementation preserves the password `test@pass:word/#` and host `db`. Targeted test passes. |
| Parsed constraints truncated | Still open in inspected parser. |
| Negation / unsupported exclusions | Still open in inspected parser. |
| Conversation follow-up memory | Still open in inspected parser/workflow. |
| Image-query constraints | Still open in inspected image workflow. |
| Saturated MCP queue shutdown | Still open in inspected MCP transport. |

Verification commands:

- `PYTHONDONTWRITEBYTECODE=1 .venv/bin/python -m pytest backend/tests/test_observability.py evaluation/tests -q -p no:cacheprovider` — **10 passed**.
- `PYTHONDONTWRITEBYTECODE=1 .venv/bin/python -m pytest backend/tests/test_database_config.py backend/tests/test_catalog_integrations.py -q -p no:cacheprovider` — **10 passed**, including a real local stdio MCP peer lifecycle test (synthetic catalog only).

### RESOLVED — P2 Explicit query genres are not verified across retrieval providers

**Location:** `backend/app/ai/workflow.py:166–184`; `backend/app/catalog/service.py:173–178`, `149`.

The graph sends explicit `plan.genres` as retrieval filters, but the MangaDex branch ignores those filters. Final verification checks category and safety only; the ranker merely boosts preferred genres and still returns zero-genre-match candidates. A provider returning an Action-only safe title for `recommend romance` produces that title and the claim that these titles match the user's preferences. Reproduced through the complete graph with a synthetic provider that returns exactly such a candidate. The same issue can arise from imperfect upstream filtering or a semantic branch when added.

**Fix:** distinguish explicit query genre requirements from soft persisted preferences and verify the former after resolving catalog metadata. Alternatively, return mismatches only as clearly labeled relaxed suggestions after explicit user consent. Add a cross-provider regression; relying on MU request filters is insufficient.

### Remaining review boundary

At checkpoint 1 the semantic implementation was absent. It subsequently landed as `retrieval.py` and is reviewed in checkpoint 2 below. API timeout/lifespan integration is being handled by lead and independently reviewed by UI; this review does not certify those API changes.


## Checkpoint 2 — AI fixes and actual vector implementation reviewed

This section supersedes earlier pending-status notes. Sources continued changing during review; references here describe the latest inspected implementations.

### Verified resolutions

- **Full preference capacity:** `apply_query` no longer truncates combined dislikes. Re-ran the 50-existing-dislikes plus `without cheating` probe; `permitted` now rejects the cheating candidate.
- **Negation:** all three original parser reproductions now pass. `BL without sexual assault` excludes Sexual Assault/Rape/Non-consensual Sex; `no BL please, recommend fantasy` preserves Fantasy and excludes BL aliases; `without cheating but with found family` preserves positive Found Family. Unknown negative terms now route to clarification.
- **Conversation memory:** the parser walks backward through consecutive follow-ups to the initial substantive request. The original three-turn probe now preserves BL and Cheating exclusions.
- **Image query:** `workflow.py:388` now includes the textual query when invoking discovery. An in-memory OCR fixture yielding a cheating-tagged title returns one item without an exclusion and zero with `no cheating`; no real OCR/model call was made for this probe.
- **MCP shutdown:** the timeout now encloses enqueue as well as owner wait. Re-ran the full-queue/blocked-owner probe: close returned after 5.0 seconds and the owner task was done. Active and queued futures are also settled by the owner cleanup. This resolves the original bounded-shutdown finding, not every possible cancellation race.

No P1 findings remain open from the reproduced initial report. This does **not** constitute approval: the explicit-genre P2 finding above remains open, alongside the following new P2.

### RESOLVED — P2 Failed vector cleanup warning is lost on the fallback path

**Location:** `backend/app/ai/retrieval.py:117–137`, `156–165`.

`_qdrant` records a failed deletion in a local `warnings` list, but if the main create/upsert/query operation raised, that exception still escapes after `finally`. `score` catches it and returns a fresh generic fallback warning, discarding the cleanup warning. Reproduced with a Qdrant test double where collection creation succeeds, upsert fails, and deletion also fails: callers see only `Qdrant unavailable; used actual embedding cosine similarity locally.` The provider-backed Qdrant volume can retain an orphan collection indefinitely; its UUID name has no timestamp/expiry marker and there is no janitor in the reviewed implementation.

**Fix:** preserve cleanup status separately from query success and surface it through both results and safe operator telemetry, including cancellation paths. Add a bounded stale-collection cleanup policy or documented operational recovery. Test create-success/query-failure/delete-failure and canceled request/delete-failure. Catalog embeddings/IDs are retained here, not raw image bytes or the query vector; nevertheless the advertised temporary retention needs a reliable failure signal.

### Semantic implementation assessment

- The implementation landed as `backend/app/ai/retrieval.py`, not `semantic.py`.
- It calls an actual `/embeddings` endpoint, verifies cardinality/indexes/dimensions/finite values, and computes cosine from the returned vectors. Qdrant receives those actual candidate vectors and performs a cosine query. This is not a token hash masquerading as semantic search.
- Retrieval covers at most 24 candidates from upstream lexical/description retrieval. The module states this limit; it does not claim an entire-catalog semantic index.
- Embedding failure is explicitly labeled literal lexical overlap; Qdrant failure with successful embeddings remains correctly labeled local embedding cosine. The graph exposes different lexical/semantic score signal names.
- `semantic_search` reports configured embedding capability and `vector_store` configured optional Qdrant capability; these are not health probes. Live vector/provider availability was not tested.
- Metadata sent to embeddings consists of title/aliases/genres/tropes, plus the user query. Synopses and uploaded images are excluded. Qdrant stores candidate vectors and title IDs in per-request collections; cleanup failure above remains unresolved.
- Privacy/relevance safety is applied before selecting candidates for embedding and after catalog resolution. Explicit query genres still require the additional final verification already requested.

All verification was local and used in-memory fixtures or the existing local MCP test peer. No live paid-model calls or Qdrant service were used. Only this report was edited.


## Final checkpoint — independent scope approved (2026-12-04)

**Decision:** approve the reviewed catalog, AI, observability, evaluation and infrastructure code scope. No actionable blockers remain from this review. This is not API approval, whole-product release approval, or evidence that unexecuted live services/containers work.

### Final two resolutions

- **Explicit genres:** `backend/app/ai/workflow.py:206–208` verifies all normalized explicit query genres against resolved metadata, after category and safety checks. `test_explicit_genre_rechecked_after_provider_retrieval` passes: an Action-only provider candidate is rejected for `recommend romance`. Stored preferences remain soft ranking inputs; query genres are enforced independently.
- **Vector cleanup:** `backend/app/ai/retrieval.py:118–144` now collects query failure and deletion failure separately, retaining the cleanup warning; `165–169` returns those warnings with the appropriate local/Qdrant strategy. Parameterized tests cover query failure, deletion failure, and both together, asserting warning preservation and no private exception payload. A separate cancellation probe canceled a running query, made deletion fail, and verified deletion/close attempts and a safe operator log without the private error string. Best-effort cleanup cannot guarantee deletion during a service outage, but failure is now visible instead of silently discarded.

### Final test evidence

Command:

```sh
PYTHONDONTWRITEBYTECODE=1 .venv/bin/python -m pytest   backend/tests/test_catalog_integrations.py   backend/tests/test_ai_workflow.py   backend/tests/test_ai_retrieval.py   backend/tests/test_observability.py   evaluation/tests -q -p no:cacheprovider
```

**Result: 55 passed in 1.59 seconds**, no skips reported. This includes local stdio MCP lifecycle, graph routing/parallel join/fallback, content and exclusion controls, three-turn and compact-state memory, OCR/vision fixture behavior, real local OCR text-card checks, actual in-memory Qdrant cosine/deletion, mocked HTTP embedding/model contracts, exporter privacy canary, and evaluation identity/metric regressions. None of the model/provider HTTP fixtures made external requests.

Ruff check passed over catalog, AI, observability, evaluation and the selected independent test modules. The cancellation cleanup/log probe also passed. Lead-reported API/PostgreSQL results are not counted in these 55 independent tests and are not independently certified here.

### Process/cost review and limits

- Embeddings are optional and explicitly configured. Each scoring pass embeds one bounded query plus at most 24 candidates; text is capped at 1,000 characters for the query and 1,500 per candidate. The graph permits at most one fallback pass. This bounds requests/inputs, not an exact provider token bill.
- `record_model_usage` uses the same configured input/output token rates for generation and embeddings; embeddings supply zero output tokens. Rates are deployment assumptions, and docs call the result a configured estimate. Missing rates remain unpriced. **This is not model-specific billing reconciliation:** when generation/vision/embedding prices differ, a single pair of rates cannot accurately price all models. Use the telemetry as an estimate or leave rates unset; per-model pricing is a nonblocking future improvement. No external price lookup or paid request was made.
- Qdrant creates/deletes a per-request collection; it is not a persistent full-catalog index. On a reported cleanup outage, operators must recover orphan `obsessia_ephemeral_*` collections after draining active API work. No automated expiry guarantee is asserted. The warning/log path is verified; a live Qdrant outage was not exercised.
- The independent scope's Docker/Compose/nginx/CI configuration was reviewed statically. Docker is unavailable, so actual builds, Compose host routing and external deployments were not executed here. Configured capability flags are not health attestations.
- Only `docs/review-backend-independent.md` was edited in this review pass. No commits, branches, other agents, external calls, or implementation edits.

## Narrow root-authored follow-up review — 2026-12-04

Reviewer: AI/catalog owner, independently reviewing only the newly root-authored Adult mapping, empty-browse ordering and preference-pool combination changes. This is not a self-review approval of the previously authored catalog/ranking implementation. Only this report was edited. This later checkpoint supersedes the earlier approval **for this new change set**.

**Decision at this checkpoint:** Adult mapping and browse ordering verified; preference-pool combination has one reproduced P1 blocker pending the root's fix/regression. No other actionable blocker found within this narrow scope.

### P1 — Pool prefilter discards stricter metadata before identity deduplication

**Location:** `backend/app/main.py:542–550`, specifically the `allowed(...)` list comprehension before `rank_titles`.

The new endpoint combines independently retrieved pools, then individually excludes restricted records before the ranker's conservative identity merge. An allowed duplicate can survive after the copy carrying stronger safety evidence is removed.

**Independent reproduction:** inject a synthetic broad pool containing `mu:42` with genre Fantasy and content `unknown`; inject the preference pool containing the same `mu:42` with genres Fantasy + Adult, normalized as `explicit`. Save preferred Fantasy, `allow_unknown=true`, `allow_adult=false`, and call the actual FastAPI `/api/recommendations` route using an isolated in-memory SQLite account.

- API result: **200**, containing `mu:42`, classification **unknown**, genres **[Fantasy]**.
- Calling `rank_titles([unknown_copy, restricted_copy], same_profile)` directly returns **zero** recommendations because it merges both copies before `permitted`.

This establishes a metadata-combination failure, not a claim that every live provider query emits conflicting metadata. Independent pools may differ in completeness/freshness; retrieved restriction evidence must not be discarded. The same ordering can discard a duplicate containing an excluded trope.

**Required fix:** preserve all pool records through conservative identity merging, then enforce hard controls/feedback/dislikes and rank. Passing all candidates directly to the shared ranker is sufficient for its existing deduplicate-then-permitted contract; any additional API filter should run on merged results. Test Adult/unknown duplicates and disliked-trope duplicates, in both pool orders.

The root acknowledged this reproduction and plans to remove the prefilter and add a regression. That fix had **not yet been independently verified** when this checkpoint was appended.

### Verified parts of the change

- `backend/app/catalog/normalize.py:53–59`: exact normalized Adult/Hentai tags select the conservative explicit bucket; Smut remains erotica. Yaoi, Shounen Ai and Ecchi do not imply a known rating and remain unknown. Unknown opt-in cannot permit Adult/Hentai/Smut while adult content is disabled; adult opt-in alone cannot permit unknown Ecchi/BL. The six root-authored mapping cases pass.
- `backend/app/catalog/service.py:73–87`: an independent intercepted-MCP probe confirmed empty and whitespace-only queries use `date_added`; nonempty title queries retain `score`. Hidden-gem requests retain `max_rating_votes=100` for both browse and title search. No provider data or live network was used in this probe.
- `backend/app/main.py:530–541`: one broad request plus at most two separate preferred-genre requests are scheduled; category and hidden-gem settings are forwarded. Preferences use separate pools, avoiding an unintended genre intersection. Existing provider page/queue bounds remain in force.
- The root regression demonstrates that Fantasy/Romance candidates absent from the broad pool enter the returned ranking and a standalone Cheating candidate is excluded. It did not cover conflicting duplicate safety evidence, which is the blocker above.

### Test evidence and limits

```sh
PYTHONDONTWRITEBYTECODE=1 .venv/bin/python -m pytest \
  backend/tests/test_catalog_integrations.py backend/tests/test_regressions.py \
  -q -p no:cacheprovider
```

**22 passed in 2.05 seconds.** Additionally ran the bounded intercepted-MCP ordering probe and isolated FastAPI duplicate-conflict reproduction described above. No backend implementation/test files were edited, no paid or live catalog calls were made, and no commits/branch changes occurred. This checkpoint does not certify the forthcoming root fix, frontend fixes or a whole-product release.

## Narrow root follow-up — fix verified and approved (2026-12-04)

**Decision:** approve the root-authored changes within this narrow backend scope. The pool-conflict P1 above is **resolved**; no remaining actionable blocker was found. This supersedes the pending decision in the immediately preceding checkpoint and supports freezing this backend change set. It does not approve frontend changes or untested live integrations.

### Independently verified behavior

- **Merge before filtering:** `backend/app/main.py:548–551` now passes every combined pool record directly to `rank_titles`, preserving its conservative deduplicate-then-permitted order. Replayed the original FastAPI reproduction using Adult/unknown duplicates: no item is returned. Extended the independent in-memory API probe to both pool orders and to clean/Cheating duplicates; all four cases return an empty list under the applicable hard exclusion. The root's expanded recommendation regression also passes while retaining newly retrieved Fantasy/Romance candidates.
- **BL branch allocation:** `backend/app/catalog/service.py:66–109` accumulates each genre branch separately and interleaves them before global deduplication/truncation. An intercepted MCP probe with Yaoi IDs `[1,2,3]` and Shounen Ai IDs `[10,20,30]` produced `[1,10,2,20]` at limit four. Both requests retained a single distinct genre; they were not combined into an intersection. The existing two-page-per-branch bounds remain unchanged.
- **Exact title/alias promotion:** `backend/app/catalog/service.py:204–210` performs a stable exact normalized title/alias promotion after deduplication and before the limit, only for nonempty title searches. The independent probe put a primary-title match in the first branch and an alias match at the **end** of the second branch: results were `[1,30,10,2,20,3]`, preserving relative order within exact matches and remaining candidates. The new root regression additionally verifies the second branch's exact alias wins at limit one. This promotes matching candidates; it does not merge unrelated identities or assert a confirmed identification.
- **Prior narrow checks remain valid:** Adult/Hentai remain restricted, Smut remains erotica, Ecchi/BL remain unknown; empty browse uses `date_added`, nonempty title search uses `score`, and hidden-gem requests retain the 100-vote ceiling. These are bounded candidate-generation policies, not evidence of full-catalog recall.

### Final narrow-review evidence

```sh
PYTHONDONTWRITEBYTECODE=1 .venv/bin/python -m pytest \
  backend/tests/test_catalog_integrations.py backend/tests/test_regressions.py \
  backend/tests/test_ai_workflow.py backend/tests/test_ai_retrieval.py \
  -q -p no:cacheprovider
```

**61 passed in 2.64 seconds**, no skips. Ruff passed on the reviewed normalization, catalog service, API and root regression modules. The additional four-case API conflict probe and stable-order/BL allocation probe passed independently of the committed assertions. Tests used local synthetic fixtures, a local stdio MCP peer, optional installed OCR and in-memory/vector provider fixtures; no new live catalog or paid calls were made. Only this review report was edited; backend implementation and tests remained untouched.
