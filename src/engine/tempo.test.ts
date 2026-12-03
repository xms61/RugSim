import { describe, expect, it } from 'vitest';
import { type FightCard, type FightConstants, simulateFight } from './fight';

// Tempo: its gain over time, `TActionPlayerTempoApply`, and Tempo costs (`TActionCostPlayerAttribute`), on fixture
// Items shaped like the game's JSON (docs/GAME_DATA.md).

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
const self = { $type: 'TTargetCardSelf' };
const tempoCost = (times = 1) => ({
  $type: 'TActionCostPlayerAttribute',
  PlayerAttributeType: 'Tempo',
  Value: {
    $type: 'TReferenceValueCardAttribute',
    AttributeType: 'TempoCost',
    Target: self,
    DefaultValue: 0,
    Modifier: times === 1 ? null : { ModifyMode: 'Multiply', Value: fixed(times), ShouldRound: true },
  },
});
const tempoChanged = (change: 'Gain' | 'Loss') => ({
  $type: 'TTriggerOnPlayerAttributeChanged',
  Subject: me,
  AttributeType: 'Tempo',
  ChangeType: change,
  Source: null,
});

function card(
  key: string,
  socket: number,
  attributes: Record<string, number>,
  abilities: Record<string, unknown>[],
  hiddenTags: string[] = [],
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
    hiddenTags,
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
const idle = (key: string, hiddenTags: string[] = [], attributes: Record<string, number> = {}) =>
  card(key, 0, { CooldownMax: 60000, ...attributes }, [], hiddenTags);

describe('Tempo over time', () => {
  it('arrives every 1.05 s for a player with a Tempo card', () => {
    const result = run([idle('drum', ['TempoReference'])], [idle('rock')], 3200);
    expect(result.unsupported).toEqual([]);
    expect(result.final.player.tempo).toBe(3);
    expect(result.events.filter((e) => e.kind === 'tempo').map((e) => e.t)).toEqual([1050, 2100, 3150]);
    // A player without one gains none (data: "Base Tempo Gain Cooldown Effect").
    expect(result.final.enemy.tempo).toBe(0);
  });

  it('counts an Item with a Tempo cost as a Tempo card', () => {
    const result = run([idle('horn', [], { TempoCost: 1 })], [], 1100);
    expect(result.final.player.tempo).toBe(1);
  });
});

describe('gaining Tempo', () => {
  it('adds it, and "when you gain Tempo" reads how much (Puffer Jacket)', () => {
    const stick = card('stick', 0, { CooldownMax: 1000, TempoApplyAmount: 3 }, [
      { Trigger: fired, Action: { $type: 'TActionPlayerTempoApply', Target: me } },
    ]);
    const jacket = card('jacket', 1, { Custom_2: 0 }, [
      {
        Trigger: tempoChanged('Gain'),
        Action: {
          $type: 'TActionCardModifyAttribute',
          AttributeType: 'Custom_2',
          Operation: 'Add',
          Value: { $type: 'TReferenceValueAttributeChange', DefaultValue: 0 },
          Target: self,
        },
      },
    ]);
    // No Tempo card here, so only the Item's 3 Tempo arrives.
    const result = run([stick, jacket], [], 1000);
    expect(result.unsupported).toEqual([]);
    expect(result.final.player.tempo).toBe(3);
    expect(result.finalAttributes.jacket?.Custom_2).toBe(3);
  });
});

describe('Tempo costs', () => {
  it('pays each cost it can afford, in order, and skips one it cannot (Cymbal)', () => {
    const cymbal = card(
      'cymbal',
      0,
      { CooldownMax: 5000, DamageAmount: 20, TempoCost: 1 },
      [
        { Trigger: fired, Action: { $type: 'TActionPlayerDamage', Target: opponent } },
        {
          Trigger: fired,
          Priority: 'Low',
          Action: { $type: 'TActionPlayerDamage', Target: opponent, Cost: tempoCost(1) },
        },
        {
          Trigger: fired,
          Priority: 'Low',
          Action: { $type: 'TActionPlayerDamage', Target: opponent, Cost: tempoCost(2) },
        },
        {
          Trigger: fired,
          Priority: 'Low',
          Action: { $type: 'TActionPlayerDamage', Target: opponent, Cost: tempoCost(10) },
        },
      ],
      ['TempoReference'],
    );
    // By 5 s it has 4 Tempo (1.05, 2.1, 3.15 and 4.2 s): 1 and 2 are paid, 10 is not.
    const result = run([cymbal], [], 5000);
    expect(result.unsupported).toEqual([]);
    expect(result.byCard.cymbal?.damage).toBe(60);
    expect(result.final.player.tempo).toBe(1);
  });

  it('tells "when you spend Tempo" (Straight Edge)', () => {
    const horn = card('horn', 0, { CooldownMax: 2000, HasteAmount: 1000, TempoCost: 1 }, [
      { Trigger: fired, Action: { $type: 'TActionCardHaste', Target: self, Cost: tempoCost() } },
    ]);
    const edge = card('edge', 1, {}, [
      { Trigger: tempoChanged('Loss'), Action: { $type: 'TActionPlayerDamage', Target: opponent, Value: fixed(7) } },
    ]);
    const result = run([horn, edge], [], 2000);
    expect(result.unsupported).toEqual([]);
    expect(result.byCard.edge?.damage).toBe(7);
  });

  it('reports a cost in anything but Tempo', () => {
    const odd = card('odd', 0, { CooldownMax: 1000 }, [
      {
        Trigger: fired,
        Action: {
          $type: 'TActionPlayerDamage',
          Target: opponent,
          Value: fixed(1),
          Cost: { $type: 'TActionCostPlayerAttribute', PlayerAttributeType: 'Gold', Value: fixed(1) },
        },
      },
    ]);
    expect(run([odd], [], 50).unsupported.map((u) => u.reason)).toEqual(['costs in Gold are not simulated yet']);
  });
});

describe('reading Tempo', () => {
  // Shaped like Ticket Terra and Guzheng: an aura makes an amount 3 for each Tempo you have.
  const perTempo = {
    Action: {
      $type: 'TAuraActionCardModifyAttribute',
      AttributeType: 'DamageAmount',
      Operation: 'Add',
      Value: {
        $type: 'TReferenceValuePlayerAttribute',
        AttributeType: 'Tempo',
        Target: me,
        DefaultValue: 0,
        Modifier: { ModifyMode: 'Multiply', Value: fixed(3), ShouldRound: true },
      },
      Target: self,
    },
  };

  it('sees Tempo just gained in the same use (Ticket Terra)', () => {
    const terra = card(
      'terra',
      0,
      { CooldownMax: 1000, TempoApplyAmount: 2, DamageAmount: 0 },
      [
        { Trigger: fired, Priority: 'Immediate', Action: { $type: 'TActionPlayerTempoApply', Target: me } },
        { Trigger: fired, Priority: 'Low', Action: { $type: 'TActionPlayerDamage', Target: opponent } },
      ],
      [],
      [perTempo],
    );
    const result = run([terra], [], 1000);
    expect(result.unsupported).toEqual([]);
    expect(result.byCard.terra?.damage).toBe(6);
  });

  it('sees Tempo just spent in the same use', () => {
    const horn = card(
      'horn',
      0,
      { CooldownMax: 2000, HasteAmount: 1000, TempoCost: 1, DamageAmount: 10 },
      [
        {
          Trigger: fired,
          Priority: 'Immediate',
          Action: { $type: 'TActionCardHaste', Target: self, Cost: tempoCost() },
        },
        { Trigger: fired, Priority: 'Low', Action: { $type: 'TActionPlayerDamage', Target: opponent } },
      ],
      [],
      [perTempo],
    );
    // 1 Tempo arrives at 1.05 s and is spent at 2 s, before the Damage reads it.
    const result = run([horn], [], 2000);
    expect(result.unsupported).toEqual([]);
    expect(result.byCard.horn?.damage).toBe(10);
  });
});

describe('a Destroyed Tempo card', () => {
  it('stops Tempo arriving', () => {
    const eye = card('eye', 0, { CooldownMax: 1500 }, [
      {
        Trigger: fired,
        Action: { $type: 'TActionCardDisable', Target: { $type: 'TTargetCardRandom', TargetSection: 'OpponentHand' } },
      },
    ]);
    const result = run([idle('drum', ['Tempo'])], [eye], 3200);
    expect(result.events.filter((e) => e.kind === 'destroy').map((e) => e.t)).toEqual([1500]);
    expect(result.events.filter((e) => e.kind === 'tempo').map((e) => e.t)).toEqual([1050]);
  });
});

describe('Tempo over time, more', () => {
  it('tells "when you gain Tempo" for each Tempo that arrives (Puffer Jacket)', () => {
    const jacket = card(
      'jacket',
      0,
      { Custom_2: 0 },
      [
        {
          Trigger: tempoChanged('Gain'),
          Action: {
            $type: 'TActionCardModifyAttribute',
            AttributeType: 'Custom_2',
            Operation: 'Add',
            Value: { $type: 'TReferenceValueAttributeChange', DefaultValue: 0 },
            Target: self,
          },
        },
      ],
      ['TempoReference'],
    );
    const result = run([jacket], [], 3200);
    expect(result.finalAttributes.jacket?.Custom_2).toBe(3);
  });

  it("follows a Fighter's own gain cooldown", () => {
    const result = simulateFight({
      player: { health: 1000, cards: [idle('drum', ['Tempo'])], tempoGainCooldownMs: 2000 },
      enemy: { health: 1000, cards: [] },
      constants,
      seed: 1,
      maxMs: 4200,
    });
    expect(result.events.filter((e) => e.kind === 'tempo').map((e) => e.t)).toEqual([2050, 4100]);
  });
});
