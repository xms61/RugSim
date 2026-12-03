import { describe, expect, it } from 'vitest';
import { type FightCard, type FightConstants, simulateFight } from './fight';

// Triggered abilities and attribute changes on fixture Items shaped like the game's JSON (docs/GAME_DATA.md).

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
const leftCard = { $type: 'TTargetCardPositional', Origin: 'Self', TargetMode: 'LeftCard' };
const myOthers = { $type: 'TTargetCardSection', TargetSection: 'SelfHand', ExcludeSelf: true, Conditions: null };
const myBoard = { $type: 'TTargetCardSection', TargetSection: 'SelfHand', ExcludeSelf: false, Conditions: null };
const hurt = (amount: number) => ({ $type: 'TActionPlayerDamage', Target: opponent, Value: fixed(amount) });

function card(
  key: string,
  socket: number,
  attributes: Record<string, number>,
  abilities: Record<string, unknown>[],
): FightCard {
  const byId: Record<string, unknown> = {};
  abilities.forEach((ability, i) => {
    byId[String(i)] = { Id: String(i), ...ability };
  });
  return { key, name: key, socket, width: 1, attributes, abilities: byId, abilityIds: Object.keys(byId) };
}

const weapon = (key: string, socket: number, extra: Record<string, number> = {}) =>
  card(key, socket, { CooldownMax: 1000, DamageAmount: 10, ...extra }, [
    { Trigger: fired, Action: { $type: 'TActionPlayerDamage', Target: opponent } },
  ]);

const run = (player: FightCard[], maxMs: number, enemy: FightCard[] = [], combatType?: 'PVE' | 'PVP') =>
  simulateFight({
    player: { health: 1000, cards: player },
    enemy: { health: 100000, cards: enemy },
    constants,
    seed: 1,
    maxMs,
    combatType,
  });

