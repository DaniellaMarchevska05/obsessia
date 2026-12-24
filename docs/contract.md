# MVP contract

React/TypeScript Vite frontend in `frontend/`; FastAPI in `backend/app/`; Python 3.12, uv. PostgreSQL via async SQLAlchemy with SQLite fallback for zero-service local development. The normal app uses the real local MangaUpdates MCP provider; provider outages render honest empty/error states. No fictional seeded catalog.

## Browser navigation

Public navigation is URL-backed at `/` using query parameters. For example, `/?page=discover&mode=image` opens image discovery, `/?page=library` opens the library, and `/?shelf=historical-romance` opens that catalog shelf. Page values are `explore` (default), `discover`, `library`, `collections`, `taste`, and `dna`; discovery modes are `conversation` (default), `title_finder`, and `image`. Validated `shelf`, `category`, `view`, `gems=1`, and committed catalog search `q` also survive reload and browser Back/Forward. Search text is trimmed and capped at 200 characters. Draft typing does not create history entries.

The URL is read before initial rendering. Invalid values fall back to defaults; unknown query parameters are removed through history replacement, while hash anchors remain usable. Navigation pushes a history entry only when the URL changes; popstate restores the route without pushing. Authentication gates and saved content permissions remain authoritative. Signing in preserves the requested route while resetting private account state. Discovery messages, uploaded files, unsaved clues, credentials, and content permissions are not serialized into the route. Non-root paths retain the existing not-found behavior.

## HTTP API (prefix `/api`)

Cookie authentication (HttpOnly, SameSite=Lax), passwords hashed with scrypt or Argon2. Frontend fetch uses credentials include. Registration opens a real account without an email sender. CORS only configured origins, credentialed requests. JSON errors have `detail`.

Credential bounds: email is at most 254 characters, password is 10–128 characters, and the registration username is at most 100 characters before normalization. The username choice endpoint requires 1–100 characters. Invalid-request responses do not echo submitted values.

- `GET /health` health/readiness summary.
- `POST /auth/register`: `{email,password,display_name}`; `display_name` is the backward-compatible field name for the required unique username (1–100 characters after normalization). `POST /auth/login` still accepts `{email,password}`. Both return `{user:{id,email,display_name,needs_username}}`; `POST /auth/logout`; `GET /auth/me` → same user shape.
- Username uniqueness uses Unicode NFKC normalization, surrounding-whitespace trimming and case folding. Registration conflicts return 409 with `detail:{code,message}` (`username_taken` or `email_taken`); the frontend maps only recognized codes to authored text. Unknown errors must not be shown verbatim or assumed to mean a duplicate email.
- `POST /auth/username`: authenticated `{display_name}` → `{user}`. Existing accounts without an assigned unique username use this to finish choosing one; the UI presents that task before ordinary signed-in pages. Legacy duplicate names remain reserved against unrelated registrations. An affected owner may claim their previous name if another affected owner has not claimed it first. Accounts and reading data are preserved; no automatic renaming. Completion is idempotent: if this account already owns a username, return the persisted user unchanged rather than renaming it or blocking a retry.
- `GET /catalog?query=&category=all|bl|manga|manhwa|manhua&hidden_gems=false&limit=24&cursor=` → CatalogResult. Public, works before login. API query text is capped at 500 characters; cursor tokens are 1–128 characters. Omit `cursor` for a new result set; pass the returned opaque `next_cursor` with the same query, category, shelf, limit and content choices for another batch. `limit` is a batch size, not a browsing ceiling. Keep earlier results when appending.
- Editorial browsing uses `GET /catalog?shelf=shoujo|bl|historical-romance|josei-romance|fantasy-adventure`. Shelf IDs select fixed provider-backed genre cohorts and popularity ordering; they cannot combine with a nonempty `query`, a non-`all` category or `hidden_gems=true` (422). Optional content controls remain effective. The API filters each progressive result set before returning a visible batch. Per-request provider work is bounded; continuation can reach later provider pages beyond the original preview pool.
- `GET /catalog/{id}` → Title. IDs opaque `mu:123`; URL encode IDs.
- `GET /library` → `{items:[{title:Title,status,progress,rating,favorite,updated_at}]}`.
- `PUT /library/{id}`: `{status:reading|completed|on_hold|dropped|wishlist,progress:0..1000000,rating:null|1..10,favorite:false}` → saved entry. Progress is a nonnegative integer capped at 1,000,000; rating is null or an integer from 1 to 10. `DELETE /library/{id}`.
- `GET /collections` → `{items:[{id,name,description,color,title_ids:[],titles:Title[]}]}`; `POST /collections` accepts `{name,description?,color?}`; `PATCH /collections/{id}` same fields; `PUT /collections/{id}/titles/{title_id}`; DELETE same and collection. Names must contain 1–100 characters, descriptions at most 2,000 characters, and colors use six-digit `#RRGGBB` hex.
- `GET /taste`, `PUT /taste` → TasteProfile (below). Save all fields.
- `GET /recommendations?hidden_gems=false&category=all&limit=24` → `{items:Recommendation[],warnings:[],strategy:string}`. Public default taste; personalized when authenticated. Filter content/dislikes BEFORE ranking. Scores clearly labeled ranking signals, never percentages or calibrated enjoyment probabilities.
- `POST /feedback`: `{title_id,signal:like|dislike|not_interested}` → `{ok:true}`.
- `POST /discover`: `{query:string,mode:conversation|title_finder,thread_id?:string}` → DiscoveryResult. Auth required; persist conversation transcript and bounded thread state in DB.
- `POST /identify-image`: multipart `image` plus optional `query` → DiscoveryResult. Validate bytes/type/max 5MB. Real optional vision/OCR service; honest capability unavailable without credentials, never pretend identified. Auth required.
- `GET /dna` → `{axes:[{name,value}],reading_count,top_genres:[],top_tropes:[],disliked_tropes:[],summary:string}` inferred from user history and explicit taste. Empty history must not invent personality.
- `GET /capabilities` → `{catalog,vision,web_search,semantic_search,langfuse,...}` truthful configured status.

