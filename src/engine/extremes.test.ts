import { describe, expect, it } from 'vitest';
import { type FightCard, type FightConstants, simulateFight } from './fight';

// "The Item with the most or least": `TCardConditionalAttributeHighest` and `Lowest`, `SizeLargest` and
// `SizeSmallest`, on fixture Items shaped like the game's JSON (docs/GAME_DATA.md).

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
const me = { $type: 'TTargetPlayerRelative', TargetMode: 'Self' };
const fired = { $type: 'TTriggerOnCardFired' };
const fixed = (value: number) => ({ $type: 'TFixedValue', Value: value });
const highest = (attribute: string) => ({ $type: 'TCardConditionalAttributeHighest', AttributeType: attribute });
const lowest = (attribute: string) => ({ $type: 'TCardConditionalAttributeLowest', AttributeType: attribute });
const all = (...conditions: unknown[]) => ({ $type: 'TCardConditionalAnd', Conditions: conditions });
const timed = {
  $type: 'TCardConditionalAttribute',
  Attribute: 'CooldownMax',
  ComparisonOperator: 'GreaterThan',
  ComparisonValue: fixed(0),
};
const food = { $type: 'TCardConditionalTag', Tags: ['Food'], Operator: 'Any' };
const random = (section: string, conditions: unknown) => ({
  $type: 'TTargetCardRandom',
  TargetSection: section,
  Conditions: conditions,
});
const section = (conditions: unknown, excludeSelf = false) => ({
  $type: 'TTargetCardSection',
  TargetSection: 'SelfHand',
  ExcludeSelf: excludeSelf,
  Conditions: conditions,
});
const read = (attribute: string, target: unknown) => ({
  $type: 'TReferenceValueCardAttribute',
  AttributeType: attribute,
  Target: target,
  DefaultValue: 0,
});

function card(
  key: string,
  socket: number,
  attributes: Record<string, number>,
  abilities: Record<string, unknown>[] = [],
  options: { tags?: string[]; width?: number } = {},
): FightCard {
  const width = options.width ?? 1;
  return {
    key,
    name: key,
    socket,
    width,
    size: width === 1 ? 'Small' : width === 2 ? 'Medium' : 'Large',
    attributes,
    tags: options.tags ?? [],
    abilities: Object.fromEntries(abilities.map((a, i) => [String(i), { Id: String(i), ...a }])),
    abilityIds: abilities.map((_, i) => String(i)),
  };
}

const run = (player: FightCard[], enemy: FightCard[], maxMs: number, seed = 1) =>
  simulateFight({
    player: { health: 5000, cards: player },
    enemy: { health: 5000, cards: enemy },
    constants,
    seed,
    maxMs,
  });

const targetsOf = (result: ReturnType<typeof run>, kind: string) =>
  result.events.filter((e) => e.kind === kind).map((e) => e.target);

