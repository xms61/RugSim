import { describe, expect, it } from 'vitest';
import { type FightCard, type FightConstants, simulateFight } from './fight';

// Ammo and Reload (`AmmoMax`, `Ammo`, `TActionCardReload`), on fixture Items shaped like the game's JSON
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
const me = { $type: 'TTargetPlayerRelative', TargetMode: 'Self' };
const fired = { $type: 'TTriggerOnCardFired' };
const fixed = (value: number) => ({ $type: 'TFixedValue', Value: value });
const self = { $type: 'TTargetCardSelf' };
const ammoItem = {
  $type: 'TCardConditionalAttribute',
  Attribute: 'AmmoMax',
  ComparisonOperator: 'GreaterThan',
  ComparisonValue: fixed(0),
};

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

const run = (player: FightCard[], enemy: FightCard[], maxMs: number) =>
  simulateFight({
    player: { health: 1000, cards: player },
    enemy: { health: 1000, cards: enemy },
    constants,
    seed: 1,
    maxMs,
  });
const usesOf = (result: ReturnType<typeof run>, key: string) =>
  result.events.filter((e) => e.kind === 'use' && e.cardKey === key).map((e) => e.t);
const gun = (key: string, socket: number, attributes: Record<string, number>) =>
  card(key, socket, { CooldownMax: 1000, DamageAmount: 10, ...attributes }, [
    { Trigger: fired, Action: { $type: 'TActionPlayerDamage', Target: opponent } },
  ]);
const reloader = (key: string, socket: number, cooldown: number, amount: number, target: unknown) =>
  card(key, socket, { CooldownMax: cooldown, ReloadAmount: amount, ReloadTargets: 1 }, [
    { Trigger: fired, Action: { $type: 'TActionCardReload', Target: target } },
  ]);

describe('Ammo', () => {
  it('lets an Item fire only as often as its Ammo, one Ammo a use whatever its Multicast', () => {
    const result = run([gun('rifle', 0, { AmmoMax: 2 }), gun('twin', 1, { AmmoMax: 1, Multicast: 2 })], [], 4500);
    expect(result.unsupported).toEqual([]);
    expect(usesOf(result, 'rifle').filter((t) => t % 1000 === 0)).toEqual([1000, 2000]);
    expect(result.byCard.rifle?.damage).toBe(20);
    // One activation, two hits, one Ammo.
    expect(result.byCard.twin?.damage).toBe(20);
    expect(result.finalAttributes.rifle?.Ammo).toBe(0);
  });

  it('tells "when this runs out of Ammo" on the use that empties it (Meat)', () => {
    const meat = card('meat', 0, { CooldownMax: 1000, AmmoMax: 2 }, [
      { Trigger: fired, Action: { $type: 'TActionPlayerHeal', Target: me, Value: fixed(1) } },
      {
        Trigger: {
          $type: 'TTriggerOnCardAttributeChanged',
          Subject: self,
          AttributeChanged: 'Ammo',
          ChangeType: 'Loss',
          PreviousValue: null,
          CurrentValue: null,
          Source: null,
        },
        Action: { $type: 'TActionPlayerDamage', Target: opponent, Value: fixed(7) },
        Prerequisites: [
          {
            $type: 'TPrerequisiteCardCount',
            Subject: {
              ...self,
              Conditions: {
                $type: 'TCardConditionalAttribute',
                Attribute: 'Ammo',
                ComparisonOperator: 'Equal',
                ComparisonValue: fixed(0),
              },
            },
            Comparison: 'GreaterThanOrEqual',
            Amount: 1,
          },
        ],
      },
    ]);
    const result = run([meat], [], 4500);
    expect(result.unsupported).toEqual([]);
    expect(result.events.filter((e) => e.kind === 'damage').map((e) => e.t)).toEqual([2000]);
  });
});

