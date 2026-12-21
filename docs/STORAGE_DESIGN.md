# VeriBrief — Storage Design

> **Status:** Phase 1 spec (P1-04, fixed in P1-05a). **Companions:** `docs/ARCHITECTURE.md` (layering),
> `docs/API_CONTRACT.md` (HTTP/SSE). **Schema:** `supabase/migrations/0001_init.sql` (PostgreSQL 15 / Supabase), Phase 9 `0004_public_shares.sql` (§9).

The storage layer lives in `src/veribrief/storage/`. It depends only on `veribrief.core` plus adapter-scoped
drivers (`sqlite3`, `psycopg`). The `Repository` Protocol lives **only** in `src/veribrief/storage/base.py`
(stdlib + `veribrief.core` imports only); `rag` may import that Protocol, never a concrete adapter (see §1.4).

---

## 1. `Repository` Protocol

### 1.1 Signature

```python
# src/veribrief/storage/base.py
from __future__ import annotations

from collections.abc import Sequence
from datetime import datetime
from typing import Literal, Protocol

from veribrief.core.models import Article, CrawlEntry, DigestRun, Feedback, Profile, Source


class Repository(Protocol):
    """Persistence contract. Every instance is bound to one owner (see 1.3)."""

    # --- used by Pipeline ---
    def articles(self, dataset: str | None = None) -> list[Article]: ...
    def save_run(self, run: DigestRun) -> None: ...

    # --- corpus + TTL ---
    def upsert_articles(self, articles: Sequence[Article], retention_hours: int | None = None) -> int: ...
    def purge_expired(self, now: datetime) -> int: ...

    # --- profiles ---
    def list_profiles(self) -> list[Profile]: ...
    def upsert_profile(self, profile: Profile) -> None: ...
    def delete_profile(self, profile_id: str) -> bool: ...

    # --- sources ---
    def list_sources(self) -> list[Source]: ...
    def upsert_source(self, source: Source) -> None: ...
    def delete_source(self, source_id: str) -> bool: ...

    # --- crawl cache ---
    def get_crawl(self, url: str) -> CrawlEntry | None: ...
    def put_crawl(self, entry: CrawlEntry) -> None: ...

    # --- dev annotations ---
    def add_feedback(self, run_id: str, claim_id: str, label: str, note: str | None = None) -> str: ...
    def list_feedback(self, run_id: str) -> list[Feedback]: ...

    # --- run history + ADLC (Wave 2) ---
    def get_run(self, run_id: str) -> DigestRun | None: ...
    def list_runs(self, limit: int, cursor: tuple[datetime, str] | None = None) -> list[DigestRun]: ...
    def adlc_metrics(self, group_by: Literal["prompt_version", "pipeline_version"],
                     start: datetime, end: datetime) -> list[dict]: ...
```

### 1.2 Method semantics and justification

