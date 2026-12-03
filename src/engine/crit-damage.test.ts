import { describe, expect, it } from 'vitest';
import { type FightCard, type FightConstants, simulateFight } from './fight';

// Crit Damage ("This has double Crit Damage"): an aura on `DamageCrit`, on fixture Items shaped like the game's JSON
// (docs/GAME_DATA.md). The owner ruled that its points add to the crit multiplier (Cutlass crits for ×3, two sources
// for ×4) and that it raises only Damage.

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
const weapons = {
  $type: 'TTargetCardSection',
  TargetSection: 'SelfHand',
  ExcludeSelf: false,
  Conditions: { $type: 'TCardConditionalTag', Tags: ['Weapon'], Operator: 'Any' },
};

/** "+100 Crit Damage" on the given target, as the data writes it. */
const critDamage = (target: unknown) => ({
  Id: 'crit',
  ActiveIn: 'HandOnly',
  Action: {
    $type: 'TAuraActionCardModifyAttribute',
    AttributeType: 'DamageCrit',
    Operation: 'Add',
    Value: fixed(100),
    Target: target,
  },
  Prerequisites: null,
  WorksIn: 'Anywhere',
});

function card(
  key: string,
  socket: number,
  attributes: Record<string, number>,
  abilities: Record<string, unknown>[] = [],
  auras: Record<string, unknown>[] = [],
): FightCard {
  return {
    key,
    name: key,
    socket,
    width: 1,
    attributes,
    tags: ['Weapon'],
    abilities: Object.fromEntries(abilities.map((a, i) => [String(i), { Id: String(i), ...a }])),
    abilityIds: abilities.map((_, i) => String(i)),
    auras: Object.fromEntries(auras.map((a, i) => [String(i), { ...a, Id: String(i) }])),
    auraIds: auras.map((_, i) => String(i)),
  };
}

const run = (player: FightCard[], enemy: FightCard[] = [], maxMs = 1000) =>
  simulateFight({
    player: { health: 1000, cards: player },
    enemy: { health: 1000, cards: enemy },
    constants,
    seed: 1,
    maxMs,
  });

/** "Deal 10 Damage. This has double Crit Damage" (Cutlass), here always critting. */
const cutlass = (attributes: Record<string, number> = {}) =>
  card(
    'cutlass',
    0,
    { CooldownMax: 1000, DamageAmount: 10, CritChance: 100, ...attributes },
    [hit],
    [critDamage({ $type: 'TTargetCardSelf', Conditions: null })],
  );

const damages = (result: ReturnType<typeof run>) =>
  result.events.filter((e) => e.kind === 'damage').map((e) => [e.amount, e.crit]);

describe('Crit Damage', () => {
  it('adds its points to the crit multiplier (Cutlass: a crit deals ×3)', () => {
    const result = run([cutlass()]);
    expect(result.unsupported).toEqual([]);
    expect(damages(result)).toEqual([[30, true]]);
    expect(result.final.enemy.health).toBe(970);
  });

  it('changes nothing without a crit', () => {
    const result = run([cutlass({ CritChance: 0 })]);
    expect(result.unsupported).toEqual([]);
    expect(damages(result)).toEqual([[10, false]]);
  });

  it('adds up across sources rather than multiplying (owner: two sources deal ×4)', () => {
    // "Your Weapons deal double Crit Damage" (Foreboding Winds), on top of Cutlass's own.
    const winds = card('winds', 1, {}, [], [critDamage(weapons)]);
    const result = run([cutlass(), winds]);
    expect(result.unsupported).toEqual([]);
    expect(damages(result)).toEqual([[40, true]]);
  });

  it('reaches another Item through an aura (Foreboding Winds on a plain Weapon)', () => {
    const sword = card('sword', 0, { CooldownMax: 1000, DamageAmount: 10, CritChance: 100 }, [hit]);
    const winds = card('winds', 1, {}, [], [critDamage(weapons)]);
    expect(damages(run([sword]))).toEqual([[20, true]]);
    expect(damages(run([sword, winds]))).toEqual([[30, true]]);
  });

  it('raises only Damage: the same crit’s Burn, Poison, Shield, Heal and Regen stay ×2 (owner)', () => {
    const skewer = cutlass({
      CooldownMax: 2000,
      BurnApplyAmount: 10,
      PoisonApplyAmount: 10,
      ShieldApplyAmount: 10,
      HealAmount: 10,
      RegenApplyAmount: 10,
    });
    skewer.abilities = {
      ...skewer.abilities,
      b: { Id: 'b', Trigger: fired, Action: { $type: 'TActionPlayerBurnApply', Target: opponent } },
      p: { Id: 'p', Trigger: fired, Action: { $type: 'TActionPlayerPoisonApply', Target: opponent } },
      s: { Id: 's', Trigger: fired, Action: { $type: 'TActionPlayerShieldApply', Target: me } },
      h: { Id: 'h', Trigger: fired, Action: { $type: 'TActionPlayerHeal', Target: me } },
      r: { Id: 'r', Trigger: fired, Action: { $type: 'TActionPlayerRegenApply', Target: me } },
    };
    skewer.abilityIds = [...(skewer.abilityIds ?? []), 'b', 'p', 's', 'h', 'r'];
    // An enemy hit at 1 s, so the Heal at 2 s has Health to restore.
    const bruiser = card('bruiser', 0, { CooldownMax: 1000, DamageAmount: 100 }, [hit]);
    const result = run([skewer], [bruiser], 2000);
    expect(result.unsupported).toEqual([]);
    const amounts = (kind: string) =>
      result.events.filter((e) => e.kind === kind && e.cardKey === 'cutlass').map((e) => e.amount);
    expect(amounts('damage')).toEqual([30]);
    expect(amounts('burn')).toEqual([20]);
    expect(amounts('poison')).toEqual([20]);
    expect(amounts('shield')).toEqual([20]);
    expect(amounts('heal')).toEqual([20]);
    expect(amounts('regen')).toEqual([20]);
  });

  it('feeds Lifesteal the raised Damage', () => {
    const bruiser = card('bruiser', 0, { CooldownMax: 1000, DamageAmount: 100 }, [hit]);
    // The enemy hits for 100 at 1 s; the crit at 2 s deals 30 and restores 30, before the enemy's 2 s hit.
    const result = run([cutlass({ Lifesteal: 100, CooldownMax: 2000 })], [bruiser], 2000);
    expect(result.unsupported).toEqual([]);
    expect(result.events.filter((e) => e.kind === 'lifesteal').map((e) => e.amount)).toEqual([30]);
    expect(result.final.player.health).toBe(830);
  });

  it('can be read by a condition (an Item with Crit Damage)', () => {
    // "Your Items with Crit Damage have +5 Damage", made up to read the attribute.
    const reader = card(
      'reader',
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
            Target: {
              $type: 'TTargetCardSection',
              TargetSection: 'SelfHand',
              Conditions: {
                $type: 'TCardConditionalAttribute',
                Attribute: 'DamageCrit',
                ComparisonOperator: 'GreaterThan',
                ComparisonValue: fixed(0),
              },
            },
          },
        },
      ],
    );
    const result = run([cutlass(), reader]);
    expect(result.unsupported).toEqual([]);
    expect(result.finalAttributes.cutlass?.DamageAmount).toBe(15);
    expect(result.finalAttributes.reader?.DamageAmount ?? 0).toBe(0);
  });
});
