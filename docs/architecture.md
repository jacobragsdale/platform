# Platform architecture

This document explains how the repositories of the engineering platform fit together across three layers: Foundation, Execution, and Experience. Each component states whether it is built today or planned next.

## Guiding principles

- **Nothing goes into a shared package until a real repository misses it.** Simplicity and clarity outrank completeness.
- **Zero domain leakage into core engines.** `fi-job-contract`, `trellis`, `etl-framework`, planned `fi-data`, and planned `trellis-console` contain no firm-specific finance or dataset definitions. Domain schemas and queries live only in the optional `fi-datasets` catalog.
- **Pure computation separated from I/O.** Model code and ETL transform code never open database sockets, read environment variables, or write files. Import contracts (`lint-imports`) and `ContractTests` enforce this boundary.
- **Built vs. planned separation.** Five repositories are built today (`fi-job-contract` v0.3.0, `trellis` v0.4.0, `etl-framework` v0.1.0, `basis-ui`, and this `platform` docs hub). Four repositories (`fi-data`, `fi-datasets`, `fi-api-template`, and `trellis-console`) and the Airflow 3 / Kustomize orchestration glue are planned and marked explicitly throughout.

## Three compounding layers

### 1. Foundation

- **`fi-job-contract` (Built, v0.3.0):** Stdlib-only (`requires-python = ">=3.12"`, zero runtime dependencies) execution contract shared by `etl-framework`, `trellis`, and orchestrator adapters. Owns unified exit codes `0..7`, phase-written termination status (`/dev/termination-log`), pure pod classification (`classify_pod`), flat v2 manifest schema (`schema_version = "2"`), canonical `fi://` Asset URIs, US bond business calendar (`BusinessCalendar`), `environments.toml` reader, fail-closed secret classification (`is_secret_var`), secure MSSQL connection builder (`Encrypt=yes`, `TrustServerCertificate=no`), and Slack/Email alert formatters. Enforces a two-layer import boundary: the wire layer never imports the orchestrator-helper layer.
- **`fi-data` (Planned):** Finance-free data engine extracted from `trellis.data` + `trellis.sources` and merged with `etl-framework`'s Arrow SQL readers and ADR 0001 metadata annotations (`Precision`, `MaxLength`, `Zone`). Owns `Row`, `Dataset`, `Provider`, `Loader`, `ShadowRoute`, `ShadowReport`, `Sources` (Oracle, MSSQL, file, HTTP, pluggable `package.module:ClassName` adapters), `Layer`/`Patches`, `Root` (`pyarrow.fs`), canonical Arrow schemas, and opt-in `Cache` (`cache="none"` default, `cache="eod"` or TTL only when declared and configured). `trellis` will re-export `fi-data` names so existing model imports stay intact.
- **`fi-datasets` (Planned):** Firm dataset catalog kept in its own repository separate from `fi-data` so weekly catalog PRs do not couple to engine releases. Holds canonical domain `Row` definitions with field docstrings, multi-provider `Dataset` declarations, synthetic fixtures, `environments.toml`, and a `build-catalog` CLI emitting `catalog.json`. Optional for both `trellis` and `etl-framework`: neither framework ever imports `fi-datasets`.

### 2. Execution

