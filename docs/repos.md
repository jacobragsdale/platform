# Repository map

Every repository in the platform owns one bounded job. Build status distinguishes the five repositories built today from the four repositories planned next.

## Core platform repositories

| Repository | Layer | Status | Version | Single job | Runtime dependencies |
|---|---|---|---|---|---|
| `fi-job-contract` | Foundation | Built | `0.3.0` | Stdlib-only execution contract (`>=3.12`): exit codes `0..7`, termination status, `classify_pod`, flat v2 manifest, `fi://` Asset URIs, US bond calendar, `environments.toml` reader, fail-closed secret classification, secure MSSQL connection builder, alert formatters. | None (stdlib only) |
| `fi-data` | Foundation | Planned | `0.1.0` | Finance-free data engine extracted from `trellis` + `etl-framework` readers: `Row`, `Dataset`, `Provider`, `Loader`, `ShadowRoute`, `ShadowReport`, `Sources`, `Layer`/`Patches`, `Root`, Arrow schemas, opt-in `Cache`. | `fi-job-contract`, `pydantic`, `pandas`, `pyarrow`, `mssql-python`, `oracledb`, `httpx` |
| `fi-datasets` | Foundation | Planned | `0.1.0` | Firm dataset catalog in its own repo: canonical domain `Row`s, multi-provider `Dataset`s, synthetic starter fixtures, `environments.toml`, `build-catalog` CLI (`catalog.json`). | `fi-data` |
| `trellis` | Execution | Built | `0.4.0` | Portfolio optimization framework (`>=3.14`): four execution modes, dependency-graph loading, multi-provider routing, snapshots, replay, sweeps, outputs, `trellis manifest`, `ContractTests`. Re-exports `fi-data` names once extracted. | `fi-job-contract` (plus `fi-data` once extracted) |
| `etl-framework` | Execution | Built | `0.1.0` | Batch ETL jobs framework (`>=3.14`): ADR 0001 Arrow-backed pandas frames, typed outputs, `--as-of` sugar over `Interval`, transactional SQL publish + ledger, `FileSink`/`HttpSink`, checks, snapshots, `replay`/`resume`/`regress`, alerts, `etl manifest`, `ContractTests`. | `fi-job-contract` (plus `fi-data` in v0.2.0) |
| `basis-ui` | Experience | Built | `0.1.0` | Desktop React UI kit (`@basis/ui`, `@basis/parallax`, `@basis/create`), Vite+ strict toolchain, million-row WASM grid/pivot/charts, fixture mode, `orval` client generation. Consumes the HTTP/Arrow API contract (`basis/docs/contract.md`, planned to move to `basis-ui/docs/api-contract.md`). | None in Python stack (HTTP/Arrow contract at runtime) |
| `fi-api-template` | Experience | Planned | `template` | Copyable two-route FastAPI + `fi-data` starter implementing the HTTP/Arrow API contract `basis-ui` consumes: strict parsing, RFC 9457 Problem Details, Arrow IPC + JSON negotiation, per-request DB transaction, optional `Idempotency-Key`, `openapi.json` sync. | `fi-data`, `fastapi`, `uvicorn` (template, not a shared library) |
| `trellis-console` | Experience | Planned | `0.1.0` | FastAPI + `basis-ui` console over `trellis` runs, snapshots, what-ifs (`what_if`), sweeps, and scenarios (`scenarios/` pytest plugin + release-record writer + fake trigger + 90-day synthetic demo). Never imports model code. | `trellis` snapshot/CLI contract, `basis-ui` |
| `platform` | Docs hub | Built | `0.1.0` | Sanitized technical architecture docs, repo map, porting checklist, and interactive visual guide (`docs/visual/index.html`). | None (docs only) |

## Dependency and isolation rules

- **`trellis` and `etl-framework` never depend on each other.** Both depend on `fi-job-contract` (and will both depend on `fi-data` once extracted).
- **Neither framework ever imports `fi-datasets`.** User model, job, and API repositories optionally depend on `fi-datasets`; local definitions and fixture tests continue working with zero firm catalog dependency.
- **`fi-data` and `fi-datasets` stay in two repositories.** Engine stability and weekly catalog changes evolve at separate release cadences and permission levels.
- **`fi-api-template` stays a copyable template until API #2.** Shared API middleware becomes a library only after a second production API proves what actually repeats.
- **`trellis-console` never imports model code.** It reads immutable snapshots and CI release records, and triggers runs through an external trigger service interface.
- **No orchestrator or Kubernetes SDKs in core frameworks.** Only the planned central Airflow 3 DAGs repository imports Airflow; only the infrastructure Kustomize repository holds cluster manifests and ExternalSecrets.

## Rollout sequence

Packages move through three stages so core contracts stabilize before data-layer extraction and production hard forks.

1. **Stage 1 (Built core):** Publish `fi-job-contract` v0.3.0 to the internal index, refresh `trellis` v0.4.0 onto it, and run `basis-ui` work-environment verification spikes. Preview `etl-framework` v0.1.0 for Airflow 3 and Kustomize co-design while holding its production hard fork until `fi-data` is wired in.
2. **Stage 2 (Planned extraction and experience):** Extract `fi-data` v0.1.0 and build `fi-datasets` v0.1.0 starter catalog; migrate `trellis` (with re-export shims) and `etl-framework` v0.2.0 onto `fi-data`; build `fi-api-template` and `trellis-console`.
3. **Stage 3 (Production hard forks in dependency order):** Clone and publish `platform` -> `fi-data` -> `fi-datasets` -> `trellis` refresh -> `etl-framework` v0.2.0 -> `fi-api-template` -> `trellis-console`, resolving `PORT:` markers in each private internal copy.
