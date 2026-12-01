# Fight simulator for The Bazaar builds

## Purpose
A web app, run locally, where a player of The Bazaar picks items and skills from the game's own data, places them on a 10-socket board with tiers and enchantments, and sees what the build does in a fight, with no animations and no real-time timer:
- an info screen with damage per second, time to kill, damage by item and by type (Damage, Burn, Poison), shield and healing, and the tooltip numbers each item ends up with;
- a time slider that shows the fight's state at any moment: health, shield, burn, poison, each item's uses so far;
- a chart of damage dealt and taken over time;
- a configurable dummy enemy, picked by archetype (Shield, Poison, Burn, Weapon, Crit, Flying, Freeze and Slow, Heal and Regen, Tank) with health and a level that scales it, or one of the game's monsters, so the player sees how fast the build beats each kind of opponent;
- side-by-side comparison of saved builds against the same enemy, and of one build against every archetype.

Seeing it work: run the `import-data` npm script once, start the app, build a board, and the numbers, slider and chart update as items change.

## Context
- [GAME_DATA.md](../../GAME_DATA.md): the format of the game's data, the combat constants it holds, and the combat rules it doesn't. The engine is built from it.
- [Game data stays local](../../design-docs/game-data-stays-local.md): why the data is imported, never committed, and what that means for tests.
- [Bootstrap plan](bootstrap.md): milestone 1 below is its step 3 (stack setup); its other steps stay there.
- [TESTING.md](../../TESTING.md), [CODE_STYLE.md](../../CODE_STYLE.md): filled in for the stack in milestone 1.
- The survey scripts that produced GAME_DATA.md may still be on the owner's machine in `docs/scratch/game-data-survey/` (git ignores it).

## Plan
Each milestone ends green on `npm run verify`, and the ones a user sees also end with a run in the browser.

1. **Stack.** Vite, React and TypeScript with Vitest, and Biome as linter and formatter, per the decision log. One passing test; `verify` runs lint, typecheck and tests; the AGENTS.md commands table is filled in. Done when `npm run verify` runs the new checks and the Vite dev server serves a page.
2. **Import.** An `import-data` npm script reads `GameData.db` with `node:sqlite` from the default path, or one given as an argument, and writes a trimmed JSON of items, skills, enchantments, monsters, combat encounters, level-up health and combat constants to a git-ignored path. Noise fields go (VFX, translation keys, run-only abilities). It reports monster items with missing templates or overlapping sockets. Unit tests run the transform on fixture JSON. Done when the script prints the counts (about 1,450 items, 580 skills, 180 monsters) and `git status` shows no data file.
3. **Engine core.** A pure TypeScript fight engine with no UI imports: fixed time step, seeded random numbers, two players (health, max health, shield, burn, poison, regen), board cards with cooldowns, multicast, crit, haste, slow, freeze and charge, `TTriggerOnCardFired`, and the player actions (damage, heal, shield, burn, poison, regen). It records a timeline of events and periodic snapshots. Tests use fixture items shaped like the game's, such as a Katana-like weapon at 2 s and 15 damage killing a fixed-health dummy at a known time. Before writing it, grill the owner on the rules in [Not in the data](../../GAME_DATA.md#not-in-the-data) and record them in a design doc.
4. **Engine breadth.** Auras (recomputed, `Add` before `Multiply`), the fight triggers, every target, condition, prerequisite and value type in GAME_DATA.md, card attribute changes, flying, ammo and reload, disable and destroy, enrage, revive, lifesteal, sandstorm. The engine reports, per card, each ability or aura it can't run, so the UI can flag the item instead of silently ignoring it. Done when a coverage script over the real data lists what share of items run fully, and a test per construct passes.
5. **Enemies.** Archetype dummies built as cards in the same format, so they run through the same engine, with health and a level that scales their numbers; and the game's monsters loaded from the import, with their tiers, enchantments and skills. Done when each archetype and three real monsters fight a fixture build in tests.
6. **Builder UI.** Item and skill browser with search and filters (hero, tag, size, tier, hidden tag such as Burn or Shield), a 10-socket board that respects item sizes and lets items be reordered (adjacency matters), tier and enchantment per item, player level or max health. Each item shows its tooltip with numbers filled in. Builds persist in the browser.
7. **Results UI.** Info screen, time slider and charts from the Purpose, recomputed when the build or enemy changes. Crit makes fights random: show one seeded fight on the slider and chart, and the mean and spread of N fights in the numbers. The chart library, if any, is a dependency to ask about.
8. **Compare.** Saved builds side by side against one enemy, with their damage curves on one chart, and a build-by-archetype table of time to kill and win rate.
9. **Finish.** The app's verification skill ([create-verification-skill](../../../.claude/skills/create-verification-skill/SKILL.md)), README.md, ARCHITECTURE.md (engine, data and UI as layers, the engine importing neither of the others), the reviewer subagent, then a pull request.

Milestones 3 and 4 can run beside 6 once 2 has landed, so they could become tickets if more than one session works at once.

## Progress
- [x] 2026-12-01 Game data located and surveyed; findings in GAME_DATA.md
- [ ] Stack set up
- [ ] Import script
- [ ] Engine core
- [ ] Engine breadth, with coverage report
- [ ] Enemy archetypes and monsters
- [ ] Builder UI
- [ ] Results UI: info screen, slider, charts
- [ ] Build comparison
- [ ] Verification skill, docs, review, pull request

## Decision log
- 2026-12-01: Stack is Vite, React and TypeScript, with Vitest for tests, chosen by the owner, because the builder, comparison views and charts are UI-heavy and the engine wants types and unit tests. Rejected: plain ES modules with no dependencies, which needs no install but makes the UI slower to build.
- 2026-12-01: Game data is imported from the local install into a git-ignored file and never committed; tests use fixtures. Chosen by the owner because RugSim is public and the data is the publisher's ([design doc](../../design-docs/game-data-stays-local.md)). Rejected: committing the extracted data.
- 2026-12-01: The importer reads the live cache, `prod/cache/GameData.db`, not the copy shipped in the install folder, because the shipped copy is months older (1,146 items against 1,452).
- 2026-12-01: The engine interprets the game's ability JSON generically instead of modelling items by hand, confirmed by the owner, because 1,452 items share about 45 action types and 40 triggers, and a generic engine follows balance patches by re-importing. Unsupported constructs are reported per item ([design doc](../../design-docs/engine-interprets-game-data.md)).
- 2026-12-01: Biome is the linter and formatter, chosen by the owner (bootstrap plan's Decision log).
- 2026-12-01: Domain terms (**Board**, **Build**, **Fight**, **Enemy**, ...) are in [GLOSSARY.md](../../GLOSSARY.md); code and UI use them, and only the importer speaks of the game's "Hand".

## Surprises
- The game keeps three generations of card data on disk (GAME_DATA.md, [Where it lives](../../GAME_DATA.md#where-it-lives)); only the SQLite file in `prod/cache` is current.
- Monsters are stored as full boards with tiers, enchantments, skills and socket positions, so real monsters can be enemies without any hand-made data.

## Validation
`npm run verify` passes. After the `import-data` script runs, the app builds and starts; a board with a Katana-like weapon shows a time to kill against a dummy that matches a hand calculation; the slider and chart move with the fight; two saved builds compare against the same archetype; and `git status` shows no game data.

## Outcome
Filled in when the plan moves to completed/.
