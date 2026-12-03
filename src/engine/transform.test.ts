import { describe, expect, it } from 'vitest';
import { type FightCard, type FightConstants, type FightInput, simulateFight } from './fight';

// Transforming an Item (`TActionCardTransform`): into a copy of another Item, or into a card the data names, on
// fixture Items shaped like the game's JSON (docs/GAME_DATA.md).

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
const fixed = (value: number) => ({ $type: 'TFixedValue', Value: value });
const damage = { Trigger: fired, Action: { $type: 'TActionPlayerDamage', Target: opponent } };
const forFight = { $type: 'TDeterminantDuration', DurationType: 'UntilEndOfCombat' };
const left = { $type: 'TTargetCardPositional', Origin: 'Self', TargetMode: 'LeftCard', IncludeOrigin: false };
const enemySmall = {
  $type: 'TTargetCardRandom',
  TargetSection: 'OpponentHand',
  Conditions: { $type: 'TCardConditionalSize', Sizes: ['Small'], IsNot: false },
};

/** A transform's spawn rules: a copy of the Item `target` picks, or the card `id` names. */
const spawn = (filter: Record<string, unknown>, behaviors: Record<string, unknown>[] = [], limit = 1) => ({
  $type: 'TSpawnContextQuery',
  Groups: [{ $type: 'TSpawnGroup', Filters: [filter], SelectionMethod: 'Random', Limit: fixed(1) }],
  SelectionMethod: 'Random',
  Limit: fixed(limit),
  Behaviors: [{ $type: 'TSpawnBehaviorAllowDuplicates', AllowDuplicates: true }, ...behaviors],
});
const copyOf = (target: unknown) => spawn({ $type: 'TSpawnFilterTarget', Target: target });
const cardNamed = (id: string, behaviors: Record<string, unknown>[] = []) =>
  spawn({ $type: 'TSpawnFilterIdList', Ids: [id] }, [
    { $type: 'TSpawnBehaviorInheritTier', Inherits: true },
    ...behaviors,
  ]);
const transform = (target: unknown, spawnContext: unknown) => ({
  Trigger: fired,
  Action: { $type: 'TActionCardTransform', Target: target, SpawnContext: spawnContext, Duration: forFight },
});

function card(
  key: string,
  socket: number,
  attributes: Record<string, number>,
  abilities: Record<string, unknown>[],
  extra: Partial<FightCard> = {},
): FightCard {
  return {
    key,
    name: key,
    socket,
    width: 1,
    size: 'Small',
    tier: 'Gold',
    templateId: key,
    attributes,
    abilities: Object.fromEntries(abilities.map((a, i) => [String(i), { Id: String(i), ...a }])),
    abilityIds: abilities.map((_, i) => String(i)),
    ...extra,
  };
}

/** Mirror: when used, becomes a copy of the Item to its left. */
const mirror = (socket: number, attributes: Record<string, number> = {}) =>
  card('mirror', socket, { CooldownMax: 3000, ...attributes }, [transform(self, copyOf(left))]);
const gun = (socket: number, extra: Partial<FightCard> = {}) =>
  card('gun', socket, { CooldownMax: 4000, DamageAmount: 10 }, [damage], extra);

/** A card the data names, at the tier asked for: the Virus. */
const VIRUS_ID = 'virus-card';
const virusCard = (tier: string): FightCard =>
  card('virus-form', 0, { CooldownMax: 2000, DamageAmount: 1, Custom_9: tier === 'Gold' ? 7 : 3 }, [damage], {
    name: 'Virus',
    templateId: VIRUS_ID,
    tier,
    // Enchantments it can take, with no effects: only their names matter here.
    enchantments: { Golden: {}, Heavy: {} },
  });
const catalog: FightInput['catalog'] = (id, tier) => (id === VIRUS_ID ? virusCard(tier) : undefined);
/** An enemy Item that turns one of your Small Items into a Virus at 1 s, once: it has one Ammo. */
const infector = (behaviors: Record<string, unknown>[] = []) =>
  card('infector', 0, { CooldownMax: 1000, AmmoMax: 1 }, [transform(enemySmall, cardNamed(VIRUS_ID, behaviors))]);

