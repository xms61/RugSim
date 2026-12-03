import { describe, expect, it } from 'vitest';
import { type Enchantment, type FightCard, type FightConstants, type FightInput, simulateFight } from './fight';

// An Item's Enchantment, from the card's own `enchantments` map, on fixture Items shaped like the game's JSON
// (docs/GAME_DATA.md): its attributes, abilities, auras and tags join the Item's.

const constants: FightConstants = {
  critPercentMultiplier: 200,
  effectDelayMs: 250,
  burnDecrementPercent: 3,
  sandstorm: {
    startsAtMs: 30000,
    baseTickMs: 250,
    tickDecrementMs: 10,
    tickFloorMs: 150,
    baseDamage: 1,
    damageIncrement: 2,
  },
};

const opponent = { $type: 'TTargetPlayerRelative', TargetMode: 'Opponent' };
const fired = { $type: 'TTriggerOnCardFired' };
const self = { $type: 'TTargetCardSelf', Conditions: null };
const fixed = (value: number) => ({ $type: 'TFixedValue', Value: value });
const damage = { Trigger: fired, Action: { $type: 'TActionPlayerDamage', Target: opponent } };
const withCooldown = {
  $type: 'TCardConditionalAttribute',
  Attribute: 'CooldownMax',
  ComparisonOperator: 'GreaterThan',
  ComparisonValue: fixed(0),
};

/** Enchantments as Cutlass's map in the data writes them (trimmed to what the engine reads). */
const ENCHANTMENTS: Record<string, Enchantment> = {
  Heavy: {
    Attributes: { SlowTargets: 1, SlowAmount: 1000 },
    Abilities: {
      e1: {
        Id: 'e1',
        Trigger: fired,
        ActiveIn: 'HandOnly',
        Action: {
          $type: 'TActionCardSlow',
          Value: null,
          TargetCount: null,
          Target: { $type: 'TTargetCardRandom', TargetSection: 'OpponentHand', Conditions: withCooldown },
        },
        Prerequisites: null,
        Priority: 'Medium',
      },
    },
    Auras: {},
    Tags: [],
    HiddenTags: ['Slow'],
  },
  Obsidian: {
    Attributes: {},
    Abilities: {},
    Auras: {
      e1: {
        Id: 'e1',
        ActiveIn: 'HandAndStash',
        Action: {
          $type: 'TAuraActionCardModifyAttribute',
          AttributeType: 'DamageAmount',
          Operation: 'Multiply',
          Value: fixed(2),
          Target: self,
        },
        Prerequisites: null,
      },
    },
    Tags: [],
    HiddenTags: [],
  },
  // "Burn equal to 10% of this item's Damage".
  Fiery: {
    Attributes: { BurnApplyAmount: 0 },
    Abilities: {
      e1: {
        Id: 'e1',
        Trigger: fired,
        ActiveIn: 'HandOnly',
        Action: { $type: 'TActionPlayerBurnApply', ReferenceValue: null, Target: opponent },
        Prerequisites: null,
        Priority: 'Medium',
      },
    },
    Auras: {
      e2: {
        Id: 'e2',
        ActiveIn: 'HandAndStash',
        Action: {
          $type: 'TAuraActionCardModifyAttribute',
          AttributeType: 'BurnApplyAmount',
          Operation: 'Add',
          Value: {
            $type: 'TReferenceValueCardAttribute',
            AttributeType: 'DamageAmount',
            Target: self,
            DefaultValue: 0,
            Modifier: { ModifyMode: 'Multiply', Value: fixed(0.1), ShouldRound: true },
          },
          Target: self,
        },
        Prerequisites: null,
      },
    },
    Tags: [],
    HiddenTags: ['Burn'],
  },
  // "Heal equal to this item's Shield" (Unibou's Restorative).
  Restorative: {
    Attributes: { HealAmount: 0 },
    Abilities: {
      e1: {
        Id: 'e1',
        Trigger: fired,
        ActiveIn: 'HandOnly',
        Action: {
          $type: 'TActionPlayerHeal',
          ReferenceValue: null,
          Target: { $type: 'TTargetPlayerRelative', TargetMode: 'Self' },
        },
        Prerequisites: null,
        Priority: 'Medium',
      },
    },
    Auras: {
      e2: {
        Id: 'e2',
        ActiveIn: 'HandAndStash',
        Action: {
          $type: 'TAuraActionCardModifyAttribute',
          AttributeType: 'HealAmount',
          Operation: 'Add',
          Value: {
            $type: 'TReferenceValueCardAttribute',
            AttributeType: 'ShieldApplyAmount',
            Target: self,
            DefaultValue: 0,
          },
          Target: self,
        },
        Prerequisites: null,
      },
    },
    Tags: [],
    HiddenTags: ['Heal'],
  },
  // "Haste 2 items 3 second(s)" (Anchor's Turbo).
  Turbo: {
    Attributes: { HasteTargets: 2, HasteAmount: 3000 },
    Abilities: {
      e1: {
        Id: 'e1',
        Trigger: fired,
        ActiveIn: 'HandOnly',
        Action: {
          $type: 'TActionCardHaste',
          Value: null,
          TargetCount: null,
          Target: { $type: 'TTargetCardRandom', TargetSection: 'SelfHand', Conditions: withCooldown },
        },
        Prerequisites: null,
        Priority: 'Medium',
      },
    },
    Auras: {},
    Tags: [],
    HiddenTags: ['Haste'],
  },
};

