---
status: draft
last-verified: 2026-12-01
---

# Engine interprets game data

RugSim simulates Fights between Builds made of The Bazaar's items and skills, 1,452 items and 582 skills on 2026-12-01, and the game rebalances them with each patch. In the game's data every item describes its behaviour as JSON: abilities and auras built from about 45 action types, 40 triggers and a shared set of targets, conditions and values ([GAME_DATA.md](../GAME_DATA.md)). On 2026-12-01 the owner chose that the fight engine interprets that JSON generically, dispatching on each object's `$type`, rather than having code written per item. A patch then needs only a re-import, and an item the engine can't fully run is reported with the constructs it is missing, so the UI flags it instead of showing wrong numbers.

The cost: the engine must get every construct right in general before any item that uses it is correct, and an item whose behaviour depends on a rule no file holds ([Not in the data](../GAME_DATA.md#not-in-the-data)) is only as right as the engine's assumption. A change that adds item-specific code to the engine reverses this decision and goes back to the owner first.

Rejected: modelling each item by hand, which is simpler per item but means hundreds of hand-written items that drift with every balance patch.
