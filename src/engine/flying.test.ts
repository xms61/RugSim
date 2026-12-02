import { describe, expect, it } from 'vitest';
import { type FightCard, type FightConstants, simulateFight } from './fight';

// Flying on fixture Items shaped like the game's JSON (docs/GAME_DATA.md; the rule: docs/design-docs/combat-rules.md).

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
const selfCard = { $type: 'TTargetCardSelf', Conditions: null };
const fired = { $type: 'TTriggerOnCardFired' };
const fixed = (value: number) => ({ $type: 'TFixedValue', Value: value });
const flying = {
  $type: 'TCardConditionalAttribute',
  Attribute: 'Flying',
  ComparisonOperator: 'Equal',
  ComparisonValue: fixed(1),
};
const myBoard = { $type: 'TTargetCardSection', TargetSection: 'SelfHand', ExcludeSelf: false, Conditions: null };
const hurt = (amount: number) => ({ $type: 'TActionPlayerDamage', Target: opponent, Value: fixed(amount) });

function card(
  key: string,
  socket: number,
  attributes: Record<string, number>,
  abilities: Record<string, unknown>[],
  auras: Record<string, unknown>[] = [],
): FightCard {
  const byId = (list: Record<string, unknown>[]) =>
    Object.fromEntries(list.map((a, i) => [String(i), { Id: String(i), ...a }]));
  return {
    key,
    name: key,
    socket,
    width: 1,
    attributes,
    abilities: byId(abilities),
    abilityIds: abilities.map((_, i) => String(i)),
    auras: byId(auras),
    auraIds: auras.map((_, i) => String(i)),
  };
}

const run = (player: FightCard[], maxMs: number, enemy: FightCard[] = []) =>
  simulateFight({
    player: { health: 1000, cards: player },
    enemy: { health: 100000, cards: enemy },
    constants,
    seed: 1,
    maxMs,
  });

const usesOf = (result: ReturnType<typeof run>, key: string) =>
  result.events.filter((e) => e.kind === 'use' && e.cardKey === key).map((e) => e.t);

