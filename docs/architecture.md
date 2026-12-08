# Platform architecture

This document explains how the repositories of the engineering platform fit together across three layers: Foundation, Execution, and Experience. Each component states whether it is built today or planned next.

## Guiding principles

- **Nothing goes into a shared package until a real repository misses it.** Simplicity and clarity outrank completeness.
- **Zero domain leakage into core engines.** `fi-job-contract`, `trellis`, `etl-framework`, planned `fi-data`, and planned `trellis-console` contain no firm-specific finance or dataset definitions. Domain schemas and queries live only in the optional `fi-datasets` catalog.
- **Pure computation separated from I/O.** Model code and ETL transform code never open database sockets, read environment variables, or write files. Import contracts (`lint-imports`) and `ContractTests` enforce this boundary.
- **Built vs. planned separation.** `fi-job-contract` (v0.3.0), `trellis` (v0.4.0), `etl-framework` (v0.1.0), and `basis-ui` are built. `fi-data`, `fi-datasets`, `fi-api-template`, and `trellis-console` are planned and marked explicitly throughout.

## Three compounding layers

### 1. Foundation

- **`fi-job-contract` (Built, v0.3.0):** Stdlib-only (`requires-python = ">=3.12"`, zero runtime dependencies) execution contract shared by `etl-framework`, `trellis`, and orchestrator adapters. Owns unified exit codes `0..7`, phase-written termination status (`/dev/termination-log`), pure pod classification (`classify_pod`), flat v2 manifest schema (`schema_version = "2"`), US bond business calendar (`BusinessCalendar`), `environments.toml` reader, fail-closed secret classification (`is_secret_var`), secure MSSQL connection builder (`Encrypt=yes`, `TrustServerCertificate=no`), and Slack/Email alert formatters. Enforces a two-layer import boundary: the wire layer never imports the orchestrator-helper layer.
- **`fi-data` (Planned):** Finance-free data engine extracted from `trellis.data` + `trellis.sources` and merged with `etl-framework`'s Arrow SQL readers and ADR 0001 metadata annotations (`Precision`, `MaxLength`, `Zone`). Owns `Row`, `Dataset`, `Provider`, `Loader`, `ShadowRoute`, `ShadowReport`, `Sources` (Oracle, MSSQL, file, HTTP, pluggable `package.module:ClassName` adapters), `Layer`/`Patches`, `Root` (`pyarrow.fs`), canonical Arrow schemas, and opt-in `Cache` (`cache="none"` default, `cache="eod"` or TTL only when declared and configured). `trellis` will re-export `fi-data` names so existing model imports stay intact.
- **`fi-datasets` (Planned):** Firm dataset catalog kept in its own repository separate from `fi-data` so weekly catalog PRs do not couple to engine releases. Holds canonical domain `Row` definitions with field docstrings, multi-provider `Dataset` declarations, synthetic fixtures, `environments.toml`, and a `build-catalog` CLI emitting `catalog.json`. Optional for both `trellis` and `etl-framework`: neither framework ever imports `fi-datasets`.

### 2. Execution

