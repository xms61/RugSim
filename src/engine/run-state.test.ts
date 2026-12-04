import { describe, expect, it } from 'vitest';
import { type FightCard, type FightConstants, type Fighter, simulateFight } from './fight';

// What a Fight reads from the run, which the Build supplies (`Fighter.hero`, `day`, `goldGained`, `gold`,
// `reagentsTransformed`, `weaponsBought`, `FightCard.heroes`),
// on fixture Items shaped like the game's JSON (docs/GAME_DATA.md).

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

const me = { $type: 'TTargetPlayerRelative', TargetMode: 'Self', Conditions: null };
const opponent = { $type: 'TTargetPlayerRelative', TargetMode: 'Opponent', Conditions: null };
const fired = { $type: 'TTriggerOnCardFired' };
const started = { $type: 'TTriggerOnFightStarted', CombatType: null };
const self = { $type: 'TTargetCardSelf', Conditions: null };
const fixed = (value: number) => ({ $type: 'TFixedValue', Value: value });
const shield = { Trigger: fired, Action: { $type: 'TActionPlayerShieldApply', ReferenceValue: null, Target: me } };

function card(
  key: string,
  socket: number,
  attributes: Record<string, number>,
  abilities: Record<string, unknown>[] = [],
  extra: Partial<FightCard> = {},
): FightCard {
  return {
    key,
    name: key,
    socket,
    width: 1,
    attributes,
    abilities: Object.fromEntries(abilities.map((a, i) => [String(i), { Id: String(i), ...a }])),
    abilityIds: abilities.map((_, i) => String(i)),
    heroes: ['Vanessa'],
    ...extra,
  };
}
const withAuras = (item: FightCard, auras: Record<string, unknown>[]): FightCard => ({
  ...item,
  auras: Object.fromEntries(auras.map((a, i) => [`a${i}`, { Id: `a${i}`, ...a }])),
  auraIds: auras.map((_, i) => `a${i}`),
});

const run = (cards: FightCard[], player: Partial<Fighter> = {}, enemy: FightCard[] = [], maxMs = 1000) =>
  simulateFight({
    player: { health: 5000, cards, ...player },
    enemy: { health: 5000, cards: enemy },
    constants,
    seed: 1,
    maxMs,
  });
const amounts = (result: ReturnType<typeof run>, kind: string) =>
  result.events.filter((e) => e.kind === kind).map((e) => e.amount);

describe('Items from your Hero or another (TCardConditionalPlayerHero)', () => {
  /** "Your items from another Hero have +5 Damage" (Replicator, Space Suit and Sword of Swords read it so). */
  const fromHero = (same: boolean) =>
    withAuras(card('booster', 3, {}, [], { heroes: ['Common'] }), [
      {
        Action: {
          $type: 'TAuraActionCardModifyAttribute',
          AttributeType: 'DamageAmount',
          Operation: 'Add',
          Value: fixed(5),
          Target: {
            $type: 'TTargetCardSection',
            TargetSection: 'SelfHand',
            Conditions: { $type: 'TCardConditionalPlayerHero', IsSameAsPlayerHero: same },
          },
        },
      },
    ]);
  const board = (same: boolean) => [
    card('mine', 0, { DamageAmount: 1 }, [], { heroes: ['Vanessa'] }),
    card('theirs', 1, { DamageAmount: 1 }, [], { heroes: ['Mak'] }),
    card('common', 2, { DamageAmount: 1 }, [], { heroes: ['Common'] }),
    fromHero(same),
  ];
  const boosted = (result: ReturnType<typeof run>) =>
    ['mine', 'theirs', 'common'].filter((key) => result.finalAttributes[key]?.DamageAmount === 6);

  it('counts an Item of another named hero as from another Hero, and a Common one as neither (owner)', () => {
    const other = run(board(false), { hero: 'Vanessa' }, [], 50);
    expect(other.unsupported).toEqual([]);
    expect(boosted(other)).toEqual(['theirs']);
    const same = run(board(true), { hero: 'Vanessa' }, [], 50);
    expect(boosted(same)).toEqual(['mine']);
  });

  it('is reported without the player’s hero, or with an Item whose heroes are unknown', () => {
    const noHero = run(board(false), {}, [], 50);
    expect(noHero.unsupported.map((u) => [u.cardKey, u.reason])).toEqual([
      ['booster', 'an Item from your Hero or another needs the player’s hero (Fighter.hero)'],
    ]);
    expect(boosted(noHero)).toEqual([]);
    const unknown = board(false);
    unknown[1] = { ...(unknown[1] as FightCard), heroes: undefined };
    expect(run(unknown, { hero: 'Vanessa' }, [], 50).unsupported.map((u) => u.reason)).toEqual([
      'an Item from your Hero or another needs the heroes of every Item on its Board (FightCard.heroes)',
    ]);
  });
});

