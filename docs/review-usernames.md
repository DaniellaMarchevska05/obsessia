# Independent unique-username review

**Current decision: APPROVED, including the reopened SQLite concurrent-claim race.** The claim-recovery P2 and subsequent SQLite race are resolved after independent targeted verification. No remaining blocker was observed in the reviewed scope. Prior PostgreSQL, data-preservation and UI conclusions remain unchanged. The reviewer made no implementation or Git changes and did not migrate the live database.

## Scope

Review the additive username registry, NFKC/trim/casefold uniqueness, registration atomicity and conflict codes, legacy reservation ownership, startup/migration concurrency, session isolation, and the required username dialog's keyboard and error recovery. Only this report is owned by the reviewer. Independent database work must use an isolated temporary SQLite database or the dedicated `obsessia_username_test` PostgreSQL database, with no overlapping destructive run by an author.

## Historical finding — resolved

**P2 — claim retry after successful commit could strand the dialog.** Initially `claim_username` in `backend/app/main.py` returned `username_already_set` whenever the account already owned a claim, including an identical repeat. The UI mapped it to a generic failure. A successful database commit followed by a lost HTTP response, or completion in another tab, could therefore leave the claim dialog open indefinitely. This was reported from code inspection before freeze.

**Resolution verified:** an already-owned account returns its current persisted user unchanged, including the concurrent-winner recovery path. Independent API probes confirmed identical and different-name retries return the same winner without renaming. Two concurrent requests for different free names by the same legacy account both returned the same persisted winner. The browser recovered after a simulated lost response and accepted that persisted name even when the retry proposed a different name.

## SQLite race follow-up — resolved

CI exposed an intermittent same-account reserved-name race: concurrent requests returned `[409, 200]` instead of both returning the persisted winner. The frozen fix starts SQLite `BEGIN IMMEDIATE` before reading claim ownership, serializing the ownership decision; PostgreSQL retains its existing row-lock path.

Independent stress used a fresh temporary old-schema SQLite database: **30 rounds, 150 simultaneous same-account claims**, with case, whitespace and fullwidth variants. Every request returned 200 and the same persisted winner within its round. All 30 competing legacy-owner attempts returned `username_taken`; all 30 different-name retries returned the unchanged winner. Registry ownership, original password hashes, sessions and per-owner progress were preserved. The two deterministic SQLite serialization regressions also passed (**2 passed, 24 deselected**), covering same-account recovery and competing-owner exclusion.

The reopened finding is approved as resolved. Root separately reports the final full backend run **205 passed, 88% coverage**, Ruff passed, and a healthy live PostgreSQL API restart. No additional frontend or PostgreSQL test run was performed by this reviewer for this SQLite-only follow-up.

## Initial observations

- The registry has a normalized-key primary key, nullable unique owner ID, and an account foreign key. PostgreSQL uses deterministic `C` collation for the key.
- Initialization uses an advisory transaction lock and an account-table write-conflicting lock on PostgreSQL, or `BEGIN IMMEDIATE` on SQLite, plus a migration marker. Unique legacy groups receive an owner; duplicate groups receive an unowned reservation. Accounts themselves are not renamed by migration.
- Invalid legacy names are preserved without an assigned claim, requiring an explicit choice rather than silently accepting an invalid username or renaming the account.
- Registration stages the account and claim in one transaction. Claiming an old reserved key checks the account's existing normalized name and conditionally updates only an unowned reservation.
- The frontend gates ordinary rendering and taste hydration on `needs_username`; successful completion checks the returned account ID and an explicit false flag. Session invalidation aborts pending requests. Failed signout retains the gate and offers retry.

## Independent verification

An independently written inline Python probe used a fresh temporary SQLite database containing only the old account/session/record tables. It exercised the current application and storage code without modifying source or sharing a database with author/root tests. All six checks passed:

1. Three simultaneous initializers produced one migration marker. `Straße`, `STRASSE` and fullwidth `Ｓｔｒａｓｓｅ` shared one reserved key; a unique `Café` received its owner; an invalid blank name remained unassigned. Original names, password hashes, sessions and per-owner saved progress/record data were preserved.
2. An unrelated unassigned account could not take that reservation. Two affected owners racing for it produced exactly one success and one `username_taken` conflict.
3. Repeated claims after success, including a different proposed name, returned the persisted owner/name unchanged.
4. Two simultaneous different-name claims by the same account both returned one winner; only one claim belonged to that owner. Sessions and reading records were unchanged.
5. A subsequent application restart left the registry and migrated account data unchanged.
6. Concurrent `ﬃ`/`FFI` registrations produced exactly one account/claim/session and one structured `username_taken` response, with no losing account left behind.

Independent Playwright probes used a separate Node browser/context on the current frontend with intercepted API responses. They passed:

- No taste/catalog reads while the username gate was active; blank normalized input prevented a request and received focused, associated validation.
- Recognized username collisions displayed authored text; unknown 409 codes and raw server canaries did not leak into the UI.
- A simulated failed/lost claim response kept the gate closed; retry with a persisted successful result completed the gate and then loaded account preferences.
- Signout during a pending claim canceled its ownership. A failed signout retained the dialog with retry; successful retry allowed account B to sign in, and releasing A's late claim response did not replace B.
- Escape did not dismiss the required task. Eight forward and eight reverse Tab presses at each viewport stayed inside the dialog.

## Rendered inspection

Captured and actually viewed all four conflict states. Labels, hint, authored error, primary action and signout remain visible and aligned, with no document overflow. The approved red/DM Sans auth styling and 400px desktop form constraint are preserved.

| Viewport | Dialog width | Document width | Result |
| --- | ---: | ---: | --- |
| 1440×1000 | 400px | 1440px | Pass |
| 768×1024 | 400px | 768px | Pass |
| 390×844 | 352px | 390px | Pass |
| 320×568 | 282px | 320px | Pass |

Evidence: `.runtime/review-usernames/claim-error-{1440,768,390,320}.png` and `.runtime/review-usernames/evidence.json`.

## Scope and reported wider checks

The independent database runs used isolated SQLite; PostgreSQL locking and constraint paths were inspected but not independently rerun. Root reports **203 backend tests passed, including PostgreSQL, with 88% coverage; 154 real-fixture browser tests passed with no skips; build and Ruff passed**. Root additionally reports an old-schema real-API browser smoke with duplicate legacy owners and saved progress 7/14, including conflict, new choice, retry and reload preservation. Those are root's results, separate from the independent probes above.

This is approval of the reviewed implementation and affected UI, not a claim that the live PostgreSQL migration has already been applied. Root retains backup, deployment/migration and Git ownership. No new rename feature was introduced: the first successful username choice remains authoritative.

UI inspection follows the repository design system and relevant [Web Interface Guidelines](https://raw.githubusercontent.com/vercel-labs/web-interface-guidelines/main/command.md).
