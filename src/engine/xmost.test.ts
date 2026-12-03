import { describe, expect, it } from 'vitest';
import { type FightCard, type FightConstants, simulateFight } from './fight';

// "Your leftmost / rightmost Item": `TTargetCardXMost`, on fixture Items shaped like the game's JSON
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
const fired = { $type: 'TTriggerOnCardFired' };
const fixed = (value: number) => ({ $type: 'TFixedValue', Value: value });
const tagged = (tag: string) => ({ $type: 'TCardConditionalTag', Tags: [tag], Operator: 'Any' });
const withCooldown = {
  $type: 'TCardConditionalAttribute',
  Attribute: 'CooldownMax',
  ComparisonOperator: 'GreaterThan',
  ComparisonValue: fixed(0),
};
const most = (mode: 'LeftMostCard' | 'RightMostCard', excludeSelf: boolean, conditions: unknown = null) => ({
  $type: 'TTargetCardXMost',
  TargetSection: 'SelfHand',
  TargetMode: mode,
  ExcludeSelf: excludeSelf,
  Conditions: conditions,
});
const destroy = (target: unknown) => ({ $type: 'TActionCardDisable', Target: target });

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

const run = (player: FightCard[], enemy: FightCard[], maxMs: number, seed = 1) =>
  simulateFight({
    player: { health: 5000, cards: player },
    enemy: { health: 5000, cards: enemy },
    constants,
    seed,
    maxMs,
  });

const destroyed = (result: ReturnType<typeof run>) =>
  result.events.filter((e) => e.kind === 'destroy').map((e) => [e.t, e.target]);

