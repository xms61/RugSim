import { describe, expect, it } from 'vitest';
import { type FightCard, type FightConstants, simulateFight } from './fight';

// Auras, conditions and prerequisites on fixture Items shaped like the game's JSON (docs/GAME_DATA.md).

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
const selfCard = { $type: 'TTargetCardSelf', Conditions: null };
const fixed = (value: number) => ({ $type: 'TFixedValue', Value: value });
const weapons = { $type: 'TCardConditionalTag', Tags: ['Weapon'], Operator: 'Any' };
const mySection = (conditions: unknown = null) => ({
  $type: 'TTargetCardSection',
  TargetSection: 'SelfHand',
  Conditions: conditions,
});

interface Spec {
  socket?: number;
  attributes?: Record<string, number>;
  tags?: string[];
  auras?: Record<string, unknown>[];
  hits?: boolean;
}

function card(key: string, spec: Spec): FightCard {
  const abilities: Record<string, unknown> = {};
  if (spec.hits) {
    abilities['0'] = {
      Id: '0',
      Trigger: { $type: 'TTriggerOnCardFired' },
      Action: { $type: 'TActionPlayerDamage', Target: opponent },
    };
  }
  const auras: Record<string, unknown> = {};
  (spec.auras ?? []).forEach((aura, i) => {
    auras[String(i)] = { Id: String(i), ...aura };
  });
  return {
    key,
    name: key,
    socket: spec.socket ?? 0,
    width: 1,
    attributes: spec.attributes ?? {},
    abilities,
    abilityIds: Object.keys(abilities),
    auras,
    auraIds: Object.keys(auras),
    tags: spec.tags ?? [],
  };
}

const modify = (attribute: string, operation: string, value: unknown, target: unknown = selfCard, extra = {}) => ({
  Action: {
    $type: 'TAuraActionCardModifyAttribute',
    AttributeType: attribute,
    Operation: operation,
    Value: value,
    Target: target,
  },
  ...extra,
});

const run = (player: FightCard[], maxMs: number, enemy: FightCard[] = [], health = 1000) =>
  simulateFight({
    player: { health, cards: player },
    enemy: { health: 100000, cards: enemy },
    constants,
    seed: 1,
    maxMs,
  });