| Method | Semantics | Needed by |
|---|---|---|
| `articles(dataset)` | Returns rows visible to the owner (own + shared `owner_id IS NULL`), filtered by `dataset` (`"demo"`/`"live"`), excluding `published_at > now` and expired non-pinned rows (`expires_at <= now`). If an owned and a shared row share `Article.id`, the owned row wins (Pipeline raises on duplicate IDs). `dataset=None` = no dataset filter, CLI listing only; services/Pipeline always pass it. | Every run (`Pipeline.load`) |
| `save_run(run)` | Upsert by `run_id`. `Pipeline` calls it exactly twice per run: at start (`status="running"`) and at the terminal state (`completed`/`failed`/`cancelled`); per-node progress goes over SSE, not storage (required `rag` change, P1-07). Stores the run JSON + summary columns (§4). | Every run |
| `upsert_articles(articles, retention_hours)` | Insert or update on the per-origin key (§3); sets `expires_at` from `retention_hours` (`None` = the repository's bound retention, §2); never clears `is_pinned`. Returns the number of **newly inserted** rows (re-upserting the same batch returns `0`; cron reports `updated = len(batch) - inserted`). | Wave 1 paste/upload/web ingest; Wave 2 cron |
| `purge_expired(now)` | Deletes rows with `expires_at <= now AND NOT is_pinned`; every adapter also skips rows referenced by a saved entry (SQL: `collection_articles`; Memory: its saved map, Phase 9 §1.6). Also deletes `crawl_cache` rows with `expires_at <= now` (not counted). Returns deleted article count. Atomic. Owner-bound repo: own rows only. **System scope (`owner_id=None`): all owners** (shared + user-owned). | Wave 1 retention TTL; Wave 2 cron |
| `list_profiles` / `upsert_profile` / `delete_profile` | Profile picker, editor, delete. Upsert key `(owner_id, Profile.id)`, including `Profile.filters`. No `get_profile`: run requests carry the full `Profile` inline and `DigestRun.profile` keeps the snapshot. | Wave 2 Auth (stored profiles) |
| `list_sources` / `upsert_source` / `delete_source` | Personal source management + cron feed list. Owner-bound repo lists own + shared; system scope lists shared only. Key `(owner_id, kind, locator)`. | Wave 2 personalized sources + cron |
| `get_crawl` / `get_crawls` / `put_crawl` | Read or update conditional fetch metadata (`ETag` / `Last-Modified`). `get_crawls` reads entries for a batch of URLs by canonical URL. `purge_expired` deletes stale entries. | Wave 2 cron (also Wave 1 URL crawl) |
| `add_feedback` / `list_feedback` | Dev annotations (`/api/dev/annotations`): one row per `(run_id, claim_id, label, note)`, returns the new `Feedback.id`; list is one run's rows, oldest first. Wave 1 dev mode uses Memory/SQLite locally; Postgres use is Wave 2. | `API_CONTRACT` §8 |
| `get_run` / `list_runs(limit, cursor)` | History page and re-opening a past brief. Keyset pagination on `created_at desc, run_id desc`; `cursor` = last row's `(created_at, run_id)`. `owner_id` is constructor-bound (§1.3). | Wave 2 history |
| `adlc_metrics(group_by, start, end)` | Owner's runs with `start <= created_at < end`, grouped by `prompt_version` or `pipeline_version`; each dict = `{version, runs, supported, contradicted, supported_ratio, avg_latency_ms}` from `supported_count`, `contradicted_count`, `duration_ms`. | Wave 2 ADLC dashboard |

Deliberately **not** in the Protocol: generic CRUD for named `collections`. Phase 9 adds only the single `saved` collection through `saved_articles` / `save_article` / `unsave_article` (§1.6).

Core model deltas this requires (added to `core/models.py` by the implementing task, `Record` / `extra="forbid"`):

```python
ContentKind = Literal["full_text", "abstract", "feed_summary", "release_notes", "demo"]

class Article(Record):                 # existing fields +
    origin_type: Literal["upload", "paste", "web"] = "web"
    is_pinned: bool = False
    source_id: str | None = None
    language: str | None = None

class ProfileFilters(Record):
    source_ids: list[str] = []        # Source.id allow-list on Article.source_id; stored corpus only,
                                      # articles supplied in the request always pass
    content_kinds: list[ContentKind] = []
    languages: list[str] = []         # matched on Article.language; untagged articles pass

class Profile(Record):                 # existing fields +
    filters: ProfileFilters = ProfileFilters()

class Source(Record):
    id: str                            # uuid string
    kind: Literal["rss", "github", "arxiv", "web"]
    locator: str                       # rss/web: https URL; github: "owner/repo"; arxiv: category, e.g. "cs.CL"
    retention_hours: int | None = None # > 0; None = system default
    name: str = ""
    enabled: bool = True
    shared: bool = False               # read-only mirror of owner_id IS NULL

class Feedback(Record):
    id: str                            # uuid string
    run_id: str
    claim_id: str
    label: Literal["correct", "incorrect", "unsure"]
    note: str | None = None
    created_at: datetime

class CrawlEntry(Record):
    url: str                           # canonical_url()
    status_code: int
    etag: str | None = None
    last_modified: str | None = None
    content_hash: str | None = None
    fetched_at: datetime
    expires_at: datetime

class DigestItem(Record):              # existing fields +
    contradicted_claims: list[Claim] = []                 # API_CONTRACT §3.3; never published
    match_tier: Literal["in_profile", "filter_fill"] = "in_profile"
    matched_keywords: list[str] = []

class DigestRun(Record):               # existing fields +
    prompt_version: str
    pipeline_version: str
    llm_provider_host: str | None = None                  # hostname only
    llm_model: str | None = None
```

`ContentKind` is the existing `Article.content_kind` literal, hoisted to a name. `ingestion` turns
`(Source.kind, Source.locator)` into the HTTPS fetch URL and tags stored-source articles with the typed
`Article.source_id` field. The `articles` table in `0001_init.sql` has dedicated `origin_type` and
`is_pinned` columns; it has no `source_id` / `language` columns, so the SQL adapters persist those two
typed fields inside the stored `articles.metadata` JSON and restore them on load (no migration change).

### 1.3 Owner scoping — constructor-bound

```python
MemoryRepository(articles=(), *, owner_id: UUID | None = None,
                 retention: timedelta | None = None, clock: Callable[[], datetime] = utcnow)
```

**Choice:** `owner_id` is bound in the constructor, not passed per call. **Why:** it keeps `articles(dataset)` /
`save_run(run)` identical for `Pipeline`, and a serverless invocation already builds one repository per request.
`owner_id=None` is the *system* scope (CLI, cron): `purge_expired(now)` covers all owners (§1.2); every other read
and write touches `owner_id IS NULL` rows only. `retention` and `clock` are bound the same way (`clock` makes TTL and
future-date filtering deterministic in tests).

**Wave 1 anonymous briefs** run on a per-request `MemoryRepository` holding the paste/upload/web articles of that
request plus (optionally) shared live corpus rows read through the read-only role (§5). `save_run` goes to that
`MemoryRepository` only — nothing from an anonymous run is written to Postgres.

### 1.4 `rag` uses the same Protocol

`rag/pipeline.py` does `from veribrief.storage.base import Repository` and has no `RunStore` of its own (removed in
P1-07 together with `_MemoryStore`, replaced by `MemoryRepository`). `storage/base.py` imports nothing outside stdlib
and `veribrief.core`, so the import adds no driver or cycle. Concrete adapters stay forbidden in `rag`.

### 1.5 Adapters

| Adapter | Phase | Backing | Notes |
|---|---|---|---|
| `MemoryRepository` | Phase 1 (P1-07) | Python dicts | Reference semantics; the shared adapter test-suite runs against it first. |
| `SQLiteRepository` | Phase 2 | stdlib `sqlite3`, file under `data_directory()` | Same column set as §4 minus RLS; `dataset` computed in Python; JSON as `TEXT`. Local CLI and Wave 1 dev annotations. |
| `SupabasePostgresRepository` | Phase 2 | `psycopg` v3 (sync), `psycopg[binary]>=3.2,<4` | Sync to match the sync `Pipeline`. `psycopg[binary]` bundles libpq (~3–4 MB), far inside Vercel's `< 250 MB`. No SQLAlchemy, no `psycopg_pool` (the Supabase pooler pools). Add as a `postgres` optional extra included in the Vercel requirements. |

### 1.6 Phase 9 additions: saved articles and share links

```python
# src/veribrief/storage/base.py (additions)
class SavedEntry(Record):
    article: Article          # full row, content included (needed to verify it); the API drops content
    saved_at: datetime        # collection_articles.added_at
    expired: bool             # _expired(expires_at, is_pinned, clock())


class ShareRecord(Record):
    token: str
    run_id: str
    created_at: datetime


class SavedLimitReached(ValueError):
    """The save would exceed the per-owner saved-article limit."""


class Repository(Protocol):
    ...
    # --- saved articles ("Xem sau"); owner-bound, scope user ---
    def saved_articles(self, limit: int = 500) -> list[SavedEntry]: ...
    def save_article(self, article_id: str, *, limit: int = 500) -> tuple[SavedEntry, bool]: ...
    def unsave_article(self, article_id: str) -> bool: ...

    # --- share links; owner-bound except shared_payload ---
    def get_share(self, run_id: str) -> ShareRecord | None: ...
    def list_runs_with_share(
        self, limit: int, cursor: tuple[datetime, str] | None = None, *, workspace: RunWorkspace | None = None
    ) -> list[tuple[DigestRun, str | None]]: ...   # (run, share token or None)
    def create_share(self, run_id: str, token: str, payload: dict) -> tuple[ShareRecord, bool]: ...
    def delete_share(self, run_id: str) -> bool: ...
    def shared_payload(self, token: str) -> dict | None: ...
```

Semantics (all keyed by the public `Article.id` / `run_id`; `article_uid` never leaves storage):

| Method | Rule |
|---|---|
| `saved_articles(limit)` | The bound owner's entries in collection `saved`, `saved_at desc, article_id asc`, at most `limit`. No expiry filter; `expired` is computed. If two saved rows share one `article_id` (shared row and own row), the owned row wins, as in `articles()`. |
| `save_article(article_id, limit=)` | One write transaction. (1) An existing saved entry for `article_id` → return `(entry, False)`, even if expired. (2) Pick the visible row by `article_id`, owned before shared, that is live (`not is_demo`, `content_kind <> 'demo'`), `published_at <= now` and not expired; none → `LookupError`. (3) Count the owner's saved rows; `>= limit` → `SavedLimitReached`. (4) `insert into collections (id, owner_id, name, created_at) ... on conflict (owner_id, name) do nothing`, read its `id`, insert the join row with `added_at = now` (`on conflict do nothing`). Return `(entry, True)`. Step (2) also requires `is_safe_article_url(article.url)` (already imported in `_common.py`), checked in Python on the picked row **before** steps (3)–(4); an unsafe URL → `LookupError`, so nothing is written. `saved_articles` drops entries with an unsafe URL as a second guard. |
| `unsave_article(article_id)` | Delete every join row in the owner's `saved` collection whose article has that `article_id`; return whether one was deleted. The collection row is kept. |
| `get_share(run_id)` | The bound owner's link for `run_id`, else `None`. |
| `list_runs_with_share(limit, cursor, workspace=)` | Exactly `list_runs` (same filter, order, keyset cursor) plus the run's share token: one query with `left join main.shared_runs s on s.run_id = runs.run_id and s.owner_id = runs.owner_id` (unique `run_id`, so no row multiplication). Memory looks the token up in `_shares`. Feeds `share_path` on `GET /api/me/runs`; `list_runs` stays for its other uses. |
| `create_share(run_id, token, payload)` | Insert only if the bound owner has `run_id` (`insert ... select ... where exists (select 1 from runs where run_id = ? and <owned>)`, as `add_feedback` does), `on conflict (run_id) do nothing`. Inserted → `(record, True)`; otherwise read the owner's existing row → `(record, False)`; no run and no row → `LookupError`. The service has already checked shareability. |
| `delete_share(run_id)` | Delete the owner's row; return whether one existed. |
| `shared_payload(token)` | Payload of the row with that token regardless of owner, else `None`. Allowed in Postgres scope `reader` (`_transaction(reader_allowed=True)`); the only share method that is. |

All other new methods raise `PermissionError` on an instance with `owner_id = None` (system scope) and, in Postgres,
in scope `reader` or `cron` (`_transaction` already enforces reader; cron never calls them). Postgres serializes
`save_article` per owner with `pg_advisory_xact_lock(hashtextextended('account-saved:' || owner, 0))` under
`read committed`, exactly like `_source_write`; SQLite's `begin immediate` and Memory's lock already serialize.

**Parity:**

| Behaviour | `MemoryRepository` | `SQLiteRepository` | `SupabasePostgresRepository` |
|---|---|---|---|
| Storage of saved entries | `_saved: dict[Owner, dict[tuple[Owner, OriginKey], datetime]]` (saver → article row key → `saved_at`) | `collections` + `collection_articles` (already in `_SCHEMA`) | same tables, RLS scope `user` |
| Lazy `saved` collection | implicit | `insert ... on conflict (owner_id, name) do nothing` | same, under RLS |
| Limit check | under `_lock` | inside `begin immediate` | advisory lock + `read committed` |
| Purge skips saved rows | **new**: skip keys present in any saver's map | already (`delete_expired_articles`) | already |
| Storage of shares | `_shares: dict[token, (run_id, payload, created_at)]` per instance; **lost on restart** (dev limitation) | new `shared_runs` table in `_SCHEMA` (same columns, `payload text` JSON, FK to `runs` with `on delete cascade`) | `public.shared_runs` (§9) |
| `shared_payload` scope | any instance | any instance | `user` or `reader` |

The SQL for saved and share methods lives once in `_sql.py` (SQLite placeholders, `main.` schema), translated for
Postgres by `_postgres_sql` like every other query. The API reaches saved and share routes only through
`account_session()` (Postgres); Memory and SQLite parity serves the shared adapter test-suite, the CLI and dev.

---

## 2. TTL / Retention

- Settings: `retention_hours: int | None` with `retention_days` convenience (`hours = days * 24`); `None` = keep forever.
  The service turns it into the repository's `retention: timedelta`. Cron passes each source's
  `Source.retention_hours` to `upsert_articles` (`None` = system default).
- On upsert: `expires_at = article.fetched_at + retention` (re-upsert refreshes it because `fetched_at` moves).
  Demo rows (`is_demo=True`) always get `expires_at = NULL` (DB check `articles_demo_no_expiry`).
- `is_pinned` rows are never purged; SQL adapters also keep rows referenced by `collection_articles`. `is_pinned` is
  the typed `Article.is_pinned` field on upsert and is never cleared by a later upsert.
- **Saved articles (Phase 9):** every adapter skips an article referenced by any saved entry of any owner.
  Postgres and SQLite already do so through `delete_expired_articles()` (`not exists (select 1 from
  collection_articles ...)`); `MemoryRepository.purge_expired` must add the same check against its saved map (§1.6).
  A saved article past `expires_at` stays hidden from `articles()` (Discover, Retrieve, other users) but is returned
  to its saver by `saved_articles()` with `expired = true`, and `load_selected_articles` accepts it for that saver
  (`API_CONTRACT` §15.3). Unsaving makes it purgeable again on the next cron run.
- Read-time: `articles()` hides `published_at > now` and expired non-pinned rows even before a purge runs.
  `Pipeline.load` additionally applies `options.as_of`.
- Dataset isolation: `dataset` is derived from `is_demo` (`generated always ... stored` in Postgres). Reads always
  filter by it, so demo fixtures never mix with live data.
- **Migration 0003 (`0003_fix_default_sources.sql`, idempotent):** updates the Python Insider locator to
  `https://blog.python.org/rss.xml` — for shared rows unconditionally unless a row with the new locator already
  exists (then the old shared row is deleted; `articles` has no FK to `sources`, carrying `source_id` only in
  `metadata` JSON, so articles are kept), and for owned rows only where the owner has no row with the new
  locator — inserts any missing shared catalog rows (`on conflict do nothing`), and deletes stale
  `crawl_cache` validators for the old arXiv export API, the old Python feed, and the Hugging Face feed.
- Run history is self-contained for citations: `runs.payload` holds each claim's `Evidence` (`article_id`,
  `sentence_id`, exact `quote`, `url`). No sentence snapshot is stored. After an article is purged, history returns
  its `SourceView` with `source_expired: true` and `source_sentences: []`; the claim's `Evidence.quote` is still shown.
  `article_id` and `url` come from `Evidence`; `title`, `source`, `origin_type`, `published_at`, `content_kind` are
  `null` if absent from `runs.payload` (`API_CONTRACT` §3.3).

