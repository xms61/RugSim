import { describe, expect, it } from 'vitest';
import { type FightCard, type FightConstants, simulateFight } from './fight';

// Lifesteal, on fixture Items shaped like the game's JSON (docs/GAME_DATA.md). The owner ruled that it heals for the
// full Damage, Shield included, and only restores Health: no cleansing, unlike a Heal.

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
const hit = { Trigger: fired, Action: { $type: 'TActionPlayerDamage', Target: opponent } };

function card(
  key: string,
  socket: number,
  attributes: Record<string, number>,
  abilities: Record<string, unknown>[] = [],
  tags: string[] = [],
): FightCard {
  return {
    key,
    name: key,
    socket,
    width: 1,
    attributes,
    tags,
    abilities: Object.fromEntries(abilities.map((a, i) => [String(i), { Id: String(i), ...a }])),
    abilityIds: abilities.map((_, i) => String(i)),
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

/** An enemy Item that hits for 100 every second, after the player's Items, so the player has Health to restore. */
const bruiser = (socket = 0) => card('bruiser', socket, { CooldownMax: 1000, DamageAmount: 100 }, [hit]);
const fang = (attributes: Record<string, number> = {}) =>
  card('fang', 0, { CooldownMax: 2000, DamageAmount: 30, Lifesteal: 100, ...attributes }, [hit], ['Weapon']);

describe('Lifesteal', () => {
  it('restores the Health of the Item’s player by the Damage it deals', () => {
    const result = run([fang()], [bruiser()], 2000);
    expect(result.unsupported).toEqual([]);
    // 1000 - 100 at 1 s, + 30 at 2 s, - 100 at 2 s.
    expect(result.final.player.health).toBe(830);
    expect(
      result.events.filter((e) => e.kind === 'lifesteal').map((e) => [e.t, e.cardKey, e.target, e.amount]),
    ).toEqual([[2000, 'fang', 'player', 30]]);
    expect(result.byCard.fang?.lifesteal).toBe(30);
    expect(result.byCard.fang?.heal).toBe(0);
  });

  it('counts the Damage a Shield took, so it heals for the full Damage (owner)', () => {
    const wall = card('wall', 1, { CooldownMax: 1000, ShieldApplyAmount: 50 }, [
      { Trigger: fired, Action: { $type: 'TActionPlayerShieldApply', Target: me } },
    ]);
    const result = run([fang()], [bruiser(), wall], 2000);
    expect(result.final.enemy.health).toBe(1000);
    expect(result.final.player.health).toBe(830);
  });

  it('heals the Damage of a crit, and never above Max Health', () => {
    const sure = fang({ CritChance: 100 });
    const crit = run([sure], [bruiser()], 2000);
    expect(crit.final.player.health).toBe(860);
    // Nothing to restore at full Health.
    const full = run([fang()], [], 2000);
    expect(full.final.player.health).toBe(1000);
    expect(full.events.filter((e) => e.kind === 'lifesteal').map((e) => e.amount)).toEqual([0]);
  });

  it('does nothing without Lifesteal', () => {
    const result = run([fang({ Lifesteal: 0 })], [bruiser()], 2000);
    expect(result.final.player.health).toBe(800);
    expect(result.events.filter((e) => e.kind === 'lifesteal')).toEqual([]);
  });

  it('removes no Burn or Poison and doesn’t count as a Heal (owner; bazaardb)', () => {
    const poisoner = card('poisoner', 1, { CooldownMax: 1000, PoisonApplyAmount: 10 }, [
      { Trigger: fired, Action: { $type: 'TActionPlayerPoisonApply', Target: opponent } },
    ]);
    const watcher = card('watcher', 1, {}, [
      {
        Trigger: {
          $type: 'TTriggerOnCardPerformedHeal',
          Subject: { $type: 'TTargetCardSection', TargetSection: 'SelfHand' },
        },
        Action: { $type: 'TActionPlayerShieldApply', Target: me, Value: fixed(1) },
      },
    ]);
    const result = run([fang(), watcher], [bruiser(), poisoner], 2000);
    expect(result.unsupported).toEqual([]);
    // Poison 10 at 1 s and 10 more at 2 s, none taken off by the Lifesteal at 2 s.
    expect(result.final.player.poison).toBe(20);
    expect(result.events.filter((e) => e.kind === 'shield')).toEqual([]);
  });

  it('heals once for an Item that has it twice', () => {
    const result = run([fang({ Lifesteal: 200 })], [bruiser()], 2000);
    expect(result.final.player.health).toBe(830);
  });

  it('can be given in the Fight (Runic Potion: "A Weapon gains Lifesteal")', () => {
    const potion = card('potion', 1, { CooldownMax: 1000 }, [
      {
        Trigger: fired,
        Action: {
          $type: 'TActionCardModifyAttribute',
          AttributeType: 'Lifesteal',
          Operation: 'Add',
          Value: fixed(100),
          Duration: { $type: 'TDeterminantDuration', DurationType: 'UntilEndOfCombat' },
          TargetCount: fixed(1),
          Target: {
            $type: 'TTargetCardRandom',
            TargetSection: 'SelfHand',
            Conditions: { $type: 'TCardConditionalTag', Tags: ['Weapon'], Operator: 'Any' },
          },
        },
      },
    ]);
    const result = run([fang({ Lifesteal: 0 }), potion], [bruiser()], 2000);
    expect(result.unsupported).toEqual([]);
    expect(result.final.player.health).toBe(830);
  });

  it('comes from an aura, and conditions can read it (Mortal Coil: "The Weapon to the left has Lifesteal")', () => {
    const coil = card('coil', 1, {});
    coil.auras = {
      a: {
        Id: 'a',
        Action: {
          $type: 'TAuraActionCardModifyAttribute',
          AttributeType: 'Lifesteal',
          Operation: 'Add',
          Value: fixed(100),
          Target: { $type: 'TTargetCardPositional', TargetMode: 'LeftCard' },
        },
      },
      b: {
        Id: 'b',
        // "Your Lifesteal Weapons have +100% Crit Chance" (Runic Great Axe).
        Action: {
          $type: 'TAuraActionCardModifyAttribute',
          AttributeType: 'CritChance',
          Operation: 'Add',
          Value: fixed(100),
          Target: {
            $type: 'TTargetCardSection',
            TargetSection: 'SelfHand',
            Conditions: {
              $type: 'TCardConditionalAttribute',
              Attribute: 'Lifesteal',
              ComparisonOperator: 'GreaterThan',
              ComparisonValue: fixed(0),
            },
          },
        },
      },
    };
    coil.auraIds = ['a', 'b'];
    const result = run([fang({ Lifesteal: 0 }), coil], [bruiser()], 2000);
    expect(result.unsupported).toEqual([]);
    // A 60 crit, all restored.
    expect(result.final.player.health).toBe(860);
  });
});
