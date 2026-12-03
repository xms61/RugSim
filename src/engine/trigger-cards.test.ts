import { describe, expect, it } from 'vitest';
import { type FightCard, type FightConstants, simulateFight } from './fight';

// Targets and values that name the Item that set a trigger off (`TTargetCardTriggerSource`) or the Item it was done
// to (`TTargetCardTriggerTarget`), on fixture Items shaped like the game's JSON (docs/GAME_DATA.md).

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
const self = { $type: 'TTargetPlayerRelative', TargetMode: 'Self' };
const fired = { $type: 'TTriggerOnCardFired' };
const started = { $type: 'TTriggerOnFightStarted', CombatType: null };
const fixed = (value: number) => ({ $type: 'TFixedValue', Value: value });
const myBoard = { $type: 'TTargetCardSection', TargetSection: 'SelfHand' };
const source = { $type: 'TTargetCardTriggerSource' };
const target = { $type: 'TTargetCardTriggerTarget' };

function card(
  key: string,
  socket: number,
  attributes: Record<string, number>,
  abilities: Record<string, unknown>[],
  auras: Record<string, unknown>[] = [],
): FightCard {
  return {
    key,
    name: key,
    socket,
    width: 1,
    attributes,
    abilities: Object.fromEntries(abilities.map((a, i) => [String(i), { Id: String(i), ...a }])),
    abilityIds: abilities.map((_, i) => String(i)),
    auras: Object.fromEntries(auras.map((a, i) => [`a${i}`, { Id: `a${i}`, ...a }])),
    auraIds: auras.map((_, i) => `a${i}`),
  };
}

const run = (player: FightCard[], enemy: FightCard[], maxMs: number) =>
  simulateFight({
    player: { health: 1000, cards: player },
    enemy: { health: 1000, cards: enemy },
    constants,
    seed: 1,
    maxMs,
  });
const usesOf = (result: ReturnType<typeof run>, key: string) =>
  result.events.filter((e) => e.kind === 'use' && e.cardKey === key).map((e) => e.t);
const hitter = (key: string, socket: number, cooldown: number, damage = 1) =>
  card(key, socket, { CooldownMax: cooldown, DamageAmount: damage }, [
    { Trigger: fired, Action: { $type: 'TActionPlayerDamage', Target: opponent } },
  ]);

describe('the Item that set a trigger off', () => {
  it('can be targeted: "when an enemy uses an Item, Slow it"', () => {
    const trapvine = card('trapvine', 0, {}, [
      {
        Trigger: {
          $type: 'TTriggerOnItemUsed',
          Subject: { $type: 'TTargetCardSection', TargetSection: 'OpponentHand' },
        },
        Action: { $type: 'TActionCardSlow', Target: source, Value: fixed(1000) },
      },
    ]);
    // Used at 1 s and Slowed 1 s, the 1 s blade charges 0.5 s by 2 s and fires at 2.5 s.
    expect(usesOf(run([trapvine], [hitter('blade', 0, 1000)], 3000), 'blade')).toEqual([1000, 2500]);
  });

  it('can be read: "when your Items deal Damage, Shield equal to its Damage"', () => {
    const anky = card('anky', 1, {}, [
      {
        Trigger: { $type: 'TTriggerOnCardPerformedDamage', Subject: myBoard, Target: null },
        Action: {
          $type: 'TActionPlayerShieldApply',
          Target: self,
          Value: {
            $type: 'TReferenceValueCardAttribute',
            AttributeType: 'DamageAmount',
            Target: source,
            DefaultValue: 0,
          },
        },
      },
    ]);
    expect(run([hitter('blade', 0, 1000, 7), anky], [], 1000).byCard.anky?.shield).toBe(7);
  });
});

