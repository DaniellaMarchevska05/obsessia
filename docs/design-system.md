# Obsessia design system

This is a reading catalog, with the density of AniList and the clear cover shelves of Lezhin. Preserve the red wordmark, DM Sans, white/slate surfaces, 2:3 covers, compact navigation, and first-class BL discovery. The interface should help people browse and organize stories; avoid marketing heroes, decorative dashboards, and invented recommendation percentages.

## Design contract

This pass is a **redesign that preserves identity and behavior**. Keep the six main pages, authentication, content permissions, spoiler controls, source attribution, request cancellation, and account isolation. Existing native dialogs retain focus containment, Escape dismissal, and focus restoration.

The viewing context is a phone or laptop. Browsing is dense; forms are quieter and constrained. Covers provide the visual variety. Motion is limited to brief feedback and respects reduced-motion preferences. Design calibration: visual variation 3/10, motion 2/10, density 8/10, asset dependence 8/10, brand fidelity 9/10. These choices favor aligned shelves and concise controls over decorative sections.

## Foundations

The executable tokens live at the start of `frontend/src/style.css`. Use semantic tokens in component rules; do not append local overrides to compensate for a broken shared primitive.

| Foundation  | Rule                                                                                                                                                                                            |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Spacing     | 4px base; use 4, 8, 12, 16, 24, 32, 40, 48, 64px. Use 8px steps for structural layout.                                                                                                          |
| Type        | DM Sans; 12px metadata, 14px labels/body, 16px form text, 20px section headings, 24px page headings, 32px prominent data. Explicit line heights.                                                |
| Weight      | 400 body, 500 controls, 600 emphasis, 700 headings/wordmark.                                                                                                                                    |
| Color       | White canvas, slate text, muted slate secondary text, red `#b32735` primary/active state. Separate border, input-border, surface, error and focus roles.                                        |
| Radius      | 4px controls/covers, 8px panels, 12px dialogs. Pills only where the shape conveys a tag.                                                                                                        |
| Controls    | 44px standard minimum input, select and button height; 16px input text prevents iOS focus zoom. Compact metadata does not shrink interactive hit areas.                                         |
| Layout      | Up to 1280px content width; shared header/main/footer edges. Gutters: 32px desktop, 24px tablet, 16px mobile.                                                                                   |
| Breakpoints | 640px small-screen form stacking, 960px navigation/content restructuring, 1200px wide catalog layout. CSS media queries use literal values because custom properties cannot define breakpoints. |
| Surfaces    | Borders and whitespace establish groups. Reserve elevation for overlays; no decorative card shadows.                                                                                            |

One-pixel borders, focus outlines, image aspect ratios, and optical wordmark tracking are deliberate exceptions to spacing increments. User-selected collection colors are data, not additional interface colors.

## Spacing relationships

Choose spacing by relationship, not by component coincidence. Keep the 4px base scale, with 8px steps for structural layout. A larger gap should mark a change of group or task.

| Relationship | Intended rhythm |
| --- | --- |
| Label to control; heading to its description | 8px |
| Short hint to its field; compact metadata | 4–8px |
| Related controls and actions in the same row | 8px; allow wrapping |
| Fields within a form; paragraph blocks | 16px |
| Form group to its primary action; panel content groups | 24px |
| Independent page sections | 32px desktop; 24px mobile |
| Panel padding | 24px desktop; 16px mobile |
| Authentication padding | 24px at every width, within the constrained dialog |

The CSS roles are `--rhythm-tight` (4px), `--rhythm-related` (8px), `--rhythm-component` (16px), `--rhythm-group` (24px), `--rhythm-section` (32px, 24px on mobile), and `--panel-padding` (24px, 16px on mobile). Use the base scale for specific dimensions and the roles for relationships shared across components.

Use a parent gap for repeated siblings where possible. Do not combine a parent gap with child margins that describe the same separation. Treat paragraph leading separately from paragraph spacing: compact labels and metadata use 16/20px leading; prose and inputs use 24px. Use explicit line-height tokens instead of browser defaults. Preserve 44px interactive targets without using their invisible padding as the sole spacing rule between unrelated groups.

Page gutters and heading insets must agree across routes. Keep compact catalog navigation as a deliberate grouped control, not a reason to remove the page heading’s breathing room. A short page may leave unused canvas; do not stretch its form or inflate internal gaps to fill the screen. Dialogue content must fit and scroll at short viewport heights without losing its close control.

## Components and rhythm