const run = (player: FightCard[], enemy: FightCard[], maxMs: number, withCatalog = true) =>
  simulateFight({
    player: { health: 5000, cards: player },
    enemy: { health: 5000, cards: enemy },
    constants,
    seed: 1,
    maxMs,
    catalog: withCatalog ? catalog : undefined,
  });
const transforms = (result: ReturnType<typeof run>) =>
  result.events.filter((e) => e.kind === 'transform').map((e) => [e.t, e.target, e.into?.name]);

describe('a copy of another Item (Mirror)', () => {
  it('becomes the Item to its left when used, and charges its cooldown from then', () => {
    const result = run([gun(0), mirror(1)], [], 7000);
    expect(result.unsupported).toEqual([]);
    expect(transforms(result)).toEqual([[3000, 'mirror', 'gun']]);
    // Mirror's own use at 3 s, then the copy's at 7 s: its 4 s cooldown started at 3 s.
    expect(result.events.filter((e) => e.kind === 'use' && e.cardKey === 'mirror').map((e) => e.t)).toEqual([
      3000, 7000,
    ]);
    expect(result.byCard.mirror?.damage).toBe(10);
    expect(result.finalAttributes.mirror).toEqual({ CooldownMax: 4000, DamageAmount: 10 });
  });

  it('copies the Item as it is then, a transformed one and its Enchantment included', () => {
    const plain = card('plain', 0, { CooldownMax: 60000 }, [], {
      enchantment: 'Golden',
      enchantments: { Golden: {} },
    });
    // A Medium Mirror, so the plain Item is the only Small one to infect.
    const result = run([plain, { ...mirror(1), size: 'Medium', width: 2 }], [infector()], 3000);
    // The plain Item is a Virus from 1 s; at 3 s Mirror copies the Virus, as Gold and Golden as it is.
    expect(transforms(result)).toEqual([
      [1000, 'plain', 'Virus'],
      [3000, 'mirror', 'Virus'],
    ]);
    const into = result.events.filter((e) => e.kind === 'transform').map((e) => e.into);
    expect(into[1]).toEqual({ templateId: VIRUS_ID, name: 'Virus', tier: 'Gold', enchantment: 'Golden' });
    expect(result.finalAttributes.mirror?.Custom_9).toBe(7);
  });

  it('does nothing when there is no Item to copy ("if able")', () => {
    const result = run([mirror(0)], [], 6000);
    expect(transforms(result)).toEqual([]);
    expect(result.byCard.mirror?.uses).toBe(2);
  });

  it('drops what the old form had queued: its later Multicast hits', () => {
    const result = run([gun(0), mirror(1, { Multicast: 2 })], [], 6000);
    // The second hit at 3.25 s was Mirror's; the copy's first use comes at 7 s.
    expect(result.events.filter((e) => e.kind === 'use' && e.cardKey === 'mirror').map((e) => e.t)).toEqual([3000]);
  });

  it('drops the Ammo its old form was about to spend', () => {
    const result = run(
      [gun(0, { attributes: { CooldownMax: 4000, DamageAmount: 10, AmmoMax: 1 } }), mirror(1, { AmmoMax: 2 })],
      [],
      3000,
    );
    // Mirror's use would spend 1 of its own Ammo once it ran; by then it is a gun with 1 Ammo, still full.
    expect(result.finalAttributes.mirror?.Ammo).toBe(1);
  });

  it('ends the use that transforms it: the abilities listed after the transform never run', () => {
    const loud = card('mirror', 1, { CooldownMax: 3000 }, [
      transform(self, copyOf(left)),
      { Trigger: fired, Action: { $type: 'TActionPlayerDamage', Target: opponent, Value: fixed(100) } },
    ]);
    const result = run([card('plain', 0, { CooldownMax: 60000 }, []), loud], [], 3000);
    expect(result.byCard.mirror?.damage).toBe(0);
  });

  it('drops what its old form had queued: a triggered effect still waiting out its internal cooldown', () => {
    const anyUse = { $type: 'TTriggerOnItemUsed', Subject: { $type: 'TTargetCardSection', TargetSection: 'SelfHand' } };
    const shouter = card('mirror', 2, { CooldownMax: 3000 }, [
      transform(self, copyOf(left)),
      { Trigger: anyUse, Action: { $type: 'TActionPlayerDamage', Target: opponent, Value: fixed(100) } },
    ]);
    const clock = (key: string, socket: number) => card(key, socket, { CooldownMax: 3000 }, []);
    // At 3 s the two clocks' uses set it off now and, after its 0.25 s internal cooldown, at 3.25 s; by then it is a
    // clock.
    const result = run([clock('a', 0), clock('b', 1), shouter], [], 3500);
    expect(result.byCard.mirror?.damage).toBe(100);
  });

  it('takes its place in Board order for the triggers of its new form', () => {
    const anyUse = { $type: 'TTriggerOnItemUsed', Subject: { $type: 'TTargetCardSection', TargetSection: 'SelfHand' } };
    const watcher = (key: string, socket: number) =>
      card(key, socket, {}, [
        { Trigger: anyUse, Action: { $type: 'TActionPlayerDamage', Target: opponent, Value: fixed(1) } },
      ]);
    const result = run(
      [watcher('left', 0), mirror(1), watcher('right', 2), card('clock', 3, { CooldownMax: 1000 }, [])],
      [],
      4000,
    );
    const order = result.events.filter((e) => e.kind === 'damage' && e.t === 4000).map((e) => e.cardKey);
    expect(order).toEqual(['left', 'mirror', 'right']);
  });

  it("takes the copy's triggered abilities, and drops its own", () => {
    const watcher = card('watcher', 0, {}, [
      {
        Trigger: { $type: 'TTriggerOnItemUsed', Subject: { $type: 'TTargetCardSection', TargetSection: 'SelfHand' } },
        Action: { $type: 'TActionPlayerDamage', Target: opponent, Value: fixed(1) },
      },
    ]);
    const shouter = card('mirror', 1, { CooldownMax: 3000 }, [
      transform(self, copyOf(left)),
      {
        Trigger: { $type: 'TTriggerOnItemUsed', Subject: { $type: 'TTargetCardSection', TargetSection: 'SelfHand' } },
        Action: { $type: 'TActionPlayerDamage', Target: opponent, Value: fixed(100) },
      },
    ]);
    const result = run([watcher, shouter, card('clock', 2, { CooldownMax: 1000 }, [])], [], 4000);
    // Before 3 s the mirror shouts 100 for each use (the clock's at 1 and 2 s); from 3 s it is a watcher, which
    // answers the clock's uses at 3 and 4 s but not the mirror's own use that made it one.
    expect(result.byCard.mirror?.damage).toBe(200 + 2);
    // The watcher answers every use: the clock's at 1 to 4 s, and the mirror's own at 3 s.
    expect(result.byCard.watcher?.damage).toBe(5);
  });

  it('is judged as it was for its own use: a Mirror that becomes a Weapon was not a Weapon when used', () => {
    const weapon = card('gun', 0, { CooldownMax: 4000, DamageAmount: 10 }, [damage], { tags: ['Weapon'] });
    const weaponUsed = {
      $type: 'TTriggerOnItemUsed',
      Subject: {
        $type: 'TTargetCardSection',
        TargetSection: 'SelfHand',
        Conditions: { $type: 'TCardConditionalTag', Tags: ['Weapon'], Operator: 'Any' },
      },
    };
    const watcher = card('watcher', 2, {}, [
      { Trigger: weaponUsed, Action: { $type: 'TActionPlayerDamage', Target: opponent, Value: fixed(100) } },
    ]);
    const result = run([weapon, mirror(1), watcher], [], 3000);
    expect(transforms(result)).toEqual([[3000, 'mirror', 'gun']]);
    expect(result.byCard.watcher?.damage).toBe(0);
  });
});