describe('the day of the run (TPrerequisiteRun)', () => {
  const onDay = (day: number) => [
    {
      $type: 'TPrerequisiteRun',
      Conditions: { $type: 'TRunConditionalCurrentDay', CurrentDay: day, ComparisonOperator: 'GreaterThanOrEqual' },
    },
  ];
  /** "This has +10 Shield for each day of the run" (Coral Armor: one aura per day, each from that day on). */
  const coral = () =>
    withAuras(
      card('coral', 0, { CooldownMax: 1000, ShieldApplyAmount: 0, Custom_0: 10 }, [shield]),
      [1, 2, 3].map((day) => ({
        Action: {
          $type: 'TAuraActionCardModifyAttribute',
          AttributeType: 'ShieldApplyAmount',
          Operation: 'Add',
          Value: {
            $type: 'TReferenceValueCardAttribute',
            AttributeType: 'Custom_0',
            Target: self,
            DefaultValue: 0,
            Modifier: null,
          },
          Target: self,
        },
        Prerequisites: onDay(day),
      })),
    );

  it('holds from the day it names (Coral Armor on day 2: +20 Shield)', () => {
    const result = run([coral()], { day: 2 });
    expect(result.unsupported).toEqual([]);
    expect(amounts(result, 'shield')).toEqual([20]);
  });

  it('is reported without the day', () => {
    const result = run([coral()]);
    expect(result.unsupported.map((u) => u.reason)).toEqual(['"for each day of the run" needs the day (Fighter.day)']);
  });

  it('never holds for another encounter, since a Fight is not one (Galactic Translator: at a Merchant)', () => {
    const translator = withAuras(card('translator', 0, { CooldownMax: 1000, ShieldApplyAmount: 1 }, [shield]), [
      {
        Action: {
          $type: 'TAuraActionCardModifyAttribute',
          AttributeType: 'ShieldApplyAmount',
          Operation: 'Add',
          Value: fixed(50),
          Target: self,
        },
        Prerequisites: [
          {
            $type: 'TPrerequisiteRun',
            Conditions: {
              $type: 'TRunConditionalCurrentEncounter',
              Conditions: { $type: 'TCardConditionalTag', Tags: ['Merchant'], Operator: 'Any' },
            },
          },
        ],
      },
    ]);
    const result = run([translator]);
    expect(result.unsupported).toEqual([]);
    expect(amounts(result, 'shield')).toEqual([1]);
  });
});

describe('the Gold gained this run (player Custom_3)', () => {
  const gained = (times: number) => ({
    $type: 'TReferenceValuePlayerAttribute',
    AttributeType: 'Custom_3',
    Target: me,
    DefaultValue: 0,
    Modifier: { ModifyMode: 'Multiply', Value: fixed(times), ShouldRound: true },
  });
  /** "Shield equal to the Gold you have gained this run" (Monocle). */
  const monocle = (cooldown = 1000) =>
    withAuras(card('monocle', 1, { CooldownMax: cooldown, ShieldApplyAmount: 0 }, [shield]), [
      {
        Action: {
          $type: 'TAuraActionCardModifyAttribute',
          AttributeType: 'ShieldApplyAmount',
          Operation: 'Add',
          Value: gained(1),
          Target: self,
        },
      },
    ]);
  /** "Deal damage equal to twice the gold you have gained this run" (Cash Cannon). */
  const cannon = card('cannon', 0, { CooldownMax: 1000 }, [
    { Trigger: fired, Action: { $type: 'TActionPlayerDamage', Target: opponent, Value: gained(2) } },
  ]);
  /** "At the start of each fight, gain or lose Gold" (Concealed Dagger, Dragon Tooth). */
  const gold = (key: string, socket: number, operation: 'Add' | 'Subtract', amount: number) =>
    card(key, socket, {}, [
      {
        Trigger: started,
        Action: {
          $type: 'TActionPlayerModifyAttribute',
          AttributeType: 'Gold',
          Operation: operation,
          Value: fixed(amount),
          Target: me,
        },
      },
    ]);

  it('is read as the Build gives it (Monocle, Cash Cannon)', () => {
    const result = run([cannon, monocle()], { goldGained: 30 });
    expect(result.unsupported).toEqual([]);
    expect(amounts(result, 'damage')).toEqual([60]);
    expect(amounts(result, 'shield')).toEqual([30]);
  });

  it('rises at once with Gold gained in the Fight, and never falls (owner)', () => {
    const result = run([gold('dagger', 2, 'Add', 5), gold('tooth', 3, 'Subtract', 8), monocle()], { goldGained: 30 });
    expect(result.unsupported).toEqual([]);
    expect(amounts(result, 'shield')).toEqual([35]);
  });

  it('is reported without it, for the player whose Gold is read', () => {
    const result = run([monocle()]);
    expect(result.unsupported.map((u) => [u.cardKey, u.reason])).toEqual([
      ['monocle', '"the Gold you have gained this run" needs it (Fighter.goldGained)'],
    ]);
    // Reading the opponent's needs the opponent's.
    const theirs = card('theirs', 0, { CooldownMax: 1000 }, [
      {
        Trigger: fired,
        Action: { $type: 'TActionPlayerDamage', Target: opponent, Value: { ...gained(1), Target: opponent } },
      },
    ]);
    expect(run([theirs], { goldGained: 30 }).unsupported.map((u) => u.cardKey)).toEqual(['theirs']);
  });

  it('is reported when a player condition tests it without both players’ (none in the data yet)', () => {
    const rich = {
      ...opponent,
      Conditions: {
        $type: 'TPlayerConditionalAttribute',
        Attribute: 'Custom_3',
        ComparisonOperator: 'GreaterThan',
        ComparisonValue: fixed(0),
      },
    };
    const tester = card('tester', 0, { CooldownMax: 1000, DamageAmount: 5 }, [
      { Trigger: fired, Action: { $type: 'TActionPlayerDamage', Target: rich } },
    ]);
    expect(run([tester], { goldGained: 30 }).unsupported.map((u) => [u.cardKey, u.reason])).toEqual([
      ['tester', '"the Gold you have gained this run" needs it (Fighter.goldGained)'],
    ]);
  });
});

