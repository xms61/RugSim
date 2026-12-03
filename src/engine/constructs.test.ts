import { describe, expect, it } from 'vitest';
import { type FightCard, type FightConstants, simulateFight } from './fight';

// One small fixture per condition, value, prerequisite and section kind the engine reads (docs/GAME_DATA.md).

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

const fixed = (value: number) => ({ $type: 'TFixedValue', Value: value });
const selfCard = { $type: 'TTargetCardSelf', Conditions: null };
const section = (name: string, conditions: unknown = null) => ({
  $type: 'TTargetCardSection',
  TargetSection: name,
  ExcludeSelf: true,
  Conditions: conditions,
});
const fired = { $type: 'TTriggerOnCardFired' };
const opponent = { $type: 'TTargetPlayerRelative', TargetMode: 'Opponent' };

function card(key: string, extra: Partial<FightCard>): FightCard {
  return { key, name: key, socket: 0, width: 1, attributes: {}, abilities: {}, abilityIds: [], ...extra };
}

const damage = { '0': { Id: '0', Trigger: fired, Action: { $type: 'TActionPlayerDamage', Target: opponent } } };
const shield = { '0': { Id: '0', Trigger: fired, Action: { $type: 'TActionPlayerShieldApply' } } };

/** sword: Small Gold Weapon, enchanted Fiery, deals Damage. pan: Medium Bronze Tool and Kitchen, gives Shield.
 *  charm: Small Silver Tool, does nothing. */
const board = (): FightCard[] => [
  card('sword', {
    socket: 0,
    size: 'Small',
    tier: 'Gold',
    tags: ['Weapon'],
    hiddenTags: ['Damage'],
    templateId: 'tpl-sword',
    enchantment: 'Fiery',
    // An Enchantment with no effects: only its name matters to these conditions.
    enchantments: { Fiery: {} },
    attributes: { CooldownMax: 5000, DamageAmount: 10 },
    abilities: damage,
    abilityIds: ['0'],
  }),
  card('pan', {
    socket: 1,
    width: 2,
    size: 'Medium',
    tier: 'Bronze',
    tags: ['Tool', 'Kitchen'],
    hiddenTags: ['Shield'],
    templateId: 'tpl-pan',
    attributes: { CooldownMax: 5000, ShieldApplyAmount: 10 },
    abilities: shield,
    abilityIds: ['0'],
  }),
  card('charm', { socket: 3, size: 'Small', tier: 'Silver', tags: ['Tool'], templateId: 'tpl-charm' }),
];

const spotlight = (aura: Record<string, unknown>) =>
  card('spot', { socket: 4, auras: { '0': { Id: '0', ...aura } }, auraIds: ['0'] });

const plusFive = (target: unknown, extra: Record<string, unknown> = {}) => ({
  Action: {
    $type: 'TAuraActionCardModifyAttribute',
    AttributeType: 'DamageAmount',
    Operation: 'Add',
    Value: fixed(5),
    Target: target,
  },
  ...extra,
});

const run = (cards: FightCard[], health = 1000) =>
  simulateFight({ player: { health, cards }, enemy: { health: 1000, cards: [] }, constants, seed: 1, maxMs: 1000 });

/** The cards the +5 Damage spotlight reached. */
function lit(condition: unknown): string[] {
  const result = run([...board(), spotlight(plusFive(section('SelfHand', condition)))]);
  expect(result.unsupported).toEqual([]);
  return ['sword', 'pan', 'charm'].filter((key) => {
    const base = key === 'sword' ? 10 : 0;
    return result.finalAttributes[key]?.DamageAmount === base + 5;
  });
}