function card(
  key: string,
  socket: number,
  attributes: Record<string, number>,
  abilities: Record<string, unknown>[],
  extra: Partial<FightCard> = {},
): FightCard {
  return {
    key,
    name: key,
    socket,
    width: 1,
    size: 'Small',
    tier: 'Gold',
    templateId: key,
    attributes,
    abilities: Object.fromEntries(abilities.map((a, i) => [String(i), { Id: String(i), ...a }])),
    abilityIds: abilities.map((_, i) => String(i)),
    enchantments: ENCHANTMENTS,
    ...extra,
  };
}

/** A Weapon that deals 20 every 2 s, with the given Enchantment. */
const blade = (enchantment: string | null, extra: Partial<FightCard> = {}) =>
  card('blade', 0, { CooldownMax: 2000, DamageAmount: 20 }, [damage], { enchantment, ...extra });
/** An enemy Item with a long cooldown, there to be Slowed. */
const target = () => card('target', 0, { CooldownMax: 60000 }, [], { enchantments: {} });

const run = (player: FightCard[], enemy: FightCard[], maxMs = 2000, catalog?: FightInput['catalog']) =>
  simulateFight({
    player: { health: 5000, cards: player },
    enemy: { health: 5000, cards: enemy },
    constants,
    seed: 1,
    maxMs,
    catalog,
  });
const amounts = (result: ReturnType<typeof run>, kind: string) =>
  result.events.filter((e) => e.kind === kind).map((e) => e.amount);

/** "This has +5 Damage while Enchanted", made up to read the Enchantment's name. */
const namedReader: Pick<FightCard, 'auras' | 'auraIds'> = {
  auras: {
    n: {
      Id: 'n',
      Action: {
        $type: 'TAuraActionCardModifyAttribute',
        AttributeType: 'DamageAmount',
        Operation: 'Add',
        Value: fixed(5),
        Target: {
          $type: 'TTargetCardSelf',
          Conditions: { $type: 'TCardConditionalHasEnchantment', Enchantment: null, IsNot: true },
        },
      },
    },
  },
  auraIds: ['n'],
};

