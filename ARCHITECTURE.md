---
status: stub
last-verified: 2026-12-01
---

# Architecture

TODO(template): fill this in once the first code exists. Keep it to what a reader can't see quickly from the code: the parts, which way dependencies point, and the rules that hold everywhere. Don't list every file; agents can search.

## Code map
| Path | Holds |
| :-- | :-- |
| `scripts/` | Repo tooling: the doc, tracked-file, skills and branch checks, the agent guard hook, setup |
| `docs/` | The system of record ([KNOWLEDGE_BASE.md](docs/KNOWLEDGE_BASE.md)) |
| `src/engine/` | The fight engine: pure TypeScript, imports no UI or data-loading code |
| `src/ui/` | The React app; `src/main.tsx` mounts it into `index.html` |

## Layers
`engine → ui`: the UI imports the engine, never the other way. `src/engine/` imports neither React nor anything under `src/ui/`; a Biome `noRestrictedImports` override in `biome.json` fails `npm run lint` when it does, and its message says where the code belongs. The data layer (the importer and loaders) joins in milestone 2 of the [combat simulator plan](docs/exec-plans/active/2026-12-01-combat-simulator.md), and the engine won't import it either.

## Invariants
TODO(template): rules that must hold everywhere, each with the check that enforces it. For example: "input is validated where it enters the system (schema tests)", "tests never use the network (the test runner blocks it)".