describe('Tiny (the real Mirror)', () => {
  const sized = (size: string) => ({
    ...left,
    Conditions: { $type: 'TCardConditionalSize', Sizes: [size], IsNot: false },
  });
  const tiny = (operator: string) => ({
    $type: 'TPrerequisiteCardCount',
    Subject: {
      $type: 'TTargetCardSelf',
      Conditions: {
        $type: 'TCardConditionalAttribute',
        Attribute: 'Tiny',
        ComparisonOperator: operator,
        ComparisonValue: fixed(0),
      },
    },
    Comparison: 'Equal',
    Amount: 1,
  });
  /** A Medium Mirror copies a Medium Item to its left; a Tiny one, a Small Item. */
  const realMirror = (attributes: Record<string, number>) =>
    card(
      'mirror',
      2,
      { CooldownMax: 3000, ...attributes },
      [
        { ...transform(self, copyOf(sized('Medium'))), Prerequisites: [tiny('Equal')] },
        { ...transform(self, copyOf(sized('Small'))), Prerequisites: [tiny('GreaterThan')] },
      ],
      { size: 'Medium', width: 2 },
    );
  const big = card('big', 0, { CooldownMax: 60000 }, [], { size: 'Medium', width: 2 });
  const small = card('small', 0, { CooldownMax: 60000 }, []);

  it('is not Tiny unless the Build says so', () => {
    const result = run([big, realMirror({})], [], 3000);
    expect(result.unsupported).toEqual([]);
    expect(transforms(result)).toEqual([[3000, 'mirror', 'big']]);
  });

  it('is Tiny when the Build sets it', () => {
    const result = run([small, { ...realMirror({ Tiny: 1 }), socket: 1 }], [], 3000);
    expect(transforms(result)).toEqual([[3000, 'mirror', 'small']]);
  });
});