describe('the Item with the most or least', () => {
  it('is the one with the most of the attribute (Sleeping Potion: "Slow the Slowest enemy item")', () => {
    const potion = card('potion', 0, { CooldownMax: 1000 }, [
      {
        Trigger: fired,
        Action: {
          $type: 'TActionCardSlow',
          Value: fixed(1000),
          Target: random('OpponentHand', highest('CooldownMax')),
        },
      },
    ]);
    const enemy = [
      card('quick', 0, { CooldownMax: 3000 }),
      card('slow', 1, { CooldownMax: 8000 }),
      card('mid', 2, { CooldownMax: 5000 }),
    ];
    for (let seed = 1; seed <= 10; seed++) {
      const result = run([potion], enemy, 1000, seed);
      expect(result.unsupported).toEqual([]);
      expect(targetsOf(result, 'slow')).toEqual(['slow']);
    }
  });

  it('is judged among the Items the other conditions keep (Jammer: "Slow the fastest enemy item")', () => {
    const jammer = card('jammer', 0, { CooldownMax: 1000 }, [
      {
        Trigger: fired,
        Action: {
          $type: 'TActionCardSlow',
          Value: fixed(1000),
          // The data lists the "least" first.
          Target: random('OpponentHand', all(lowest('CooldownMax'), timed)),
        },
      },
    ]);
    const enemy = [card('idle', 0, {}), card('fast', 1, { CooldownMax: 3000 }), card('slow', 2, { CooldownMax: 8000 })];
    const result = run([jammer], enemy, 1000);
    expect(result.unsupported).toEqual([]);
    expect(targetsOf(result, 'slow')).toEqual(['fast']);
  });

  it('is the most among those of a Type, not overall (Giant Sub: "Shield equal to your highest Shield Food")', () => {
    const sub = card('sub', 0, { CooldownMax: 1000 }, [
      {
        Trigger: fired,
        Action: {
          $type: 'TActionPlayerShieldApply',
          Target: me,
          Value: read('ShieldApplyAmount', section(all(food, highest('ShieldApplyAmount')), true)),
        },
      },
    ]);
    const result = run(
      [
        sub,
        card('bread', 1, { ShieldApplyAmount: 5 }, [], { tags: ['Food'] }),
        card('cake', 2, { ShieldApplyAmount: 9 }, [], { tags: ['Food'] }),
        card('wall', 3, { ShieldApplyAmount: 50 }),
      ],
      [],
      1000,
    );
    expect(result.unsupported).toEqual([]);
    expect(result.events.filter((e) => e.kind === 'shield').map((e) => e.amount)).toEqual([9]);
  });

  it('counts only Items with some of the attribute for the least (Spices: "your weakest Weapon’s Damage")', () => {
    const spices = card('spices', 0, { CooldownMax: 1000 }, [
      {
        Trigger: fired,
        Action: {
          $type: 'TActionPlayerDamage',
          Target: opponent,
          Value: read('DamageAmount', section(lowest('DamageAmount'))),
        },
      },
    ]);
    const result = run(
      [spices, card('shield', 1, {}), card('dagger', 2, { DamageAmount: 4 }), card('axe', 3, { DamageAmount: 10 })],
      [],
      1000,
    );
    expect(result.unsupported).toEqual([]);
    expect(result.events.filter((e) => e.kind === 'damage').map((e) => e.amount)).toEqual([4]);
  });

  it('is every Item tied for the most, for a target that takes them all', () => {
    const lifter = card('lifter', 0, { CooldownMax: 1000 }, [
      {
        Trigger: fired,
        Action: {
          $type: 'TActionCardModifyAttribute',
          AttributeType: 'DamageAmount',
          Operation: 'Add',
          Value: fixed(1),
          Target: section(highest('DamageAmount'), true),
        },
      },
    ]);
    const result = run(
      [
        lifter,
        card('a', 1, { DamageAmount: 10 }),
        card('b', 2, { DamageAmount: 5 }),
        card('c', 3, { DamageAmount: 10 }),
      ],
      [],
      1000,
    );
    expect(result.unsupported).toEqual([]);
    expect(targetsOf(result, 'modify')).toEqual(['a', 'c']);
  });

  it('is the largest or smallest Item by size (Rope; Oblivion Cannon: "Destroy the smallest enemy item")', () => {
    const rope = card('rope', 0, { CooldownMax: 1000 }, [
      {
        Trigger: fired,
        Action: {
          $type: 'TActionCardHaste',
          Value: fixed(1000),
          Target: { ...random('SelfHand', all(timed, { $type: 'TCardConditionalSizeLargest' })), ExcludeSelf: true },
        },
      },
    ]);
    const cannon = card('cannon', 1, { CooldownMax: 1000 }, [
      {
        Trigger: fired,
        Action: {
          $type: 'TActionCardDisable',
          Target: random('OpponentHand', { $type: 'TCardConditionalSizeSmallest' }),
        },
      },
    ]);
    const mine = [
      rope,
      cannon,
      card('small', 2, { CooldownMax: 60000 }),
      // The largest Item with a cooldown is Medium; the Large one has none.
      card('big', 3, { CooldownMax: 60000 }, [], { width: 2 }),
      card('bigIdle', 5, {}, [], { width: 3 }),
    ];
    const enemy = [card('medium', 0, {}, [], { width: 2 }), card('tiny', 2, {})];
    const result = run(mine, enemy, 1000);
    expect(result.unsupported).toEqual([]);
    expect(targetsOf(result, 'haste')).toEqual(['big']);
    expect(targetsOf(result, 'destroy')).toEqual(['tiny']);
  });

  it('names the Item a trigger waits for (Bilge Worm: "When an enemy uses their fastest item")', () => {
    const worm = card('worm', 0, { DamageAmount: 1 }, [
      {
        Trigger: {
          $type: 'TTriggerOnItemUsed',
          Subject: {
            $type: 'TTargetCardSection',
            TargetSection: 'OpponentHand',
            Conditions: all(lowest('CooldownMax'), timed),
          },
        },
        Action: { $type: 'TActionPlayerDamage', Target: opponent },
      },
    ]);
    const result = run(
      [worm],
      [card('idle', 0, {}), card('fast', 1, { CooldownMax: 3000 }), card('slow', 2, { CooldownMax: 5000 })],
      9000,
    );
    expect(result.unsupported).toEqual([]);
    expect(result.events.filter((e) => e.kind === 'damage' && e.cardKey === 'worm').map((e) => e.t)).toEqual([
      3000, 6000, 9000,
    ]);
  });

  it('stays the one picked when the action can’t affect it, rather than the next one (assumed)', () => {
    const cannon = card('cannon', 0, { CooldownMax: 1000 }, [
      {
        Trigger: fired,
        Action: {
          $type: 'TActionCardDisable',
          Target: random('OpponentHand', { $type: 'TCardConditionalSizeSmallest' }),
        },
      },
    ]);
    const result = run(
      [cannon],
      [card('immune', 0, { DestroyImmunity: 1 }), card('medium', 1, {}, [], { width: 2 })],
      1000,
    );
    expect(result.unsupported).toEqual([]);
    expect(result.events.filter((e) => e.kind === 'use').map((e) => e.cardKey)).toEqual(['cannon']);
    expect(targetsOf(result, 'destroy')).toEqual([]);
  });

  it('is reported on a target of one Item or its neighbours, where there is nothing to compare', () => {
    const odd = card('odd', 0, { CooldownMax: 1000 }, [
      {
        Trigger: fired,
        Action: {
          $type: 'TActionCardDisable',
          Target: { $type: 'TTargetCardSelf', Conditions: highest('DamageAmount') },
        },
      },
      {
        Trigger: fired,
        Action: {
          $type: 'TActionCardDisable',
          Target: {
            $type: 'TTargetCardPositional',
            TargetMode: 'Neighbor',
            Conditions: all(timed, lowest('CooldownMax')),
          },
        },
      },
    ]);
    expect(run([odd], [], 50).unsupported.map((u) => u.reason)).toEqual([
      '"the most" or "the least" is only simulated on a section, random or leftmost/rightmost target',
      '"the most" or "the least" is only simulated on a section, random or leftmost/rightmost target',
    ]);
  });

  it('is reported inside an "or", turned around with IsNot, or in a condition nested deeper', () => {
    const or = { $type: 'TCardConditionalOr', Conditions: [food, highest('DamageAmount')] };
    const odd = card('odd', 0, { CooldownMax: 1000 }, [
      { Trigger: fired, Action: { $type: 'TActionCardDisable', Target: random('OpponentHand', or) } },
      {
        Trigger: fired,
        Action: {
          $type: 'TActionCardDisable',
          Target: random('OpponentHand', { ...highest('DamageAmount'), IsNot: true }),
        },
      },
      {
        Trigger: fired,
        Action: { $type: 'TActionCardDisable', Target: random('OpponentHand', all(all(highest('DamageAmount')))) },
      },
    ]);
    expect(run([odd], [], 50).unsupported.map((u) => u.reason)).toEqual([
      '"the most" or "the least" is only simulated in a target’s own conditions or their "and"',
      '"the most" or "the least" turned around (IsNot) is not simulated yet',
      '"the most" or "the least" is only simulated in a target’s own conditions or their "and"',
    ]);
  });
});
