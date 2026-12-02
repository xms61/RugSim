import { describe, expect, it } from 'vitest';
import { type FightCard, type FightConstants, simulateFight } from './fight';

// "When an Item's attribute changes" (`TTriggerOnCardAttributeChanged`), on fixture Items shaped like the game's JSON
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
const started = { $type: 'TTriggerOnFightStarted', CombatType: null };
const fixed = (value: number) => ({ $type: 'TFixedValue', Value: value });
const self = { $type: 'TTargetCardSelf' };
const myBoard = { $type: 'TTargetCardSection', TargetSection: 'SelfHand' };
const enemyBoard = { $type: 'TTargetCardSection', TargetSection: 'OpponentHand' };
const it_ = { $type: 'TTargetCardTriggerSource' };
const changed = (attribute: string, change: 'Gain' | 'Loss', subject: unknown = self) => ({
  $type: 'TTriggerOnCardAttributeChanged',
  Subject: subject,
  AttributeChanged: attribute,
  ChangeType: change,
  PreviousValue: null,
  CurrentValue: null,
  Source: null,
});
const damage = (value: number) => ({ $type: 'TActionPlayerDamage', Target: opponent, Value: fixed(value) });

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
const idle = (key: string, socket: number, attributes: Record<string, number> = {}) =>
  card(key, socket, { CooldownMax: 60000, ...attributes }, []);

describe('when an Item starts or stops Flying', () => {
  it('names the Item, both ways', () => {
    const kite = card('kite', 0, { CooldownMax: 60000 }, [
      {
        Trigger: started,
        Action: {
          $type: 'TActionCardFlyingStart',
          Target: self,
          Duration: { $type: 'TCombatDuration', DurationInMs: 1000 },
        },
      },
    ]);
    // Shaped like Anemometer: "When one of your items starts or stops Flying, Haste it".
    const anemometer = card('anemometer', 1, {}, [
      {
        Trigger: changed('Flying', 'Gain', myBoard),
        Action: { $type: 'TActionCardHaste', Target: it_, Value: fixed(100) },
      },
      {
        Trigger: changed('Flying', 'Loss', myBoard),
        Action: { $type: 'TActionCardHaste', Target: it_, Value: fixed(200) },
      },
    ]);
    const result = run([kite, anemometer], [], 1500);
    expect(result.unsupported).toEqual([]);
    const hastes = result.events.filter((e) => e.kind === 'haste').map((e) => [e.t, e.target, e.amount]);
    expect(hastes).toEqual([
      [0, 'kite', 100],
      [1000, 'kite', 200],
    ]);
  });
});

describe('when an Item is Frozen, Slowed or Hasted', () => {
  it('goes off for the Item it landed on, unless it was shrugged off', () => {
    // Shaped like Security Blanket and Cryosleeve.
    const blanket = card('blanket', 0, { CooldownMax: 60000 }, [
      { Trigger: changed('Freeze', 'Gain'), Action: damage(5) },
      { Trigger: changed('Slow', 'Gain'), Action: damage(7) },
    ]);
    const radiant = card('radiant', 1, { CooldownMax: 60000, PercentFreezeReduction: 100 }, [
      { Trigger: changed('Freeze', 'Gain'), Action: damage(100) },
    ]);
    const icy = card('icy', 0, { CooldownMax: 1000 }, [
      { Trigger: fired, Action: { $type: 'TActionCardFreeze', Target: enemyBoard, Value: fixed(500) } },
      { Trigger: fired, Action: { $type: 'TActionCardSlow', Target: enemyBoard, Value: fixed(500) } },
    ]);
    const cryosleeve = card('cryo', 1, {}, [
      {
        Trigger: changed('Freeze', 'Gain', { $type: 'TTargetCardSection', TargetSection: 'AllHands' }),
        Action: damage(1),
      },
    ]);
    const result = run([icy, cryosleeve], [blanket, radiant], 1100);
    expect(result.unsupported).toEqual([]);
    expect(result.byCard.blanket?.damage).toBe(12);
    expect(result.byCard.radiant?.damage).toBe(0);
    expect(result.byCard.cryo?.damage).toBe(1);
  });

  it('goes off for Haste on an enemy Item', () => {
    // Shaped like Moon Orb: "When one of an enemy's items is Hasted, Slow it".
    const orb = card('orb', 0, {}, [
      {
        Trigger: changed('Haste', 'Gain', enemyBoard),
        Action: { $type: 'TActionCardSlow', Target: it_, Value: fixed(300) },
      },
    ]);
    const hasty = card('hasty', 0, { CooldownMax: 1000 }, [
      {
        Trigger: fired,
        Action: { $type: 'TActionCardHaste', Target: { $type: 'TTargetCardSelf' }, Value: fixed(400) },
      },
    ]);
    const result = run([orb], [hasty], 1100);
    expect(result.events.filter((e) => e.kind === 'slow').map((e) => [e.t, e.target])).toEqual([[1000, 'hasty']]);
  });
});