- **`trellis` (Built, v0.4.0):** Portfolio optimization framework (`requires-python = ">=3.14"`). Owns the run loop across four execution modes (`in parallel`, `in turn`, `together`, `in groups`), dependency-graph dataset loading, multi-provider routing and shadow reconciliation (`ShadowRoute` / `ShadowReport`), canonical PyArrow export (`arrow_schema`, `load_arrow`), immutable snapshots, replay, parameter sweeps, rendered and delivered outputs (`trellis publish`), `trellis manifest`, and `ContractTests`. Decisions run in worker processes when `workers > 1`; `in_turn` always decides in the parent (workers only prepare), and `together` decides groups in workers or in the parent when there is one group or `workers <= 1` (the CLI default is 1). Depends on `fi-job-contract` today and will depend on `fi-data` once extracted.
- **`etl-framework` (Built, v0.1.0):** Batch ETL jobs framework (`requires-python = ">=3.14"`). Owns typed `Row` schemas over ADR 0001 Arrow-backed pandas frames (numpy `float64` for floats, `pd.ArrowDtype` for all other columns, zero `object` columns), strict `Params`, `Inputs` (`Query`, `File`, `Http`), `--as-of` sugar over `Interval`, pure `transform` and optional `check`, snapshots, transactional SQL publish with a configurable ledger table in the same transaction (`Append`, `Replace`, `ReplaceWhere`, `Upsert`, `InsertNew`, `Manual`), atomic `FileSink` with sidecar `.etl-ledger.json`, idempotent `HttpSink` (`Idempotency-Key`), `replay`/`resume`/`regress`, `AlertRouter` (Slack/Email with noise suppression), `etl manifest`, and `ContractTests`. Depends on `fi-job-contract` today and will adopt `fi-data` `Dataset` in v0.2.0.
- **Orchestration and deployment boundary (Planned blueprint):** All orchestrator code stays quarantined in one planned central Airflow 3.4+ DAG factory (~150-200 lines, currently documented as a blueprint in `etl-framework`) that reads flat v2 `manifest.json` files via `fi_job_contract.load_manifest`. All Kubernetes manifests, ConfigMaps, ExternalSecrets, namespaces, RBAC, and pod templates stay in the infrastructure team's Kustomize repository. Neither `fi-job-contract`, `trellis`, nor `etl-framework` imports Airflow or Kubernetes SDKs.

### 3. Experience

