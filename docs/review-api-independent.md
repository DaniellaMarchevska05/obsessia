# Independent API re-review — resolution and approval

**Decision: approve the scoped API fixes under the documented single-worker, single-app-process topology. All five original findings are resolved in the reviewed implementation; no blocking issue remains in this re-review scope.** This approval does not cover multiple workers/replicas or the AI engine's semantic intent-merging implementation.

Re-reviewed `backend/app/main.py`, `backend/app/storage.py`, `backend/app/security.py`, `backend/tests/test_api_security.py`, and `backend/tests/test_regressions.py`. Only this report was edited. Tests ran through in-process ASGI clients, temporary SQLite databases, and the explicitly authorized PostgreSQL test database at port 55432. No live HTTP service was contacted, stopped, or restarted. Source references below refer to the re-reviewed version; the original report is retained afterward as historical evidence.

## Exact validation

Command:

```sh
PYTHONDONTWRITEBYTECODE=1 \
TEST_DATABASE_URL=postgresql+asyncpg://obsessia@127.0.0.1:55432/obsessia \
.venv/bin/python -m pytest \
  backend/tests/test_api_security.py backend/tests/test_regressions.py \
  -q -p no:cacheprovider
```

**Result: 14 passed in 1.26s; no skips.** This includes the PostgreSQL persistence/concurrent-collection test that was previously skipped. Additional independent probes below ran as inline Python, without changing production or test files. PostgreSQL probes registered a unique review account and queried only that owner's records.

## Resolution evidence

| Original finding | Implementation inspected | Independent resolution evidence |
| --- | --- | --- |
| P1: deadline allows late work and persistence | `security.py:43–74` now wraps the full ASGI application in `asyncio.timeout`; `main.py:634–636` installs it outside the request guards/body middleware. Default budget is 45 seconds; discovery/image budget is 190 seconds. | `test_deadline_cancels_engine_without_late_persistence` passed: shortened 50 ms budget cancels the 300 ms fixture, returns 504 within its 250 ms bound, and leaves no thread. Additional probe timed out a turn in an existing thread, then submitted another turn to that same thread: responses `504, 200`; persisted user queries were exactly `['start', 'next']`. The aborted turn did not persist and its lock was released. |
| P1: saved snapshots bypass tightened content controls | `main.py:308–312` filters collection titles and recomputes IDs; `415–425` filters library reads; `459–465`, `477–507` filter collection read and mutation responses. DNA also applies permission filtering at `597–605`. | `test_saved_snapshots_obey_tightened_content_controls` passed for both adult and unknown records: library/collection reads and PATCH/DELETE responses hide them after opt-out; DNA count becomes zero; re-enabling permissions restores saved library entries. Source inspection confirms filtering does not erase stored snapshots and `title_ids` is derived from the filtered list. |
| P2: concurrent thread turns lose history | `main.py:147–148` allocates 128 fixed lock stripes; `539–562` holds the owner/thread stripe across history read, engine work, and persistence. | SQLite regression passed with both turns persisted and the second engine invocation seeing the first. Independent PostgreSQL probe returned `[200, 200]`, saved `['start', 'turn A', 'turn B']`, observed peak engine concurrency **1**, and saw `['start', 'turn A']` in the last engine input. Cancellation/reuse probe above also passed. |
| P2: first-write upsert races yield 500 | `main.py:228–244` uses PostgreSQL/SQLite dialect INSERT with `ON CONFLICT DO UPDATE` on the record key, removing SELECT-then-INSERT merge behavior. Storage primary-key definition remains at `storage.py:13–18`. | Four concurrent initial SQLite library writes pass in the regression. Independent PostgreSQL probes issued four concurrent first writes each to library, taste, and feedback: **all 12 responses were 200**. PostgreSQL collection locking and persistence tests also passed. |
| P2: fragmented body buffering amplifies memory and replay cost | `security.py:15–38` coalesces bytes into a bytearray, checks its byte length before extension, and replays one message rather than retaining/popping an event list. The outer deadline also covers body reception. | 10,000-fragment coalescing regression passed. Repeated the original 100,000 one-byte-event tracemalloc probe, now including replay: **207,433 peak allocated bytes**, versus **19,201,712 bytes** in the original implementation. Replay returned exactly one 100,000-byte body with `more_body=False`. Existing streamed over-limit test still passed. |

### Topology and cancellation bounds

The striped locks are sufficient for the supported one-worker topology because all requests for the same owner/thread use the same in-process lock. Hash collisions may serialize unrelated threads but cannot lose their state. The stripes do not provide cross-process coordination: multiple workers or replicas require a database reservation/lock or equivalent shared serialization before this approval can be extended.

The cancellation evidence covers cancellable async discovery work and subsequent writes, including releasing a held thread lock. It does not claim that Python can preempt synchronous CPU work, terminate an already-running `to_thread` function, or undo a database commit already completed before cancellation. No real-network client-disconnect/slow-upload test was performed. These limits do not reopen the reproduced late-discovery-write issue, whose original failing scenario now passes.

