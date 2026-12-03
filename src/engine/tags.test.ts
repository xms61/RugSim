import { describe, expect, it } from 'vitest';
import { type FightCard, type FightConstants, simulateFight } from './fight';

// Types an aura gives Items (`TAuraActionCardAddTagsList`, `TAuraActionCardAddTagsBySource`) and values that count
// them (`TReferenceValueCardTagCount`), on fixture Items shaped like the game's JSON (docs/GAME_DATA.md).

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
const self = { $type: 'TTargetCardSelf' };
const others = { $type: 'TTargetCardSection', TargetSection: 'SelfHand', ExcludeSelf: true };
const neighbors = { $type: 'TTargetCardPositional', Origin: 'Self', TargetMode: 'Neighbor', IncludeOrigin: false };
const tagged = (tag: string) => ({ $type: 'TCardConditionalTag', Tags: [tag], Operator: 'Any' });
const fixed = (value: number) => ({ $type: 'TFixedValue', Value: value });
const times = (value: unknown, by: number) => ({
  ...(value as object),
  Modifier: { ModifyMode: 'Multiply', Value: fixed(by), ShouldRound: true },
});
const tagCount = (target: unknown, distinct = true) => ({
  $type: 'TReferenceValueCardTagCount',
  Distinct: distinct,
  Target: target,
  DefaultValue: 0,
});

function card(
  key: string,
  socket: number,
  tags: string[],
  options: {
    abilities?: Record<string, unknown>[];
    auras?: Record<string, unknown>[];
    cooldown?: number;
    hiddenTags?: string[];
  } = {},
): FightCard {
  const abilities = options.abilities ?? [];
  const auras = options.auras ?? [];
  return {
    key,
    name: key,
    socket,
    width: 1,
    tags,
    hiddenTags: options.hiddenTags ?? [],
    attributes: { CooldownMax: options.cooldown ?? (abilities.length > 0 ? 1000 : 0) },
    abilities: Object.fromEntries(abilities.map((a, i) => [String(i), { Id: String(i), ...a }])),
    abilityIds: abilities.map((_, i) => String(i)),
    auras: Object.fromEntries(auras.map((a, i) => [`a${i}`, { Id: `a${i}`, ...a }])),
    auraIds: auras.map((_, i) => `a${i}`),
  };
}

/** Deals `value` Damage each second. */
const dealing = (key: string, socket: number, tags: string[], value: unknown, auras: Record<string, unknown>[] = []) =>
  card(key, socket, tags, {
    abilities: [{ Trigger: fired, Action: { $type: 'TActionPlayerDamage', Target: opponent, Value: value } }],
    auras,
  });

const run = (player: FightCard[], maxMs = 1000, enemy: FightCard[] = []) =>
  simulateFight({
    player: { health: 5000, cards: player },
    enemy: { health: 5000, cards: enemy },
    constants,
    seed: 1,
    maxMs,
  });

describe('auras that give Types', () => {
  it('give the Types they list to their targets (Warp Drive, Piano)', () => {
    const drive = card('drive', 0, ['Tool'], {
      auras: [{ Action: { $type: 'TAuraActionCardAddTagsList', Tags: ['Vehicle'], Target: neighbors } }],
    });
    const vehicles = { $type: 'TReferenceValueCardCount', Target: { ...others, Conditions: tagged('Vehicle') } };
    const counter = dealing('counter', 1, ['Weapon'], times(vehicles, 10));
    const plain = card('plain', 3, ['Food']);
    const result = run([drive, counter, plain]);
    expect(result.unsupported).toEqual([]);
    // Only the counter is next to the drive, and it doesn't count itself.
    expect(result.byCard.counter?.damage).toBe(0);
    const watcher = dealing('watcher', 2, ['Weapon'], times(vehicles, 10));
    // The counter (Vehicle now) is the watcher's only Vehicle.
    expect(run([drive, counter, watcher]).byCard.watcher?.damage).toBe(10);
  });

  it('give an Item the Types of the Items they name (Cauldron)', () => {
    const cauldron = dealing('cauldron', 0, ['Tool'], times(tagCount(self), 5), [
      { Action: { $type: 'TAuraActionCardAddTagsBySource', Source: others, Target: self } },
    ]);
    const result = run([cauldron, card('a', 1, ['Weapon']), card('b', 2, ['Food', 'Weapon'])]);
    expect(result.unsupported).toEqual([]);
    // Tool, Weapon and Food.
    expect(result.byCard.cauldron?.damage).toBe(15);
  });

  it('give them only while their prerequisites hold (Dino Saddle)', () => {
    const saddle = (socket: number) =>
      dealing('saddle', socket, ['Apparel'], times(tagCount(self), 5), [
        {
          Action: { $type: 'TAuraActionCardAddTagsList', Tags: ['Vehicle'], Target: self },
          Prerequisites: [
            {
              $type: 'TPrerequisiteCardCount',
              Subject: { $type: 'TTargetCardSection', TargetSection: 'SelfHand', Conditions: tagged('Dinosaur') },
              Comparison: 'GreaterThan',
              Amount: 0,
            },
          ],
        },
      ]);
    expect(run([saddle(0)]).byCard.saddle?.damage).toBe(5);
    expect(run([saddle(0), card('dino', 1, ['Dinosaur'])]).byCard.saddle?.damage).toBe(10);
  });
});

