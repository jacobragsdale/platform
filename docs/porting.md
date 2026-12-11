# Porting to a private internal environment

Platform repositories are built in public GitHub repositories using `contoso` placeholders and cloned once into private internal repositories in dependency order (hard-fork workflow). Work-specific addresses, registries, and internal package indexes are filled in only inside the private copy by resolving every `PORT:` marker.

## Standard porting checklist

1. Clone the public repository into the private internal host in dependency order (`fi-core`, `fi-datasets`, `trellis`, `job-framework`, `basis-ui`, `fi-api-template`, `trellis-console`).
2. Search for every `PORT:` marker (`grep -rn "PORT:" .`) and replace placeholders with internal values.
3. Configure corporate proxy, certificates, and desktop auth on Windows/WSL workstations:
   - `git config --global http.sslBackend schannel` (Windows)
   - `UV_SYSTEM_CERTS=1` (Windows and WSL)
   - `NODE_EXTRA_CA_CERTS` (Node/Vite+)
   - Keep `.env` files secret-free (`FI_ENVIRONMENT` / optional `FI_ENVIRONMENTS` only) and run `ficore auth login` (with `fi-core[desktop]` in dev) for lazy in-memory Key Vault lookup; keep `ficore auth check-no-desktop` in production Dockerfiles.
4. Run the repository's full local verification suite (`ruff`, `ty`, `lint-imports`, `pytest`, or `vp run verify`) before tagging the first internal release.

## `PORT:` markers in this repository

- `PORT:` Replace `contoso.azurecr.io` references in `docs/architecture.md` and `docs/visual/facts.js` with the internal container registry hostname.
- `PORT:` Add the internal repository URLs, internal PyPI / npm index URLs, and private team ownership table in the private copy only.
- `PORT:` Add internal schedule milestones and business roadmap timelines only in the private copy, never in the public repository.