## Discovery memory handoff

The API now reads persisted `intent` and supplies it to the engine as `{"role": "discovery_state", "plan": ...}`, followed by a feedback state entry and the latest 16 transcript messages (`main.py:550–555`). It stores `result.memory` as `intent` alongside at most 20 transcript messages (`558–562`). This occurs inside the same thread serialization scope.

An independent fixture returned an initial private marker in `DiscoveryResult.memory` and carried it forward from the supplied state on every turn:

- Sent **14 sequential turns** through the real API/storage path. The final engine input still contained the original marker, even though its first transcript turn had rolled out of the window.
- Final database state contained **20 transcript messages** and the original persisted intent. The last engine input contained **18 entries**: two state entries plus 16 transcript messages.
- Closed the app and opened a fresh app against the same temporary SQLite database, reused the persisted session, and continued the thread. The engine received the original marker after restart.
- Confirmed the private `memory` field was absent from every HTTP response examined.

**Integration concern, not an API-fix blocker:** the API replaces persisted intent with `result.memory` on every successful turn. The AI engine must consume the `discovery_state` entry and return a complete, bounded merged intent each time, including on fallback/no-result turns. Returning default empty memory erases earlier intent; rebuilding only from the last 16 transcript messages loses old constraints. The fixture proves transport, persistence, truncation separation, and privacy, **not** the real engine's >12-turn preservation. The AI owner's final integration test should use the actual engine, set a constraint early, continue past transcript truncation, and verify both retention and an intentional later correction. That semantic implementation remains outside this scoped approval.

---

## Historical initial review (findings now resolved above)


Reviewed only `backend/app/main.py`, `backend/app/storage.py`, `backend/app/security.py`, and `backend/tests/test_api_security.py`. No API or frontend source was changed. Findings below are from source inspection and isolated in-process reproductions using the supplied test fixtures and temporary SQLite databases. No running service was contacted.

## Findings

### P1 — Request deadline does not cancel downstream work or prevent late writes

**Location:** `backend/app/main.py:183–187` (timeout around `call_next`), with observable late persistence at `main.py:516–524`.

The `asyncio.timeout(45)` scope cancels the caller awaiting `call_next`, but the downstream application runs in the task group created by the HTTP middleware machinery. Returning a 504 does not terminate that work. A discovery request can report failure and still complete its provider call and commit a conversation afterward. A retry can create another thread or race with the late write. Hung downstream work also retains server resources beyond the intended deadline.

**Reproduction:** Instantiate `create_app` with `FixtureCatalog` and a discovery fixture whose `run` awaits `asyncio.sleep(0.2)`, sets a `finished` flag, and returns `DiscoveryResult(message="late result")`. Register a user. For a fast test, temporarily replace `asyncio.timeout` with a wrapper invoking the original timeout with `0.05` seconds. POST `/api/discover` with a valid Origin and query. Restore the original timeout immediately afterward. Inspect the `thread` records through `app.state.sessions`.

**Observed:** status `504`; TestClient returned after `0.219s`; the discovery fixture's `finished` flag was true; one thread had been persisted. This shortens only the configured duration to demonstrate the same cancellation structure. It does not establish wire-level response latency in a real ASGI server.

**Fix:** Put the deadline around the actual downstream application task, or around the endpoint operations and persistence in the task that executes them. Ensure cancellation is propagated to provider operations and rolls back unfinished transactions. Add a regression asserting both timely response and absence of late side effects after a timed-out request; also exercise client disconnect behavior.

### P1 — Tightening content controls does not gate saved title snapshots

**Location:** `backend/app/main.py:396–399`, `main.py:435–437`; collection mutation responses also return the entire unfiltered object through `main.py:253–269`, `main.py:447–475`.

Library and collection writes check the current content profile, but reads return their stored title snapshots directly. After disabling adult or unknown content, catalog detail correctly hides those records while library and collection responses still expose their names, covers, descriptions, and metadata. The frontend renders these responses directly. Changing content controls therefore does not apply across the reading room.

**Reproduction, using `FixtureCatalog`:**

1. Register and set the trusted Origin header.
2. PUT `/api/taste` with `{"allow_adult":true,"allow_unknown":true}`.
3. PUT `/api/library/adult` with `{}`. Create a collection and PUT `/api/collections/{id}/titles/adult`.
4. PUT `/api/taste` with `{"allow_adult":false,"allow_unknown":false}`.
5. GET `/api/catalog/adult`, `/api/library`, and `/api/collections`.

**Observed:** detail returned `404`; library returned `adult`; the collection returned its full `adult` snapshot. The same issue applies to previously saved unknown-rated titles. Patching the collection or removing a different title can also return the hidden snapshot.

**Fix:** Preserve saved entries in storage, but gate title-bearing read and mutation responses with the current profile. If hidden entries must remain manageable, return an explicit redacted representation and hidden count without cover/synopsis leakage. Test both adult and unknown opt-out transitions across library, collection reads, and collection mutation responses. Keep BL independent.