describe('the run in forms an Item takes in the Fight', () => {
  const forFight = { $type: 'TDeterminantDuration', DurationType: 'UntilEndOfCombat' };
  const left = { $type: 'TTargetCardPositional', Origin: 'Self', TargetMode: 'LeftCard', IncludeOrigin: false };

  it('reports a hero reader when an Item on its Board turns into a card without heroes', () => {
    const booster = withAuras(card('booster', 0, {}, [], { heroes: ['Common'] }), [
      {
        Action: {
          $type: 'TAuraActionCardModifyAttribute',
          AttributeType: 'DamageAmount',
          Operation: 'Add',
          Value: fixed(5),
          Target: {
            $type: 'TTargetCardSection',
            TargetSection: 'SelfHand',
            Conditions: { $type: 'TCardConditionalPlayerHero', IsSameAsPlayerHero: false },
          },
        },
      },
    ]);
    const theirs = card('theirs', 1, { DamageAmount: 1 }, [], { heroes: ['Mak'] });
    // "Transform the item to the left into Plain", a card the catalog gives without heroes.
    const blender = card('blender', 2, { CooldownMax: 1000 }, [
      {
        Trigger: fired,
        Action: {
          $type: 'TActionCardTransform',
          Target: left,
          Duration: forFight,
          SpawnContext: {
            $type: 'TSpawnContextQuery',
            Groups: [
              {
                $type: 'TSpawnGroup',
                Filters: [{ $type: 'TSpawnFilterIdList', Ids: ['plain'] }],
                SelectionMethod: 'Random',
                Limit: fixed(1),
              },
            ],
            SelectionMethod: 'Random',
            Limit: fixed(1),
            Behaviors: [{ $type: 'TSpawnBehaviorInheritTier', Inherits: true }],
          },
        },
      },
    ]);
    const result = simulateFight({
      player: { health: 5000, cards: [booster, theirs, blender], hero: 'Vanessa' },
      enemy: { health: 5000, cards: [] },
      constants,
      seed: 1,
      maxMs: 1000,
      catalog: (id) => (id === 'plain' ? { ...card('plain', 0, { DamageAmount: 1 }), heroes: undefined } : undefined),
    });
    expect(result.events.filter((e) => e.kind === 'transform')).toHaveLength(1);
    expect(result.unsupported.map((u) => [u.cardKey, u.reason])).toEqual([
      ['booster', 'an Item from your Hero or another needs the heroes of every Item on its Board (FightCard.heroes)'],
    ]);
  });

  it('reports an Enchantment given in the Fight that reads the Gold gained without it', () => {
    // "Shield equal to the Gold you have gained this run", as an Enchantment's aura.
    const golden = {
      Auras: {
        g: {
          Id: 'g',
          Action: {
            $type: 'TAuraActionCardModifyAttribute',
            AttributeType: 'ShieldApplyAmount',
            Operation: 'Add',
            Value: {
              $type: 'TReferenceValuePlayerAttribute',
              AttributeType: 'Custom_3',
              Target: me,
              DefaultValue: 0,
              Modifier: null,
            },
            Target: self,
          },
        },
      },
    };
    const plain = card('plain', 0, { CooldownMax: 2000, ShieldApplyAmount: 1 }, [shield], {
      enchantments: { Golden: golden },
    });
    const enchanter = card('enchanter', 1, { CooldownMax: 1000, EnchantTargets: 1 }, [
      {
        Trigger: fired,
        Action: {
          $type: 'TActionCardEnchant',
          Enchantment: 'Golden',
          Duration: forFight,
          PreventOverride: false,
          TargetCount: null,
          Target: left,
        },
      },
    ]);
    const result = run([plain, enchanter], {}, [], 1000);
    expect(result.events.filter((e) => e.kind === 'enchant')).toHaveLength(1);
    expect(result.unsupported.map((u) => [u.cardKey, u.reason])).toEqual([
      ['plain', '"the Gold you have gained this run" needs it (Fighter.goldGained)'],
    ]);
  });
});

