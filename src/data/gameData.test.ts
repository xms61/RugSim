import { describe, expect, it } from 'vitest';
import { type RawTables, transformGameData } from './gameData.ts';

// Hand-written rows in the shape of GameData.db (docs/GAME_DATA.md). Names and ids are invented; tests never read
// the real file (docs/design-docs/game-data-stays-local.md).

const vfx = { VFXOverrideKey: null, VFXShouldPlay: true, VFXIsTakeover: false };

function blade() {
  return {
    $type: 'TCardItem',
    Id: 'item-blade',
    InternalName: 'Test Blade',
    SpawningEligibility: 'Always',
    InternalDescription: 'dev note',
    TranslationKey: 'abc',
    ArtKey: 'art-1',
    AudioKey: 'audio-1',
    Size: 'Medium',
    Heroes: ['Vanessa'],
    Tags: ['Weapon'],
    HiddenTags: ['Damage'],
    StartingTier: 'Bronze',
    Tiers: {
      Bronze: {
        Attributes: { CooldownMax: 2000, DamageAmount: 15 },
        AbilityIds: ['0', '1'],
        AuraIds: [],
        TooltipIds: [0],
      },
      Silver: { Attributes: { DamageAmount: 30 }, AbilityIds: ['0', '1'], AuraIds: [], TooltipIds: [0] },
    },
    Abilities: {
      '0': {
        Id: '0',
        Trigger: { $type: 'TTriggerOnCardFired' },
        Action: { $type: 'TActionPlayerDamage', Target: { $type: 'TTargetPlayerRelative', TargetMode: 'Opponent' } },
        Priority: 'Medium',
        ActiveIn: 'HandOnly',
        InternalName: 'x',
        InternalDescription: 'y',
        MigrationData: {},
        TranslationKey: 'z',
        VFXConfig: vfx,
      },
      '1': {
        Id: '1',
        Trigger: { $type: 'TTriggerOnCardSold' },
        Action: { $type: 'TActionPlayerModifyAttribute', AttributeType: 'Gold' },
        VFXConfig: vfx,
      },
      '2': {
        Id: '2',
        Trigger: { $type: 'TTriggerOnEncounterSelected' },
        Action: { $type: 'TActionPlayerModifyAttribute', AttributeType: 'Gold' },
      },
      '3': {
        Id: '3',
        Trigger: {
          $type: 'TTriggerOr',
          Triggers: [{ $type: 'TTriggerOnCardPurchased' }, { $type: 'TTriggerOnCardUpgraded' }],
        },
        Action: { $type: 'TActionCardAddTagsRandom', Target: { $type: 'TTargetCardSelf' } },
      },
    },
    Auras: {},
    Enchantments: {
      Heavy: {
        Attributes: { SlowAmount: 1000 },
        Abilities: {
          e1: {
            Id: 'e1',
            Trigger: { $type: 'TTriggerOnCardFired' },
            Action: { $type: 'TActionCardSlow' },
            VFXConfig: vfx,
          },
          e2: {
            Id: 'e2',
            Trigger: { $type: 'TTriggerOnCardSold' },
            Action: { $type: 'TActionPlayerModifyAttribute', AttributeType: 'Gold' },
          },
        },
        Auras: {},
        Localization: {
          Tooltips: [
            { Content: { Key: 'k3', Text: 'Slow an item for {ability.e1} second(s)' }, TooltipType: 'Active' },
          ],
        },
      },
    },
    Localization: {
      Title: { Key: 'k1', Text: 'Test Blade' },
      Tooltips: [{ Content: { Key: 'k2', Text: 'Deal {ability.0} Damage' }, TooltipType: 'Active' }],
    },
  };
}

function charm() {
  return {
    $type: 'TCardItem',
    Id: 'item-charm',
    InternalName: 'Test Charm',
    SpawningEligibility: 'GuidOnly',
    Size: 'Small',
    Heroes: ['Common'],
    Tags: [],
    HiddenTags: [],
    StartingTier: 'Silver',
    Tiers: { Silver: { Attributes: {}, AbilityIds: [], AuraIds: [], TooltipIds: [] } },
    Abilities: {},
    Auras: {},
    Localization: { Title: { Text: 'Test Charm' }, Tooltips: [] },
  };
}

function skill() {
  return {
    $type: 'TCardSkill',
    Id: 'skill-focus',
    InternalName: 'Test Focus',
    Size: 'Medium',
    Heroes: ['Common'],
    Tags: [],
    HiddenTags: [],
    StartingTier: 'Bronze',
    Tiers: { Bronze: { Attributes: {}, AbilityIds: [], AuraIds: [], TooltipIds: [] } },
    Abilities: {},
    Auras: {},
    Localization: { Title: { Text: 'Test Focus' }, Tooltips: [] },
  };
}