---

## 3. `origin_type` storage rule

`origin_type` is the typed `Article.origin_type` field (default `"web"`).

| `origin_type` | `Article.url` / `Evidence.url` | `canonical_url` col | Uniqueness key (upsert conflict target) | `Article.id` |
|---|---|---|---|---|
| `web` | real `http(s)` URL (strict `SafeFetcher` / `safe_link`) | `canonical_url(url)` | `(owner_id, canonical_url) WHERE origin_type='web'` | `stable_id(canonical_url(url), "a_")` |
| `paste` / `upload` | `f"veribrief://{origin_type}/{id}"` (synthetic) | `NULL` | `(owner_id, origin_type, content_hash) WHERE origin_type IN ('paste','upload')` | `stable_id(origin_type + "\n" + normalize(content), "a_")` |

- `content_hash = sha256(normalize(content)).hexdigest()` (`veribrief.core.text.normalize`).
- `validate_evidence()` keeps `Evidence.url == Article.url` for every origin; `canonical_url()` / `safe_link()` apply
  only to `web`. The frontend renders `veribrief://` URLs as plain text.
- Identical text pasted and uploaded gives two rows with different `id` and `url` (both include `origin_type`).
- `(owner_id, article_id)` is also unique; deriving `Article.id` from the same inputs as the key keeps the two
  constraints aligned, and a violation signals an ingestion bug (it raises, never silently merges).