describe('Flying', () => {
  it('starts on an Item, which conditions then see as Flying', () => {
    const kite = card(
      'kite',
      0,
      { CooldownMax: 1000, DamageAmount: 10 },
      [
        { Trigger: fired, Action: { $type: 'TActionPlayerDamage', Target: opponent } },
        { Trigger: fired, Action: { $type: 'TActionCardFlyingStart', Duration: null, Target: selfCard } },
      ],
      [
        {
          Action: {
            $type: 'TAuraActionCardModifyAttribute',
            AttributeType: 'DamageAmount',
            Operation: 'Add',
            Value: fixed(5),
            Target: { $type: 'TTargetCardSelf', Conditions: flying },
          },
        },
      ],
    );
    const result = run([kite], 2000);
    expect(result.unsupported).toEqual([]);
    expect(result.byCard.kite?.damage).toBe(10 + 15);
    expect(result.finalAttributes.kite?.Flying).toBe(1);
  });

  it('halves Freeze on a Flying Item', () => {
    const bird = card('bird', 0, { CooldownMax: 4000, DamageAmount: 1 }, [
      { Trigger: fired, Action: { $type: 'TActionPlayerDamage', Target: opponent } },
      {
        Trigger: { $type: 'TTriggerOnFightStarted', CombatType: null },
        Action: { $type: 'TActionCardFlyingStart', Target: selfCard },
      },
    ]);
    const grounded = card('grounded', 0, { CooldownMax: 4000, DamageAmount: 1 }, [
      { Trigger: fired, Action: { $type: 'TActionPlayerDamage', Target: opponent } },
    ]);
    const once = card('once', 0, { CooldownMax: 100000, FreezeAmount: 2000, FreezeTargets: 1 }, [
      {
        Trigger: { $type: 'TTriggerOnFightStarted', CombatType: null },
        Action: { $type: 'TActionCardFreeze', Target: { $type: 'TTargetCardRandom', TargetSection: 'OpponentHand' } },
      },
    ]);
    expect(usesOf(run([grounded], 7000, [once]), 'grounded')).toEqual([6000]);
    expect(usesOf(run([bird], 7000, [once]), 'bird')).toEqual([5000]);
  });

  it('sets off started- and stopped-flying triggers, also when a timed flight ends', () => {
    const toggler = card('toggler', 0, { CooldownMax: 1000 }, [
      { Trigger: fired, Action: { $type: 'TActionCardFlyingToggle', Target: selfCard } },
    ]);
    const watcher = card('watcher', 1, {}, [
      { Trigger: { $type: 'TTriggerOnCardStartedFlying', Subject: myBoard }, Action: hurt(3) },
      { Trigger: { $type: 'TTriggerOnCardStoppedFlying', Subject: myBoard }, Action: hurt(4) },
    ]);
    expect(run([toggler, watcher], 3000).byCard.watcher?.damage).toBe(3 + 4 + 3);

    const hop = card('hop', 0, { CooldownMax: 1000 }, [
      {
        Trigger: fired,
        Action: {
          $type: 'TActionCardFlyingStart',
          Duration: { $type: 'TCombatDuration', DurationInMs: 500 },
          Target: selfCard,
        },
      },
    ]);
    const landings = run([hop, watcher], 1600)
      .events.filter((e) => e.kind === 'flyingStop')
      .map((e) => e.t);
    expect(landings).toEqual([1500]);
  });

  it('stops only Items that are Flying', () => {
    const anchor = card('anchor', 1, { CooldownMax: 2000 }, [
      {
        Trigger: fired,
        Action: {
          $type: 'TActionCardFlyingStop',
          Target: { $type: 'TTargetCardPositional', Origin: 'Self', TargetMode: 'Neighbor', Conditions: flying },
        },
      },
    ]);
    const balloon = (key: string, socket: number) =>
      card(key, socket, {}, [
        {
          Trigger: { $type: 'TTriggerOnFightStarted', CombatType: null },
          Action: { $type: 'TActionCardFlyingStart', Target: selfCard },
        },
      ]);
    const result = run([balloon('left', 0), anchor, card('right', 2, {}, [])], 2000);
    expect(result.events.filter((e) => e.kind === 'flyingStop').map((e) => e.target)).toEqual(['left']);
    expect(result.finalAttributes.left?.Flying ?? 0).toBe(0);
  });

  it('halves Slow on a Flying Item too', () => {
    const slowAll = card('slowAll', 0, { CooldownMax: 100000, SlowAmount: 4000, SlowTargets: 1 }, [
      {
        Trigger: { $type: 'TTriggerOnFightStarted', CombatType: null },
        Action: { $type: 'TActionCardSlow', Target: { $type: 'TTargetCardRandom', TargetSection: 'OpponentHand' } },
      },
    ]);
    const grounded = card('grounded', 0, { CooldownMax: 4000, DamageAmount: 1 }, [
      { Trigger: fired, Action: { $type: 'TActionPlayerDamage', Target: opponent } },
    ]);
    const bird = card('bird', 0, { CooldownMax: 4000, DamageAmount: 1 }, [
      { Trigger: fired, Action: { $type: 'TActionPlayerDamage', Target: opponent } },
      {
        Trigger: { $type: 'TTriggerOnFightStarted', CombatType: null },
        Action: { $type: 'TActionCardFlyingStart', Target: selfCard },
      },
    ]);
    // Slowed for 4 s it charges 2 s by then and fires at 6 s; Flying, the Slow lasts 2 s and it fires at 5 s.
    expect(usesOf(run([grounded], 7000, [slowAll]), 'grounded')).toEqual([6000]);
    expect(usesOf(run([bird], 7000, [slowAll]), 'bird')).toEqual([5000]);
  });

  it('starts a flight only once, and keeps the longer of two flights', () => {
    const watcher = card('watcher', 1, {}, [
      { Trigger: { $type: 'TTriggerOnCardStartedFlying', Subject: myBoard }, Action: hurt(3) },
    ]);
    const twice = card('twice', 0, { CooldownMax: 1000 }, [
      { Trigger: fired, Action: { $type: 'TActionCardFlyingStart', Target: selfCard } },
      {
        Trigger: fired,
        Action: {
          $type: 'TActionCardFlyingStart',
          Duration: { $type: 'TCombatDuration', DurationInMs: 500 },
          Target: selfCard,
        },
      },
    ]);
    const result = run([twice, watcher], 1600);
    expect(result.byCard.watcher?.damage).toBe(3);
    expect(result.events.filter((e) => e.kind === 'flyingStop')).toEqual([]);
  });

  it('reports changes and auras on Flying itself, which only flight actions may change', () => {
    const changer = card('changer', 0, { CooldownMax: 1000 }, [
      {
        Trigger: fired,
        Action: {
          $type: 'TActionCardModifyAttribute',
          AttributeType: 'Flying',
          Operation: 'Add',
          Value: fixed(1),
          Target: selfCard,
        },
      },
    ]);
    const lifter = card(
      'lifter',
      1,
      {},
      [],
      [
        {
          Action: {
            $type: 'TAuraActionCardModifyAttribute',
            AttributeType: 'Flying',
            Operation: 'Add',
            Value: fixed(1),
            Target: selfCard,
          },
        },
      ],
    );
    expect(run([changer, lifter], 50).unsupported).toEqual([
      { cardKey: 'changer', ability: '0', reason: 'changing attribute Flying is not simulated yet' },
      { cardKey: 'lifter', ability: 'aura 0', reason: 'aura on attribute Flying is not simulated yet' },
    ]);
  });

  it('logs the halved duration of a Freeze on a Flying Item', () => {
    const bird = card('bird', 0, {}, [
      {
        Trigger: { $type: 'TTriggerOnFightStarted', CombatType: null },
        Action: { $type: 'TActionCardFlyingStart', Target: selfCard },
      },
    ]);
    const once = card('once', 0, { CooldownMax: 100000, FreezeAmount: 2000, FreezeTargets: 1 }, [
      {
        Trigger: { $type: 'TTriggerOnFightStarted', CombatType: null },
        Action: { $type: 'TActionCardFreeze', Target: { $type: 'TTargetCardRandom', TargetSection: 'OpponentHand' } },
      },
    ]);
    const freezes = run([bird], 100, [once]).events.filter((e) => e.kind === 'freeze');
    expect(freezes.map((e) => e.amount)).toEqual([1000]);
  });
});
