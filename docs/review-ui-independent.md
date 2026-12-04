# Independent frontend review

## Current decision — approved within reviewed scope

**2026-12-04: All nine original findings and both subsequent P2 recovery findings passed independent browser reproductions after fixes. No unresolved blockers remain within this review's scope.** The final two recovery checks ran against frozen current files on Vite 5174. Historical findings below describe the earlier implementation, not outstanding issues. API responses were intercepted with synthetic fixtures; the lead owns the separate full real-API suite. No implementation files were changed by this reviewer.

Reviewed 2026-12-04 against current frontend source, including the author's completed topbar sign-out, DNA-label and collection-color changes. Reviewer did not author frontend implementation. This report is the only file written during review; no fixes were applied.

## Release-blocking findings

### P1 — A late discovery response restores private conversation content after logout

`frontend/src/App.tsx:505`, `frontend/src/App.tsx:526`, `frontend/src/App.tsx:189`.

**Reproduced in Chromium against the current sign-out implementation:**

1. Authenticate account A; open Find a story.
2. Submit `PRIVATE OLD ACCOUNT QUERY`; hold the `/api/discover` response.
3. Navigate to Explore. Its catalog request completes, clearing the shared `loading` flag even though discovery remains pending.
4. Click the topbar Sign out button; logout completes and clears local conversation state.
5. Release the old discovery response with message `PRIVATE OLD ACCOUNT ANSWER` and `thread_id: old-thread`.
6. Open Find a story while signed out.

**Observed:** `Sign in to discover` is visible **alongside both the old private query and private answer**. The late continuation also restores the old thread and candidates. The current logout clearing is real, but outstanding callbacks are not scoped to the session that created them. This is a client-side privacy leak, not a demonstrated server authorization bypass.

**Fix:** introduce an auth/session generation and request identity checked before every private-response state update; invalidate it on logout/account change. Cancel outstanding requests where possible. Render transcript/candidate state only for its owning authenticated session. Do not rely on one shared loading Boolean to prevent logout. Apply equivalent ownership guards to the selected-title library/collection reads at `App.tsx:146`.

**Regression:** delay discovery, navigate, logout, resolve the old request, and assert neither transcript nor thread/candidates reappear; repeat after signing in as B.

### P1 — Concurrent content-control saves can silently re-enable adult content

`frontend/src/App.tsx:396`.

Both checkboxes send the entire `taste` snapshot and remain enabled while requests are pending. State updates only after each request finishes, so the second click uses the pre-first-click snapshot.

**Reproduced:** begin with adult and unknown both enabled; hold both PUT responses. Click adult off, then unknown off. Captured requests are `{adult:false, unknown:true}` followed by `{adult:true, unknown:false}`. After completing them in submission order, adult is checked again. The second request itself reinstates an explicitly disabled permission; this does not require response reordering.

**Fix:** serialize preference writes or disable the dependent controls until the save finishes; maintain a coherent pending draft and reject stale save completions. Preserve both user choices in the final persisted profile.

**Regression:** perform both opt-outs with delayed responses in both completion orders; final UI and saved profile must have both flags false.

## Other actionable findings

### P2 — Mode changes do not isolate threads, transcripts or in-flight results

`frontend/src/App.tsx:462`, `frontend/src/App.tsx:526`, `frontend/src/App.tsx:535`.

Switching discovery mode resets only `thread`, leaving old messages/candidates visible. A pending old-mode response can restore its thread after that reset.

**Reproduced requests:** first `{query:"BL without cheating", mode:"conversation"}`; switch to Find a forgotten title before resolving it; release its response with `old-thread`; submit `more`. The second request is `{query:"more", mode:"title_finder", thread_id:"old-thread"}`. Thus the intended mode reset is undone by an old response. Clicking the already active mode also resets the thread while keeping the displayed transcript.

**Fix:** either keep separate state per mode or atomically reset transcript/results/thread with a mode generation; ignore completions for obsolete modes. Do not reset when selecting the already active mode. Add a visible new-conversation action if starting over is intended.

### P2 — Explore results replace discovery candidates under an unchanged answer

`frontend/src/App.tsx:35`, `frontend/src/App.tsx:114`, `frontend/src/App.tsx:536`, `frontend/src/App.tsx:595`.

Explore and Find a story share `titles`, `recommendations`, and the input `query`. Discovery transcript/thread are separate and survive navigation.

**Reproduced:** complete discovery with a `Discovery Fixture` candidate, visit Explore returning `Browse Fixture`, then return to Find a story. The old discovery answer remains, but its card is now `Browse Fixture`. This falsely presents unrelated browse results as that answer's recommendations. An in-flight discovery result can conversely overwrite a currently visible Explore shelf.

**Fix:** keep browse state and discovery state separate, including input drafts, result lists, warnings and request ownership. Test navigation in both directions with responses delayed.

### P2 — Late library hydration overwrites edits; save is enabled before stored state is known

`frontend/src/App.tsx:146`, `frontend/src/TitleDialog.tsx:67`, `frontend/src/TitleDialog.tsx:142`.