describe('card conditions', () => {
  it.each([
    ['a tag, any of', { $type: 'TCardConditionalTag', Tags: ['Weapon', 'Kitchen'], Operator: 'Any' }, ['sword', 'pan']],
    ['a tag, all of', { $type: 'TCardConditionalTag', Tags: ['Tool', 'Kitchen'], Operator: 'All' }, ['pan']],
    ['a tag, none of', { $type: 'TCardConditionalTag', Tags: ['Weapon'], Operator: 'None' }, ['pan', 'charm']],
    ['a hidden tag', { $type: 'TCardConditionalHiddenTag', Tags: ['Shield'], Operator: 'Any' }, ['pan']],
    [
      'an attribute',
      {
        $type: 'TCardConditionalAttribute',
        Attribute: 'DamageAmount',
        ComparisonOperator: 'GreaterThan',
        ComparisonValue: fixed(0),
      },
      ['sword'],
    ],
    ['a size', { $type: 'TCardConditionalSize', Sizes: ['Medium'] }, ['pan']],
    ['a tier', { $type: 'TCardConditionalTier', Tiers: ['Gold'] }, ['sword']],
    ['an id', { $type: 'TCardConditionalId', Id: 'tpl-pan' }, ['pan']],
    // The data writes "a non-Enchanted item" as no Enchantment (Bedazzler, Lightstick) and "an Enchanted item" as
    // that turned around (Covetous Raven, Experimental Garage's "enemy Enchanted items").
    ['no enchantment', { $type: 'TCardConditionalHasEnchantment', Enchantment: null, IsNot: false }, ['pan', 'charm']],
    ['any enchantment', { $type: 'TCardConditionalHasEnchantment', Enchantment: null, IsNot: true }, ['sword']],
    ['a named enchantment it has', { $type: 'TCardConditionalHasEnchantment', Enchantment: 'Fiery' }, ['sword']],
    ['a named enchantment', { $type: 'TCardConditionalHasEnchantment', Enchantment: 'Icy' }, []],
    ['can crit', { $type: 'TCardConditionalCanCrit' }, ['sword', 'pan']],
    [
      'and',
      {
        $type: 'TCardConditionalAnd',
        Conditions: [
          { $type: 'TCardConditionalTag', Tags: ['Tool'], Operator: 'Any' },
          { $type: 'TCardConditionalSize', Sizes: ['Small'] },
        ],
      },
      ['charm'],
    ],
    [
      'or',
      {
        $type: 'TCardConditionalOr',
        Conditions: [
          { $type: 'TCardConditionalTag', Tags: ['Weapon'], Operator: 'Any' },
          { $type: 'TCardConditionalTier', Tiers: ['Silver'] },
        ],
      },
      ['sword', 'charm'],
    ],
    ['is not', { $type: 'TCardConditionalTag', Tags: ['Weapon'], Operator: 'Any', IsNot: true }, ['pan', 'charm']],
    [
      'an attribute the card lacks, read at its default',
      {
        $type: 'TCardConditionalAttribute',
        Attribute: 'Multicast',
        ComparisonOperator: 'Equal',
        ComparisonValue: fixed(1),
      },
      ['sword', 'pan', 'charm'],
    ],
  ])('test %s', (_name, condition, expected) => {
    expect(lit(condition)).toEqual(expected);
  });
});

describe('values', () => {
  const readValue = (value: unknown, cards = board(), health = 1000) => {
    const aura = {
      Action: {
        $type: 'TAuraActionCardModifyAttribute',
        AttributeType: 'Custom_0',
        Operation: 'Add',
        Value: value,
        Target: selfCard,
      },
    };
    const result = run([...cards, spotlight(aura)], health);
    expect(result.unsupported).toEqual([]);
    return result.finalAttributes.spot?.Custom_0;
  };

  it('count distinct cards', () => {
    const twins = [...board(), card('sword2', { socket: 5, templateId: 'tpl-sword' })];
    expect(readValue({ $type: 'TReferenceValueUniqueCardCount', Target: section('SelfHand') }, twins)).toBe(3);
  });

  it('sum an attribute over cards', () => {
    expect(
      readValue({
        $type: 'TReferenceValueCardAttributeAggregate',
        AttributeType: 'ShieldApplyAmount',
        Target: section('SelfHand'),
      }),
    ).toBe(10);
  });

  it("read a player's attribute, with a modifier", () => {
    const tenth = { ModifyMode: 'Multiply', Value: fixed(0.1), ShouldRound: false };
    const value = {
      $type: 'TReferenceValuePlayerAttribute',
      AttributeType: 'HealthMax',
      Target: { $type: 'TTargetPlayerRelative', TargetMode: 'Self' },
      Modifier: tenth,
    };
    expect(readValue(value, board(), 400)).toBe(40);
  });

  it('subtract in an aura', () => {
    const aura = {
      Action: {
        $type: 'TAuraActionCardModifyAttribute',
        AttributeType: 'DamageAmount',
        Operation: 'Subtract',
        Value: fixed(4),
        Target: section('SelfHand'),
      },
    };
    expect(run([...board(), spotlight(aura)]).finalAttributes.sword?.DamageAmount).toBe(6);
  });
});

