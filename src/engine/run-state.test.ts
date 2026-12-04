import { describe, expect, it } from 'vitest';
import { type FightCard, type FightConstants, type Fighter, simulateFight } from './fight';

// What a Fight reads from the run, which the Build supplies (`Fighter.hero`, `day`, `goldGained`, `FightCard.heroes`),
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