describe('triggered abilities', () => {
  it('fire when a matching Item is used', () => {
    const echo = card('echo', 1, {}, [
      { Trigger: { $type: 'TTriggerOnItemUsed', Subject: leftCard }, Action: hurt(5) },
    ]);
    expect(run([weapon('a', 0), echo], 2000).byCard.echo?.damage).toBe(10);
  });

  it('skip their own use when the subject excludes them', () => {
    const echo = card('echo', 0, { CooldownMax: 1000, DamageAmount: 1 }, [
      { Trigger: fired, Action: { $type: 'TActionPlayerDamage', Target: opponent } },
      { Trigger: { $type: 'TTriggerOnItemUsed', Subject: myOthers }, Action: hurt(5) },
    ]);
    expect(run([echo], 2000).byCard.echo?.damage).toBe(2);
  });

  it('fire after a crit', () => {
    const glint = card('glint', 1, {}, [
      { Trigger: { $type: 'TTriggerOnCardCritted', Subject: myBoard }, Action: hurt(3) },
    ]);
    expect(run([weapon('a', 0, { CritChance: 100 }), glint], 1000).byCard.glint?.damage).toBe(3);
  });

  it('fire when an Item performs an effect', () => {
    const slower = card('slower', 0, { CooldownMax: 1000, SlowAmount: 1000, SlowTargets: 1 }, [
      {
        Trigger: fired,
        Action: { $type: 'TActionCardSlow', Target: { $type: 'TTargetCardRandom', TargetSection: 'OpponentHand' } },
      },
    ]);
    const bass = card('bass', 1, {}, [
      { Trigger: { $type: 'TTriggerOnCardPerformedSlow', Subject: myBoard, Target: null }, Action: hurt(7) },
    ]);
    const target = weapon('target', 0, { CooldownMax: 60000 });
    expect(run([slower, bass], 2000, [target]).byCard.bass?.damage).toBe(14);
  });

  it('fire once when the Fight starts, if the kind of Fight matches', () => {
    const atlas = (combatType: string | null) =>
      card('atlas', 0, {}, [
        { Trigger: { $type: 'TTriggerOnFightStarted', CombatType: combatType }, Action: hurt(20) },
      ]);
    expect(run([atlas('PVE')], 3000).byCard.atlas?.damage).toBe(20);
    expect(run([atlas('PVP')], 3000).byCard.atlas?.damage).toBe(0);
    expect(run([atlas(null)], 3000, [], 'PVP').byCard.atlas?.damage).toBe(20);
  });

  it('fire on either trigger of an or', () => {
    const either = card('either', 1, {}, [
      {
        Trigger: {
          $type: 'TTriggerOr',
          Triggers: [
            { $type: 'TTriggerOnFightStarted', CombatType: null },
            { $type: 'TTriggerOnItemUsed', Subject: leftCard },
          ],
        },
        Action: hurt(1),
      },
    ]);
    expect(run([weapon('a', 0), either], 2000).byCard.either?.damage).toBe(3);
  });

  it('space triggers that keep setting each other off 0.25 s apart', () => {
    const ping = (key: string, socket: number) =>
      card(key, socket, { CooldownMax: 60000, HasteAmount: 100, HasteTargets: 1 }, [
        {
          Trigger: { $type: 'TTriggerOnCardPerformedHaste', Subject: { ...myOthers }, Target: null },
          Action: {
            $type: 'TActionCardHaste',
            Target: { $type: 'TTargetCardPositional', Origin: 'Self', TargetMode: 'Neighbor' },
          },
        },
      ]);
    const starter = card('starter', 2, { CooldownMax: 1000, HasteAmount: 100, HasteTargets: 1 }, [
      {
        Trigger: fired,
        Action: {
          $type: 'TActionCardHaste',
          Target: { $type: 'TTargetCardPositional', Origin: 'Self', TargetMode: 'LeftCard' },
        },
      },
    ]);
    const result = run([ping('a', 0), ping('b', 1), starter], 1600);
    // Each effect waits out its 0.25 s internal cooldown, so the loop runs four times a second instead of piling up.
    expect(result.unsupported).toEqual([]);
    const hastesBy = (key: string) =>
      result.events.filter((e) => e.kind === 'haste' && e.cardKey === key).map((e) => e.t);
    expect(new Set(hastesBy('a'))).toEqual(new Set([1000, 1250, 1500]));
  });

  it('stop and report more than 200 triggered abilities in one moment', () => {
    const crowd = Array.from({ length: 10 }, (_, i) =>
      card(
        `c${i}`,
        i,
        {},
        Array.from({ length: 21 }, () => ({ Trigger: { $type: 'TTriggerOnFightStarted' }, Action: hurt(1) })),
      ),
    );
    const result = run(crowd, 50);
    expect(result.unsupported).toEqual([
      {
        cardKey: expect.any(String),
        ability: 'triggers',
        reason: 'more than 200 triggered abilities went off at 0.0 s, so the engine stopped there',
      },
    ]);
  });
});

