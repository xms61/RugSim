import { describe, expect, it } from 'vitest';
import { type FightCard, type FightConstants, simulateFight } from './fight';

// "Before an Item is used" (`TTriggerOnBeforeItemUsed`) and "not the Item that set this off"
// (`TCardConditionalTriggerSource`), on fixture Items shaped like the game's JSON (docs/GAME_DATA.md).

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
const mine = (conditions: unknown = null) => ({
  $type: 'TTargetCardSection',
  TargetSection: 'SelfHand',
  Conditions: conditions,
});
const tools = mine({ $type: 'TCardConditionalTag', Tags: ['Tool'], Operator: 'Any' });
const beforeUsed = (subject: unknown) => ({ $type: 'TTriggerOnBeforeItemUsed', Subject: subject });
const notTheSource = { $type: 'TCardConditionalTriggerSource', IsNot: true };
const damage = { $type: 'TActionPlayerDamage', Target: opponent };

function card(
  key: string,
  socket: number,
  attributes: Record<string, number>,
  abilities: Record<string, unknown>[],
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

/** A Tool that deals its Damage when used. */
const wrench = (socket: number, attributes: Record<string, number> = {}) =>
  card(
    'wrench',
    socket,
    { CooldownMax: 1000, DamageAmount: 10, ...attributes },
    [{ Trigger: fired, Action: damage }],
    ['Tool'],
  );
/** "When you use a Tool, your Tools gain 5 Damage" (Cake Batter's shape). */
const batter = (socket: number) =>
  card('batter', socket, {}, [
    {
      Trigger: beforeUsed(tools),
      Action: {
        $type: 'TActionCardModifyAttribute',
        AttributeType: 'DamageAmount',
        Operation: 'Add',
        Value: fixed(5),
        Target: tools,
      },
    },
  ]);

describe('before an Item is used', () => {
  it('goes off before the Item\u2019s own abilities, so what it gives counts for that use', () => {
    const result = run([wrench(0), batter(1)], [], 2000);
    expect(result.unsupported).toEqual([]);
    // 15 at 1 s (10 + 5 before the use), 20 at 2 s.
    expect(result.events.filter((e) => e.kind === 'damage').map((e) => e.amount)).toEqual([15, 20]);
  });

  it('goes off once for each Multicast hit, and only for the Items its Subject names', () => {
    const plain = card('plain', 2, { CooldownMax: 1000, DamageAmount: 1 }, [{ Trigger: fired, Action: damage }]);
    const result = run([wrench(0, { Multicast: 2 }), batter(1), plain], [], 1300);
    // Hits at 1 and 1.25 s: 15, then 20; the plain Item's 1 is untouched.
    expect(result.events.filter((e) => e.kind === 'damage').map((e) => [e.cardKey, e.amount])).toEqual([
      ['wrench', 15],
      ['plain', 1],
      ['wrench', 20],
    ]);
  });

  it('can raise the Crit Chance of the use it comes before (Ethergy Conduit)', () => {
    const conduit = card('conduit', 1, {}, [
      {
        Trigger: beforeUsed(tools),
        Action: {
          $type: 'TActionCardModifyAttribute',
          AttributeType: 'CritChance',
          Operation: 'Add',
          Value: fixed(100),
          Target: tools,
        },
      },
    ]);
    const result = run([wrench(0), conduit], [], 1000);
    expect(result.events.filter((e) => e.kind === 'damage').map((e) => [e.amount, e.crit])).toEqual([[20, true]]);
  });
});

describe('the Item that set this off, in a condition', () => {
  /** "When you use an Item, Charge another Item 1 second" (Piggles Board's shape). */
  const charger = (socket: number) =>
    card('charger', socket, {}, [
      {
        Trigger: { $type: 'TTriggerOnItemUsed', Subject: mine() },
        Action: {
          $type: 'TActionCardCharge',
          Value: fixed(1000),
          Target: {
            $type: 'TTargetCardRandom',
            TargetSection: 'SelfHand',
            Conditions: {
              $type: 'TCardConditionalAnd',
              Conditions: [
                notTheSource,
                {
                  $type: 'TCardConditionalAttribute',
                  Attribute: 'CooldownMax',
                  ComparisonOperator: 'GreaterThan',
                  ComparisonValue: fixed(0),
                },
              ],
            },
          },
        },
      },
    ]);

  it('leaves out the Item that set the trigger off', () => {
    const a = card('a', 0, { CooldownMax: 1000 }, []);
    const b = card('b', 1, { CooldownMax: 60000 }, []);
    for (let seed = 1; seed <= 10; seed++) {
      const result = run([a, b, charger(2)], [], 1000, seed);
      expect(result.unsupported).toEqual([]);
      // a's use Charges another Item with a cooldown: only b (the charger has none).
      expect(result.events.filter((e) => e.kind === 'charge').map((e) => e.target)).toEqual(['b']);
    }
  });

  it('ends a use whose Item something set off before it Destroyed', () => {
    const trap = card('trap', 1, {}, [
      {
        Trigger: beforeUsed(tools),
        Action: { $type: 'TActionCardDisable', Target: { $type: 'TTargetCardTriggerSource' } },
      },
    ]);
    const result = run([wrench(0, { CritChance: 100 }), trap], [], 1000);
    expect(result.events.filter((e) => e.kind === 'destroy').map((e) => e.target)).toEqual(['wrench']);
    expect(result.byCard.wrench?.damage).toBe(0);
    expect(result.byCard.wrench?.crits).toBe(0);
  });

  it('names the Item itself for "when this is used" (Event Poster)', () => {
    const poster = card('poster', 0, { CooldownMax: 1000 }, [
      {
        Trigger: fired,
        Action: {
          $type: 'TActionCardCharge',
          Value: fixed(500),
          Target: { $type: 'TTargetCardRandom', TargetSection: 'SelfHand', Conditions: notTheSource },
        },
      },
    ]);
    const other = card('other', 1, { CooldownMax: 60000 }, []);
    for (let seed = 1; seed <= 20; seed++) {
      const result = run([poster, other], [], 1000, seed);
      expect(result.unsupported).toEqual([]);
      expect(result.events.filter((e) => e.kind === 'charge').map((e) => e.target)).toEqual(['other']);
    }
  });

  it('is reported where nothing set it off: in an aura, or for a trigger that names no Item', () => {
    const aura = card('aura', 0, {}, []);
    aura.auras = {
      a: {
        Id: 'a',
        Action: {
          $type: 'TAuraActionCardModifyAttribute',
          AttributeType: 'DamageAmount',
          Operation: 'Add',
          Value: fixed(1),
          Target: mine(notTheSource),
        },
      },
    };
    aura.auraIds = ['a'];
    const started = card('started', 1, {}, [
      {
        Trigger: { $type: 'TTriggerOnFightStarted' },
        Action: { $type: 'TActionCardCharge', Value: fixed(1), Target: mine(notTheSource) },
      },
    ]);
    expect(run([aura, started], [], 50).unsupported.map((u) => u.reason)).toEqual([
      'the Item that set this off is only known to triggers that name one',
      'the Item that set this off is only known to triggers that name one',
    ]);
  });
});
