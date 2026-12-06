# Independent design-system review

## Current decision — independent visual approval

**2026-12-04, READY2: Approved within the reviewed visual and interaction scope. No unresolved P1/P2 design blockers remain.** Every implemented screen was visually reviewed at desktop, tablet and mobile sizes; affected catalog/header/auth/dialog states were recaptured and inspected after the final flow-layout fix. The exact enlarged-text reproduction now passes. Historical findings below describe earlier states, not outstanding blockers.

**Final collection follow-up: approved.** The residual P3 and its label-in-name correction are independently verified and resolved. No outstanding review findings remain within this scope.

Only this report and ignored screenshot/measurement artifacts were written. No frontend/backend implementation, services, commits or branches were changed by the reviewer. The lead separately reports **54/54 Playwright tests passing with no skips and a passing build** after resetting the owned test fixture's rate-limit window; these are not reviewer-run results and are not the basis for visual approval.

## Final result and before/after evidence

| Before | Verified after | Evidence / result |
| --- | --- | --- |
| 37–38px fields and 13px form text on several pages | Standard text fields/selects measured at least 44px; shared form text is 16px | No undersized text fields/selects in the 80-state first-stable measurements; final search controls remain 44px. |
| Input boundaries approximately 1.51:1 against white | `#7b8492` input boundaries approximately 3.78:1; muted text approximately 5.89:1; red primary against white approximately 6.45:1 | Shared CSS colors and contrast calculation; full-resolution form screenshots inspected. |
| Misaligned, overly wide collection forms and detached removal actions | Constrained aligned fields/action rows; removal buttons associated with individual cards | [Before](../.runtime/review-design-before/1440-collections.png), [desktop after](../.runtime/review-design-after/1440-collections.png), [tablet after](../.runtime/review-design-after/768-collections.png). |
| Recommendation copy reused for finder/image modes | Task-specific heading, instructions, placeholder and submission label | [Image mode before](../.runtime/review-design-before/390-image.png), [after](../.runtime/review-design-after/390-image.png); finder mode also visually inspected. |
| Tiny disclosure/footer targets and inconsistent Taste rhythm | 44px standard buttons and recommendation disclosure; sentence-case hints and consistent form grouping | [Taste before](../.runtime/review-design-before/768-taste.png), [after](../.runtime/review-design-after/768-taste.png). Ordinary inline source/404 links remain inline text links. |
| Enlarged mobile tabs cover the heading and account action covers the wordmark | Flow layout separates/wraps both groups; zero rectangle intersection in the exact reproduction at all four widths | [Failing 320px reproduction](../.runtime/review-design-after/stress-320-text200-explore.png), [fixed 320px](../.runtime/review-design-final/stress-320-text200-explore.png), [fixed 390px](../.runtime/review-design-final/stress-390-text200-explore.png). |
| Earlier oversized auth/task hierarchy reported by lead | 400px maximum auth dialog, 24px padding, full-width primary submit and distinct subtle mode action | [Final tablet auth](../.runtime/review-design-final/768-auth.png), [final 320px registration](../.runtime/review-design-final/320-register.png). |

### Final measured density

| Viewport width | First cover top | Search height | Document width |
| --- | ---: | ---: | ---: |
| 1440px | 276px | 44px | 1440px |
| 768px | 313px | 44px | 768px |
| 390px | 353px | 44px | 390px |
| 320px | 405px | 44px | 320px |

The 390px result meets the accepted 360px mobile density bound without shrinking controls. The 320px layout takes an extra row; this is an intentional usable reflow, not a reason to reduce touch sizes. [Desktop](../.runtime/review-design-final/1440-explore.png), [tablet](../.runtime/review-design-final/768-explore.png), and [mobile](../.runtime/review-design-final/390-explore.png) were viewed directly. The red/DM Sans identity, 2:3 covers, shelf hierarchy and explicit restricted empty state remain intact.

### Final interaction and stress verification

