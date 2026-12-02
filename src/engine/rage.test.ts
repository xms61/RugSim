import { describe, expect, it } from 'vitest';
import { type FightCard, type FightConstants, type Fighter, simulateFight } from './fight';

// Rage and Enrage (docs/design-docs/combat-rules.md), on fixture Items shaped like the game's JSON
// (docs/GAME_DATA.md).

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
const self = { $type: 'TTargetPlayerRelative', TargetMode: 'Self' };
const fired = { $type: 'TTriggerOnCardFired' };
const started = { $type: 'TTriggerOnFightStarted', CombatType: null };
const fixed = (value: number) => ({ $type: 'TFixedValue', Value: value });
const hurt = (amount: number) => ({ $type: 'TActionPlayerDamage', Target: opponent, Value: fixed(amount) });
const enraged = { $type: 'TTriggerOnPlayerEnraged', Subject: self, Source: null };
const calmed = { $type: 'TTriggerOnPlayerEnrageEnded', Subject: self };
const whileEnraged = [
  {
    $type: 'TPrerequisitePlayer',
    Subject: {
      $type: 'TTargetPlayerRelative',
      TargetMode: 'Self',
      Conditions: {
        $type: 'TPlayerConditionalAttribute',
        Attribute: 'Enraged',
        ComparisonOperator: 'GreaterThan',
        ComparisonValue: fixed(0),
      },
    },
  },
];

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

const run = (player: FightCard[], enemy: FightCard[], maxMs: number, me: Partial<Fighter> = {}) =>
  simulateFight({
    player: { health: 1000, cards: player, ...me },
    enemy: { health: 1000, cards: enemy },
    constants,
    seed: 1,
    maxMs,
  });

const times = (result: ReturnType<typeof run>, kind: string) =>
  result.events.filter((e) => e.kind === kind && e.target === 'player').map((e) => e.t);
/** Gains `amount` Rage each second. */
const fury = (amount: number) =>
  card('fury', 0, { CooldownMax: 1000, RageApplyAmount: amount }, [
    { Trigger: fired, Action: { $type: 'TActionPlayerRageApply', Target: self } },
  ]);
const playerAura = (attribute: string, operation: string, value: number) => ({
  Action: {
    $type: 'TAuraActionPlayerModifyAttribute',
    AttributeType: attribute,
    Operation: operation,
    Value: fixed(value),
    Target: self,
  },
});