describe('an Enchantment', () => {
  it('adds its abilities, with its attributes (Heavy: "Slow an item 1 second(s)")', () => {
    const result = run([blade('Heavy')], [target()]);
    expect(result.unsupported).toEqual([]);
    expect(result.events.filter((e) => e.kind === 'slow').map((e) => [e.t, e.target, e.amount])).toEqual([
      [2000, 'target', 1000],
    ]);
    expect(amounts(result, 'damage')).toEqual([20]);
    expect(result.finalAttributes.blade).toMatchObject({ SlowAmount: 1000, SlowTargets: 1 });
  });

  it('adds its auras (Obsidian: "This has double Damage")', () => {
    const result = run([blade('Obsidian')], []);
    expect(result.unsupported).toEqual([]);
    expect(amounts(result, 'damage')).toEqual([40]);
  });

  it('can add an effect whose amount an aura of its own sets (Fiery: "Burn equal to 10% of this item\'s Damage")', () => {
    const result = run([blade('Fiery')], []);
    expect(result.unsupported).toEqual([]);
    expect(amounts(result, 'burn')).toEqual([2]);
  });

  it('adds its tags, which conditions read', () => {
    // "Your Slow items have +5 Damage", made up to read the hidden tag Heavy adds.
    const reader = card('reader', 1, {}, [], { enchantments: {} });
    reader.auras = {
      a: {
        Id: 'a',
        Action: {
          $type: 'TAuraActionCardModifyAttribute',
          AttributeType: 'DamageAmount',
          Operation: 'Add',
          Value: fixed(5),
          Target: {
            $type: 'TTargetCardSection',
            TargetSection: 'SelfHand',
            Conditions: { $type: 'TCardConditionalHiddenTag', Tags: ['Slow'], Operator: 'Any' },
          },
        },
      },
    };
    reader.auraIds = ['a'];
    expect(run([blade('Heavy'), reader], [target()]).finalAttributes.blade?.DamageAmount).toBe(25);
    expect(run([blade(null), reader], [target()]).finalAttributes.blade?.DamageAmount).toBe(20);
  });

  it('does nothing when the Item has none, whatever it could take', () => {
    const result = run([blade(null)], [target()]);
    expect(result.unsupported).toEqual([]);
    expect(amounts(result, 'damage')).toEqual([20]);
    expect(result.events.filter((e) => e.kind === 'slow')).toEqual([]);
  });

  it('is reported when the card brings no Enchantments to read it from, and conditions still see its name', () => {
    const result = run(
      [blade('Heavy', { enchantments: undefined, auras: namedReader.auras, auraIds: namedReader.auraIds })],
      [target()],
    );
    expect(result.unsupported).toEqual([
      {
        cardKey: 'blade',
        ability: 'enchantment',
        reason: 'what the Enchantment Heavy does needs the card’s Enchantments (FightCard.enchantments)',
      },
    ]);
    expect(result.events.filter((e) => e.kind === 'slow')).toEqual([]);
    expect(result.finalAttributes.blade?.DamageAmount).toBe(25);
  });

  it('is reported when the card can’t take it, and conditions still see its name', () => {
    const result = run([blade('Golden', { auras: namedReader.auras, auraIds: namedReader.auraIds })], [target()]);
    expect(result.unsupported).toEqual([
      { cardKey: 'blade', ability: 'enchantment', reason: 'the card can’t take the Enchantment Golden' },
    ]);
    expect(result.finalAttributes.blade?.DamageAmount).toBe(25);
  });

  it('is reported when it sets an attribute the Item has at another value, keeping the Item’s (Anchor with Turbo)', () => {
    // "When you use an adjacent item, this is Hasted for 2 second(s)": its own Haste reads HasteAmount too.
    const anchor = card('anchor', 0, { CooldownMax: 4000, HasteAmount: 2000, HasteTargets: 1 }, [], {
      enchantment: 'Turbo',
    });
    const result = run([anchor], []);
    expect(result.unsupported).toEqual([
      {
        cardKey: 'anchor',
        ability: 'enchantment',
        reason:
          'the Enchantment Turbo sets HasteAmount and HasteTargets, which the Item has at another value or an aura changes: an Enchantment’s own numbers are not simulated yet',
      },
    ]);
    expect(result.finalAttributes.anchor).toMatchObject({ HasteAmount: 2000, HasteTargets: 1 });
  });

  it('is reported when it sets an attribute the Item has at the same value but an aura changes it (Unibou with Restorative)', () => {
    // "When you Enrage, Heal equal to this item's Shield": its own aura adds the Shield to HealAmount, and so does
    // Restorative's, so one attribute would hold both and double each Heal.
    const unibou = card('unibou', 0, { CooldownMax: 4000, ShieldApplyAmount: 30, HealAmount: 0 }, [], {
      enchantment: 'Restorative',
    });
    unibou.auras = { 2: Object.values(ENCHANTMENTS.Restorative?.Auras ?? {})[0] };
    unibou.auraIds = ['2'];
    const result = run([unibou], []);
    expect(result.unsupported).toEqual([
      {
        cardKey: 'unibou',
        ability: 'enchantment',
        reason:
          'the Enchantment Restorative sets HealAmount, which the Item has at another value or an aura changes: an Enchantment’s own numbers are not simulated yet',
      },
    ]);
  });

  it('is not reported when it sets an attribute the Item has at the same value (Chains with Heavy)', () => {
    const chains = card('chains', 0, { CooldownMax: 2000, SlowAmount: 1000, SlowTargets: 1 }, [], {
      enchantment: 'Heavy',
    });
    const result = run([chains], [target()]);
    expect(result.unsupported).toEqual([]);
    expect(result.events.filter((e) => e.kind === 'slow').map((e) => e.amount)).toEqual([1000]);
  });
});