describe('the Item a trigger was done to', () => {
  it('can be changed: "when you Slow one of your Items, it gains +5 Damage"', () => {
    const chains = card('chains', 1, { CooldownMax: 1000 }, [
      {
        Trigger: fired,
        Action: {
          $type: 'TActionCardSlow',
          Value: fixed(0),
          Target: { $type: 'TTargetCardPositional', Origin: 'Self', TargetMode: 'LeftCard' },
        },
      },
      {
        Trigger: { $type: 'TTriggerOnCardPerformedSlow', Target: null },
        Action: {
          $type: 'TActionCardModifyAttribute',
          AttributeType: 'DamageAmount',
          Operation: 'Add',
          Value: fixed(5),
          Target: target,
        },
      },
    ]);
    const result = run([hitter('sword', 0, 60000), chains], [], 2000);
    expect([result.finalAttributes.sword?.DamageAmount, result.finalAttributes.chains?.DamageAmount]).toEqual([
      11,
      undefined,
    ]);
  });

  it('can be Repaired: "when one of your Items is destroyed, repair it"', () => {
    const mechanic = card('mechanic', 1, { DestroyImmunity: 1 }, [
      {
        Trigger: { $type: 'TTriggerOnCardDisabled', Subject: myBoard, Source: null },
        Action: { $type: 'TActionCardRepair', Target: target },
      },
    ]);
    const wrecker = card('wrecker', 0, {}, [
      {
        Trigger: started,
        Action: { $type: 'TActionCardDisable', Target: { $type: 'TTargetCardRandom', TargetSection: 'OpponentHand' } },
      },
    ]);
    expect(usesOf(run([hitter('blade', 0, 1000), mechanic], [wrecker], 1000), 'blade')).toEqual([1000]);
  });
});

describe('reporting', () => {
  it('reports the trigger’s Items where no trigger names them', () => {
    const lost = card(
      'lost',
      0,
      {},
      [
        { Trigger: started, Action: { $type: 'TActionCardHaste', Target: source, Value: fixed(1000) } },
        {
          Trigger: { $type: 'TTriggerOnItemUsed', Subject: myBoard },
          Action: { $type: 'TActionCardHaste', Target: target, Value: fixed(1000) },
        },
      ],
      [
        {
          Action: {
            $type: 'TAuraActionCardModifyAttribute',
            AttributeType: 'DamageAmount',
            Operation: 'Add',
            Value: fixed(1),
            Target: source,
          },
        },
      ],
    );
    expect(run([lost], [], 50).unsupported.map((u) => [u.ability, u.reason])).toEqual([
      ['0', 'the Item that set this off is only known to triggers that name one'],
      ['1', 'the Item this was done to is only known to triggers that name one'],
      ['aura a0', 'the Item that set this off is only known to triggers that name one'],
    ]);
  });
});