describe('a card the data names (Virus, Blender)', () => {
  it('keeps the tier and Enchantment of the Item it replaces, and starts its cooldown afresh', () => {
    const victim = card('victim', 0, { CooldownMax: 1500, DamageAmount: 50 }, [damage], {
      tier: 'Silver',
      enchantment: 'Heavy',
      enchantments: { Heavy: {} },
    });
    const result = run([victim], [infector()], 3000);
    expect(result.unsupported).toEqual([]);
    const into = result.events.filter((e) => e.kind === 'transform').map((e) => e.into);
    expect(into[0]).toEqual({ templateId: VIRUS_ID, name: 'Virus', tier: 'Silver', enchantment: 'Heavy' });
    expect(result.finalAttributes.victim?.Custom_9).toBe(3);
    // Transformed at 1 s before its 1.5 s use; as a Virus its 2 s cooldown runs from 1 s, so it is used at 3 s.
    expect(result.events.filter((e) => e.kind === 'use' && e.cardKey === 'victim').map((e) => e.t)).toEqual([3000]);
  });

  it('drops the Enchantment when the data says so (Blender)', () => {
    const victim = card('victim', 0, { CooldownMax: 60000 }, [], {
      enchantment: 'Heavy',
      enchantments: { Heavy: {} },
    });
    const noEnchantment = [{ $type: 'TSpawnBehaviorInheritEnchantment', Inherits: false }];
    const result = run([victim], [infector(noEnchantment)], 1000);
    expect(result.events.find((e) => e.kind === 'transform')?.into?.enchantment).toBeNull();
  });

  it('drops the Fight buffs of the Item it replaces', () => {
    const victim = card('victim', 0, { CooldownMax: 60000, DamageAmount: 1 }, [
      {
        Trigger: { $type: 'TTriggerOnFightStarted' },
        Action: {
          $type: 'TActionCardModifyAttribute',
          AttributeType: 'Custom_9',
          Operation: 'Add',
          Value: fixed(100),
          Target: self,
        },
      },
    ]);
    const result = run([victim], [infector()], 1000);
    expect(result.finalAttributes.victim?.Custom_9).toBe(7);
  });

  it('reports a card the data names that the card data lacks, and leaves the Item as it is', () => {
    const victim = card('victim', 0, { CooldownMax: 60000 }, []);
    const lost = card('infector', 0, { CooldownMax: 1000, AmmoMax: 1 }, [transform(enemySmall, cardNamed('gone'))]);
    const result = run([victim], [lost], 1000);
    expect(transforms(result)).toEqual([]);
    expect(result.unsupported.map((u) => u.reason)).toEqual([
      'the card gone a transform names is not in the card data',
    ]);
  });

  it('keeps a Freeze on the Item it transforms', () => {
    const victim = card('victim', 0, { CooldownMax: 60000 }, []);
    const freezer = card('freezer', 1, { FreezeAmount: 5000 }, [
      {
        Trigger: { $type: 'TTriggerOnFightStarted' },
        Action: { $type: 'TActionCardFreeze', Target: { $type: 'TTargetCardSection', TargetSection: 'OpponentHand' } },
      },
    ]);
    // A Virus from 1 s, whose 2 s cooldown would be up at 3 s, but it stays Frozen until 5 s.
    const result = run([victim], [infector(), freezer], 4000);
    expect(transforms(result)).toEqual([[1000, 'victim', 'Virus']]);
    expect(result.byCard.victim?.uses).toBe(0);
  });

  it('reports a transform that resets the tier', () => {
    const resetter = card('resetter', 0, { CooldownMax: 1000 }, [
      transform(
        self,
        spawn({ $type: 'TSpawnFilterIdList', Ids: [VIRUS_ID] }, [
          { $type: 'TSpawnBehaviorInheritTier', Inherits: false },
        ]),
      ),
    ]);
    expect(run([resetter], [], 50).unsupported.map((u) => u.reason)).toEqual([
      'a transform that resets the tier is not simulated yet',
    ]);
  });

  it('never transforms a Legendary Item', () => {
    const relic = card('relic', 0, { CooldownMax: 60000 }, [], { tier: 'Legendary' });
    expect(transforms(run([relic], [infector()], 1000))).toEqual([]);
  });

  it('reports a card the data names when the Fight has no card data to look it up', () => {
    const result = run([], [infector()], 50, false);
    expect(result.unsupported.map((u) => u.reason)).toEqual([
      'transforming into a card the data names needs the card data (FightInput.catalog)',
    ]);
  });
});