function encounter() {
  return {
    $type: 'TCardEncounterCombat',
    Id: 'enc-1',
    InternalName: 'Test Duel',
    CombatantType: { $type: 'TCombatantMonster', MonsterTemplateId: 'mon-1', Level: 3 },
    SandstormEnabled: true,
    Localization: { Title: { Text: 'Test Duel' } },
  };
}

function monster(items: unknown[]) {
  return {
    Id: 'mon-1',
    InternalName: 'Test Brute',
    Player: {
      Attributes: { HealthMax: 450, Level: 4, RageMax: 50, EnragedDurationMax: 5000 },
      Hand: { UnlockedSlots: 252, Items: items },
      Skills: [{ TemplateId: 'skill-focus', Tier: 'Silver' }],
    },
  };
}

function placed(templateId: string, socket: number, tier = 'Bronze') {
  return {
    $type: 'TCardInstanceItem',
    TemplateId: templateId,
    SocketId: `Socket_${socket}`,
    Tier: tier,
    EnchantmentType: null,
  };
}

function gameMode() {
  return {
    $type: 'TGameMode',
    InternalName: 'Base GameMode',
    CritPercentMultiplier: 200,
    CombatSimEffectDelay: 250,
    BurnDecrementByAsPercentage: 3,
    NumCarpetSocketsUnlockPerLevel: 2,
    Sandstorm: {
      BaseTickRate: 250,
      TickRateDecrement: 10,
      TickRateFloor: 150,
      BaseDamage: 1,
      AdditiveScalar: 2,
      CountdownStartTime: 20000,
      CountdownDuration: 10000,
    },
  };
}

function tables(overrides: Partial<RawTables> = {}): RawTables {
  return {
    cards: [blade(), charm(), skill(), encounter(), { $type: 'TCardEncounterEvent', Id: 'event-1' }],
    monsters: [monster([placed('item-blade', 1), placed('item-charm', 3)])],
    gameModes: [gameMode()],
    levelUps: [
      { Level: 2, HealthIncrease: 150 },
      { Level: 1, HealthIncrease: 100 },
    ],
    ...overrides,
  };
}

