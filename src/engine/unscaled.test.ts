import { describe, expect, it } from 'vitest';
import { type FightCard, type FightConstants, simulateFight } from './fight';

// "Double this item's Damage": `TReferenceValueCardAttributeUnscaled`, on fixture Items shaped like the game's JSON
// (docs/GAME_DATA.md). The owner ruled it reads the attribute as it is now, auras included.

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
const self = { $type: 'TTargetCardSelf' };
const fixed = (value: number) => ({ $type: 'TFixedValue', Value: value });
const hit = { Trigger: fired, Action: { $type: 'TActionPlayerDamage', Target: opponent } };
const unscaled = (attribute: string, target: unknown) => ({
  $type: 'TReferenceValueCardAttributeUnscaled',
  AttributeType: attribute,
  Target: target,
  DefaultValue: 0,
  Modifier: { ModifyMode: 'Multiply', Value: fixed(1), ShouldRound: true },
});
const gain = (attribute: string, value: unknown, target: unknown = self) => ({
  $type: 'TActionCardModifyAttribute',
  AttributeType: attribute,
  Operation: 'Add',
  Value: value,
  Target: target,
});

function card(
  key: string,
  socket: number,
  attributes: Record<string, number>,
  abilities: Record<string, unknown>[] = [],
): FightCard {
  return {
    key,
    name: key,
    socket,
    width: 1,
    attributes,
    abilities: Object.fromEntries(abilities.map((a, i) => [String(i), { Id: String(i), ...a }])),
    abilityIds: abilities.map((_, i) => String(i)),
  };
}

/** "Your other items have +10 Damage." */
const booster = (socket: number) => {
  const item = card('booster', socket, {});
  item.auras = {
    a: {
      Id: 'a',
      Action: {
        $type: 'TAuraActionCardModifyAttribute',
        AttributeType: 'DamageAmount',
        Operation: 'Add',
        Value: fixed(10),
        Target: { $type: 'TTargetCardSection', TargetSection: 'SelfHand', ExcludeSelf: true },
      },
    },
  };
  item.auraIds = ['a'];
  return item;
};

const run = (player: FightCard[], maxMs: number) =>
  simulateFight({
    player: { health: 5000, cards: player },
    enemy: { health: 5000, cards: [] },
    constants,
    seed: 1,
    maxMs,
  });

const damage = (result: ReturnType<typeof run>, key: string) =>
  result.events.filter((e) => e.kind === 'damage' && e.cardKey === key).map((e) => e.amount);

describe('an unscaled attribute', () => {
  it('doubles the Damage as it is now, with what other Items’ auras add (Atlas Stone)', () => {
    const stone = card('stone', 0, { CooldownMax: 1000, DamageAmount: 5 }, [
      hit,
      { Trigger: fired, Action: gain('DamageAmount', unscaled('DamageAmount', self)) },
    ]);
    const result = run([stone, booster(1)], 3000);
    expect(result.unsupported).toEqual([]);
    // 5 + 10 = 15 at 1 s, then doubled each use: 30, 60.
    expect(damage(result, 'stone')).toEqual([15, 30, 60]);
  });

  it('reads the Item its target names (Spotlight: "Double the Damage of the item to the left")', () => {
    const left = { $type: 'TTargetCardPositional', Origin: 'Self', TargetMode: 'LeftCard' };
    const sword = card('sword', 0, { CooldownMax: 1000, DamageAmount: 4 }, [hit]);
    const spotlight = card('spotlight', 1, { CooldownMax: 1000 }, [
      { Trigger: fired, Action: gain('DamageAmount', unscaled('DamageAmount', left), left) },
    ]);
    const result = run([sword, spotlight, booster(2)], 2000);
    expect(result.unsupported).toEqual([]);
    // 4 + 10 = 14 at 1 s, then doubled to 28 for 2 s.
    expect(damage(result, 'sword')).toEqual([14, 28]);
  });

  it('is reported for an attribute the engine does not read', () => {
    const odd = card('odd', 0, { CooldownMax: 1000 }, [
      { Trigger: fired, Action: gain('DamageAmount', unscaled('Mystery', self)) },
    ]);
    expect(run([odd], 50).unsupported.map((u) => u.reason)).toEqual(['attribute Mystery is not simulated yet']);
  });
});