describe('prerequisites', () => {
  it('hold while a player condition does', () => {
    const hurt = {
      $type: 'TPrerequisitePlayer',
      Subject: {
        $type: 'TTargetPlayerRelative',
        TargetMode: 'Self',
        Conditions: {
          $type: 'TPlayerConditionalAttribute',
          Attribute: 'Health',
          ComparisonOperator: 'LessThan',
          ComparisonValue: fixed(500),
        },
      },
    };
    const aura = plusFive(section('SelfHand'), { Prerequisites: [hurt] });
    expect(run([...board(), spotlight(aura)], 1000).finalAttributes.sword?.DamageAmount).toBe(10);
    expect(run([...board(), spotlight(aura)], 400).finalAttributes.sword?.DamageAmount).toBe(15);
  });

  it('gate an ability, not only an aura', () => {
    const twoWeapons = {
      $type: 'TPrerequisiteCardCount',
      Subject: {
        ...section('SelfHand', { $type: 'TCardConditionalTag', Tags: ['Weapon'], Operator: 'Any' }),
        ExcludeSelf: false,
      },
      Comparison: 'GreaterThanOrEqual',
      Amount: 2,
    };
    const gated = (key: string, socket: number) =>
      card(key, {
        socket,
        tags: ['Weapon'],
        attributes: { CooldownMax: 1000, DamageAmount: 10 },
        abilities: { '0': { ...damage['0'], Prerequisites: [twoWeapons] } },
        abilityIds: ['0'],
      });
    expect(run([gated('a', 0)]).byCard.a?.damage).toBe(0);
    expect(run([gated('a', 0), gated('b', 1)]).byCard.a?.damage).toBe(10);
  });
});

describe('sections', () => {
  const charger = (sectionName: string) =>
    card('charger', {
      socket: 1,
      attributes: { CooldownMax: 1000, ChargeAmount: 1000, ChargeTargets: 5 },
      abilities: {
        '0': {
          Id: '0',
          Trigger: fired,
          Action: { $type: 'TActionCardCharge', Target: { $type: 'TTargetCardRandom', TargetSection: sectionName } },
        },
      },
      abilityIds: ['0'],
    });
  const slow = (key: string, socket: number) =>
    card(key, { socket, attributes: { CooldownMax: 60000, DamageAmount: 1 }, abilities: damage, abilityIds: ['0'] });

  it('reach only the neighbours for SelfNeighbors, and nothing in the stash', () => {
    const cards = [slow('left', 0), charger('SelfNeighbors'), slow('right', 2), slow('far', 4)];
    const result = simulateFight({
      player: { health: 1000, cards },
      enemy: { health: 1000, cards: [] },
      constants,
      seed: 1,
      maxMs: 1000,
    });
    expect(
      result.events
        .filter((e) => e.kind === 'charge')
        .map((e) => e.target)
        .sort(),
    ).toEqual(['left', 'right']);
    const stash = simulateFight({
      player: { health: 1000, cards: [slow('left', 0), charger('SelfStash')] },
      enemy: { health: 1000, cards: [] },
      constants,
      seed: 1,
      maxMs: 1000,
    });
    expect(stash.events.filter((e) => e.kind === 'charge')).toEqual([]);
  });

  it('report a section the engine does not know', () => {
    const result = run([charger('AbsolutePlayerSkills')]);
    expect(result.unsupported).toEqual([
      { cardKey: 'charger', ability: '0', reason: 'section AbsolutePlayerSkills is not simulated yet' },
    ]);
  });
});

