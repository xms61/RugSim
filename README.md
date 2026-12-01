# TODO(template): Project name

TODO(template): What this project does and who it is for, in two sentences.

New from the template? Follow [.github/README.md](.github/README.md), the template's own introduction, then delete it.

## Develop
Needs Node 24 (`.nvmrc`).

```bash
npm ci            # install the exact dependencies from the lockfile
npm run setup     # once per clone: enables the git hooks
npm run dev       # the app at http://localhost:5173
npm run verify    # every check a change must pass
```

## Contributing, by people and Claude Code
[AGENTS.md](AGENTS.md) is the map: it says which doc to read for which task, the commands, and the boundaries. How the docs are kept true is in [docs/KNOWLEDGE_BASE.md](docs/KNOWLEDGE_BASE.md), and how the Claude Code setup works is in [docs/AGENT_TOOLS.md](docs/AGENT_TOOLS.md). If you drive Claude Code yourself, start with [docs/HOWTOAI.md](docs/HOWTOAI.md).