- All unique keys use `NULLS NOT DISTINCT` so shared rows (`owner_id IS NULL`) deduplicate too.
- **Wave 1 privacy rule:** paste/upload content and anonymous runs are **never** persisted to Postgres (§1.3).
  Persisting user text starts with Wave 2 owners.

---

## 4. ERD

```mermaid
erDiagram
    AUTH_USERS ||--o{ profiles : owns
    AUTH_USERS ||--o{ sources : owns
    AUTH_USERS ||--o{ articles : owns
    AUTH_USERS ||--o{ runs : owns
    AUTH_USERS ||--o{ feedback : writes
    AUTH_USERS ||--o{ crawl_cache : owns
    AUTH_USERS ||--o{ collections : owns
    AUTH_USERS ||--o{ shared_runs : "shares (Phase 9)"
    runs ||--o{ feedback : "annotated by"
    runs ||--o| shared_runs : "published as (Phase 9)"
    collections ||--o{ collection_articles : contains
    articles ||--o{ collection_articles : "saved in"

    profiles {
        uuid uid PK
        uuid owner_id FK "NOT NULL"
        text id "Profile.id"
        text name "Profile.name"
        text_array interests "Profile.interests"
        text_array excluded_topics "Profile.excluded_topics"
        text description "Profile.description"
        jsonb filters "Profile.filters"
    }
    sources {
        uuid id PK "Source.id"
        uuid owner_id FK "NULL = curated public"
        text kind "Source.kind"
        text locator "Source.locator"
        int retention_hours "Source.retention_hours, NULL = default"
        text name "Source.name"
        bool enabled "Source.enabled"
    }
    articles {
        uuid uid PK
        uuid owner_id FK "NULL = shared"
        text article_id "Article.id"
        text origin_type "upload, paste, web"
        text url "Article.url"
        text canonical_url "web only"
        text content_hash "sha256 normalized content"
        text title "Article.title"
        text source "Article.source"
        timestamptz published_at "Article.published_at"
        timestamptz fetched_at "Article.fetched_at"
        text content "Article.content"
        text content_kind "Article.content_kind"
        bool is_demo "Article.is_demo"
        text dataset "generated from is_demo"
        jsonb metadata "Article.metadata"
        timestamptz expires_at "TTL"
        bool is_pinned "never purged"
    }
    runs {
        text run_id PK "DigestRun.run_id"
        uuid owner_id FK
        timestamptz created_at "DigestRun.created_at"
        text status "DigestRun.status"
        text mode "DigestRun.mode"
        text backend "DigestRun.backend"
        text verification_backend "DigestRun.verification_backend"
        text prompt_version "DigestRun.prompt_version"
        text pipeline_version "DigestRun.pipeline_version"
        text llm_provider_host "DigestRun.llm_provider_host"
        text llm_model "DigestRun.llm_model"
        int supported_count "published claims"
        int contradicted_count "sum len contradicted_claims"
        float duration_ms "metrics.duration_ms"
        jsonb payload "public_run(run) json"
    }
    feedback {
        uuid id PK "Feedback.id"
        uuid owner_id FK
        text run_id FK "Feedback.run_id"
        text claim_id "Feedback.claim_id"
        text label "correct, incorrect, unsure"
        text note "Feedback.note, nullable"
        timestamptz created_at "Feedback.created_at"
    }
    crawl_cache {
        uuid id PK
        uuid owner_id FK
        text url "CrawlEntry.url"
        int status_code "CrawlEntry.status_code"
        text etag "CrawlEntry.etag"
        text last_modified "CrawlEntry.last_modified"
        text content_hash "CrawlEntry.content_hash"
        timestamptz fetched_at "CrawlEntry.fetched_at"
        timestamptz expires_at "CrawlEntry.expires_at"
    }
    collections {
        uuid id PK
        uuid owner_id FK "NOT NULL"
        text name
    }
    collection_articles {
        uuid collection_id PK, FK
        uuid article_uid PK, FK
        timestamptz added_at "SavedEntry.saved_at"
    }
    shared_runs {
        text token PK "32 URL-safe chars"
        text run_id FK "UNIQUE, runs.run_id"
        uuid owner_id FK "NOT NULL"
        jsonb payload "scrubbed share projection"
        timestamptz created_at "ShareRecord.created_at"
    }
```

