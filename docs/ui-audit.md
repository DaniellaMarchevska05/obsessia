# UI/UX audit — December 2026

The initial design-system audit below records its original 54-test acceptance. The subsequent [first-visit correction](first-visit.md) populates anonymous browsing, preserves saved content restrictions and adds session-transition regressions.

## Scope and ownership

Preserve the user-selected AniList/Lezhin direction while correcting layout, typography, spacing, responsive behavior and form ergonomics. `obsessia-ui` implements `frontend/**` at medium reasoning effort. `obsessia-ai` independently reviews at high effort, confirmed through the supported Codex model/effort controls. The lead owns documentation, real-provider acceptance, Git and CI. Coordination uses the existing Herdr agents in workspace w6.

The audit includes all six application pages and 404, sign-in/sign-up, title details, Privacy/Terms, content controls, empty/populated states, recommendations and all three discovery modes. Desktop is 1440×1000, tablet 768×1024, mobile 390×844; additional narrow and enlarged-text checks exercise the responsive limits.

## Findings and repairs

| Observed problem                                                                           | Repair                                                                                                                     |
| ------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------- |
| Authentication was 760px wide on desktop; labels were cramped and the two actions touched. | Dedicated 400px auth dialog, full-width controls and primary submission, consistent field rhythm, subtle text mode switch. |
| Unrelated 37–38px fields and small form text varied between pages.                         | Shared 44px control and 16px form-text tokens, visible labels and associated helper text.                                  |
| Form boundaries were faint, and compact disclosures/footer actions were hard to target.    | Semantic input/focus colors and larger interaction areas while retaining small metadata.                                   |
| Collection creation/editing fields and action baselines did not align.                     | Responsive form grids with explicit action groups and title-associated removal actions.                                    |
| Taste labels also capitalized helper sentences and accumulated inconsistent margins.       | Sentence-case labels and a shared field/group rhythm.                                                                      |
| Finder and screenshot modes used recommendation-oriented instructions.                     | Mode-specific instructions and submission actions, with uncertainty/capability information preserved.                      |
| A mobile navigation button intercepted its own click after resizing across breakpoints.    | Restructured header and scrollable navigation; actual click checks accompany overflow measurements.                        |
| CSS values and special-case offsets lacked a shared contract.                              | Reusable foundations and component rules in [the design system](design-system.md), required by `AGENTS.md`.                |

Initial evidence was captured while implementation began; it is an observation set, not a frozen pixel-diff baseline. The independent [review record](review-design-system.md) distinguishes initial findings from final verification.

## Reproduce the rendered capture

Install the frontend dependencies and Playwright Chromium, then start the normal local app with `scripts/dev.sh`. With that app on port 5174:

```sh
node scripts/visual-audit.mjs
```

The script only accepts loopback hosts. It creates disposable local accounts and reading records, explicitly opts those accounts into unknown content ratings, and uses the running API's actual catalog records. It never fabricates production titles. To use the deterministic test catalog, run `evaluation.e2e_server:app` on port 8001 and a separate Vite process with `VITE_PROXY_TARGET=http://127.0.0.1:8001`; set `AUDIT_URL` to that Vite URL and include its origin in the fixture server's `ALLOWED_ORIGINS`.

`AUDIT_OUTPUT` selects the evidence directory (default `.runtime/visual-audit`). `report.json` lists screenshots, measured document/viewport widths and capture/runtime errors. Screenshots require human visual inspection: passing the script only confirms capture and basic geometry. The independent reviewer also uses explicitly intercepted synthetic data for repeatable state and stress checks.

For functional and layout regressions, start the fixture API and run `E2E_PORT=5175 npm --prefix frontend run test:e2e` when the normal preview already occupies 5174. The fixture API must allow `http://localhost:5175`. CI runs the same suite, builds the frontend, and retains Playwright evidence in the `playwright-results` artifact, including successful runs.

## Final verification

The final local build passes. **54 Playwright tests pass with no skips**, including the real fixture-API lifecycle, original content/session regressions, auth geometry, resize navigation, long content and doubled-text overlap checks. After shortening collection removal labels, all six focused layout tests passed again; the full title remains in the accessible name. A repeated local run encountered the fixture server's rate limit; the final full run used a freshly restarted owned fixture process. Production limits were not changed and assertions were not removed.

The lead captured **66 real-API states** (22 at each standard viewport) with zero capture errors and zero document-width overflow. All page/state contact sheets were visually inspected, with full-resolution checks of forms, title details, collections, shelves and the repaired text-enlargement layout. After the final header repair, the 66-state capture was repeated in `.runtime/visual-audit-accepted`; all three catalog layouts, auth forms and the affected enlarged-text layout were rechecked. Capture scrolls ordinary pages to load lazy covers and uses viewport-only screenshots for fixed dialogs, avoiding full-page overlay artifacts.

The independent enlarged-text review found an additional blocker: at 320px with doubled text, absolute-positioned catalog tabs obscured the heading and the account action obscured the wordmark. Natural wrapping layout for heading/tabs and brand/account controls repaired this. Explicit non-overlap assertions and visual rechecks confirm the repair.

First covers now start at **276px desktop, 313px tablet and 353px mobile**. The mobile regression budget deliberately moves from 320px to 360px to retain 44px touch targets; desktop retains its under-280px check. The constrained auth dialog measures 400px on desktop/tablet and fits within the mobile viewport. Input boundaries use `#7b8492`; primary red, muted text and field-boundary contrast were checked independently.

See the [independent review](review-design-system.md) for its final decision and stress-check evidence. This is Chromium visual acceptance, not a claim of exhaustive browser, assistive-technology or native-device certification. The text-enlargement probe doubles computed font sizes and line heights; it is not native browser zoom.

## Committed screenshot samples

These samples contain application chrome and empty forms, without redistributed third-party cover artwork. Complete local screenshot matrices remain in ignored `.runtime/` directories; regression screenshots are retained in CI artifacts.

| Before: desktop sign-in                                           | After: desktop sign-in                                                |
| ----------------------------------------------------------------- | --------------------------------------------------------------------- |
| ![Original 760px sign-in dialog](images/ui-audit/auth-before.png) | ![Constrained 400px sign-in dialog](images/ui-audit/auth-desktop.png) |

[Mobile registration](images/ui-audit/auth-mobile.png) · [Tablet taste form](images/ui-audit/taste-tablet.png)