describe('the Item an Item Destroys (Grabinator)', () => {
  it('becomes a copy of it', () => {
    const grabber = card('grabber', 0, { CooldownMax: 1000 }, [
      { Trigger: fired, Action: { $type: 'TActionCardDisable', Target: enemySmall } },
      {
        Trigger: {
          $type: 'TTriggerOnBeforeCardDestroyed',
          Subject: { $type: 'TTargetCardSection', TargetSection: 'OpponentHand' },
          Source: self,
        },
        Action: {
          $type: 'TActionCardTransform',
          Target: self,
          SpawnContext: copyOf({ $type: 'TTargetCardTriggerTarget' }),
          Duration: forFight,
        },
      },
    ]);
    const result = run([grabber], [gun(0)], 1000);
    expect(result.unsupported).toEqual([]);
    expect(transforms(result)).toEqual([[1000, 'grabber', 'gun']]);
    expect(result.finalAttributes.grabber).toEqual({ CooldownMax: 4000, DamageAmount: 10 });
  });
});

describe('Grabinator as the data has it', () => {
  const beforeDestroyed = {
    $type: 'TTriggerOnBeforeCardDestroyed',
    Subject: { $type: 'TTargetCardSection', TargetSection: 'OpponentHand' },
    Source: self,
  };
  const count = (priority: string) => ({
    Trigger: beforeDestroyed,
    Priority: priority,
    Action: {
      $type: 'TActionCardModifyAttribute',
      AttributeType: 'Custom_0',
      Operation: 'Add',
      Value: fixed(1),
      Target: self,
    },
  });
  // Its counters come first, at Immediate Priority, then its transform, also Immediate, which needs the count above 0.
  const grabinator = card('grabber', 0, { CooldownMax: 1000, Custom_0: 0 }, [
    count('Immediate'),
    {
      Trigger: beforeDestroyed,
      Priority: 'Immediate',
      Action: {
        $type: 'TActionCardTransform',
        Target: self,
        SpawnContext: copyOf({ $type: 'TTargetCardTriggerTarget' }),
        Duration: forFight,
      },
      Prerequisites: [
        {
          $type: 'TPrerequisiteCardCount',
          Subject: {
            $type: 'TTargetCardSelf',
            Conditions: {
              $type: 'TCardConditionalAttribute',
              Attribute: 'Custom_0',
              ComparisonOperator: 'GreaterThan',
              ComparisonValue: fixed(0),
            },
          },
          Comparison: 'Equal',
          Amount: 1,
        },
      ],
    },
    count('Highest'),
    { Trigger: fired, Priority: 'Highest', Action: { $type: 'TActionCardDisable', Target: enemySmall } },
  ]);

  it('Destroys an Item and becomes it the first time', () => {
    const result = run([grabinator], [gun(0)], 1000);
    expect(result.unsupported).toEqual([]);
    expect(result.events.filter((e) => e.kind === 'destroy').map((e) => [e.t, e.target])).toEqual([[1000, 'gun']]);
    expect(transforms(result)).toEqual([[1000, 'grabber', 'gun']]);
  });

  it("still sets off the other Items' abilities on that Destroy, after its own", () => {
    const anyDestroyed = {
      $type: 'TTriggerOnBeforeCardDestroyed',
      Subject: { $type: 'TTargetCardSection', TargetSection: 'AllHands' },
    };
    const hurt = (value: number) => ({ $type: 'TActionPlayerDamage', Target: opponent, Value: fixed(value) });
    // A player Item after Grabinator that answers any Destroy, and an enemy Item with a last wish.
    const cannon = card('cannon', 1, {}, [{ Trigger: anyDestroyed, Priority: 'Immediate', Action: hurt(7) }]);
    const bomb = card('bomb', 0, { CooldownMax: 60000 }, [
      { Trigger: { $type: 'TTriggerOnBeforeCardDestroyed', Subject: self }, Priority: 'Immediate', Action: hurt(500) },
    ]);
    const result = run([grabinator, cannon], [bomb], 1000);
    expect(transforms(result)).toEqual([[1000, 'grabber', 'bomb']]);
    expect(result.byCard.cannon?.damage).toBe(7);
    expect(result.byCard.bomb?.damage).toBe(500);
  });

  it('drops the old form’s later abilities on a happening that transforms it, though it isn’t named in it', () => {
    const anyDestroyed = {
      $type: 'TTriggerOnBeforeCardDestroyed',
      Subject: { $type: 'TTargetCardSection', TargetSection: 'AllHands' },
    };
    const shifter = card('shifter', 1, {}, [
      { Trigger: anyDestroyed, Priority: 'Immediate', Action: transform(self, copyOf(left)).Action },
      {
        Trigger: anyDestroyed,
        Priority: 'Highest',
        Action: { $type: 'TActionPlayerDamage', Target: opponent, Value: fixed(50) },
      },
    ]);
    const bomb = card('bomb', 0, { CooldownMax: 1000 }, [
      { Trigger: fired, Action: { $type: 'TActionCardDisable', Target: self } },
    ]);
    const result = run([gun(0), shifter], [bomb], 1000);
    expect(transforms(result)).toEqual([[1000, 'shifter', 'gun']]);
    expect(result.byCard.shifter?.damage).toBe(0);
  });

  it('does nothing when there is no Item to Destroy', () => {
    const result = run([grabinator], [], 3000);
    expect(result.events.filter((e) => e.kind === 'destroy' || e.kind === 'transform')).toEqual([]);
    expect(result.byCard.grabber?.uses).toBe(3);
  });
});

