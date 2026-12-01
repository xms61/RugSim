---
status: draft
last-verified: 2026-12-01
---

# Game data stays local

RugSim runs on The Bazaar's item, skill and monster data, which belongs to the game's publisher. RugSim is a public repository. On 2026-12-01 the owner chose that the repository holds no game data: an `import-data` npm script reads the live `GameData.db` from the game installed on the machine ([GAME_DATA.md](../GAME_DATA.md#where-it-lives)) and writes a trimmed JSON file that git ignores. The app loads that file, and tests use small hand-written fixtures in the game's format, so CI never needs the game.

The same holds for the game's art: on 2026-12-01 the owner chose to show Item art, extracted by an optional script from the install's Unity bundles into a git-ignored folder, for non-commercial use only. The app shows a placeholder for any Item without art.

The cost: every clone needs the game installed and an import run before the app shows any items, and the app can't be hosted on GitHub Pages as it stands. A change that commits extracted data or art, or a test that reads the real file, reverses this decision and goes back to the owner first.

Rejected: committing the extracted data, which would let anyone run or host the app without the game but redistributes the publisher's data in public.
