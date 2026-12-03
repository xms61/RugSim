---
status: stub
last-verified: 2026-12-03
---

# Architecture

TODO(template): fill this in once the first code exists. Keep it to what a reader can't see quickly from the code: the parts, which way dependencies point, and the rules that hold everywhere. Don't list every file; agents can search.

## Code map
| Path | Holds |
| :-- | :-- |
| `scripts/` | Repo tooling: the doc, tracked-file, skills and branch checks, the agent guard hook, setup |
| `docs/` | The system of record ([KNOWLEDGE_BASE.md](docs/KNOWLEDGE_BASE.md)) |
| `src/engine/` | The fight engine: pure TypeScript, imports no UI or data-loading code. `fight.ts` runs two Boards from the game's ability JSON by [the combat rules](docs/design-docs/combat-rules.md) and reports what it can't run; `conditions.ts` reads targets, conditions, prerequisites and values during a Fight; `values.ts` reads amounts a card fixes by itself; `board.ts` places Items. A card the engine needs that isn't on a Board (what a Virus turns an Item into) comes in through `FightInput.catalog`, a lookup the caller passes |
| `src/data/` | Reads The Bazaar's data: `gameData.ts` turns GameData.db rows into RugSim's trimmed game data; `cards.ts` reads a card's numbers at a tier and fills tooltips; `search.ts` filters Items. `vite.config.ts` serves the imported file at `/game-data.json` in dev and preview only |
| `tools/` | Command-line tools run by Node 24 directly (type stripping), such as `import-data.ts` |
| `src/ui/` | The React app (Layout A Workspace: Board, Item browser, inspector; the Build saved in the browser); `src/main.tsx` mounts it into `index.html` |

## Layers
`engine → ui`: the UI imports the engine, never the other way. `src/engine/` imports neither React nor anything under `src/ui/` or `src/data/`; a Biome `noRestrictedImports` override in `biome.json` fails `npm run lint` when it does, and its message says where the code belongs. The data layer (`src/data/`, run by `tools/import-data.ts`) may import the engine's pure helpers, such as `src/engine/values.ts` for reading amounts, but the engine never imports the data layer; the UI imports both.

## Invariants
TODO(template): rules that must hold everywhere, each with the check that enforces it. For example: "input is validated where it enters the system (schema tests)", "tests never use the network (the test runner blocks it)".