describe('when an attribute changes', () => {
  it('goes off for gains and losses an effect makes', () => {
    // Shaped like Poke ("when this gains Crit Chance, Charge it"), with a counter lost as well.
    const poke = card('poke', 1, { CooldownMax: 5000, CritChance: 0 }, [
      {
        Trigger: changed('CritChance', 'Gain'),
        Action: { $type: 'TActionCardCharge', Target: self, Value: fixed(1000) },
      },
      { Trigger: changed('Custom_2', 'Loss'), Action: damage(3) },
      { Trigger: changed('DamageAmount', 'Gain'), Action: damage(1000) },
    ]);
    const coach = card('coach', 0, {}, [
      {
        Trigger: started,
        Action: {
          $type: 'TActionCardModifyAttribute',
          AttributeType: 'CritChance',
          Operation: 'Add',
          Value: fixed(10),
          Target: { $type: 'TTargetCardPositional', Origin: 'Self', TargetMode: 'RightCard' },
        },
      },
      {
        Trigger: started,
        Action: {
          $type: 'TActionCardModifyAttribute',
          AttributeType: 'Custom_2',
          Operation: 'Subtract',
          Value: fixed(500),
          Target: { $type: 'TTargetCardPositional', Origin: 'Self', TargetMode: 'RightCard' },
        },
      },
      {
        // Adding 0 changes nothing, so nothing goes off.
        Trigger: started,
        Action: {
          $type: 'TActionCardModifyAttribute',
          AttributeType: 'DamageAmount',
          Operation: 'Add',
          Value: fixed(0),
          Target: { $type: 'TTargetCardPositional', Origin: 'Self', TargetMode: 'RightCard' },
        },
      },
    ]);
    const result = run([coach, poke], [], 100);
    expect(result.unsupported).toEqual([]);
    expect(result.events.filter((e) => e.kind === 'charge').map((e) => [e.t, e.target])).toEqual([[0, 'poke']]);
    expect(result.byCard.poke?.damage).toBe(3);
  });
});

describe('what stays reported', () => {
  it('reports Ammo, the cooldown, losing a Freeze, and conditions on the values before and after', () => {
    const odd = card('odd', 0, { CooldownMax: 1000 }, [
      { Trigger: changed('Ammo', 'Loss'), Action: damage(1) },
      // Shaped like Coconut Bolas: its cooldown shrinks through `PercentCooldownReduction`, never `CooldownMax`.
      { Trigger: changed('CooldownMax', 'Loss'), Action: damage(1) },
      { Trigger: changed('Freeze', 'Loss'), Action: damage(1) },
      { Trigger: { ...changed('CritChance', 'Gain'), CurrentValue: fixed(50) }, Action: damage(1) },
    ]);
    expect(run([odd], [idle('x', 0)], 50).unsupported.map((u) => u.reason)).toEqual([
      'changes to Ammo are not simulated yet',
      'changes to CooldownMax are not simulated yet',
      'losing Freeze is not simulated yet',
      'conditions on the value before or after a change are not simulated yet',
    ]);
  });
});