- Repeated 36 real navigation clicks through 1440→768→390→320→1440→390 resize cycles; every requested page became current without pointer interception.
- Repeated the exact text-only enlargement method below at 320/390/768/1440: heading/tab and brand/account overlap both measured zero, with no document overflow. Viewed the fixed enlarged screenshots, rather than relying solely on width assertions.
- At 320×568, sign-in, registration, title, Privacy and Terms each contained 24 forward and 24 reverse Tab steps. Escape closed each and restored focus to its initiating control. Tall dialogs used internal vertical scrolling and had no horizontal overflow. [Short registration](../.runtime/review-design-final/stress-320x568-register.png), [short title dialog](../.runtime/review-design-final/stress-320x568-title.png).
- First-stable stress checks covered all 20 states with enlarged text and long unbroken values in Explore/library/collections/title at 320/390/768. Long content wrapped or scrolled inside the intended region. The final change addressed header/heading flow; affected states and navigation were rechecked after it.
- Final screenshots use viewport-only dialog capture, avoiding full-page fixed-overlay artifacts. The earlier offscreen skip-link image is not a product finding; the lead also verified its actual DOM position and unfocused state.
- Session/content request ownership logic was not altered by the styling diff. Earlier independent session/content approvals remain recorded in the previous review reports; the lead's full functional suite provides separate regression coverage.

### Evidence inventory and residual risks

There are 80 initial captures, 80 first-stable captures and 32 READY2 targeted captures, plus stress screenshots/measurements. All 20 screen states were viewed across desktop, tablet and mobile contact sheets with full-resolution inspection of the affected forms/dialogs, including tablets. READY2 rechecked Explore populated/restricted/recommendations and all five dialog types at four widths. Final artifacts and numerical results are in [review-design-final](../.runtime/review-design-final/) and [targeted-checks.json](../.runtime/review-design-final/targeted-checks.json).

**P3 visual issue resolved:** the author changed collection removal buttons to visible “Remove from shelf.” Independently recaptured and viewed normal collections at 1440/768/390 and the 170-character unbroken-title fixture at 320. Buttons measured 44px on desktop and 58px at the other widths, with no document overflow. [Original stress evidence](../.runtime/review-design-after/stress-long-320-collections.png), [fixed 320px](../.runtime/review-design-p3-final/320-collections.png), [fixed tablet](../.runtime/review-design-p3-final/768-collections.png), [measurements](../.runtime/review-design-p3-final/checks.json).

**Targeted accessibility follow-up resolved:** the author corrected the accessible name to `Remove from shelf: [full title]`. Independently verified all three rendered buttons with Playwright's `toHaveAccessibleName`, including the full 170-character title and complete visible label. The 320px document remained 320px wide and the button remained 58px tall. [Accessible-name verification](../.runtime/review-design-p3-final/accessible-name-check.json). Geometry is unchanged from the four screenshots already viewed; no additional full-matrix capture was necessary. The original removal handler and encoded title ID remain unchanged in source.

This is a Chromium review with intercepted synthetic data, not a full WCAG certification, assistive-technology audit or physical-device/browser matrix. Text enlargement was deterministic CSS text-only scaling, not native browser zoom. The lead's separate real-API 66-state capture and functional suite complement this review; they are not represented as reviewer executions. No unresolved visual blocker remains within this scope.

## Historical initial actionable findings

The Before column records observed screenshots/measurements; After describes the required correction, not an already verified fix. Source references identify the relevant component or selector because the author was editing during this capture.

