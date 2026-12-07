# Independent authentication and shared-alert review

Status: **Approved for the independently reviewed auth and shared-alert scope; no remaining actionable blockers.** 2026-12-07. Read-only implementation review; no implementation edits or commits.

## Findings and resolution

| Before | After | Evidence |
| --- | --- | --- |
| P2: auth retry reused old credentials; switching modes retained the prior request/error. | Resolved. Fresh validated submissions, keyed mode state, cancellation and session/operation ownership guards prevent stale completion. | Independent edited-email, registration switch, dismissed pending-success and keyboard probes; focused auth/ownership tests. |
| P3: native validation lacked associated field feedback; error text subsequently changed accessible names. | Resolved. Stable label text, associated inline errors, first-invalid focus, and no native popup. | Final independent matrix uses exact Email/Display name names after validation; focused constraint tests passed. |
| P3: loading only dimmed the submit control. | Resolved. Progress label and live status outside the busy form; mode switching disabled, dismissal retained. | Desktop/mobile/short-height captures and focused tests. |
| P3: retry buttons flowed inside error prose. | Resolved within alerts. Shared message/action rows have an 8px gap and aligned edges. | Independent 40-state shared-alert capture matrix and focused feedback tests. |
| P2: shared form retries replayed captured drafts after edits. | Resolved for failed and pending-then-failed edits. `clearError` invalidates the payload; `canRetry` prevents a late failure from showing a no-op retry. | Taste probe changed adult content from on to off during a delayed save: one request, edited value retained, failure visible, retry absent. Focused taste/collection/reading regressions passed. |
| P3: discovery failure panel touched the controls above it. | Resolved. Feedback now follows the clues field, immediately before submit, with a 16px gap to the action. | Final independent feedback tests and desktop/tablet/mobile captures; no touching controls or clipped feedback. |
| P3: unexpected discovery exceptions became reader-facing diagnostics. | Resolved. `useOperation` only preserves curated `ApiError`/`UserInputError` messages; other exceptions receive a safe fallback. | Independent `items: null` probe now displays “Something went wrong. Please try again.” Missing/oversized-image validation remains useful; final regression tests passed. |

Root’s Taste feedback-locality finding is also resolved: the alert now precedes Save my taste with a 24px gap. Final tests verify the whole alert remains in view at the point of submission, including 320px width. Refreshed Taste/Discovery captures at 1440/768/390/320 were inspected.

The later missing-Password screenshot concern was **not reproduced**. The reported loading PNG was byte-for-byte identical to the earlier independently inspected capture and visibly contained the label (SHA-256 `bb5236198beefdf787f44200d8886c30aef5bfcfe87547df9c05bf0d4d4b6653`). The final implementation nevertheless uses an explicit label span and `aria-labelledby`; strengthened visibility/text-geometry checks pass, and the fresh 390px loading capture shows the label.

## Independent evidence

- Final corrections: `E2E_PORT=5196 npx playwright test tests/feedback.spec.ts tests/discovery-copy.spec.ts --output=/tmp/obsessia-auth-review-final --workers=2 --reporter=line`: **12 passed, zero skips, 16.7s**. Includes feedback placement, edited/pending retries, malformed discovery fallback, and preserved local image validation.
- Final label refinement: `E2E_PORT=5196 npx playwright test tests/auth-polish.spec.ts -g 'auth states have compact accessible feedback' --output=/tmp/obsessia-auth-review-label --workers=2 --reporter=line`: **2 passed, zero skips, 8.8s**. Each project exercises all five viewport/height combinations with visible-label geometry assertions.
- Inspected final independent captures under `/tmp/obsessia-auth-review-final` and `/tmp/obsessia-auth-review-label`, plus author evidence `.runtime/auth-polish/review-fixes/review-fixes-sheet.png` and individual 320px Taste/Discovery and 768px Discovery images.

- `E2E_PORT=5196 npx playwright test tests/auth-polish.spec.ts tests/feedback.spec.ts tests/request-errors.spec.ts tests/ownership.spec.ts --output=/tmp/obsessia-auth-review-tests --workers=2 --reporter=line`: **48 passed, zero skips, 36.2s**.
- `/tmp/obsessia-auth-after.mjs`: **75 state/outcome checks**, at 1440×1000, 768×1024, 390×844, 320×844 and 390×400. Covers default/focus/validation/loading, login 401, registration 409, 429, network/503, fresh resubmission, mode reset, focus wrapping, Escape/return, and pending-dismissal isolation. Final rerun uses exact accessible names. Captures/data: `/tmp/obsessia-auth-after`.
- `/tmp/obsessia-shared-alerts.mjs`: **40 captures**, ten error surfaces at 1440/768/390/320: shelf fetch, taste hydration, library/collection/DNA fetch, taste/collection mutations, discovery, detail fetch and reading mutation. Error messages exclude diagnostic canaries; action rows remain separate, controls are at least 44px tall, and alerts have no horizontal overflow. Representative captures inspected visually across all widths and surface types.
- `/tmp/obsessia-auth-pending-edit.mjs` verifies the pending-edit failure case. `/tmp/obsessia-alert-malformed.mjs` first reproduced the unexpected-exception message, then verified the final safe fallback. These are targeted intercepted browser probes, not production incidents.
- Baseline evidence remains in `/tmp/obsessia-auth-baseline` (65 state/outcome checks and the independently reproduced auth mode race).

Review uses [Web Interface Guidelines](https://raw.githubusercontent.com/vercel-labs/web-interface-guidelines/main/command.md), the Emil design-engineering skill and the project design system. Auth styling is compact and legible; focus remains visible, and short-height dialogs scroll. All review traffic uses synthetic intercepted fixtures; no real accounts or provider requests. Screen-reader announcement timing was checked structurally, not with assistive-technology software. This report does not claim full-suite, backend or deployment approval. Root reports the full suite at 144 passed with zero skips before the final label refinement; that is separate from the independent runs listed above. Scope is now approved and this report is frozen.