describe('auras', () => {
  it('change the Item they target for as long as they hold', () => {
    const twin = card('twin', {
      hits: true,
      attributes: { CooldownMax: 2000, DamageAmount: 10 },
      auras: [modify('Multicast', 'Add', fixed(1))],
    });
    // Multicast 2 from the aura: two hits, each a use (bazaardb).
    expect(run([twin], 2500).byCard.twin).toMatchObject({ uses: 2, damage: 20 });
  });

  it('reach every Item in a section that matches their conditions', () => {
    const rack = card('rack', { socket: 2, auras: [modify('DamageAmount', 'Add', fixed(5), mySection(weapons))] });
    const sword = card('sword', {
      socket: 0,
      hits: true,
      tags: ['Weapon'],
      attributes: { CooldownMax: 1000, DamageAmount: 10 },
    });
    const pan = card('pan', {
      socket: 1,
      hits: true,
      tags: ['Tool'],
      attributes: { CooldownMax: 1000, DamageAmount: 10 },
    });
    const result = run([sword, pan, rack], 1000);
    expect([result.byCard.sword?.damage, result.byCard.pan?.damage]).toEqual([15, 10]);
  });

  it('add before they multiply', () => {
    const blade = card('blade', {
      hits: true,
      attributes: { CooldownMax: 1000, DamageAmount: 10 },
      auras: [modify('DamageAmount', 'Multiply', fixed(2)), modify('DamageAmount', 'Add', fixed(5))],
    });
    expect(run([blade], 1000).byCard.blade?.damage).toBe(30);
  });

  it('shorten cooldowns by percent and by a flat amount', () => {
    const quick = card('quick', {
      hits: true,
      attributes: { CooldownMax: 4000, DamageAmount: 1 },
      auras: [modify('PercentCooldownReduction', 'Add', fixed(50))],
    });
    const flat = card('flat', {
      socket: 1,
      hits: true,
      attributes: { CooldownMax: 4000, DamageAmount: 1 },
      auras: [modify('FlatCooldownReduction', 'Add', fixed(1000))],
    });
    const uses = (key: string, result: ReturnType<typeof run>) =>
      result.events.filter((e) => e.kind === 'use' && e.cardKey === key).map((e) => e.t);
    const result = run([quick, flat], 4000);
    expect(uses('quick', result)).toEqual([2000, 4000]);
    expect(uses('flat', result)).toEqual([3000]);
  });

  it('read their amount from the Item, count cards, and check the target with conditions', () => {
    const counter = {
      $type: 'TReferenceValueCardCount',
      Target: mySection(weapons),
      DefaultValue: 0,
      Modifier: { ModifyMode: 'Multiply', Value: fixed(2), ShouldRound: false },
    };
    const banner = card('banner', {
      socket: 1,
      attributes: { Custom_0: 8 },
      auras: [
        modify('DamageAmount', 'Add', counter, {
          $type: 'TTargetCardPositional',
          Origin: 'Self',
          TargetMode: 'LeftCard',
          Conditions: weapons,
        }),
        modify(
          'DamageAmount',
          'Add',
          {
            $type: 'TReferenceValueCardAttribute',
            AttributeType: 'Custom_0',
            Target: selfCard,
            DefaultValue: 0,
            Modifier: null,
          },
          { $type: 'TTargetCardPositional', Origin: 'Self', TargetMode: 'RightCard', Conditions: weapons },
        ),
      ],
    });
    const left = card('left', {
      socket: 0,
      hits: true,
      tags: ['Weapon'],
      attributes: { CooldownMax: 1000, DamageAmount: 10 },
    });
    const right = card('right', {
      socket: 2,
      hits: true,
      tags: ['Tool'],
      attributes: { CooldownMax: 1000, DamageAmount: 10 },
    });
    const result = run([left, banner, right], 1000);
    // One Weapon on the Board: left gets +2; right is not a Weapon, so its +8 doesn't apply.
    expect([result.byCard.left?.damage, result.byCard.right?.damage]).toEqual([12, 10]);
  });

  it('hold only while their prerequisites do', () => {
    const atLeastTwoWeapons = {
      $type: 'TPrerequisiteCardCount',
      Subject: mySection(weapons),
      Comparison: 'GreaterThanOrEqual',
      Amount: 2,
    };
    const drill = (key: string, socket: number) =>
      card(key, {
        socket,
        hits: true,
        tags: ['Weapon'],
        attributes: { CooldownMax: 1000, DamageAmount: 10 },
        auras: [modify('DamageAmount', 'Add', fixed(10), selfCard, { Prerequisites: [atLeastTwoWeapons] })],
      });
    expect(run([drill('a', 0)], 1000).byCard.a?.damage).toBe(10);
    expect(run([drill('a', 0), drill('b', 1)], 1000).byCard.a?.damage).toBe(20);
  });

  it('raise max Health from a player aura before the Fight starts', () => {
    const heart = card('heart', {
      auras: [
        {
          Action: {
            $type: 'TAuraActionPlayerModifyAttribute',
            AttributeType: 'HealthMax',
            Operation: 'Add',
            Value: fixed(100),
            Target: { $type: 'TTargetPlayerRelative', TargetMode: 'Self' },
          },
        },
      ],
    });
    expect(run([heart], 50, [], 100).final.player.health).toBe(200);
  });

  it('are reported when they use something not simulated yet', () => {
    const odd = card('odd', {
      auras: [
        modify('DamageAmount', 'Add', fixed(1), selfCard, { Prerequisites: [{ $type: 'TPrerequisiteRun' }] }),
        modify('DamageAmount', 'Add', { $type: 'TReferenceValueCardAttributeUnscaled', Target: selfCard }),
        modify('DamageAmount', 'Add', fixed(1), mySection({ $type: 'TCardConditionalTriggerSource', IsNot: false })),
      ],
    });
    expect(run([odd], 50).unsupported).toEqual([
      { cardKey: 'odd', ability: 'aura 0', reason: 'prerequisite TPrerequisiteRun is not simulated yet' },
      { cardKey: 'odd', ability: 'aura 1', reason: 'value TReferenceValueCardAttributeUnscaled is not simulated yet' },
      {
        cardKey: 'odd',
        ability: 'aura 2',
        reason: 'the Item that set this off is only known to triggers that name one',
      },
    ]);
  });
});

describe('target conditions on actions', () => {
  it('pick only matching cards', () => {
    const freezer = card('freezer', { attributes: { CooldownMax: 50, FreezeAmount: 90000, FreezeTargets: 1 } });
    freezer.abilities['0'] = {
      Id: '0',
      Trigger: { $type: 'TTriggerOnCardFired' },
      Action: {
        $type: 'TActionCardFreeze',
        Target: { $type: 'TTargetCardRandom', TargetSection: 'OpponentHand', Conditions: weapons },
      },
    };
    freezer.abilityIds = ['0'];
    const sword = card('sword', {
      socket: 0,
      hits: true,
      tags: ['Weapon'],
      attributes: { CooldownMax: 4000, DamageAmount: 1 },
    });
    const pan = card('pan', {
      socket: 1,
      hits: true,
      tags: ['Tool'],
      attributes: { CooldownMax: 4000, DamageAmount: 1 },
    });
    const result = run([sword, pan], 4000, [freezer]);
    expect([result.byCard.sword?.uses, result.byCard.pan?.uses]).toEqual([0, 1]);
  });
});