describe('transformGameData', () => {
  it('keeps items and skills, drops other card kinds, and names cards by their display title', () => {
    const { data } = transformGameData(tables());
    expect(data.items.map((c) => [c.id, c.name, c.size, c.spawning])).toEqual([
      ['item-blade', 'Test Blade', 'Medium', 'Always'],
      ['item-charm', 'Test Charm', 'Small', 'GuidOnly'],
    ]);
    expect(data.skills[0]?.spawning).toBe('Always');
    expect(data.skills.map((c) => c.id)).toEqual(['skill-focus']);
  });

  it('drops noise fields and keeps what the engine reads', () => {
    const { data } = transformGameData(tables());
    const item = data.items[0];
    expect(item).not.toHaveProperty('InternalDescription');
    expect(item).not.toHaveProperty('ArtKey');
    expect(item?.abilities['0']).toEqual({
      Id: '0',
      Trigger: { $type: 'TTriggerOnCardFired' },
      Action: { $type: 'TActionPlayerDamage', Target: { $type: 'TTargetPlayerRelative', TargetMode: 'Opponent' } },
      Priority: 'Medium',
      ActiveIn: 'HandOnly',
    });
    expect(item?.tiers.Silver?.attributes).toEqual({ DamageAmount: 30 });
    expect(item?.tooltips).toEqual([{ text: 'Deal {ability.0} Damage', type: 'Active' }]);
    expect(item?.enchantments.Heavy).toEqual({
      Attributes: { SlowAmount: 1000 },
      Abilities: { e1: { Id: 'e1', Trigger: { $type: 'TTriggerOnCardFired' }, Action: { $type: 'TActionCardSlow' } } },
      Auras: {},
      tooltips: [{ text: 'Slow an item for {ability.e1} second(s)', type: 'Active' }],
    });
  });

  it('skips and reports combat encounters whose Monster is not in the data', () => {
    const lost = { ...encounter(), Id: 'enc-2', CombatantType: { MonsterTemplateId: 'mon-404', Level: 1 } };
    lost.Localization = { Title: { Text: 'Lost Duel' } };
    const { data, problems } = transformGameData(tables({ cards: [blade(), charm(), skill(), encounter(), lost] }));
    expect(data.encounters.map((e) => e.id)).toEqual(['enc-1']);
    expect(problems).toEqual(['Combat encounter "Lost Duel": Monster mon-404 is not in the data; skipped']);
  });

  it('drops abilities that only fire outside a fight, and their ids from every tier', () => {
    const { data } = transformGameData(tables());
    const item = data.items[0];
    expect(Object.keys(item?.abilities ?? {})).toEqual(['0']);
    expect(item?.tiers.Bronze?.abilityIds).toEqual(['0']);
    expect(item?.tiers.Silver?.abilityIds).toEqual(['0']);
  });

  it('marks a card that gives itself Types outside a fight, an or-trigger included (Caracal)', () => {
    const { data } = transformGameData(tables());
    expect(data.items[0]?.gainsTypesInRun).toBe(true);
    expect(data.skills.length).toBeGreaterThan(0);
    expect(data.skills.every((s) => !s.gainsTypesInRun)).toBe(true);
  });

  it('keeps an or-trigger that can fire in a fight', () => {
    const either = {
      ...blade(),
      Abilities: {
        '0': {
          Id: '0',
          Trigger: {
            $type: 'TTriggerOr',
            Triggers: [{ $type: 'TTriggerOnCardPurchased' }, { $type: 'TTriggerOnCardFired' }],
          },
          Action: { $type: 'TActionPlayerDamage' },
        },
      },
    };
    const { data } = transformGameData(tables({ cards: [either] }));
    expect(Object.keys(data.items[0]?.abilities ?? {})).toEqual(['0']);
  });

  it('marks Types given in the run to the card itself apart from those given to others (Mysterious Crystal)', () => {
    const crystal = {
      ...blade(),
      Abilities: {
        '0': {
          Id: '0',
          Trigger: { $type: 'TTriggerOnCardSold' },
          Action: {
            $type: 'TActionCardAddTagsRandom',
            Target: { $type: 'TTargetCardXMost', TargetMode: 'LeftMostCard' },
          },
        },
      },
    };
    const { data } = transformGameData(tables({ cards: [crystal] }));
    expect(data.items[0]?.gainsTypesInRun).toBe(false);
    // It gives them to another (Photo Booth).
    expect(data.items[0]?.givesTypesInRun).toBe(true);
    const { data: plain } = transformGameData(tables());
    expect(plain.items[0]?.givesTypesInRun).toBe(false);
  });

  it('marks Types a quest gives the card (Jabalian Totem, Tour Bus)', () => {
    const quest = (entry: Record<string, unknown>) => ({ ...blade(), Abilities: {}, Quests: [{ Entries: [entry] }] });
    const effect = {
      CompletionEffects: {
        ce1: { Action: { $type: 'TActionCardAddTagsRandom', Target: { $type: 'TTargetCardSelf' } } },
      },
    };
    const reward = { Reward: { Tags: ['Core'] } };
    const plain = { Reward: { Tags: [] }, CompletionEffects: {} };
    const marks = (entry: Record<string, unknown>) =>
      transformGameData(tables({ cards: [quest(entry)] })).data.items[0]?.gainsTypesInRun;
    expect([marks(effect), marks(reward), marks(plain)]).toEqual([true, true, false]);
  });

  it('places Monster Items by socket and reads their level, health and Skills', () => {
    const { data, problems } = transformGameData(tables());
    expect(problems).toEqual([]);
    expect(data.monsters).toEqual([
      {
        id: 'mon-1',
        name: 'Test Brute',
        level: 4,
        healthMax: 450,
        items: [
          { templateId: 'item-blade', socket: 1, tier: 'Bronze', enchantment: null },
          { templateId: 'item-charm', socket: 3, tier: 'Bronze', enchantment: null },
        ],
        skills: [{ templateId: 'skill-focus', tier: 'Silver' }],
      },
    ]);
  });

  it('skips and reports Monster Items with no card, that overlap, or that run past the last socket', () => {
    const raw = tables({
      monsters: [
        monster([placed('item-blade', 1), placed('item-missing', 4), placed('item-charm', 2), placed('item-blade', 9)]),
      ],
    });
    const { data, problems } = transformGameData(raw);
    expect(data.monsters[0]?.items.map((i) => i.socket)).toEqual([1]);
    expect(problems).toEqual([
      'Monster "Test Brute": Item item-missing in Socket_4 has no card; skipped',
      'Monster "Test Brute": Item item-charm in Socket_2 overlaps another Item; skipped',
      'Monster "Test Brute": Item item-blade in Socket_9 runs past socket 9; skipped',
    ]);
  });

  it('reads combat encounters, combat constants and level-up health', () => {
    const { data } = transformGameData(tables());
    expect(data.version).toBe(2);
    expect(data.encounters).toEqual([
      { id: 'enc-1', name: 'Test Duel', monsterId: 'mon-1', level: 3, sandstorm: true },
    ]);
    expect(data.combat).toEqual({
      critPercentMultiplier: 200,
      effectDelayMs: 250,
      burnDecrementPercent: 3,
      socketsPerLevel: 2,
      sandstorm: {
        startsAtMs: 30000,
        baseTickMs: 250,
        tickDecrementMs: 10,
        tickFloorMs: 150,
        baseDamage: 1,
        damageIncrement: 2,
      },
    });
    expect(data.levelHealth).toEqual([
      { level: 1, healthIncrease: 100 },
      { level: 2, healthIncrease: 150 },
    ]);
  });

  it('refuses data without exactly one game mode, naming what it found', () => {
    expect(() => transformGameData(tables({ gameModes: [] }))).toThrow(
      'game_modes: expected exactly 1 row, found 0. The importer reads combat constants from it (docs/GAME_DATA.md).',
    );
  });
});
