# Project instructions

This repo is the PS-03 Disruption Planner prototype. The full design is in [docs/](docs/README.md).

- To build: follow [docs/11-build-plan.md](docs/11-build-plan.md) milestone by milestone and record progress in [docs/PROGRESS.md](docs/PROGRESS.md).
- **Never commit, amend, push or create branches.** Leave all changes uncommitted; the user commits.
- Never print or copy secrets from `apps/web/.env.local`.
- The UI must match `docs/reference/ui-walkthrough.mp4` exactly (see docs/07-frontend.md).
- Nothing hardcoded. The work is finished only after docs/12-e2e-verification.md passes: every scenario twice through the real UI.
- Package manager: pnpm. Checks: `pnpm typecheck`, `pnpm test`, `pnpm build`.
- Reference sources (read only): `D:\samx\aceraa-core` and `https://github.com/getnao/nao` at commit `8cab258e1eec31a4ffe41aebfa1e56bdc87680cc`.