describe('changes the game relies on', () => {
  it('goes off when a timed change runs out: Sitting Duck Destroys itself after 5 seconds', () => {
    const duck = card('duck', 0, { Custom_8: 0 }, [
      { Trigger: changed('Custom_8', 'Loss'), Priority: 'Low', Action: { $type: 'TActionCardDisable', Target: self } },
      {
        Trigger: started,
        Action: {
          $type: 'TActionCardModifyAttribute',
          AttributeType: 'Custom_8',
          Operation: 'Add',
          Value: fixed(1),
          Duration: { $type: 'TCombatDuration', DurationInMs: 5000 },
          Target: self,
        },
      },
    ]);
    const result = run([duck], [], 8000);
    expect(result.unsupported).toEqual([]);
    expect(result.events.filter((e) => e.kind === 'destroy').map((e) => [e.t, e.target])).toEqual([[5000, 'duck']]);
  });

  it('lands a Haste on the Item before reporting who Hasted: Beast Call Hastes the Friend and its neighbours', () => {
    const friend = { $type: 'TCardConditionalTag', Tags: ['Friend'], Operator: 'Any' };
    const flag = (operation: string, value: number) => ({
      $type: 'TActionCardModifyAttribute',
      AttributeType: 'Custom_8',
      Operation: operation,
      Value: fixed(value),
      Target: self,
    });
    const beastCall = card('bc', 0, { CooldownMax: 4000, HasteAmount: 1000, HasteTargets: 1, Custom_8: 0 }, [
      { Trigger: fired, Priority: 'Immediate', Action: flag('Add', 1) },
      {
        Trigger: fired,
        Action: {
          $type: 'TActionCardHaste',
          Target: { $type: 'TTargetCardRandom', TargetSection: 'SelfHand', Conditions: friend },
        },
      },
      {
        Trigger: changed('Haste', 'Gain', { ...myBoard, Conditions: friend }),
        Action: {
          $type: 'TActionCardHaste',
          TargetCount: fixed(2),
          Target: {
            $type: 'TTargetCardPositional',
            Origin: 'TriggerSource',
            TargetMode: 'Neighbor',
            IncludeOrigin: false,
          },
        },
        Prerequisites: [
          {
            $type: 'TPrerequisiteCardCount',
            Subject: {
              $type: 'TTargetCardSelf',
              Conditions: {
                $type: 'TCardConditionalAttribute',
                Attribute: 'Custom_8',
                ComparisonOperator: 'GreaterThan',
                ComparisonValue: fixed(0),
              },
            },
            Comparison: 'Equal',
            Amount: 1,
          },
        ],
      },
      {
        Trigger: { $type: 'TTriggerOnCardPerformedHaste', Subject: self, Target: { ...myBoard, Conditions: friend } },
        Priority: 'Immediate',
        Action: flag('Multiply', 0),
      },
    ]);
    const f = { ...idle('f', 2), tags: ['Friend'] };
    const result = run([beastCall, idle('a', 1), f, idle('b', 3)], [], 4500);
    expect(result.unsupported).toEqual([]);
    const hasted = result.events.filter((e) => e.kind === 'haste').map((e) => e.target);
    expect(hasted.sort()).toEqual(['a', 'b', 'f']);
  });

  it('does not chain Beast Call through a neighbour that is a Friend too', () => {
    const friend = { $type: 'TCardConditionalTag', Tags: ['Friend'], Operator: 'Any' };
    const flag = (operation: string, value: number) => ({
      $type: 'TActionCardModifyAttribute',
      AttributeType: 'Custom_8',
      Operation: operation,
      Value: fixed(value),
      Target: self,
    });
    const beastCall = card('bc', 0, { CooldownMax: 4000, HasteAmount: 1000, HasteTargets: 1, Custom_8: 0 }, [
      { Trigger: fired, Priority: 'Immediate', Action: flag('Add', 1) },
      {
        Trigger: fired,
        Action: {
          $type: 'TActionCardHaste',
          Target: { $type: 'TTargetCardRandom', TargetSection: 'SelfHand', Conditions: friend },
        },
      },
      {
        Trigger: changed('Haste', 'Gain', { ...myBoard, Conditions: friend }),
        Action: {
          $type: 'TActionCardHaste',
          TargetCount: fixed(2),
          Target: {
            $type: 'TTargetCardPositional',
            Origin: 'TriggerSource',
            TargetMode: 'Neighbor',
            IncludeOrigin: false,
          },
        },
        Prerequisites: [
          {
            $type: 'TPrerequisiteCardCount',
            Subject: {
              $type: 'TTargetCardSelf',
              Conditions: {
                $type: 'TCardConditionalAttribute',
                Attribute: 'Custom_8',
                ComparisonOperator: 'GreaterThan',
                ComparisonValue: fixed(0),
              },
            },
            Comparison: 'Equal',
            Amount: 1,
          },
        ],
      },
      {
        Trigger: { $type: 'TTriggerOnCardPerformedHaste', Subject: self, Target: { ...myBoard, Conditions: friend } },
        Priority: 'Immediate',
        Action: flag('Multiply', 0),
      },
    ]);
    const f1 = { ...idle('f1', 1), tags: ['Friend'] };
    const f2 = { ...idle('f2', 2), tags: ['Friend'] };
    const result = run([beastCall, f1, f2, idle('b', 3)], [], 4900);
    expect(result.unsupported).toEqual([]);
    expect(result.events.filter((e) => e.kind === 'haste').map((e) => e.t)).toEqual([4000, 4000, 4000]);
  });

  it('starts an unset attribute from its default: Multicast multiplied by 0 is a loss', () => {
    const victim = card('victim', 1, { CooldownMax: 60000 }, [
      { Trigger: changed('Multicast', 'Loss'), Action: damage(4) },
    ]);
    const jammer = card('jammer', 0, {}, [
      {
        Trigger: started,
        Action: {
          $type: 'TActionCardModifyAttribute',
          AttributeType: 'Multicast',
          Operation: 'Multiply',
          Value: fixed(0),
          Target: { $type: 'TTargetCardPositional', Origin: 'Self', TargetMode: 'RightCard' },
        },
      },
    ]);
    const result = run([jammer, victim], [], 100);
    expect(result.unsupported).toEqual([]);
    expect(result.byCard.victim?.damage).toBe(4);
  });
});

describe('positional targets around another Item', () => {
  const neighbours = (origin: string) => ({
    $type: 'TActionCardHaste',
    Value: fixed(100),
    TargetCount: fixed(2),
    Target: { $type: 'TTargetCardPositional', Origin: origin, TargetMode: 'Neighbor', IncludeOrigin: false },
  });

  it('reports an origin it does not know, and the trigger\u2019s Item on a trigger that names none', () => {
    const odd = card('odd', 0, { CooldownMax: 1000 }, [
      { Trigger: fired, Action: neighbours('Board') },
      { Trigger: started, Action: neighbours('TriggerSource') },
    ]);
    expect(run([odd], [], 50).unsupported.map((u) => u.reason)).toEqual([
      'positional origin Board is not simulated yet',
      'the Item that set this off is only known to triggers that name one',
    ]);
  });
});