The dialog immediately renders editable default values, starts an untracked `/library` request, and keys the entire form by the fetched entry JSON. That request does not set a dialog-specific loading state.

**Reproduced:** open a title with the library response held; enter chapter `7`; release an existing saved entry at chapter `20`. The form remounts and the field changes to `20`, discarding the user's edit. Before hydration, saving can instead send default `wishlist/0/null/false` over an existing entry.

**Fix:** hydrate the selected entry before enabling save, or explicitly preserve dirty fields across late responses. Track selected ID/session generation for hydration. Do not remount a dirty form when unrelated library snapshots arrive.

### P2 — Title details never fetch or verify the selected detail record

`frontend/src/App.tsx:146`, `frontend/src/App.tsx:219`, `frontend/src/TitleDialog.tsx:39`.

Opening a card copies its list/library snapshot into `selected`; only library and collection endpoints are subsequently requested. The contract's `GET /catalog/{id}` is never used.

**Reproduced:** provide a stale list synopsis and configure `/catalog/mu%3A1` to return a fresh detail. Opening the dialog makes **zero detail requests** and shows the stale synopsis. Expired, newly restricted or unavailable detail therefore has no loading/error/filtering transition; full aliases/metadata can also be absent indefinitely.

**Fix:** fetch the encoded selected ID with current content permissions, validate that the returned `id` matches the selection, and ignore results for a subsequently selected ID/session. Handle unavailable/restricted responses before presenting actionable detail. Test delayed A/B selection, mismatched IDs and changed content eligibility. No actual wrong-ID provider response was claimed here; the current UI never asks for one.

### P2 — Authentication expiry has no UI transition

`frontend/src/api.ts:69`, `frontend/src/App.tsx:55`, `frontend/src/App.tsx:496`.

The API wrapper throws a plain message and discards status. The app does not clear or revalidate `user` on 401. Only the initial `/auth/me` request establishes auth state.

**Reproduced:** after an authenticated discovery, return 401 `Sign in required` to the next discovery request. The app displays an error but retains the authenticated form; `Sign in to discover` remains absent. The account name is still rendered. Current topbar offers Sign out, not a reauthentication action, so the user must infer a logout/login workaround.

**Fix:** preserve status in a typed API error and coordinate 401 handling with an auth transition that invalidates private requests/state and offers sign-in. Distinguish initial anonymous `/auth/me` from expiry of a previously authenticated session.

### P2 — Global Retry does not retry failed discovery or mutations

`frontend/src/App.tsx:305`, `frontend/src/App.tsx:92`.

Retry only increments `reload`, which reruns the page-fetch effect. Find a story has no fetch path; failed POST/PUT operations are not retained for retry.

**Reproduced:** a failed discovery produced two total discovery requests including the earlier success; clicking Retry left the count at two and removed the error. No retry occurred. This also offers a misleading recovery control for save errors.

**Fix:** attach Retry to the failed operation, or provide an accurate action such as resubmit/sign-in. Do not silently dismiss a failed mutation while presenting the action as retry. Keep catalog retry behavior covered separately.

### P2 — Dialogs claim modal behavior but leave background controls interactive

`frontend/src/TitleDialog.tsx:31`, `frontend/src/AuthDialog.tsx:23`, `frontend/src/App.tsx:155`, `frontend/src/style.css:453`.

The app renders `<dialog open aria-modal="true">`; it never calls `showModal()`. The box-shadow overlay does not make the background inert. The manual focus trap selects the first dialog and does not establish a modal stack.

**Reproduced:** open a public title dialog, then click the visible background topbar Sign in button. There are now two open dialogs, neither matches `:modal`; focus lands in the sign-in dialog while the title dialog also remains open. Background interactions contradict the declared modal semantics and can change application state behind a dialog.