- **Page shell:** shared container and gutters, 24px page-heading rhythm, aligned content edges. The catalog keeps its search and filter controls compact within the shared page-heading rhythm; heading and tabs must wrap in normal flow. Do not spread short forms across the entire catalog width.
- **Authentication:** 400px maximum outer dialog, 24px internal padding, full-width controls, 8px label/control gap, 16px between fields and 24px between form groups. Keep the subtle mode switch 8px below the primary action. One full-width primary submit; the mode switch is a subtle text action. Short viewports scroll inside the dialog and keep dismissal reachable.
- **Forms:** visible sentence-case labels, associated hints, full-width fields within their columns. Group related controls with fieldsets. Use 16px field gaps; hint-bearing Taste fields and larger groups use 24px. Checkbox label and box share a generous hit target.
- **Actions:** red primary for the principal submission; bordered secondary for supporting actions; text tertiary for mode changes, navigation and low-emphasis actions. Keep destructive actions distinct from primary actions.
- **Catalog:** consistent 2:3 artwork, aligned title/metadata blocks, bounded card widths, and real provider attribution. Missing covers get an honest neutral fallback. Horizontal shelves are intentional local scroll regions; the document itself must not scroll horizontally.
- **Progressive browsing:** homepage shelves show the fetched batch in a local horizontal scroll region. Use icon-only chevrons at the left and right ends of the cover row, outside the artwork, with 44px hit areas and descriptive accessible names. Keep boundary states clear and preserve swipe/keyboard scrolling; do not put Previous/Next text buttons below the shelf. Category and search results use an explicit Load more action below the grid. Keep existing covers, reading position and keyboard focus while requesting another batch. Show an accessible loading status; failures offer retry without clearing prior results. Changing the query, account or content choices starts a fresh result set. Never label a bounded preview as the complete catalog.
- **Collections and library:** forms wrap into useful columns before they become cramped. Long user names, collection names, title names and descriptions must wrap without pushing actions out of reach.
- **Dialogs:** constrain width by task, reserve close-button space, cap height to the viewport, and allow internal scrolling. Title details and legal copy may be wider than authentication.
- **Feedback:** loading, empty, permission, error and saved states use the same type and spacing rules. Keep the normal cursor on disabled controls; show pending work through button labels and local status instead of forcing the system wait cursor. Do not invent content to fill empty space.
- **Image discovery:** use a visual upload target with a simple image icon, a short action label, and click/keyboard/drag-and-drop and clipboard-image paste access. Replace the empty target with a preview and quiet Replace/Remove actions after selection. Keep extra clues optional and compact, with one primary search action. Do not show capability inventories, repeated disclaimers, native file-input chrome, or file-size/format instructions in the default state. Explain size and format limits only when the selected file violates them; associate inline validation with the upload control. Keep result uncertainty and genuine service failures in result feedback. Use shared spacing, type, border and focus tokens; selected filenames must not force overflow. Disable file changes while submitting and release local preview URLs when replaced or removed. Handle clipboard image bytes while the signed-in image finder is active, without intercepting plain-text paste or interactions in dialogs/other pages. Image links dropped on the upload target without image bytes need a short explanation, not a silent failure or an implicit remote download.

## Reader-facing language

Keep configuration instructions, provider diagnostics, retrieval mechanics, scoring details and developer notes in documentation and observability, never in the reading interface. Map recognized failures to a short explanation and a useful next action; never display arbitrary server error bodies or warnings. Distinguish an empty search from unavailable results and content restrictions.

Alternative titles belong in a collapsed “Other titles” disclosure, not a long paragraph beside the main title. Keep all names available on expansion and searchable; do not guess which language or alias the reader prefers.

Provider descriptions can contain Markdown. Render that formatting as readable paragraphs, emphasis, headings and safe links; do not dump markup into a plain paragraph or rewrite the story. Keep synopses collapsed by default, give expanded prose the full dialog width, and prevent embedded HTML or images from executing or loading.

Explain recommendations using observed preferences and title facts. Keep content-rating cautions, publisher and supplementary-provider links, privacy information and uncertainty about identification. Do not label internal ranking scores as enjoyment percentages. Describe image capabilities as attempts, not guaranteed availability or identification. Use ordinary language for content ratings and alternate titles.

Credit MangaUpdates once in the footer as plain text (`Catalog: MangaUpdates`). Do not render outbound MangaUpdates links in title sources or synopses; preserve synopsis link labels as ordinary text. Match actual hostnames and subdomains, not URL substrings. Preserve backend provenance, cover images and other publisher/provider links.

## Accessibility and responsive acceptance

Use semantic controls, visible keyboard focus, a skip link, accessible names, form autocomplete and correct input types. Text and controls must remain usable with text enlargement and at 320px width. Test at 1440×1000, 768×1024 and 390×844, plus the narrow-screen check. Inspect screenshots, scroll long pages and dialogs, and click each navigation item; a document-width assertion alone cannot detect inaccessible navigation.