## Shared domain (`backend/app/domain.py`, lead owned)

Title: `id`, `title`, `alternative_titles:string[]`, `description:string`, `cover_url:string|null`, `kind:string`, `year:int|null`, `genres:string[]`, `tropes:string[]`, `content_rating:safe|suggestive|erotica|explicit|unknown`, `rating:number|null`, `rating_votes:int|null`, `status:string|null`, `sources:Source[]` where Source has `provider,id,url,attribution`. Description is upstream synopsis and must not be used by default in spoilersafe explanation. Unknown ratings remain unknown, never inferred safe merely from missing adult tags. Visibility follows the effective profile.

TasteProfile: `preferred_genres:string[]`, `preferred_tropes:string[]`, `disliked_tropes:string[]`, `preferred_settings:string[]`, `preferred_archetypes:string[]`, `dealbreakers:string[]`, `allow_adult:bool=false`, `allow_unknown:bool=false`, `spoiler_safe:bool=true`, `novelty_weight:float=0.25` [0,1].

Each preference list accepts at most 50 entries; each entry accepts at most 200 characters. Validation errors must not echo submitted credentials or private input.

**Web browsing defaults:** anonymous visitors and accounts without a saved taste record use `allow_unknown=true`, `allow_adult=false`. This makes the real catalog available on first visit despite MangaUpdates lacking authoritative age ratings. The UI identifies unrated inclusion and exposes a separate control to hide it. Saved restrictions remain authoritative; an existing saved record missing `allow_unknown` uses the conservative domain default above. Partial preference writes and direct ranking calls also retain that domain default. Do not silently migrate saved choices. Resolve authentication and the current account's taste before requesting or rendering its catalog; an authentication lookup failure is not proof of an anonymous visitor.

CatalogResult: `items:Title[]`, `warnings:string[]`, `sources:string[]`, `has_more:bool`, `next_cursor:string|null`. Browser pagination follows `next_cursor`, never an inferred page number. A short or empty batch can still have a continuation after filtering. Cursor state is transient and bound to the effective profile, request parameters and principal/session. An expired or evicted cursor returns 410; changed parameters return 422. Restart without a cursor after refreshing content choices. Provider failures are retryable without advancing the requested cursor. Legacy catalog adapters without progressive browsing return no continuation.
Recommendation: `title:Title`, `score:float`, `reasons:string[]`, `signals:dict[str,float]`, `cautions:string[]`.
DiscoveryResult: `message:string`, `items:Recommendation[]`, `warnings:string[]`, `thread_id:string|null`, `route:string`, `evidence:string[]`.

