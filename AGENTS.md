# Obsessia collaboration

Use only the existing Herdr agents in workspace w6. No fabricated agents, subagent tools, tmux, or unrelated workspaces. The lead coordinates via `herdr agent` and owns Git commits, pushes and PR lifecycle. All implementation lives on feature branches; never push implementation to main directly.

## File ownership for this implementation

- `obsessia-ui`: `frontend/**`, including UI tests and dependency lockfile.
- `obsessia-api`: `backend/app/**` EXCEPT `domain.py`, `catalog/**`, `ai/**`, `observability.py`; owns `backend/tests/test_api*` and `backend/tests/test_security*`.
- `obsessia-ai`: `backend/app/catalog/**`, `backend/app/ai/**`, `backend/tests/test_catalog*`, `backend/tests/test_ai*`, `docs/integrations.md`.
- Lead: common `backend/app/domain.py`, root manifests, infrastructure, CI, evaluation datasets, observability, all other docs/tests. Coordinate contract changes before editing another owner's files.
- Independent review: rotate agents to read a different area after implementation. Review report only; fixes go to the file owner unless ownership is explicitly reassigned.

Read `docs/contract.md` before implementing. Report changes, test commands, blockers and exact dependencies to lead using Herdr. Do not commit or change branches yourself. Do not modify the independent sibling `../mangaupdates-mcp` repository.

Use high reasoning for architecture, complex AI workflows and independent review, medium for standard implementation/testing, low for simple documentation. Supported Codex `/model` UI controls are managed by lead. Never claim an effort change based solely on a prompt.

Never invent real title metadata, integration capabilities, benchmark results, match probabilities or cover licenses. Keep demo/offline modes explicit. Use fixture data only in tests. No scraped catalog, purchased service or committed secret. BL is independent of adult-content controls.
