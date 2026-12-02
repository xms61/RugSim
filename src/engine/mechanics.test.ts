import { describe, expect, it } from 'vitest';
import { type FightCard, type FightConstants, simulateFight } from './fight';

// Rules settled from bazaardb.gg's mechanics page (docs/design-docs/combat-rules.md), on fixture Items shaped like
// the game's JSON (docs/GAME_DATA.md).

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
const selfCard = { $type: 'TTargetCardSelf' };
const fired = { $type: 'TTriggerOnCardFired' };
const started = { $type: 'TTriggerOnFightStarted', CombatType: null };
const fixed = (value: number) => ({ $type: 'TFixedValue', Value: value });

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
  };
}

const run = (player: FightCard[], enemy: FightCard[], maxMs: number, seed = 1) =>
  simulateFight({
    player: { health: 1000, cards: player },
    enemy: { health: 1000, cards: enemy },
    constants,
    seed,
    maxMs,
  });

const usesOf = (result: ReturnType<typeof run>, key: string) =>
  result.events.filter((e) => e.kind === 'use' && e.cardKey === key).map((e) => e.t);
const last = (result: ReturnType<typeof run>) => result.snapshots[result.snapshots.length - 1];
const hitter = (key: string, socket: number, cooldown: number) =>
  card(key, socket, { CooldownMax: cooldown, DamageAmount: 1 }, [
    { Trigger: fired, Action: { $type: 'TActionPlayerDamage', Target: opponent } },
  ]);

describe('cooldowns', () => {
  it('never go below 1 s, however short or reduced', () => {
    const quick = hitter('quick', 0, 400);
    const reduced = card('reduced', 1, { CooldownMax: 5000, PercentCooldownReduction: 90, DamageAmount: 1 }, [
      { Trigger: fired, Action: { $type: 'TActionPlayerDamage', Target: opponent } },
    ]);
    const result = run([quick, reduced], [], 2000);
    expect(usesOf(result, 'quick')).toEqual([1000, 2000]);
    expect(usesOf(result, 'reduced')).toEqual([1000, 2000]);
  });

  it('add a new Haste or Slow to the time left rather than keeping the later end', () => {
    const haste = (value: number) => ({
      Trigger: started,
      Action: { $type: 'TActionCardHaste', Target: selfCard, Value: fixed(value) },
    });
    // Hasted for 2 s + 2 s, an 8 s Item charges 8 s by 4 s; were the Hastes not added, it would fire at 6 s.
    const twice = card('twice', 0, { CooldownMax: 8000, DamageAmount: 1 }, [
      { Trigger: fired, Action: { $type: 'TActionPlayerDamage', Target: opponent } },
      haste(2000),
      haste(2000),
    ]);
    expect(usesOf(run([twice], [], 7000), 'twice')).toEqual([4000]);

    const slow = (value: number) => ({
      Trigger: started,
      Action: { $type: 'TActionCardSlow', Target: selfCard, Value: fixed(value) },
    });
    // Slowed for 1 s + 1 s it charges 1 s by 2 s, then fires at 4 s.
    const dragged = card('dragged', 0, { CooldownMax: 3000, DamageAmount: 1 }, [
      { Trigger: fired, Action: { $type: 'TActionPlayerDamage', Target: opponent } },
      slow(1000),
      slow(1000),
    ]);
    expect(usesOf(run([dragged], [], 4500), 'dragged')).toEqual([4000]);
  });

  it('keep a Hasted Item at or above the 1 s floor', () => {
    const hasted = (key: string, cooldown: number) =>
      card(key, 0, { CooldownMax: cooldown, DamageAmount: 1 }, [
        { Trigger: fired, Action: { $type: 'TActionPlayerDamage', Target: opponent } },
        { Trigger: started, Action: { $type: 'TActionCardHaste', Target: selfCard, Value: fixed(60000) } },
      ]);
    // A 1 s Item charges no faster; a 1.5 s Item speeds up only to the floor, not to 0.75 s.
    expect(usesOf(run([hasted('one', 1000)], [], 3000), 'one')).toEqual([1000, 2000, 3000]);
    expect(usesOf(run([hasted('oneHalf', 1500)], [], 3000), 'oneHalf')).toEqual([1000, 2000, 3000]);
    // A 4 s Item still charges twice as fast.
    expect(usesOf(run([hasted('four', 4000)], [], 4000), 'four')).toEqual([2000, 4000]);
  });

  it('let Haste and Slow pick only Items with a cooldown', () => {
    const passive = card('passive', 0, {}, []);
    const ticking = hitter('ticking', 1, 10000);
    const rusher = card('rusher', 2, { HasteAmount: 1000, HasteTargets: 1 }, [
      {
        Trigger: started,
        Action: { $type: 'TActionCardHaste', Target: { $type: 'TTargetCardRandom', TargetSection: 'SelfHand' } },
      },
    ]);
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const hastes = run([passive, ticking, rusher], [], 50, seed).events.filter((e) => e.kind === 'haste');
      expect(hastes.map((e) => e.target)).toEqual(['ticking']);
    }
  });
});

