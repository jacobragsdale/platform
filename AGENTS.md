# Agent guide

`platform` is the technical documentation hub describing how the platform repositories fit together.

## Rules to keep

- **Public-repo hygiene:** Use `contoso` placeholders for organizations, registries, hosts, namespaces, and sample portfolios. Never commit internal org names, people's names, product names, roadmap dates, cost figures, or secrets.
- **Built vs. planned clarity:** Every component described in `docs/` and `docs/visual/` must state clearly whether it is built today or planned. Never present a planned repository (`fi-data`, `fi-datasets`, `fi-api-template`, `trellis-console`) as already shipped.
- **Mark internal substitution points with `PORT:`:** Any value that changes when cloning into a private repository gets a `PORT:` marker and a corresponding step in `docs/porting.md`.
- **Keep `docs/visual/` facts in sync:** Every row in `docs/visual/facts.js` must carry a valid basis (`src`, `ran`, `given`, or `made_up`) and pass `check_facts.py` and `probe.py`.
