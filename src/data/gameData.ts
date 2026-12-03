// Turns the rows of The Bazaar's GameData.db into the trimmed game data RugSim loads. Pure: the CLI in
// tools/import-data.ts reads the database and writes the file. The format is described in docs/GAME_DATA.md.

/** Each table's rows, with the JSON in their Data column already parsed. */
export interface RawTables {
  cards: unknown[];
  monsters: unknown[];
  gameModes: unknown[];
  levelUps: unknown[];
}

export type Size = 'Small' | 'Medium' | 'Large';
export type Tier = 'Bronze' | 'Silver' | 'Gold' | 'Diamond' | 'Legendary';

export interface CardTier {
  attributes: Record<string, number>;
  abilityIds: string[];
  auraIds: string[];
  tooltipIds: number[];
}

export interface Card {
  id: string;
  internalName: string;
  name: string;
  size: Size;
  heroes: string[];
  tags: string[];
  hiddenTags: string[];
  startingTier: Tier;
  tiers: Partial<Record<Tier, CardTier>>;
  /** The game's ability JSON, minus noise and run-only abilities. The engine dispatches on each `$type`. */
  abilities: Record<string, unknown>;
  auras: Record<string, unknown>;
  enchantments: Record<string, Record<string, unknown>>;
  tooltips: { text: string; type: string }[];
  /** `Always`: in shops. `GuidOnly`: only from Monsters, quests or other Items. `Never`: the game's test cards. */
  spawning: string;
  /** A run-only ability gives the card Types (Vat of Acid: "When you sell an item, this gains that item's types"). */
  gainsTypesInRun: boolean;
  /** A run-only ability gives other cards Types (Photo Booth: "permanently add a random Type to your Friends"). */
  givesTypesInRun: boolean;
}

export interface MonsterItem {
  templateId: string;
  /** The Item's leftmost socket, 0 to 9. */
  socket: number;
  tier: Tier;
  enchantment: string | null;
}

export interface Monster {
  id: string;
  name: string;
  level: number;
  healthMax: number;
  items: MonsterItem[];
  skills: { templateId: string; tier: Tier }[];
}

export interface Encounter {
  id: string;
  name: string;
  monsterId: string;
  level: number;
  sandstorm: boolean;
}

export interface CombatConstants {
  critPercentMultiplier: number;
  effectDelayMs: number;
  burnDecrementPercent: number;
  socketsPerLevel: number;
  sandstorm: {
    startsAtMs: number;
    baseTickMs: number;
    tickDecrementMs: number;
    tickFloorMs: number;
    baseDamage: number;
    damageIncrement: number;
  };
}

export interface GameData {
  /** 2 added `spawning` to cards. */
  version: 2;
  items: Card[];
  skills: Card[];
  monsters: Monster[];
  encounters: Encounter[];
  levelHealth: { level: number; healthIncrease: number }[];
  combat: CombatConstants;
}

export interface ImportResult {
  data: GameData;
  /** Rows the importer skipped, each saying what and why. */
  problems: string[];
}

const BOARD_SOCKETS = 10;
const SOCKETS_BY_SIZE: Record<Size, number> = { Small: 1, Medium: 2, Large: 3 };

/**
 * Keys inside abilities, auras and enchantments that only matter to the game client: art, audio, translation and
 * editor notes. The card's own InternalName is read before these are stripped.
 */
const NOISE_KEYS = new Set([
  'InternalName',
  'VFXConfig',
  'TranslationKey',
  'InternalDescription',
  'MigrationData',
  'ArtKey',
  'AudioKey',
]);

/** Triggers that never fire in a fight (docs/GAME_DATA.md, "Run-only triggers"). */
const RUN_ONLY_TRIGGERS = new Set([
  'TTriggerOnCardSold',
  'TTriggerOnCardPurchased',
  'TTriggerOnCardSelected',
  'TTriggerOnDayStarted',
  'TTriggerOnHourStarted',
  'TTriggerOnCardUpgraded',
  'TTriggerOnCardQuestCompleted',
  'TTriggerOnCardEnchanted',
  'TTriggerOnCardTransformed',
  'TTriggerOnCardAfterTransform',
  'TTriggerOnCardRepaired',
  'TTriggerOnFightEnded',
]);

type Json = Record<string, unknown>;

