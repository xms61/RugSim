import { describe, expect, it } from 'vitest';
import { type FightCard, type FightConstants, simulateFight } from './fight';

// Destroy (`TActionCardDisable`), Repair, Radiant's immunities, and Heated and Chilled, on fixture Items shaped like
// the game's JSON (docs/GAME_DATA.md, docs/design-docs/combat-rules.md).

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
const started = { $type: 'TTriggerOnFightStarted', CombatType: null };
const fixed = (value: number) => ({ $type: 'TFixedValue', Value: value });
const hurt = (amount: number) => ({ $type: 'TActionPlayerDamage', Target: opponent, Value: fixed(amount) });
const myBoard = { $type: 'TTargetCardSection', TargetSection: 'SelfHand' };
const enemyBoard = { $type: 'TTargetCardSection', TargetSection: 'OpponentHand' };
const randomEnemy = { $type: 'TTargetCardRandom', TargetSection: 'OpponentHand' };
const immune = { DestroyImmunity: 1 };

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
const hitter = (key: string, socket: number, cooldown: number, attributes: Record<string, number> = {}) =>
  card(key, socket, { CooldownMax: cooldown, DamageAmount: 1, ...attributes }, [
    { Trigger: fired, Action: { $type: 'TActionPlayerDamage', Target: opponent } },
  ]);
/** Destroys a random enemy Item when the Fight starts. */
const wreckerAtStart = card('wrecker', 0, {}, [
  { Trigger: started, Action: { $type: 'TActionCardDisable', Target: randomEnemy } },
]);

