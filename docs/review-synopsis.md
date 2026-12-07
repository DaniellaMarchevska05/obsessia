# Independent synopsis review

Status: **Approved within the synopsis-rendering scope; no actionable blockers.** Frozen implementation reviewed on 2026-12-07. No implementation edits or commits made.

The source description already contained Markdown; the UI previously displayed its syntax literally. `TitleDialog.tsx` now renders that formatting without rewriting the source prose. Provider attribution remains linked, the synopsis starts collapsed with a spoiler notice, and empty descriptions have an honest fallback.

Security review verified `defaultUrlTransform` plus an absolute HTTP(S) allowlist, inert text for rejected links, and `noopener noreferrer` on external links. Raw HTML is skipped; Markdown images render only their alt text. No raw-HTML rendering plugin is enabled. Focused canaries verified no script execution, injected image/iframe elements, or image-canary requests.

Independent verification:

- `E2E_PORT=5196 ./node_modules/.bin/playwright test tests/synopsis.spec.ts --output=/tmp/obsessia-synopsis-review --reporter=line` from `frontend`: **4 passed (2.8s)**. Checks cover formatting, URL restrictions, spoiler disclosure and keyboard access, attribution, empty content, and long-link overflow at 1440/768/390 widths.
- Inspected final author-captured Black Bird screenshots at `.runtime/synopsis/black-bird-{1440,768,390}-bottom.png`: readable full-width prose and links, preserved source credit, and subordinate Notes styling. Final CSS uses 14px/600 headings. No visible horizontal clipping in those captures.

Lead-reported final validation: **122 browser tests passed (43s)**, production build passed, production npm audit reported **0 vulnerabilities**. These broader checks were not independently rerun. Live captures came from the author; this review made no new live-provider requests. Approval does not assert remote CI, merge, or deployment completion.

Follow-up source-link review (2026-12-07): **Approved; no actionable blockers.** This supersedes the earlier linked-MangaUpdates-credit observation: the footer now retains one plain-text credit, title metadata omits MangaUpdates links, and synopsis references retain their readable labels without navigation. `sourceLinks.ts` compares parsed hostnames, normalizes case and trailing dots, and matches the exact domain or dot-delimited subdomains without suppressing lookalike domains. Publisher links remain accessible links; rejected synopsis links are ordinary text, not misleading keyboard targets. Existing URL sanitization, spoiler disclosure, raw-HTML/image restrictions, and cover handling remain intact. Independently ran `E2E_PORT=5196 ./node_modules/.bin/playwright test tests/source-links.spec.ts tests/synopsis.spec.ts --output=/tmp/obsessia-source-links-review --reporter=line`: **6 passed (3.7s)**, including host variants, publisher-link preservation, security canaries, keyboard disclosure, and responsive overflow checks. Review verifies the requested UI behavior, not an independent interpretation of provider policy.