describe('Reload', () => {
  it('gives Ammo back, up to its max, and an empty Item fires on the next step (Powder Horn)', () => {
    const horn = reloader('horn', 0, 3000, 99, {
      $type: 'TTargetCardPositional',
      Origin: 'Self',
      TargetMode: 'RightCard',
    });
    const result = run([horn, gun('rifle', 1, { AmmoMax: 1 })], [], 3500);
    expect(result.unsupported).toEqual([]);
    expect(usesOf(result, 'rifle')).toEqual([1000, 3050]);
    expect(result.events.filter((e) => e.kind === 'reload').map((e) => [e.t, e.target, e.amount])).toEqual([
      [3000, 'rifle', 1],
    ]);
  });

  it('only reaches Items with Ammo, and "when you Reload" names the Item (Utility Belt, Ramrod)', () => {
    const belt = reloader('belt', 0, 3000, 1, { $type: 'TTargetCardRandom', TargetSection: 'SelfHand' });
    const ramrod = card('ramrod', 1, {}, [
      {
        Trigger: {
          $type: 'TTriggerOnCardPerformedReload',
          Subject: { $type: 'TTargetCardSection', TargetSection: 'SelfHand' },
          Target: null,
        },
        Action: {
          $type: 'TActionCardModifyAttribute',
          AttributeType: 'CritChance',
          Operation: 'Add',
          Value: fixed(15),
          Target: { $type: 'TTargetCardTriggerTarget' },
        },
      },
    ]);
    const result = run([belt, ramrod, gun('rifle', 2, { AmmoMax: 3 })], [], 3100);
    expect(result.unsupported).toEqual([]);
    expect(result.events.filter((e) => e.kind === 'reload').map((e) => e.target)).toEqual(['rifle']);
    expect(result.finalAttributes.rifle?.CritChance).toBe(15);
  });

  it('reads Ammo and AmmoMax in conditions: "Reload your Ammo items" (Port)', () => {
    const port = reloader('port', 0, 3000, 2, {
      $type: 'TTargetCardSection',
      TargetSection: 'SelfHand',
      Conditions: ammoItem,
    });
    const result = run([port, gun('rifle', 1, { AmmoMax: 3 }), gun('pistol', 2, { AmmoMax: 1 })], [], 3000);
    expect(result.unsupported).toEqual([]);
    // At 3 s each has spent all it could: the rifle 3 (1, 2 and 3 s, before the Reload) and the pistol 1.
    expect(result.events.filter((e) => e.kind === 'reload').map((e) => [e.target, e.amount])).toEqual([
      ['rifle', 2],
      ['pistol', 1],
    ]);
  });
});

describe('what stays reported', () => {
  it('reports changing Ammo directly (Shuriken)', () => {
    const odd = card('odd', 0, { CooldownMax: 1000, AmmoMax: 3 }, [
      {
        Trigger: fired,
        Action: {
          $type: 'TActionCardModifyAttribute',
          AttributeType: 'Ammo',
          Operation: 'Subtract',
          Value: fixed(1),
          Target: self,
        },
      },
    ]);
    expect(run([odd], [], 50).unsupported.map((u) => u.reason)).toEqual([
      'changing attribute Ammo is not simulated yet',
    ]);
  });

  it('reports an aura on Ammo', () => {
    const odd = card(
      'odd',
      0,
      { CooldownMax: 1000, AmmoMax: 3 },
      [],
      [
        {
          Action: {
            $type: 'TAuraActionCardModifyAttribute',
            AttributeType: 'Ammo',
            Operation: 'Add',
            Value: fixed(1),
            Target: self,
          },
        },
      ],
    );
    expect(run([odd], [], 50).unsupported.map((u) => u.reason)).toEqual([
      'aura on attribute Ammo is not simulated yet',
    ]);
  });
});

describe('values that read Ammo', () => {
  const ammoValue = { $type: 'TReferenceValueCardAttribute', AttributeType: 'Ammo', Target: self, DefaultValue: 0 };

  it('read it before the use spends it: Tommoo Gun deals its Ammo, 50 first', () => {
    const tommoo = card(
      'tommoo',
      0,
      { CooldownMax: 1000, AmmoMax: 50, DamageAmount: 0 },
      [{ Trigger: fired, Action: { $type: 'TActionPlayerDamage', Target: opponent } }],
      [
        {
          Action: {
            $type: 'TAuraActionCardModifyAttribute',
            AttributeType: 'DamageAmount',
            Operation: 'Add',
            Value: ammoValue,
            Target: self,
          },
        },
      ],
    );
    const result = run([tommoo], [], 3500);
    expect(result.unsupported).toEqual([]);
    expect(result.events.filter((e) => e.kind === 'damage').map((e) => e.amount)).toEqual([50, 49, 48]);
  });

  it('rise with an aura on AmmoMax (Cannonball)', () => {
    const cannonball = card(
      'cannonball',
      0,
      {},
      [],
      [
        {
          Action: {
            $type: 'TAuraActionCardModifyAttribute',
            AttributeType: 'AmmoMax',
            Operation: 'Add',
            Value: fixed(1),
            Target: { $type: 'TTargetCardSection', TargetSection: 'SelfHand', Conditions: ammoItem },
          },
        },
      ],
    );
    const result = run([cannonball, gun('rifle', 1, { AmmoMax: 1 })], [], 4500);
    expect(result.unsupported).toEqual([]);
    expect(usesOf(result, 'rifle')).toEqual([1000, 2000]);
  });
});

describe('"when you Reload"', () => {
  it('goes off for an Item already full (Shotgun)', () => {
    const horn = reloader('horn', 0, 1000, 99, {
      $type: 'TTargetCardPositional',
      Origin: 'Self',
      TargetMode: 'RightCard',
    });
    const shotgun = card('shotgun', 1, { CooldownMax: 60000, AmmoMax: 4 }, [
      {
        Trigger: {
          $type: 'TTriggerOnCardPerformedReload',
          Subject: { $type: 'TTargetCardSection', TargetSection: 'SelfHand' },
          Target: self,
        },
        Action: { $type: 'TActionPlayerDamage', Target: opponent, Value: fixed(3) },
      },
    ]);
    const result = run([horn, shotgun], [], 1100);
    expect(result.unsupported).toEqual([]);
    expect(result.byCard.shotgun?.damage).toBe(3);
  });
});

