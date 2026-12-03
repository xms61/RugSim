import { describe, expect, it } from 'vitest';
import { type FightCard, type FightConstants, simulateFight } from './fight';

// A card value with no target ("equal to their Crit Chance") reads each Item the change lands on, on fixture Items
// shaped like the game's JSON (docs/GAME_DATA.md).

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

const fired = { $type: 'TTriggerOnCardFired' };
const fixed = (value: number) => ({ $type: 'TFixedValue', Value: value });
const others = { $type: 'TTargetCardSection', TargetSection: 'SelfHand', ExcludeSelf: true };
/** Their own attribute: a card value with a null target, as the data writes it. */
const their = (attribute: string, modifier: unknown = null, type = 'TReferenceValueCardAttribute') => ({
  $type: type,
  AttributeType: attribute,
  Target: null,
  DefaultValue: 0,
  Modifier: modifier,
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

const run = (player: FightCard[], enemy: FightCard[], maxMs: number) =>
  simulateFight({
    player: { health: 5000, cards: player },
    enemy: { health: 5000, cards: enemy },
    constants,
    seed: 1,
    maxMs,
  });

describe('a card value with no target', () => {
  it('is read from each Item an attribute change lands on (Eagle Sigil: "equal to their Crit Chance")', () => {
    const sigil = card('sigil', 0, { CooldownMax: 1000, CritChance: 90 }, [
      {
        Trigger: fired,
        Action: {
          $type: 'TActionCardModifyAttribute',
          AttributeType: 'DamageAmount',
          Operation: 'Add',
          Value: their('CritChance'),
          Target: others,
        },
      },
    ]);
    const result = run([sigil, card('a', 1, { CritChance: 10 }), card('b', 2, { CritChance: 30 })], [], 1000);
    expect(result.unsupported).toEqual([]);
    expect(result.events.filter((e) => e.kind === 'modify').map((e) => [e.target, e.amount])).toEqual([
      ['a', 10],
      ['b', 30],
    ]);
    expect(result.finalAttributes.b?.DamageAmount).toBe(30);
  });

  it('is read from each Item an aura holds on (Streaming Setup: "+Damage equal to their Value")', () => {
    const setup = card('setup', 0, { SellPrice: 100 });
    setup.auras = {
      a: {
        Id: 'a',
        Action: {
          $type: 'TAuraActionCardModifyAttribute',
          AttributeType: 'DamageAmount',
          Operation: 'Add',
          Value: their('SellPrice'),
          Target: others,
        },
      },
    };
    setup.auraIds = ['a'];
    const result = run(
      [setup, card('a', 1, { SellPrice: 3, DamageAmount: 1 }), card('b', 2, { SellPrice: 5 })],
      [],
      50,
    );
    expect(result.unsupported).toEqual([]);
    expect(result.finalAttributes.a?.DamageAmount).toBe(4);
    expect(result.finalAttributes.b?.DamageAmount).toBe(5);
  });

  /** "Your other items have +Damage equal to their Value", with an optional modifier. */
  const setupWith = (modifier: unknown = null, attributes: Record<string, number> = {}) => {
    const setup = card('setup', 0, { SellPrice: 100, ...attributes });
    setup.auras = {
      a: {
        Id: 'a',
        Action: {
          $type: 'TAuraActionCardModifyAttribute',
          AttributeType: 'DamageAmount',
          Operation: 'Add',
          Value: their('SellPrice', modifier),
          Target: others,
        },
      },
    };
    setup.auraIds = ['a'];
    return setup;
  };

  it('follows the Item’s attribute as auras and changes move it', () => {
    // b doubles its own Value with an aura, and gains 7 Value when used at 1 s.
    const b = card('b', 1, { CooldownMax: 1000, SellPrice: 5 }, [
      {
        Trigger: fired,
        Action: {
          $type: 'TActionCardModifyAttribute',
          AttributeType: 'SellPrice',
          Operation: 'Add',
          Value: fixed(7),
          Target: { $type: 'TTargetCardSelf' },
        },
      },
    ]);
    b.auras = {
      d: {
        Id: 'd',
        Action: {
          $type: 'TAuraActionCardModifyAttribute',
          AttributeType: 'SellPrice',
          Operation: 'Multiply',
          Value: fixed(2),
          Target: { $type: 'TTargetCardSelf' },
        },
      },
    };
    b.auraIds = ['d'];
    const before = run([setupWith(), b], [], 50);
    expect(before.unsupported).toEqual([]);
    expect(before.finalAttributes.b?.DamageAmount).toBe(10);
    expect(run([setupWith(), b], [], 1000).finalAttributes.b?.DamageAmount).toBe(24);
  });

  it('reads only the targetless part from the Item it lands on (Clean Storefront: "{aura.9} times their Value")', () => {
    const times = {
      ModifyMode: 'Multiply',
      Value: { $type: 'TReferenceValueCardAttribute', AttributeType: 'Custom_0', Target: { $type: 'TTargetCardSelf' } },
      ShouldRound: true,
    };
    const result = run([setupWith(times, { Custom_0: 2 }), card('a', 1, { SellPrice: 10, Custom_0: 99 })], [], 50);
    expect(result.unsupported).toEqual([]);
    expect(result.finalAttributes.a?.DamageAmount).toBe(20);
  });

  it('is read from the target with its modifier, for an enemy Item (Sunderer: "loses 10% Shield")', () => {
    const sunderer = card('sunderer', 0, { CooldownMax: 1000, ShieldApplyAmount: 1000 }, [
      {
        Trigger: fired,
        Action: {
          $type: 'TActionCardModifyAttribute',
          AttributeType: 'ShieldApplyAmount',
          Operation: 'Subtract',
          Value: their(
            'ShieldApplyAmount',
            { ModifyMode: 'Multiply', Value: fixed(0.1), ShouldRound: true },
            'TReferenceValueCardAttributeUnscaled',
          ),
          TargetCount: fixed(1),
          Target: { $type: 'TTargetCardRandom', TargetSection: 'OpponentHand' },
        },
      },
    ]);
    const result = run([sunderer], [card('wall', 0, { ShieldApplyAmount: 50 })], 1000);
    expect(result.unsupported).toEqual([]);
    expect(result.finalAttributes.wall?.ShieldApplyAmount).toBe(45);
  });

  it('is still the Item itself where nothing is being changed (an amount to deal)', () => {
    const own = card('own', 0, { CooldownMax: 1000, Custom_0: 7 }, [
      {
        Trigger: fired,
        Action: {
          $type: 'TActionPlayerDamage',
          Target: { $type: 'TTargetPlayerRelative', TargetMode: 'Opponent' },
          Value: their('Custom_0'),
        },
      },
    ]);
    const result = run([own], [], 1000);
    expect(result.events.filter((e) => e.kind === 'damage').map((e) => e.amount)).toEqual([7]);
  });
});