describe('the leftmost or rightmost Item', () => {
  it('is the leftmost of those its conditions keep (Fruit Press: "Destroy your leftmost Food")', () => {
    const press = card('press', 3, { CooldownMax: 1000 }, [
      { Trigger: fired, Action: destroy(most('LeftMostCard', false, tagged('Food'))) },
    ]);
    const result = run(
      [card('plain', 0, {}), card('apple', 1, {}, [], ['Food']), card('pear', 2, {}, [], ['Food']), press],
      [],
      2000,
    );
    expect(result.unsupported).toEqual([]);
    expect(destroyed(result)).toEqual([
      [1000, 'apple'],
      [2000, 'pear'],
    ]);
  });

  it('is the next one once the leftmost is gone, and can be the Item itself (Parts Picker)', () => {
    const picker = card('picker', 2, { CooldownMax: 1000 }, [
      { Trigger: fired, Action: destroy(most('LeftMostCard', false)) },
    ]);
    const result = run([card('a', 0, {}), card('b', 1, {}), picker], [], 4000);
    expect(destroyed(result)).toEqual([
      [1000, 'a'],
      [2000, 'b'],
      [3000, 'picker'],
    ]);
  });

  it('is the rightmost other one when the Item leaves itself out (Honing Steel)', () => {
    const hit = { Trigger: fired, Action: { $type: 'TActionPlayerDamage', Target: opponent } };
    const steel = card(
      'steel',
      3,
      { CooldownMax: 1000 },
      [
        {
          Trigger: fired,
          Action: {
            $type: 'TActionCardModifyAttribute',
            AttributeType: 'DamageAmount',
            Operation: 'Add',
            Value: fixed(5),
            Target: most('RightMostCard', true, tagged('Weapon')),
          },
        },
      ],
      ['Weapon'],
    );
    const sword = card('sword', 0, { CooldownMax: 60000, DamageAmount: 1 }, [hit], ['Weapon']);
    const axe = card('axe', 1, { CooldownMax: 60000, DamageAmount: 1 }, [hit], ['Weapon']);
    const result = run([sword, axe, card('shield', 2, {}), steel], [], 1000);
    expect(result.events.filter((e) => e.kind === 'modify').map((e) => e.target)).toEqual(['axe']);
  });

  /** "When you use your leftmost item, Charge your rightmost item" (Fiber Optics, as the data has it). */
  const optics = (socket: number) =>
    card('optics', socket, {}, [
      {
        Trigger: { $type: 'TTriggerOnItemUsed', Subject: most('LeftMostCard', true, withCooldown) },
        Action: {
          $type: 'TActionCardCharge',
          Value: fixed(1000),
          Target: most('RightMostCard', true, { $type: 'TCardConditionalTriggerSource', IsNot: true }),
        },
      },
    ]);

  it('is only the Item a trigger names when that Item is the leftmost (Fiber Optics)', () => {
    const result = run(
      [
        card('idle', 0, {}),
        card('first', 1, { CooldownMax: 1000 }),
        card('second', 2, { CooldownMax: 1000 }),
        optics(3),
        card('last', 4, { CooldownMax: 60000 }),
      ],
      [],
      2000,
    );
    expect(result.unsupported).toEqual([]);
    // Only first's uses Charge last; second's don't.
    expect(result.events.filter((e) => e.kind === 'charge').map((e) => [e.t, e.cardKey, e.target])).toEqual([
      [1000, 'optics', 'last'],
      [2000, 'optics', 'last'],
    ]);
  });

  it('picks nothing when its conditions leave out the one rightmost Item (Fiber Optics, only one Item)', () => {
    const result = run([optics(0), card('only', 1, { CooldownMax: 1000 })], [], 1000);
    expect(result.unsupported).toEqual([]);
    expect(result.events.filter((e) => e.kind === 'use').map((e) => e.cardKey)).toEqual(['only']);
    expect(result.events.filter((e) => e.kind === 'charge')).toEqual([]);
  });

  it('stays the one picked when the action can’t affect it, rather than the next one (assumed)', () => {
    const vortex = card('vortex', 2, { CooldownMax: 1000 }, [
      { Trigger: fired, Action: destroy(most('LeftMostCard', true)) },
    ]);
    const result = run([card('immune', 0, { DestroyImmunity: 1 }), card('b', 1, {}), vortex], [], 1000);
    expect(result.unsupported).toEqual([]);
    expect(result.events.filter((e) => e.kind === 'use').map((e) => e.cardKey)).toEqual(['vortex']);
    expect(destroyed(result)).toEqual([]);
  });

  it('is never an enemy Item', () => {
    const picker = card('picker', 1, { CooldownMax: 1000 }, [
      { Trigger: fired, Action: destroy(most('LeftMostCard', true)) },
    ]);
    // The enemy's Item sits further left than any of the player's.
    const result = run([card('mine', 2, {}), picker], [card('theirs', 0, {})], 1000);
    expect(result.unsupported).toEqual([]);
    expect(destroyed(result)).toEqual([[1000, 'mine']]);
  });

  it('can be what a value reads, before the same use Destroys it (Oblivion Vortex)', () => {
    const vortex = card('vortex', 2, { CooldownMax: 1000, ChargeAmount: 0 }, [
      {
        Trigger: fired,
        Priority: 'Immediate',
        Action: {
          $type: 'TActionCardModifyAttribute',
          AttributeType: 'ChargeAmount',
          Operation: 'Add',
          Value: {
            $type: 'TReferenceValueCardAttribute',
            AttributeType: 'CooldownMax',
            Target: most('LeftMostCard', false),
          },
          Target: { $type: 'TTargetCardSelf' },
        },
      },
      { Trigger: fired, Priority: 'Highest', Action: destroy(most('LeftMostCard', false)) },
      {
        Trigger: fired,
        Priority: 'Low',
        Action: {
          $type: 'TActionCardCharge',
          Target: { $type: 'TTargetCardSection', TargetSection: 'SelfHand', ExcludeSelf: true },
        },
      },
    ]);
    const result = run(
      [card('slow', 0, { CooldownMax: 7000 }), card('other', 1, { CooldownMax: 60000 }), vortex],
      [],
      1000,
    );
    expect(result.unsupported).toEqual([]);
    expect(destroyed(result)).toEqual([[1000, 'slow']]);
    expect(result.events.filter((e) => e.kind === 'charge').map((e) => [e.target, e.amount])).toEqual([
      ['other', 7000],
    ]);
  });

  it('moves an aura to the next one once the leftmost is gone (Left-Handed)', () => {
    const hit = { Trigger: fired, Action: { $type: 'TActionPlayerDamage', Target: opponent } };
    const hand = card('hand', 3, {});
    hand.auras = {
      a: {
        Id: 'a',
        Action: {
          $type: 'TAuraActionCardModifyAttribute',
          AttributeType: 'DamageAmount',
          Operation: 'Add',
          Value: fixed(100),
          Target: most('LeftMostCard', true, tagged('Weapon')),
        },
      },
    };
    hand.auraIds = ['a'];
    const sword = card('sword', 0, { CooldownMax: 1000, DamageAmount: 1 }, [hit], ['Weapon']);
    const breaker = card('breaker', 1, { CooldownMax: 1500 }, [
      { Trigger: fired, Action: destroy({ $type: 'TTargetCardPositional', TargetMode: 'LeftCard' }) },
    ]);
    const axe = card('axe', 2, { CooldownMax: 1000, DamageAmount: 1 }, [hit], ['Weapon']);
    // The sword is Destroyed at 1.5 s; from then on the axe is the leftmost Weapon.
    const result = run([sword, breaker, axe, hand], [], 2000);
    expect(result.unsupported).toEqual([]);
    expect(result.events.filter((e) => e.kind === 'damage').map((e) => [e.t, e.cardKey, e.amount])).toEqual([
      [1000, 'sword', 101],
      [1000, 'axe', 1],
      [2000, 'axe', 101],
    ]);
  });

  it('reports a mode or section it does not know', () => {
    const odd = card('odd', 0, { CooldownMax: 1000 }, [
      { Trigger: fired, Action: destroy({ ...most('LeftMostCard', true), TargetMode: 'MiddleCard' }) },
      { Trigger: fired, Action: destroy({ ...most('LeftMostCard', true), TargetSection: 'Elsewhere' }) },
    ]);
    expect(run([odd], [], 50).unsupported.map((u) => u.reason)).toEqual([
      'leftmost or rightmost mode MiddleCard is not simulated yet',
      'section Elsewhere is not simulated yet',
    ]);
  });
});