describe('the run’s other counters (Reagents transformed, Weapons bought, Gold you have)', () => {
  const counter = (attribute: string, times: number) => ({
    $type: 'TReferenceValuePlayerAttribute',
    AttributeType: attribute,
    Target: me,
    DefaultValue: 0,
    Modifier: { ModifyMode: 'Multiply', Value: fixed(times), ShouldRound: true },
  });
  /** "This has +2 Burn for each Reagent you have transformed this run" (Calcinator). */
  const calcinator = withAuras(
    card('calcinator', 0, { CooldownMax: 1000, BurnApplyAmount: 1 }, [
      { Trigger: fired, Action: { $type: 'TActionPlayerBurnApply', Target: opponent } },
    ]),
    [
      {
        Action: {
          $type: 'TAuraActionCardModifyAttribute',
          AttributeType: 'BurnApplyAmount',
          Operation: 'Add',
          Value: counter('Custom_9', 2),
          Target: self,
        },
      },
    ],
  );
  /** "Your items have +Damage equal to 3 times the number of Weapons you have bought this run" (Pyg's Gym). */
  const gym = withAuras(card('gym', 1, {}), [
    {
      Action: {
        $type: 'TAuraActionCardModifyAttribute',
        AttributeType: 'DamageAmount',
        Operation: 'Add',
        Value: counter('Custom_4', 3),
        Target: { $type: 'TTargetCardSection', TargetSection: 'SelfHand', ExcludeSelf: true, Conditions: null },
      },
    },
  ]);
  const cannon = card('cannon', 0, { CooldownMax: 1000, DamageAmount: 1 }, [
    { Trigger: fired, Action: { $type: 'TActionPlayerDamage', Target: opponent } },
  ]);

  it('reads what the Build gives (Calcinator, Pyg’s Gym)', () => {
    const burn = run([calcinator], { reagentsTransformed: 3 });
    expect(burn.unsupported).toEqual([]);
    expect(amounts(burn, 'burn')).toEqual([7]);
    const gymmed = run([cannon, gym], { weaponsBought: 4 });
    expect(gymmed.unsupported).toEqual([]);
    expect(amounts(gymmed, 'damage')).toEqual([13]);
  });

  it('is reported without it', () => {
    expect(run([calcinator]).unsupported.map((u) => [u.cardKey, u.reason])).toEqual([
      ['calcinator', '"the Reagents you have transformed this run" needs them (Fighter.reagentsTransformed)'],
    ]);
    expect(run([cannon, gym]).unsupported.map((u) => [u.cardKey, u.reason])).toEqual([
      ['gym', '"the Weapons you have bought this run" needs them (Fighter.weaponsBought)'],
    ]);
  });

  /** "At the start of each fight, spend 8 Gold" while you have that much (Dragon Tooth). */
  const spender = (key: string, socket: number) =>
    card(key, socket, {}, [
      {
        Trigger: started,
        Action: {
          $type: 'TActionPlayerModifyAttribute',
          AttributeType: 'Gold',
          Operation: 'Subtract',
          Value: fixed(8),
          Target: me,
        },
        Prerequisites: [
          {
            $type: 'TPrerequisitePlayer',
            Subject: {
              ...me,
              Conditions: {
                $type: 'TPlayerConditionalAttribute',
                Attribute: 'Gold',
                ComparisonOperator: 'GreaterThanOrEqual',
                ComparisonValue: fixed(8),
              },
            },
          },
        ],
      },
    ]);
  /** "When you spend Gold, gain Shield equal to the amount" (Bootstraps counts Gold spent so). */
  const purse = card('purse', 5, { ShieldApplyAmount: 0 }, [
    {
      Trigger: {
        $type: 'TTriggerOnPlayerAttributeChanged',
        Subject: me,
        AttributeType: 'Gold',
        ChangeType: 'Loss',
        Source: null,
      },
      Action: {
        $type: 'TActionPlayerShieldApply',
        Value: { $type: 'TReferenceValueAttributeChange', DefaultValue: 0, Modifier: null },
        Target: me,
      },
    },
  ]);

  it('spends the Gold you have, and only while you have enough (Dragon Tooth)', () => {
    const rich = run([spender('tooth', 0), purse], { gold: 10 }, [], 1000);
    expect(rich.unsupported).toEqual([]);
    expect(amounts(rich, 'shield')).toEqual([8]);
    expect(amounts(run([spender('tooth', 0), purse], { gold: 5 }, [], 1000), 'shield')).toEqual([]);
  });

  it('reports more than one Item spending Gold "if you have enough", since which pay is unknown', () => {
    const result = run([spender('tooth', 0), spender('tooth2', 1), purse], { gold: 10 }, [], 50);
    const reason =
      'more than one Item on this Board spends Gold “if you have enough”: which of them pay when there isn’t enough for all is not simulated yet';
    expect(result.unsupported.map((u) => [u.cardKey, u.reason])).toEqual([
      ['tooth', reason],
      ['tooth2', reason],
    ]);
  });

  it('gains Gold at once, which what reads it sees, and tells "when you gain Gold" (Concealed Dagger)', () => {
    const dagger = card('dagger', 0, {}, [
      {
        Trigger: started,
        Action: {
          $type: 'TActionPlayerModifyAttribute',
          AttributeType: 'Gold',
          Operation: 'Add',
          Value: fixed(5),
          Target: me,
        },
      },
    ]);
    const tip = card('tip', 1, {}, [
      {
        Trigger: {
          $type: 'TTriggerOnPlayerAttributeChanged',
          Subject: me,
          AttributeType: 'Gold',
          ChangeType: 'Gain',
          Source: null,
        },
        Action: {
          $type: 'TActionPlayerShieldApply',
          Value: { $type: 'TReferenceValueAttributeChange', DefaultValue: 0, Modifier: null },
          Target: me,
        },
      },
    ]);
    // "Shield equal to the Gold you have", used at 1 s.
    const wallet = withAuras(card('wallet', 2, { CooldownMax: 1000, ShieldApplyAmount: 0 }, [shield]), [
      {
        Action: {
          $type: 'TAuraActionCardModifyAttribute',
          AttributeType: 'ShieldApplyAmount',
          Operation: 'Add',
          Value: counter('Gold', 1),
          Target: self,
        },
      },
    ]);
    const result = run([dagger, tip, wallet], { gold: 10 }, [], 1000);
    expect(result.unsupported).toEqual([]);
    expect(amounts(result, 'shield')).toEqual([5, 15]);
  });

  it('never spends below 0: a spend of more than you have takes what there is (assumed)', () => {
    const unguarded = spender('tooth', 0);
    (unguarded.abilities['0'] as Record<string, unknown>).Prerequisites = null;
    const result = run([unguarded, purse], { gold: 3 }, [], 1000);
    expect(result.unsupported).toEqual([]);
    expect(amounts(result, 'shield')).toEqual([3]);
  });

  it('is reported without the Gold you have', () => {
    expect(run([spender('tooth', 0)], {}, [], 50).unsupported.map((u) => [u.cardKey, u.reason])).toEqual([
      ['tooth', '"the Gold you have" needs it (Fighter.gold)'],
    ]);
  });

  it('never Levels Up in a Fight, so "when you Level Up" never goes off (Lion Cane)', () => {
    const cane = card('cane', 0, { ShieldApplyAmount: 5 }, [
      {
        Trigger: {
          $type: 'TTriggerOnPlayerAttributeChanged',
          Subject: me,
          AttributeType: 'Level',
          ChangeType: 'Gain',
          Source: null,
        },
        Action: { $type: 'TActionPlayerShieldApply', Target: me },
      },
    ]);
    const result = run([cane]);
    expect(result.unsupported).toEqual([]);
    expect(amounts(result, 'shield')).toEqual([]);
  });
});