describe('Destroy', () => {
  it('stops an Item for the rest of the Fight: no uses, no auras', () => {
    expect(usesOf(run([hitter('blade', 0, 1000)], [wreckerAtStart], 3000), 'blade')).toEqual([]);

    const lamp = card(
      'lamp',
      1,
      {},
      [],
      [
        {
          Action: {
            $type: 'TAuraActionCardModifyAttribute',
            AttributeType: 'DamageAmount',
            Operation: 'Add',
            Value: fixed(5),
            Target: myBoard,
          },
        },
      ],
    );
    const eye = card('eye', 0, { CooldownMax: 1000 }, [
      { Trigger: fired, Action: { $type: 'TActionCardDisable', Target: randomEnemy } },
    ]);
    // The blade is immune, so the eye can only take the lamp, at 1 s, right after the blade's first hit.
    const result = run([hitter('blade', 0, 1000, immune), lamp], [eye], 2000);
    expect(result.events.filter((e) => e.kind === 'damage' && e.cardKey === 'blade').map((e) => e.amount)).toEqual([
      6, 1,
    ]);
    expect(result.events.filter((e) => e.kind === 'destroy').map((e) => [e.t, e.target])).toEqual([[1000, 'lamp']]);
  });

  it('sets off "when this is destroyed", "when one of your Items is destroyed" and "when you destroy"', () => {
    const tank = card('tank', 0, {}, [
      {
        Trigger: { $type: 'TTriggerOnBeforeCardDestroyed', Subject: { $type: 'TTargetCardSelf' }, Source: null },
        Action: hurt(5),
      },
    ]);
    const mourner = card('mourner', 1, immune, [
      { Trigger: { $type: 'TTriggerOnCardDisabled', Subject: myBoard, Source: null }, Action: hurt(2) },
    ]);
    const grudge = card('grudge', 2, immune, [
      { Trigger: { $type: 'TTriggerOnBeforeCardDestroyed', Subject: myBoard, Source: enemyBoard }, Action: hurt(4) },
    ]);
    const selfish = card('selfish', 3, immune, [
      {
        Trigger: { $type: 'TTriggerOnBeforeCardDestroyed', Subject: myBoard, Source: { $type: 'TTargetCardSelf' } },
        Action: hurt(100),
      },
    ]);
    const collector = card('collector', 1, {}, [
      { Trigger: { $type: 'TTriggerOnCardPerformedDestruction', Subject: myBoard, Target: null }, Action: hurt(3) },
    ]);
    const result = run([tank, mourner, grudge, selfish], [wreckerAtStart, collector], 50);
    expect(result.unsupported).toEqual([]);
    const damage = (key: string) => result.byCard[key]?.damage;
    // The tank still burns its last 5 as it goes; selfish only counts its own Destroys.
    expect(['tank', 'mourner', 'grudge', 'selfish', 'collector'].map(damage)).toEqual([5, 2, 4, 0, 3]);
  });

  it('lets "when this is destroyed" read the attributes the Item had, auras included', () => {
    const bomb = card(
      'bomb',
      0,
      { DamageAmount: 0 },
      [
        {
          Trigger: { $type: 'TTriggerOnBeforeCardDestroyed', Subject: { $type: 'TTargetCardSelf' }, Source: null },
          Action: { $type: 'TActionPlayerDamage', Target: opponent },
        },
      ],
      [
        {
          Action: {
            $type: 'TAuraActionCardModifyAttribute',
            AttributeType: 'DamageAmount',
            Operation: 'Add',
            Value: fixed(20),
            Target: { $type: 'TTargetCardSelf' },
          },
        },
      ],
    );
    expect(run([bomb], [wreckerAtStart], 50).byCard.bomb?.damage).toBe(20);
  });

  it('silences a Destroyed Item: its queued hits and its triggers stop', () => {
    const twin = hitter('twin', 0, 1000, { Multicast: 3 });
    const eye = card('eye', 0, { CooldownMax: 1000 }, [
      { Trigger: fired, Action: { $type: 'TActionCardDisable', Target: randomEnemy } },
    ]);
    // The first hit lands at 1 s, then the eye takes the twin: its hits at 1.25 s and 1.5 s never come.
    expect(usesOf(run([twin], [eye], 2000), 'twin')).toEqual([1000]);

    const watcher = card('watcher', 1, {}, [
      {
        Trigger: { $type: 'TTriggerOnItemUsed', Subject: { $type: 'TTargetCardSection', TargetSection: 'SelfHand' } },
        Action: hurt(1),
      },
    ]);
    const blade = hitter('blade', 0, 1000, immune);
    expect(run([blade, watcher], [], 2000).byCard.watcher?.damage).toBe(2);
    expect(run([blade, watcher], [wreckerAtStart], 2000).byCard.watcher?.damage).toBe(0);
  });

  it('takes only the nearest Items for "all to the right" with a count of its own', () => {
    const beam = card('beam', 0, { CooldownMax: 1000, DisableTargets: 1 }, [
      {
        Trigger: fired,
        Action: {
          $type: 'TActionCardDisable',
          Target: { $type: 'TTargetCardPositional', Origin: 'Self', TargetMode: 'AllRightCards' },
        },
      },
    ]);
    const result = run([beam, card('near', 1, {}, []), card('far', 2, {}, [])], [], 1000);
    expect(result.events.filter((e) => e.kind === 'destroy').map((e) => e.target)).toEqual(['near']);
    // An immune nearest Item takes the Destroy, so nothing behind it goes.
    const shielded = run([beam, card('wall', 1, immune, []), card('near', 2, {}, [])], [], 2000);
    expect(shielded.events.filter((e) => e.kind === 'destroy')).toEqual([]);
  });

  it('holds changes to a Destroyed Item’s own attributes until it is Repaired', () => {
    const notYet = [
      {
        $type: 'TPrerequisiteCardCount',
        Subject: {
          $type: 'TTargetCardSelf',
          Conditions: {
            $type: 'TCardConditionalAttribute',
            Attribute: 'Custom_1',
            ComparisonOperator: 'Equal',
            ComparisonValue: fixed(0),
          },
        },
        Comparison: 'GreaterThanOrEqual',
        Amount: 1,
      },
    ];
    const lastWords = { $type: 'TTriggerOnBeforeCardDestroyed', Subject: { $type: 'TTargetCardSelf' }, Source: null };
    // Shaped like Buster: an Immediate count goes up, then a Medium Destroy checks it is still 0.
    const buster = card('buster', 0, {}, [
      {
        Trigger: lastWords,
        Priority: 'Immediate',
        Action: {
          $type: 'TActionCardModifyAttribute',
          AttributeType: 'Custom_1',
          Operation: 'Add',
          Value: fixed(1),
          Target: { $type: 'TTargetCardSelf' },
        },
      },
      { Trigger: lastWords, Action: { $type: 'TActionCardDisable', Target: randomEnemy }, Prerequisites: notYet },
    ]);
    const wrecker = card('wrecker', 0, immune, [
      { Trigger: started, Action: { $type: 'TActionCardDisable', Target: randomEnemy } },
    ]);
    const result = run([buster], [wrecker, card('victim', 1, {}, [])], 50);
    expect(result.events.filter((e) => e.kind === 'destroy').map((e) => e.target)).toEqual(['buster', 'victim']);
  });

  it('reports a Source on triggers other than Destroys', () => {
    const odd = card('odd', 0, {}, [
      {
        Trigger: { $type: 'TTriggerOnItemUsed', Subject: myBoard, Source: { $type: 'TTargetCardSelf' } },
        Action: hurt(1),
      },
    ]);
    const collector = card('collector', 1, {}, [
      {
        Trigger: {
          $type: 'TTriggerOnCardPerformedDestruction',
          Subject: myBoard,
          Source: { $type: 'TTargetCardSelf' },
        },
        Action: hurt(1),
      },
    ]);
    expect(run([odd, collector], [], 50).unsupported.map((u) => u.reason)).toEqual([
      'trigger sources are not simulated yet',
      'trigger sources are not simulated yet',
    ]);
  });

  it('can be undone by Repair, which starts the cooldown over', () => {
    const medic = card('medic', 1, { CooldownMax: 2000, ...immune }, [
      {
        Trigger: fired,
        Action: {
          $type: 'TActionCardRepair',
          Target: { $type: 'TTargetCardRandom', TargetSection: 'SelfHand', ExcludeSelf: true },
        },
      },
    ]);
    const blade = hitter('blade', 0, 1000);
    expect(usesOf(run([blade, medic], [wreckerAtStart], 3500), 'blade')).toEqual([3000]);
  });

  it('never takes an Item immune to it, and a Destroyed Item can’t be targeted again', () => {
    const shield = hitter('shield', 0, 1000, immune);
    const twice = card('twice', 0, { CooldownMax: 1000 }, [
      { Trigger: fired, Action: { $type: 'TActionCardDisable', Target: randomEnemy } },
    ]);
    const result = run([shield, hitter('blade', 1, 5000)], [twice], 3000);
    expect(result.events.filter((e) => e.kind === 'destroy').map((e) => e.target)).toEqual(['blade']);
    expect(usesOf(result, 'shield')).toEqual([1000, 2000, 3000]);
  });
});