describe('Burn, Shield and Heal', () => {
  const torch = (amount: number) =>
    card('torch', 0, { BurnApplyAmount: amount }, [
      { Trigger: started, Action: { $type: 'TActionPlayerBurnApply', Target: opponent } },
    ]);
  const burnTicks = (result: ReturnType<typeof run>) =>
    result.events.filter((e) => e.kind === 'burnTick').map((e) => e.amount);

  it('decays Burn by 3% rounded down, at least 1', () => {
    // 50 Burn loses 1.5, rounded down to 1; rounding to nearest would take 2.
    expect(burnTicks(run([torch(50)], [], 1000))).toEqual([50, 49]);
  });

  it('lets each point of Shield absorb 2 Burn', () => {
    const wall = card('wall', 0, { ShieldApplyAmount: 3 }, [
      { Trigger: started, Action: { $type: 'TActionPlayerShieldApply', Target: self } },
    ]);
    // 10 Burn against 3 Shield: the Shield takes 6 and is gone, 4 reaches Health.
    const enemy = last(run([torch(10)], [wall], 500))?.enemy;
    expect([enemy?.shield, enemy?.health]).toEqual([0, 996]);

    const thick = card('thick', 0, { ShieldApplyAmount: 20 }, [
      { Trigger: started, Action: { $type: 'TActionPlayerShieldApply', Target: self } },
    ]);
    const shielded = last(run([torch(10)], [thick], 500))?.enemy;
    expect([shielded?.shield, shielded?.health]).toEqual([15, 1000]);
  });

  it('removes Burn and Poison worth 5% of a Heal, at least 1', () => {
    const venom = card('venom', 1, { PoisonApplyAmount: 30 }, [
      { Trigger: started, Action: { $type: 'TActionPlayerPoisonApply', Target: opponent } },
    ]);
    const medic = (amount: number) =>
      card('medic', 0, { CooldownMax: 400000 }, [
        {
          Trigger: started,
          Action: { $type: 'TActionPlayerHeal', Target: self, Value: fixed(amount) },
          Priority: 'Low',
        },
      ]);
    // A Heal of 40 removes 2 of each; a Heal of 10 still removes 1.
    const big = run([torch(100), venom], [medic(40)], 1000);
    expect(burnTicks(big)[0]).toBe(98);
    expect(big.events.filter((e) => e.kind === 'poisonTick').map((e) => e.amount)).toEqual([28]);
    expect(burnTicks(run([torch(100)], [medic(10)], 500))).toEqual([99]);
  });
});

describe('crits', () => {
  it('double Heal and Regen too', () => {
    const foe = card('foe', 0, { CooldownMax: 1000, DamageAmount: 100 }, [
      { Trigger: fired, Action: { $type: 'TActionPlayerDamage', Target: opponent } },
    ]);
    const lucky = card('lucky', 0, { CooldownMax: 2000, HealAmount: 10, RegenApplyAmount: 3, CritChance: 100 }, [
      { Trigger: fired, Action: { $type: 'TActionPlayerHeal', Target: self } },
      { Trigger: fired, Action: { $type: 'TActionPlayerRegenApply', Target: self } },
    ]);
    const result = run([lucky], [foe], 2000);
    expect([result.byCard.lucky?.heal, result.byCard.lucky?.regen]).toEqual([20, 6]);
  });

  it('make "can crit" match Items with a cooldown that Heal or Regen, and never Items without one', () => {
    const canCrit = {
      $type: 'TTargetCardSection',
      TargetSection: 'SelfHand',
      Conditions: { $type: 'TCardConditionalCanCrit' },
    };
    const lamp = {
      ...card('lamp', 3, {}, []),
      auras: {
        a: {
          Id: 'a',
          Action: {
            $type: 'TAuraActionCardModifyAttribute',
            AttributeType: 'CritChance',
            Operation: 'Add',
            Value: fixed(5),
            Target: canCrit,
          },
        },
      },
      auraIds: ['a'],
    };
    const passive = card('passive', 0, { DamageAmount: 5 }, [
      { Trigger: started, Action: { $type: 'TActionPlayerDamage', Target: opponent } },
    ]);
    const healer = card('healer', 1, { CooldownMax: 5000, HealAmount: 5 }, [
      { Trigger: fired, Action: { $type: 'TActionPlayerHeal', Target: self } },
    ]);
    const regener = card('regener', 2, { CooldownMax: 5000, RegenApplyAmount: 5 }, [
      { Trigger: fired, Action: { $type: 'TActionPlayerRegenApply', Target: self } },
    ]);
    const crits = run([passive, healer, regener, lamp], [], 50).finalAttributes;
    expect([crits.passive?.CritChance ?? 0, crits.healer?.CritChance, crits.regener?.CritChance]).toEqual([0, 5, 5]);
  });

  it('never happen on an Item without a cooldown', () => {
    const passive = card('passive', 0, { CritChance: 100, DamageAmount: 5 }, [
      { Trigger: started, Action: { $type: 'TActionPlayerDamage', Target: opponent } },
    ]);
    const result = run([passive], [], 50);
    expect([result.byCard.passive?.damage, result.byCard.passive?.crits]).toEqual([5, 0]);
  });
});