### P2 — Concurrent turns silently overwrite persisted conversation history

**Location:** `backend/app/main.py:510–524`; shared persistence helper at `main.py:227–230`.

Discovery reads the thread history before the potentially long engine call, then replaces the whole stored history afterward. Two requests for the same account/thread can both read the same initial history and successfully return, but the last commit discards the other request's turn. The response promises a persisted thread even though an accepted turn has disappeared. Engine context is stale in both requests as well.

**Reproduction:** Create a thread with query `start`. Use a discovery fixture whose next two `run` calls wait at an `asyncio.Event` barrier until both have arrived, then each returns `answer {query}`. Submit `turn A` and `turn B` concurrently with the same `thread_id` using `ThreadPoolExecutor(2)` and TestClient. Read the stored thread record afterward.

**Observed:** both requests returned `200`; both engine inputs contained only `start` and `answer start`; persisted history contained that initial pair and only `turn A` / `answer turn A`. The missing turn varies with scheduling.

**Fix:** Serialize processing per owner/thread across workers, or use a persisted version/reservation with conflict handling and retry. A process-local lock alone does not cover multiple workers. Merely atomically appending after generation prevents loss but still generates against stale context; choose and document the intended concurrency semantics. Add a concurrent same-thread test and a thread persistence test across app restarts.

### P2 — Generic “upsert” fails when two requests create the same record concurrently

**Location:** `backend/app/main.py:227–230`; record primary key at `backend/app/storage.py:13–18`.

`AsyncSession.merge` is a read followed by an insert/update, not a database-atomic upsert. If both requests observe a missing record, both attempt INSERT and one fails with an unhandled primary-key conflict. This affects initial taste saves, first library saves, and first feedback writes. Collection mutation locking does not protect this helper.

**Reproduction:** In an isolated test, wrap `AsyncSession.merge` to await the original method, then synchronize two `kind == "library"` calls with an event barrier before returning to `put`. This forces the valid interleaving in which both sessions have read the absent row before either commits. Register once and concurrently PUT `/api/library/safe` with progress 1 and 2. Use TestClient with `raise_server_exceptions=False`.

**Observed:** one response was `200`; the other was `500 Internal Server Error`.

**Fix:** Use the dialect's atomic `INSERT ... ON CONFLICT DO UPDATE`, or recover from the insert conflict in a fresh transaction with explicit last-write semantics. Test concurrent first writes on SQLite and PostgreSQL, separately from the already-tested collection edit path.

### P2 — Body byte limit does not bound buffered event memory; replay is quadratic

**Location:** `backend/app/security.py:13–29`.

The middleware stores every ASGI receive message dictionary, including empty chunks, while accounting only for body bytes. Highly fragmented requests consume far more memory than the 6 MiB byte budget implies. Replaying with `chunks.pop(0)` then shifts the remaining list on every read, adding quadratic CPU work. This is relevant to chunked/slow uploads and JSON bodies before parsing or authentication.

**Reproduction:** Invoke `BodyLimitMiddleware` with an async `receive` yielding 100,000 distinct `http.request` dictionaries, each with a one-byte body, with `more_body=True` until the last message. Start `tracemalloc` before invocation and inspect peak allocation at entry to the downstream app.

**Observed:** `100000` body bytes produced `19201712` peak allocated bytes, before downstream parsing. Empty chunks are accepted without advancing the byte counter. This is an ASGI-layer reproduction; the exact fragmentation a remote client can induce depends on the deployed server/transport.

**Fix:** Coalesce into a bounded byte buffer or bounded spool instead of retaining arbitrary event dictionaries, and replay using a single message or constant-time iterator/deque. Ignore empty body events safely and enforce a body-read deadline through an effective cancellation mechanism. Add a fragmented-stream test that bounds allocation and replay work, not only total payload bytes.

## Validation and coverage limits

- Ran `.venv/bin/python -m pytest backend/tests/test_api_security.py -q -p no:cacheprovider`: **9 passed, 1 skipped**. PostgreSQL coverage was skipped because `TEST_DATABASE_URL` was unset.
- Executed the isolated reproductions above; all five observations reproduced without changing API files.
- Existing tests cover basic Origin rejection, cookie flags, logout invalidation, another account's library/thread isolation, catalog content defaults, invalid-image bytes, streamed byte overflow, weighted-history basics, and collection concurrency. They do not cover the five failures above.
- Inspection found owner-qualified record access and hashed, expiring session tokens; no cross-account read/write bypass was demonstrated. This is not a claim that every authentication or deployment configuration is secure.
- Upload inspection found declared MIME/decoded format checks, a 5 MiB file limit, a 20-million-pixel ceiling, and file closure after reading. The deadline and event-buffer findings still affect the upload path.
- No independent PostgreSQL execution, actual network slow-upload/disconnect exercise, or review of catalog, AI, observability, domain models, or infrastructure was performed; those were outside this review's scope.
