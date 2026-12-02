import { describe, expect, it } from 'vitest';
import { type FightCard, type FightConstants, simulateFight } from './fight';

// Effects that change a player's attribute (`TActionPlayerModifyAttribute`), on fixture Items shaped like the game's
// JSON (docs/GAME_DATA.md).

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
const started = { $type: 'TTriggerOnFightStarted', CombatType: null };
const fixed = (value: number) => ({ $type: 'TFixedValue', Value: value });
const lasting = { $type: 'TDeterminantDuration', DurationType: 'UntilEndOfCombat' };
const modify = (attribute: string, operation: string, value: number, target: unknown, duration: unknown = lasting) => ({
  $type: 'TActionPlayerModifyAttribute',
  AttributeType: attribute,
  Operation: operation,
  Value: fixed(value),
  Duration: duration,
  Target: target,
});
const forMs = (ms: number) => ({ $type: 'TCombatDuration', DurationInMs: ms });

function card(
  key: string,
  socket: number,
  attributes: Record<string, number>,
  abilities: Record<string, unknown>[],
): FightCard {
  return {
    key,
    name: key,
    socket,
    width: 1,
    attributes,
    abilities: Object.fromEntries(abilities.map((a, i) => [String(i), { Id: String(i), ...a }])),
    abilityIds: abilities.map((_, i) => String(i)),
    auras: {},
    auraIds: [],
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
const hitter = (key: string, socket: number, cooldown: number, damage: number) =>
  card(key, socket, { CooldownMax: cooldown, DamageAmount: damage }, [
    { Trigger: fired, Action: { $type: 'TActionPlayerDamage', Target: opponent } },
  ]);

describe('max Health', () => {
  it('rises with current Health, and "when you gain Max Health" goes off (Tea Set)', () => {
    const teaSet = card('tea', 0, { CooldownMax: 1000 }, [
      { Trigger: fired, Action: modify('HealthMax', 'Add', 50, me) },
      {
        Trigger: {
          $type: 'TTriggerOnPlayerAttributeChanged',
          Subject: me,
          AttributeType: 'HealthMax',
          ChangeType: 'Gain',
          Source: null,
        },
        Action: { $type: 'TActionPlayerDamage', Target: opponent, Value: fixed(7) },
      },
    ]);
    const result = run([teaSet], [], 1500);
    expect(result.unsupported).toEqual([]);
    expect(result.final.player.maxHealth).toBe(1050);
    expect(result.final.player.health).toBe(1050);
    expect(result.byCard.tea?.damage).toBe(7);
  });

  it('falls, and Health above it falls to it (assumed)', () => {
    const shrink = card('shrink', 0, { CooldownMax: 1000 }, [
      { Trigger: fired, Action: modify('HealthMax', 'Subtract', 100, opponent) },
    ]);
    const result = run([shrink], [], 1500);
    expect(result.unsupported).toEqual([]);
    expect(result.final.enemy.maxHealth).toBe(900);
    expect(result.final.enemy.health).toBe(900);
  });

  it('tells "when you lose Max Health" and "when you lose Health" when it falls', () => {
    const loses = (attribute: string) => ({
      $type: 'TTriggerOnPlayerAttributeChanged',
      Subject: me,
      AttributeType: attribute,
      ChangeType: 'Loss',
      Source: null,
    });
    const watch = card('watch', 0, {}, [
      { Trigger: loses('HealthMax'), Action: { $type: 'TActionPlayerDamage', Target: opponent, Value: fixed(3) } },
      { Trigger: loses('Health'), Action: { $type: 'TActionPlayerDamage', Target: opponent, Value: fixed(5) } },
    ]);
    const shrink = card('shrink', 0, { CooldownMax: 1000 }, [
      { Trigger: fired, Action: modify('HealthMax', 'Subtract', 100, opponent) },
    ]);
    const result = run([shrink], [watch], 1100);
    expect(result.byCard.watch?.damage).toBe(8);
  });
});

describe('"you take no damage"', () => {
  it('stops Damage while it lasts (Invulnerability Potion)', () => {
    const potion = card('potion', 0, {}, [
      { Trigger: started, Action: modify('PercentDamageReduction', 'Add', 100, me, forMs(1500)) },
    ]);
    const result = run([potion], [hitter('axe', 0, 1000, 10)], 2100);
    expect(result.unsupported).toEqual([]);
    // The hit at 1 s is stopped; the one at 2 s lands, and only it counts as dealt.
    expect(result.final.player.health).toBe(990);
    expect(result.byCard.axe?.damage).toBe(10);
    expect(result.events.filter((e) => e.kind === 'damage').map((e) => e.amount)).toEqual([0, 10]);
  });

  it('stops Burn ticks before the Shield they would use, and credits none (assumed)', () => {
    const potion = card('potion', 0, {}, [
      { Trigger: started, Action: modify('PercentDamageReduction', 'Add', 100, me, forMs(1000)) },
      { Trigger: started, Action: { $type: 'TActionPlayerShieldApply', Target: me, Value: fixed(5) } },
    ]);
    const torch = card('torch', 0, {}, [
      { Trigger: started, Action: { $type: 'TActionPlayerBurnApply', Target: opponent, Value: fixed(10) } },
    ]);
    const result = run([potion], [torch], 600);
    expect(result.final.player.health).toBe(1000);
    expect(result.final.player.shield).toBe(5);
    expect(result.byCard.torch?.burn).toBe(0);
  });

  it('stops Poison ticks, and credits none (assumed)', () => {
    const potion = card('potion', 0, {}, [
      { Trigger: started, Action: modify('PercentDamageReduction', 'Add', 100, me, forMs(1500)) },
    ]);
    const vial = card('vial', 0, {}, [
      { Trigger: started, Action: { $type: 'TActionPlayerPoisonApply', Target: opponent, Value: fixed(10) } },
    ]);
    const result = run([potion], [vial], 1100);
    expect(result.final.player.health).toBe(1000);
    expect(result.byCard.vial?.poison).toBe(0);
  });

  it('stops the sandstorm, and credits none of it (assumed)', () => {
    const charm = card('charm', 0, {}, [
      { Trigger: started, Action: modify('PercentDamageReduction', 'Add', 100, me) },
    ]);
    const result = run([charm], [], 30200);
    expect(result.final.player.health).toBe(1000);
    expect(result.final.enemy.health).toBeLessThan(1000);
    expect(result.dealtTotal.enemy.storm).toBe(0);
    expect(result.dealtTotal.player.storm).toBeGreaterThan(0);
  });
});

describe('economy', () => {
  it('changes no Fight for Gold or Income, and reports nothing', () => {
    const dagger = card('dagger', 0, {}, [
      { Trigger: started, Action: modify('Gold', 'Add', 3, me, null) },
      { Trigger: started, Action: modify('Income', 'Add', 1, me, null) },
    ]);
    const result = run([dagger], [], 100);
    expect(result.unsupported).toEqual([]);
    expect(result.final.player.health).toBe(1000);
  });
});

describe('what stays reported', () => {
  it('reports other attributes, a timed max Health change and Multiply', () => {
    const odd = card('odd', 0, { CooldownMax: 1000 }, [
      { Trigger: fired, Action: modify('Rage', 'Subtract', 5, me, null) },
      { Trigger: fired, Action: modify('HealthMax', 'Add', 5, me, forMs(1000)) },
      { Trigger: fired, Action: modify('HealthMax', 'Multiply', 2, me) },
    ]);
    expect(run([odd], [], 50).unsupported.map((u) => u.reason)).toEqual([
      'changing player attribute Rage is not simulated yet',
      'a timed change to HealthMax is not simulated yet',
      'change operation Multiply is not simulated yet',
    ]);
  });
});