describe('the sandstorm', () => {
  it('first hits just after 30 s, deals 1 until its hits are as fast as they get, then 2 more each hit', () => {
    const result = run([], [], 32500);
    const storm = result.events.filter((e) => e.kind === 'storm' && e.target === 'player');
    expect(storm[0]?.t).toBe(30050);
    expect(storm.slice(0, 13).map((e) => e.amount)).toEqual([1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 3, 5, 7]);
  });

  it('hits 10 ms sooner each time, down to every 150 ms, each hit landing in the step it falls in', () => {
    // Exact hit times 30.05, 30.30, 30.54, 30.77, 30.99, 31.20 s; the floor is reached after 10 hits.
    const storm = run([], [], 33000).events.filter((e) => e.kind === 'storm' && e.target === 'player');
    expect(storm.slice(0, 6).map((e) => e.t)).toEqual([30050, 30300, 30550, 30800, 31000, 31200]);
    const gaps = storm.slice(10, 13).map((e, i) => e.t - (storm[9 + i]?.t ?? 0));
    expect(gaps.every((gap) => gap >= 150 && gap <= 200)).toBe(true);
  });
});

describe('flight', () => {
  it('starts only on Items not already Flying', () => {
    const lift = (ms: number | null) => ({
      Trigger: fired,
      Action: {
        $type: 'TActionCardFlyingStart',
        Duration: ms === null ? null : { $type: 'TCombatDuration', DurationInMs: ms },
        Target: selfCard,
      },
    });
    // A 500 ms flight first, then an endless one that can't target the Item while it flies: it lands at 1.5 s.
    const glider = card('glider', 0, { CooldownMax: 1000 }, [lift(500), lift(null)]);
    const result = run([glider], [], 1600);
    expect(result.events.filter((e) => e.kind === 'flyingStop').map((e) => e.t)).toEqual([1500]);
  });
});