**Fix:** use native modal lifecycle or an accessible dialog primitive with background inertness and one active modal owner. Ensure focus goes to the active dialog, Escape closes that dialog, and focus returns to its trigger. Name the policy dialog as well. Test pointer, Tab/Shift+Tab and screen-reader navigation. [Guidelines reviewed](https://raw.githubusercontent.com/vercel-labs/web-interface-guidelines/main/command.md).

## Evidence and limits

- Reviewed `App.tsx`, API wrapper, title/auth dialogs, collections, library, taste, story cards, cover rendering, CSS, and existing Playwright tests. References reflect the current disk after the author's sign-out changes; future edits may move line numbers.
- Ran read-only Chromium probes against the existing local Vite server, intercepting `/api/**` with synthetic fixtures and deliberately delayed responses. All findings marked reproduced came from browser behavior/network captures. No real account data, provider traffic, paid integrations or backend mutations were used in those probes.
- Probe outputs included: detail request count `0`; edited chapter `7 → 20`; old mode thread sent in a new mode; old query/answer visible beside the signed-out CTA; adult flag re-enabled by the second PUT; browse card under old discovery answer; failed discovery Retry issuing no request; two simultaneous non-modal dialogs.
- One initial probe expected the old account-name button and timed out after the UI author replaced it with a label. That account-switch path was discarded. The late-response/logout issue was then reproduced separately against the updated sign-out implementation.
- A final current-disk auth-expiry probe confirmed `accountLabel: Reader A`, no sign-in CTA, and an active clues form after 401. Clicking Retry kept the discovery request count at one and cleared the alert.
- Positive checks: cookie credentials are included, title IDs are URL-encoded for library writes, React text rendering is used rather than raw HTML, source links restrict HTTP(S), spoiler synopsis requires expansion, forms have labels, errors use alerts, reduced-motion CSS exists, and the main page-fetch effect rejects stale responses. These do not resolve the isolated asynchronous callback issues above.
- This was a bounded interaction/security/state review, not a full WCAG certification, cross-browser audit or new implementation pass. Existing test files were read; no frontend files/tests were edited or newly generated. Logout visibility, weighted DNA labels and collection-color support are excluded as already-owned fixes.

## AI/catalog freeze status

Implementation remained frozen during this review. Final owned test command passed **49 tests**, including timeout-memory retention; Ruff checks passed. The earlier full backend/evaluation run passed **73 tests, 1 skipped** (isolated PostgreSQL database unavailable), before the final additional owned regressions. Real MangaUpdates MCP graph and local Tesseract were exercised; paid models, production MangaDex MCP, search MCP and remote Qdrant remained unverified live. No new dependencies, commits or branch changes were made by this reviewer.

## Independent re-review of the original nine findings — passed

Repeated the original interaction paths in Chromium against current Vite 5174 with intercepted `/api/**` responses:

- Delayed account A discovery completed after logout and account B login: neither A's private query nor answer returned.
- Adult and unknown opt-outs in both click orders: writes serialized and the final payload/UI preserved both flags as false.
- Delayed old-mode response could not restore its thread; a new mode started without that thread, and reselecting the active mode retained its current thread.
- Browse and discovery retained separate candidates and query drafts across navigation.
- Title editing stayed unavailable until library hydration completed; saved chapter 20 hydrated correctly and a subsequent chapter 7 edit remained intact.
- Detail fetch used the encoded selected ID and fresh synopsis. Delayed A/B selections, mismatched IDs and restricted responses did not expose a stale or actionable invalid detail.
- Discovery 401 cleared private/authenticated state and offered sign-in.
- Failed discovery retried its POST; failed reading-save retry preserved the original chapter 7 payload.
- Native modal blocked background pointer actions, kept Tab/Shift+Tab inside the dialog and restored trigger focus on Escape at 1440px and 390px.

These checks closed the original nine findings. This pass identified the following two additional recovery findings, subsequently fixed and independently verified below.

## Historical P2 recovery findings — both resolved

### P2 — Failed initial preferences load offered a retry that did not refetch

**Exact reproduction before the final fix:**

1. Authenticate account A and return 503 `Taste temporarily unavailable` for the initial `GET /api/taste`.
2. Open Content controls; both checkboxes are disabled because preferences have not hydrated.
3. Click the displayed generic Retry button.

**Observed before fix:** taste request count stayed at `1`, the error disappeared, and controls remained disabled. The retry incremented the page-fetch reload counter, while the taste effect depended only on the user. The profile could not recover through the offered action.

**Final independent replay — passed:** the dedicated Retry preferences action issued a second `GET /api/taste`. That response was deliberately held; controls remained disabled until it completed. Returning the stored profile enabled the controls, restored unknown=`true` and adult=`false`, and removed the error. Captured result: `tasteCalls: 2, enabled: true, savedUnknown: true, savedAdult: false`. Source inspection confirms the taste effect now depends on its own reload counter and keeps a separate error state.

### P2 — Failed logout retry survived account switch and could log out the new session

**Exact reproduction before the final fix:**

1. Authenticate account A; click Sign out and return 503 `Logout unavailable` from `POST /api/auth/logout`.
2. Local auth clears and Retry sign out appears.
3. Sign in as account B successfully.
4. Click the still-visible Retry sign out from A's failed operation.

**Observed before fix:** a second logout request was issued under the current session while the UI still showed Reader B. Captured result: `retriesAfterBLogin: 1, logoutCalls: 2, accountLabel: "Reader B"`. The intercepted browser request demonstrated the stale operation; no real user session was logged out during review. The stored retry closure had no original-session check before invocation, and its error/retry state survived the account change.

**Final independent replay — passed:** after A's failed logout and B's successful login, the old retry and error were absent and the logout request count stayed at `1`. B's own Sign out was enabled; invoking it issued the second logout request and cleared the account label, restoring Sign in. Captured result: `oldRetryAfterBLogin: 0, logoutCallsBeforeOwnBLogout: 1, logoutCallsAfterOwnBLogout: 2, accountLabelCount: 0`. Source inspection confirms retry ownership is checked before invoking the closure, and session invalidation resets operation error, retry and pending/busy state.

### Final verification limits

The final pass replayed only these two accepted recovery findings, as requested. Both independent browser probes passed against frozen current files. No frontend tests, application code, backend services or user data were modified. The author's reported mock-suite totals and the lead's real-API suite are separate evidence and are not represented here as reviewer-run tests.