describe('attributes the engine does not read', () => {
  it('are reported in auras and conditions instead of silently doing nothing', () => {
    // "This does not charge naturally unless you are Enraged" (Tree Club), which the engine doesn't read yet.
    const disabled = {
      Action: {
        $type: 'TAuraActionCardModifyAttribute',
        AttributeType: 'CooldownDisabled',
        Operation: 'Add',
        Value: fixed(1),
        Target: selfCard,
      },
    };
    const hasted = plusFive(
      section('SelfHand', {
        $type: 'TCardConditionalAttribute',
        Attribute: 'Haste',
        ComparisonOperator: 'GreaterThan',
        ComparisonValue: fixed(0),
      }),
    );
    const cards = [
      card('a', { auras: { '0': { Id: '0', ...disabled } }, auraIds: ['0'] }),
      card('b', { socket: 1, auras: { '0': { Id: '0', ...hasted } }, auraIds: ['0'] }),
    ];
    expect(run(cards).unsupported).toEqual([
      { cardKey: 'a', ability: 'aura 0', reason: 'aura on attribute CooldownDisabled is not simulated yet' },
      { cardKey: 'b', ability: 'aura 0', reason: 'attribute Haste is not simulated yet' },
    ]);
  });
});

describe('aura edge cases', () => {
  it('reports, once, auras that never settle', () => {
    const grow = {
      Action: {
        $type: 'TAuraActionCardModifyAttribute',
        AttributeType: 'DamageAmount',
        Operation: 'Add',
        Value: { $type: 'TReferenceValueCardAttribute', AttributeType: 'DamageAmount', Target: selfCard },
        Target: selfCard,
      },
    };
    const result = simulateFight({
      player: {
        health: 1000,
        cards: [
          card('grow', { attributes: { DamageAmount: 1 }, auras: { '0': { Id: '0', ...grow } }, auraIds: ['0'] }),
        ],
      },
      enemy: { health: 1000, cards: [] },
      constants,
      seed: 1,
      maxMs: 200,
    });
    expect(result.unsupported).toEqual([
      {
        cardKey: 'grow',
        ability: 'auras',
        reason: 'the auras on these Boards did not settle after 8 passes, so some values may be off',
      },
    ]);
  });

  it('adds to max Health before multiplying it, whatever order the auras come in', () => {
    const health = (operation: string, value: number) => ({
      Id: operation,
      Action: {
        $type: 'TAuraActionPlayerModifyAttribute',
        AttributeType: 'HealthMax',
        Operation: operation,
        Value: fixed(value),
        Target: { $type: 'TTargetPlayerRelative', TargetMode: 'Self' },
      },
    });
    const heart = card('heart', {
      auras: { '0': health('Multiply', 2), '1': health('Add', 100) },
      auraIds: ['0', '1'],
    });
    expect(run([heart], 100).final.player.health).toBe(400);
  });

  it('counts an Item with a cooldown as able to crit from any of its abilities, even one not simulated yet', () => {
    const odd = card('odd', {
      attributes: { CooldownMax: 60000, DamageAmount: 10 },
      abilities: {
        '0': {
          Id: '0',
          Trigger: { $type: 'TTriggerOnPlayerDied' },
          Action: { $type: 'TActionPlayerDamage', Target: opponent },
        },
      },
      abilityIds: ['0'],
    });
    const result = run([odd, spotlight(plusFive(section('SelfHand', { $type: 'TCardConditionalCanCrit' })))]);
    expect(result.finalAttributes.odd?.DamageAmount).toBe(15);
  });
});