describe('Rage', () => {
  it('Enrages a hero at 100 Rage for 5 s, then starts again from 0', () => {
    const onRage = card('onRage', 1, {}, [{ Trigger: enraged, Action: hurt(7) }]);
    const onCalm = card('onCalm', 2, {}, [{ Trigger: calmed, Action: hurt(3) }]);
    const result = run([fury(50), onRage, onCalm], [], 9500);
    // 50 at 1 s and 2 s: Enraged at 2 s until 7 s. Rage gained while Enraged is lost; 7 s and 8 s Enrage again.
    expect(times(result, 'enrage')).toEqual([2000, 8000]);
    expect(times(result, 'enrageEnd')).toEqual([7000]);
    expect([result.byCard.onRage?.damage, result.byCard.onCalm?.damage]).toEqual([14, 3]);
  });

  it('takes the Rage needed from the Build, changed by auras, and the Enrage length from auras', () => {
    const tree = card('tree', 1, {}, [], [playerAura('RageMax', 'Subtract', 25)]);
    const longer = card('longer', 2, {}, [], [playerAura('EnragedDurationMax', 'Add', 1000)]);
    // 80 needed, less 25: 55, so the third 25 Rage at 3 s Enrages, for 6 s.
    const result = run([fury(25), tree, longer], [], 9500, { rageMax: 80 });
    expect(times(result, 'enrage')).toEqual([3000]);
    expect(times(result, 'enrageEnd')).toEqual([9000]);
    const halved = card('halved', 2, {}, [], [playerAura('EnragedDurationMax', 'Multiply', 0.5)]);
    expect(times(run([fury(100), halved], [], 4000), 'enrageEnd')).toEqual([3500]);
  });

  it('clears Slow and Freeze from your Items when you Enrage', () => {
    const blade = card('blade', 1, { CooldownMax: 2000, DamageAmount: 1 }, [
      { Trigger: fired, Action: { $type: 'TActionPlayerDamage', Target: opponent } },
    ]);
    const ice = card('ice', 0, { FreezeAmount: 10000, FreezeTargets: 1 }, [
      {
        Trigger: started,
        Action: { $type: 'TActionCardFreeze', Target: { $type: 'TTargetCardSection', TargetSection: 'OpponentHand' } },
      },
    ]);
    const burst = card('burst', 0, { RageApplyAmount: 100 }, [
      { Trigger: started, Action: { $type: 'TActionPlayerRageApply', Target: self }, Priority: 'Low' },
    ]);
    const uses = (result: ReturnType<typeof run>) =>
      result.events.filter((e) => e.kind === 'use' && e.cardKey === 'blade').map((e) => e.t);
    expect(uses(run([blade], [ice], 2500))).toEqual([]);
    // Frozen at the start, the Enrage right after clears it: the blade fires on time.
    expect(uses(run([burst, blade], [ice], 2500))).toEqual([2000]);

    const mud = card('mud', 0, { SlowAmount: 10000, SlowTargets: 1 }, [
      {
        Trigger: started,
        Action: { $type: 'TActionCardSlow', Target: { $type: 'TTargetCardSection', TargetSection: 'OpponentHand' } },
      },
    ]);
    // Slowed, the 2 s blade fires at 4 s; Enraged right after, it fires at 2 s.
    expect(uses(run([blade], [mud], 4500))).toEqual([4000]);
    expect(uses(run([burst, blade], [mud], 4500))).toEqual([2000, 4000]);
  });

  it('starts Rage again from 0 when you Enrage, and counts the Rage spent as lost', () => {
    const spent = card('spent', 1, {}, [
      {
        Trigger: {
          $type: 'TTriggerOnPlayerAttributeChanged',
          Subject: self,
          AttributeType: 'Rage',
          ChangeType: 'Loss',
          Source: null,
        },
        Action: { $type: 'TActionPlayerDamage', Target: opponent, Value: { $type: 'TReferenceValueAttributeChange' } },
      },
    ]);
    // 60 + 60 against 100: the overshoot is lost too.
    const result = run([fury(60), spent], [], 2000);
    expect(result.final.player.rage).toBe(0);
    expect(result.byCard.spent?.damage).toBe(120);
  });

  it('ends an Enrage that lasts no time in the next step', () => {
    const none = card('none', 1, {}, [], [playerAura('EnragedDurationMax', 'Multiply', 0)]);
    const result = run([fury(100), none], [], 1500);
    expect([times(result, 'enrage'), times(result, 'enrageEnd')]).toEqual([[1000], [1050]]);
  });

  it('lets conditions and auras read whether you are Enraged', () => {
    const blade = card('blade', 1, { CooldownMax: 1000, DamageAmount: 1 }, [
      { Trigger: fired, Action: { $type: 'TActionPlayerDamage', Target: opponent } },
    ]);
    const rageSkill = card(
      'rageSkill',
      2,
      {},
      [],
      [
        {
          Action: {
            $type: 'TAuraActionCardModifyAttribute',
            AttributeType: 'DamageAmount',
            Operation: 'Add',
            Value: fixed(10),
            Target: { $type: 'TTargetCardSection', TargetSection: 'SelfHand' },
          },
          Prerequisites: whileEnraged,
        },
      ],
    );
    const burst = card('burst', 0, { RageApplyAmount: 100 }, [
      { Trigger: started, Action: { $type: 'TActionPlayerRageApply', Target: self } },
    ]);
    // Enraged from 0 s to 5 s: hits at 1 to 4 s get +10; the Enrage has ended by the hit at 5 s.
    const hits = run([burst, blade, rageSkill], [], 6000)
      .events.filter((e) => e.kind === 'damage')
      .map((e) => e.amount);
    expect(hits).toEqual([11, 11, 11, 11, 1, 1]);
  });

  it('lets conditions and values read Rage, the Rage needed and the Enrage length', () => {
    const readPlayer = (attribute: string, scale = 1) => ({
      $type: 'TReferenceValuePlayerAttribute',
      AttributeType: attribute,
      Target: self,
      DefaultValue: 0,
      Modifier: { ModifyMode: 'Multiply', Value: fixed(scale), ShouldRound: false },
    });
    const gauge = card(
      'gauge',
      1,
      {},
      [
        { Trigger: started, Action: { $type: 'TActionPlayerDamage', Target: opponent, Value: readPlayer('RageMax') } },
        {
          Trigger: started,
          Action: { $type: 'TActionPlayerDamage', Target: opponent, Value: readPlayer('EnragedDurationMax', 0.001) },
        },
      ],
      [playerAura('RageMax', 'Subtract', 25), playerAura('EnragedDurationMax', 'Add', 1000)],
    );
    // 100 less 25, and 5 s plus 1 s read as 6.
    expect(run([gauge], [], 50).byCard.gauge?.damage).toBe(81);

    const atThirty = [
      {
        $type: 'TPrerequisitePlayer',
        Subject: {
          $type: 'TTargetPlayerRelative',
          TargetMode: 'Self',
          Conditions: {
            $type: 'TPlayerConditionalAttribute',
            Attribute: 'Rage',
            ComparisonOperator: 'GreaterThanOrEqual',
            ComparisonValue: fixed(30),
          },
        },
      },
    ];
    const patient = card('patient', 1, { CooldownMax: 1000, DamageAmount: 1 }, [
      { Trigger: fired, Action: { $type: 'TActionPlayerDamage', Target: opponent }, Prerequisites: atThirty },
    ]);
    // Rage 20 at 1 s, 40 at 2 s, 60 at 3 s: the hit needs 30, so it lands at 2 s and 3 s.
    const result = run([fury(20), patient], [], 3000);
    expect(result.unsupported).toEqual([]);
    expect(result.events.filter((e) => e.kind === 'damage').map((e) => e.t)).toEqual([2000, 3000]);
  });

  it('lets auras change how much Rage an Item gives', () => {
    const doubled = card(
      'fury',
      0,
      { CooldownMax: 1000, RageApplyAmount: 25 },
      [{ Trigger: fired, Action: { $type: 'TActionPlayerRageApply', Target: self } }],
      [
        {
          Action: {
            $type: 'TAuraActionCardModifyAttribute',
            AttributeType: 'RageApplyAmount',
            Operation: 'Multiply',
            Value: fixed(2),
            Target: { $type: 'TTargetCardSelf' },
          },
        },
      ],
    );
    expect(run([doubled], [], 1000).final.player.rage).toBe(50);
  });

  it('sets off "when you gain Rage" with the amount gained, and tracks Rage on the timeline', () => {
    const echo = card('echo', 1, {}, [
      {
        Trigger: {
          $type: 'TTriggerOnPlayerAttributeChanged',
          Subject: self,
          AttributeType: 'Rage',
          ChangeType: 'Gain',
          Source: null,
        },
        Action: { $type: 'TActionPlayerDamage', Target: opponent, Value: { $type: 'TReferenceValueAttributeChange' } },
      },
    ]);
    const result = run([fury(30), echo], [], 2000);
    expect(result.byCard.echo?.damage).toBe(60);
    expect(result.final.player.rage).toBe(60);
  });

  it('reports what it cannot follow yet', () => {
    const sourced = card('sourced', 0, {}, [
      { Trigger: { ...enraged, Source: { $type: 'TTargetCardSelf' } }, Action: hurt(1) },
    ]);
    const tempo = card('tempo', 1, {}, [], [playerAura('Tempo', 'Add', 1)]);
    expect(run([sourced, tempo], [], 50).unsupported.map((u) => u.reason)).toEqual([
      'trigger sources are not simulated yet',
      'player aura on Tempo is not simulated yet',
    ]);
  });
});
