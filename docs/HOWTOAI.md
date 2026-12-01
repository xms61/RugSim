---
status: draft
last-verified: 2026-12-01
---

# Driving Claude Code here

For the people who run Claude Code in this repository, developers or not. Claude follows [AGENTS.md](../AGENTS.md); this page is for you. How the setup works is in [AGENT_TOOLS.md](AGENT_TOOLS.md).

## Set up once
1. Install Claude Code 2.1.326 or later (`claude --version`) and sign in with your own Claude account (`/login`). Don't put an `ANTHROPIC_API_KEY` in your shell: `/status` should show your account. On Windows, run it in WSL2: native Windows has no sandbox.
2. Clone the repository, run `npm run setup`, and start `claude` from inside the checkout. Never start it in a downloads folder or in a repository you haven't looked at: instruction and settings files there run as you.
3. Sign `gh` in with a fine-grained token limited to this repository ([SECURITY.md](SECURITY.md#tickets-and-untrusted-text)).

## The daily loop
1. One task per session. Say what "done" looks like, and when Claude should stop and ask.
2. For anything new or unclear, start with `/grill-with-docs`. Answer its rounds of questions; "yes" accepts its recommendation. For work that spans sessions, Claude opens an exec plan first and the grill fills its Decision log ([PLANS.md](PLANS.md#from-idea-to-merge)).
3. Use plan mode (Shift+Tab) for anything bigger than a small fix, and read the plan before you approve it.
4. Let Claude finish with `npm run verify` and its reviewer subagent, then ask what it could not check.
5. Open a pull request with the template filled in. CI's checks must pass; on a team, someone other than the author approves the merge.
6. When Claude makes the same mistake twice, run `/retro`, so the fix becomes a check instead of a reminder.

## Before you approve a prompt
- Read the command. If you can't tell what it does, ask Claude to explain it, and say no until you understand.
- Say no to anything that pushes to `main`, deletes data, installs a package you didn't ask for, sends repository content to a site you don't know, or edits `.github/`, `.claude/` or the hooks for a reason you don't agree with.
- "Don't ask again" saves a rule in `.claude/settings.local.json`. Accept it only for an exact command, never for a wildcard such as `Bash(curl *)`, and never for a command with a token or password in it.
- `--dangerously-skip-permissions` is disabled here. Auto mode, where a classifier approves actions for you, is a choice to make on purpose: start it with `claude --permission-mode auto` or Shift+Tab. VS Code ignores the project's starting mode, so set `claudeCode.initialPermissionMode` to `default` there ([AGENT_TOOLS.md](AGENT_TOOLS.md#settings)).
- Don't enable a mod that answers permission checks: without managed settings, it can approve a call the guard hook blocked.

## Questions to ask Claude
- Before it codes: what will you change, and what will you leave alone? How will we know it works? What could it break?
- After it codes: what did you run, and what was the result? What couldn't you check? Can a revert undo this?

## When something blocks
- Every edit and command is blocked: the guard hook couldn't run. Check that `node` is on the PATH of the app that started Claude Code (desktop apps and editors may not see your shell's PATH), and that Claude Code is 2.1.326 or later.
- A command fails inside the sandbox: Claude should say what it needed. Allow it through a pull request to `.claude/settings.json`, or run the command yourself.

## Changing the setup
Changes to AGENTS.md, CLAUDE.md, `.claude/`, the hooks and CI go through a pull request like code, and REVIEW.md flags them for a person. Personal preferences go in `.claude/settings.local.json` or `CLAUDE.local.md`, which stay on your machine.
