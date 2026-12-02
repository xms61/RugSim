---
status: draft
last-verified: 2026-12-02
---

# Combat rules

The fight engine needs rules that no file in the game's data holds ([Not in the data](../GAME_DATA.md#not-in-the-data)). Every number RugSim shows depends on them, so they are written down here, each marked by where it comes from: **owner** (the owner stated it from the game on 2026-12-01), **researched** (community guides, linked; patch-dependent), **data** (read from GameData.db) or **assumed** (no source yet; confirm before relying on it). Changing one changes every result, so a change goes through the owner and updates this doc in the same pull request.

## Rules
| Rule | Source |
| :-- | :-- |
| Poison deals its value to its target every 1 s | owner |
| Burn deals its value to its target every 0.5 s (twice a second) | owner |
| Burn then decays by `BurnDecrementByAsPercentage` (3%) of itself, at least 1, per tick | data (value), assumed (that it applies per tick) |
| Shield absorbs Damage, Burn and sandstorm damage before Health; Poison ignores Shield | owner |
| Shield absorbs Burn point for point (not at half rate) | assumed |
| Haste makes an Item's cooldown charge twice as fast while it lasts: an 8 s Item fires every 4 s while Hasted | owner |
| Slow makes an Item's cooldown charge half as fast while it lasts | owner |
| Freeze stops an Item's cooldown while it lasts | owner |
| Haste and Slow on one Item at once multiply, so they cancel out | assumed |
| A new Haste, Slow or Freeze on an Item that already has one lasts until whichever ends later; they don't add up | assumed |
| Charge on a Frozen Item still advances its cooldown, and the Item fires once the Freeze ends | assumed |
| A multicast use repeats its effects `CombatSimEffectDelay` (250 ms) apart, and one crit roll covers every repeat | data (the delay), assumed (how it is used) |
| Burn ticks on the Fight's clock (every 0.5 s from the start), not from when it was applied; Poison and Regen tick on whole seconds | assumed |
| Within one moment, cooldowns fire first, then their effects, then Burn, Poison and Regen ticks, then the sandstorm; a player is checked for 0 Health only after all of them, so Regen can save a player Poison took to 0 that same moment | assumed |
| Random targets are drawn from every Item on that Board, including passive Items without a cooldown | assumed |
| Auras hold continuously: every Item's attributes are recomputed from its tier at the start of each moment, adding every aura's Add and Subtract first and then applying its Multiply, until the values stop changing | assumed |
| An Item's cooldown is `CooldownMax` minus `FlatCooldownReduction`, then reduced by `PercentCooldownReduction` percent; it never drops below one 50 ms step | assumed |
| An aura raising max Health applies once, before the Fight starts, and raises current Health by the same amount | assumed |
| An Item "can crit" (`TCardConditionalCanCrit`) when one of its abilities deals Damage, Burn, Poison or Shield, the effects a crit multiplies | assumed |
| Targets in the stash count only the Board in a Fight, since the stash doesn't fight: `SelfHandAndStash` is the Board and `SelfStash` holds no cards | data (sections), assumed |
| An attribute a card doesn't list reads as its default: `Multicast` 1, everything else 0 | assumed |
| A triggered ability (when an Item is used, crits or performs an effect, when a player's Health, Shield, Burn or Poison changes, or when the Fight starts) applies in the same moment, once: it isn't a use of its Item, doesn't repeat for multicast, and rolls its own crit against its Item's `CritChance` | assumed |
| "When the Fight starts" abilities with a `CombatType` fire only in that kind of Fight; RugSim's Fights against Archetypes and Monsters are PVE | data (CombatType), assumed (PVE) |
| When triggered abilities keep setting each other off, the engine stops after 200 in one moment and reports it | assumed |
| A "performed" trigger fires once for each target of the action (an Item that Slows two Items sets off "when you Slow" twice), and fires even when the effect came to 0, such as a Heal at full Health | assumed |
| The abilities of one use, and the abilities triggered by one happening, resolve by `Priority` (Immediate, Highest, High, Medium, Low, Lowest), then in the order the card or Board lists them; an ability without one counts as Medium. Abilities triggered by different happenings in the same moment resolve in the order those happened | data (Priority), assumed (resolution order) |
| An effect's amount never goes below 0, even after attribute changes take more than it had; attributes that aren't amounts, such as `FlatCooldownReduction`, may go negative | assumed |
| An action that changes an attribute reads its amount when it applies; the change lasts the rest of the Fight (also for "until the end of the day or hour", which outlast a Fight), or for `DurationInMs`, and applies before auras: adds first, then multiplies | assumed |
| A crit multiplies an Item's weapon Damage, Burn, Poison and Shield by `CritPercentMultiplier` (200%, so double) | owner (what crits), data (200%) |
| Heal and Regen don't crit (the owner's list leaves them out) | assumed |
| Each use of an Item rolls for a crit once, against its `CritChance` | assumed |
| A Flying Item takes Freeze and Slow for half as long | researched ([Mobalytics](https://mobalytics.gg/blog/the-bazaar/keywords-and-terms/), [GamerBlurb](https://gamerblurb.com/articles/the-bazaar-flying-mechanic-guide-full-item-list-effects)) |
| Items start and stop Flying only through abilities (`TActionCardFlyingStart`, `FlyingStop`, `FlyingToggle`); no shop Item starts the Fight Flying | data |
| A flight lasts until something stops it, or for its `DurationInMs`; starting a Flying Item again keeps the longer flight, and toggling stops a Flying Item and starts a grounded one | assumed |
| "Started Flying" and "stopped Flying" triggers fire only when an Item actually changes state, including when a timed flight ends; conditions see a Flying Item as `Flying` 1 | assumed |
| "When a player's attribute changes" triggers fire for Health, Shield, Burn and Poison, on each change of more than 0: Health lost to Damage, Burn, Poison or the sandstorm, Shield used up absorbing them, Shield, Burn and Poison applied, Health healed by Heal or Regen, and Burn decaying. Max Health, Rage, Tempo, Gold and Level changes are reported, not simulated | assumed |
| Abilities set off by a Burn, Poison or Regen tick or by the sandstorm resolve in the same moment, before anyone is checked for 0 Health | assumed |
| Whether a Freeze or Slow is halved is decided when it lands: an Item that takes off while Frozen keeps the full Freeze, and one that lands mid-Freeze keeps the halved one | assumed |
| Rage is a player attribute that abilities add to; at `RageMax` the player is Enraged for `EnragedDurationMax` ms, then Rage starts again from 0 | researched ([Mobalytics](https://mobalytics.gg/blog/the-bazaar/keywords-and-terms/)), data (the attributes, on every Monster) |
| Being Enraged has no effect of its own; abilities react to it (`TTriggerOnPlayerEnraged`, conditions on `Enraged`) | researched, data |
| Regen heals its value every 1 s | assumed |
| Heal also removes some Burn and Poison (5% has been reported) | assumed |
| Lifesteal heals the attacker by the damage it deals | assumed |
| The sandstorm starts at 30 s, hits both players, and speeds up as GAME_DATA.md describes | data |
| A Fight ends when a player reaches 0 Health; when both do at once, the active player (the user's Build) wins | owner |
| A Fight still running at 90 s ends there, with no winner | assumed (matches the 90 s timeline the owner chose) |

## Why
The owner plays the game and decided the rules that most change the numbers; the rest are marked so the engine, the UI and anyone reading a result can tell a confirmed rule from a guess. The engine reports per Item which abilities it can't run, so an unconfirmed rule never hides behind a confident number.
