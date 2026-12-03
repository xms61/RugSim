---
status: draft
last-verified: 2026-12-03
---

# Tech-debt tracker

Known shortcuts and gaps, written down when they are taken so they get paid off on purpose. Delete a row in the change that pays it off.

| Added | Area | Debt | Why it was taken | Way out |
| :-- | :-- | :-- | :-- | :-- |
| 2026-10-14 | Tests | "Never weaken, skip or delete a failing test" has only review behind it | The template has no test runner yet | When the stack is set up, turn on the linter's rules against skipped and focused tests (`no-disabled-tests` and `no-focused-tests` in the Jest and Vitest lint plugins, and in oxlint) |
| 2026-10-14 | Dependencies | "Ask before adding a dependency" and "never downgrade one to make a build pass" are only partly enforced: Claude Code asks before `npm install`, `npm i`, `npm add` and `npm update` only | Needs the stack's package manager | A CI check that compares the package manifest with the base branch and fails on an added or lowered dependency unless the pull request says who approved it |
| 2026-10-14 | Agents | A local agent can read an unlabelled issue and its comments, and, in auto mode or once someone allows `gh`, can run `gh` commands that send data out (`gh issue comment`, `gh gist`, `gh api`) without asking | Chosen on 2026-10-14: no prompts before `gh` commands. A fine-grained token limited to this repository ([SECURITY.md](../SECURITY.md#tickets-and-untrusted-text)) bounds what they can reach | Ask rules for those `gh` commands in `.claude/settings.json` |
| 2026-10-14 | Git | A bare `git push` from `main` can reach `main` unless branch protection stops it, and GitHub Free offers branch protection only for public repositories | The ask rules match only pushes that name `main`; branch protection depends on the plan and visibility | Branch protection on `main` with bypassing turned off |
| 2026-12-01 | Dependencies | `min-release-age` in `.npmrc` needs npm 11.10 or later, and an older npm ignores it without a warning | Requiring that npm version could fail CI on the runner's bundled npm | Check `npm --version` in `npm run verify`, or set `engines.npm` with `engine-strict` once the runner's npm is new enough |
| 2026-12-01 | Agents | The reviewer subagent is read-only only by its prompt: its `Bash` tool can still write files or run `git commit` | A subagent's `tools` list names tools, not commands | A `PreToolUse` hook in the reviewer's frontmatter that allows only read-only commands and `npm run verify` |
| 2026-10-14 | CI | The rule that untrusted text is never interpolated into a workflow ([SECURITY.md](../SECURITY.md)) has only review behind it | A scanner is a new dependency and a CI change | Run a GitHub Actions scanner such as zizmor in CI, or a Semgrep or Opengrep rule over `.github/workflows/` |
| 2026-12-02 | Engine | A Fight's enemy without `rageMax` or `enragedDurationMs` Enrages like a hero (100 Rage, 5 s), not like a Monster (most need 50) | The importer doesn't keep Monsters' `RageMax` and `EnragedDurationMax` yet, and no Fight uses Monsters until milestone 5 | Import both with the Monsters and pass them in `Fighter` when milestone 5 builds Monster Fights |
| 2026-12-03 | Engine | An Item's Types are only those in the data: Types gained in the run (Training events, Mysterious Crystal, quests, Vat of Acid, Caracal) can't be set. Items marked `gainsTypesInRun` or `givesTypesInRun`, and Items that read Types on their Board, are reported; tag conditions (`TCardConditionalTag`, such as "your Weapons" or an enemy's "Destroy a Weapon") on such a Board aren't, nor Types given in the run by an Item no longer on the Board (Mysterious Crystal, Training events) | The Builder doesn't exist yet | Let the Builder set an Item's Types (`FightCard.tags`), and lift the `gainsTypesInRun` reports when it has |
| 2026-12-03 | Engine | Transforms into a card the data names (Virus, Blender) run only when the caller passes `FightInput.catalog`; nothing in the repo does yet (only a local coverage script) | The engine doesn't import the data layer, and the Builder doesn't run Fights yet | When the Builder runs Fights, pass a catalog built from the loaded game data (`attributesAt` at the tier asked for, or the nearest) |
| 2026-12-03 | Engine | `Tiny` can't be set yet, so every Item counts as not Tiny | The Builder doesn't exist yet | Let the Builder set `Tiny` on an Item (`FightCard.attributes.Tiny`) |