describe('more of the trigger\u2019s Items', () => {
  const sword = { ...hitter('sword', 0, 1000), tags: ['Weapon'] };
  const tool = { ...hitter('tool', 1, 1000), tags: ['Tool'] };
  const notWeapon = { $type: 'TCardConditionalTag', Tags: ['Weapon'], Operator: 'Any', IsNot: true };

  it('lets a trigger\u2019s Subject and an ability\u2019s prerequisites test the Item that set it off', () => {
    const focus = card('focus', 2, {}, [
      {
        Trigger: { $type: 'TTriggerOnItemUsed', Subject: { $type: 'TTargetCardTriggerSource', Conditions: notWeapon } },
        Action: { $type: 'TActionPlayerDamage', Target: opponent, Value: fixed(10) },
      },
      {
        Trigger: { $type: 'TTriggerOnItemUsed', Subject: myBoard },
        Action: { $type: 'TActionPlayerDamage', Target: opponent, Value: fixed(100) },
        Prerequisites: [
          {
            $type: 'TPrerequisiteCardCount',
            Subject: { ...source, Conditions: notWeapon },
            Comparison: 'GreaterThanOrEqual',
            Amount: 1,
          },
        ],
      },
    ]);
    const result = run([sword, tool, focus], [], 1000);
    expect(result.unsupported).toEqual([]);
    // Only the tool's use counts, once for each ability.
    expect(result.byCard.focus?.damage).toBe(110);
  });

  it('names the Item that started Flying, and the one a Slow or Freeze in an or-trigger reached', () => {
    const kite = card('kite', 0, {}, [
      { Trigger: started, Action: { $type: 'TActionCardFlyingStart', Target: { $type: 'TTargetCardSelf' } } },
    ]);
    const chute = card('chute', 1, {}, [
      {
        Trigger: { $type: 'TTriggerOnCardStartedFlying', Subject: myBoard },
        Action: { $type: 'TActionCardFlyingStop', Target: target },
      },
    ]);
    expect(
      run([kite, chute], [], 50)
        .events.filter((e) => e.kind === 'flyingStop')
        .map((e) => e.target),
    ).toEqual(['kite']);

    const icy = card('icy', 1, { CooldownMax: 1000 }, [
      {
        Trigger: fired,
        Action: {
          $type: 'TActionCardFreeze',
          Value: fixed(0),
          Target: { $type: 'TTargetCardPositional', Origin: 'Self', TargetMode: 'LeftCard' },
        },
      },
      {
        Trigger: {
          $type: 'TTriggerOr',
          Triggers: [
            { $type: 'TTriggerOnCardPerformedSlow', Target: null },
            { $type: 'TTriggerOnCardPerformedFreeze', Target: null },
          ],
        },
        Action: {
          $type: 'TActionCardModifyAttribute',
          AttributeType: 'DamageAmount',
          Operation: 'Add',
          Value: fixed(5),
          Target: target,
        },
      },
    ]);
    expect(run([hitter('anvil', 0, 60000), icy], [], 1000).finalAttributes.anvil?.DamageAmount).toBe(6);
  });

  it('reports an or-trigger where one way it goes off names no Item', () => {
    const mixed = card('mixed', 0, {}, [
      {
        Trigger: { $type: 'TTriggerOr', Triggers: [{ $type: 'TTriggerOnItemUsed', Subject: myBoard }, started] },
        Action: { $type: 'TActionCardHaste', Target: source, Value: fixed(1000) },
      },
    ]);
    expect(run([mixed], [], 50).unsupported.map((u) => u.reason)).toEqual([
      'the Item that set this off is only known to triggers that name one',
    ]);
  });

  it('leaves Destroyed Items out of a destroy trigger’s prerequisites', () => {
    const lonely = card('lonely', 1, { DestroyImmunity: 1 }, [
      {
        Trigger: { $type: 'TTriggerOnCardDisabled', Subject: myBoard, Source: null },
        Action: { $type: 'TActionPlayerDamage', Target: opponent, Value: fixed(9) },
        Prerequisites: [
          { $type: 'TPrerequisiteCardCount', Subject: myBoard, Comparison: 'GreaterThanOrEqual', Amount: 2 },
        ],
      },
    ]);
    const eye = card('eye', 0, { CooldownMax: 1000 }, [
      {
        Trigger: fired,
        Action: { $type: 'TActionCardDisable', Target: { $type: 'TTargetCardRandom', TargetSection: 'OpponentHand' } },
      },
    ]);
    const result = run([hitter('victim', 0, 60000), lonely], [eye], 1500);
    expect(result.events.filter((e) => e.kind === 'destroy')).toHaveLength(1);
    expect(result.byCard.lonely?.damage).toBe(0);
  });

  it('reports a trigger whose own Subject asks for an Item it does not name', () => {
    const odd = card('odd', 0, {}, [
      {
        Trigger: { $type: 'TTriggerOnCardStartedFlying', Subject: source },
        Action: { $type: 'TActionPlayerDamage', Target: opponent, Value: fixed(1) },
      },
      {
        Trigger: { $type: 'TTriggerOnItemUsed', Subject: target },
        Action: { $type: 'TActionPlayerDamage', Target: opponent, Value: fixed(1) },
      },
    ]);
    expect(run([odd], [], 50).unsupported.map((u) => u.reason)).toEqual([
      'the Item that set this off is only known to triggers that name one',
      'the Item this was done to is only known to triggers that name one',
    ]);
  });

  it('names the destroyer for "when one of your Items is destroyed", and skips a Destroyed Item it names', () => {
    const grudge = card('grudge', 1, { DestroyImmunity: 1 }, [
      {
        Trigger: { $type: 'TTriggerOnCardDisabled', Subject: myBoard, Source: null },
        Action: { $type: 'TActionCardFreeze', Target: source, Value: fixed(10000) },
      },
    ]);
    const eye = card('eye', 0, { CooldownMax: 1000 }, [
      {
        Trigger: fired,
        Action: { $type: 'TActionCardDisable', Target: { $type: 'TTargetCardRandom', TargetSection: 'OpponentHand' } },
      },
      {
        Trigger: { $type: 'TTriggerOnCardPerformedDestruction', Target: null },
        Action: { $type: 'TActionCardCharge', Target: target, Value: fixed(1000) },
      },
    ]);
    const result = run([hitter('victim', 0, 60000), grudge], [eye], 3000);
    // The eye is Frozen by the grudge after its first Destroy; its Charge aimed at the Destroyed victim does nothing.
    expect(usesOf(result, 'eye')).toEqual([1000]);
    expect(result.events.filter((e) => e.kind === 'charge')).toEqual([]);
  });

  it('checks a triggered ability\u2019s prerequisites when its trigger goes off', () => {
    const firstTwo = [
      {
        $type: 'TPrerequisiteCardCount',
        Subject: {
          $type: 'TTargetCardSelf',
          Conditions: {
            $type: 'TCardConditionalAttribute',
            Attribute: 'Custom_0',
            ComparisonOperator: 'LessThan',
            ComparisonValue: {
              $type: 'TReferenceValueCardAttribute',
              AttributeType: 'Custom_1',
              Target: { $type: 'TTargetCardSelf' },
              DefaultValue: 0,
            },
          },
        },
        Comparison: 'GreaterThanOrEqual',
        Amount: 1,
      },
    ];
    const destroyed = { $type: 'TTriggerOnCardDisabled', Subject: myBoard, Source: null };
    // Shaped like Repair Mechanic: an Immediate count goes up, then a Lowest Repair checks it was under 2.
    const mechanic = card('mechanic', 1, { Custom_0: 0, Custom_1: 2, DestroyImmunity: 1 }, [
      {
        Trigger: destroyed,
        Action: { $type: 'TActionCardRepair', Target: target },
        Priority: 'Lowest',
        Prerequisites: firstTwo,
      },
      {
        Trigger: destroyed,
        Priority: 'Immediate',
        Action: {
          $type: 'TActionCardModifyAttribute',
          AttributeType: 'Custom_0',
          Operation: 'Add',
          Value: fixed(1),
          Target: { $type: 'TTargetCardSelf' },
        },
      },
    ]);
    const eye = card('eye', 0, { CooldownMax: 1000 }, [
      {
        Trigger: fired,
        Action: { $type: 'TActionCardDisable', Target: { $type: 'TTargetCardRandom', TargetSection: 'OpponentHand' } },
      },
    ]);
    const result = run([hitter('victim', 0, 60000), mechanic], [eye], 3000);
    expect(result.events.filter((e) => e.kind === 'repair').map((e) => e.t)).toEqual([1000, 2000]);
  });
});