- **`trellis` (Built, v0.4.0):** Portfolio optimization framework (`requires-python = ">=3.14"`). Owns the run loop across four execution modes (`in parallel`, `in turn`, `together`, `in groups`), dependency-graph dataset loading, multi-provider routing and shadow reconciliation (`ShadowRoute` / `ShadowReport`), canonical PyArrow export (`arrow_schema`, `load_arrow`), immutable snapshots, replay, parameter sweeps, rendered and delivered outputs (`trellis publish`), `trellis manifest`, and `ContractTests`. Depends on `fi-job-contract` today and will depend on `fi-data` once extracted.
- **`etl-framework` (Built, v0.1.0):** Batch ETL jobs framework (`requires-python = ">=3.14"`). Owns typed `Row` schemas over ADR 0001 Arrow-backed pandas frames (numpy `float64` for floats, `pd.ArrowDtype` for all other columns, zero `object` columns), strict `Params`, `Inputs` (`Query`, `File`, `Http`), pure `transform` and optional `check`, snapshots, transactional SQL publish with ledger in the same transaction (`Append`, `Upsert`, `ReplaceWhere`, `ReplaceAll`), atomic `FileSink` with sidecar `.etl-ledger.json`, idempotent `HttpSink` (`Idempotency-Key`), `replay`/`resume`/`regress`, `AlertRouter` (Slack/Email with noise suppression), `etl manifest`, and `ContractTests`. Depends on `fi-job-contract` today and will adopt `fi-data` (`Dataset` + `--as-of` sugar over `Interval`) in v0.2.0.
- **Orchestration and deployment boundary (Ops):** All Airflow-specific code stays quarantined in one central Airflow 3.4+ DAG factory (~200 lines) that reads flat v2 `manifest.json` files via `fi_job_contract.load_manifest`. All Kubernetes manifests, ConfigMaps, ExternalSecrets, namespaces, RBAC, and pod templates stay in the infrastructure team's Kustomize repository. Neither `fi-job-contract`, `trellis`, nor `etl-framework` imports Airflow or Kubernetes SDKs.

### 3. Experience

- **`basis-ui` (Built):** Desktop React UI kit (`@basis/ui`, `@basis/parallax`, `@basis/create`) built on Vite+ with a million-row WASM grid/pivot/chart engine, fixture mode (`vp dev`), generated typed API clients (`vp run client-pull` via `orval`), and the canonical HTTP/Arrow API contract (`docs/api-contract.md`).
- **`fi-api-template` (Planned):** Copyable two-route FastAPI + `fi-data` starter template (~500–700 lines) implementing `basis-ui`'s API contract: strict request parsing (rejecting unknown keys, duplicate JSON keys, NaN/Inf, naive datetimes), RFC 9457 `application/problem+json` errors, content-negotiated Arrow IPC (`application/vnd.apache.arrow.stream`, 65,536-row batches) vs. JSON (`Vary: Accept`), per-request DB transactions, optional `Idempotency-Key`, and a pytest check keeping `openapi.json` synchronized with `app.openapi()`. Kept as a template until a second production API proves what repeats.
- **`trellis-console` (Planned):** FastAPI + `basis-ui` application over `trellis` runs, snapshots, what-ifs, sweeps, and scenarios (`scenarios/` pytest plugin + release-record writer + fake trigger service). Never imports model code and never runs a model in its own process: it indexes immutable snapshots (90-day window) and requests runs through a trigger service interface.

## The morning Asset-driven chain

Upstream `etl-framework` preparation jobs, `trellis` portfolio optimization runs, and downstream `etl-framework` reporting jobs link into one Airflow 3 Asset graph:

1. **Upstream feeds and Control-M bridge:** While legacy upstream feeds still run on Control-M, downstream `etl-framework` jobs declare a cron schedule and check readiness. If upstream data has not landed, the job saves a lightweight `not_ready` snapshot, writes `phase="done", outcome="not_ready", exit_code=3` to `/dev/termination-log`, and exits with code `3`. `fi_job_contract.classify_pod` maps exit `3` (confirmed by termination status) to `reschedule`; Airflow 3.4's `ExceptionRetryPolicy` applies `RetryAction.RESCHEDULE` every 5 minutes without paging until the Morning Freshness Watchdog crosses `sla.deadline - warn_before_minutes`.
2. **Upstream ETL preparation (`etl-framework`):** Jobs such as `prep_prices` and `prep_holdings` load sources into ADR 0001 Arrow-backed pandas DataFrames, run pure `transform` and `check`, save snapshots, publish atomically to SQL with a ledger row, and emit Airflow 3 Assets (`etl://warehouse/prices`, `etl://warehouse/holdings`).
3. **Portfolio optimization (`trellis`):** The morning optimizer DAG triggers on `AssetAll(prices, holdings)` as soon as both Assets arrive instead of waiting for a fixed clock guess. `trellis` validates `Params`, loads datasets in dependency order, saves inputs to the snapshot, runs pure portfolio decisions in workers (or parent in `together` mode), validates results, writes `decided` to `run.json`, delivers orders, and emits `trellis://sma/morning_orders`.
4. **Downstream reporting (`etl-framework`):** Reporting jobs consume `trellis://sma/morning_orders` and write atomic `FileSink` outputs (Parquet, CSV, JSON, Excel + `.etl-ledger.json`) or idempotent `HttpSink` batches (`Idempotency-Key`).
5. **Run inspection (`trellis-console`, planned):** Reads immutable snapshots and CI release records (`code.image` tag) over FastAPI and `basis-ui` so PMs, QA, and quants review orders, compare tags, and launch isolated `what-if` or `sandbox` runs without ever touching model code or mistaking non-real runs for production runs.