describe('transforms not simulated yet', () => {
  const virus = { $type: 'TSpawnFilterIdList', Ids: [VIRUS_ID] };
  const keepTier = { $type: 'TSpawnBehaviorInheritTier', Inherits: true };
  const shapes: [string, Record<string, unknown>, string][] = [
    ['a spawn context of another kind', { $type: 'TSpawnContextOther' }, 'this transform is not simulated yet'],
    [
      'two spawn groups',
      { ...spawn(virus, [keepTier]), Groups: [{ Filters: [virus] }, { Filters: [virus] }] },
      'this transform is not simulated yet',
    ],
    [
      'several cards to pick from',
      spawn({ $type: 'TSpawnFilterIdList', Ids: [VIRUS_ID, 'other'] }, [keepTier]),
      'transforming into one of several cards is not simulated yet',
    ],
    ['an unknown filter', spawn({ $type: 'TSpawnFilterOther' }), 'spawn filter TSpawnFilterOther is not simulated yet'],
    [
      'an unknown behavior',
      spawn(virus, [keepTier, { $type: 'TSpawnBehaviorOther' }]),
      'spawn behavior TSpawnBehaviorOther is not simulated yet',
    ],
    [
      'a change of size',
      spawn(virus, [keepTier, { $type: 'TSpawnBehaviorInheritSize', Inherits: false }]),
      'a transform that changes the size is not simulated yet',
    ],
    ['a named card without the tier kept', spawn(virus), 'a transform that resets the tier is not simulated yet'],
  ];
  it.each(shapes)('reports %s', (_, spawnContext, reason) => {
    const odd = card('odd', 0, { CooldownMax: 1000 }, [transform(self, spawnContext)]);
    expect(run([odd], [], 50).unsupported.map((u) => u.reason)).toEqual([reason]);
  });

  it('reports a transform that lasts less than the Fight, or adds abilities', () => {
    const base = transform(self, cardNamed(VIRUS_ID)).Action;
    const brief = card('brief', 0, { CooldownMax: 1000 }, [
      {
        Trigger: fired,
        Action: { ...base, Duration: { $type: 'TDeterminantDuration', DurationType: 'UntilEndOfDay' } },
      },
    ]);
    const extra = card('extra', 1, { CooldownMax: 1000 }, [{ Trigger: fired, Action: { ...base, Abilities: {} } }]);
    expect(run([brief, extra], [], 50).unsupported.map((u) => u.reason)).toEqual([
      'a transform lasting UntilEndOfDay is not simulated yet',
      'a transform that adds abilities is not simulated yet',
    ]);
  });

  it('reports a new form with a player aura', () => {
    const giver = card('giver', 0, { CooldownMax: 60000 }, [], {
      auras: {
        a: {
          Id: 'a',
          Action: {
            $type: 'TAuraActionPlayerModifyAttribute',
            AttributeType: 'HealthMax',
            Operation: 'Add',
            Value: fixed(100),
            Target: { $type: 'TTargetPlayerRelative', TargetMode: 'Self' },
          },
        },
      },
      auraIds: ['a'],
    });
    const result = run([giver, mirror(1)], [], 3000);
    expect(result.unsupported.map((u) => [u.cardKey, u.reason])).toEqual([
      ['mirror', 'a player aura from an Item that transformed or was Enchanted in the Fight is not simulated yet'],
    ]);
  });

  it('reports a random Item from a pool, and becoming several Items (Potion Potion, Hacksaw, 3D Printer)', () => {
    const pool = card('pool', 0, { CooldownMax: 1000 }, [
      transform(self, spawn({ $type: 'TSpawnFilterQuery', Constraints: { $type: 'ConstraintAnd', Constraints: [] } })),
    ]);
    const printer = card('printer', 1, { CooldownMax: 1000 }, [
      transform(self, spawn({ $type: 'TSpawnFilterTarget', Target: left }, [], 2)),
    ]);
    expect(run([pool, printer], [], 50).unsupported.map((u) => u.reason)).toEqual([
      'transforming into a random Item from a pool is not simulated yet',
      'transforming into several Items is not simulated yet',
    ]);
  });

  it("reports what the new form can't run yet", () => {
    const odd = card('odd', 0, { CooldownMax: 1000 }, [
      { Trigger: { $type: 'TTriggerOnPlayerDied' }, Action: { $type: 'TActionPlayerDamage', Target: opponent } },
    ]);
    const result = run([odd, mirror(1)], [], 3000);
    expect(result.unsupported.map((u) => [u.cardKey, u.reason])).toEqual([
      ['odd', 'trigger TTriggerOnPlayerDied is not simulated yet'],
      ['mirror', 'trigger TTriggerOnPlayerDied is not simulated yet'],
    ]);
  });
});
