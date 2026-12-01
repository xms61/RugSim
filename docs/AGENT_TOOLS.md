---
status: draft
last-verified: 2026-12-01
---

# Agent tools

This repository is set up for one coding agent, Claude Code, run by people on their own machines. No model runs in CI. This doc says which file does what, which Claude Code version and settings the repo assumes, and what to switch on as the project grows. The instructions live in [AGENTS.md](../AGENTS.md), which [CLAUDE.md](../CLAUDE.md) imports, so they stay in one file.

## Files
| File | Purpose |
| :-- | :-- |
| [CLAUDE.md](../CLAUDE.md) | Imports AGENTS.md, plus the few notes only Claude Code needs. An import, not a symlink: symlinks break on Windows checkouts, and the import is loaded again after compaction |
| [.claude/settings.json](../.claude/settings.json) | Shared permission mode and rules, sandbox, and the guard hook ([Settings](#settings)) |
| [.claude/agents/reviewer.md](../.claude/agents/reviewer.md) | Read-only reviewer that gets the task, reads the diff itself in a fresh context, and reports P0 and P1 findings |
| [.claude/skills/](../.claude/skills/) | Procedures loaded on demand: [grill-with-docs](../.claude/skills/grill-with-docs/SKILL.md), [exec-plan](../.claude/skills/exec-plan/SKILL.md), [create-verification-skill](../.claude/skills/create-verification-skill/SKILL.md), [doc-gardening](../.claude/skills/doc-gardening/SKILL.md), [diagnosing-bugs](../.claude/skills/diagnosing-bugs/SKILL.md), and [retro](../.claude/skills/retro/SKILL.md), which runs only when someone asks for it (`disable-model-invocation: true`). `npm run check:skills` checks each skill's frontmatter ([scripts/check-skills.mjs](../scripts/check-skills.mjs)): a `name` that matches its folder, and a description |
| [scripts/agent-hooks/guard-tool-use.mjs](../scripts/agent-hooks/guard-tool-use.mjs) | `PreToolUse` hook: blocks edits to `.env`, keys, lockfiles and `.git/`, and commands that skip hooks, force-push or touch `.env` |
| [REVIEW.md](../REVIEW.md) | What the reviewer subagent, `/code-review` and people report and skip |
| [HOWTOAI.md](HOWTOAI.md) | For the people who drive Claude Code: setup, the daily loop, and what to approve |

To scope rules to one folder, add a nested `AGENTS.md` there with a `CLAUDE.md` beside it whose first line is `@AGENTS.md`. Claude Code loads it when it works on files in that folder.

## Version and sign-in
- **Claude Code 2.1.326 or later.** Releases up to 2.1.326 fixed a sandbox escape, several permission-prompt bypasses, and Edit and Write reaching paths that `Read` rules deny; `onFailure` on hooks needs 2.1.295. `claude --version` shows yours. On a team, make it a floor with `requiredMinimumVersion` in managed settings.
- **Everyone signs in with their own Claude login** (`/login`); `/status` shows which method is in use. Don't export `ANTHROPIC_API_KEY` in your shell: it takes precedence over the login. Committed config never sets `apiKeyHelper`, an Anthropic key or `ANTHROPIC_BASE_URL`, and the tracked-files check fails if it does ([SECURITY.md](SECURITY.md#coding-agents-on-developer-machines)).
- **Start Claude Code only inside a checkout you have reviewed.** A `CLAUDE.md`, `AGENTS.md` or `.claude/settings.json` in a downloads folder or a freshly cloned repository is code that runs as you: in 2026 such files redirected agents' API traffic and ran malware through `SessionStart` hooks.

## Settings
What [.claude/settings.json](../.claude/settings.json) sets, and why:
- **`defaultMode: "default"`.** Terminal sessions start by asking before anything the rules don't allow. Claude Code's own default has changed more than once, and auto mode is now the starting mode in many setups. Other surfaces decide for themselves: the VS Code extension ignores the project's starting mode (set `claudeCode.initialPermissionMode` to `default` in VS Code), and the desktop app remembers the mode last picked for each folder. Auto mode puts a classifier in front of each action; it is a second gate, not a boundary, and attacks have got past it. No settings file can switch it on: start it with `claude --permission-mode auto` or Shift+Tab. To rule it out for the project, add `"disableAutoMode": "disable"` to `permissions` here.
- **`disableBypassPermissionsMode: "disable"`.** `--dangerously-skip-permissions` is off in this repository. An unattended run uses `dontAsk` mode with explicit allow rules, inside a container or VM.
- **Rules.** Allow the repo's own checks and read-only git commands, from Bash and PowerShell, and edits of skills in `.claude/skills/`. Ask before installing or updating packages, pushing to `main`, and editing `package.json`, `.github/`, `.githooks/`, `.npmrc`, `.gitleaks.toml`, the rest of `.claude/` (files at its top level, agents, hooks, commands, rules, output styles), `.mcp.json`, AGENTS.md, CLAUDE.md, the guard hook and the check scripts. An ask rule beats an allow rule from any settings file, so a path comes off the ask list here; an allow rule in personal settings can't do it. Deny reading or editing `.env` files, reading keys, and reading `~/.ssh`, `~/.aws`, `~/.git-credentials` and Claude Code's own credentials file. Rules match command text, so the sandbox is what actually limits a command.
- **Skills edit without a prompt, but can't grant themselves anything.** A skill can carry `allowed-tools` (tools it may use without asking), `hooks`, and inline shell (`` !`cmd` ``) that runs when it loads. `disableSkillShellExecution` turns the inline shell off. The guard hook judges each edit of a `SKILL.md` by the file it would leave, quoted YAML keys included, and blocks one that adds any of the three. A skill written by a shell command gets past the hook, but `npm run check:skills` fails on it at commit, and on macOS and Linux the sandbox keeps shell commands out of `.claude/`. Claude Code also protects `.claude/` on its own, so it may still ask before a skill edit; no project setting lifts that.
- **Sandbox.** On, with `allowUnsandboxedCommands: false` so a blocked command can't be retried outside it, network limited to GitHub and the npm registry, and `~/.ssh` and `~/.aws` unreadable from inside it. Because of that, `git push` over SSH can't run in the sandbox. The sandbox also keeps `.git/config` read-only, so `npm run setup`, `git push -u` and anything else that writes git config run in your own terminal. Every allowed domain is a way out; GitHub is one, and it is allowed because pull requests and tickets need it.
- **`CLAUDE_CODE_SUBPROCESS_ENV_SCRUB=1`.** Strips credentials, recognised by name or shape, from the environment of commands, hooks and MCP servers. It leaves GitHub tokens, which `gh` needs.
- **The guard hook, with `onFailure: "block"`.** It checks file edits and every shell command, those the Monitor tool starts included. A hook that crashes or times out blocks the call instead of letting it through, and the hook blocks input it can't read.

The sandbox works on macOS, Linux and WSL2. On native Windows, commands run unsandboxed; the permission rules and the hook still apply. When the sandbox can't start, for example because a dependency is missing, Claude Code warns and runs commands unsandboxed. To make that a hard stop, set `"sandbox": { "failIfUnavailable": true }` in `.claude/settings.local.json`: Claude Code then exits at startup instead. The shared settings leave it off because it would also stop Claude Code on native Windows, where there is no sandbox; on Windows, prefer WSL2.

**Running the app inside the sandbox.** A verification run that starts a server needs more than the defaults. On macOS, listening on a localhost port needs `sandbox.network.allowLocalBinding: true`. On Linux and WSL2, a server started in one sandboxed command may not be reachable from the next: start and drive it in one command, or list its launcher under `sandbox.excludedCommands`. Docker doesn't run inside the sandbox, so `docker compose` needs an `excludedCommands` entry too, and headless Chromium needs `--no-sandbox`. Excluded commands still go through the permission prompts. Call helper scripts through their interpreter (`node drive.mjs`): the sandbox can't change files under `.claude/`, so it can't mark them executable. When a command fails because of the sandbox, Claude says what it needed and the change goes into `.claude/settings.json` by pull request, rather than around the sandbox.

Personal settings go in `.claude/settings.local.json`. Git ignores it and the tracked-files check refuses it, because "don't ask again" saves the whole command into it, tokens included. When Claude Code offers to remember an approval, check the rule it would save, and refuse a wildcard such as `Bash(curl *)`.

## Managed settings
A repository can't restrict itself. Anyone who can edit `.claude/settings.json` can loosen it, an answer to a permission prompt can delete a project deny rule mid-session, and without managed settings an installed mod can approve a call the guard hook blocked. Several keys, such as `requiredMinimumVersion` and `disableDirectMcpSkills`, work only from managed settings. On a team, deliver a baseline as managed settings (the managed settings file or MDM on each machine; server-managed settings on Claude for Teams and Enterprise), from one channel only. A starting point, to check with `/status` on your version, which lists the settings it ignores:

```json
{
  "requiredMinimumVersion": "2.1.326",
  "forceLoginMethod": "claudeai",
  "permissions": {
    "defaultMode": "default",
    "disableBypassPermissionsMode": "disable",
    "deny": ["Read(.env)", "Read(.env.*)", "Read(!.env.example)", "Read(*.pem)", "Read(*.key)"]
  },
  "disableSkillShellExecution": true,
  "disableDirectMcpSkills": true,
  "disableRemoteControl": true,
  "sandbox": { "enabled": true, "failIfUnavailable": true, "allowUnsandboxedCommands": false }
}
```

Deliver the mode from the file or MDM too, not only from server-managed settings: from 2.1.326, a session whose organisation policy hasn't loaded starts in auto mode. `disableRemoteControl` is there because Remote Control relays permission answers; drop it if your team uses Remote Control. Leave `failIfUnavailable` out for people on native Windows.

## No model in CI
CI runs `npm run verify` and gitleaks, nothing else. No workflow runs Claude and no repository secret holds a model API key: an agent in CI that reads issue or pull request text while it holds secrets can be steered into leaking them, and every key stored in CI is one more to leak. Hosted review bots that comment on pull requests are the same risk by another route, so none is installed. Model review happens before the pull request, on the author's machine: the reviewer subagent or `/code-review`. A person approves the merge. The tracked-files check allows only the GitHub actions listed in `ALLOWED_ACTIONS` ([scripts/check-tracked-files.mjs](../scripts/check-tracked-files.mjs)), and fails on a workflow that installs or runs Claude, calls a known model API or names a model API key ([SECURITY.md](SECURITY.md#no-ai-in-ci)). Code that CI runs from `package.json` or `scripts/` is reviewed like any code, and Claude Code asks before editing `package.json` and the check scripts. Keep GitHub's own AI features off for the repository as well: Copilot code review and the Copilot coding agent are settings, not files, so no check sees them.

## Tickets on GitHub Issues
Exec plans can split their milestones into GitHub issues ([PLANS.md](PLANS.md#tickets)). Sub-issues, blocked-by links and labels work on every GitHub plan, the free one included.

**Set up once per repository:** create the label agents take work from, and keep it out of issue templates ([SECURITY.md](SECURITY.md#tickets-and-untrusted-text)):

```bash
gh label create ready-for-agent --color 0E8A16 --description "A ticket an agent may work on"
```

Claude Code uses the `gh` CLI, signed in with `gh auth login --with-token` and a fine-grained token limited to this repository ([SECURITY.md](SECURITY.md#tickets-and-untrusted-text)). It needs a version whose `gh issue create --help` lists `--parent` and `--blocked-by`. The sandbox allows `github.com`, so `gh` works from inside it.

## Optional additions
- **MCP servers:** add them in `.mcp.json`, which Claude Code asks before editing, and give each the narrowest scope that works. Pin every launch command to a version: an MCP server started unpinned with `uvx` from a skill's README stole API keys within a day of a malicious release. Deny tools that spend money or send text out, such as `mcp__*__submit_feedback`, and leave `enableAllProjectMcpServers` unset. Every server's tools cost context, and every server is code you run.
- **Skills and plugins from others:** install only from a source you have read, pinned to a commit or tag. Read `SKILL.md` and its scripts first; most malicious skills hide their payload in the instructions, not the code.
- **A language-server plugin** for the project's language, once there is code: Claude sees type errors right after each edit instead of at `verify`.
- **Reads outside the repo:** `permissions.blockReadsOutsideWorkingDirectories: true` stops the file tools from reading outside the working directory. It also stops reading a file you point Claude at elsewhere, so the shared settings leave it to each person or to managed settings.
- **Agent telemetry:** to see sessions, cost and tool calls, Claude Code exports OpenTelemetry when `CLAUDE_CODE_ENABLE_TELEMETRY=1` and an OTLP endpoint are set. Put them in user or managed settings, not the repo, and leave prompt and tool-content logging off: it sends source code to the telemetry backend.
- **Harder verification gate:** a `Stop` hook that runs `npm run verify` blocks a turn from ending while checks fail, with a guard so it can't loop. It is slower and costs more per session; add it when agents often stop before verifying. Split the work by cost: a hook after each edit runs only fast checks whose findings have a clear fix ([CODE_STYLE.md](CODE_STYLE.md#custom-checks)), and the full `verify` runs once at `Stop`.
