# `fi-core` (with `fi_core.data`): Design & Implementation Plan

> **Status:** Implemented (`fi-core` v0.1.0, `job-framework` v0.2.0, `trellis` v0.5.0), consolidated in `fi-core` v0.2.0 (folding and retiring `fi-job-contract`, [section 3](#3-the-execution-contract-folded-into-fi-core-020)), and hardened for production in `fi-core` v0.3.0, `job-framework` v0.4.0, and `trellis` v0.7.0 (Arrow-native `load_arrow`, split `atol`/`rtol` tolerances, `fi_core.params`, `fi_core.auth` + `ficore` CLI, consolidated non-secret `.env` + Key Vault precedence, unified dry-run-by-default `--publish`, manifest `schedule_timezone` + normalized `Asset` `consumes`, and sink-level file locks). Replaces the earlier standalone `fi-data` plan by housing both the unified data engine (`fi_core.data`) and shared Python runtime/I/O utilities in a single shared package underneath `trellis` and `job-framework` (renamed from `etl-framework`).

---

## 1. Purpose & Architecture

### Why One Shared Python Library?
Auditing `etl-framework` and `trellis` side by side revealed **~3,100–3,400 lines of duplicated code across 16 overlapping modules** (`storage.py`, `logs.py`, `meta.py`, `errors.py`, `environments.py`, `mssql.py`, `oracle.py`, `http.py`/`rest.py`, `sinks.py`/`destinations.py`, `manifest.py`, `diff.py`, `testing.py`)—and nearly every production bug found in both repos came from fixing an issue in one copy and missing it in the other.

The 0.1.0 plan split along two dependency walls into two shared packages, a stdlib-only execution contract under `fi-core`, so that an Airflow DAG factory or Kustomize CI could read what jobs write without pandas or pydantic. No such reader was built, and every concept ended up with two definitions, so `fi-core` 0.2.0 folded the contract package into `fi-core`. **One shared package** remains, which also avoids micro-package release churn on the internal package index:

```text
    fi-core      (Built, v0.3.0 — >=3.14, optional extras: [mssql], [oracle], [excel], [testing], [entra], [desktop], [all])
    ├── Pure     errors, meta, params, diff, data.{schema,row,dataset,graph,shadow}
    └── I/O      storage, logs, environments, auth, io, cli (`ficore`), drivers.{mssql,oracle},
                 http, files, data.{loader,layers,cache}, manifest, status, testing
                 (manifest.json and the termination log are plain JSON for any planned reader)
      │
      ├───────────────────────┬───────────────────────┐
      ▼                       ▼                       ▼
   trellis              job-framework           fi-api-template / fi-datasets
  (portfolio engine,    (batch ETL, Interval,    (FastAPI Arrow IPC /
   plans, workers,       SQL change-planning &    firm dataset catalog)
   sweeps, QA plugin)    DB ledger, job CLI)
```

### Key Architectural Decisions
1. **Build `fi_core.data` now (not deferred):** Both `job-framework 0.2.0` and `trellis 0.5.0` launch directly on `fi_core.data`, avoiding an intermediate loader rewrite in `job-framework`.
2. **No SQLite:** Local dev publishing (`--fixture --publish`) and `ContractTests.check_idempotency` use a tiny Arrow/Parquet-backed local table store (`fi_core.files.ParquetTable`, `kind = "parquet-table"`, strictly refused when `environment == "prod"`) built on `fi_core.storage.Root`—zero third SQL dialect, 100% `Decimal`/`Precision`/`Zone` type fidelity.
3. **No `sync` command or copied `.agents/skills/`:** Neither `fi-core`, `job-framework`, nor `trellis` copies agent files into downstream repos or ships `test_agent_files.py`. Generated repos carry a ~10-line static `AGENTS.md` pointing agents at `uv run <framework> docs agent-guide` (always exact for the installed package), and shared auto-trigger skills live once in the team skills repository.
4. **Strict Pure vs. I/O boundary enforced by `import-linter`:**
   - Pure submodules (`fi_core.errors`, `fi_core.meta`, `fi_core.diff`, `fi_core.data.schema`, `fi_core.data.row`, `fi_core.data.dataset`, `fi_core.data.graph`, `fi_core.data.shadow`) NEVER import I/O submodules (`storage`, `logs`, `environments`, `drivers`, `http`, `files`, `manifest`, `testing`, `data.loader`, `data.layers`) or drivers (`mssql_python`, `oracledb`, `httpx`, `pyarrow.fs`).
   - `fi_core/__init__.py` exports **no I/O modules**, so user `model.py` / `job.py` code importing pure declarations can never transitively import network or DB drivers.

---

## 2. Standard Toolchain Baseline (Latest Across All Repos)

Standardize `fi-core`, `job-framework`, and `trellis` on the latest stable toolchain:

| Tool / Dep | Target Floor / Pin | Notes |
|---|---|---|
| **Python** | `>=3.14` across all three packages (`fi-core`, `job-framework`, `trellis`) | `apache-airflow 3.4.0` supports Python 3.14 (`>=3.11,!=3.15`); ensure the AKS Airflow image uses the Python 3.14 base. |
| **`uv` / `uv_build`** | `uv >= 0.13.13`, `uv_build >= 0.13.13, < 0.14` | Run `uv self update` on dev/CI machines. |
| **`ruff`** | `ruff == 0.17.6` (`required-version = ">=0.17.6"`) | `select = ["ALL"]` with documented per-repo ignores. |
| **`ty`** | `ty == 1.3.0` | Verify `[tool.ty.*]` rule names against `ty 1.3.0` (`all = "error"`, `error-on-warning = true`). |
| **`pytest` / `import-linter`** | `pytest >= 9.2.0`, `import-linter >= 2.17` | `filterwarnings = ["error"]`, `xfail_strict = true`, `branch = true` coverage. |
| **Core runtime deps (`fi-core`)** | `pydantic >= 2.14.4`, `pydantic-settings >= 2.16.2`, `pandas >= 3.1.2`, `pyarrow >= 26.0.1`, `numpy >= 2.5.4`, `httpx >= 0.29.0`, `python-dotenv >= 1.2.1` | Plus `tzdata; sys_platform == "win32"`. |
| **Optional extras (`fi-core`)** | `[mssql]` (`mssql-python >= 1.19.0`), `[oracle]` (`oracledb >= 26.2.0`), `[excel]` (`openpyxl >= 3.1.5`), `[testing]` (`grimp >= 3.19`), `[all]` | `fi-datasets` installs `fi-core` (bare); `fi-api-template` installs `fi-core[mssql,oracle]`; `trellis` & `job-framework` install `fi-core[all]`. |

---

## 3. The Execution Contract, Folded into `fi-core` 0.2.0

`fi-core` 0.1.0 sat on a stdlib-only contract package; `fi-core` 0.2.0 folded `fi-job-contract` into `fi-core` and retired it, giving each concept one pydantic definition in the module where it already lived:

| Concept | Home in `fi-core` 0.2.0 |
|---|---|
| Exit codes `0..7` | `fi_core.errors.ExitCode` (an `IntEnum`; a code's lower-case name is its outcome, so `ExitCode.NOT_READY.outcome == "not_ready"`). The numbers did not change. |
| Termination log | `fi_core.status`: `Status` (`schema_version = 2`) and `Tracker` (`start`, `loaded`, `publishing`, `done(code)`), written to `JOB_STATUS_PATH`, else `/dev/termination-log`. Once `publishing` is written, `side_effects` stays `unknown` until the caller says what landed. |
| Owner, SLA, runbook, schedules, Assets | `fi_core.meta`: `Owner`, `Sla`, `Runbook`, `Schedule`, `Meta`, `Asset` (`fi://` URIs), `check_cron`, `produced_assets`. |
| Deployment manifest | `fi_core.manifest`: `JobManifest`, `Manifest` (`schema_version = 3`), and `scheduled`, the per-schedule expansion both frameworks used to write by hand. |
| Environments file and secrets | `fi_core.environments`: one strict pydantic model (`extra="forbid"`), `${VAR}` substitution, and `variables(...)` returning plain, secret, and write-only variables with fail-closed secret classification. |
| MSSQL connection strings | `fi_core.drivers` (`Encrypt=yes` and `TrustServerCertificate=no` by default; options can never override the target, the login, or TLS). |

The pod classifier, the bond business calendar, and the email and morning-digest alert formatters were deleted, since nothing called them; Slack alert formatting moved into `job-framework`, its only user. A planned Airflow DAG factory reads `manifest.json` and the termination log as plain JSON; if a reader without pydantic ever needs types, a small stdlib reader can be cut out again then.

---

## 4. `fi-core` Module-by-Module Design

### 4.1 Pure Layer (Importable by `model.py` and `job.py`)

| Module | Public API & Behavior |
|---|---|
| **`fi_core.errors`** | `RunError` (exit `1`), `NotReady` (`3`), `Unavailable` (`4`), `InvalidData` (`5`, carrying optional `failures` DataFrame / `reasons` tuple), `SchemaError(InvalidData)`, `PartialPublishError` (`6`), `ContractError(AssertionError)`. Every runtime error exposes `.exit_code`, an `ExitCode` (`0..7`); `ExitCode.of(error)` gives any exception's code. |
| **`fi_core.meta`** | Pydantic `Owner`, `Sla`, `Runbook`, `Schedule`, `Meta`, and `Asset` (`fi://` URIs). Ergonomic shorthands: default `tier="standard"`, `runbook="impact text"` → `Runbook(impact=...)` (`tier="critical"` still requires `Sla` + non-empty `Runbook.steps`), `sla="07:30"`, `email="a@contoso.com"` or sequence, 5-field cron checked via `check_cron` on **both** `Meta.schedule` and `Schedule.cron`, IANA `schedule_timezone` (default `"America/New_York"`), and `consumes` normalized to `tuple[Asset, ...]`. `produced_assets(derived, meta)` gives the Assets a job produces. |
| **`fi_core.params`** | Strict nested parameter models and CLI `--param key=value` path override parsing shared by `job-framework` and `trellis`. |
| **`fi_core.diff`** | Key-aligned DataFrame comparison (`diff_frames(before, after, key=..., atol=0.0, rtol=0.0)`) producing structured added/removed/changed rows, column-level before/after samples, and split absolute/relative tolerance matching (`(a == b) \| (isfinite & (\|a-b\| <= atol + rtol * max(\|a\|, \|b\|)))`). Shared by `ShadowRoute`, `replay`, `diff`, and `regress` across both frameworks. |
| **`fi_core.data.schema`** | Annotations & helpers: `Precision(p, s)`, `MaxLength(n)`, `Zone(name)`, `UtcDatetime = Annotated[datetime, Zone("UTC")]`, `Id`, `RunId`, `decimal(series, scale)` (explicit float→Decimal rounding). |
| **`fi_core.data.row`** | Unified Pydantic `Row` base (`ConfigDict(extra="forbid")`, column-wise validation, forbids `@field_validator`/`@model_validator` in favor of `Annotated` rules, verifies `AfterValidator` outputs stay conformant). Supports `str`, `int`, `float`, `Decimal` (`Precision`), `bool`, `date`, `datetime` (aware UTC by default; `Zone` for naive SQL columns), and `Literal[...]` (ordered dictionary/category). Exposes `Row.arrow_schema()` (preserving precision, scale, nullability, and `Field(description=...)` metadata), `Row.empty()`, `Row.of(frame)` (explicit output projection/ordering), `conform(frame, Row, naive=...)` (ADR 0001: numpy `float64` for floats + `pd.ArrowDtype` for everything else, zero `object` columns, lossless checks), and `validate_columns(...)` (supporting `on_invalid="fail" \| "drop"` for `trellis`). |
| **`fi_core.data.graph`** | Declarative dependency fills extracted from `trellis.data.graph`: `Column` (`positions["item_id"]`), column unions (`a["x"] \| b["y"]`), `compute(fn, *inputs)`, `AS_OF`, cycle detection, static type checks, topological `load_order()`. |
| **`fi_core.data.dataset`** | Unified `Dataset`, `Provider`, `HttpSpec`, `FileSpec`, `SqlSpec`, `FetchSpec` (`FetchContext` protocol), `Empty = Literal["not_ready", "error", "allow"]`. Supports: single `(source, query)` OR named `providers={...}`; `needs` + `.given(...)` + `batch_on` + `batch_size`; optional `per` (portfolio slicing); `extra_columns: Literal["forbid", "ignore"]`; `on_invalid="fail" \| "drop"` + `max_invalid`; `empty="not_ready" \| "error" \| "allow"` (plus backward-compatible `allow_empty` bridge for `trellis`); `check` (`(frame)` or `(frame, as_of_date)`); `cacheable` + deterministic `cache_key(provider, binds)`; `arrow_schema()` & `to_arrow()`. |
| **`fi_core.data.shadow`** | `ShadowRoute(primary, shadow, atol=..., rtol=...)` and `ShadowReport` (built directly on `fi_core.diff`). |

### 4.2 I/O & Runtime Layer (Parent Process Only — Forbidden in User `model.py`/`job.py`)

| Module | Public API & Behavior |
|---|---|
| **`fi_core.storage`** | Single `Root` over `pyarrow.fs`: local paths + `abfs[s]://` (full-host guard, query redaction in `.location`, container-root guard, atomic rename via `.tmp` with cleanup on failure), `held` cooperative lock files, `read_bytes`, `write_bytes`, `read_arrow_table`, `write_arrow_table(table, *, compression="zstd", compression_level=1\|3)`. |
| **`fi_core.logs`** | Single ContextVar-safe structured logger: `setup(env_prefix=..., packages=..., default_format=..., environ=...)` with TTY-aware default (`text` when `stderr.isatty()`, `json` when piped/containerized), `JsonFormatter`, `TextFormatter`, `bind`, `fields`, `timed`, `include`, `brief`, `utc_now`. |
| **`fi_core.environments`** | Unified `Environment` dataclass preserving **`snapshot_root`**, `sources`, `destinations`, `data`, `provider`, `providers`, `alerting`, `keyvault`. Reads the file as one strict pydantic model (`extra="forbid"`), provides `load_env_file` (non-mutating `.env` reader where `os.environ` always wins), `discover_default_location` (`fi_core.environments` entry point), substitutes `${VAR}` lazily (deferring `write` sub-table substitution until write time and reporting exact missing `${VAR}`s), opens custom `package.module:ClassName` adapters cleanly inside `ExitStack`, and provides shared `FI_ENVIRONMENTS` / `FI_ENVIRONMENT` resolution. `variables(...)` returns the plain, secret, and write-only variables a job needs, classifying secrets fail-closed. |
| **`fi_core.auth` & `ficore` CLI** | Opt-in interactive desktop Key Vault secret lookup (`[desktop]` extra, never installed in production images — enforced by `ficore auth check-no-desktop` in Dockerfiles). `ficore auth login` enables lazy in-memory secret resolution from `[environments.<env>.keyvault]` with strict precedence (`explicit arg > os.environ > .env > Key Vault > bundled default`), keeping `.env` files secret-free; `ficore doctor` validates environment configuration, variable origins, and TLS trust store without a model. |
| **`fi_core.io`** | High-level standalone dataset loading session (`open_session`, `load`, `load_arrow`, `compare`) honoring non-secret `.env` files and Key Vault without mutating `os.environ`. |
| **`fi_core.drivers.mssql`** *(extra `[mssql]`)* | Single battle-tested `mssql-python` layer: structured connections validated by a pydantic login model (`Encrypt=yes`, `TrustServerCertificate=no` by default), UTF-8 `SQL_CHAR` decoding on Linux UTF-8/C locales, `isolation="snapshot" \| "read_committed" \| "none"` (Synapse support), transient SQLSTATE/message classification + bounded read retries, `fetch_columns` AND `fetch_arrow` (exact Decimal/UTC/Zone), `setinputsizes` + chunked writes (`WRITE_ROWS = 1000`) + `rowcount` verification, and destination table schema inspection (`describe_table`). |
| **`fi_core.drivers.oracle`** *(extra `[oracle]`)* | Single battle-tested `oracledb` layer: locked one-time `init_oracle_client`, >4,000-byte UTF-8 CLOB binds, `isolation="read_only" \| "read_committed"`, ORA-01466 note, login-timeout connection cleanup, transient ORA/DPY classification + bounded read retries, `fetch_columns` AND `fetch_arrow`, chunked writes, and `describe_table`. |
| **`fi_core.http`** | Single `httpx` layer: `open_client(...)` with OS `truststore` TLS (including HTTPS proxy mounts), `redact_url_path` for webhook secrets, request/response structured logging + 2,000-char error-body notes; `RestSource` retrying `429` (`Retry-After`), `500`, `502`, `503`, `504` (`Transient` → `Unavailable` exit `4`), classifying `401`/`403` → `RunError` (`1`), configurable `on_404="error" \| "not_ready" \| "empty"`, other 4xx → `InvalidData` (`5`), `json.loads(..., parse_float=Decimal \| float)`, sparse JSON projection, `records_path`, `fields` dot-path mapping, `method="POST"` + `body`, bounded pagination (`NextLink`, `CursorPagination`, `PagePagination`); and `HttpPoster` (`Idempotency-Key`, required `idempotent: bool`, pooled client, `batch_size`, `body="records" \| "record" \| "envelope"` or callable, `send_empty: bool = False`). |
| **`fi_core.files`** *(extra `[excel]`)* | Unified `.parquet`, `.csv`, `.json`, `.jsonl`, `.xlsx` reader/writer built on `Root` (`{as_of_date}` missing → `NotReady`, ADLS `credential_kind`, Excel UTC→`column.zone` conversion before stripping tz, init-time rejection of `Append` on `.xlsx`) **plus `ParquetTable`** (`kind = "parquet-table"`, strictly refused when `environment == "prod"`): applies `Replace`, `ReplaceWhere`, `Upsert`, `InsertNew`, and `Append` + a local Parquet ledger against `Root/<schema.table>.parquet` for local `--fixture --publish` and real `ContractTests.check_idempotency` without SQLite. |
| **`fi_core.data.loader`** | Unified dependency-graph `Loader` extracted from `trellis.data.loader`: concurrent bounded waves across independent sources (SQL, HTTP, File, Fetch, custom adapters), Arrow-native `load_arrow` and `Loaded.tables`, per-source `max_concurrent` semaphores, batching (`batch_on`/`batch_size`), read-only multi-dataset transactions, `ShadowRoute` execution & isolation, `Layer`/`Patches` overrides, `Cache` protocol (`fresh=True`), `load_deadline_s`, and `FetchContext` (exposing `ctx.http(...)`, `ctx.inputs`, `ctx.as_of_date`, `ctx.interval`). |
| **`fi_core.data.layers`** | `Layer`, `FolderLayer`, `SnapshotLayer`, `Patches` (`.csv`/`.parquet` upserts + `.delete.csv`), `first_date`, `answering` — works for both `trellis` and `job-framework` (`--fixture`, `--data`, `--patches`, `--from-run`). |
| **`fi_core.manifest`** | Pydantic `JobManifest` and `Manifest` (`schema_version = 3`, flat `required_env_vars` and `required_secrets` from `fi_core.environments.variables`), `scheduled(job, meta, args=...)` for one job per `Meta.schedules` entry, atomic `write_manifest(path, manifest)`, and `repo_root`/`repo_name`. |
| **`fi_core.status`** | The termination log: `Status` (`schema_version = 2`), `Tracker`, `read_status`, written to `JOB_STATUS_PATH` (default `/dev/termination-log`). |
| **`fi_core.testing`** *(extra `[testing]`)* | Shared `grimp` purity checker `check_imports(module, forbidden)` and shared doc-verification helpers (`check_doc_code_blocks`, `check_exit_codes_table`, `check_relative_links`) used by both frameworks' pytest suites. |

---

## 5. Phased Implementation Plan

### Step 1 — Contract additions (done)
- Shipped as 0.3.1 of the stdlib-only contract package, which `fi-core` 0.2.0 has since folded in: the termination tracker (now `fi_core.status.Tracker`), the cron check (now `fi_core.meta.check_cron`), `${VAR}` substitution (now `fi_core.environments.substitute`), snapshot-root resolution (now `Environment.resolved_snapshot_root`), and the `JOB_FRAMEWORK_*`/`FI_*` secret-classifier entries.

### Step 2 — `fi-core 0.1.0` (New Repository)
1. **Milestone 1 — Repo Bootstrap & Pure Layer:**
   - Initialize `fi-core` (`requires-python = ">=3.14"`, `uv_build >= 0.13.13,<0.14`, `ruff == 0.17.6`, `ty == 1.3.0`, `import-linter >= 2.17`).
   - Set up `import-linter` contract enforcing pure vs. I/O separation from commit 1.
   - Implement `errors`, `meta`, `diff`, `data.{schema,row,graph,dataset,shadow}` with comprehensive unit tests covering both ADR 0001 Arrow/Decimal exactness and `trellis` Pydantic/Literal/drop validation.
2. **Milestone 2 — Storage, Logs, Environments, Drivers & HTTP/Files:**
   - Implement `storage.Root`, `logs`, `environments`, `manifest`, `testing`.
   - Port & harden `drivers.mssql` (UTF-8 char, snapshot/none isolation, transient read retries, `setinputsizes`, chunked writes, `describe_table`) and `drivers.oracle` (locked thick init, CLOB binds, ORA-01466, transient retries, `describe_table`).
   - Implement `http` (`RestSource` + `HttpPoster` with `429`/`Retry-After`/`500`, sparse JSON, `parse_float`, `records_path`, `fields`, `POST`, pagination, `on_404`, `Idempotency-Key`, `send_empty=False`).
   - Implement `files` (`.parquet`, `.csv`, `.json`, `.jsonl`, `.xlsx` + Excel timezone fix + `ParquetTable` dev store refused in `prod`).
3. **Milestone 3 — Unified `Loader`, `Layers`, Integration Tests & Release:**
   - Implement `data.loader` (dependency-graph waves, batching, read-only transactions, `ShadowRoute`, `Cache`, `FetchContext`) and `data.layers` (`FolderLayer`, `SnapshotLayer`, `Patches`).
   - Run full verification (`uv run pre-commit run --all-files`, `uv run lint-imports`, `uv run pytest`, plus Docker MSSQL/Oracle integration tier and `winbox` Windows VDI smoke test).
   - Tag `v0.1.0` and document `# PORT:` markers for internal index publishing.

### Step 3 — `job-framework 0.2.0` & `trellis 0.5.0` Adoption
- **`job-framework 0.2.0`:** See `PLAN.md` in `etl-framework` (`job-framework`) — rename `etl-framework` → `job-framework`, depend on `fi-core[all]`, delete ~2,800 LOC of duplicated plumbing + `sync.py`, keep ergonomic `Query`/`File`/`Http`/`Fetch` wrappers over `fi_core.data.Dataset`, SQL change-planning + DB ledger, `ParquetTable` local dev/idempotency, QA CLI, and pitch docs.
- **`trellis 0.5.0`:** See `docs/sync-and-review-plan.md` in `trellis` — commit 0.4.0 working tree, depend on `fi-core[all]`, re-export `fi_core.data`/`meta`/`errors` for zero model-code import breaks, delete ~2,500 LOC of duplicated plumbing + `sync.py`, add delivery safety guards and QA CLI parity, and log cleanly in `porting-changelog.md`.
- **`platform` visual refresh:** Once `fi-core 0.1.0`, `job-framework 0.2.0`, and `trellis 0.5.0` ship, refresh `docs/visual/facts.js` and `docs/visual/index.html` against the shipped repositories.
