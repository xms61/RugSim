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
2. **Import.** An `import-data` npm script reads `GameData.db` with `node:sqlite` from the default path, or one given as an argument, and writes a trimmed JSON of items, skills, enchantments, monsters, combat encounters, level-up health and combat constants to a git-ignored path. Noise fields go (VFX, translation keys, run-only abilities). It reports monster items with missing templates or overlapping sockets. Unit tests run the transform on fixture JSON. Done when the script prints the counts (about 1,450 items, 580 skills, 180 monsters) and `git status` shows no data file. A separate, optional art import extracts Item art from the install's Unity bundles into a git-ignored folder (decision log); the app shows a placeholder where art is missing.
3. **Engine core.** A pure TypeScript fight engine with no UI imports: fixed time step, seeded random numbers, two players (health, max health, shield, burn, poison, regen), board cards with cooldowns, multicast, crit, haste, slow, freeze and charge, `TTriggerOnCardFired`, and the player actions (damage, heal, shield, burn, poison, regen). It records a timeline of events and periodic snapshots. Tests use fixture items shaped like the game's, such as a Katana-like weapon at 2 s and 15 damage killing a fixed-health dummy at a known time. Before writing it, grill the owner on the rules in [Not in the data](../../GAME_DATA.md#not-in-the-data) and record them in a design doc.
4. **Engine breadth.** Auras (recomputed, `Add` before `Multiply`), the fight triggers, every target, condition, prerequisite and value type in GAME_DATA.md, card attribute changes, flying, ammo and reload, disable and destroy, enrage, revive, lifesteal, sandstorm. The engine reports, per card, each ability or aura it can't run, so the UI can flag the item instead of silently ignoring it. Done when a coverage script over the real data lists what share of items run fully, and a test per construct passes.
5. **Enemies.** Archetype dummies built as cards in the same format, so they run through the same engine, with health and a level that scales their numbers; and the game's monsters loaded from the import, with their tiers, enchantments and skills. Done when each archetype and three real monsters fight a fixture build in tests.
6. **Design.** Claude designs (the Design artifact type) for the app, made before any UI code. It can start now, beside milestones 1 to 5, and must be done before milestone 7. In order: a small RugSim design system (colours including tier colours, type, the Item tile, the Board socket, chart style, dark and light themes); two or three Workspace layouts built on it, of which the owner picks one; then full designs of the Workspace and the Compare view, covering Builder, Results, Enemy setup and Compare. Desktop only, 1280 px and up. Done when the owner approves the designs, and their tokens and components are what milestones 7 to 9 build from.
7. **Builder UI.** Item and skill browser with search and filters (hero, tag, size, tier, hidden tag such as Burn or Shield), a 10-socket board that respects item sizes and lets items be reordered (adjacency matters), tier and enchantment per item, player level or max health. Each item shows its tooltip with numbers filled in. Builds persist in the browser. Polish it with the impeccable skill once it runs.
8. **Results UI.** Info screen, time slider and charts from the Purpose, recomputed when the build or enemy changes. Crit makes fights random: show one seeded fight on the slider and chart, and the mean and spread of N fights in the numbers. The chart library, if any, is a dependency to ask about.
9. **Compare.** Saved builds side by side against one enemy, with their damage curves on one chart, and a build-by-archetype table of time to kill and win rate.
10. **Finish.** The app's verification skill ([create-verification-skill](../../../.claude/skills/create-verification-skill/SKILL.md)), README.md, ARCHITECTURE.md (engine, data and UI as layers, the engine importing neither of the others), the reviewer subagent, then a pull request.

Milestone 6 can run beside 1 to 5. Milestones 3 and 4 can run beside 7 once 2 and 6 have landed, so they could become tickets if more than one session works at once.