function isObject(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asObject(value: unknown): Json {
  return isObject(value) ? value : {};
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function asStrings(value: unknown): string[] {
  return asArray(value).filter((v): v is string => typeof v === 'string');
}

function stripNoise(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stripNoise);
  if (!isObject(value)) return value;
  const out: Json = {};
  for (const [key, inner] of Object.entries(value)) {
    if (!NOISE_KEYS.has(key)) out[key] = stripNoise(inner);
  }
  return out;
}

function isRunOnly(ability: unknown): boolean {
  const trigger = asObject(asObject(ability).Trigger).$type;
  return typeof trigger === 'string' && (RUN_ONLY_TRIGGERS.has(trigger) || trigger.startsWith('TTriggerOnEncounter'));
}

/** Whether a trigger only ever fires outside a fight, an or-trigger when all of its triggers do. */
function firesOnlyInRun(trigger: unknown): boolean {
  const t = asObject(trigger);
  if (t.$type === 'TTriggerOr') {
    const inner = asArray(t.Triggers);
    return inner.length > 0 && inner.every(firesOnlyInRun);
  }
  return isRunOnly({ Trigger: t });
}

/** Whether an action gives the card it is on Types. */
function givesItselfTypes(action: unknown): boolean {
  const a = asObject(action);
  return String(a.$type).startsWith('TActionCardAddTags') && asObject(a.Target).$type === 'TTargetCardSelf';
}

/** Whether one of the card's run-only abilities gives other cards Types. */
function givesTypesInRun(raw: Json): boolean {
  return Object.values(asObject(raw.Abilities)).some((ability) => {
    const action = asObject(asObject(ability).Action);
    return (
      firesOnlyInRun(asObject(ability).Trigger) &&
      String(action.$type).startsWith('TActionCardAddTags') &&
      asObject(action.Target).$type !== 'TTargetCardSelf'
    );
  });
}

/**
 * Whether the card gives itself Types outside a fight: a run-only ability (Vat of Acid), or a quest's completion
 * effect or reward (Jabalian Totem, Tour Bus).
 */
function gainsTypesInRun(raw: Json): boolean {
  const byAbility = Object.values(asObject(raw.Abilities)).some(
    (ability) => firesOnlyInRun(asObject(ability).Trigger) && givesItselfTypes(asObject(ability).Action),
  );
  const byQuest = asArray(raw.Quests).some((quest) =>
    asArray(asObject(quest).Entries).some((entry) => {
      const e = asObject(entry);
      const effects = Object.values(asObject(e.CompletionEffects));
      return (
        effects.some((effect) => givesItselfTypes(asObject(effect).Action)) ||
        asArray(asObject(e.Reward).Tags).length > 0
      );
    }),
  );
  return byAbility || byQuest;
}

/** Fight abilities only, noise removed. */
function fightAbilities(abilities: unknown): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [id, ability] of Object.entries(asObject(abilities))) {
    if (!firesOnlyInRun(asObject(ability).Trigger)) out[id] = stripNoise(ability);
  }
  return out;
}

function toCard(raw: Json): Card {
  const abilities = fightAbilities(raw.Abilities);
  const tiers: Partial<Record<Tier, CardTier>> = {};
  for (const [tier, value] of Object.entries(asObject(raw.Tiers))) {
    const t = asObject(value);
    tiers[tier as Tier] = {
      attributes: asObject(t.Attributes) as Record<string, number>,
      abilityIds: asStrings(t.AbilityIds).filter((id) => id in abilities),
      auraIds: asStrings(t.AuraIds),
      tooltipIds: asArray(t.TooltipIds).filter((v): v is number => typeof v === 'number'),
    };
  }
  const enchantments: Record<string, Record<string, unknown>> = {};
  for (const [name, value] of Object.entries(asObject(raw.Enchantments))) {
    const { Localization, ...rest } = stripNoise(value) as Json;
    enchantments[name] = {
      ...rest,
      Abilities: fightAbilities(asObject(value).Abilities),
      tooltips: tooltipsOf(Localization),
    };
  }
  const localization = asObject(raw.Localization);
  const title = asObject(localization.Title).Text;
  return {
    id: String(raw.Id),
    internalName: String(raw.InternalName ?? ''),
    name: typeof title === 'string' ? title : String(raw.InternalName ?? raw.Id),
    size: raw.Size as Size,
    heroes: asStrings(raw.Heroes),
    tags: asStrings(raw.Tags),
    hiddenTags: asStrings(raw.HiddenTags),
    startingTier: raw.StartingTier as Tier,
    tiers,
    abilities,
    auras: stripNoise(asObject(raw.Auras)) as Record<string, unknown>,
    enchantments,
    tooltips: tooltipsOf(localization),
    spawning: typeof raw.SpawningEligibility === 'string' ? raw.SpawningEligibility : 'Always',
    gainsTypesInRun: gainsTypesInRun(raw),
    givesTypesInRun: givesTypesInRun(raw),
  };
}

/** Tooltip lines as text and type; their translation keys stay behind. */
function tooltipsOf(localization: unknown): { text: string; type: string }[] {
  return asArray(asObject(localization).Tooltips).map((tip) => {
    const t = asObject(tip);
    return { text: String(asObject(t.Content).Text ?? ''), type: String(t.TooltipType ?? '') };
  });
}