describe('a use that Reloads its own Item', () => {
  it('refills the Ammo the use spends: Infinite Potion fires every time', () => {
    const potion = card('potion', 0, { CooldownMax: 4000, AmmoMax: 1, ReloadAmount: 99, ReloadTargets: 1 }, [
      { Trigger: fired, Action: { $type: 'TActionPlayerRegenApply', Target: me, Value: fixed(3) } },
      {
        Trigger: { $type: 'TTriggerOnCardPerformedRegen', Subject: self, Target: null },
        Action: { $type: 'TActionCardReload', Target: self },
      },
    ]);
    const result = run([potion], [], 12500);
    expect(result.unsupported).toEqual([]);
    expect(usesOf(result, 'potion')).toEqual([4000, 8000, 12000]);
    expect(result.events.filter((e) => e.kind === 'reload').map((e) => e.amount)).toEqual([1, 1, 1]);
  });
});

describe('"when this runs out of Ammo" with Multicast', () => {
  it('comes right after the first hit, before the later ones', () => {
    const meat = card('meat', 0, { CooldownMax: 1000, AmmoMax: 1, Multicast: 2, DamageAmount: 1 }, [
      { Trigger: fired, Action: { $type: 'TActionPlayerDamage', Target: opponent } },
      {
        Trigger: {
          $type: 'TTriggerOnCardAttributeChanged',
          Subject: self,
          AttributeChanged: 'Ammo',
          ChangeType: 'Loss',
          PreviousValue: null,
          CurrentValue: null,
          Source: null,
        },
        Action: { $type: 'TActionPlayerDamage', Target: opponent, Value: fixed(7) },
      },
    ]);
    const result = run([meat], [], 1500);
    expect(result.events.filter((e) => e.kind === 'damage').map((e) => [e.t, e.amount])).toEqual([
      [1000, 1],
      [1000, 7],
      [1250, 1],
    ]);
  });
});

describe('an Item Destroyed by its own use', () => {
  it('still spends the Ammo, so a Repair does not give it back', () => {
    const bomb = card('bomb', 0, { CooldownMax: 1000, AmmoMax: 1 }, [
      { Trigger: fired, Action: { $type: 'TActionCardDisable', Target: self } },
    ]);
    const mechanic = card('mechanic', 1, { CooldownMax: 1500 }, [
      {
        Trigger: fired,
        Action: { $type: 'TActionCardRepair', Target: { $type: 'TTargetCardSection', TargetSection: 'SelfHand' } },
      },
    ]);
    const result = run([bomb, mechanic], [], 4000);
    expect(result.unsupported).toEqual([]);
    expect(result.events.filter((e) => e.kind === 'repair').map((e) => e.t)).toEqual([1500]);
    expect(usesOf(result, 'bomb')).toEqual([1000]);
  });
});

describe('AmmoMax lowered mid-Fight', () => {
  it('cuts Ammo but leaves no debt that swallows a Reload', () => {
    const horn = card('horn', 0, { CooldownMax: 4000, ReloadAmount: 1, ReloadTargets: 1, DestroyImmunity: 1 }, [
      {
        Trigger: fired,
        Action: {
          $type: 'TActionCardReload',
          Target: { $type: 'TTargetCardPositional', Origin: 'Self', TargetMode: 'RightCard' },
        },
      },
    ]);
    const rifle = gun('rifle', 1, { AmmoMax: 1, DestroyImmunity: 1 });
    const belt = card(
      'belt',
      2,
      {},
      [],
      [
        {
          Action: {
            $type: 'TAuraActionCardModifyAttribute',
            AttributeType: 'AmmoMax',
            Operation: 'Add',
            Value: fixed(2),
            Target: { $type: 'TTargetCardPositional', Origin: 'Self', TargetMode: 'LeftCard' },
          },
        },
      ],
    );
    const eye = card('eye', 0, { CooldownMax: 3500 }, [
      {
        Trigger: fired,
        Action: { $type: 'TActionCardDisable', Target: { $type: 'TTargetCardRandom', TargetSection: 'OpponentHand' } },
      },
    ]);
    const result = run([horn, rifle, belt], [eye], 4500);
    expect(result.unsupported).toEqual([]);
    expect(result.events.filter((e) => e.kind === 'destroy').map((e) => [e.t, e.target])).toEqual([[3500, 'belt']]);
    expect(usesOf(result, 'rifle')).toEqual([1000, 2000, 3000, 4050]);
  });
});