describe('Radiant and other reductions', () => {
  const slowOrFreeze = (type: string, amount: string) =>
    card('ice', 0, { [amount]: 4000 }, [{ Trigger: started, Action: { $type: type, Target: enemyBoard } }]);

  it('shortens Freeze and Slow by PercentFreezeReduction and PercentSlowReduction', () => {
    const freeze = slowOrFreeze('TActionCardFreeze', 'FreezeAmount');
    expect(usesOf(run([hitter('blade', 0, 2000)], [freeze], 6500), 'blade')).toEqual([6000]);
    expect(usesOf(run([hitter('blade', 0, 2000, { PercentFreezeReduction: 100 })], [freeze], 6500), 'blade')).toEqual([
      2000, 4000, 6000,
    ]);
    const slow = slowOrFreeze('TActionCardSlow', 'SlowAmount');
    // Slowed 4 s, a 3 s Item fires at 5 s; with half the Slow, at 4 s.
    expect(usesOf(run([hitter('blade', 0, 3000)], [slow], 5500), 'blade')).toEqual([5000]);
    expect(usesOf(run([hitter('blade', 0, 3000, { PercentSlowReduction: 50 })], [slow], 5500), 'blade')).toEqual([
      4000,
    ]);
  });
});

describe('Heated and Chilled', () => {
  it('are attributes that auras give and conditions read', () => {
    const heatedOnly = {
      $type: 'TTargetCardSelf',
      Conditions: {
        $type: 'TCardConditionalAttribute',
        Attribute: 'Heated',
        ComparisonOperator: 'GreaterThan',
        ComparisonValue: fixed(0),
      },
    };
    const pan = card(
      'pan',
      0,
      { CooldownMax: 1000, DamageAmount: 1 },
      [{ Trigger: fired, Action: { $type: 'TActionPlayerDamage', Target: opponent } }],
      [
        {
          Action: {
            $type: 'TAuraActionCardModifyAttribute',
            AttributeType: 'DamageAmount',
            Operation: 'Add',
            Value: fixed(10),
            Target: heatedOnly,
          },
        },
      ],
    );
    const grill = (attribute: string) =>
      card(
        'grill',
        1,
        {},
        [],
        [
          {
            Action: {
              $type: 'TAuraActionCardModifyAttribute',
              AttributeType: attribute,
              Operation: 'Add',
              Value: fixed(1),
              Target: { $type: 'TTargetCardPositional', Origin: 'Self', TargetMode: 'Neighbor' },
            },
          },
        ],
      );
    const hot = run([pan, grill('Heated')], [], 1000);
    expect(hot.unsupported).toEqual([]);
    expect(hot.byCard.pan?.damage).toBe(11);
    expect(run([pan, grill('Chilled')], [], 1000).byCard.pan?.damage).toBe(1);
    expect(run([pan, grill('Chilled')], [], 50).finalAttributes.pan?.Chilled).toBe(1);
  });
});