describe('Multicast and the internal cooldown', () => {
  const used = { $type: 'TTriggerOnItemUsed', Subject: { $type: 'TTargetCardSection', TargetSection: 'SelfHand' } };
  const damageTimes = (result: ReturnType<typeof run>, key: string) =>
    result.events.filter((e) => e.kind === 'damage' && e.cardKey === key).map((e) => e.t);

  it('makes each Multicast hit a use, 0.25 s apart, with its own crit roll', () => {
    const triple = card('triple', 0, { CooldownMax: 1000, DamageAmount: 1, Multicast: 3 }, [
      { Trigger: fired, Action: { $type: 'TActionPlayerDamage', Target: opponent } },
    ]);
    const counter = card('counter', 1, {}, [
      { Trigger: used, Action: { $type: 'TActionPlayerDamage', Target: opponent, Value: fixed(10) } },
    ]);
    const result = run([triple, counter], [], 1500);
    expect(usesOf(result, 'triple')).toEqual([1000, 1250, 1500]);
    expect(result.byCard.triple?.uses).toBe(3);
    expect(damageTimes(result, 'counter')).toEqual([1000, 1250, 1500]);

    // One cooldown of 20 hits: the hits roll separately, so some crit and some don't.
    const lucky = card('lucky', 0, { CooldownMax: 10000, DamageAmount: 1, Multicast: 20, CritChance: 50 }, [
      { Trigger: fired, Action: { $type: 'TActionPlayerDamage', Target: opponent } },
    ]);
    const luckyRun = run([lucky], [], 14750);
    const crits = luckyRun.events.filter((e) => e.kind === 'use').map((e) => e.crit);
    expect(crits).toHaveLength(20);
    expect(crits).toContain(true);
    expect(crits).toContain(false);
    expect(luckyRun.byCard.lucky?.crits).toBe(crits.filter(Boolean).length);
  });

  it('resolves a use\u2019s own effects before what its crit sets off', () => {
    const sharp = card('sharp', 0, { CooldownMax: 1000, DamageAmount: 10, CritChance: 100 }, [
      { Trigger: fired, Action: { $type: 'TActionPlayerDamage', Target: opponent } },
      {
        Trigger: { $type: 'TTriggerOnCardCritted' },
        Action: {
          $type: 'TActionCardModifyAttribute',
          AttributeType: 'DamageAmount',
          Operation: 'Add',
          Value: fixed(10),
          Target: selfCard,
        },
      },
    ]);
    // The crit doubles the 10 it hit with; the +10 it sets off only counts from the next use.
    const hits = run([sharp], [], 2000)
      .events.filter((e) => e.kind === 'damage')
      .map((e) => e.amount);
    expect(hits).toEqual([20, 40]);
  });

  it('never rolls a crit for a triggered Charge, so "when you crit, Charge" does not feed itself', () => {
    const engine = card('engine', 0, { CooldownMax: 5000, DamageAmount: 1, CritChance: 100 }, [
      { Trigger: fired, Action: { $type: 'TActionPlayerDamage', Target: opponent } },
      {
        Trigger: {
          $type: 'TTriggerOnCardCritted',
          Subject: { $type: 'TTargetCardSection', TargetSection: 'SelfHand' },
        },
        Action: { $type: 'TActionCardCharge', Target: selfCard, Value: fixed(1000) },
      },
    ]);
    const result = run([engine], [], 20000);
    const charges = result.events.filter((e) => e.kind === 'charge').length;
    expect(result.unsupported).toEqual([]);
    expect(result.byCard.engine?.crits).toBe(result.byCard.engine?.uses);
    expect(charges).toBe(result.byCard.engine?.uses);
  });

  it('queues an effect set off again within 0.25 s, one at a time, 0.25 s apart', () => {
    const counter = card('counter', 2, {}, [
      { Trigger: used, Action: { $type: 'TActionPlayerDamage', Target: opponent, Value: fixed(10) } },
    ]);
    // Two Items used at 1 s set off the same effect twice: it goes off at 1 s and again at 1.25 s.
    const result = run([hitter('a', 0, 1000), hitter('b', 1, 1000), counter], [], 1300);
    expect(damageTimes(result, 'counter')).toEqual([1000, 1250]);
  });

  it('lets an attribute change set off by different Items apply at once, and queues it for the same Item', () => {
    const grow = card('grow', 2, { DamageAmount: 1 }, [
      {
        Trigger: {
          $type: 'TTriggerOnCardPerformedSlow',
          Subject: { $type: 'TTargetCardSection', TargetSection: 'SelfHand' },
        },
        Action: {
          $type: 'TActionCardModifyAttribute',
          AttributeType: 'DamageAmount',
          Operation: 'Add',
          Value: fixed(1),
          Target: selfCard,
        },
      },
    ]);
    const slower = (key: string, socket: number, targets: number) =>
      card(key, socket, { CooldownMax: 1000, SlowAmount: 1000, SlowTargets: targets }, [
        {
          Trigger: fired,
          Action: { $type: 'TActionCardSlow', Target: { $type: 'TTargetCardRandom', TargetSection: 'OpponentHand' } },
        },
      ]);
    const enemies = [hitter('e1', 0, 60000), hitter('e2', 1, 60000)];
    const modifies = (result: ReturnType<typeof run>) =>
      result.events.filter((e) => e.kind === 'modify').map((e) => e.t);
    // Two Items each Slow once at 1 s: both changes apply at 1 s.
    expect(modifies(run([slower('s1', 0, 1), slower('s2', 1, 1), grow], enemies, 1000))).toEqual([1000, 1000]);
    // One Item Slows two Items at 1 s: the second change waits 0.25 s.
    expect(modifies(run([slower('s1', 0, 2), grow], enemies, 1300))).toEqual([1000, 1250]);
  });

  it('gives an attribute change a lane per Item also when a player\u2019s Health changes', () => {
    const grow = card('grow', 2, { DamageAmount: 1 }, [
      {
        Trigger: {
          $type: 'TTriggerOnPlayerAttributeChanged',
          Subject: opponent,
          AttributeType: 'Health',
          ChangeType: 'Loss',
          Source: null,
        },
        Action: {
          $type: 'TActionCardModifyAttribute',
          AttributeType: 'DamageAmount',
          Operation: 'Add',
          Value: fixed(1),
          Target: selfCard,
        },
      },
    ]);
    // Two Items hurt the opponent at 1 s: the change goes off for each at once.
    const result = run([hitter('a', 0, 1000), hitter('b', 1, 1000), grow], [], 1000);
    expect(result.events.filter((e) => e.kind === 'modify').map((e) => e.t)).toEqual([1000, 1000]);
  });
});
