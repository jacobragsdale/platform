# Repository map

Every repository in the platform owns one bounded job. Build status distinguishes the five repositories built today from the three repositories planned next. The built Python stack is three packages: `fi-core` underneath, `trellis` and `job-framework` on top. The former `fi-job-contract` package was folded into `fi-core` 0.2.0 and its repository archived.

## Core platform repositories

| Repository | Layer | Status | Version | Single job | Runtime dependencies |
|---|---|---|---|---|---|
| `fi-core` | Foundation | Built | `0.3.0` | Finance-free shared data engine (`fi_core.data`), Python runtime library, `ficore` CLI, and execution contract (`>=3.14`): unified `Row` (Arrow-backed pandas + Pydantic constraints), `Dataset`, `Provider`, `Loader` (budgeted deadlines, `load_arrow`, single retry loop), `ShadowRoute` (`atol`/`rtol`), `Layer`/`Patches`, `Root`, `storage.held`, `ParquetTable` dev store, `environments` (`load_env_file`, `discover_default_location`, `keyvault`, `preflight`), `auth` (opt-in desktop Key Vault + `check-no-desktop`), `params`, `io`, hardened MSSQL/Oracle/HTTP (`truststore`)/File I/O, `Meta` (`schedule_timezone` + `fi://` Assets), `logs`, `diff` (`atol`/`rtol`), `testing`; exit codes `0..7` (`errors.ExitCode`), termination log (`status`), `manifest.json` schema 3 (`manifest`), fail-closed secret classification (`environments`), secure MSSQL connection strings. | `pydantic`, `pandas`, `pyarrow`, `httpx`, `truststore`, `python-dotenv`; extras: `[mssql]`, `[oracle]`, `[excel]`, `[testing]`, `[entra]`, `[desktop]`, `[all]` |
| `fi-datasets` | Foundation | Planned | `0.1.0` | Firm dataset catalog in its own repo: canonical domain `Row`s, multi-provider `Dataset`s, synthetic starter fixtures, `environments.toml`, `build-catalog` CLI (`catalog.json`). | `fi-core` (bare, no DB drivers) |
| `trellis` | Execution | Built | `0.7.0` | Portfolio optimization framework (`>=3.14`): four execution modes, dependency-graph loading, multi-provider routing (`atol`/`rtol`), canonical Arrow snapshots (`extra="ignore"`), replay, sweeps, dry-run-by-default CLI (`--publish`), blotter provenance verification, `trellis manifest`, `ContractTests`. Built on and re-exporting `fi_core`. | `fi-core[all]` |
| `job-framework` *(renamed from `etl-framework`)* | Execution | Built | `0.4.0` | Batch jobs framework (`>=3.14`): Arrow-backed pandas frames, typed outputs, `--as-of` sugar over `Interval`, dry-run-by-default CLI (`--publish`), transactional SQL publish + ledger, `ParquetTable` dev store, atomic `FileSink` with target+ledger locks (`fi://file/...`), idempotent `HttpSink` (`fi://http/...`), checks, snapshots (`extra="ignore"`), `replay`/`resume`/`regress`, Slack alert formatting, `job manifest`, `ContractTests`. Built on `fi_core`. | `fi-core[all]` |
| `basis-ui` | Experience | Built | `0.1.0` | Desktop React UI kit (`@basis/ui`, `@basis/parallax`, `@basis/create`), Vite+ strict toolchain, million-row WASM grid/pivot/charts, fixture mode, `orval` client generation. Consumes the HTTP/Arrow API contract (`basis/docs/contract.md`, planned to move to `basis-ui/docs/api-contract.md`). | None in Python stack (HTTP/Arrow contract at runtime) |
| `fi-api-template` | Experience | Planned | `template` | Copyable two-route FastAPI + `fi-core` (`fi_core.data`) starter implementing the HTTP/Arrow API contract `basis-ui` consumes: strict parsing, RFC 9457 Problem Details, Arrow IPC + JSON negotiation, per-request DB transaction, optional `Idempotency-Key`, `openapi.json` sync. | `fi-core[mssql,oracle]`, `fastapi`, `uvicorn` (template, not a shared library) |
| `trellis-console` | Experience | Planned | `0.1.0` | FastAPI + `basis-ui` console over `trellis` runs, snapshots, what-ifs (`what_if`), sweeps, and scenarios (`scenarios/` pytest plugin + release-record writer + fake trigger + 90-day synthetic demo). Never imports model code. | `trellis` snapshot/CLI contract, `basis-ui` |
| `platform` | Docs hub | Built | `0.1.0` | Sanitized technical architecture docs, repo map, porting checklist, and interactive visual guide (`docs/visual/index.html`). | None (docs only) |

## Dependency and isolation rules

- **`trellis` and `job-framework` never depend on each other.** Both depend only on `fi-core`.
- **Neither framework ever imports `fi-datasets`.** User model, job, and API repositories optionally depend on `fi-datasets`; local definitions and fixture tests continue working with zero firm catalog dependency.
- **`fi-core` and `fi-datasets` stay in two repositories.** Engine stability and weekly catalog changes evolve at separate release cadences and permission levels.
- **`fi-api-template` stays a copyable template until API #2.** Shared API middleware becomes a library only after a second production API proves what actually repeats.
- **`trellis-console` never imports model code.** It reads immutable snapshots and CI release records, and triggers runs through an external trigger service interface.
- **No orchestrator or Kubernetes SDKs in core frameworks.** Only the planned central Airflow 3 DAGs repository imports Airflow; only the infrastructure Kustomize repository holds cluster manifests and ExternalSecrets.

## Rollout sequence

Packages move through three stages so core contracts stabilize before data-layer extraction and production hard forks.

1. **Stage 1 (Built core stack):** `fi-core` v0.3.0 (with `fi_core.data`, `ficore` auth/doctor CLI, and the execution contract), `trellis` v0.7.0, `job-framework` v0.4.0, and `basis-ui` are built and verified.
2. **Stage 2 (Planned catalog and experience):** Build `fi-datasets` v0.1.0 starter catalog, `fi-api-template`, `trellis-console`, and the Airflow 3 DAG factory.
3. **Stage 3 (Production hard forks in dependency order):** Clone and publish `platform` -> `fi-core` -> `fi-datasets` -> `trellis` -> `job-framework` -> `fi-api-template` -> `trellis-console`, resolving `PORT:` markers in each private internal copy.