describe('auras that give Types, as the Board changes', () => {
  const bySource = { Action: { $type: 'TAuraActionCardAddTagsBySource', Source: others, Target: self } };

  it('pass on Types other auras gave', () => {
    const drive = card('drive', 0, ['Tool'], {
      auras: [{ Action: { $type: 'TAuraActionCardAddTagsList', Tags: ['Vehicle'], Target: neighbors } }],
    });
    const cauldron = dealing('cauldron', 2, ['Food'], times(tagCount(self), 5), [bySource]);
    // Food, Tool, Weapon, and the Vehicle the drive gave its neighbour.
    expect(run([drive, card('a', 1, ['Weapon']), cauldron]).byCard.cauldron?.damage).toBe(20);
  });

  it('take Types back when the Item that gave them is Destroyed', () => {
    const saddle = dealing('saddle', 0, ['Apparel'], times(tagCount(self), 5), [
      {
        Action: { $type: 'TAuraActionCardAddTagsList', Tags: ['Vehicle'], Target: self },
        Prerequisites: [
          {
            $type: 'TPrerequisiteCardCount',
            Subject: { $type: 'TTargetCardSection', TargetSection: 'SelfHand', Conditions: tagged('Dinosaur') },
            Comparison: 'GreaterThan',
            Amount: 0,
          },
        ],
      },
    ]);
    const breaker = card('breaker', 0, [], {
      cooldown: 1500,
      abilities: [
        {
          Trigger: fired,
          Action: {
            $type: 'TActionCardDisable',
            Target: { $type: 'TTargetCardSection', TargetSection: 'OpponentHand', Conditions: tagged('Dinosaur') },
          },
        },
      ],
    });
    // 10 at 1 s with the Dinosaur, 5 at 2 s after it is Destroyed at 1.5 s.
    const result = run([saddle, card('dino', 1, ['Dinosaur'])], 2000, [breaker]);
    expect(result.events.filter((e) => e.kind === 'damage').map((e) => e.amount)).toEqual([10, 5]);
  });

  it("drop a Destroyed Item's Types, even between two Items that take each other's (Cauldron, Cargo Shorts)", () => {
    const cauldron = dealing('cauldron', 0, ['Tool'], times(tagCount(self), 5), [bySource]);
    const shorts = card('shorts', 1, ['Apparel'], { auras: [bySource] });
    const breaker = card('breaker', 0, [], {
      cooldown: 1500,
      abilities: [
        {
          Trigger: fired,
          Action: {
            $type: 'TActionCardDisable',
            // Only the sword: the others have its Types, but hidden tags are never passed on.
            Target: {
              $type: 'TTargetCardSection',
              TargetSection: 'OpponentHand',
              Conditions: { $type: 'TCardConditionalHiddenTag', Tags: ['Sharp'], Operator: 'Any' },
            },
          },
        },
      ],
    });
    // Tool, Apparel and Weapon at 1 s; the Weapon is Destroyed at 1.5 s, leaving Tool and Apparel.
    const sword = card('sword', 2, ['Weapon'], { hiddenTags: ['Sharp'] });
    const result = run([cauldron, shorts, sword], 2000, [breaker]);
    expect(result.events.filter((e) => e.kind === 'damage').map((e) => e.amount)).toEqual([15, 10]);
  });

  it("leave an Item's Ammo spent when its AmmoMax counts Types an aura gave (Slingshot, Fridge Art)", () => {
    const toys = { $type: 'TReferenceValueCardCount', Target: { ...others, Conditions: tagged('Toy') } };
    const slingshot = {
      ...dealing('slingshot', 0, ['Weapon'], fixed(1)),
      auras: {
        a0: {
          Id: 'a0',
          Action: {
            $type: 'TAuraActionCardModifyAttribute',
            AttributeType: 'AmmoMax',
            Operation: 'Add',
            Value: times(toys, 2),
            Target: self,
          },
        },
      },
      auraIds: ['a0'],
    };
    slingshot.attributes = { ...slingshot.attributes, AmmoMax: 1 };
    const art = card('art', 1, ['Tool'], {
      auras: [{ Action: { $type: 'TAuraActionCardAddTagsList', Tags: ['Toy'], Target: neighbors } }],
    });
    // The art makes the tool at socket 2 a Toy: AmmoMax 3, so 3 uses and no more.
    const result = run([slingshot, art, card('tool', 2, ['Tool'])], 10000);
    expect(result.unsupported).toEqual([]);
    expect(result.byCard.slingshot?.uses).toBe(3);
  });

  it('never pass on hidden tags (assumed)', () => {
    const cauldron = dealing('cauldron', 0, ['Tool'], times(tagCount(self), 5), [bySource]);
    const torch = card('torch', 1, ['Weapon'], { hiddenTags: ['Burn'] });
    // Tool and Weapon; the torch's hidden Burn is not a Type the cauldron gets.
    expect(run([cauldron, torch]).byCard.cauldron?.damage).toBe(10);
  });

  it('report a random target', () => {
    const odd = card('odd', 0, ['Tool'], {
      auras: [
        {
          Action: {
            $type: 'TAuraActionCardAddTagsList',
            Tags: ['Vehicle'],
            Target: { $type: 'TTargetCardRandom', TargetSection: 'SelfHand' },
          },
        },
      ],
    });
    expect(run([odd], 50).unsupported.map((u) => u.reason)).toEqual(['random aura targets are not simulated yet']);
  });
});