## One data contract, four consumers

A single `Row` schema and `Dataset` declaration feeds four distinct consumers without duplicating column types or SQL queries:

- **Python engines (`trellis` and `etl-framework`):** Load `pandas.DataFrame` where float columns are numpy `float64`, every other column is Arrow-backed (`pd.ArrowDtype`), and no column is `object`. Exact boundary checks (`conform` / column validation) refuse silent rounding, truncation, overflow, and float-to-Decimal coercion.
- **Snapshots on disk:** Write zstd-compressed Parquet files atomically through `Root` (`pyarrow.fs`), preserving row schemas and dropped/shadow diagnostics alongside `run.json`.
- **HTTP Data APIs (`fi-api-template`, planned):** Call `load_arrow` and stream `application/vnd.apache.arrow.stream` in 65,536-row batches (or JSON on `Accept` negotiation) while publishing `Row.model_json_schema()` in `openapi.json`, preserving byte-for-byte schema stability even on zero-row responses.
- **Browser UIs (`basis-ui`):** Run `vp run client-pull` (`orval`) against `openapi.json` to generate typed hooks, Zod validators, and Arrow IPC clients that load directly into `@basis/parallax`'s WASM grid and pivot engine.

## Backend cutover without code edits

Multi-provider `Dataset` routing (already implemented in `trellis` v0.4.0 and planned for extraction into `fi-data`) decouples logical datasets from physical backends. Consumer code never names a backend; active routing lives in `environments.toml` across four mechanical stages:

1. **Stage 1 (Baseline):** `prices = "legacy"` (or dataset `default_provider`). Consumers read the legacy source with zero routing changes.
2. **Stage 2 (Shadow reconciliation):** `prices = { primary = "legacy", shadow = "target_v2", tolerance = { clean_price = 1e-4 } }`. `Loader` runs both providers on identical binds and batches, aligns frames on `dataset.key` via `diff_frames`, writes non-empty diffs to `RUN_ID/shadow/NAME.parquet`, and records a `ShadowReport`. If the shadow provider fails (outage, SQL error, validation failure, or `NotReady`), `Loader` isolates the error in `ShadowReport.error` and returns `primary`'s frame so production never breaks.
3. **Stage 3 (Canary in QA):** Set `provider = "target_v2"` in `[environments.qa]` while keeping shadow mode in prod. Environment-wide defaults fall through cleanly for datasets that have not yet added `target_v2`; explicit per-dataset overrides fail fast with `LookupError` to catch typos.
4. **Stage 4 (Production cutover):** Flip `prices = "target_v2"` in `[environments.prod]` and retire the legacy provider once reconciled. Consumer code in models, jobs, and APIs does not change in any stage.

## Unified execution contract across runtimes

`fi-job-contract` defines eight exit codes (`0..7`) paired with a JSON `TerminationStatus` written to `JOB_STATUS_PATH` (default `/dev/termination-log`). Soft orchestrator actions (`reschedule`, `retry`, `succeed_warn`) fire only when a matching termination payload confirms the exit code, preventing raw container crashes from triggering accidental retries:

