@AGENTS.md

## Claude Code
- Skills in `.claude/skills/` carry no `allowed-tools`, `hooks` or inline shell; the guard hook and `npm run check:skills` enforce it.
- When a command fails because of the sandbox, tell the user what it needed; don't look for a way around it.
- Before you call a non-trivial change done, have the `reviewer` subagent review it in a fresh context. Give it the task or ticket, not your account of the work. Fix its P0 and P1 findings and ask again; after three rounds, stop and hand the open findings to the user.
- Shared permissions, sandbox and hooks are in `.claude/settings.json`. Personal overrides go in `.claude/settings.local.json`, which git ignores.
