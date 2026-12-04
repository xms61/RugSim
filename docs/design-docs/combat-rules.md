---
status: draft
last-verified: 2026-12-04
---

# Combat rules

The fight engine needs rules that no file in the game's data holds ([Not in the data](../GAME_DATA.md#not-in-the-data)). Every number RugSim shows depends on them, so they are written down here, each marked by where it comes from: **owner** (the owner stated it from the game, on the date given or else 2026-12-01), **bazaardb** (bazaardb.gg's [game mechanics page](https://bazaardb.gg/docs/mechanics), patch 20.3, read on 2026-12-02; only rules it marks Canonical, meaning they match the game's files or fights its tracker recorded), **researched** (other community guides, linked; patch-dependent), **data** (read from GameData.db) or **assumed** (no source yet; confirm before relying on it). Changing one changes every result, so a change goes through the owner and updates this doc in the same pull request. Where the owner and bazaardb first disagreed (what crits, how Shield takes Burn), the owner chose bazaardb's rule on 2026-12-02.

Rules marked *(engine: not yet)* are settled but the engine doesn't follow them yet; the [exec plan](../exec-plans/active/2026-12-01-combat-simulator.md) tracks them.

## Time
| Rule | Source |
| :-- | :-- |
| A Fight runs in steps of 50 ms (20 a second) | [bazaardb](https://bazaardb.gg/docs/mechanics) |
| Every effect has an internal cooldown of 0.25 s: when the same effect is set off again sooner, the extra ones queue and go off one at a time, 0.25 s apart. Effects that only change an Item's attributes ("gains +10 Damage") are exempt when different Items set them off | [bazaardb](https://bazaardb.gg/docs/mechanics) |
| The internal cooldown applies to triggered abilities, each on its own clock (per Item that sets it off, for attribute changes); an effect queued past the Fight's end never goes off | assumed |
| Within one moment, cooldowns fire first, then their effects, then Burn, Poison and Regen ticks, then the sandstorm; a player is checked for 0 Health only after all of them, so Regen or a Heal can save a player that same moment, while a Shield can't undo Health already lost | assumed |
| Abilities set off by a Burn, Poison or Regen tick or by the sandstorm resolve in the same moment, before anyone is checked for 0 Health, unless their internal cooldown queues them | assumed |
| Burn ticks on the Fight's clock (every 0.5 s from the start), not from when it was applied; Poison and Regen tick on whole seconds | assumed |

## Cooldowns, Haste, Slow, Freeze and Charge
| Rule | Source |
| :-- | :-- |
| An Item's cooldown is `CooldownMax` minus `FlatCooldownReduction`, then reduced by `PercentCooldownReduction` percent, and never below 1 s | data (attributes), [bazaardb](https://bazaardb.gg/docs/mechanics) (the 1 s floor) |
| Haste makes an Item's cooldown charge twice as fast while it lasts: an 8 s Item fires every 4 s while Hasted. Haste never takes an Item below the 1 s floor: a Hasted 1 s Item charges no faster, and a Hasted 1.5 s Item fires every 1 s | owner, [bazaardb](https://bazaardb.gg/docs/mechanics) |
| Slow makes an Item's cooldown charge half as fast while it lasts | owner, [bazaardb](https://bazaardb.gg/docs/mechanics) |
| Freeze stops an Item's cooldown while it lasts | owner, [bazaardb](https://bazaardb.gg/docs/mechanics) |
| Haste and Slow on one Item at once multiply, so they cancel out | assumed |
| A new Haste or Slow on an Item that already has one adds its time to what is left | [bazaardb](https://bazaardb.gg/docs/mechanics) |
| A new Freeze on a Frozen Item lasts until whichever ends later | assumed |
| A Slow keeps running out while its Item is Frozen | [bazaardb](https://bazaardb.gg/docs/mechanics) |
| Haste and Slow only target Items with a cooldown; Freeze can target any Item; a random pick only draws from Items it can affect | [bazaardb](https://bazaardb.gg/docs/mechanics) |
| Charge advances an Item's cooldown by its amount, also on a Frozen Item, which fires once the Freeze ends; Haste doesn't multiply Charge | [bazaardb](https://bazaardb.gg/docs/mechanics) (Frozen, Haste), assumed (when it fires) |
| Charge beyond what the cooldown needs carries into the next charge | assumed |

## Uses, Multicast and Ammo
| Rule | Source |
| :-- | :-- |
| Only an Item with a cooldown is ever used, and only its cooldown finishing is a use; one use is one use however many effects it has | [bazaardb](https://bazaardb.gg/docs/mechanics) |
| A Multicast Item hits once per point of `Multicast`, 0.25 s (`CombatSimEffectDelay`) apart. Each hit is a use for "when you use an Item" triggers and rolls its own crit | [bazaardb](https://bazaardb.gg/docs/mechanics), data (the delay) |
| A Multicast Item's later hits go off even if it is Frozen or Slowed in between | assumed |
| Effects that use another Item fire it as if its cooldown had finished, once per point of its Multicast; they don't work on a Frozen Item | [bazaardb](https://bazaardb.gg/docs/mechanics) |
| A use spends 1 Ammo whatever its Multicast; an Item without Ammo can't fire; Ammo refills after each Fight | [bazaardb](https://bazaardb.gg/docs/mechanics) |
| An Item has Ammo when its `AmmoMax` is above 0; its `Ammo` is `AmmoMax` less what it has spent, so an aura raising `AmmoMax` raises `Ammo` too, and one going away cuts `Ammo` to the new max without leaving a debt for a later Reload (assumed). A use spends its Ammo once its first hit has resolved, so that hit's values and its Multicast read the Ammo it had; "when it runs out of Ammo" (an `Ammo` Loss to 0) comes right after that first hit, before any later Multicast hits | data (`AmmoMax`, Meat's "Ammo = 0", Tommoo Gun's "Damage equal to this item's ammo", Dive Weights' and Shuriken's Multicast from Ammo), assumed (the moment) |
| A Repaired Item keeps the Ammo it had spent, including what the use that Destroyed it spent; auras on `Ammo` are reported | assumed |
| An Item out of Ammo waits with its cooldown full, and fires in the step after a Reload | assumed |
| A Reload gives back `ReloadAmount` Ammo (99 in the data means to full), never past `AmmoMax`, to `ReloadTargets` Items with Ammo; "when you Reload" goes off even for an Item already full. The Ammo a use under way is about to spend counts as spent, so a Reload that use sets off refills it (data: Infinite Potion's "Reload this", Adrenaline Shot). Changing `Ammo` any other way is reported | data (Powder Horn, Port, Ramrod), assumed (only Items with Ammo, a full Item) |
| An attribute a card doesn't list reads as its default: `Multicast` 1, everything else 0 | assumed |

## Crits
| Rule | Source |
| :-- | :-- |
| A crit multiplies Damage, Heal, Shield, Regen, Burn and Poison by `CritPercentMultiplier` (200%, so double) | owner (2026-12-02), [bazaardb](https://bazaardb.gg/docs/mechanics), data (200%) |
| Crit Damage (`DamageCrit`, "This has double Crit Damage") adds its points to the multiplier of a crit's Damage, and of nothing else: Cutlass's +100 makes its crits ×3, and two sources add up to ×4. Burn, Poison, Shield, Heal and Regen on the same crit stay ×2 | owner (2026-12-03), data (Cutlass: +100), [researched](https://mobalytics.gg/the-bazaar/builds/solo-cutlass-vanessa) (two sources on Cutlass gave ×4, a player's test from 2024) |
| Only Items with a cooldown can crit | owner (2026-12-02), [bazaardb](https://bazaardb.gg/docs/mechanics) |
| Each use, and each Multicast hit, rolls for a crit once, against its `CritChance` | [bazaardb](https://bazaardb.gg/docs/mechanics) |
| A triggered ability on an Item with a cooldown rolls its own crit against that Item's `CritChance` when it goes off, but only if its effect is one a crit multiplies (Damage, Heal, Shield, Regen, Burn or Poison); a triggered Charge, Haste or attribute change never crits. "When it crits" triggers go off after the effect that crit, and after a use's own effects and "when used" triggers | assumed |
| An Item "can crit" (`TCardConditionalCanCrit`) when it has a cooldown and one of its abilities deals Damage, Heal, Shield, Regen, Burn or Poison | assumed |

## Damage, Shield, Burn, Poison, Heal and Regen
| Rule | Source |
| :-- | :-- |
| Shield absorbs Damage and sandstorm damage before Health, point for point | owner |
| Each point of Shield absorbs 2 Burn damage | owner (2026-12-02), [bazaardb](https://bazaardb.gg/docs/mechanics) |
| Burn takes half a point of Shield per point it absorbs, so Shield can be left with a half point | assumed |
| Poison ignores Shield | owner, [bazaardb](https://bazaardb.gg/docs/mechanics) |
| Burn deals its value every 0.5 s, then drops by 3% (`BurnDecrementByAsPercentage`) of itself, rounded down, at least 1 | owner (interval), data (3%), [bazaardb](https://bazaardb.gg/docs/mechanics) (rounding) |
| Poison deals its value every 1 s and doesn't decay | owner, [bazaardb](https://bazaardb.gg/docs/mechanics) |
| Regen heals its value every 1 s | [bazaardb](https://bazaardb.gg/docs/mechanics) |
| A Heal also removes Burn and Poison equal to 5% of the amount healed, at least 1 | [bazaardb](https://bazaardb.gg/docs/mechanics) |
| That 5% is of the Heal's amount, rounded down, so a Heal at full Health still removes Burn and Poison | assumed |
| "Cleanse your Burn / Poison" (`TActionPlayerBurnRemove`, `PoisonRemove`) takes `BurnRemoveAmount` / `PoisonRemoveAmount` off its player's stack, never more than there is, without a crit. That amount is usually an aura's "half your Burn", read as the stack is at that moment, Burn added earlier in the same moment included | data (Yarrow Paste: "Cleanse half your Burn and Poison", tier amount 0 raised by an aura), assumed (the moment it reads) |
| "When you Heal" triggers react only to Heals, not to Regen ticks or Lifesteal | [bazaardb](https://bazaardb.gg/docs/mechanics) |
| Gaining max Health in a Fight raises current Health by the same amount; an aura raising max Health applies before the Fight starts | [bazaardb](https://bazaardb.gg/docs/mechanics), assumed (auras) |
| Losing max Health in a Fight brings Health above the new max down to it, and no lower; max Health never goes below 0 | assumed |
| "You take no damage for N seconds" is a timed `PercentDamageReduction` of 100 on the player. While it lasts, its share of every hit is stopped before Shield: Damage, Burn and Poison ticks and the sandstorm. What it stops counts as no damage dealt. Reductions add up to at most 100% | data (Invulnerability Potion, Button Shield, Memento Mori), assumed (Burn, Poison and the sandstorm, and stacking) |
| Income changes do nothing in a Fight: nothing in it reads Income yet, and what reads it is reported. Gold changes follow the Gold you have ("The run" below). Other player attributes an effect changes, a timed max Health change, and `Multiply` are reported | assumed |
| An Item with `Lifesteal` above 0 (the data gives 100) restores its player's Health by the full Damage each of its Damage actions deals, the part Shield took included, up to Max Health; a second source of Lifesteal doesn't heal twice. It only restores Health: it removes no Burn or Poison, and "when you Heal" doesn't react to it | owner (full Damage, Health only), [bazaardb](https://bazaardb.gg/docs/mechanics) (not a Heal), assumed (second source) |
| An effect's amount never goes below 0, even after attribute changes take more than it had; attributes that aren't amounts, such as `FlatCooldownReduction`, may go negative | assumed |

## Triggers, targets and auras
| Rule | Source |
| :-- | :-- |
| A triggered ability (when an Item is used, crits or performs an effect, when a player's Health, Shield, Burn or Poison changes, or when the Fight starts) applies in the same moment unless its internal cooldown queues it, once: it isn't a use of its Item and doesn't repeat for multicast | assumed |
| A "performed" trigger fires once for each target of the action (an Item that Slows two Items sets off "when you Slow" twice), for any source of the effect, uses or not, and even when the effect does nothing, such as a Slow on an immune Item or a Heal at full Health | [bazaardb](https://bazaardb.gg/docs/mechanics) (once per Item, any source, immune), assumed (full Health) |
| "When the Fight starts" abilities with a `CombatType` fire only in that kind of Fight; RugSim's Fights against Archetypes and Monsters are PVE | data (CombatType), assumed (PVE) |
| A forced use (`TActionCardForceUse`, the rule above on Effects that use another Item) also spends Ammo, tells "when you use an Item", and leaves the Item's cooldown as it was. Its first hit runs in place, with all it sets off, as part of what used it, before the next Item due in that moment. It skips an Item with no cooldown or out of Ammo (counting a use already due), and a random pick (Keychain) is drawn only among Items it can use. Its Tempo cost is paid even when no Item can be used | assumed |
| "Do all of these" (`TActionAnd`) does each of its actions in turn, as one ability: its prerequisites are checked once, its own cost paid once, and one crit roll covers every part a crit multiplies. A part with a cost of its own pays it when it runs, and is skipped while the rest still happen when its player can't pay. The rest also still happen when an earlier part Destroys its Item. A transform among the parts, and an attribute change among them outside "when used", are reported | data (Sunlight Vault Destroys itself first, then acts; Amp's Tempo cost is on its one part), assumed (one crit roll, a part skipped when unpaid) |
| When more than 200 triggered abilities go off in one moment, the engine stops there and reports it; each forced use counts as one, so Items that use each other stop too | assumed |
| The abilities of one use, and the abilities triggered by one happening, resolve by `Priority` (Immediate, Highest, High, Medium, Low, Lowest), then in the order the card or Board lists them; an ability without one counts as Medium | data (Priority), assumed (resolution order) |
| The abilities a happening triggers are checked in Board order (the player's Items, then the enemy's), each Item's in the order its card lists them. An Immediate one runs as soon as it is checked, so the abilities checked after it see what it did and those checked before it don't; the rest run once all are checked, by Priority | owner (2026-12-03: Grabinator transforms on its first Destroy), data (Grabinator lists its Immediate counters before its Immediate transform, which needs them; every "the first time" Item lists its check before its Immediate count) |
| A moment resolves depth-first: each use or effect runs, then each happening it caused resolves in turn, every triggered ability on it checked, an Immediate one running as soon as it is checked (the rule above), and the rest then run with all they set off, before the next happening is checked. Items whose cooldowns fill in the same step are used one after another in Board order, each with all it sets off | data (Wolf Mask's and Frozen Flame's "the first time" count once only this way when several things happen at once), assumed (the order) |
| A Freeze, Slow or Haste landing on an Item tells "it was Frozen" and "you Froze it" together: the abilities on both are checked, "it was Frozen" first, then run by Priority, an Immediate one on "you Froze it" running once those on "it was Frozen" have been checked | data (Beast Call: its flag, cleared at Immediate priority by "you Hasted a Friend", stops "a Friend was Hasted" from chaining through a neighbour that is a Friend too) |
| "When an Item's attribute changes" (`TTriggerOnCardAttributeChanged`) goes off when its Flying starts or stops, when a Freeze, Slow or Haste lands on it (not one a reduction shrugs off), and when an effect changes one of its attributes the engine reads, by the effective value going up (`Gain`) or down (`Loss`). "It" in its text is the Item that changed (`TTargetCardTriggerSource`) | data (Anemometer, Airplane Glue, Moon Orb, Gyro Gunsight: "Haste it", "it gains") |
| A timed attribute change running out counts as a change too | data (Sitting Duck: "After 5 seconds in combat, Destroy this" is a 5 s `Custom_8` gain whose loss triggers) |
| A cooldown shrinking counts for no `CooldownMax` change: the data shrinks cooldowns only through `PercentCooldownReduction` and `FlatCooldownReduction`, so a trigger on `CooldownMax` is reported | data (Coconut Bolas, "when this reaches 1 second Cooldown, destroy it") |
| A timed change that runs out while its Item is Destroyed is dropped without a report, so it sets nothing off, even after a Repair | assumed |
| An aura's changes don't count for that trigger, and an unset attribute starts from its default (Multicast 1). A Freeze, Slow or Haste ending and conditions on the value before or after (`PreviousValue`, `CurrentValue`) are reported | assumed (auras) |
| A positional target counts from its `Origin`: the Item itself, or the Item the trigger named (`TriggerSource`, `TriggerTarget`); any other origin is reported | data (Beast Call, Photo Booth: "items adjacent to it") |
| A happening sees the Items it names as they were when it happened: one Destroyed by what followed (Fire Bomb Destroying itself when used, or a reply to its hit) still sets off "when you use an Item" and the like. "When an Item is used" and "when it crits" resolve after the Item's own abilities and all they set off | assumed |
| A triggered ability's `Prerequisites` are checked when its trigger goes off, before any of the abilities that happening sets off apply, except the Immediate ones checked before it (the rule above), and Destroyed Items don't count; a used Item's are checked when its effects apply | data (Repair Mechanic's "the first 2 times" and Buster's "the first time" count only this way), assumed (used Items) |
| An action that changes an attribute reads its amount when it applies; the change lasts the rest of the Fight (also for "until the end of the day or hour", which outlast a Fight), or for `DurationInMs`, and applies before auras: adds first, then multiplies | assumed |
| Auras hold continuously: every Item's attributes are recomputed from its tier at the start of each moment, adding every aura's Add and Subtract first and then applying its Multiply, until the values stop changing | assumed |
| Random targets are drawn from every Item on that Board, including passive Items without a cooldown | assumed |
| A triggered ability can name the Item that set it off (`TTargetCardTriggerSource`: the Item used, about to be used or that crit, the Item itself for "when this is used", that performed the effect, or that destroyed) and the Item it was about (`TTargetCardTriggerTarget`: the Item Slowed, Hasted, Frozen, Charged, Destroyed, or that started or stopped Flying). Where its trigger names no such Item, or in an aura, it is reported | data (where each appears), assumed (which triggers name which) |
| A condition can ask whether an Item is the one that set the trigger off (`TCardConditionalTriggerSource`; with `IsNot`, "another Toy"). Where the trigger names no such Item, or in an aura, it is reported | data (Piggles Board, Event Poster, Booby Trap) |
| "Before an Item is used" (`TTriggerOnBeforeItemUsed`, shown as "when you use a Tool") goes off at the start of each use, each Multicast hit included, before the Item's own abilities and its crit roll, so what it sets off counts for that use; if it Destroys or transforms the Item, the use ends there. "When an Item is used" still goes off after them | data (the trigger's name; Ethergy Conduit's Crit Chance and Cake Batter's Shield on "when you use"), assumed (before the crit roll, the use ending) |
| A named Item that has since been Destroyed can't be targeted, except by Repair, and a value read from it gives its `DefaultValue` | assumed |
| A trigger's own `Subject` can name the Item that set it off, with conditions on it ("when any non-Weapon Item is used") | data (Assault Focus) |
| Targets in the stash count only the Board in a Fight, since the stash doesn't fight: `SelfHandAndStash` is the Board and `SelfStash` holds no cards | data (sections), assumed |
| An Item's Types are its tags. Auras give Types to their targets while their prerequisites hold: the listed ones (`TAuraActionCardAddTagsList`), or every Type of the Items they name (`AddTagsBySource`, "This has the Types of items you have"), Types other auras gave included, following the Board as it changes: they are built up again from each Item's own Types whenever the Board changes, so a Type whose giver is Destroyed is gone even between two Items that take each other's (Cauldron and Cargo Shorts). Taking the Types of your stash (Hunter's Pack, Beast of Burden, Equipment Van) is reported, since a Fight doesn't hold the stash. Hidden tags are never given | data (Cauldron, Cargo Shorts, Warp Drive, Dino Saddle; lists name only Types), assumed (following the Board, other auras' Types, hidden tags never copied from an Item) |
| An Item's Types are those in the data; Types gained in the run (Training events, Mysterious Crystal) aren't part of a Build yet. An Item that gives itself Types in the run (by a run-only ability or a quest) and counts or takes Types is reported rather than counted short (Vat of Acid, Caracal, Jabalian Totem), and so is an Item that counts other Items' Types or takes them while such an Item is on its Board (Forklift or Cauldron next to Wig Closet). On a Board with an Item that gives other Items Types in the run (Photo Booth), every count or taking of Types is reported, its own included, since any Item there may have gained some. Tag conditions on such Boards aren't reported yet (docs/exec-plans/tech-debt-tracker.md) | data (`gainsTypesInRun`, docs/GAME_DATA.md) |
| A count of Types (`TReferenceValueCardTagCount`, "for each Type this has", "for each unique Type on your other items") counts each Type once, however many of the Items have it; every count in the data is `Distinct`, and any other is reported | data |
| "When a player's attribute changes" triggers fire for Health, Shield, Burn, Poison and Rage, on each change of more than 0: Health lost to Damage, Burn, Poison or the sandstorm, Shield used up absorbing them, Shield, Burn and Poison applied, Health healed by Heal or Regen, Burn decaying, Burn and Poison removed by a Heal or a Cleanse, Rage gained, Rage spent on Enraging, max Health gained or lost (with the Health that comes or goes with it), Tempo gained or spent, and Gold gained or spent. Level changes only between Fights, so "when you Level Up" never goes off in one; changes to other player attributes (Income) are reported | assumed |

## Transform
| Rule | Source |
| :-- | :-- |
| A transform (`TActionCardTransform`) turns an Item into another for the rest of the Fight: into a copy of the Item a target picks (Mirror and Green Screen the Item to the left, Quicksilver and Hologram Projector a random Small one, Grabinator the Item it Destroyed), or into the card the data names (Virus, Blender's Slushee) at the transformed Item's tier, or its nearest tier | data (`SpawnContext`), [bazaardb](https://bazaardb.gg/docs/mechanics) (keeps its tier) |
| A copy takes the Item as it is then: its card, tier and Enchantment, so an Item that has transformed is copied as what it became (a Virus is copied as a Virus), but not its Fight changes. Every new form starts its cooldown from 0 | owner (2026-12-03) |
| A card the data names keeps the transformed Item's Enchantment, unless the transform says not to (`TSpawnBehaviorInheritEnchantment` false: Blender) or the new card can't take it (it isn't in the card's `Enchantments`), and the Enchantment then works in the new form | [bazaardb](https://bazaardb.gg/docs/mechanics) (keeps its Enchantment where it can), data (Blender) |
| An Item's Enchantment adds its `Attributes`, `Abilities`, `Auras`, `Tags` and `HiddenTags`, from the card's own `Enchantments`, to the Item's: Heavy's "Slow an item 1 second(s)" is one more ability, Obsidian's "double Damage" one more aura. Where the Enchantment sets an attribute the Item has at another value, each keeps its own number: Anchor with Turbo is still Hasted 2 s by its own ability and Hastes 2 Items 3 s with Turbo's. The engine doesn't model an Enchantment's own numbers yet, so it keeps the Item's and reports it, and also where an aura changes such a shared attribute at the same value, since the change would reach both (Unibou with Restorative: each adds the Item's Shield to `HealAmount`); 11 of 15,031 Item and Enchantment pairs. An Item that names an Enchantment without the card's `Enchantments`, or one its card can't take, is reported | data (`Enchantments`), owner (2026-12-03: Anchor with Turbo) |
| "Enchant an Item" in the Fight (`TActionCardEnchantRandom`, and `TActionCardEnchant` with one named) picks its targets like other card actions, counted by `EnchantTargets`, among the Items that can take one of the Enchantments it lists (and, where `PreventOverride` is set, have none yet). Each target gets one of those it can take, picked by `Weight`. The new Enchantment replaces any it had. The Item stays the same Item: its cooldown, Ammo, timed states and Fight changes carry on, and the Enchantment's abilities, auras, attributes and tags join it from that moment | data (`Enchantments` with `Weight`; Darkstone Engine's `EnchantmentEligible`), owner (2026-12-03: it keeps its cooldown and Fight changes), assumed (only among those it can take) |
| An Item Enchanted during its own use goes on with the abilities it still has: those of an Enchantment it lost stop at once, what they had queued included, and those of the new one act from its next use (Light-Up Sneakers: "When you use this, Enchant it"). The 0.25 s internal cooldown of the abilities it keeps carries on | assumed |
| An Enchantment given at the start of the Fight (Spirit Diffuser, Neon Sign, Experimental Garage) misses that start: its own "at the start of each fight" abilities don't go off in that Fight, while its auras and its other triggers work from then on | owner (2026-12-03) |
| A Legendary Item can't be transformed | [bazaardb](https://bazaardb.gg/docs/mechanics) |
| The new form keeps the Item's place and size on the Board and the Haste, Slow, Freeze and Flying on it. Everything else is the new card's: its abilities and auras, its attributes without the old form's Fight changes, full Ammo. What the old form had queued is dropped: its later Multicast hits, its triggered effects waiting out their internal cooldown, the Ammo its use was about to spend, and the abilities of the same use listed after the transform | assumed |
| What happened before an Item transformed, its own use and crit included, is judged by the Item as it was then: Quicksilver's use doesn't set off "when you use a Weapon" though it became a Weapon, and the new form's abilities don't answer it. Other Items' triggers on it still go off | assumed |
| A copy reaches a Destroyed Item only when the trigger named it (Grabinator's "the Item it Destroyed"); a transform that finds nothing to copy does nothing ("if able") | data (Grabinator, Mirror), assumed (Destroyed Items) |
| A transform into a random Item from a pool (Potion Potion, Recycling Bin), into several Items (Hacksaw, 3D Printer), that resets the tier, that lasts less than the Fight or adds abilities is reported, and so is a new form with a player aura. A card the data names needs the card data (`FightInput.catalog`); without it, or when the card data lacks the card, the transform is reported | — |
| No card in the data has a trigger on transforming (`TTriggerOnCardTransformed`, `OnCardAfterTransform`), so a transform sets nothing off | data (2026-12-03) |

## Flying
| Rule | Source |
| :-- | :-- |
| A Flying Item takes Freeze and Slow for half as long | [bazaardb](https://bazaardb.gg/docs/mechanics), researched ([Mobalytics](https://mobalytics.gg/blog/the-bazaar/keywords-and-terms/)) |
| Items start and stop Flying only through abilities (`TActionCardFlyingStart`, `FlyingStop`, `FlyingToggle`); no shop Item starts the Fight Flying | data |
| Effects that start a flight don't target Items already Flying | [bazaardb](https://bazaardb.gg/docs/mechanics) |
| A flight lasts until something stops it, or for its `DurationInMs`; toggling stops a Flying Item and starts a grounded one | assumed |
| "Started Flying" and "stopped Flying" triggers fire only when an Item actually changes state, including when a timed flight ends; conditions see a Flying Item as `Flying` 1 | assumed |
| Whether a Freeze or Slow is halved is decided when it lands: an Item that takes off while Frozen keeps the full Freeze, and one that lands mid-Freeze keeps the halved one | assumed |

## Destroy, Repair and immunities
| Rule | Source |
| :-- | :-- |
| "Destroy" in an Item's text is `TActionCardDisable`: a Destroyed Item stays on the Board but stops for the rest of the Fight unless Repaired (`TActionCardRepair`) | data (tooltips and Repair) |
| A Destroyed Item doesn't charge, use, trigger or hold its auras, its pending effects and later Multicast hits are dropped, and nothing can target, count or condition on it, except Repair, triggers about Destroys, and the Item's own effects on itself | assumed |
| "When this is destroyed" (`TTriggerOnBeforeCardDestroyed`) goes off before its Item stops, and still goes off after; then "when one of your Items is destroyed" (`TTriggerOnCardDisabled`), then "when you destroy" (`TTriggerOnCardPerformedDestruction`), once per Item Destroyed. Their `Source` is the Item that destroyed | data (trigger names, `Source`), assumed (order) |
| An Item with `DestroyImmunity` (Radiant) can't be Destroyed, and a random Destroy picks only Items it can Destroy; nothing goes off for an Item it couldn't take | data (Radiant), assumed (picks, triggers) |
| A Repaired Item starts its cooldown again from 0 | assumed |
| A Destroyed Item keeps the attributes it had when Destroyed, auras included, so its "when this is destroyed" effects read them; changes made to it while Destroyed wait until it is Repaired | assumed |
| "All Items to the left/right" with a count of its own (`TargetCount` or a `*Targets` attribute) takes only the nearest that many, even when the nearest can't be affected (an immune Item stops Tractor Beam's Destroy) | data (Tractor Beam: "Destroy the next item to the right"), assumed (immune) |
| "Your leftmost/rightmost Item" is the leftmost or rightmost of the Items its conditions keep, on its own Board; when the action can't affect it (immune to Destroy) the action does nothing rather than reach the next one | data (Fruit Press: "Destroy your leftmost Food"), assumed (immune) |
| A random Freeze or Slow can pick an Item immune to it: it lasts 0 and still sets off "when you Freeze" or "when you Slow"; only a random Destroy skips immune Items | [bazaardb](https://bazaardb.gg/docs/mechanics) (Slow), assumed (Freeze, Destroy) |
| `PercentFreezeReduction` and `PercentSlowReduction` shorten a Freeze or Slow by that share, before Flying halves what is left; Radiant has 100 of each | data (Radiant), assumed (the order) |
| `Heated` and `Chilled` are states with no effect of their own: auras and timed changes give them, and Items react to them through conditions | data |
| `Tiny` is 1 for an Item made Tiny in the run, which the Build sets, and 0 when it doesn't; nothing in a Fight changes it. Items react to it through conditions (Mirror and Grabinator copy a Small Item when Tiny, a Medium one when not) | owner (2026-12-03), data |

## Rage, Enrage and Tempo
| Rule | Source |
| :-- | :-- |
| Rage is a player attribute that abilities add to; at `RageMax` the player is Enraged for `EnragedDurationMax` ms, then Rage starts again from 0 | researched ([Mobalytics](https://mobalytics.gg/blog/the-bazaar/keywords-and-terms/)), data (the attributes) |
| A hero needs 100 Rage to Enrage; Items, Skills and run events can change that, and the Build sets it | owner (2026-12-02), [bazaardb](https://bazaardb.gg/docs/mechanics) (100) |
| A Monster needs its own `RageMax` (50 for most, 100 for 7) and stays Enraged its `EnragedDurationMax` (5 s for all) | data |
| A hero stays Enraged 5 s unless something changes it | assumed (the Monsters' value) |
| Becoming Enraged removes Slow and Freeze from your Items; any cooldown reduction while Enraged comes from Skills such as Karnok's Rage (10%) | [bazaardb](https://bazaardb.gg/docs/mechanics), data ("Base Rage Effect") |
| Rage gained while Enraged is lost, and so is Rage beyond what was needed; Enraging counts as losing the Rage it spent, for "when you lose Rage" triggers | assumed |
| Auras on `RageMax` and `EnragedDurationMax` apply once, before the Fight starts, like those on max Health: adds first, then the percents of `AdditiveMultiply` added together (two "+80% Max Health" make +160%), then multiplies. A player aura with prerequisites is reported, since what it holds on can change in the Fight (Dragonmelon: "Chilled: +20% Max Health") | data (Belt: `Custom_0` × 0.01 for "+80%"), assumed (the order, adding percents) |
| An Enrage ends at the start of the step it is due, before that step's cooldowns | assumed |
| A player gains 1 Tempo each time its `TempoGainCooldownMax` has passed, arriving in the step after: every 1.05 s. The 5 Monsters that set it use 1000 ms, and the engine uses 1000 ms for everyone else. Tempo has no cap | [bazaardb](https://bazaardb.gg/docs/mechanics) (1.05 s), data (5 Monsters' `TempoGainCooldownMax`, no `TempoMax`), assumed (1000 ms for everyone else) |
| Values that read Tempo follow it within a use: a gain or a spend changes what the next effect reads | data (Ticket Terra: "Gain 2 Tempo. Heal 3 for each Tempo you have") |
| "The Item with the most or least" of an attribute or size is judged among the Items the target's section and other conditions keep, and only Items with some of the attribute count; "fastest" and "slowest" compare `CooldownMax` itself, not the cooldown left after reductions; every Item tied for it is kept, and one the action can't affect is still the one it picks (no Destroy for an immune smallest Item). "The most" in an "or", deeper, with `IsNot`, or on a target that isn't a section, random or leftmost/rightmost is reported | data (Jammer: "the fastest enemy item" with a cooldown; Giant Sub: "your highest Shield Food"; Spices: "your weakest Weapon"; `AttributeType: CooldownMax`), assumed (ties, unaffected Item, reductions ignored) |
| A card value with no target, inside an attribute change or an aura, is read from each Item it lands on, as that Item is then | data (Eagle Sigil: "equal to their Crit Chance"; Streaming Setup: "equal to their Value") |
| An "unscaled" value (`TReferenceValueCardAttributeUnscaled`) reads the attribute as it is now, with what auras add, so "double this item's Damage" adds its current Damage | owner |
| Only a player with a Tempo card gains Tempo over time: a Board Item (or Skill) hidden-tagged `Tempo` or `TempoReference`, or with a `TempoCost` above 0, that isn't Destroyed. The gain comes at the start of a step, before that step's cooldowns | data ("Base Tempo Gain Cooldown Effect"), assumed (when in the step, Destroyed Items) |
| "{TempoCost}: do this" is an ability with a `Cost` in Tempo: it goes off only if its player has that much Tempo when it applies, and then spends it. Costs in anything but Tempo are reported | data (Cymbal, Trumpet: bazaardb shows their costs as 1 and 2), assumed (when it is paid) |
| Tempo gained (over time or from `TActionPlayerTempoApply`) and spent tell "when you gain Tempo" and "when you spend Tempo" | data (Puffer Jacket, Straight Edge) |
| An aura whose value reads the attribute it changes on its own Item, nearly always aura 9, is a tooltip helper that no tier lists as active, so it never applies | data (Cymbal's "{aura.9.mod}" is its second cost, 2, while its `TempoCost` stays 1) |

## The run
| Rule | Source |
| :-- | :-- |
| What a Fight reads of the run comes from the Build: the player's hero (`Fighter.hero`), the day (`Fighter.day`), the Gold gained this run (`Fighter.goldGained`), the Gold the player has (`Fighter.gold`), the Reagents transformed this run (`Fighter.reagentsTransformed`, player `Custom_9`), the Weapons bought this run (`Fighter.weaponsBought`, player `Custom_4`) and each Item's heroes (`FightCard.heroes`). An Item that reads one the Fight wasn't given is reported, also when it comes in a form or Enchantment the Item takes in the Fight, or when an Item on its Board turns into a card without heroes | data (what reads them), assumed |
| "Your Items from another Hero" are Items of a named hero other than yours; a Common Item is neither from your Hero nor from another. "From your Hero" is an Item whose heroes include yours | owner (2026-12-04: Common is neither) |
| "For each day of the run" (`TPrerequisiteRun` with `TRunConditionalCurrentDay`) compares the day with the one it names, so Coral Armor's 20 auras, one from each of days 1 to 20 on, add one each per day, and stop growing after day 20 | data (Coral Armor, Coral, Vampire Squid, Birthday Cake, Dandelion Carriage: 20 auras each) |
| A condition on another encounter (`TRunConditionalCurrentEncounter`: Galactic Translator's "at a Merchant") never holds: a Fight is its own encounter | assumed |
| "The Gold you have gained this run" (player `Custom_3`) starts at what the Build gives. Gold gained in the Fight (Concealed Dagger's "at the start of each fight") adds to it at once, so what reads it changes in that moment; Gold spent or lost leaves it as it was | owner (2026-12-04: at once), assumed (spent or lost) |
| The Gold you have starts at what the Build gives; Gold gained or spent in the Fight changes it at once, never below 0, and tells "when you gain Gold" and "when you spend Gold" by how much it changed. "Spend 8 Gold" while you have enough (Dragon Tooth) checks what you have when the Fight starts. Several Items that do so check before any pays, so a Board with more than one is reported | data (Dragon Tooth's prerequisite, Bootstraps' trigger), assumed (never below 0) |

## Sandstorm and the end of a Fight
| Rule | Source |
| :-- | :-- |
| The sandstorm's first hit lands in the first step after 30 s (30.05 s). It hits both players every 250 ms, each gap 10 ms shorter down to 150 ms. Each hit deals 1 until the gap reaches its floor (the first 10 hits), then 2 more than the hit before (3, 5, 7, ...) | data (the constants), [bazaardb](https://bazaardb.gg/docs/mechanics) (this curve reproduces its damage table exactly) |
| Each sandstorm hit lands in the 50 ms step it falls in (the hit due at 30.99 s lands at 31.00 s) | assumed |
| A Fight ends when a player reaches 0 Health; when both do at once, the active player (the user's Build) wins | owner |
| A Fight still running at 90 s ends there, with no winner | assumed (matches the 90 s timeline the owner chose) |

## Why
The owner plays the game and decided the rules that most change the numbers; the rest are marked so the engine, the UI and anyone reading a result can tell a confirmed rule from a guess. The engine reports per Item which abilities it can't run, so an unconfirmed rule never hides behind a confident number.