function toMonster(raw: Json, items: Map<string, Card>, problems: string[]): Monster {
  const player = asObject(raw.Player);
  const attributes = asObject(player.Attributes);
  const name = String(raw.InternalName ?? raw.Id);
  const taken = new Array<boolean>(BOARD_SOCKETS).fill(false);
  const placed: MonsterItem[] = [];
  for (const value of asArray(asObject(player.Hand).Items)) {
    const entry = asObject(value);
    const templateId = String(entry.TemplateId);
    const socketId = String(entry.SocketId);
    const socket = Number(socketId.replace('Socket_', ''));
    const card = items.get(templateId);
    const where = `Monster "${name}": Item ${templateId} in ${socketId}`;
    if (!card) {
      problems.push(`${where} has no card; skipped`);
      continue;
    }
    const width = SOCKETS_BY_SIZE[card.size] ?? 1;
    if (!Number.isInteger(socket) || socket < 0 || socket + width > BOARD_SOCKETS) {
      problems.push(`${where} runs past socket ${BOARD_SOCKETS - 1}; skipped`);
      continue;
    }
    const span = taken.slice(socket, socket + width);
    if (span.some(Boolean)) {
      problems.push(`${where} overlaps another Item; skipped`);
      continue;
    }
    taken.fill(true, socket, socket + width);
    placed.push({
      templateId,
      socket,
      tier: entry.Tier as Tier,
      enchantment: typeof entry.EnchantmentType === 'string' ? entry.EnchantmentType : null,
    });
  }
  return {
    id: String(raw.Id),
    name,
    level: Number(attributes.Level),
    healthMax: Number(attributes.HealthMax),
    items: placed,
    skills: asArray(player.Skills).map((s) => {
      const skill = asObject(s);
      return { templateId: String(skill.TemplateId), tier: skill.Tier as Tier };
    }),
  };
}

function toCombat(gameModes: unknown[]): CombatConstants {
  if (gameModes.length !== 1) {
    throw new Error(
      `game_modes: expected exactly 1 row, found ${gameModes.length}. The importer reads combat constants from it (docs/GAME_DATA.md).`,
    );
  }
  const mode = asObject(gameModes[0]);
  const storm = asObject(mode.Sandstorm);
  return {
    critPercentMultiplier: Number(mode.CritPercentMultiplier),
    effectDelayMs: Number(mode.CombatSimEffectDelay),
    burnDecrementPercent: Number(mode.BurnDecrementByAsPercentage),
    socketsPerLevel: Number(mode.NumCarpetSocketsUnlockPerLevel),
    sandstorm: {
      startsAtMs: Number(storm.CountdownStartTime) + Number(storm.CountdownDuration),
      baseTickMs: Number(storm.BaseTickRate),
      tickDecrementMs: Number(storm.TickRateDecrement),
      tickFloorMs: Number(storm.TickRateFloor),
      baseDamage: Number(storm.BaseDamage),
      damageIncrement: Number(storm.AdditiveScalar),
    },
  };
}

export function transformGameData(raw: RawTables): ImportResult {
  const problems: string[] = [];
  const cards = raw.cards.map(asObject);
  const items = cards.filter((c) => c.$type === 'TCardItem').map(toCard);
  const skills = cards.filter((c) => c.$type === 'TCardSkill').map(toCard);
  const itemsById = new Map(items.map((item) => [item.id, item]));
  const monsters = raw.monsters.map((m) => toMonster(asObject(m), itemsById, problems));
  const monsterIds = new Set(monsters.map((m) => m.id));
  const encounters: Encounter[] = [];
  for (const c of cards.filter((card) => card.$type === 'TCardEncounterCombat')) {
    const combatant = asObject(c.CombatantType);
    const title = asObject(asObject(c.Localization).Title).Text;
    const name = typeof title === 'string' ? title : String(c.InternalName ?? c.Id);
    const monsterId = String(combatant.MonsterTemplateId);
    if (!monsterIds.has(monsterId)) {
      problems.push(`Combat encounter "${name}": Monster ${monsterId} is not in the data; skipped`);
      continue;
    }
    encounters.push({
      id: String(c.Id),
      name,
      monsterId,
      level: Number(combatant.Level),
      sandstorm: c.SandstormEnabled === true,
    });
  }
  const levelHealth = raw.levelUps
    .map(asObject)
    .map((l) => ({ level: Number(l.Level), healthIncrease: Number(l.HealthIncrease) }))
    .sort((a, b) => a.level - b.level);
  return {
    data: { version: 2, items, skills, monsters, encounters, levelHealth, combat: toCombat(raw.gameModes) },
    problems,
  };
}