describe('attribute changes', () => {
  it('last until the end of the Fight', () => {
    const growing = card('grow', 0, { CooldownMax: 1000, DamageAmount: 10, Custom_0: 5 }, [
      { Trigger: fired, Action: { $type: 'TActionPlayerDamage', Target: opponent } },
      {
        Trigger: fired,
        Action: {
          $type: 'TActionCardModifyAttribute',
          AttributeType: 'DamageAmount',
          Operation: 'Add',
          Value: { $type: 'TReferenceValueCardAttribute', AttributeType: 'Custom_0', Target: selfCard },
          Duration: { $type: 'TDeterminantDuration', DurationType: 'UntilEndOfCombat' },
          Target: selfCard,
        },
      },
    ]);
    const result = run([growing], 3000);
    expect(result.byCard.grow?.damage).toBe(10 + 15 + 20);
    expect(result.finalAttributes.grow?.DamageAmount).toBe(25);
  });

  it('wear off after a set time', () => {
    const boost = card('boost', 0, { CooldownMax: 2000 }, [
      {
        Trigger: fired,
        Action: {
          $type: 'TActionCardModifyAttribute',
          AttributeType: 'DamageAmount',
          Operation: 'Add',
          Value: fixed(100),
          Duration: { $type: 'TCombatDuration', DurationInMs: 500 },
          Target: { $type: 'TTargetCardPositional', Origin: 'Self', TargetMode: 'RightCard' },
        },
      },
    ]);
    // Boosted at 2 s only: 10 at 1 s, 110 at 2 s, 10 at 3 s.
    expect(run([boost, weapon('a', 1)], 3000).byCard.a?.damage).toBe(130);
  });

  it('are reported on attributes the engine does not read', () => {
    const odd = card('odd', 0, { CooldownMax: 1000 }, [
      {
        Trigger: fired,
        Action: {
          $type: 'TActionCardModifyAttribute',
          AttributeType: 'CooldownDisabled',
          Operation: 'Add',
          Value: fixed(1),
          Target: selfCard,
        },
      },
    ]);
    expect(run([odd], 50).unsupported).toEqual([
      { cardKey: 'odd', ability: '0', reason: 'changing attribute CooldownDisabled is not simulated yet' },
    ]);
  });
});

describe('performed triggers', () => {
  const performer = (type: string, attribute: string, target: unknown) =>
    card('actor', 0, { CooldownMax: 1000, [attribute]: 4 }, [
      { Trigger: fired, Action: { $type: type, Target: target } },
    ]);
  const self = { $type: 'TTargetPlayerRelative', TargetMode: 'Self' };

  it.each([
    ['Damage', 'TActionPlayerDamage', 'DamageAmount', opponent],
    ['Burn', 'TActionPlayerBurnApply', 'BurnApplyAmount', opponent],
    ['Poison', 'TActionPlayerPoisonApply', 'PoisonApplyAmount', opponent],
    ['Shield', 'TActionPlayerShieldApply', 'ShieldApplyAmount', self],
    ['Heal', 'TActionPlayerHeal', 'HealAmount', self],
    ['Regen', 'TActionPlayerRegenApply', 'RegenApplyAmount', self],
  ])('fire when an Item performs %s', (name, type, attribute, target) => {
    const listener = card('listener', 1, {}, [
      { Trigger: { $type: `TTriggerOnCardPerformed${name}`, Subject: myOthers, Target: null }, Action: hurt(1) },
    ]);
    expect(run([performer(type, attribute, target), listener], 1000).byCard.listener?.damage).toBe(1);
  });

  it('fire once for each target, and only for the targets they ask about', () => {
    const slower = card('slower', 0, { CooldownMax: 1000, SlowAmount: 1000, SlowTargets: 2 }, [
      {
        Trigger: fired,
        Action: { $type: 'TActionCardSlow', Target: { $type: 'TTargetCardRandom', TargetSection: 'OpponentHand' } },
      },
    ]);
    const perSlow = card('perSlow', 1, {}, [
      { Trigger: { $type: 'TTriggerOnCardPerformedSlow', Subject: myBoard, Target: null }, Action: hurt(1) },
    ]);
    const enemies = [weapon('e1', 0, { CooldownMax: 60000 }), weapon('e2', 1, { CooldownMax: 60000 })];
    // Slowing two Items sets perSlow off twice: at 1 s and, after its 0.25 s internal cooldown, at 1.25 s.
    expect(run([slower, perSlow], 1300, enemies).byCard.perSlow?.damage).toBe(2);

    const hasteRight = card('haster', 0, { CooldownMax: 1000, HasteAmount: 1000, HasteTargets: 1 }, [
      {
        Trigger: fired,
        Action: {
          $type: 'TActionCardHaste',
          Target: { $type: 'TTargetCardPositional', Origin: 'Self', TargetMode: 'RightCard' },
        },
      },
    ]);
    const whenHasted = (key: string, socket: number) =>
      card(key, socket, { CooldownMax: 60000 }, [
        { Trigger: { $type: 'TTriggerOnCardPerformedHaste', Subject: myBoard, Target: selfCard }, Action: hurt(1) },
      ]);
    const result = run([hasteRight, whenHasted('hasted', 1), whenHasted('bystander', 2)], 1000);
    expect([result.byCard.hasted?.damage, result.byCard.bystander?.damage]).toEqual([1, 0]);
  });
});

