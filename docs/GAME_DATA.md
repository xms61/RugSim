---
status: draft
last-verified: 2026-12-04
---

# Game data

What The Bazaar's own data files hold and how to read them, as far as a survey of the files showed on 2026-12-01. The simulator's engine interprets this data, so this doc is the reference for the importer and the engine. Why none of the data is committed is in [game data stays local](design-docs/game-data-stays-local.md).

Each fact below is marked by where it comes from: **data** (read straight from the files), **inferred** (a reading of the data that fits every example seen, not confirmed in game) or **assumed** (game rules the files don't hold; confirm with the owner before relying on them).

## Where it lives
| File | What it is |
| :-- | :-- |
| `%USERPROFILE%\AppData\LocalLow\Tempo Storm\The Bazaar\prod\cache\GameData.db` | The live data, which the game downloads when it starts. Use this one. On 2026-11-20 it held 3,445 cards: 1,452 items, 582 skills and 184 combat encounters, plus 179 monsters |
| `<Steam library>\steamapps\common\The Bazaar\TheBazaar_Data\StreamingAssets\GameData.db.zip` | The copy shipped with the install. Months older (1,146 items on 2026-12-01); don't use it |
| `...\prod\cache\cards.json`, `...\The Bazaar\cache\cards.json` | Older JSON exports from before the SQLite file; stale |

`GameData.db` is SQLite. Node's built-in `node:sqlite` (`DatabaseSync`, opened read-only) reads it with no dependency. Every table is `(Id, Data)`, where `Data` is a UTF-8 JSON blob. The tables are `cards`, `monsters`, `game_modes`, `level_ups`, `seasons`, `challenges`, `collectibles` and `tooltips`.

Every JSON object that has a kind carries it in `$type` (`TCardItem`, `TActionPlayerDamage`, `TTargetCardSelf`, ...). The engine dispatches on `$type`.

## The importer
`npm run import-data` reads `GameData.db` (the default path above, or one passed after `--`) and writes `data/game-data.json`, which git ignores. It keeps items, skills, Monsters, combat encounters, level-up health and the combat constants, drops client-only keys (`VFXConfig`, `TranslationKey`, `InternalDescription`, `MigrationData`, art and audio keys) and abilities whose trigger is run-only (an or-trigger when all of its triggers are), marks a card that gives itself Types outside a fight, by a run-only ability or a quest's completion effect or reward (`gainsTypesInRun`: Vat of Acid, Hydraulic Press, Caracal, Wig Closet, Jabalian Totem, Tour Bus, Waystones) and a card whose run-only abilities give other cards Types (`givesTypesInRun`: Photo Booth, Mysterious Crystal), reduces every tooltip, enchantments' included, to its text and type, and prints a line for each row it skips. On 2026-12-01 it wrote 1,453 items, 582 skills, 179 Monsters and 178 combat encounters (about 16 MB) and skipped 21 Monster Items (17 with no card, mostly in test templates, and 4 that overlap or run past socket 9) and 6 combat encounters whose Monster isn't in the data. The transform is `src/data/gameData.ts`; its tests use hand-written fixtures.

## Cards: items and skills
`cards` holds every card kind; the simulator needs `TCardItem` and `TCardSkill`. Encounters, events and other `TCardEncounter*` cards are run content, described under [Run content](#run-content).

| Field | Meaning |
| :-- | :-- |
| `Id`, `InternalName`, `Localization.Title.Text` | Template id, internal name and display name. Some names repeat across ids (each hero's "Package" items), so key everything by `Id` |
| `Size` | `Small`, `Medium` or `Large`: 1, 2 or 3 board sockets (inferred). Every skill is `Medium` and takes no socket |
| `Heroes` | `Pygmalien`, `Vanessa`, `Mak`, `Dooley`, `Karnok`, `Jules`, `Stelle`, `Hero8`, or `Common` for neutral items |
| `Tags` | Visible types such as `Weapon`, `Tool`, `Friend`, `Food`, `Aquatic`. Conditions match on them |
| `HiddenTags` | What the card does (`Damage`, `Burn`, `Shield`, `Haste`, `Flying`, ...) and what it scales with (`...Reference`). Good filters for the item browser |
| `StartingTier`, `Tiers` | `Bronze`, `Silver`, `Gold`, `Diamond`, `Legendary`. Each tier lists only the attributes that change; a tier's attributes are the starting tier's, overwritten in order by each later tier (data: Katana's Silver tier has no `CooldownMax` and keeps Bronze's). Each tier also lists its `AbilityIds`, `AuraIds` and `TooltipIds`; 25 items gain abilities at higher tiers |
| `Abilities` | Map from id to an ability: `Trigger`, `Action`, optional `Prerequisites`, `ActiveIn`, `Priority` |
| `Auras` | Map from id to an aura: a continuous `Action` with optional `Prerequisites` and `ActiveIn` |
| `Enchantments` | Map from enchantment name (`Heavy`, `Icy`, `Turbo`, `Shielded`, `Toxic`, `Fiery`, `Mossy`, `Restorative`, `Obsidian`, `Deadly`, `Shiny`, `Radiant`, `Golden`) to the extra `Attributes`, `Abilities`, `Auras`, `Tags` and `HiddenTags` it adds. Its ability and aura ids are `e1`, `e2`. Each item lists the enchantments it can take, and the same name can mean different numbers on different items. About 10 of the 15,031 pairs set an attribute the item already has at another value (Anchor's Turbo `HasteAmount` 3000 against its own 2000), and one at the same value that the item's own aura and the enchantment's both change (Unibou's Restorative `HealAmount`); the owner says each then keeps its own number |
| `SpawningEligibility` | `Always` (sold in shops; 1,175 items on 2026-12-01), `GuidOnly` (only from Monsters, quests or other items; 182) or `Never` (the game's test and debug cards, such as "[DEBUG] Katana 1"; 96). The importer keeps it as `spawning`, and the Item browser shows `Always` by default and never `Never` |
| `Localization.Tooltips` | Tooltip lines, each `Active` or `Passive`, with placeholders the UI fills in (below) |

1,033 of the 1,452 items have a `CooldownMax` and fire on their own; the rest are passive (auras and triggered abilities only).

### Attributes and their units
Card attributes live in a tier's `Attributes` and change during a fight. Data unless noted:
- Times are milliseconds: `CooldownMax`, `HasteAmount`, `SlowAmount`, `FreezeAmount`, `ChargeAmount`, `FlatCooldownReduction`, and duration-like `Custom_N` values (Dive Weights' `Custom_0: 1000` reads as "1 second" in its tooltip).
- Percentages are whole numbers: `CritChance` 50 is 50%; `PercentCooldownReduction`, `PercentSlowReduction`, `PercentFreezeReduction`, `PercentDamageReduction`.
- `DamageCrit` adds percentage points to the crit multiplier for Damage only (Cutlass: +100 with the tooltip "double Crit Damage", so its crits deal ×3; owner, 2026-12-03); the base multiplier is the game mode's `CritPercentMultiplier`, 200.
- `Multicast` is how many hits one full cooldown gives, 0.25 s apart; each hit is a use of its own (bazaardb.gg).
- `AmmoMax` is how many uses an Item has before it must be Reloaded; `Ammo`, in conditions and values, is how many it has left (data: Meat's "when this runs out of Ammo" tests `Ammo` = 0). A `ReloadAmount` of 99 means to full.
- `Custom_0` to `Custom_12` are per-item counters and parameters; only the item's own abilities and tooltips give them meaning.
- On a player, `Custom_3` is the Gold gained this run: "the Gold you have gained this run" (Monocle, Cash Cannon, Oinkment, Peacewrought, Orange Julian) reads it with `TReferenceValuePlayerAttribute`, always of `Self`. `Custom_9` is the Reagents transformed this run (Calcinator, Philosopher's Stone, Retort) and `Custom_4` the Weapons bought this run (Pyg's Gym). `Gold` is the Gold the player has (Dragon Tooth spends it "if you have enough"), and `Level` changes only on Level Up between Fights (Money Tree, Lion Cane, Schematics react to it).
- `Flying`, `Tiny`, `Heated`, `Chilled` are 0/1 or count states that conditions test. `Tiny` is set in the run, never by a card in a Fight (checked 2026-12-03).
- `BuyPrice`, `SellPrice` matter in combat only where an ability scales with value.

Player attributes include `Health`, `HealthMax`, `Shield`, `Burn`, `Poison`, `HealthRegen`, `Rage`, `RageMax`, `Enraged`, `EnragedDurationMax`, `Tempo`, `Gold`, `Level`, `Income` and `Experience`.

### Default amounts: an action with no `Value`
Most actions name no amount and use the card's own attribute (inferred from the tier attribute names):

| Action | Amount | Number of targets |
| :-- | :-- | :-- |
| `TActionPlayerDamage` | `DamageAmount` | - |
| `TActionPlayerHeal` | `HealAmount` | - |
| `TActionPlayerShieldApply` | `ShieldApplyAmount` | - |
| `TActionPlayerBurnApply` / `BurnRemove` | `BurnApplyAmount` / `BurnRemoveAmount` | - |
| `TActionPlayerPoisonApply` / `PoisonRemove` | `PoisonApplyAmount` / `PoisonRemoveAmount` | - |
| `TActionPlayerRegenApply` | `RegenApplyAmount` | - |
| `TActionPlayerRageApply`, `TActionPlayerTempoApply` | `RageApplyAmount`, `TempoApplyAmount` | - |
| `TActionCardHaste`, `Slow`, `Freeze` | `HasteAmount`, `SlowAmount`, `FreezeAmount` (ms) | `HasteTargets`, `SlowTargets`, `FreezeTargets` |
| `TActionCardCharge`, `Reload` | `ChargeAmount` (ms), `ReloadAmount` | `ChargeTargets`, `ReloadTargets` |
| `TActionCardFlyingStart`, `Disable`, `Destroy`, `ForceUse`, `Enchant`, `Upgrade`, `Transform` | - | `FlyingTargets`, `DisableTargets`, `DestroyTargets`, `ForceUseTargets`, `EnchantTargets`, `UpgradeTargets`, `TransformTargets` |

Player actions can instead carry a `ReferenceValue`; card actions a `Value` and a `TargetCount`. Both override the defaults. A `TargetCount` or targets attribute applies only to random and section targets; with no count, a random target picks one card (inferred).

"Cleanse" amounts come from the player's stack: the tier sets `BurnRemoveAmount` or `PoisonRemoveAmount` to 0, and an aura on the Item itself raises it to the player's Burn or Poison (`TReferenceValuePlayerAttribute`) times 0.5 for "Cleanse half your Burn" (Yarrow Paste, Cooling Fan) or times 1 for "Cleanse all" (Sparring Partner). Oinkment has a `TActionPlayerBurnRemove` with no amount and no tooltip line, so it removes nothing.

### Tooltip placeholders
`{ability.N}` is ability N's amount, and `{ability.N.targets}` its target count. `{aura.N}` is aura N's value and `{aura.N.mod}` its modifier. `{TempoCost}` and `{custom_N}` name attributes. Times show in seconds, so divide ms by 1,000 (inferred from "Haste an item {ability.0} second(s)" with `HasteAmount: 2000`).

## Abilities
An ability runs its `Action` when its `Trigger` fires and every `Prerequisite` holds.

**`ActiveIn`**: `HandOnly` or `HandAndStash`. The "hand" is the board, the sockets that fight; the stash is storage that doesn't fight. A fight only needs hand cards and skills (data: target sections are named `SelfHand`, `OpponentHand`, `SelfBoard`, `SelfStash`).

**`Priority`**: `Immediate`, `Highest`, `High`, `Medium`, `Low`, `Lowest`. This is presumably the order in which abilities triggered by the same event resolve (inferred).

**Triggers that happen in a fight**, by how often they occur: `TTriggerOnCardFired` (the card's own cooldown completed: the item's main effect), `TTriggerOnItemUsed` (a `Subject` card was used), `TTriggerOnCardCritted`, `TTriggerOnPlayerAttributeChanged` (`AttributeType` with `ChangeType` `Gain` or `Loss`, often `Health`), `TTriggerOnPlayerEnraged`, `TTriggerOnCardPerformedSlow`, `Freeze`, `Haste`, `Burn`, `Poison`, `Heal`, `Regen`, `Shield`, `Damage`, `Destruction`, `Reload` and `OverHeal` (a `Subject` card did that, optionally to a `Target`), `TTriggerOnBeforeCardDestroyed`, `TTriggerOnFightStarted`, `TTriggerOnBeforeItemUsed` (a `Subject` card is about to be used: its text reads "when you use", but it goes off before the card's own abilities), `TTriggerOnCardAttributeChanged` (a `Subject` card's `AttributeChanged`, including the states `Flying`, `Freeze`, `Slow` and `Haste`, with `ChangeType` `Gain` or `Loss`; `PreviousValue` and `CurrentValue` are null in the shop data), `TTriggerOnCardStartedFlying`, `TTriggerOnCardStoppedFlying`, `TTriggerOnCardStartsFlying`, `TTriggerOnPlayerDied` (revives), `TTriggerOnPlayerEnrageEnded`, `TTriggerOnPlayerDamaged`, `TTriggerOnCardCharged`, `TTriggerOnCardDisabled`, `TTriggerOnSandstorm`, and `TTriggerOr` (any of `Triggers`).

**Run-only triggers** never fire in a fight and the engine can skip them: `OnCardSold`, `OnCardPurchased`, `OnCardSelected`, `OnDayStarted`, `OnHourStarted`, `OnEncounter*`, `OnCardUpgraded`, `OnCardQuestCompleted`, `OnCardEnchanted`, `OnCardTransformed`, `OnCardAfterTransform`, `OnCardRepaired`, and `OnFightEnded` (rewards after the fight).

**Actions that matter in a fight**: the player actions in the table above, plus `TActionPlayerModifyAttribute` (`HealthMax`, `PercentDamageReduction`, `HealthRegen`, `Rage`; the rest are economy), `TActionPlayerReviveHeal`, `TActionCardModifyAttribute` (changes a card attribute by `Add`, `Subtract` or `Multiply`, optionally for a `Duration`), `TActionCardFlyingStart`, `FlyingStop` and `FlyingToggle`, `TActionCardDisable`, `TActionCardDestroy`, `TActionCardForceUse`, `TActionCardRepair`, `TActionCardTransform` (`SpawnContext` says into what: `TSpawnFilterTarget` a copy of the Item its `Target` picks, `TSpawnFilterIdList` the card ids listed, `TSpawnFilterQuery` a random card from a pool; `Behaviors` such as `InheritTier` and `InheritEnchantment` say what carries over), `TActionCardEnchant` (`Enchantment`) and `EnchantRandom` (`Enchantments`, a list of `Enchantment` and `Weight`; `PreventOverride`, false throughout the data), each for `UntilEndOfCombat` and counted by `EnchantTargets`, `TActionCardAddTags*`, `TActionCardBeginSandstorm`, and `TActionAnd` (all of `Actions`). An action can carry a `Cost`, such as `TActionCostPlayerAttribute` (spend `Tempo`).

**Run-only actions**: `TActionGameSpawnCards`, `TActionGameDealCards`, `TActionGameReroll`, `TActionGameAddToExclusionSet`, `TActionExitReplacementSet`, `TActionPlayerPortrait*`, and `TActionCardUpgrade`, which mostly fires in shops. No card listens for a transform (`OnCardTransformed`, `OnCardAfterTransform`; checked 2026-12-03).

## Auras
An aura is always on while its prerequisites hold. `TAuraActionCardModifyAttribute` changes a card attribute by `Add`, `Subtract` or `Multiply`; `TAuraActionPlayerModifyAttribute` changes a player attribute, and also has `AdditiveMultiply`, a percent as a fraction (Belt's "+80% Max Health" is 0.8) that multiplies by 1 plus the sum of them; `TAuraActionCardAddTagsList` and `AddTagsBySource` add tags. Auras with `Value`s that read other attributes make attributes depend on each other (Atlatl: cooldown reduced by 1% per point of its own damage), so the engine recomputes them rather than applying them once.

## Targets
| `$type` | Picks |
| :-- | :-- |
| `TTargetCardSelf` | The card itself |
| `TTargetCardSection` | Every card in `TargetSection` (`SelfHand`, `OpponentHand`, `AllHands`, `SelfBoard`, ...), `ExcludeSelf` optional |
| `TTargetCardRandom` | Random cards from a section; how many comes from the action |
| `TTargetCardPositional` | By position from `Origin` (`Self`): `Neighbor`, `LeftCard`, `RightCard`, `AllLeftCards`, `AllRightCards`, with `IncludeOrigin` |
| `TTargetCardXMost` | `LeftMostCard` or `RightMostCard` of a section: the leftmost or rightmost of the cards its `Conditions` and `ExcludeSelf` keep (Fruit Press: "Destroy your leftmost Food"); always `SelfHand` in the data |
| `TTargetCardTriggerSource`, `TTargetCardTriggerTarget` | The card that caused the trigger, or the one it acted on |
| `TTargetPlayerRelative` | `Self` or `Opponent`, relative to the card's owner |
| `TTargetPlayerAbsolute` | `Player`: the human player in a run. In a fight, treat it as the card's owner (inferred) |
| `TTargetPlayer` | `Opponent` or `Both` |

Any target can carry `Conditions` that filter the cards or players it picks.

## Conditions
Card conditions: `TCardConditionalTag` and `HiddenTag` (`Tags` with `Operator` `Any`, `All` or `None`), `Attribute` (`Attribute`, `ComparisonOperator`, `ComparisonValue`), `Size`, `Tier`, `Id`, `Type`, `EnchantmentEligible` (`Enchantment`: the card can take it), `HasEnchantment` (with `Enchantment` null it means no Enchantment: "a non-Enchanted item" is `IsNot` false, "an Enchanted item" `IsNot` true; data: Bedazzler, Covetous Raven, Experimental Garage), `CanCrit`, `Hero`, `PlayerHero`, `TriggerSource`, `AttributeHighest` and `AttributeLowest` (the card with the most or least of an attribute), `SizeLargest`, `SizeSmallest` (these four compare the cards the target's other conditions keep: Jammer's "fastest enemy item" is `AttributeLowest` of `CooldownMax` and with a cooldown; Spices' "your weakest Weapon" names no Weapon, so only cards with some of the attribute count), combined with `TCardConditionalAnd` and `Or`. Most have `IsNot`. `PlayerHero` (`IsSameAsPlayerHero`) compares an Item's `Heroes` with its player's hero: "from your Hero" when they include it, "from another Hero" when they name another and not `Common` (Replicator, Space Suit, Sword of Swords, Disguise, Wig Closet, the Skill Jack of All Trades). Player conditions: `TPlayerConditionalAttribute`. Run conditions (`TRunConditional*`) test the day (`CurrentDay` with a `ComparisonOperator`: Coral Armor, Vampire Squid, Birthday Cake, Dandelion Carriage, Coral) or the encounter (`CurrentEncounter` with card conditions: Galactic Translator, "at a Merchant").

Comparison operators: `Equal`, `NotEqual`, `GreaterThan`, `GreaterThanOrEqual`, `LessThan`, `LessThanOrEqual`.

## Prerequisites
`TPrerequisiteCardCount` (the `Subject` target picks a number of cards that compares to `Amount`; "has an adjacent Aquatic item" is a positional subject compared `Equal` to 1), `TPrerequisitePlayer` (a player target whose conditions hold), `TPrerequisiteCardAttributeComparator` (two attributes compared), and `TPrerequisiteRun` (a run condition in `Conditions`: the day, which a Fight reads from the Build, or the encounter, which is never another one in a Fight).

## Values
| `$type` | Value |
| :-- | :-- |
| `TFixedValue` | `Value`; a missing `Value` is 0 |
| `TReferenceValueCardAttribute` | `AttributeType` of the `Target` card. A null target is each card an attribute change or aura lands on (Eagle Sigil: "your items gain Damage equal to their Crit Chance"; Streaming Setup; Sunderer); every null target in the data is in one. Elsewhere it would be the card itself |
| `TReferenceValuePlayerAttribute` | `AttributeType` of the `Target` player |
| `TReferenceValueCardCount`, `UniqueCardCount` | How many cards the `Target` picks |
| `TReferenceValueCardTagCount` | How many different tags (Types) the target cards have between them; every one in the data is `Distinct` |
| `TReferenceValueCardAttributeAggregate` | The sum of an attribute over the target cards |
| `TReferenceValueAttributeChange` | How much the attribute changed in the trigger that fired |
| `TReferenceValueCardAttributeUnscaled` | Read like `TReferenceValueCardAttribute`: the attribute as it is now, what auras add included (owner ruling; Atlas Stone, "Double this item's Damage") |
| `TReferenceValuePlayerAttributeUnscaled` | Unknown: a player attribute, as in "double your Max Health" (Windmill, Shrinking Potion, Needler, Wild Bear). The ruling above was about card attributes, so the engine still reports it |
| `TRangeValue` | A random value from `MinValue` to `MaxValue` |

Reference values can carry a `DefaultValue` and a `Modifier` `{ModifyMode, Value, ShouldRound}`, where `ModifyMode` is `Multiply`, `Add`, `Subtract` or `Divide`, applied after reading the reference.

Durations: `TDeterminantDuration` `UntilEndOfCombat`, `UntilEndOfDay` or `UntilEndOfHour`, or `TCombatDuration` `DurationInMs`. A null duration on `TActionCardModifyAttribute` is permanent; in a single fight that is the same as until the end of combat.

## Monsters
`monsters` rows hold a `Player`: `Attributes` (`HealthMax`, `Level`, `RageMax`, `EnragedDurationMax`), `Hand.Items` (each a `TemplateId`, `Tier`, `EnchantmentType` and `SocketId` from `Socket_0` to `Socket_9`, the item's leftmost socket), `Skills` (`TemplateId`, `Tier`), and `Socket.Effects` (bonuses tied to sockets). `Hand.UnlockedSlots` is a bit mask of open sockets (252 is sockets 2 to 7). 17 of 1,047 monster items name a template missing from `cards`, and 8 placements overlap or run past socket 9; the importer should skip and report both. The combat encounters in `cards` (`TCardEncounterCombat`) name a monster through `CombatantType.MonsterTemplateId` and `Level`, and say whether `SandstormEnabled` is set.

## Combat constants
`game_modes` holds one row, "Base GameMode". Its combat fields (data, with the meaning inferred):
- `CritPercentMultiplier`: 200, so a crit doubles the amount.
- `CombatSimEffectDelay`: 250 ms, the gap between the hits of a multicast (bazaardb.gg).
- `BurnDecrementByAsPercentage`: 3, presumably the share of Burn lost on each tick.
- `Sandstorm`: `CountdownStartTime` 20000 and `CountdownDuration` 10000, so the storm starts at 30 s. It then ticks every `BaseTickRate` 250 ms, each tick 10 ms (`TickRateDecrement`) faster down to `TickRateFloor` 150 ms, dealing `BaseDamage` 1 a hit until the gap reaches its floor (10 hits), then `AdditiveScalar` 2 more on each hit. That curve reproduces bazaardb.gg's sandstorm table exactly (inferred).
- `NumCarpetSocketsUnlockPerLevel`: 2 board sockets per level; a full board has 10.

`level_ups` gives `HealthIncrease` per level: 100, 150, 200, 250, 300, 350, 450, 500, 600 and 700 for levels 1 to 10, then 800 a level up to 30. The starting health of a hero isn't in the data.

## Run content
A Fight only sees a Board, Skills and player attributes, but a run changes them in ways the Build has to capture. On 2026-12-02 `cards` also held (data; counts are all rows, of which `Always` spawn in runs):
- **Events**: 561 `TCardEncounterEvent` (107 `Always`), each offering choices that are 647 `TCardEncounterStep` cards (104 `Always`). A step's abilities say what the choice does. By count: transform an Item (693 abilities), deal or spawn cards (249), gain Experience (53) or Gold (36), raise max Health (`TActionPlayerModifyAttribute` `HealthMax`, 14), permanently change an Item's attribute (`TActionCardModifyAttribute`: `CritChance` 14, `FlatCooldownReduction` 10, `ShieldApplyAmount` 9, `DamageAmount` 9, `HealAmount` 8, `PoisonApplyAmount` 7, `PercentCooldownReduction` 6, `BurnApplyAmount` 6, `RegenApplyAmount` 6), upgrade an Item (22), add tags (24), enchant an Item (17), raise `HealthRegen` (2), and set player counters (`Custom_0` to `Custom_13`) that later cards read. No event changes `RageMax`; Items and Skills do (Hydra Tree: 25 less; Blind Fury: more), as do auras on `EnragedDurationMax` (Shortened Rage, Extended Rage, Rage Extender).
- **Socket effects**: `TCardSocketEffect` Stove and Cooler, Jules's fields. Each sits on a board socket and has an aura on `TTargetCardOccupying`, the Item in that socket: Stove adds `Heated`, Cooler adds `Chilled`. Seven `TCardMusicNoteSocketEffect` notes (A to G) work the same way: the matching Item in that socket (Weapon, Slow, Shield, Haste, Heal or Regen, Burn, Tempo) gets a percentage cooldown reduction, and gives Tempo when used if the player has the matching Skill tier.
- **Player effects**: 14 `TCardPlayerEffect` (`GuidOnly`) that every player carries. Most count run events (fights won and lost, weapons bought). "Base Rage Effect" holds the Enrage rule: when you become Enraged, every Board Item's `Slow` and `Freeze` are multiplied by 0. "Base Tempo Gain Cooldown Effect" turns Tempo gain off for players without Tempo cards: Board Items or Skills hidden-tagged `Tempo` or `TempoReference`, or with a `TempoCost` above 0. 5 of the 179 monsters set `TempoGainCooldownMax` in `Player.Attributes`, all to 1000; no other table defines it.
- **Pedestals**: 41 `TCardEncounterPedestal` (enchant or upgrade an Item).

For the simulator these become Build settings rather than simulated events: the player's level and max Health, Rage needed to Enrage, which socket holds which socket effect, permanent changes to Items' attributes, enchantments, and the counters cards read. The owner asked (2026-12-02) that each kind of run effect can be switched on or off for all of its kind at once.

## Not in the data
These rules decide combat but no file holds them. The current rules, where each comes from and which the engine doesn't follow yet are in [combat rules](design-docs/combat-rules.md), which wins where this list differs: the owner settled most on 2026-12-01, and bazaardb.gg's mechanics page (patch 20.3) settled more on 2026-12-02. The list below is the survey's first guess, kept for history:
- **Burn** ticks every 0.5 s for its value (owner), then decays (by `BurnDecrementByAsPercentage` %, at least 1). ~~Shield absorbs Burn at half rate.~~ Superseded: Shield blocks Burn, each point absorbing 2 Burn (bazaardb.gg, owner 2026-12-02), as first guessed.
- **Poison** ticks every 1 s for its value, ignores Shield and doesn't decay.
- **Regen** heals its value every 1 s.
- **Heal** also removes some Burn and Poison (5% has been reported).
- **Shield** absorbs Damage before Health.
- **Haste** doubles the speed at which a cooldown charges, **Slow** halves it, **Freeze** stops it, and Haste and Slow on one item cancel out. **Charge** advances a cooldown by its amount.
- **Crit**: each use rolls once against `CritChance`. ~~A crit multiplies Damage, Heal, Shield, Burn, Poison and Regen alike.~~ The owner first listed Damage, Burn, Poison and Shield, then chose bazaardb.gg's full list on 2026-12-02.
- **Flying**: which effects Flying items resist, and how.
- **Enrage**: when Rage reaches `RageMax` the player is Enraged for `EnragedDurationMax` ms.
- **Lifesteal** (a card attribute, 100 when the Item has it, in its tiers, auras and attribute changes alike; conditions test it against 0): the Item's Damage restores its player's Health by the full Damage, Shield's share included, without cleansing Burn or Poison (owner rulings).
- ~~**Sandstorm damage** ignores Shield, and the fight is lost by whoever reaches 0 Health first; a draw when both do.~~ Superseded: Shield blocks sandstorm damage, and when both players reach 0 Health the active player wins.
- How long a fight may run if no one dies and the sandstorm is off.
