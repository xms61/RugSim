# Bootstrap the repository from the template

## Purpose
Turn the template into this project's repository: the stack chosen and set up, `npm run verify` running the stack's checks locally and in CI, the docs describing this project instead of placeholders, and Claude Code's settings decided for this team. Done when `npm run check:docs` reports no template placeholders and CI is green.

## Context
- [AGENTS.md](../../../AGENTS.md): the commands table and boundaries to fill in.
- [AGENT_TOOLS.md](../../AGENT_TOOLS.md): what each Claude Code file does, the settings it ships with, and managed settings for a team.
- [ARCHITECTURE.md](../../../ARCHITECTURE.md), [CODE_STYLE.md](../../CODE_STYLE.md), [TESTING.md](../../TESTING.md), [SECURITY.md](../../SECURITY.md): the docs with `TODO(template)` placeholders.
- `npm run check:docs` lists every placeholder left, by file and line.

## Plan
1. Grill the owner with the [grill-with-docs skill](../../../.claude/skills/grill-with-docs/SKILL.md), covering: what the project does and for whom, in the domain's own words; the stack and runtime; where it will run; the license; how many people will work on it; whether auto mode is allowed at all (if not, `"disableAutoMode": "disable"` under `permissions` in `.claude/settings.json`); and, on a team, who delivers managed settings ([AGENT_TOOLS.md](../../AGENT_TOOLS.md#managed-settings)). Decisions go in this plan's Decision log as they settle, and the first domain terms in `docs/GLOSSARY.md`. Claude Code is the only agent, and no model runs in CI ([SECURITY.md](../../SECURITY.md#no-ai-in-ci)); those are settled.
2. `LICENSE` holds the template's Apache 2.0 license. Keep it if the project uses Apache 2.0 too. Otherwise put the project's license in `LICENSE` and keep the Apache 2.0 text beside it, for example as `LICENSES/Apache-2.0.txt`, because Apache 2.0 asks that copies of the template's files come with it. With no license of its own, the project's code stays all rights reserved. If more than one person will work on it, add `.github/CODEOWNERS` and require code-owner review ([SECURITY.md](../../SECURITY.md#no-ai-in-ci)).
3. Set up the stack: dependencies, formatter, linter, typecheck and test runner, with one passing test. Fill in the AGENTS.md commands table, add the checks to the `verify` script, and add `cache: npm` to both setup-node steps in CI once there are dependencies. Port the npm-specific guardrails to the stack's package manager: its install and update commands in the ask rules (Bash and PowerShell), its lockfile in the guard hook and in the tracked-files size exemption, its registry in the sandbox's `allowedDomains`, a Dependabot entry with a cooldown, and its release-age setting (pnpm `minimumReleaseAge`, uv `exclude-newer`). If the checks need a local server, Docker or a browser, give the sandbox what they need ([AGENT_TOOLS.md](../../AGENT_TOOLS.md#settings)). Each new GitHub action goes on the allowlist in the tracked-files check. Trim the `verify-other-os` job in CI to the systems the team works on; for a private repository on GitHub Free, where Windows and macOS minutes count extra against the free allowance, consider dropping it.
4. Fill in README.md, ARCHITECTURE.md and the Stack sections of CODE_STYLE.md and TESTING.md. Once there are two layers, enforce the dependency direction with a lint rule or a structural test.
5. Once the app has a user-facing feature, write and prove its verification skill with the [create-verification-skill skill](../../../.claude/skills/create-verification-skill/SKILL.md). A library skips this step. If the app has no feature yet, add a tech-debt row instead, so the skill is written with the first feature.
6. Replace the remaining placeholders, then delete `.github/README.md`, the template's introduction, which GitHub shows in place of the project's README, and the line in README.md that points to it.

## Progress
- [x] 2026-12-01 Owner grilled, decisions logged, first glossary terms written
- [x] 2026-12-01 License added (the template's Apache 2.0, kept); no CODEOWNERS, as the owner works alone
- [x] 2026-12-01 Stack set up; `verify` runs lint, typecheck and tests (combat simulator plan, milestone 1)
- [ ] README.md, ARCHITECTURE.md, CODE_STYLE.md and TESTING.md filled in
- [ ] Verification skill written and proven on one feature, skipped for a library, or deferred with a tech-debt row until the first user-facing feature
- [ ] No template placeholders left; `.github/README.md` deleted

## Decision log
- 2026-12-01: The project is RugSim, a fight simulator and theorycrafting web app for players of The Bazaar ([combat simulator plan](2026-12-01-combat-simulator.md)).
- 2026-12-01: Stack is Vite, React and TypeScript, with Vitest, chosen by the owner. Setting it up is milestone 1 of the [combat simulator plan](2026-12-01-combat-simulator.md). Linter, formatter, license, team size and auto mode were settled in the grill below.
- 2026-12-01: The license stays the template's Apache 2.0, so `LICENSE` is unchanged. It covers RugSim's code; The Bazaar's data stays the publisher's and is never in the repo.
- 2026-12-01: Biome is the linter and formatter, chosen by the owner because one dependency does both. Rejected: ESLint with typescript-eslint and Prettier, whose type-aware rules are stricter but which takes several dependencies.
- 2026-12-01: The owner works alone, with Claude Code as the only agent. No CODEOWNERS and no managed settings; add both if someone joins.
- 2026-12-01: Auto mode stays allowed; `.claude/settings.json` keeps its permissions as they are.
- 2026-12-01: The first domain terms are in [GLOSSARY.md](../../GLOSSARY.md). The game's data calls the fighting sockets the "Hand"; RugSim calls them the **Board**.
- 2026-12-01: CI keeps the `verify-other-os` job on both Windows and macOS: the repository is public, so those minutes are free, and the owner may work on either.
- 2026-12-01: The owner confirmed the grill's summary; the next step is milestone 1 (stack) of the [combat simulator plan](2026-12-01-combat-simulator.md), which is this plan's step 3.

## Surprises
- (none yet)

## Validation
`npm run verify` passes with the stack's checks included, `npm run check:docs` prints no placeholder warnings, and CI is green on the pull request that finishes this plan. Once this plan moves to `completed/`, any placeholder left fails the doc checks.

## Outcome
Filled in when the plan moves to completed/.