Target WCAG AA text contrast (4.5:1 for normal text) and 3:1 for meaningful control boundaries/focus. Preserve native keyboard operation. Do not hide global horizontal overflow to conceal layout bugs. Reduce motion when requested.

Every UI PR should name affected pages and states, capture screenshots at all three standard viewports, visually inspect them, repair discovered defects, and record any limitation. Compilation and functional tests are necessary but do not constitute visual acceptance. Use test fixtures only in test environments; verify at least one populated catalog with the real provider when available.

## Authentication and feedback

Authentication is a compact task inside the reading room. Keep the 400px maximum dialog, 24px padding, 20px/28px heading and 16px gaps between fields. Reserve space for the close action. Use one full-width primary action and a subtle mode switch; 44px interactive targets and 16px input text remain usable on touch screens. Shared control borders use `--border-input` (`#8792a2`, 3.15:1 against white). Keyboard focus uses a 2px accent outline with a 1px offset; the accent is 6.44:1 against white. Do not remove focus indication to quiet the interface.

Use `Alert.tsx` for shared error, notice and success feedback, with 12px padding, 20px text leading and an 8px gap before a separate action row. Errors belong in this reusable inline feedback block. Place the message in its own text element and any recovery action in a separate action row. Never insert a button into flowing error prose. Use a short contextual action name and keep error color limited to the feedback surface, border or text; do not turn the entire form red. Preserve live announcements and associate field validation with its input without adding error text to the field’s accessible name. Place submit failures near the action on long forms so feedback remains in view. Unexpected exceptions use a safe fallback; only deliberately authored API/input errors may supply reader-facing error text.

Editable forms must discard failed retry payloads when their drafts change; do not show a retry action when its payload is no longer available. Authentication has no separate retry action: the primary button submits the current field values. Clear obsolete errors when fields or modes change. While submitting, announce progress, prevent duplicate submissions and disable mode changes. Closing the modal must cancel its request; a late response must not reopen it or affect a replacement form. Keep authentication input limits aligned with the API and never display arbitrary server error bodies. Registration identifies the field as Username. Recognized conflict codes distinguish a taken username from an already-registered email; unknown conflict codes use a safe generic message. Explain that usernames are unique regardless of capitalization. Login failures do not identify which credential was wrong. Existing accounts that need a unique username get a compact choice form with a sign-out action; preserve their current account and reading data until they submit a successful choice.

Review default, keyboard focus, loading, local validation, incorrect credentials, registration conflict, rate-limit, network and server-error states at desktop, tablet, phone and short viewport heights. Shared feedback changes also need rendered review in catalog, discovery, library/collection, taste and title-editing flows. Keep native dialog containment, Escape dismissal and focus restoration.

The authentication regression matrix is in `frontend/tests/auth-polish.spec.ts`; shared alert and edited-draft retry checks are in `frontend/tests/feedback.spec.ts`. Run them from `frontend` with `E2E_PORT=5176 npx playwright test tests/auth-polish.spec.ts tests/feedback.spec.ts --project=desktop`. The auth matrix includes 1440×1000, 768×1024, 390×844, 320×568 and 390×400. These tests use intercepted synthetic responses, keep diagnostic canaries out of the UI, and attach screenshots for visual inspection. See [the independent authentication review](review-auth.md) for verified scope and limitations.

## Reproducing the spacing review

From `frontend`, run `E2E_PORT=5176 npx playwright test tests/spacing.spec.ts --project=desktop`. This single project exercises 1440, 768, 390 and 320px widths using explicitly synthetic, ordinary-length catalog and account fixtures. It captures public and signed-in page states, title details, authentication, legal dialogs, discovery modes, collection editing and the missing-page screen. Images are attached under Playwright test results; inspect them visually rather than treating a passing overflow assertion as design approval.

Keep `layout.spec.ts` as the complementary long-content, keyboard and doubled-text check. For broader functional verification, run the real fixture API and browser suite documented in the README. A live local catalog capture checks the cover-focused presentation; it does not replace reproducible account-state coverage. Review findings and limitations for this pass are recorded in [the independent spacing review](review-spacing.md).

## References

- [W3C WAI forms tutorial](https://www.w3.org/WAI/tutorials/forms/): labels, groups, instructions and validation feedback.
- [Web Interface Guidelines](https://github.com/vercel-labs/web-interface-guidelines/blob/main/command.md): focus, forms, content handling, reduced motion and responsive controls.
- [Existing reference study](design-reference.md): AniList and Lezhin, selected by the user; reference screenshots are inspection evidence, not copied product assets.

The component dimensions above are Obsessia decisions, not measurements attributed to those references.