- `0` (`ok`): Run completed cleanly; mark task succeeded.
- `1` (`error`): Unexpected error, config failure, or crashed worker; fail fast and alert immediately.
- `2` (`usage`): CLI usage or argument error; fail fast and alert immediately.
- `3` (`not_ready`): Upstream data not yet available; `classify_pod` returns `reschedule` (only if confirmed by termination status). Airflow reschedules quietly every 5 minutes without paging.
- `4` (`unavailable`): Transient source or network outage; `classify_pod` returns `retry` (only if confirmed). Airflow retries with backoff and stays quiet until retries exhaust.
- `5` (`invalid_data`): Schema validation failure, `CheckFailed`, or zero portfolios accepted; fail fast and alert immediately.
- `6` (`partial_publish`): Multi-sink publish failed mid-way in `etl-framework`; fail fast, alert immediately with `recover_cmd` (`etl resume`), and never auto-retry.
- `7` (`partial_rejected`): `trellis` accepted some portfolios and rejected others; `classify_pod` returns `succeed_warn` (only if confirmed), succeeding the DAG while emitting a warning alert.
- **Pod-level conditions checked before exit codes:** `classify_pod` inspects `OOMKilled` (fail fast), `ImagePullBackOff` (fail fast), `Evicted` without `DisruptionTarget` (ephemeral-storage fail fast), `DisruptionTarget` (retry only if `retry_safe` is true), and vanished pods (retry only if `retry_safe` is true).

## Production ownership boundaries

Three repositories meet in production, each owning one concern with a machine-verifiable handoff between them:

| Concern | Owner repository | Handoff artifact |
|---|---|---|
| Business logic, typed rows, SQL, `Meta`, Assets, schedule, local checks (`ruff`, `ty`, `pytest`, `lint-imports`, `ContractTests`), Dockerfile (`ENTRYPOINT ["tini", "--", ...]`) | Model or job repository | Flat v2 `manifest.json` (`etl manifest` / `trellis manifest`) + immutable image digest (`contoso.azurecr.io/<repo>@sha256:...`) |
| DAG generation, Asset scheduling (`AssetAll`), `ExceptionRetryPolicy`, pod classification (`classify_pod`), SLA callbacks, 5-minute Morning Freshness Watchdog | Central Airflow 3 DAGs repository | Reads `manifests/*.json` via `fi_job_contract.load_manifest`; isolates malformed manifests per repo |
| AKS namespaces, RBAC, ServiceAccounts, `ConfigMap` vs. `ExternalSecret` bindings, pod resource templates (`compute_profile`), network policies | Infrastructure Kustomize repository | CI diffs `kubernetes.required_env_vars` and `kubernetes.required_secrets` from `manifest.json` (classified fail-closed by `fi_job_contract.env_secrets`) against Kustomize templates |

## The three-for-one snapshot rule

Every `trellis` and `etl-framework` run writes its loaded inputs as immutable zstd Parquet files alongside `run.json` before executing decisions or publishing outputs. Because `Params` never change what is loaded, one snapshot format solves three problems:

1. **Deterministic QA replay:** Production snapshots replay offline in QA or CI without relying on flaky or broken QA upstream databases (`trellis replay` / `etl replay`).
2. **Automated regression and scenarios:** `regress` compares a candidate code version against a saved production run's inputs (`tag` vs. previous `tag`), and planned `trellis-console` scenarios run holdout input situations with declarative checks as release evidence.
3. **What-ifs and incident triage:** Quants run parameter sweeps (`trellis sweep`) or single-portfolio what-ifs against saved inputs without hitting live databases, and every alert carries the `run_id` and exact replay or resume command for read-only failure diagnosis.

## Observability and alerting separation

Observability separates diagnostic detail from actionable paging:

- **Structured JSON logs and OpenTelemetry traces:** Frameworks emit structured JSON lines to `stderr` carrying `run_id`, counts, and timings (never raw data rows) alongside coarse OTel spans for dashboards and performance diagnostics.
- **Orchestrator-boundary alerting:** Production omits in-job `[alerting]` blocks in favor of task failure callbacks, the Morning Freshness Watchdog DAG, and `fi-job-contract` Slack/Email formatters so pod-level failures (`OOMKilled`, evictions, missed Assets) and job failures route through one channel with noise suppression on dry runs, quiet `NotReady` reschedules, and suppressed intermediate `Unavailable` retries.