describe('"the first time" when several things happen in one moment', () => {
  // Shaped like Wolf Mask and Frozen Flame: a Low ability checks the count was under 1, and an Immediate one, listed after it as in the data, counts.
  const firstTime = (trigger: Record<string, unknown>) => [
    {
      Trigger: trigger,
      Priority: 'Low',
      Action: { $type: 'TActionPlayerDamage', Target: opponent, Value: fixed(7) },
      Prerequisites: [
        {
          $type: 'TPrerequisiteCardCount',
          Subject: {
            $type: 'TTargetCardSelf',
            Conditions: {
              $type: 'TCardConditionalAttribute',
              Attribute: 'Custom_0',
              ComparisonOperator: 'LessThan',
              ComparisonValue: fixed(1),
            },
          },
          Comparison: 'GreaterThanOrEqual',
          Amount: 1,
        },
      ],
    },
    {
      Trigger: trigger,
      Priority: 'Immediate',
      Action: {
        $type: 'TActionCardModifyAttribute',
        AttributeType: 'Custom_0',
        Operation: 'Add',
        Value: fixed(1),
        Target: { $type: 'TTargetCardSelf' },
      },
    },
  ];

  it('goes off once when two Items are used in the same moment', () => {
    const mask = card('mask', 2, { Custom_0: 0 }, firstTime({ $type: 'TTriggerOnItemUsed', Subject: myBoard }));
    const result = run([hitter('a', 0, 1000), hitter('b', 1, 1000), mask], [], 1500);
    expect(result.unsupported).toEqual([]);
    expect(result.byCard.mask?.damage).toBe(7);
  });

  it('goes off once when two hits take Health in the same moment', () => {
    const loss = {
      $type: 'TTriggerOnPlayerAttributeChanged',
      Subject: self,
      AttributeType: 'Health',
      ChangeType: 'Loss',
      Source: null,
    };
    const flame = card('flame', 0, { Custom_0: 0 }, firstTime(loss));
    const result = run([flame], [hitter('e1', 0, 1000, 5), hitter('e2', 1, 1000, 5)], 1500);
    expect(result.unsupported).toEqual([]);
    expect(result.byCard.flame?.damage).toBe(7);
  });

  it('goes off once when one effect Freezes several Items', () => {
    const icy = card('icy', 0, { CooldownMax: 1000, Custom_0: 0 }, [
      {
        Trigger: fired,
        Action: {
          $type: 'TActionCardFreeze',
          Value: fixed(1000),
          Target: { $type: 'TTargetCardSection', TargetSection: 'OpponentHand' },
        },
      },
      ...firstTime({ $type: 'TTriggerOnCardPerformedFreeze', Target: null }),
    ]);
    const result = run([icy], [hitter('e1', 0, 60000), hitter('e2', 1, 60000)], 1500);
    expect(result.unsupported).toEqual([]);
    expect(result.byCard.icy?.damage).toBe(7);
  });
});