## Progress
- [x] 2026-12-01 Game data located and surveyed; findings in GAME_DATA.md
- [x] 2026-12-01 Stack set up: Vite, React, TypeScript, Vitest and Biome, all in `verify`
- [x] 2026-12-01 Import script: `npm run import-data` writes `data/game-data.json`
- [ ] Engine core
- [ ] Engine breadth, with coverage report
- [ ] Enemy archetypes and monsters
- [x] 2026-12-01 Designs approved: design system and canvas (Layout A, Compare view, Workspace states)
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
- 2026-12-01: A design phase (milestone 6) makes Claude designs of the app before any UI is built, chosen by the owner so that screens, layout and look are settled up front instead of while coding the UI. It runs beside the stack, import and engine milestones, which need no designs, and must finish before the Builder UI.
- 2026-12-01: The designs cover all four parts of the app: Builder, Results, Enemy setup and Compare, chosen by the owner because they share one layout and the same components (Board, Item tiles, Fight chart), and a layout made without Compare tends to break when Compare arrives. Building still follows the milestone order.
- 2026-12-01: RugSim is designed for desktop only, 1280 px wide and up, chosen by the owner: the game's data has to be on the same PC anyway, the screens are dense, and reordering a Board by dragging works badly on a phone. Rejected: tablet or phone layouts.
- 2026-12-01: Items show the game's own art, chosen by the owner (RugSim is non-commercial). An optional art import extracts it from the local install's Unity bundles (`StreamingAssets/aa`, 739 files, 5.7 GB) with UnityPy, a Python library, into a git-ignored folder; it is never committed ([design doc](../../design-docs/game-data-stays-local.md)). `GameData.db` holds no image references, so mapping bundles to card ids is part of the work. UnityPy is a dependency to confirm when it is installed, and the script stays outside `verify`. Rejected: scraping bazaardb.gg, which depends on a third-party site and its terms and may lag behind patches.
- 2026-12-01: Visual direction is a clean, dense, data-first analytics tool with some game warmth: tier colours and one warm accent, with the Item art carrying the game's feel. Chosen by the owner because users mostly read and compare numbers. The look is RugSim's own and doesn't copy the game's UI. Rejected: a strictly neutral tool, and a game-themed look with textures and ornate frames.
- 2026-12-01: The app has two screens: the **Workspace**, where the Builder, the Enemy picker and live Results sit together so the numbers update as Items change, and the **Compare view**. Chosen by the owner. Rejected: a page per part, which makes the user switch screens to see the effect of a change.
- 2026-12-01: The Workspace layout isn't fixed in advance: the design phase mocks up two or three layouts and the owner picks one, because a layout is easier to judge by looking at it.
- 2026-12-01: The app has a dark and a light theme, dark by default, chosen by the owner: dark suits the game's mood and makes Item art and tier colours stand out, and designing tokens for both from the start avoids retrofitting.
- 2026-12-01: The design phase delivers, in order, a small design system, two or three Workspace layouts, and full designs of both screens, chosen by the owner so that styles stay consistent across screens and the tokens and components carry straight into the React code. Rejected: going straight to screen designs and pulling tokens out of them afterwards.
- 2026-12-01: The designs use placeholder art at the real sizes (1, 2 or 3 sockets wide) with real Item names and numbers, chosen by the owner, so no art of the publisher's is uploaded to claude.ai and design doesn't wait on the art import.
- 2026-12-01: The first version of the RugSim design system is a private Claude design system artifact, https://claude.ai/artifact/GzpNjYhp7TUftvjexaNL3C: dark and light tokens (madder `accent`, `tier-*`, `fx-*`, `delta-better`/`delta-worse`), IBM Plex Sans and Mono with Bricolage Grotesque for titles, Board geometry (88 px sockets, 4 px gap, 112 px tiles), and the ItemTile, Board, TierBadge, Stat, FightChart and Button components. It is waiting for the owner's review before the Workspace layouts.
- 2026-12-01: The owner approved the design system's direction. Three Workspace layouts are on a private Claude design canvas, https://claude.ai/artifact/XNpm5DV7E9h4vL3v8byECU: A (Board on top, browser and Results below), B (Item browser as a rail of Board-sized tiles), C (Board and an Item table on the left, Enemy and Results in a rail on the right). They share one Board and one Fight chart, whose time slider works. Waiting for the owner to pick one.
- 2026-12-01: The owner chose Workspace layout A: Board and Enemy across the top, the Item list on the left below them, Results (Stat tiles, Fight chart, per-Item table) on the right. The full Workspace and Compare view designs build on it.
- 2026-12-01: The Fight chart's timeline and time slider always run from 0 to 90 s (1:30), well past the sandstorm's start at 30 s, and never stop at the kill time, chosen by the owner because Fights can drag on deep into the sandstorm. The axis is ticked every 10 s. From 30 s the chart shows a sandstorm band, sandstorm damage to the Enemy as its own layer, and sandstorm damage taken. The design system's FightChart rules say so.
- 2026-12-01: The design canvas now also holds the Compare view (two Builds side by side, their damage curves on one 90 s chart, and a Build-by-Archetype table of time to kill and health lost) and three Workspace states: the Enemy panel with a Monster (Wild Boar, from the game's data), the Item inspector (Katana, with its real tier values), and the Board with a PARTIAL Item explained (Pufferfish's Haste-triggered Charge). Their numbers come from an example simulation with assumed rules, not the engine.
- 2026-12-01: Design tweaks are made with the impeccable skill on the real React UI once it exists (milestones 7 to 9), not on the canvas designs, chosen by the owner. The canvas designs stay the reference for layout and states.
- 2026-12-01: The owner approved the designs, which closes milestone 6. Layouts B and C stay on the canvas as rejected options; their numbers are out of date.
- 2026-12-01: Milestone 1 installed, at exact versions approved by the owner: react and react-dom 19.3.1; vite 8.3.8, @vitejs/plugin-react 6.3.0, typescript 7.0.2, vitest 5.1.1, @biomejs/biome 2.6.9, @types/react and @types/react-dom 19.3.0, @types/node 24.19.2. Each is the newest release older than `.npmrc`'s seven-day window. `engines.node` is now `>=24`, matching `.nvmrc` and the `node:sqlite` the importer needs.
- 2026-12-01: Biome covers `src/` and the root config files only, so the template's `scripts/` are not reformatted in this change; they keep their own style and tests.
- 2026-12-01: The importer's transform lives in `src/data/gameData.ts` (pure, tested with fixtures) and its CLI in `tools/import-data.ts`, which Node 24 runs directly with type stripping, so no build step or extra dependency is needed. Relative imports in those files carry the `.ts` extension (`allowImportingTsExtensions`, `erasableSyntaxOnly`). It writes compact JSON to the repo-root `data/` folder, which `.gitignore` anchors as `/data/` so `src/data/` stays tracked. The engine may not import `src/data/` (Biome rule), so the UI will pass the engine the cards it needs.
- 2026-12-01: Domain terms (**Board**, **Build**, **Fight**, **Enemy**, ...) are in [GLOSSARY.md](../../GLOSSARY.md); code and UI use them, and only the importer speaks of the game's "Hand".

## Surprises
- The game keeps three generations of card data on disk (GAME_DATA.md, [Where it lives](../../GAME_DATA.md#where-it-lives)); only the SQLite file in `prod/cache` is current.
- Monsters are stored as full boards with tiers, enchantments, skills and socket positions, so real monsters can be enemies without any hand-made data.

## Validation
`npm run verify` passes. After the `import-data` script runs, the app builds and starts; a board with a Katana-like weapon shows a time to kill against a dummy that matches a hand calculation; the slider and chart move with the fight; two saved builds compare against the same archetype; and `git status` shows no game data.

## Outcome
Filled in when the plan moves to completed/.
