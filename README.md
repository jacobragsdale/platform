# Platform

Technical architecture, repository map, and visual guide for the quantitative and data engineering platform.

Open [docs/visual/index.html](docs/visual/index.html) directly from disk (no build, no server) for the interactive visual walkthrough of how the repositories fit together.

## Stack overview

The platform is organized into three layers. Every repository owns one bounded job, enforces its own boundaries with deterministic checks, and distinguishes clearly between components built today and components planned next.

- **Foundation:** `fi-job-contract` (built, v0.3.0, stdlib-only), `fi-data` (planned generic data engine), and `fi-datasets` (planned firm catalog and `environments.toml`).
- **Execution:** `trellis` (built, v0.4.0, portfolio optimization framework), `etl-framework` (built, v0.1.0, batch ETL jobs framework), plus the planned central Airflow 3 DAG factory and Kustomize deployment boundary.
- **Experience:** `basis-ui` (built, `@basis/ui` and `@basis/parallax`), `fi-api-template` (planned two-route FastAPI + Arrow IPC starter), and `trellis-console` (planned UI and scenarios plugin over `trellis` snapshots).

## Companion visual docs

Each built framework repository keeps its own self-contained visual design page checked directly against its source code:

- `fi-job-contract`: `docs/visual/index.html` in the `fi-job-contract` repository
- `trellis`: `docs/visual/index.html` in the `trellis` repository
- `etl-framework`: `docs/visual/index.html` in the `etl-framework` repository

## Documents

- [docs/visual/index.html](docs/visual/index.html): interactive visual architecture guide ("The platform in pictures").
- [docs/architecture.md](docs/architecture.md): three-layer architecture, morning Asset-driven chain, multi-provider cutover, execution contract, snapshot rule, and production ownership boundaries.
- [docs/repos.md](docs/repos.md): repository catalog, build status, runtime dependency graph, and module isolation rules.
- [docs/porting.md](docs/porting.md): checklist for cloning public repositories into private internal repositories and resolving `PORT:` markers.
