# Unique usernames

Registration keeps the `display_name` JSON field for compatibility, but its value is now a required unique username. Email remains the sign-in identifier. Usernames are Unicode NFKC-normalized and trimmed for display; their uniqueness key is case-folded and normalized again. Capitalization and equivalent Unicode spellings cannot create separate identities. Names must contain 1–100 characters after display normalization; control/invisible characters are rejected. The database, not just the form, enforces uniqueness.

`username_claims` has a unique normalized key and a unique nullable account owner. Registration writes the account and its claim in one transaction. Conflicts use explicit `email_taken` or `username_taken` codes; unknown errors never masquerade as an email conflict. Public user responses include `needs_username`.

## Existing accounts

Startup applies the additive `username_registry_v1` migration once, recorded in `schema_migrations`. A PostgreSQL advisory transaction lock or SQLite immediate transaction serializes initialization; the backfill and its marker commit together. The existing account table and saved reading data are retained.

- A valid, non-conflicting existing name is assigned to its current owner without renaming it.
- Names shared by multiple existing accounts are reserved without arbitrarily selecting an owner. Those accounts must choose a unique username on their next sign-in or authenticated page load.
- An affected owner may claim their previous shared name if nobody from that group has claimed it yet. An unrelated account cannot take that reservation. Other affected owners can choose another available name.
- Invalid legacy names are left unchanged and unclaimed; their owners choose a valid name. No account is deleted or automatically renamed.

The authenticated `POST /api/auth/username` endpoint completes this choice. PostgreSQL locks the account row; SQLite acquires its write transaction before reading ownership, preventing a concurrent claim from committing between the ownership check and reservation update. It updates the account name and claim together while preserving the account ID, password, sessions, library and collections. This is not a general rename endpoint. The first successful choice wins; repeating completion returns the current persisted user unchanged, so a lost response or another browser tab cannot strand the reader.

## Upgrade

Back up the database, stop old API writers, then start the updated API. Do not run old and new authentication versions together: older registration code cannot maintain the new registry. The application applies the migration before accepting requests; no manual account renaming is needed. A second startup sees the completed revision and leaves ownership intact.

Keep the backup until the upgrade has been verified. Reverting code alone is not a supported rollback because the older application does not enforce username claims. Restore a pre-upgrade backup only under an explicit recovery plan; doing so would discard writes made since that backup.

## Verification

Run `pytest backend/tests/test_api_usernames.py` for registration, normalization, migration, preservation and race coverage. Set `TEST_DATABASE_URL` to an isolated PostgreSQL test database to include PostgreSQL cases; never point tests at a reader database. Existing auth browser coverage is in `frontend/tests/auth-polish.spec.ts` and `request-errors.spec.ts`, including distinct conflict messages, required choice, sign-out failure, malformed responses and stale sessions. The full real-API browser command remains `npm --prefix frontend run test:e2e` with the fixture server described in the README.

See [the API contract](contract.md) and [independent review](review-usernames.md) for the final verified scope and results.