Phase 9: `collections` holds at most one row per owner in practice, `name = 'saved'` (the "Xem sau" list);
`collection_articles.added_at` is the `saved_at` shown in `GET /api/me/saved`. `shared_runs` is §9.

`runs` rules:
- `payload` is `services.public_run(run).model_dump(mode="json")`. `public_run` strips `decisions` (raw writer/editor
  LLM responses), `initial_claims`, and any pre-finalize `summary`; the same function feeds history and export
  responses. Summary columns exist only for indexed history and the ADLC dashboard.
- `supported_count` = published claims; `contradicted_count = sum(len(item.contradicted_claims))`.
- `DigestRun` contains no credentials: `save_run` must never add BYOK keys, `X-LLM-Base-URL` values, or any URL with
  userinfo; only `llm_provider_host` + `llm_model` are kept.
- **Wave 2 persistence path:** the pipeline's two `save_run` calls go to the per-request `MemoryRepository`; when the
  run reaches its terminal state, `services` calls `SupabasePostgresRepository.save_run(public_run(run))` once for
  authenticated owners.

### API field → column → Repository method

| API field (`API_CONTRACT`) | Column | Repository method |
|---|---|---|
| `ProfileInput.id`, `name`, `interests`, `excluded_topics`, `description` | `profiles.id`, `name`, `interests`, `excluded_topics`, `description` | `upsert_profile` / `list_profiles` / `delete_profile` |
| `ProfileInput.filters.{source_ids, content_kinds, languages}` | `profiles.filters` | same |
| `SourceInput.{kind, locator, retention_hours}`; `Source.id`, `name`, `enabled` | `sources.kind`, `locator`, `retention_hours`, `id`, `name`, `enabled` | `upsert_source` / `list_sources` / `delete_source` |
| `GET /api/briefs` `items[].{run_id, created_at, status, supported_count, contradicted_count}`, `next_cursor` | `runs.run_id`, `created_at`, `status`, `supported_count`, `contradicted_count` | `list_runs(limit, cursor)` |
| `GET /api/briefs/{run_id}` `BriefResult` (incl. `match_tier`, `matched_keywords`, `contradicted_claims`) | `runs.payload` (+ `articles` for `source_sentences`) | `get_run` (+ `articles`) |
| `GET /api/metrics/adlc` `series[].{version, runs, supported, contradicted, supported_ratio, avg_latency_ms}` | `runs.prompt_version` / `pipeline_version`, `supported_count`, `contradicted_count`, `duration_ms` | `adlc_metrics(group_by, start, end)` |
| Persisted BYOK metadata (`API_CONTRACT` §4) | `runs.llm_provider_host`, `llm_model` | `save_run` |
| `POST /api/dev/annotations` `{run_id, claim_id, label, note?}` → `{id}`; `GET ?run_id=` | `feedback.run_id`, `claim_id`, `label`, `note`, `id` | `add_feedback` / `list_feedback` |
| `/api/cron/refresh` `{fetched, inserted, updated, purged, errors: [{source_id, code}], errors_count, duration_ms}` | `articles` (`inserted`, `updated`, `purged`); `sources.id` (`errors[].source_id`); rest computed in `services` | `upsert_articles` (return), `purge_expired` (return), `list_sources` |
| Phase 9 `GET /api/me/saved` `items[]` (`SavedArticle`: card fields, `saved_at`, `expired`) | `collection_articles.added_at`, `articles.*`, `expires_at`, `is_pinned` (collection `name = 'saved'`) | `saved_articles(limit)` (+ `list_sources` for `source_kind`) |
| Phase 9 `POST` / `DELETE /api/me/saved/{article_id}` | `collections`, `collection_articles` | `save_article` / `unsave_article` |
| Phase 9 `GET /api/me/runs` `items[].share_path`, `GET /api/me/runs/{run_id}` `share_path` | `shared_runs.token` | `list_runs_with_share` / `get_share` |
| Phase 9 `POST` / `DELETE /api/me/runs/{run_id}/share` → `{token, path, created_at}` | `shared_runs.token`, `run_id`, `owner_id`, `payload`, `created_at` | `get_run`, `create_share` / `delete_share` |
| Phase 9 `GET /api/share/{token}` `BriefResult` | `shared_runs.payload` (+ shared `articles` for `source_sentences`) | `shared_payload` (+ `articles("live")`) |