describe('an Enchantment through a transform', () => {
  const left = { $type: 'TTargetCardPositional', Origin: 'Self', TargetMode: 'LeftCard', IncludeOrigin: false };
  const spawn = (filter: Record<string, unknown>) => ({
    $type: 'TSpawnContextQuery',
    Groups: [{ $type: 'TSpawnGroup', Filters: [filter], SelectionMethod: 'Random', Limit: fixed(1) }],
    SelectionMethod: 'Random',
    Limit: fixed(1),
    Behaviors: [{ $type: 'TSpawnBehaviorInheritTier', Inherits: true }],
  });
  const transform = (to: unknown, spawnContext: unknown) => ({
    Trigger: fired,
    Action: {
      $type: 'TActionCardTransform',
      Target: to,
      SpawnContext: spawnContext,
      Duration: { $type: 'TDeterminantDuration', DurationType: 'UntilEndOfCombat' },
    },
  });

  it('works in a copy once, not twice (Mirror copying an Obsidian Item)', () => {
    const mirror = card('mirror', 1, { CooldownMax: 1000 }, [
      transform(self, spawn({ $type: 'TSpawnFilterTarget', Target: left })),
    ]);
    const result = run([blade('Obsidian', { attributes: { CooldownMax: 60000, DamageAmount: 20 } }), mirror], [], 3000);
    expect(result.unsupported).toEqual([]);
    // Mirror becomes the Obsidian blade at 1 s: 20 doubled, not doubled twice.
    expect(result.events.find((e) => e.kind === 'transform')?.into?.enchantment).toBe('Obsidian');
    expect(result.finalAttributes.mirror?.DamageAmount).toBe(40);
  });

  it('works in the card it becomes, where that card can take it (a named card keeping Obsidian)', () => {
    const FORM = 'form-card';
    const form = (tier: string): FightCard =>
      card('form', 0, { CooldownMax: 1000, DamageAmount: 7 }, [damage], { templateId: FORM, tier });
    const infector = card('infector', 0, { CooldownMax: 1000, AmmoMax: 1 }, [
      transform(
        { $type: 'TTargetCardRandom', TargetSection: 'OpponentHand' },
        spawn({ $type: 'TSpawnFilterIdList', Ids: [FORM] }),
      ),
    ]);
    const catalog: FightInput['catalog'] = (id, tier) => (id === FORM ? form(tier) : undefined);
    const victim = blade('Obsidian', { attributes: { CooldownMax: 60000, DamageAmount: 20 } });
    const result = run([victim], [infector], 2000, catalog);
    expect(result.unsupported).toEqual([]);
    expect(result.finalAttributes.blade?.DamageAmount).toBe(14);
    // Where the new card can't take the Enchantment, it is lost (bazaardb: kept "where it can").
    const plain: FightInput['catalog'] = (id, tier) => (id === FORM ? { ...form(tier), enchantments: {} } : undefined);
    const lost = run([victim], [infector], 2000, plain);
    expect(lost.unsupported).toEqual([]);
    expect(lost.finalAttributes.blade?.DamageAmount).toBe(7);
    expect(lost.events.find((e) => e.kind === 'transform')?.into?.enchantment).toBeNull();
  });
});