| Priority / location | Before | After | Why |
| --- | --- | --- | --- |
| P2 — `style.css` text-input/select rules; library, collections, taste and title forms | Most text fields measured 38px high, title selects 37px, with 13px form text. Auth fields had already changed to 44px during capture. | Apply the agreed 44px control minimum and 16px input text consistently; preserve compact metadata separately. | Form ergonomics vary by page and do not yet meet the shared control contract. |
| P2 — `style.css` input border | Empty auth/form fields use `#cdd3dc` boundaries against white, about 1.50:1 contrast. | Use a semantic input-border color meeting at least 3:1 where the boundary identifies the editable region; retain the red focus treatment. | The input boundaries are difficult to distinguish. This finding concerns meaningful field boundaries, not decorative dividers or all button outlines. |
| P2 — `CollectionsPage.tsx`; `.collection form`, collection creation layout | Desktop creation fields span the catalog width; editing fields, color picker and Save/Delete actions have mismatched baselines. At 320/390px the removal actions form a detached stack after all title cards. | Constrain and align the creation/editing form, apply consistent field/action gaps, and visually associate each removal action with its title or an explicitly grouped management row. | The reader must work to connect actions to their targets; input and action hierarchy is inconsistent. |
| P2 — `DiscoveryPage.tsx` empty-state heading and submit label | Conversation, title-finder and image modes all show the same slow-burn recommendation example and “Find my next chapter” submit action. | Give title-finder and image modes concise task-specific instructions and submit labels; preserve independent mode/session state. | The selected mode does not sufficiently explain what evidence to provide or what submission does. |
| P2 — `.reason summary`, footer buttons, compact navigation | Recommendation disclosure hit height measured 16px; footer actions 20px. Several navigation/action controls remain below the planned 44px target. | Increase interactive hit areas without enlarging metadata text or sacrificing shelf density. Recheck focus visibility inside scroll tracks. | Compact typography should not imply tiny touch targets. These are design-contract findings, not a blanket WCAG target-size failure claim. |
| P3 — `.taste label` and field rhythm | `text-transform: capitalize` also title-cases hints (“Separate Choices With Commas.”); stacked mobile fields combine label margins and grid gaps into uneven-looking vertical rhythm. | Use sentence-case visible labels/hints and the shared 16px field / 24px group spacing. | Typography and grouping should be consistent across quieter form pages. |

The lead separately reported an earlier 760px-wide auth dialog, flush auth actions, and an intercepted mobile Your taste click after a desktop→tablet→mobile resize cycle. Those are lead findings, not independently reproduced findings in this first pass. The reviewer captured auth after its 400px/primary-submit/subtle-mode-link changes had begun; final auth and resize-navigation checks remain required.

## Before evidence and coverage

Captured **80 full-page screenshots**: 20 states at 1440×1000, 768×1024, 390×844 and 320×844. Files are in [the before artifact directory](../.runtime/review-design-before/); `measurements.json` records viewport/document widths, form dimensions and small interactive targets. Contact sheets group five states each (`sheet-WIDTH-0.png` through `sheet-WIDTH-3.png`).

States: Explore populated, anonymous restricted, recommendations with an expanded explanation; library populated/empty; collections populated/empty; taste; DNA populated/empty; conversation empty/answered; title-finder; image; title details; sign-in; registration; Privacy; Terms; 404.

Viewed the desktop and mobile contact sheets covering every state, plus full-resolution auth, collection, library, title, taste, DNA, image, conversation-answer and 404 screenshots. Representative evidence:

- [Desktop collections](../.runtime/review-design-before/1440-collections.png): full-width creation fields and misaligned edit actions.
- [320px collections](../.runtime/review-design-before/320-collections.png): stacked form and detached removal actions.
- [Mobile title dialog](../.runtime/review-design-before/390-title.png): compact fields/action spacing.
- [Tablet taste](../.runtime/review-design-before/768-taste.png) and [mobile taste](../.runtime/review-design-before/390-taste.png): field rhythm and transformed hint text.
- [Mobile image mode](../.runtime/review-design-before/390-image.png): recommendation copy remains in identification mode.
- [Desktop auth](../.runtime/review-design-before/1440-auth.png): author's intermediate 400px dialog was already present.

No document-wide horizontal overflow occurred in the initial 80 regular-content captures. This does not establish navigation clickability, long-string resilience, zoom behavior or final visual acceptance. Those require interaction and stress checks on the stable implementation.

## Method and limits

Used an independent Playwright Node browser with fresh contexts against `http://localhost:5174`. All API responses were intercepted with explicitly synthetic review data; review artwork was supplied only by the interception layer. No real account data or service state was changed. Full-page screenshots of fixed dialogs can show viewport-limited backdrop bands outside the captured viewport; those bands are screenshot artifacts and are not reported as UI defects.