---

## 5. Supabase connection

- `DATABASE_URL` = Supabase **Transaction Pooler** (`...pooler.supabase.com:6543`). Never the direct `:5432` URL on Vercel.
- `psycopg.connect(DATABASE_URL, prepare_threshold=None, sslmode="require", connect_timeout=5)`.
  `prepare_threshold=None` disables server-side prepared statements, which PgBouncer transaction mode cannot keep.
- Short-lived connections only: `SupabasePostgresRepository` is a context manager closed in `finally`; no
  module-level connection, no client-side pool. Most routes open one per request; since Phase 9 the brief stream
  opens one to read before streaming and a second to save the terminal run, never holding one across LLM or network
  calls (§10).
- Each Repository method is one transaction (`with conn.transaction():`); `purge_expired` deletes articles + cache in one.
- **Privilege model:**
  - **User-scoped (Wave 2, every user request):** inside each transaction run `set local role authenticated;` and
    `select set_config('request.jwt.claims', <verified JWT claims json>, true);` so `auth.uid()` resolves and RLS
    applies. The JWT is verified by the API layer before the repository is built; `owner_id` = its `sub`.
  - **Anonymous read-only (Wave 1, optional):** inside each transaction run `set local role veribrief_reader;`. The
    role has `select` on `articles` and `sources` (`0002`) with `owner_id is null` policies, `execute` on
    `veribrief_table_counts()` (`0003`), and since Phase 9 `select` on `shared_runs` (`0004`, read by token only) — it
    can neither write nor see user rows. Used for anonymous briefs, Discover/Retrieve, corpus stats and
    `GET /api/share/{token}` (§1.3, §9).
  - **Privileged (cron only):** `/api/cron/refresh` (after `CRON_SECRET` check) uses the connection without a role
    switch; as table owner it bypasses RLS. It is the only path that writes shared rows (`owner_id IS NULL`).
  - `SUPABASE_SERVICE_ROLE_KEY` (bypasses RLS on Supabase HTTP APIs) is **backend-only and cron-only**. It must never
    reach a user request handler, the frontend (`VITE_*`), logs, or any table.

---

## 6. RLS (Wave 2)

RLS is enabled on every table in the migration. Policies target role `authenticated` (plus `veribrief_reader` on
`articles`, `sources` and, since Phase 9, `shared_runs`); `anon` has no policy (denied). `(select auth.uid())` is used so Postgres evaluates it once per statement.

| Table | select | insert / update / delete |
|---|---|---|
| `profiles` (`owner_id NOT NULL`), `runs`, `crawl_cache`, `collections` | `owner_id = auth.uid()` | `owner_id = auth.uid()` (using + with check) |
| `feedback` | `owner_id = auth.uid()` **and** the referenced run is owned by `auth.uid()` | same predicate (using + with check) |
| `sources`, `articles` | `owner_id IS NULL OR owner_id = auth.uid()` (curated sources, demo + public corpus) | `owner_id = auth.uid()` only; shared rows are read-only to users |
| `articles` (role `veribrief_reader`) | `owner_id IS NULL` | none |
| `collection_articles` | parent collection owned by `auth.uid()` | same, and the article must be visible to the caller |
| `shared_runs` (Phase 9) | `owner_id = auth.uid()` | insert: `owner_id = auth.uid()`, the run is the caller's with `status = 'completed'`, `payload->>'workspace' = 'user'`, `payload->'options'->>'verify'` true, and the share payload has `version = 1`, the same `run_id`, and `run.status`/`workspace`/`options.verify` matching; delete: `owner_id = auth.uid()`; no update. Only `select, insert, delete` are granted (no `update`, no `truncate`) |
| `shared_runs` (role `veribrief_reader`) | all rows (the backend reads by token only) | none |