## Integration seam (AI agent owns)

- `from app.catalog.service import CatalogService`; constructor no required arguments, reads env. Async `search(query="",category="all",hidden_gems=False,limit=24) -> CatalogResult`, `get(title_id:str) -> Title|None`, `close()`.
- `CatalogService.browse(query="",category="all",hidden_gems=False,limit=24,*,shelf=None,cursor=None,profile,principal) -> CatalogResult` is the browser pagination seam. The existing AI-facing retrieval methods remain bounded and independent.
- `CatalogService.editorial(shelf_id:str,limit=24) -> CatalogResult` is the fixed editorial-shelf seam. Invalid IDs raise `ValueError`; the API rejects them through its whitelist. Metadata retains original source attribution even when the presentation uses a compact linked provider credit.
- `from app.ai.ranking import rank_titles`; pure `rank_titles(titles:list[Title], profile:TasteProfile, feedback:dict[str,str]|None=None, hidden_gems:bool=False, limit:int=24) -> list[Recommendation]`.
- `from app.ai.workflow import DiscoveryEngine`; constructor `DiscoveryEngine(catalog:CatalogService)`; async `run(query:str,profile:TasteProfile,mode:str="conversation",thread_id:str|None=None,history:list[dict]|None=None) -> DiscoveryResult`; async `identify_image(image:bytes,mime_type:str,query:str,profile:TasteProfile) -> DiscoveryResult`.
- `from app.observability import configure_observability, instrument_app`; optional hooks, lead owns. Catalog/AI may use standard OTEL spans/logging; never log raw prompts, uploaded bytes or secrets.

AI implementation: grounded structured query parsing; meaningful LangGraph route/parallel retrieval/retry/verify/rank workflow, deterministic local fallback without paid keys, optional OpenAI compatible structured parsing/vision. Entity resolution conservatively merges exact source IDs or strong normalized aliases. Retrieval adapter can use Qdrant optionally; don't require costly models for core workflow. Backend persists thread/history and feedback, AI runs bounded graph. Providers data stay transient/cached, library stores minimal user-referenced snapshots with attribution and documented retention.

Image identification keeps observed text, visual features, user context and guessed titles separate. Only user text contributes constraints; mentioning adult themes never changes content permissions. Bounded catalog/detail retrieval must support candidates beyond a guessed title merely existing. Identification uses evidence weights rather than reader-preference or popularity ranking. `image_candidates` means possible matches, not verified panel identity; `message` explains the outcome, and recognized partial-provider warnings remain visible without displaying raw diagnostics. No reverse-image service or full-catalog visual index is implied.

Image-search outcomes distinguish insufficient evidence, unavailable catalog checks, and supported possible matches hidden by restrictions. A restricted search hit alone must never cause a settings explanation: refreshed catalog details must independently support the candidate first. Adult-content controls, unknown-rating controls, and excluded themes/dealbreakers are distinct causes. Exclusions in the current request must not be attributed solely to saved preferences. Restricted title metadata stays out of the response, and no preference is changed automatically. Artwork without readable title text or usable story context may remain unidentified. In the browser, completed image requests retain the selected image and editable clues for resubmission; New conversation and existing account/session resets clear them. Text-discovery submissions continue clearing their draft.

## Dependency coordination

Lead owns `pyproject.toml` and lockfile. Send additions before installing. Initial: fastapi, uvicorn, sqlalchemy[asyncio], aiosqlite, asyncpg, pydantic-settings, httpx, mcp, langgraph, python-multipart, argon2-cffi, tenacity, qdrant-client, opentelemetry API/SDK/instrumentation, langfuse, Pillow. Test pytest/asyncio/respx/ruff. UI owns npm package manifest.

## Product direction

Cover-focused AniList/Lezhin direction: white/slate surfaces, red accent, DM Sans, compact top navigation and clear shelves with real attributed provider covers (not bundled or claimed licensed). Follow `docs/design-system.md`. First-class BL discovery, nuanced search, hidden gems, library, visual collections and taste/DNA. Honest empty/loading/error/auth-required states. All visible controls work. Responsive at 390,768,1024,1440. Respect reduced motion and keyboard access. No fake percentage badges, fake user activity, invented titles, or generic analytics dashboard.
