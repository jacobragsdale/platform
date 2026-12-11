# Platform

Technical architecture, repository map, and visual guide for the quantitative and data engineering platform.

Open [docs/visual/index.html](docs/visual/index.html) directly from disk (no build, no server) for the interactive visual walkthrough of how the repositories fit together.

## Stack overview

The platform is organized into three layers. Every repository owns one bounded job, enforces its own boundaries with deterministic checks, and distinguishes clearly between components built today and components planned next.

- **Foundation:** `fi-core` (built, v0.3.0, shared data engine `fi_core.data`, runtime utilities, opt-in desktop Key Vault auth `ficore`, and the execution contract: exit codes, termination log, `manifest.json`) and `fi-datasets` (planned firm catalog and `environments.toml`). The former `fi-job-contract` package was folded into `fi-core` 0.2.0 and retired.
- **Execution:** `trellis` (built, v0.7.0, portfolio optimization framework on `fi-core`), `job-framework` (built, v0.4.0, batch jobs framework on `fi-core`, renamed from `etl-framework`), plus the planned central Airflow 3 DAG factory and Kustomize deployment boundary.
- **Experience:** `basis-ui` (built, `@basis/ui` and `@basis/parallax`), `fi-api-template` (planned two-route FastAPI + Arrow IPC starter), and `trellis-console` (planned UI and scenarios plugin over `trellis` snapshots).

## Companion visual docs

Each built framework repository keeps its own self-contained visual design page checked directly against its source code:

- `trellis`: `docs/visual/index.html` in the `trellis` repository
- `job-framework`: `job docs` (`src/job_framework/docs/`) in the `job-framework` repository

## Documents

- [docs/visual/index.html](docs/visual/index.html): interactive visual architecture guide ("The platform in pictures").
- [docs/architecture.md](docs/architecture.md): three-layer architecture, morning Asset-driven chain, multi-provider cutover, execution contract, snapshot rule, and production ownership boundaries.
- [docs/fi-core-plan.md](docs/fi-core-plan.md): design and implementation plan for `fi-core` (housing `fi_core.data` and shared runtime/I/O utilities).
- [docs/repos.md](docs/repos.md): repository catalog, build status, runtime dependency graph, and module isolation rules.
- [docs/porting.md](docs/porting.md): checklist for cloning public repositories into private internal repositories and resolving `PORT:` markers.