**Phase 9 audit of saved-article RLS (`0001_init.sql`):** `collections_owner_all` limits collections to their owner.
`collection_articles_owner_all` (`for all`) requires the parent collection to be the caller's in both `using` and
`with check`, and its `with check` also requires the article to be shared (`owner_id IS NULL`) or the caller's, with the
`articles` subquery itself under the caller's RLS. A user therefore can attach only a shared or own article, only to
their own collection, and can neither see nor delete other users' join rows. No fix is needed in `0004`. Demo,
expired and future-dated rows are still visible to RLS; the service rejects them (`API_CONTRACT` §15.2).

Cron path: privileged connection (§5), RLS bypassed; writes shared rows and purges expired rows of all owners.

---

## 7. Test plan for P1-07 (`MemoryRepository`)

All tests: no network, no keys, only in-memory objects or `tmp_path`; fixed `clock` injected.

- **Protocol conformance:** `MemoryRepository` satisfies `storage.base.Repository`; `Pipeline` (typed against that
  Protocol) runs end-to-end with it in local/demo mode and calls `save_run` exactly twice (start + terminal).
- **Upsert idempotency:** upserting the same batch twice returns `n` then `0`; `articles()` count unchanged;
  second upsert with new `content`/`fetched_at` updates the row in place.
- **Per-origin keys:** two `web` articles with URLs differing only in what `canonical_url()` normalizes → one row;
  two `paste` articles with identical content → one row; same content as `paste` and `upload` → two rows with
  different ids; same content as `paste` and `web` → two rows.
- **Synthetic URLs:** paste/upload rows get `veribrief://<origin_type>/<id>` URLs and `validate_evidence()` accepts
  evidence pointing at them.
- **TTL:** with `retention=timedelta(hours=1)`, `expires_at == fetched_at + 1h`; `retention_hours=3` on upsert
  overrides it; `retention=None` → never expires; demo rows never get `expires_at`.
- **Purge respects `is_pinned`:** expired pinned row survives `purge_expired`, expired unpinned row is deleted, return
  value equals deleted count; a re-upsert never clears `is_pinned`. Phase 9: an expired article saved by any owner also survives (§2, §1.6).
- **System-scope purge:** a repo with `owner_id=None` purges expired rows of owner A, owner B and shared rows, while
  its `articles()` still returns shared rows only.
- **Expired-but-unpurged rows are hidden** from `articles()`.
- **Dataset isolation:** `articles("demo")` returns only `is_demo` rows, `articles("live")` only live rows.
- **Future-dated exclusion:** `published_at > clock()` is excluded from `articles()`.
- **Owner scoping:** repo bound to owner A sees A + shared rows, never B's; shared-scope repo sees shared only;
  an owned row with the same `Article.id` as a shared row is returned once (owned wins).
- **Runs:** `save_run` twice with the same `run_id` keeps one run (latest state); `get_run` / `list_runs(limit, cursor)`
  return newest first (`created_at desc, run_id desc`), page without gaps or repeats, and only the owner's runs.
- **Feedback:** `add_feedback` returns an id; `list_feedback(run_id)` returns that run's rows only.
- **Profiles / sources / crawl cache:** upsert-then-list round-trip (incl. `Profile.filters`, `Source.retention_hours`),
  upsert same key updates, delete returns `True` then `False`; `get_crawl` returns `None` after `purge_expired`
  passes its `expires_at`.

---

## 8. Resolved questions

1. **Typed `Article` fields.** `Article` gains `origin_type: Literal["upload", "paste", "web"] = "web"`,
   `is_pinned: bool = False`, `source_id: str | None = None` and `language: str | None = None` (§1.2).
   Storage reads origin and pinning from these typed fields, not from `metadata` keys.
2. **Cron refresh scope.** `/api/cron/refresh` refreshes shared sources only (`owner_id IS NULL`) and runs
   `purge_expired(now)` for all owners. User-owned sources are refreshed on demand when that user runs a brief,
   not by cron.
   Cron starts with sources that lack a crawl-cache entry, then processes cached sources from oldest to newest
   by `fetched_at`, so a partial run gives sources that are still due priority on the next run.
3. **JWT verification (Wave 2).** Supabase JWKS with an in-memory cache — issuer, audience, `kid` lookup and
   refresh-on-unknown-`kid` are specified in `docs/API_CONTRACT.md` §9.

---

## 9. `shared_runs` (Phase 9, migration `0004_public_shares.sql`)

```sql
create table if not exists public.shared_runs (
    token      text primary key check (token ~ '^[A-Za-z0-9_-]{32}$'),
    run_id     text not null unique references public.runs (run_id) on delete cascade,
    owner_id   uuid not null references auth.users (id) on delete cascade,
    payload    jsonb not null check (jsonb_typeof(payload) = 'object'),
    created_at timestamptz not null default now()
);
-- + index shared_runs_owner_idx (owner_id); RLS enabled; revoke all from anon;
--   revoke all from public, anon, authenticated (drops Supabase's default ALL, incl. TRUNCATE which bypasses RLS);
--   grant select, insert, delete to authenticated; grant select to veribrief_reader.
```

- `run_id` is `text` because `runs.run_id` is `text primary key` (`0001_init.sql`). `unique` makes sharing idempotent
  per run; deleting the run or the user deletes the link.
- `token` is `secrets.token_urlsafe(24)`, stored in clear: it is a capability URL the owner may display again, and the
  payload it unlocks is already the public projection. Revocation deletes the row; there is no update policy.