The author was actively changing files while captures ran. Consequently this is an initial observation set, not a single frozen revision comparison; final evidence must be recaptured after ready. The matrix can be reused for that pass. Compilation and functional test results are not visual approval.

Guidance: [project design contract](design-system.md), [Web Interface Guidelines](https://raw.githubusercontent.com/vercel-labs/web-interface-guidelines/main/command.md), Emil Design Engineering skill, and [W3C non-text contrast guidance](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html). The latter explains the 3:1 requirement for meaningful component boundaries; muted text and red primary text on white measured above 4.5:1 for the inspected baseline colors.

## Historical recheck plan

Recapture and visually inspect every implemented screen at the three standard viewports plus narrow-width checks. Verify the findings above, actual navigation clicks through a resize cycle, keyboard order/focus/escape/restoration, short-viewport dialog scrolling, long text and text enlargement/reflow, contrast and touch targets. Preserve the existing session/content protections and catalog density. Record before/after evidence and any residual risks here before issuing independent approval.

## Historical first stable pass — enlarged-text blocker, subsequently resolved

Captured another 80 screen/state images in [the after artifact directory](../.runtime/review-design-after/) after the first stable signal. Viewed all 20 states in desktop, tablet and mobile contact sheets, with full-resolution tablet Explore, collections, auth, Taste, image mode and policy images plus narrow title/auth views. The original matrix has no document-wide overflow at the four widths.

### Reproduction

At 320×568, load populated Explore, wait for content/fonts, then enlarge text with the following deterministic script. This is text-only enlargement, not native browser zoom; layout dimensions remain unscaled.

```js
await page.evaluate(() => {
  const values = [...document.querySelectorAll("body *")].map(el => {
    const css = getComputedStyle(el);
    return { el, font: parseFloat(css.fontSize), line: parseFloat(css.lineHeight) };
  });
  for (const { el, font, line } of values) {
    el.style.fontSize = `${font * 2}px`;
    if (Number.isFinite(line)) el.style.lineHeight = `${line * 2}px`;
  }
});
```

| Before | Required after | Why |
| --- | --- | --- |
| Mobile Browse/For you tabs overlap and cover “Discover manga”; their bounding boxes intersect by approximately 105×52 CSS pixels. | Put heading and tabs in flow so enlarged controls can wrap or move to another row. | Fixed absolute positioning and the 140px heading reservation do not accommodate larger text. |
| Enlarged Sign out covers the end of the wordmark. | Let brand/account content wrap or take separate rows before their intrinsic widths collide. | A document width of 320px can conceal overlapping grid contents. |

Location: `frontend/src/style.css`, mobile `.catalog-tools > .tabs`, `.explore > .pagehead h1`, and `.topbar` layout. [Viewed reproduction screenshot](../.runtime/review-design-after/stress-320-text200-explore.png). This finding was sent immediately to the lead for the author; source was not edited by the reviewer.

### Passed checks while the author addresses the blocker

- 36 actual navigation clicks across 1440→768→390→320→1440→390 resize cycles selected the correct current page without interception.
- At 320×568, auth, registration, title and Privacy dialogs contained 24 forward and 24 reverse Tab steps each; Escape dismissed each. Tall registration/title dialogs used internal vertical scrolling and had no horizontal overflow.
- The text-enlargement method was applied to all 20 states at 320×568: no document/dialog horizontal overflow occurred. The overlapping header above demonstrates why this numerical check is insufficient for approval.
- Long unbroken catalog titles, account display names, collection names/descriptions and synopses were tested in Explore, library, collections and title details at 320/390/768: no document/dialog horizontal overflow occurred.
- The first stable images show aligned constrained collection forms, per-title removal controls, task-specific finder/image copy, sentence-case Taste hints and consistent larger form fields. Native modal semantics remain in place.

Do not treat the first stable `after` screenshots as evidence of the pending overlap fix. Recapture and view affected header/catalog/auth states after the next stable signal, then update the current decision and residual risks.
