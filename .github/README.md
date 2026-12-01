# Agent-ready repository template

A starting point for a new repository where Claude Code does much of the work, run by people on their own machines. It holds no application code and assumes no stack: the docs and Claude Code config are stack-neutral, and the checks are Node scripts with no dependencies, so a project needs Node 22 or later whatever its own stack. No model runs in CI, and the repository holds no model API key.

This page is the template's introduction. GitHub shows it in place of the root `README.md`, which belongs to the new project. Delete this file when the bootstrap plan is done.

## Start
1. Click **Use this template** on GitHub, or copy the contents into an empty folder and run `git init -b main`.
2. Install Node 22 or later (`.nvmrc` pins 24), then run `npm run setup` to enable the git hooks.
3. Install Claude Code 2.1.326 or later and sign in with your own Claude account (`/login`), not an API key ([docs/HOWTOAI.md](../docs/HOWTOAI.md)).
4. Run `npm run verify`. It passes, warns that the checks cover the template rather than the project, and warns about each `TODO(template)` placeholder left to fill in. Once the bootstrap plan is finished, a placeholder fails the check.
5. Commit and push. On GitHub, protect `main`: require the `verify` and `secrets` CI checks and one approving review, and turn on "Do not allow bypassing the above settings" so the rules bind admins too. Working alone, require the checks but not the review: nobody else can approve your pull requests. GitHub Free offers branch protection only for public repositories. Under Settings → Advanced Security, turn on Dependabot alerts, Dependabot security updates, and secret scanning with push protection (free for public repositories). Create the `ready-for-agent` label that tickets use ([docs/AGENT_TOOLS.md](../docs/AGENT_TOOLS.md#tickets-on-github-issues)).
6. Start `claude` in the checkout and ask it to "resume the bootstrap exec plan". The [plan](../docs/exec-plans/active/bootstrap.md) grills you with `/grill-with-docs`, sets up the stack, and fills in the placeholders.

## What's in the box
| Path | What it does |
| :-- | :-- |
| `AGENTS.md` | The map Claude reads first: which doc for which task, commands, boundaries. The doc checks keep it under 100 lines |
| `CLAUDE.md`, `.claude/` | Imports AGENTS.md; pinned permission mode, rules, sandbox, a guard hook that fails closed, a read-only reviewer subagent, and the skills |
| `.claude/skills/` | On-demand procedures: grill-with-docs, exec plans and their tickets, create-verification-skill, doc gardening, bug diagnosis, retros |
| `REVIEW.md` | What the reviewer subagent, `/code-review` and people report (P0/P1 only) and skip |
| `ARCHITECTURE.md`, `docs/` | The system of record: core beliefs, plans and the path from idea to merge, style, testing, security, Claude Code setup, a guide for the people driving it, the knowledge-base rules |
| `docs/exec-plans/` | Exec plans, starting with the bootstrap plan, and the tech-debt tracker |
| `scripts/` | Doc checks; tracked-file checks (secrets, machine details, personal Claude settings, models in CI); skill frontmatter; the branch check; the guard hook; setup; each with tests |
| `.githooks/pre-commit` | Refuses commits on `main` after the first, runs the fast checks, plus gitleaks when installed |
| `.github/workflows/ci.yml` | `npm run verify` on Linux, Windows and macOS, and gitleaks. Deterministic checks only |
| `.gitleaks.toml`, `.gitignore`, `.gitattributes`, `.editorconfig`, `.env.example`, `.nvmrc`, `.npmrc` | Secret scanning, ignores, LF line endings, editor defaults, env variable names, Node version, a seven-day dependency cooldown |

## Known limits
- The checks need Node 22 or later, whatever the project's own stack.
- Hooks and permission rules stop an agent's mistakes, not a determined attacker. A repository can't restrict itself: on a team, deliver the baseline as managed settings ([AGENT_TOOLS.md](../docs/AGENT_TOOLS.md#managed-settings)). [SECURITY.md](../docs/SECURITY.md#boundaries-and-what-enforces-them) says what each boundary rests on, and the [tech-debt tracker](../docs/exec-plans/tech-debt-tracker.md) lists the gaps.
- The merge boundary is GitHub's branch protection, which step 5 switches on. GitHub Free offers it only for public repositories.
- On native Windows, Claude Code runs commands outside its sandbox; the permission rules and the guard hook still apply.
- `npm run verify` checks the template's own tooling until the bootstrap plan adds the project's lint, typecheck and tests.

## Why it is built this way
Each choice follows a practice reported by the teams and vendors that run agents at scale. The reasons are in [core beliefs](../docs/design-docs/core-beliefs.md); in short:

| Practice | Where it lives here | Source |
| :-- | :-- | :-- |
| A short entry file that maps into a docs system of record, instead of one big instruction file | `AGENTS.md`, `docs/`, the 100-line check | [OpenAI, Harness engineering](https://openai.com/index/harness-engineering/); [Claude Code memory docs](https://code.claude.com/docs/en/memory) |
| A hand-written `AGENTS.md`, imported by `CLAUDE.md` so it survives compaction and stays readable by other tools | `AGENTS.md`, `CLAUDE.md` | [agents.md](https://agents.md/); [Claude Code memory docs](https://code.claude.com/docs/en/memory) |
| Exact commands near the top, and Always / Ask first / Never boundaries | AGENTS.md | [GitHub, lessons from 2,500 agent files](https://github.blog/ai-and-ml/github-copilot/how-to-write-a-great-agents-md-lessons-from-over-2500-repositories/) |
| One command the agent runs to verify its own work, with error messages that say how to fix | `npm run verify`, the scripts' messages | [Claude Code best practices](https://code.claude.com/docs/en/best-practices); [Böckeler, Harness engineering](https://martinfowler.com/articles/harness-engineering.html) |
| Must-never rules enforced by hooks, permissions and sandboxes, not prose, with hooks that fail closed | guard hook with `onFailure: "block"`, `.claude/settings.json` | [Claude Code hooks](https://code.claude.com/docs/en/hooks); [Claude Code sandboxing](https://code.claude.com/docs/en/sandboxing) |
| A pinned permission mode, bypass mode disabled, and a minimum Claude Code version | `.claude/settings.json`, `docs/AGENT_TOOLS.md` | [Claude Code permissions](https://code.claude.com/docs/en/permissions); [Claude Code changelog](https://code.claude.com/docs/en/changelog) |
| Personal agent settings never committed, because "don't ask again" saves tokens into them | `.gitignore`, the tracked-files check | [GitLab, "Don't ask again" leaks](https://about.gitlab.com/blog/prevent-leaks-from-claude-code-dont-ask-again-file/); [Postman, the agent leaked the key](https://blog.postman.com/your-coding-agent-leaked-the-key-it-was-only-following-orders/) |
| Agents started only in reviewed checkouts, since instruction files and hooks in a cloned repo run as you | `docs/SECURITY.md`, `docs/HOWTOAI.md` | [Bitdefender, agents targeted in a GitHub malware campaign](https://www.bitdefender.com/en-us/blog/labs/how-ai-agents-become-new-targets-in-github-malware-campaign); [Downloads-folder hijack](https://forever.security/blog/hijacking-ai-agents-via-downloads-folder) |
| No model in CI and no model API key stored there, so untrusted text never meets an agent that holds secrets | `.github/workflows/ci.yml`, the tracked-files check | [Willison, lethal trifecta](https://simonwillison.net/2025/Jun/16/the-lethal-trifecta/); [Aikido, PromptPwnd](https://www.aikido.dev/blog/promptpwnd-github-actions-ai-agents) |
| Open questions settled by grilling the user in rounds, each question with a recommended answer, and written into the glossary, design docs and the plan as they settle | grill-with-docs skill, `docs/PLANS.md` | [Pocock, grilling](https://github.com/mattpocock/skills/blob/main/skills/productivity/grilling/SKILL.md); [Pocock, domain-modeling](https://github.com/mattpocock/skills/blob/main/skills/engineering/domain-modeling/SKILL.md) |
| Plans committed before code for multi-session work | `docs/PLANS.md`, exec-plan skill | [OpenAI, ExecPlans](https://developers.openai.com/cookbook/articles/codex_exec_plans) |
| Parallel work split into vertical-slice tickets with blocking edges, while decisions stay in the repo | `docs/PLANS.md`, exec-plan skill, GitHub Issues | [Pocock, to-tickets](https://github.com/mattpocock/skills/blob/main/skills/engineering/to-tickets/SKILL.md) |
| Repeated agent mistakes turned into checks, at the highest level that holds, with each boundary paired with its enforcer | retro skill, the boundaries table in `docs/SECURITY.md` | [pstack, correct](https://github.com/cursor/plugins/blob/main/pstack/skills/correct/SKILL.md); [Pocock, retro](https://github.com/mattpocock/skills/blob/main/skills/engineering/retro/SKILL.md) |
| Custom checks tested against the real mistake, and checks at edit time only for findings with a reliable fix | `docs/CODE_STYLE.md` | [Semgrep, testing rules](https://docs.semgrep.dev/writing-rules/testing-rules); [Semgrep Guardian rules](https://docs.semgrep.dev/semgrep-guardian/rules-and-configuration) |
| Bugs fixed from a check that fails on them, not from a theory, with the check kept as a regression test | diagnosing-bugs skill | [Pocock, diagnosing-bugs](https://github.com/mattpocock/skills/blob/main/skills/engineering/diagnosing-bugs/SKILL.md) |
| A project skill that drives the real app the way a user does and keeps the evidence | create-verification-skill skill, `docs/TESTING.md` | [pstack, create-verification-skill](https://github.com/cursor/plugins/blob/main/pstack/skills/create-verification-skill/SKILL.md) |
| Design docs only for decisions that are hard to reverse, surprising and a real trade-off | `docs/design-docs/index.md` | [Pocock, ADR format](https://github.com/mattpocock/skills/blob/main/skills/engineering/domain-modeling/ADR-FORMAT.md) |
| Fresh-context review that gets the task, not the author's account, tuned to P0/P1 and capped at three rounds; AI may block, never approve | `REVIEW.md`, reviewer subagent, `CLAUDE.md` | [Anthropic, verification in the Claude Code team](https://claude.dev/blog/how-the-claude-code-team-thinks-about-verification/); [Anthropic, the work after you open a PR](https://claude.dev/blog/the-work-after-you-open-a-pr/) |
| Context loaded on demand | skills, nested AGENTS.md, docs linked from the map | [Böckeler, context engineering](https://martinfowler.com/articles/exploring-gen-ai/context-engineering-coding-agents.html) |
| Docs kept true by checks and a recurring gardening pass | `scripts/check-docs.mjs`, doc-gardening skill | [OpenAI, Harness engineering](https://openai.com/index/harness-engineering/) |
| Secrets and machine details kept out of git, and new package versions held back seven days | tracked-files check, gitleaks, `.gitignore`, `.npmrc` | [GitGuardian, secrets sprawl 2026](https://www.gitguardian.com/state-of-secrets-sprawl-report-2026); [Elastic, npm cooldowns](https://www.elastic.co/security-labs/blog/npm-cooldown-removal-detection-elastic-agent) |

## License
[Apache License 2.0](../LICENSE). The grill-with-docs, diagnosing-bugs and exec-plan skills adapt Matt Pocock's MIT-licensed skills, and grill-with-docs and create-verification-skill follow skills from pstack (MIT, Lauren Tan); each carries its notice. A project made from the template chooses its own license in the bootstrap plan.