describe('an Item that destroys itself when used', () => {
  it('still sets off "when you use an Item" on both Boards', () => {
    const bomb = card('bomb', 0, { CooldownMax: 1000 }, [
      { Trigger: fired, Action: { $type: 'TActionCardDisable', Target: { $type: 'TTargetCardSelf' } } },
    ]);
    const watcher = card('watcher', 1, {}, [
      {
        Trigger: { $type: 'TTriggerOnItemUsed', Subject: myBoard },
        Action: { $type: 'TActionPlayerDamage', Target: opponent, Value: fixed(10) },
      },
    ]);
    const trap = card('trap', 0, {}, [
      {
        Trigger: {
          $type: 'TTriggerOnItemUsed',
          Subject: { $type: 'TTargetCardSection', TargetSection: 'OpponentHand' },
        },
        Action: { $type: 'TActionPlayerDamage', Target: opponent, Value: fixed(5) },
      },
    ]);
    const result = run([bomb, watcher], [trap], 1500);
    expect(result.unsupported).toEqual([]);
    expect(usesOf(result, 'bomb')).toEqual([1000]);
    expect(result.byCard.watcher?.damage).toBe(10);
    expect(result.byCard.trap?.damage).toBe(5);
  });

  it('still counts for what its own hit set off after a reply Destroyed it', () => {
    const watcher = card('watcher', 1, { DestroyImmunity: 1 }, [
      {
        Trigger: {
          $type: 'TTriggerOnCardPerformedDamage',
          Subject: { ...myBoard, Conditions: { $type: 'TCardConditionalTag', Tags: ['Weapon'], Operator: 'Any' } },
          Target: null,
        },
        Action: { $type: 'TActionPlayerDamage', Target: opponent, Value: fixed(10) },
      },
    ]);
    const spite = card('spite', 0, {}, [
      {
        Trigger: {
          $type: 'TTriggerOnPlayerAttributeChanged',
          Subject: self,
          AttributeType: 'Health',
          ChangeType: 'Loss',
          Source: null,
        },
        Action: { $type: 'TActionCardDisable', Target: { $type: 'TTargetCardRandom', TargetSection: 'OpponentHand' } },
      },
    ]);
    const gun = { ...hitter('gun', 0, 1000), tags: ['Weapon'] };
    const result = run([gun, watcher], [spite], 1500);
    expect(result.events.filter((e) => e.kind === 'destroy').map((e) => e.target)).toEqual(['gun']);
    expect(result.byCard.watcher?.damage).toBe(10);
  });
});
