import { describe, expect, it } from 'vitest';
import { type FightCard, type FightConstants, simulateFight } from './fight';

// "You have +80% Max Health": a player aura with `Operation: 'AdditiveMultiply'`, on fixture Items shaped like the
// game's JSON (docs/GAME_DATA.md).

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

const me = { $type: 'TTargetPlayerRelative', TargetMode: 'Self' };
const fixed = (value: number) => ({ $type: 'TFixedValue', Value: value });
const percent = {
  $type: 'TReferenceValueCardAttribute',
  AttributeType: 'Custom_0',
  Target: { $type: 'TTargetCardSelf' },
  DefaultValue: 0,
  Modifier: { ModifyMode: 'Multiply', Value: fixed(0.01), ShouldRound: false },
};

function aura(
  key: string,
  socket: number,
  attributes: Record<string, number>,
  action: Record<string, unknown>,
  prerequisites: unknown = null,
): FightCard {
  return {
    key,
    name: key,
    socket,
    width: 1,
    attributes,
    abilities: {},
    abilityIds: [],
    auras: {
      a: {
        Id: 'a',
        Action: { $type: 'TAuraActionPlayerModifyAttribute', AttributeType: 'HealthMax', Target: me, ...action },
        Prerequisites: prerequisites,
      },
    },
    auraIds: ['a'],
  };
}

/** "You have +X% Max Health" (Belt). */
const belt = (key: string, socket: number, x: number) =>
  aura(key, socket, { Custom_0: x }, { Operation: 'AdditiveMultiply', Value: percent });

const run = (player: FightCard[]) =>
  simulateFight({
    player: { health: 1000, cards: player },
    enemy: { health: 1000, cards: [] },
    constants,
    seed: 1,
    maxMs: 50,
  });

describe('a percent of Max Health', () => {
  it('raises Max Health and Health by that share (Belt: "You have +80% Max Health")', () => {
    const result = run([belt('belt', 0, 80)]);
    expect(result.unsupported).toEqual([]);
    expect(result.final.player.maxHealth).toBe(1800);
    expect(result.final.player.health).toBe(1800);
  });

  it('adds its percents together rather than multiplying them', () => {
    const result = run([belt('a', 0, 80), belt('b', 1, 80)]);
    // 1000 × (1 + 0.8 + 0.8), not 1000 × 1.8 × 1.8.
    expect(result.final.player.maxHealth).toBe(2600);
  });

  it('comes after flat gains and before multiplies (assumed)', () => {
    const flat = aura('flat', 1, {}, { Operation: 'Add', Value: fixed(200) });
    const double = aura('double', 2, {}, { Operation: 'Multiply', Value: fixed(2) });
    const result = run([belt('belt', 0, 50), flat, double]);
    // (1000 + 200) × 1.5 × 2.
    expect(result.final.player.maxHealth).toBe(3600);
  });

  it('is reported with prerequisites, since player auras are settled once before the Fight (Dragonmelon: "Chilled")', () => {
    const chilled = [
      {
        $type: 'TPrerequisiteCardCount',
        Subject: {
          $type: 'TTargetCardSelf',
          Conditions: {
            $type: 'TCardConditionalAttribute',
            Attribute: 'Chilled',
            ComparisonOperator: 'NotEqual',
            ComparisonValue: fixed(0),
          },
        },
        Comparison: 'Equal',
        Amount: 1,
      },
    ];
    const melon = aura('melon', 0, { Custom_0: 20 }, { Operation: 'AdditiveMultiply', Value: percent }, chilled);
    // "If you have 5 or fewer items, +200 Max Health" (Large Appetites): a flat gain with a count that Destroy changes.
    const few = [
      {
        $type: 'TPrerequisiteCardCount',
        Subject: { $type: 'TTargetCardSection', TargetSection: 'SelfHand' },
        Comparison: 'LessThanOrEqual',
        Amount: 5,
      },
    ];
    const appetite = aura('appetite', 1, {}, { Operation: 'Add', Value: fixed(200) }, few);
    const result = run([melon, appetite]);
    expect(result.unsupported.map((u) => u.reason)).toEqual([
      'a player aura with prerequisites is not simulated yet: player auras are settled once, before the Fight',
      'a player aura with prerequisites is not simulated yet: player auras are settled once, before the Fight',
    ]);
    expect(result.final.player.maxHealth).toBe(1000);
  });
});