describe('ability order and limits', () => {
  it('resolves a use by Priority, so a High attribute change lands before a Medium hit', () => {
    const fork = card('fork', 0, { CooldownMax: 1000, DamageAmount: 10 }, [
      { Trigger: fired, Priority: 'Medium', Action: { $type: 'TActionPlayerDamage', Target: opponent } },
      {
        Trigger: fired,
        Priority: 'High',
        Action: {
          $type: 'TActionCardModifyAttribute',
          AttributeType: 'DamageAmount',
          Operation: 'Add',
          Value: fixed(5),
          Target: selfCard,
        },
      },
    ]);
    expect(run([fork], 1000).byCard.fork?.damage).toBe(15);
  });

  it('never lets an effect go below 0', () => {
    const cutter = card('cutter', 0, { CooldownMax: 1000, DamageAmount: 2 }, [
      { Trigger: fired, Action: { $type: 'TActionPlayerDamage', Target: opponent } },
      {
        Trigger: fired,
        Action: {
          $type: 'TActionCardModifyAttribute',
          AttributeType: 'DamageAmount',
          Operation: 'Subtract',
          Value: fixed(1),
          Target: selfCard,
        },
      },
    ]);
    const result = simulateFight({
      player: { health: 1000, cards: [cutter] },
      enemy: {
        health: 1000,
        cards: [
          card('wall', 0, { ShieldApplyAmount: 80 }, [
            {
              Trigger: { $type: 'TTriggerOnFightStarted', CombatType: null },
              Action: { $type: 'TActionPlayerShieldApply' },
            },
          ]),
        ],
      },
      constants,
      seed: 1,
      maxMs: 4000,
    });
    // 2, 1, 0, 0: the shrinking hit stops at nothing rather than giving the enemy Shield back.
    expect(result.byCard.cutter?.damage).toBe(3);
    expect(result.final.enemy.shield).toBe(80 - 3);
  });

  it('adds attribute changes before multiplying them', () => {
    const change = (operation: string, value: number) => ({
      Trigger: { $type: 'TTriggerOnFightStarted', CombatType: null },
      Action: {
        $type: 'TActionCardModifyAttribute',
        AttributeType: 'DamageAmount',
        Operation: operation,
        Value: fixed(value),
        Target: selfCard,
      },
    });
    const both = card('both', 0, { CooldownMax: 1000, DamageAmount: 10 }, [
      { Trigger: fired, Action: { $type: 'TActionPlayerDamage', Target: opponent } },
      change('Multiply', 2),
      change('Add', 5),
    ]);
    expect(run([both], 1000).byCard.both?.damage).toBe(30);
  });

  it('report a duration it does not know', () => {
    const odd = card('odd', 0, { CooldownMax: 1000 }, [
      {
        Trigger: fired,
        Action: {
          $type: 'TActionCardModifyAttribute',
          AttributeType: 'DamageAmount',
          Operation: 'Add',
          Value: fixed(1),
          Duration: { $type: 'TDeterminantDuration', DurationType: 'UntilEndOfWeek' },
          Target: selfCard,
        },
      },
    ]);
    expect(run([odd], 50).unsupported).toEqual([
      { cardKey: 'odd', ability: '0', reason: 'duration UntilEndOfWeek is not simulated yet' },
    ]);
  });
});