describe('counting Types', () => {
  it('counts each Type once across the Items it names (Forklift)', () => {
    const forklift = dealing('forklift', 0, ['Vehicle', 'Tool'], times(tagCount(others), 4));
    const result = run([forklift, card('a', 1, ['Weapon']), card('b', 2, ['Food', 'Weapon'])]);
    expect(result.unsupported).toEqual([]);
    expect(result.byCard.forklift?.damage).toBe(8);
  });

  it('reports a count on an Item that gains Types in the run (Vat of Acid)', () => {
    const vat = { ...dealing('vat', 0, [], times(tagCount(self), 5)), gainsTypesInRun: true };
    expect(run([vat], 50).unsupported.map((u) => u.reason)).toEqual([
      'this Item gains Types in the run, which a Build cannot set yet, so its count of Types is unknown',
    ]);
    // One that gains Types but never counts them runs as usual (Wig Closet).
    const wig = { ...dealing('wig', 0, ['Apparel'], fixed(1)), gainsTypesInRun: true };
    expect(run([wig], 50).unsupported).toEqual([]);
  });

  it('reports reading the Types of a Board where another Item gains Types in the run', () => {
    const wig = { ...card('wig', 1, ['Apparel']), gainsTypesInRun: true };
    const forklift = dealing('forklift', 0, ['Vehicle'], times(tagCount(others), 4));
    const cauldron = dealing('cauldron', 2, ['Tool'], fixed(1), [
      { Action: { $type: 'TAuraActionCardAddTagsBySource', Source: others, Target: self } },
    ]);
    // Counting only its own Types is unaffected (Caracal next to Wig Closet).
    const own = dealing('own', 3, ['Weapon'], times(tagCount(self), 4));
    const reported = run([forklift, wig, cauldron, own], 50).unsupported;
    expect(reported.map((u) => u.cardKey)).toEqual(['forklift', 'cauldron']);
    expect(reported[0]?.reason).toBe(
      'another Item on this Board gains Types in the run, which a Build cannot set yet, so the Types this Item reads are unknown',
    );
    // An Item that gives others Types in the run (Photo Booth) may give them to any Item, so even its own count.
    const booth = { ...card('booth', 1, ['Friend']), givesTypesInRun: true };
    expect(run([booth, { ...own, socket: 2 }], 50).unsupported.map((u) => u.cardKey)).toEqual(['own']);
    // The enemy's Board is another matter.
    const result = simulateFight({
      player: { health: 5000, cards: [forklift] },
      enemy: { health: 5000, cards: [wig] },
      constants,
      seed: 1,
      maxMs: 50,
    });
    expect(result.unsupported).toEqual([]);
  });

  it("reports taking the Types of the stash (Hunter's Pack, Beast of Burden)", () => {
    const pack = dealing('pack', 0, ['Apparel'], times(tagCount(self), 4), [
      {
        Action: {
          $type: 'TAuraActionCardAddTagsBySource',
          Source: { $type: 'TTargetCardSection', TargetSection: 'SelfStash', ExcludeSelf: true },
          Target: self,
        },
      },
    ]);
    expect(run([pack], 50).unsupported.map((u) => u.reason)).toEqual([
      "taking the Types of your stash is not simulated yet: a Fight doesn't hold the stash",
    ]);
  });

  it('reports a count that is not of distinct Types', () => {
    const odd = dealing('odd', 0, ['Tool'], tagCount(self, false));
    expect(run([odd], 50).unsupported.map((u) => u.reason)).toEqual([
      'counting Types other than once each is not simulated yet',
    ]);
  });
});