- **`basis-ui` (Built):** Desktop React UI kit (`@basis/ui`, `@basis/parallax`, `@basis/create`) built on Vite+ with a million-row WASM grid/pivot/chart engine, fixture mode (`vp dev`), and generated typed API clients (`vp run client-pull` via `orval`). Consumes the shared HTTP/Arrow API contract (currently defined in the retiring `basis` repo's `docs/contract.md` and planned to move into `basis-ui/docs/api-contract.md`).
- **`fi-api-template` (Planned):** Copyable two-route FastAPI + `fi-data` starter template (~500-700 lines) implementing the HTTP/Arrow API contract `basis-ui` consumes: strict request parsing (rejecting unknown keys, duplicate JSON keys, NaN/Inf, naive datetimes), RFC 9457 `application/problem+json` errors, content-negotiated Arrow IPC (`application/vnd.apache.arrow.stream`, 65,536-row batches) vs. JSON (`Vary: Accept`), per-request DB transactions, optional `Idempotency-Key`, and a pytest check keeping `openapi.json` synchronized with `app.openapi()`. Kept as a template until a second production API proves what repeats.
- **`trellis-console` (Planned):** FastAPI + `basis-ui` application over `trellis` runs, snapshots, what-ifs (`what_if`), sweeps, and scenarios (`scenarios/` pytest plugin + release-record writer + fake trigger service). Never imports model code and never runs a model in its own process: it indexes immutable snapshots (90-day window) and requests runs through a trigger service interface.

## The morning Asset-driven chain

Upstream `etl-framework` preparation jobs, `trellis` portfolio optimization runs, and downstream `etl-framework` reporting jobs are designed to link into one Airflow 3 Asset graph (planned DAG factory over built flat v2 manifests and `fi://` Asset URIs):

1. **Upstream feeds and Control-M bridge (planned DAG factory):** While legacy upstream feeds still run on Control-M, downstream `etl-framework` jobs declare a cron schedule in `Meta` and check readiness. If upstream data has not landed, the job saves a lightweight `not_ready` snapshot, writes `phase="done", outcome="not_ready", exit_code=3` to `/dev/termination-log`, and exits with code `3`. `fi_job_contract.classify_pod` maps exit `3` (confirmed by termination status) to `reschedule`; the planned Airflow 3.4 `ExceptionRetryPolicy` applies `RetryAction.RESCHEDULE` every 5 minutes without paging until the planned 5-minute Morning Freshness Watchdog DAG crosses `sla.deadline - warn_before_minutes`.
2. **Upstream ETL preparation (`etl-framework`, built):** Jobs such as `prep_prices` and `prep_holdings` load sources into ADR 0001 Arrow-backed pandas DataFrames, run pure `transform` and `check`, save snapshots, and publish atomically to SQL with a ledger row. Their `manifest.json` declares `produces` Assets (`fi://table/warehouse/prices`, `fi://table/warehouse/holdings`), which Airflow emits as `outlets` when the task exits 0.
3. **Portfolio optimization (`trellis`, built):** The planned morning optimizer DAG triggers on `AssetAll(prices, holdings)` once both Assets arrive, launching the pinned container image digest with explicit business-date arguments. `trellis` validates `Params`, loads datasets in dependency order, saves inputs to the snapshot (`loaded`), runs pure portfolio decisions (in workers when `workers > 1`, or in the parent for `in_turn` and single-worker runs), validates results, writes `decided` to `run.json`, and delivers rendered outputs. Its `manifest.json` declares `fi://trellis/contoso_alpha/morning_orders`, which Airflow emits on task success.
4. **Downstream reporting (`etl-framework`, built):** Reporting jobs consume `fi://trellis/contoso_alpha/morning_orders` and write atomic `FileSink` outputs (Parquet, CSV, JSON, Excel + `.etl-ledger.json`, derived as `fi://file/...`) or idempotent `HttpSink` batches (`Idempotency-Key`, derived as `fi://http/...`).
5. **Run inspection (`trellis-console`, planned):** Reads immutable snapshots and CI release records (`code.image` tag) over FastAPI and `basis-ui` so PMs, QA, and quants review orders, compare tags, and launch isolated `what_if`, `scenario`, or `sandbox` runs without importing model code.

## The data contract

Today `trellis` and `etl-framework` each declare their own `Row` and input types; planned `fi-data` and `fi-datasets` converge them so one `Row` schema and `Dataset` declaration serves four consumers without duplicating SQL or column types:

- **Portfolio optimizers (`trellis`, built):** Load declared `Dataset` graphs into pandas DataFrames (`str`, `float64`, `int64`/`Int64`, `bool`/`boolean`, `datetime64[ms]`, `datetime64[ms, UTC]`, ordered `CategoricalDtype`), write zstd Parquet snapshots via `Root` (`pyarrow.fs`), and export canonical PyArrow tables via `load_arrow`. Convergence onto ADR 0001 Arrow-backed frames is planned in `fi-data`.
- **Batch jobs (`etl-framework`, built):** Load SQL (`Query`), `File`, and `Http` inputs (with `--as-of` sugar over `Interval` built in v0.1.0) into ADR 0001 Arrow-backed pandas DataFrames (numpy `float64` for floats, `pd.ArrowDtype` for all other columns, zero `object` columns). Exact `conform` checks refuse silent rounding, truncation, overflow, and float-to-Decimal coercion. Adopting `fi-data` `Dataset` is planned for v0.2.0.
- **HTTP Data APIs (`fi-api-template`, planned):** Open a shared `fi-data` `Loader` in FastAPI `lifespan`, call `load_arrow`, and stream `application/vnd.apache.arrow.stream` in 65,536-row batches (or JSON on `Accept` negotiation, `Vary: Accept`) while publishing `Row.model_json_schema()` in `openapi.json`, preserving byte-for-byte schema stability even on zero-row responses.
- **Browser UIs (`basis-ui`, built):** Run `vp run client-pull` (`orval`) against an API's `openapi.json` to generate typed hooks, Zod validators, and Arrow IPC clients that load directly into `@basis/parallax`'s WASM grid, pivot, and chart engine.

## Backend cutover without code edits

Multi-provider `Dataset` routing (built in `trellis` v0.4.0 and planned for extraction into `fi-data` so `etl-framework` and APIs share it) decouples logical datasets from physical backends. Consumer code never names a backend; active routing lives in `environments.toml` across four stages:

1. **Stage 1 (Baseline):** `prices = "legacy"` under `[environments.prod.providers]` (or dataset `default_provider`). Consumers read the legacy source with no code edits, and `trellis` records `provider = "legacy"` in `run.json`.
2. **Stage 2 (Shadow reconciliation):** `prices = { primary = "legacy", shadow = "target_v2", tolerance = { clean_price = 1e-4 } }` under `[environments.prod.providers]`. `Loader` runs both providers on identical binds and batches, aligns frames on `dataset.key` via `diff_frames`, writes non-empty diffs to `RUN_ID/shadow/NAME.parquet`, and records a `ShadowReport`. If the shadow provider fails (outage, SQL error, validation failure, or `NotReady`), `Loader` isolates the error in `ShadowReport.error` and still returns `primary`'s frame.
3. **Stage 3 (Canary in QA):** Set `provider = "target_v2"` in `[environments.qa]` while keeping shadow mode in prod. Environment-wide defaults fall through cleanly for datasets that have not yet added `target_v2`; explicit per-dataset overrides fail fast with `LookupError` to catch typos.
4. **Stage 4 (Production cutover):** Flip `prices = "target_v2"` under `[environments.prod.providers]` and retire the legacy provider once reconciled. `trellis` records `provider = "target_v2"` in `run.json` today; batch jobs and APIs gain the same provenance once on `fi-data`.

## Unified execution contract across runtimes

`fi-job-contract` (built, v0.3.0) defines eight exit codes (`0..7`) paired with a JSON `TerminationStatus` written to `JOB_STATUS_PATH` (default `/dev/termination-log`). Soft verdicts (`reschedule`, `retry`, `succeed_warn`) fire only when a matching termination payload confirms the exit code (and `side_effects == "none"` for `unavailable`), preventing raw container crashes from triggering accidental retries. Orchestrator actions below follow the planned Airflow 3 DAG factory blueprint:

- `0` (`ok`): Run completed cleanly; `classify_pod` returns `succeed`. Airflow marks the task succeeded, emits declared `outlets` Assets, and sends no alert.
- `1` (`error`): Unexpected error, config failure, or crashed worker; `classify_pod` returns `fail`. Airflow raises `JobFailed`, applies `RetryAction.FAIL`, and alerts immediately with `run_id` and replay command.
- `2` (`usage`): CLI usage or argument error; `classify_pod` returns `fail`. Airflow fails fast without retry and alerts immediately.
- `3` (`not_ready`): Upstream data not yet available; `classify_pod` returns `reschedule` only if confirmed by termination status (`outcome="not_ready"`), otherwise `fail`. Airflow applies `RetryAction.RESCHEDULE` every 5 minutes without holding a worker slot and stays quiet until the Morning Freshness Watchdog crosses `sla.deadline - warn_before_minutes`.
- `4` (`unavailable`): Transient source or network outage; `classify_pod` returns `retry` only if confirmed by termination status (`outcome="unavailable"`) and `side_effects == "none"`, otherwise `fail` (`partial_publish`). Airflow retries with backoff and stays quiet until retries exhaust.
- `5` (`invalid_data`): Schema validation failure, check rejection, or zero portfolios accepted; `classify_pod` returns `fail`. Airflow fails fast and alerts immediately with failing checks and replay command.
- `6` (`partial_publish`): Partial publish in `etl-framework` (multi-sink failure, `recover_cmd` is `etl resume`) or `trellis` (output render or delivery failure, `recover_cmd` is `trellis publish RUN_ID`); `classify_pod` returns `fail`. Airflow fails fast, never auto-retries, and alerts immediately with the exact recovery command.
- `7` (`partial_rejected`): `trellis` accepted some portfolios and rejected others; `classify_pod` returns `succeed_warn` only if confirmed by termination status (`outcome="partial_rejected"`), otherwise `fail`. Airflow marks the task succeeded so downstream reporting runs on accepted portfolios and emits a warning alert.
- **Pod-level conditions checked before exit codes:** `classify_pod` checks `OOMKilled` (`fail`), `ImagePullBackOff` and `ErrImagePull` (`retry`), container config errors such as `CreateContainerConfigError` (`fail`), `Evicted` without `DisruptionTarget` (ephemeral-storage `fail`), `DisruptionTarget` (`retry` when `retry_safe` is true or termination status proves phase `started` or `loaded` with `side_effects == "none"`, otherwise `fail`), and vanished pods (`retry` only when `retry_safe` is true, otherwise `fail`).

## Production ownership boundaries

Three repositories meet in production, each owning one concern with a machine-verifiable handoff between them:

| Concern | Owner repository | Handoff artifact |
|---|---|---|
| Business logic, typed rows, SQL, `Meta`, Assets, schedule, local checks (`ruff`, `ty`, `pytest`, `lint-imports`, `ContractTests`), Dockerfile (`ENTRYPOINT ["tini", "--", ...]`) | Model or job repository (Built frameworks) | Flat v2 `manifest.json` (`etl manifest` / `trellis manifest`) + pinned image digest (`contoso.azurecr.io/<repo>@sha256:...` <!-- PORT: replace contoso.azurecr.io with internal container registry -->) |
| DAG generation, Asset scheduling (`AssetAll`), `ExceptionRetryPolicy`, pod classification (`classify_pod`), SLA callbacks, 5-minute Morning Freshness Watchdog | Central Airflow 3 DAGs repository (Planned blueprint) | Reads `manifests/*.json` via `fi_job_contract.load_manifest`; isolates malformed manifests per repo so one broken file does not block other repos |
| AKS namespaces, RBAC, ServiceAccounts, `ConfigMap` vs. `ExternalSecret` bindings, pod resource templates (`compute_profile`), network policies | Infrastructure Kustomize repository (Planned boundary) | CI diffs flat top-level `required_env_vars` and `required_secrets` from `manifest.json` (classified fail-closed by `fi_job_contract.env_secrets`) against Kustomize templates |

## The three-for-one snapshot rule

Every `trellis` and `etl-framework` run writes its loaded inputs as immutable zstd Parquet files alongside `run.json` before executing decisions or publishing outputs. Because `Params` never change what is loaded, one snapshot format solves three problems:

1. **Deterministic QA replay (built):** Production snapshots replay offline in QA or CI via `trellis replay` or `etl replay` without relying on broken QA upstream databases, reproducing the exact saved input tables.
2. **Automated regression and scenarios (built `regress`, planned scenarios):** `regress` compares a candidate code version against a saved production run's inputs (`tag` vs. previous `tag`). Planned `trellis-console` scenarios will run holdout input folders with declarative checks and attach evidence beside each release image tag.
3. **What-ifs and incident triage (built):** Quants run parameter sweeps (`trellis sweep`) or single-portfolio what-ifs against saved inputs without hitting live databases, and alerts carry the `run_id` and exact replay or resume command for read-only local diagnosis that never writes to live destinations.

## Observability and alerting separation

Observability separates diagnostic detail from actionable paging:

- **Structured JSON logs (built) and OpenTelemetry traces (planned):** Frameworks emit structured JSON lines to `stderr` carrying `run_id`, counts, and timings (never raw data rows). Adding coarse OTel spans for dashboards is planned.
- **Orchestrator-boundary alerting (planned in prod; formatters built):** Production omits in-job `[alerting]` blocks in favor of task failure callbacks, the Morning Freshness Watchdog DAG, and `fi-job-contract` Slack/Email formatters so pod-level failures (`OOMKilled`, evictions, missed Assets) and job failures route through one channel with noise suppression on dry runs, quiet `NotReady` reschedules, and suppressed intermediate `Unavailable` retries.
