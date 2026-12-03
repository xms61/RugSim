import { describe, expect, it } from 'vitest';
import { type FightCard, type FightConstants, simulateFight } from './fight';

// "Use this item": `TActionCardForceUse`, on fixture Items shaped like the game's JSON (docs/GAME_DATA.md).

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
const mySection = (excludeSelf = true) => ({
  $type: 'TTargetCardSection',
  TargetSection: 'SelfHand',
  ExcludeSelf: excludeSelf,
});
const forceUse = (target: unknown) => ({ $type: 'TActionCardForceUse', Target: target });
const damage = { $type: 'TActionPlayerDamage', Target: opponent };

function card(
  key: string,
  socket: number,
  attributes: Record<string, number>,
  abilities: Record<string, unknown>[],
  hiddenTags: string[] = [],
): FightCard {
  return {
    key,
    name: key,
    socket,
    width: 1,
    attributes,
    abilities: Object.fromEntries(abilities.map((a, i) => [String(i), { Id: String(i), ...a }])),
    abilityIds: abilities.map((_, i) => String(i)),
    hiddenTags,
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
/** An enemy Item that, when the Fight starts, does `action` to the player's Items tagged Toy. */
const atStart = (action: Record<string, unknown>) =>
  card('foe', 0, { FreezeAmount: 5000 }, [
    {
      Trigger: { $type: 'TTriggerOnFightStarted' },
      Action: {
        ...action,
        Target: {
          $type: 'TTargetCardSection',
          TargetSection: 'OpponentHand',
          Conditions: { $type: 'TCardConditionalTag', Tags: ['Toy'], Operator: 'Any' },
        },
      },
    },
  ]);
const toy = (item: FightCard, key: string): FightCard => ({ ...item, key, name: key, tags: ['Toy'] });

/** An Item that uses all your other Items each time it is used (The Eclipse, Remote Control). */
const remote = (socket: number, cooldown = 1000) =>
  card('remote', socket, { CooldownMax: cooldown }, [{ Trigger: fired, Action: forceUse(mySection()) }]);
const gun = (socket: number, attributes: Record<string, number> = {}) =>
  card('gun', socket, { CooldownMax: 3000, DamageAmount: 10, ...attributes }, [{ Trigger: fired, Action: damage }]);

describe('using an Item', () => {
  it('uses it as if its cooldown finished, and leaves its cooldown alone', () => {
    const result = run([remote(0), gun(1)], [], 3000);
    expect(result.unsupported).toEqual([]);
    const uses = result.events.filter((e) => e.kind === 'use' && e.cardKey === 'gun').map((e) => e.t);
    // Used by the remote at 1, 2 and 3 s, and by its own cooldown at 3 s.
    expect(uses).toEqual([1000, 2000, 3000, 3000]);
    expect(result.byCard.gun?.damage).toBe(40);
  });

  it('uses it once per Multicast', () => {
    const result = run([remote(0), gun(1, { Multicast: 2 })], [], 1300);
    expect(result.events.filter((e) => e.kind === 'use' && e.cardKey === 'gun').map((e) => e.t)).toEqual([1000, 1250]);
  });

  it('tells "when you use an Item" (The Eclipse)', () => {
    const watcher = card('watcher', 2, {}, [
      {
        Trigger: { $type: 'TTriggerOnItemUsed', Subject: mySection() },
        Action: { ...damage, Value: { $type: 'TFixedValue', Value: 1 } },
      },
    ]);
    // The remote's own use and the gun's, the second 0.25 s later.
    const result = run([remote(0), gun(1), watcher], [], 1250);
    expect(result.byCard.watcher?.damage).toBe(2);
  });

  it('never uses a Frozen Item', () => {
    const weapons = {
      $type: 'TCardConditionalAttribute',
      Attribute: 'DamageAmount',
      ComparisonOperator: 'GreaterThan',
      ComparisonValue: { $type: 'TFixedValue', Value: 0 },
    };
    const freezer = card('freezer', 0, { CooldownMax: 1000, FreezeAmount: 2000 }, [
      {
        Trigger: fired,
        Action: {
          $type: 'TActionCardFreeze',
          Target: { $type: 'TTargetCardSection', TargetSection: 'OpponentHand', Conditions: weapons },
        },
      },
    ]);
    // Frozen at 1 s until 3 s, when the remote tries at 2 s.
    const result = run([remote(0, 2000), gun(1)], [freezer], 2000);
    expect(result.events.filter((e) => e.kind === 'use').map((e) => e.cardKey)).toEqual([
      'freezer',
      'remote',
      'freezer',
    ]);
    expect(result.byCard.gun?.uses).toBe(0);
  });

  it('never uses an Item with no cooldown, or one out of Ammo, and spends Ammo when it does', () => {
    const charm = card('charm', 2, {}, []);
    const result = run([remote(0), gun(1, { AmmoMax: 1 }), charm], [], 2000);
    expect(result.unsupported).toEqual([]);
    expect(result.byCard.charm?.uses).toBe(0);
    // Its only Ammo goes at 1 s, so at 2 s there is none.
    expect(result.byCard.gun?.uses).toBe(1);
    expect(result.finalAttributes.gun?.Ammo).toBe(0);
  });

  it('counts the Ammo a use already due in the same moment will spend', () => {
    // The gun's own cooldown also fills at 1 s, so its one Ammo is already spoken for.
    const result = run([remote(0), gun(1, { CooldownMax: 1000, AmmoMax: 1 })], [], 1000);
    expect(result.byCard.gun?.uses).toBe(1);
    expect(result.finalAttributes.gun?.Ammo).toBe(0);
  });

  it('never uses a Destroyed Item', () => {
    const result = run([remote(0), toy(gun(1), 'gun')], [atStart({ $type: 'TActionCardDisable' })], 1000);
    expect(result.events.filter((e) => e.kind === 'destroy').map((e) => e.t)).toEqual([0]);
    expect(result.byCard.gun?.uses).toBe(0);
  });

  it('uses it at once, before the next Item due in the same moment', () => {
    const other = card('other', 2, { CooldownMax: 1000, DamageAmount: 1 }, [{ Trigger: fired, Action: damage }]);
    const result = run([remote(0), gun(1, { CooldownMax: 60000 }), other], [], 1000);
    // The remote uses the gun and other in place; other's own cooldown comes after.
    expect(result.events.filter((e) => e.kind === 'use').map((e) => e.cardKey)).toEqual([
      'remote',
      'gun',
      'other',
      'other',
    ]);
  });

  it('picks at random only among Items it can use (Keychain)', () => {
    const keychain = card('keychain', 0, { CooldownMax: 1000 }, [
      {
        Trigger: fired,
        Action: forceUse({ $type: 'TTargetCardRandom', TargetSection: 'SelfHand', ExcludeSelf: true }),
      },
    ]);
    for (let seed = 1; seed <= 20; seed++) {
      const result = run(
        [keychain, gun(1), toy(gun(2), 'iced')],
        [atStart({ $type: 'TActionCardFreeze' })],
        1000,
        seed,
      );
      expect(result.byCard.gun?.uses).toBe(1);
      expect(result.byCard.iced?.uses).toBe(0);
    }
  });
});

describe('using an Item again', () => {
  it('spends Tempo for each use again while it can pay (Death Metal Drum Kit)', () => {
    const kit = card(
      'kit',
      0,
      { CooldownMax: 3000, DamageAmount: 10, TempoCost: 1 },
      [
        { Trigger: fired, Action: damage },
        {
          Trigger: fired,
          Priority: 'Low',
          Action: {
            ...forceUse(self),
            Cost: {
              $type: 'TActionCostPlayerAttribute',
              PlayerAttributeType: 'Tempo',
              Value: {
                $type: 'TReferenceValueCardAttribute',
                AttributeType: 'TempoCost',
                Target: self,
                DefaultValue: 0,
              },
            },
          },
        },
      ],
      ['TempoReference'],
    );
    // 2 Tempo by 3 s (1.05 and 2.1 s): its own use, then two more.
    const result = run([kit], [], 3000);
    expect(result.unsupported).toEqual([]);
    expect(result.byCard.kit?.uses).toBe(3);
    expect(result.final.player.tempo).toBe(0);
  });

  it('stops two Items that use each other, and says so', () => {
    const a = remote(0);
    const b = { ...remote(1, 60000), key: 'other' };
    const result = run([a, b], [], 1000);
    expect(result.unsupported.map((u) => u.reason)).toEqual([
      'more than 200 triggered abilities went off at 1.0 s, so the engine stopped there',
    ]);
  });
});