- `payload` is `{"version": 1, "run_mode": ..., "run": <scrubbed DigestRun>}` (`API_CONTRACT` §16.1). Copying the run
  instead of joining `runs` is what lets the anonymous role read a share without any new grant or policy on `runs`.
- RLS: `authenticated` may select and delete rows with `owner_id = auth.uid()` and insert them only when the referenced
  run is the caller's, completed, verified and in workspace `user`, and the payload is version 1 for that same run
  (the table is reachable through PostgREST, so the policy cannot rely on the backend; residual risk in
  `API_CONTRACT` §12 item 4); `veribrief_reader` may select (the backend always filters by token). `anon` has nothing.
- `veribrief_table_counts()` and `_COUNTED_TABLES` are unchanged; shares do not appear in the dev storage panel.

---

## 10. Connection lifecycle (Phase 9)

### 10.1 Rule

A request never holds a database session across an LLM call or any other network call (SafeFetcher, DNS guard,
provider HTTP). `services.runtime.brief_session()` no longer opens a repository; it builds a `Workbench` with a
**repository session factory**:

```python
RepositorySession = Callable[[], AbstractContextManager[Repository]]

# runtime.brief_session(user=...) chooses the factory once per request:
#   DATABASE_URL set     -> lambda: _storage(_postgres_session(url, scope="user" | "reader", clock=clock, user=user))
#   dev, no DATABASE_URL -> lambda: _storage(_dev_repository(clock))           # one sqlite3 connection per session
#   neither              -> memory = MemoryRepository(clock=clock); lambda: nullcontext(memory)  # shared by phases
# _storage() keeps today's runtime.py boundary: on open/close it maps ValueError (bad DSN, port, scope),
# OSError, psycopg.Error and sqlite3.Error to WorkbenchError("storage_unavailable"); inside the block it maps
# only OSError, psycopg.Error and sqlite3.Error. A ValueError (incl. pydantic.ValidationError) raised by
# work inside the block keeps its own handling (422 / 500); WorkbenchError passes through unchanged.
```

`Workbench(repository=...)` keeps working (CLI, `accounts.get_personal_run`, tests): a plain repository becomes
`lambda: nullcontext(repository)`. `signed_in` and `repository_scope` semantics are unchanged; a user without
`DATABASE_URL` still gets `503 storage_unavailable` from `brief_session()` before any session.

### 10.2 Repository inventory for `POST /api/briefs/stream`

| # | Call site | Repository call(s) | Phase |
|---|---|---|---|
| 1 | `Workbench.stream_brief` → `discover.load_selected_articles` → `_eligible_articles` | `articles("live")`, `list_sources()`; Phase 9: `saved_articles()` when `repository_scope == "user"` and an ID is missing from the eligible set | 1 |
| 2 | `Workbench.stream_brief` → `_read_corpus` → `_ingest.read_brief_corpus` | `articles(run.options.dataset)`, `list_sources()` | 1 |
| 3 | `stream_sse` reader → `save(snapshot, cancelled=False)` on `completed` / `failed` terminal frames | `save_run(snapshot)` | 3 |
| 4 | `stream_sse` `finally` → `save(snapshot, cancelled=True)` (disconnect, deadline) | `save_run(cancelled snapshot)` | 3 |
| 5 | `save()` for a dev run of an anonymous caller in dev mode | `annotation_store()` → own SQLite session → `save_run` | 3 (own short session, unchanged) |
| 6 | `rag.pipeline.Pipeline.stream` (pipeline.py: `store.save_run` at start and terminal) | private per-run `MemoryRepository` from `_sequence_store` | none (no DB) |
| 7 | `Pipeline.load` (`store.upsert_articles`, `store.articles`) and the `history` node (`self.archive`) | same private `MemoryRepository` / in-memory list | none |
| 8 | `Workbench._ingest` → `ingest_url` / `ingest_source` (SafeFetcher, LLM Crawl) | none: fetched pages are not persisted and the stream path does not use `crawl_cache` | none |

Phase 1 opens one session immediately before row 1 (or row 2 when there are no `article_ids`) and closes it right after
row 2 (or row 1 when the request has only `article_ids`). Between those rows `stream_brief` runs only CPU work
(`require_models`, `resolve_backend`, `prepare_local_inputs`, building the `DigestRun`), which keeps today's error
precedence; header validation and the deployed DNS check for `X-LLM-Base-URL` run before the session opens. Target:
< 50 ms of DB time. Phase 3 opens one new session per `save()` call and closes it before the terminal frames are
yielded. Result: 2 sessions for a signed-in run that saves, 1 for a reader-scope run (nothing is saved), and the
in-memory default reuses its single `MemoryRepository` for both.

Failure behaviour is unchanged: phase-1 failure → `503 storage_unavailable` before the first frame; phase-3 failure
on a `completed`/`failed` terminal → the reader replaces the frames with `internal_error` + `done failed`; phase-3
failure on a cancelled run → warning log only.

### 10.3 Other routes

| Route | Sessions |
|---|---|
| `POST /api/retrieve` | One session for `_resolve_profile` + `retrieve_candidates` (`list_profiles`, `articles("live")`, `list_sources`), closed before the rerank `ProviderSession` opens |
| `GET /api/discover` | One session for `discover()`; no network call inside (unchanged in effect) |
| `/api/me/*`, incl. saved and share owner routes | `account_session(user)`: one short session per request (unchanged) |
| `GET /api/share/{token}` | One reader session: `shared_payload(token)` then `articles("live")` |
| `GET /api/cron/refresh` | Unchanged: one cron session with `time_budget`; it does fetch inside the session by design (privileged batch job, own 45 s budget) |
