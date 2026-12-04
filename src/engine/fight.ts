// The fight engine: runs two Boards against each other from the game's own ability JSON, by the rules in
// docs/design-docs/combat-rules.md. Pure: no UI, no data loading, no clock; the same input and seed give the
// same Fight. Anything it can't run yet is reported per card, never silently skipped.
import {
  ATTRIBUTE_DEFAULTS,
  type CardView,
  isReadAttribute,
  originOf,
  type PlayerView,
  pickCards,
  pickPlayers,
  prerequisiteProblem,
  prerequisitesHold,
  type RunView,
  readsEach,
  resolveValue,
  type Scope,
  type Side,
  targetProblem,
  valueProblem,
} from './conditions.ts';
import { AMOUNT_BY_ACTION, TARGETS_BY_ACTION } from './values.ts';

export type { Side } from './conditions.ts';

export interface FightCard {
  /** Unique within the Fight, such as a Build item's key. */
  key: string;
  name: string;
  socket: number;
  width: number;
  /** The card's attributes at its tier. */
  attributes: Record<string, number>;
  /** The card's ability JSON, by id. */
  abilities: Record<string, unknown>;
  /** The abilities active at its tier. */
  abilityIds: string[];
  /** The card's aura JSON, by id, and the auras active at its tier. */
  auras?: Record<string, unknown>;
  auraIds?: string[];
  /** What conditions test; defaults stand in when a fixture leaves them out. */
  size?: string;
  tier?: string;
  tags?: string[];
  hiddenTags?: string[];
  templateId?: string;
  enchantment?: string | null;
  /** The Enchantments the card can take, by name, as the data's `Enchantments` (`Card.enchantments`). */
  enchantments?: Record<string, Enchantment>;
  /** The heroes the card belongs to, `Common` for none (`Card.heroes`); "your Items from another Hero" needs them. */
  heroes?: string[];
  /** The card gives itself Types in the run (`Card.gainsTypesInRun`), which a Fight can't know yet. */
  gainsTypesInRun?: boolean;
  /** The card gives other cards Types in the run (`Card.givesTypesInRun`: Photo Booth). */
  givesTypesInRun?: boolean;
}

/** What an Enchantment adds to the Item that has it (docs/GAME_DATA.md: `Enchantments`). */
export interface Enchantment {
  Attributes?: Record<string, number>;
  Abilities?: Record<string, unknown>;
  Auras?: Record<string, unknown>;
  Tags?: string[];
  HiddenTags?: string[];
}

/**
 * The Item with its Enchantment's attributes, abilities, auras and tags joined to its own, and what of it can't be
 * simulated. A card that can't take the Enchantment loses it when the Item `transformed` into it (bazaardb: it keeps
 * its Enchantment where it can); a Build's Item that names one is reported. Where the Enchantment sets an attribute the
 * Item has at another value, the game gives each its own number (owner: Anchor with Turbo keeps its own 2 s Haste and
 * Hastes 2 Items for 3 s); the engine keeps one set, so it keeps the Item's and reports it. So it does where an aura
 * changes such a shared attribute even at the same value, since the change would reach both (Unibou with
 * Restorative: each adds the Shield to `HealAmount`).
 */
export function enchanted(card: FightCard, transformed = false): { card: FightCard; problem: string | null } {
  const name = card.enchantment;
  if (!name) return { card, problem: null };
  if (!card.enchantments) {
    return {
      card,
      problem: `what the Enchantment ${name} does needs the card’s Enchantments (FightCard.enchantments)`,
    };
  }
  const enchantment = card.enchantments[name];
  if (!enchantment) {
    return transformed
      ? { card: { ...card, enchantment: null }, problem: null }
      : { card, problem: `the card can’t take the Enchantment ${name}` };
  }
  const attributes = enchantment.Attributes ?? {};
  const abilities = enchantment.Abilities ?? {};
  const auras = enchantment.Auras ?? {};
  const auraChanged = new Set(
    [...(card.auraIds ?? []).map((id) => card.auras?.[id]), ...Object.values(auras)].map((aura) =>
      String(((aura as Json | undefined)?.Action as Json | undefined)?.AttributeType),
    ),
  );
  const clashes = Object.keys(attributes)
    .filter((a) => a in card.attributes && (card.attributes[a] !== attributes[a] || auraChanged.has(a)))
    .sort();
  const unique = (list: string[]) => [...new Set(list)];
  return {
    card: {
      ...card,
      attributes: { ...attributes, ...card.attributes },
      abilities: { ...card.abilities, ...abilities },
      abilityIds: [...card.abilityIds, ...Object.keys(abilities)],
      auras: { ...card.auras, ...auras },
      auraIds: [...(card.auraIds ?? []), ...Object.keys(auras)],
      tags: unique([...(card.tags ?? []), ...(enchantment.Tags ?? [])]),
      hiddenTags: unique([...(card.hiddenTags ?? []), ...(enchantment.HiddenTags ?? [])]),
    },
    problem:
      clashes.length > 0
        ? `the Enchantment ${name} sets ${clashes.join(' and ')}, which the Item has at another value or an aura changes: an Enchantment’s own numbers are not simulated yet`
        : null,
  };
}

export interface Fighter {
  health: number;
  cards: FightCard[];
  /** Rage needed to Enrage before auras change it: 100 for a hero (owner), a Monster's own `RageMax`. */
  rageMax?: number;
  /** How long an Enrage lasts before auras change it, in ms: 5000 unless the data says otherwise (assumed). */
  enragedDurationMs?: number;
  /**
   * Time between Tempo gains, in ms: 1000 unless the data says otherwise. The 5 Monsters that set
   * `TempoGainCooldownMax` use 1000, which fits bazaardb's 1.05 s (assumed for everyone else).
   */
  tempoGainCooldownMs?: number;
  /** The player's hero, which "your Items from another Hero" compares with. */
  hero?: string;
  /** The day of the run, which "for each day of the run" reads. */
  day?: number;
  /** The Gold gained this run before the Fight (`Custom_3`), which "the Gold you have gained this run" reads. */
  goldGained?: number;
  /** The Gold the player has when the Fight starts. */
  gold?: number;
  /** The Reagents transformed this run (`Custom_9`: Calcinator). */
  reagentsTransformed?: number;
  /** The Weapons bought this run (`Custom_4`: Pyg's Gym). */
  weaponsBought?: number;
}

export interface FightConstants {
  critPercentMultiplier: number;
  effectDelayMs: number;
  burnDecrementPercent: number;
  sandstorm: {
    startsAtMs: number;
    baseTickMs: number;
    tickDecrementMs: number;
    tickFloorMs: number;
    baseDamage: number;
    damageIncrement: number;
  };
}

export interface FightInput {
  player: Fighter;
  enemy: Fighter;
  constants: FightConstants;
  seed: number;
  /** Where the timeline ends when no one goes down; 90 s by the owner's choice. */
  maxMs?: number;
  /** Against a Monster or Archetype (PVE, the default) or another player's Build (PVP). */
  combatType?: 'PVE' | 'PVP';
  /**
   * Looks up a card the data names by its template id, for transforms into it (Virus, Blender's Slushee): the card at
   * `tier`, or at its nearest tier when it has no such tier. Its key and socket are ignored. Without it, those
   * transforms are reported.
   */
  catalog?: (templateId: string, tier: string) => FightCard | undefined;
}

export interface SideState {
  health: number;
  maxHealth: number;
  shield: number;
  burn: number;
  poison: number;
  regen: number;
  rage: number;
  enraged: boolean;
  tempo: number;
}

/** Damage one side has dealt to the other so far, by source. The sandstorm counts for whoever it hits. */
export interface Dealt {
  damage: number;
  burn: number;
  poison: number;
  storm: number;
}

export interface Snapshot {
  t: number;
  player: SideState;
  enemy: SideState;
  dealt: Record<Side, Dealt>;
}

export interface CardStats {
  side: Side;
  uses: number;
  crits: number;
  damage: number;
  burn: number;
  poison: number;
  shield: number;
  heal: number;
  regen: number;
  /** Health its Lifesteal restored, which is not a Heal. */
  lifesteal: number;
}

export interface Unsupported {
  cardKey: string;
  ability: string;
  reason: string;
}

export type EventKind =
  | 'use'
  | 'damage'
  | 'burn'
  | 'poison'
  | 'shield'
  | 'heal'
  | 'lifesteal'
  | 'regen'
  | 'burnRemove'
  | 'enchant'
  | 'poisonRemove'
  | 'haste'
  | 'slow'
  | 'freeze'
  | 'charge'
  | 'modify'
  | 'flyingStart'
  | 'flyingStop'
  | 'burnTick'
  | 'poisonTick'
  | 'regenTick'
  | 'storm'
  | 'rage'
  | 'enrage'
  | 'enrageEnd'
  | 'destroy'
  | 'repair'
  | 'maxHealth'
  | 'reload'
  | 'tempo'
  | 'transform';

/**
 * One thing that happened. `by` is the side whose card caused it (the sandstorm for its ticks); `target` is the side
 * or the key of the card it happened to. Each Multicast hit is a `use` event of its own, with amount 1.
 */
export interface FightEvent {
  t: number;
  kind: EventKind;
  by: Side | 'storm';
  cardKey?: string;
  target: string;
  amount: number;
  crit?: boolean;
  /** For an Enchant: the Enchantment the Item got. */
  enchantment?: string;
  /** For a transform: what the Item became. */
  into?: { templateId: string; name: string; tier: string; enchantment: string | null };
}

export interface FightResult {
  winner: Side | null;
  endMs: number;
  final: Record<Side, SideState>;
  /** Damage each side dealt to the other over the whole Fight. */
  dealtTotal: Record<Side, Dealt>;
  events: FightEvent[];
  snapshots: Snapshot[];
  byCard: Record<string, CardStats>;
  /** Each card's attributes at the end, after auras. */
  finalAttributes: Record<string, Record<string, number>>;
  unsupported: Unsupported[];
}

const STEP_MS = 50;
const SNAPSHOT_MS = 250;
const BURN_TICK_MS = 500;
const SECOND_MS = 1000;
const AURA_PASSES = 8;
/** No cooldown goes below 1 s, whatever reduces it (bazaardb). */
const COOLDOWN_FLOOR_MS = 1000;
/** Each point of Shield absorbs this much Burn (bazaardb, owner). */
const BURN_PER_SHIELD = 2;
/** A Heal removes this share of its amount from Burn and from Poison, at least 1 (bazaardb). */
const HEAL_CLEANSE_PERCENT = 5;
/** The effects a crit multiplies (bazaardb, owner). */
const CRITTABLE = new Set([
  'TActionPlayerDamage',
  'TActionPlayerBurnApply',
  'TActionPlayerPoisonApply',
  'TActionPlayerShieldApply',
  'TActionPlayerHeal',
  'TActionPlayerRegenApply',
]);
/** "Cleanse your Burn / Poison": what each takes off, by the stack it takes from. */
const REMOVALS: Record<string, 'Burn' | 'Poison'> = {
  TActionPlayerBurnRemove: 'Burn',
  TActionPlayerPoisonRemove: 'Poison',
};
const PLAYER_ACTIONS = new Set([
  ...CRITTABLE,
  'TActionPlayerRageApply',
  'TActionPlayerTempoApply',
  ...Object.keys(REMOVALS),
]);
/** "Do all of these": each of its `Actions` in turn. */
const AND = 'TActionAnd';
/** Whether a crit multiplies an action: one of the effects in `CRITTABLE`, or a "do all of these" holding one. */
function crittable(action: unknown): boolean {
  const a = (action ?? {}) as { $type?: unknown; Actions?: unknown };
  if (a.$type === AND) return Array.isArray(a.Actions) && a.Actions.some(crittable);
  return CRITTABLE.has(String(a.$type));
}
const TEMPO_GAIN_COOLDOWN_MS = 1000;
/** Hidden tags that make an Item a Tempo card, which a player needs to gain Tempo over time. */
const TEMPO_TAGS = ['Tempo', 'TempoReference'];
const OFFENSIVE = new Set(['TActionPlayerDamage', 'TActionPlayerBurnApply', 'TActionPlayerPoisonApply']);
const PLAYER_MODIFY = 'TActionPlayerModifyAttribute';
/**
 * The player attributes an effect may change in a Fight. Gold changes the Gold you have and, when gained, the Gold
 * gained this run (`Custom_3`), and tells its triggers; Income is the run's economy, which nothing in a Fight reads.
 */
const PLAYER_MODIFIABLE = new Set(['HealthMax', 'PercentDamageReduction', 'Gold', 'Income']);
const CARD_ACTIONS = new Set(['TActionCardHaste', 'TActionCardSlow', 'TActionCardFreeze', 'TActionCardCharge']);
const MODIFY = 'TActionCardModifyAttribute';
/** "Destroy" in the game's text. */
const DESTROY = 'TActionCardDisable';
const REPAIR = 'TActionCardRepair';
/** "Enchant an Item": with the Enchantment it names, or one picked by weight from a list. */
const ENCHANT = 'TActionCardEnchant';
const ENCHANT_RANDOM = 'TActionCardEnchantRandom';
const NO_ENCHANTMENTS = 'Enchanting an Item in the Fight needs the card’s Enchantments (FightCard.enchantments)';
const BEFORE_DESTROYED = 'TTriggerOnBeforeCardDestroyed';
const CARD_DISABLED = 'TTriggerOnCardDisabled';
const PERFORMED_DESTRUCTION = 'TTriggerOnCardPerformedDestruction';
/** Triggers about a Destroy, which see Destroyed Items and may say which Item destroyed (`Source`). */
const DESTROY_TRIGGERS = new Set([BEFORE_DESTROYED, CARD_DISABLED, PERFORMED_DESTRUCTION]);
/** Happenings whose actor is the Item they happened to. */
const FLIGHT_OR_DESTROYED = new Set([
  'TTriggerOnCardStartedFlying',
  'TTriggerOnCardStoppedFlying',
  BEFORE_DESTROYED,
  CARD_DISABLED,
]);
const FLYING_ACTIONS = new Set(['TActionCardFlyingStart', 'TActionCardFlyingStop', 'TActionCardFlyingToggle']);
const PLAYER_CHANGED = 'TTriggerOnPlayerAttributeChanged';
/** Player attributes whose changes in a Fight the engine reports to triggers. */
// Level changes only between Fights, so "when you Level Up" never goes off in one.
const TRACKED_PLAYER_CHANGES = new Set([
  'Health',
  'HealthMax',
  'Shield',
  'Burn',
  'Poison',
  'Rage',
  'Tempo',
  'Gold',
  'Level',
]);
const ENRAGED = 'TTriggerOnPlayerEnraged';
const ENRAGE_ENDED = 'TTriggerOnPlayerEnrageEnded';
/** Player attributes that auras set before the Fight starts. */
const PLAYER_AURA_ATTRIBUTES = new Set(['HealthMax', 'RageMax', 'EnragedDurationMax']);
const HERO_RAGE_MAX = 100;
const ENRAGED_DURATION_MS = 5000;
const TRIGGER_CAP_PER_STEP = 200;
/** The trigger that fires when a card performs each action. */
const PERFORMED_TRIGGER: Readonly<Record<string, string>> = {
  TActionCardSlow: 'TTriggerOnCardPerformedSlow',
  TActionCardHaste: 'TTriggerOnCardPerformedHaste',
  TActionCardFreeze: 'TTriggerOnCardPerformedFreeze',
  TActionCardCharge: 'TTriggerOnCardPerformedCharge',
  TActionPlayerDamage: 'TTriggerOnCardPerformedDamage',
  TActionPlayerBurnApply: 'TTriggerOnCardPerformedBurn',
  TActionPlayerPoisonApply: 'TTriggerOnCardPerformedPoison',
  TActionPlayerShieldApply: 'TTriggerOnCardPerformedShield',
  TActionPlayerHeal: 'TTriggerOnCardPerformedHeal',
  TActionPlayerRegenApply: 'TTriggerOnCardPerformedRegen',
  TActionCardDisable: PERFORMED_DESTRUCTION,
  TActionCardReload: 'TTriggerOnCardPerformedReload',
};
const CARD_PERFORMED = new Set(
  ['Slow', 'Haste', 'Freeze', 'Charge', 'Reload'].map((k) => `TTriggerOnCardPerformed${k}`),
);
const RELOAD = 'TActionCardReload';
const TRANSFORM = 'TActionCardTransform';
/** Spawn behaviors a transform may carry; the rest are reported. Only `InheritTier` and `InheritEnchantment` matter. */
const SPAWN_BEHAVIORS = new Set([
  'TSpawnBehaviorAllowDuplicates',
  'TSpawnBehaviorIgnoreHero',
  'TSpawnBehaviorIgnoreTierTable',
  'TSpawnBehaviorInheritTier',
  'TSpawnBehaviorInheritEnchantment',
  'TSpawnBehaviorInheritSize',
]);
const NO_CATALOG = 'transforming into a card the data names needs the card data (FightInput.catalog)';
/** Auras that give Items Types: those listed, or those of other Items. */
const ADD_TAGS = 'TAuraActionCardAddTagsList';
const ADD_TAGS_BY_SOURCE = 'TAuraActionCardAddTagsBySource';
/** "Use this item". */
const FORCE_USE = 'TActionCardForceUse';
/** "When an Item's attribute changes": its Flying, a Freeze, Slow or Haste landing, or an effect changing a value. */
const CARD_CHANGED = 'TTriggerOnCardAttributeChanged';
/** States the engine keeps as timers; only their landing (a Gain) is reported to triggers. */
const TIMED_STATES: Readonly<Record<string, string>> = {
  TActionCardFreeze: 'Freeze',
  TActionCardSlow: 'Slow',
  TActionCardHaste: 'Haste',
};

/**
 * Attributes whose changes the trigger can't see: a cooldown shrinks through `PercentCooldownReduction` and
 * `FlatCooldownReduction`, never `CooldownMax` itself (data: Coconut Bolas, "when this reaches 1 second Cooldown").
 */
const UNTRACKED_CHANGES = new Set(['CooldownMax']);

/** "Before an Item is used": goes off at the start of each use, before the Item's own abilities. */
const BEFORE_USED = 'TTriggerOnBeforeItemUsed';
const TRIGGERS = new Set([
  CARD_CHANGED,
  ENRAGED,
  ENRAGE_ENDED,
  BEFORE_DESTROYED,
  CARD_DISABLED,
  PERFORMED_DESTRUCTION,
  'TTriggerOnCardFired',
  'TTriggerOnItemUsed',
  BEFORE_USED,
  'TTriggerOnCardCritted',
  'TTriggerOnFightStarted',
  'TTriggerOnCardStartedFlying',
  'TTriggerOnCardStoppedFlying',
  'TTriggerOnPlayerAttributeChanged',
  'TTriggerOr',
  ...Object.values(PERFORMED_TRIGGER),
]);
const DURATIONS = new Set(['TDeterminantDuration', 'TCombatDuration']);
/** Durations that outlast a Fight, so a change with one lasts the rest of it. */
const LASTING_DURATIONS = new Set(['UntilEndOfCombat', 'UntilEndOfDay', 'UntilEndOfHour']);
/** The order abilities triggered by the same moment resolve in (docs/GAME_DATA.md, Priority). */
const IMMEDIATE = 0;
const PRIORITY_RANK: Readonly<Record<string, number>> = {
  Immediate: 0,
  Highest: 1,
  High: 2,
  Medium: 3,
  Low: 4,
  Lowest: 5,
};
const OPERATIONS = new Set(['Add', 'Subtract', 'Multiply']);
const SIZES = ['', 'Small', 'Medium', 'Large'];

type Json = Record<string, unknown>;

interface Ability {
  id: string;
  action: Json;
  prerequisites: unknown;
  /** Lower resolves first; an ability without a Priority counts as Medium. */
  rank: number;
}

/** A change an action made to a card's attributes, until `until` ms (Infinity: the rest of the Fight). */
interface Modifier {
  attribute: string;
  operation: string;
  value: number;
  until: number;
}

interface Listener {
  state: CardState;
  ability: Ability;
  trigger: Json;
  /** The ability's place on its card, for resolving in Board order. */
  index: number;
  /** The form of its Item it belongs to: once the Item has transformed, it no longer listens. */
  form: number;
}

interface CardState {
  card: FightCard;
  side: Side;
  /** Attributes at the card's tier, before auras. */
  base: Record<string, number>;
  view: CardView;
  charge: number;
  hasteUntil: number;
  slowUntil: number;
  freezeUntil: number;
  /** Flying until this time (Infinity: until something stops it); 0 when grounded. */
  flyingUntil: number;
  fired: Ability[];
  modifiers: Modifier[];
  /** Destroyed for now: no charging, uses, triggers or auras, and no targeting, until Repaired. */
  destroyed: boolean;
  /** Ammo spent and not yet Reloaded; the `Ammo` attribute is `AmmoMax` less this. */
  ammoSpent: number;
  /** Ammo the uses under way will spend once their first hit has resolved; a Reload they set off refills it. */
  ammoPending: number;
  /** How many times it has transformed: what an earlier form queued is dropped. */
  form: number;
  /** The actions of the abilities it has now: what an ability it lost (with an Enchantment) queued is dropped. */
  wired: Set<unknown>;
}

/** The Item that set a trigger off, and the Item it was about. */
interface About {
  source?: CardState;
  target?: CardState;
}

interface Aura {
  source: CardState;
  action: Json;
  prerequisites: unknown;
}

/** A stack of Burn or Poison, remembering how much each card put in so its ticks can be credited. */
interface Stack {
  total: number;
  shares: Map<string, number>;
}

interface Player {
  health: number;
  maxHealth: number;
  shield: number;
  regen: number;
  burn: Stack;
  poison: Stack;
  rage: number;
  rageMax: number;
  enragedDurationMax: number;
  enraged: boolean;
  /** When the current Enrage ends. */
  enragedUntil: number;
  /** "You take no damage" and the like: percent of each hit stopped, until when. */
  reductions: { percent: number; until: number }[];
  tempo: number;
  /** Time towards the next Tempo gain, and how much is needed. */
  tempoTimer: number;
  tempoGainCooldownMax: number;
  /** The run's counters, null where the Build didn't give them. */
  goldGained: number | null;
  gold: number | null;
  reagentsTransformed: number | null;
  weaponsBought: number | null;
}

/** mulberry32: small, fast and seedable, so a Fight replays exactly. */
function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function firstProblem(...problems: (string | null)[]): string | null {
  return problems.find((p) => p !== null) ?? null;
}

function prerequisitesProblem(prerequisites: unknown): string | null {
  return Array.isArray(prerequisites) ? firstProblem(...prerequisites.map(prerequisiteProblem)) : null;
}

/** Why the engine can't listen for a trigger yet, or null when it can. */
function triggerProblem(trigger: unknown): string | null {
  const t = (trigger ?? {}) as Json;
  const type = String(t.$type);
  if (!TRIGGERS.has(type)) return `trigger ${type} is not simulated yet`;
  if (type === 'TTriggerOr') {
    const inner = Array.isArray(t.Triggers) ? t.Triggers : [];
    return inner.length === 0 ? 'an empty or-trigger is not simulated yet' : firstProblem(...inner.map(triggerProblem));
  }
  if (type === ENRAGED || type === ENRAGE_ENDED) {
    if (t.Source != null) return 'trigger sources are not simulated yet';
    return targetProblem(t.Subject, false);
  }
  if (type === CARD_CHANGED) {
    if (t.Source != null) return 'trigger sources are not simulated yet';
    if (t.PreviousValue != null || t.CurrentValue != null) {
      return 'conditions on the value before or after a change are not simulated yet';
    }
    if (t.ChangeType !== 'Gain' && t.ChangeType !== 'Loss')
      return `change type ${String(t.ChangeType)} is not simulated yet`;
    const attribute = String(t.AttributeChanged);
    if (Object.values(TIMED_STATES).includes(attribute)) {
      if (t.ChangeType === 'Loss') return `losing ${attribute} is not simulated yet`;
    } else if (UNTRACKED_CHANGES.has(attribute) || (attribute !== 'Flying' && !isReadAttribute(attribute))) {
      return `changes to ${attribute} are not simulated yet`;
    }
    return targetProblem(t.Subject, true);
  }
  if (type === PLAYER_CHANGED) {
    if (t.Source != null) return 'trigger sources are not simulated yet';
    if (!TRACKED_PLAYER_CHANGES.has(String(t.AttributeType))) {
      return `player attribute ${String(t.AttributeType)} is not simulated yet`;
    }
    if (t.ChangeType !== 'Gain' && t.ChangeType !== 'Loss')
      return `change type ${String(t.ChangeType)} is not simulated yet`;
    return targetProblem(t.Subject, false);
  }
  if (t.Source != null && type !== BEFORE_DESTROYED && type !== CARD_DISABLED)
    return 'trigger sources are not simulated yet';
  return firstProblem(
    targetProblem(t.Subject, true),
    t.Target != null ? targetProblem(t.Target, CARD_PERFORMED.has(type) || type === PERFORMED_DESTRUCTION) : null,
    t.Source != null ? targetProblem(t.Source, true) : null,
  );
}

const CHANGE_VALUE = 'TReferenceValueAttributeChange';
const CHANGE_OUTSIDE_TRIGGER = 'the amount that changed is only known to a player-change trigger';

/** Whether a piece of ability or aura JSON reads the amount a player attribute changed by. */
function readsChange(node: unknown): boolean {
  if (Array.isArray(node)) return node.some(readsChange);
  if (node === null || typeof node !== 'object') return false;
  const json = node as Json;
  return json.$type === CHANGE_VALUE || Object.values(json).some(readsChange);
}

/**
 * Whether a piece of ability or aura JSON names a kind of card target, directly or as a positional target's origin
 * (`Origin: 'TriggerSource'` for `TTargetCardTriggerSource`).
 */
function names(node: unknown, kind: string): boolean {
  if (Array.isArray(node)) return node.some((n) => names(n, kind));
  if (node === null || typeof node !== 'object') return false;
  const json = node as Json;
  const origin = json.$type === 'TTargetCardPositional' && `TTargetCard${String(json.Origin)}` === kind;
  return json.$type === kind || origin || Object.values(json).some((n) => names(n, kind));
}

/** Every piece of JSON of a kind inside a node. */
function nodesOf(node: unknown, kind: string): Json[] {
  if (Array.isArray(node)) return node.flatMap((n) => nodesOf(n, kind));
  if (node === null || typeof node !== 'object') return [];
  const json = node as Json;
  const inner = Object.values(json).flatMap((n) => nodesOf(n, kind));
  return json.$type === kind ? [json, ...inner] : inner;
}

/**
 * Why an Item's Types can't be known in a Fight, or null. Types gained in the run aren't part of a Build yet, so an
 * Item that gains them can't count its own, an Item can't count or take another's while one on its Board gains them,
 * and no Item can count or take Types on a Board where one gives others Types (data: `gainsTypesInRun`,
 * `givesTypesInRun`).
 */
function runTypesProblem(card: FightCard, board: readonly FightCard[]): string | null {
  const body = [
    ...card.abilityIds.map((id) => card.abilities[id]),
    ...(card.auraIds ?? []).map((id) => card.auras?.[id]),
  ];
  const counts = nodesOf(body, 'TReferenceValueCardTagCount');
  const takes = nodesOf(body, ADD_TAGS_BY_SOURCE).length > 0;
  const reads = counts.length > 0 || takes;
  if (reads && (card.gainsTypesInRun || card.givesTypesInRun)) {
    return 'this Item gains Types in the run, which a Build cannot set yet, so its count of Types is unknown';
  }
  const readsOthers = takes || counts.some((count) => (count.Target as Json | null)?.$type !== 'TTargetCardSelf');
  const others = board.filter((other) => other !== card);
  if (
    (readsOthers && others.some((other) => other.gainsTypesInRun)) ||
    (reads && others.some((other) => other.givesTypesInRun))
  ) {
    return 'another Item on this Board gains Types in the run, which a Build cannot set yet, so the Types this Item reads are unknown';
  }
  return null;
}

/** Whether an Item spends Gold behind "if you have enough Gold" (Dragon Tooth). */
function spendsGoldIfEnough(card: FightCard): boolean {
  return card.abilityIds.some((id) => {
    const ability = card.abilities[id] as Json | undefined;
    const spends = nodesOf(ability?.Action, PLAYER_MODIFY).some(
      (a) => a.AttributeType === 'Gold' && a.Operation === 'Subtract',
    );
    return spends && nodesOf(ability?.Prerequisites, 'TPlayerConditionalAttribute').some((c) => c.Attribute === 'Gold');
  });
}

/** The run's counters a Fight reads from the Build, by player attribute, and the report when one is missing. */
const RUN_COUNTERS: Record<
  string,
  { field: 'goldGained' | 'gold' | 'reagentsTransformed' | 'weaponsBought'; reason: string }
> = {
  Custom_3: { field: 'goldGained', reason: '"the Gold you have gained this run" needs it (Fighter.goldGained)' },
  Gold: { field: 'gold', reason: '"the Gold you have" needs it (Fighter.gold)' },
  Custom_9: {
    field: 'reagentsTransformed',
    reason: '"the Reagents you have transformed this run" needs them (Fighter.reagentsTransformed)',
  },
  Custom_4: {
    field: 'weaponsBought',
    reason: '"the Weapons you have bought this run" needs them (Fighter.weaponsBought)',
  },
};

/** Triggers that know the Item that set them off, and the Item they were about. */
const NAMES_SOURCE = new Set([
  CARD_CHANGED,
  // "When this is used" is set off by the Item itself.
  'TTriggerOnCardFired',
  'TTriggerOnItemUsed',
  BEFORE_USED,
  'TTriggerOnCardCritted',
  ...Object.values(PERFORMED_TRIGGER),
  BEFORE_DESTROYED,
  CARD_DISABLED,
]);
const NAMES_TARGET = new Set([
  ...CARD_PERFORMED,
  PERFORMED_DESTRUCTION,
  'TTriggerOnCardStartedFlying',
  'TTriggerOnCardStoppedFlying',
  BEFORE_DESTROYED,
  CARD_DISABLED,
]);
/** "Is (or, with `IsNot`, isn't) the Item that set this off" (data: Piggles Board's "another Toy"). */
const TRIGGER_SOURCE_CONDITION = 'TCardConditionalTriggerSource';
const SOURCE_UNKNOWN = 'the Item that set this off is only known to triggers that name one';
const TARGET_UNKNOWN = 'the Item this was done to is only known to triggers that name one';

/** Whether every way a trigger can go off names the Item `named` asks for. */
function triggerNames(trigger: Json | null | undefined, named: ReadonlySet<string>): boolean {
  if (trigger?.$type === 'TTriggerOr') {
    const inner = Array.isArray(trigger.Triggers) ? (trigger.Triggers as Json[]) : [];
    return inner.length > 0 && inner.every((t) => triggerNames(t, named));
  }
  return named.has(String(trigger?.$type));
}

/** Why the engine can't run an ability yet, or null when it can. */
function abilityProblem(ability: Json, attributes: Readonly<Record<string, number>>): string | null {
  const triggerIssue = triggerProblem(ability.Trigger);
  if (triggerIssue) return triggerIssue;
  // Only a player-change trigger sets the amount; anywhere else it would silently read as 0.
  const trigger = ability.Trigger as Json | null | undefined;
  if (trigger?.$type !== PLAYER_CHANGED && readsChange([ability.Trigger, ability.Action, ability.Prerequisites])) {
    return CHANGE_OUTSIDE_TRIGGER;
  }
  // The trigger's Items, likewise, exist only for triggers that name them.
  const body = [ability.Trigger, ability.Action, ability.Prerequisites];
  const namesSource = names(body, 'TTargetCardTriggerSource') || names(body, TRIGGER_SOURCE_CONDITION);
  if (namesSource && !triggerNames(trigger, NAMES_SOURCE)) return SOURCE_UNKNOWN;
  if (names(body, 'TTargetCardTriggerTarget') && !triggerNames(trigger, NAMES_TARGET)) return TARGET_UNKNOWN;
  const action = (ability.Action ?? {}) as Json;
  const type = String(action.$type);
  if (type === AND) {
    // Its own cost is paid once, for all of them, and a part's when that part runs; each is checked as an ability of
    // its own. A part that transforms its Item, or changes an attribute outside "when used" (where the internal
    // cooldown gives each Item its own lane), would be judged by the list as a whole, so those are reported.
    const parts = listOf(action.Actions);
    if (parts.length === 0) return 'an empty list of actions is not simulated yet';
    if (parts.some((part) => part.$type === TRANSFORM)) return 'a transform among several actions is not simulated yet';
    if (trigger?.$type !== 'TTriggerOnCardFired' && parts.some((part) => part.$type === MODIFY)) {
      return 'an attribute change among several triggered actions is not simulated yet';
    }
    return firstProblem(
      costProblem(action.Cost),
      ...parts.map((part) => abilityProblem({ ...ability, Action: part }, attributes)),
    );
  }
  const cardTargeted =
    CARD_ACTIONS.has(type) ||
    type === MODIFY ||
    FLYING_ACTIONS.has(type) ||
    type === DESTROY ||
    type === RELOAD ||
    type === FORCE_USE ||
    type === TRANSFORM ||
    type === ENCHANT ||
    type === ENCHANT_RANDOM;
  if (!PLAYER_ACTIONS.has(type) && !cardTargeted && type !== REPAIR && type !== PLAYER_MODIFY) {
    return `action ${type} is not simulated yet`;
  }
  if (type === PLAYER_MODIFY) {
    const attribute = String(action.AttributeType);
    if (!PLAYER_MODIFIABLE.has(attribute)) return `changing player attribute ${attribute} is not simulated yet`;
    if (action.Operation !== 'Add' && action.Operation !== 'Subtract')
      return `change operation ${String(action.Operation)} is not simulated yet`;
    const duration = action.Duration as Json | null | undefined;
    const timed = duration?.$type === 'TCombatDuration';
    if (duration && !timed && !LASTING_DURATIONS.has(String(duration.DurationType)))
      return `duration ${String(duration.DurationType ?? duration.$type)} is not simulated yet`;
    // Only a reduction is timed in the data; a timed max Health change would need to be undone.
    if (timed && attribute !== 'PercentDamageReduction') return `a timed change to ${attribute} is not simulated yet`;
  }
  if (type === MODIFY || type === 'TActionCardFlyingStart') {
    const duration = action.Duration as Json | null | undefined;
    if (duration && !DURATIONS.has(String(duration.$type)))
      return `duration ${String(duration.$type)} is not simulated yet`;
    if (duration?.$type === 'TDeterminantDuration' && !LASTING_DURATIONS.has(String(duration.DurationType))) {
      return `duration ${String(duration.DurationType)} is not simulated yet`;
    }
  }
  if (type === MODIFY) {
    // Flying and Ammo are states: only flight actions, and uses and Reload, change them.
    if (
      !isReadAttribute(action.AttributeType) ||
      action.AttributeType === 'Flying' ||
      action.AttributeType === 'Ammo'
    ) {
      return `changing attribute ${String(action.AttributeType)} is not simulated yet`;
    }
    if (!OPERATIONS.has(String(action.Operation)))
      return `change operation ${String(action.Operation)} is not simulated yet`;
  }
  if (type === TRANSFORM) {
    const issue = transformProblem(action);
    if (issue) return issue;
  }
  if (type === ENCHANT || type === ENCHANT_RANDOM) {
    const duration = action.Duration as Json | null | undefined;
    if (duration && !(duration.$type === 'TDeterminantDuration' && duration.DurationType === 'UntilEndOfCombat')) {
      return `duration ${String(duration.DurationType ?? duration.$type)} is not simulated yet`;
    }
    const named = type === ENCHANT ? [action.Enchantment] : listOf(action.Enchantments).map((e) => e.Enchantment);
    if (named.length === 0 || named.some((name) => typeof name !== 'string')) {
      return 'an Enchant that names no Enchantment is not simulated yet';
    }
  }
  const costIssue = costProblem(action.Cost);
  if (costIssue) return costIssue;
  const own = action.Value ?? action.ReferenceValue;
  const defaultAttribute = AMOUNT_BY_ACTION[type];
  return firstProblem(
    prerequisitesProblem(ability.Prerequisites),
    targetProblem(action.Target, cardTargeted || type === REPAIR),
    own != null
      ? valueProblem(own)
      : defaultAttribute && attributes[defaultAttribute] === undefined
        ? `its amount (${defaultAttribute}) is not set at this tier`
        : null,
    valueProblem(action.TargetCount),
  );
}

const listOf = (value: unknown): Json[] => (Array.isArray(value) ? (value as Json[]) : []);

/** Why the engine can't pay an action's cost yet, or null: only Tempo costs run. */
function costProblem(value: unknown): string | null {
  const cost = value as Json | null | undefined;
  if (cost == null) return null;
  if (cost.$type !== 'TActionCostPlayerAttribute') return `cost ${String(cost.$type)} is not simulated yet`;
  if (cost.PlayerAttributeType !== 'Tempo') return `costs in ${String(cost.PlayerAttributeType)} are not simulated yet`;
  return valueProblem(cost.Value);
}

/** A transform's one spawn group and its one filter, which `transformProblem` has checked are there. */
function spawnOf(action: Json): { spawn: Json; group: Json; filter: Json } {
  const spawn = (action.SpawnContext ?? {}) as Json;
  const group = (listOf(spawn.Groups)[0] ?? {}) as Json;
  return { spawn, group, filter: (listOf(group.Filters)[0] ?? {}) as Json };
}

/**
 * Why the engine can't run a transform yet, or null. It runs a transform into one form: a copy of an Item a target
 * picks (Mirror, Grabinator) or a card the data names (Virus); a random Item from a pool, or several Items, is reported.
 */
function transformProblem(action: Json): string | null {
  const spawn = (action.SpawnContext ?? {}) as Json;
  const groups = listOf(spawn.Groups);
  const { group, filter } = spawnOf(action);
  if (spawn.$type !== 'TSpawnContextQuery' || groups.length !== 1 || listOf(group.Filters).length !== 1) {
    return 'this transform is not simulated yet';
  }
  if (filter.$type === 'TSpawnFilterQuery') return 'transforming into a random Item from a pool is not simulated yet';
  const one = (limit: unknown) =>
    limit == null || ((limit as Json).$type === 'TFixedValue' && Number((limit as Json).Value) === 1);
  if (!one(spawn.Limit) || !one(group.Limit)) return 'transforming into several Items is not simulated yet';
  if (filter.$type === 'TSpawnFilterIdList') {
    if (listOf(filter.Ids).length !== 1) return 'transforming into one of several cards is not simulated yet';
  } else if (filter.$type === 'TSpawnFilterTarget') {
    const problem = targetProblem(filter.Target, true);
    if (problem) return problem;
  } else {
    return `spawn filter ${String(filter.$type)} is not simulated yet`;
  }
  for (const behavior of [...listOf(spawn.Behaviors), ...listOf(group.Behaviors)]) {
    const kind = String(behavior.$type);
    if (!SPAWN_BEHAVIORS.has(kind)) return `spawn behavior ${kind} is not simulated yet`;
    if (kind === 'TSpawnBehaviorInheritTier' && behavior.Inherits !== true) {
      return 'a transform that resets the tier is not simulated yet';
    }
    if (kind === 'TSpawnBehaviorInheritSize' && behavior.Inherits === false) {
      return 'a transform that changes the size is not simulated yet';
    }
  }
  // A card the data names comes at the transformed Item's tier only when the data says so (Virus, Blender).
  const inheritsTier = [...listOf(spawn.Behaviors), ...listOf(group.Behaviors)].some(
    (b) => b.$type === 'TSpawnBehaviorInheritTier' && b.Inherits === true,
  );
  if (filter.$type === 'TSpawnFilterIdList' && !inheritsTier) {
    return 'a transform that resets the tier is not simulated yet';
  }
  const duration = action.Duration as Json | null | undefined;
  if (duration && !(duration.$type === 'TDeterminantDuration' && duration.DurationType === 'UntilEndOfCombat')) {
    return `a transform lasting ${String(duration.DurationType ?? duration.$type)} is not simulated yet`;
  }
  if (action.Abilities != null) return 'a transform that adds abilities is not simulated yet';
  return prerequisitesProblem(group.Prerequisites);
}

/** Why the engine can't run an aura yet, or null when it can. */
function auraProblem(aura: Json): string | null {
  if (readsChange(aura)) return CHANGE_OUTSIDE_TRIGGER;
  if (names(aura, 'TTargetCardTriggerSource') || names(aura, TRIGGER_SOURCE_CONDITION)) return SOURCE_UNKNOWN;
  if (names(aura, 'TTargetCardTriggerTarget')) return TARGET_UNKNOWN;
  const action = (aura.Action ?? {}) as Json;
  const type = String(action.$type);
  const target = action.Target as Json | null | undefined;
  if (type === 'TAuraActionCardModifyAttribute') {
    if (!isReadAttribute(action.AttributeType) || action.AttributeType === 'Flying' || action.AttributeType === 'Ammo')
      return `aura on attribute ${String(action.AttributeType)} is not simulated yet`;
    if (!OPERATIONS.has(String(action.Operation)))
      return `aura operation ${String(action.Operation)} is not simulated yet`;
    if (target?.$type === 'TTargetCardRandom') return 'random aura targets are not simulated yet';
  } else if (type === ADD_TAGS) {
    if (!Array.isArray(action.Tags)) return 'an aura giving no list of Types is not simulated yet';
    if (target?.$type === 'TTargetCardRandom') return 'random aura targets are not simulated yet';
  } else if (type === ADD_TAGS_BY_SOURCE) {
    if (target?.$type === 'TTargetCardRandom') return 'random aura targets are not simulated yet';
    // The stash holds no cards in a Fight, so the Types it would give are unknown (Hunter's Pack, Beast of Burden).
    if (String((action.Source as Json | null)?.TargetSection ?? '').includes('Stash')) {
      return "taking the Types of your stash is not simulated yet: a Fight doesn't hold the stash";
    }
    const problem = targetProblem(action.Source, true);
    if (problem) return problem;
  } else if (type === 'TAuraActionPlayerModifyAttribute') {
    if (!PLAYER_AURA_ATTRIBUTES.has(String(action.AttributeType)))
      return `player aura on ${String(action.AttributeType)} is not simulated yet`;
    if (!OPERATIONS.has(String(action.Operation)) && action.Operation !== 'AdditiveMultiply')
      return `aura operation ${String(action.Operation)} is not simulated yet`;
    // What it holds on can change in the Fight (Dragonmelon: "Chilled: you have +20% Max Health").
    if (aura.Prerequisites != null && (!Array.isArray(aura.Prerequisites) || aura.Prerequisites.length > 0))
      return 'a player aura with prerequisites is not simulated yet: player auras are settled once, before the Fight';
  } else {
    return `aura action ${type} is not simulated yet`;
  }
  return firstProblem(
    prerequisitesProblem(aura.Prerequisites),
    targetProblem(target, type !== 'TAuraActionPlayerModifyAttribute'),
    valueProblem(action.Value),
  );
}

function emptyStack(): Stack {
  return { total: 0, shares: new Map() };
}

function addToStack(stack: Stack, amount: number, source: string): void {
  stack.total += amount;
  stack.shares.set(source, (stack.shares.get(source) ?? 0) + amount);
}

/** Credits a tick of `amount` to the cards in the stack, in proportion to what each put in. */
function credit(stack: Stack, amount: number, add: (source: string, share: number) => void): void {
  const sum = [...stack.shares.values()].reduce((a, b) => a + b, 0);
  if (sum <= 0) return;
  for (const [source, share] of stack.shares) add(source, (amount * share) / sum);
}

function scaleStack(stack: Stack, newTotal: number): void {
  const ratio = stack.total > 0 ? newTotal / stack.total : 0;
  for (const [source, share] of stack.shares) stack.shares.set(source, share * ratio);
  stack.total = newTotal;
}

function sameAttributes(a: Record<string, number>, b: Record<string, number>): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const key of keys) if (a[key] !== b[key]) return false;
  return true;
}

/** An Item's cooldown after its reductions: flat first, then percent (assumed), never below 1 s; 0 for none. */
function cooldownOf(attributes: Readonly<Record<string, number>>): number {
  const max = attributes.CooldownMax ?? 0;
  if (max <= 0) return 0;
  const flat = max - (attributes.FlatCooldownReduction ?? 0);
  return Math.max(COOLDOWN_FLOOR_MS, flat * (1 - (attributes.PercentCooldownReduction ?? 0) / 100));
}

/** Only Items with a cooldown can crit (bazaardb). */
const canCritNow = (attributes: Readonly<Record<string, number>>) => cooldownOf(attributes) > 0;

export function simulateFight(input: FightInput): FightResult {
  const { constants } = input;
  const maxMs = input.maxMs ?? 90000;
  const combatType = input.combatType ?? 'PVE';
  const rng = random(input.seed);
  const other = (side: Side): Side => (side === 'player' ? 'enemy' : 'player');
  const players: Record<Side, Player> = {
    player: newPlayer(input.player),
    enemy: newPlayer(input.enemy),
  };
  const runs: Record<Side, RunView> = {
    player: { hero: input.player.hero ?? null, day: input.player.day ?? null },
    enemy: { hero: input.enemy.hero ?? null, day: input.enemy.day ?? null },
  };
  /**
   * What an Item reads of the run that the Build didn't give: the hero, the day, the Gold gained, or the heroes of the
   * Items on its `board` that it compares with its player's.
   */
  const runStateProblems = (card: FightCard, side: Side, board: readonly FightCard[]): string[] => {
    const body = [
      ...card.abilityIds.map((id) => card.abilities[id]),
      ...(card.auraIds ?? []).map((id) => card.auras?.[id]),
    ];
    const problems: string[] = [];
    if (nodesOf(body, 'TCardConditionalPlayerHero').length > 0) {
      if (runs[side].hero == null)
        problems.push('an Item from your Hero or another needs the player’s hero (Fighter.hero)');
      else if (board.some((other) => other.heroes == null)) {
        problems.push(
          'an Item from your Hero or another needs the heroes of every Item on its Board (FightCard.heroes)',
        );
      }
    }
    const days = nodesOf(body, 'TPrerequisiteRun').filter(
      (p) => (p.Conditions as Json | null)?.$type === 'TRunConditionalCurrentDay',
    );
    if (days.length > 0 && runs[side].day == null)
      problems.push('"for each day of the run" needs the day (Fighter.day)');
    const sidesOf = (target: unknown): Side[] => {
      const mode = (target as Json | null)?.TargetMode;
      if (mode === 'Opponent') return [other(side)];
      return mode === 'Both' ? [side, other(side)] : [side];
    };
    for (const [attribute, { field, reason }] of Object.entries(RUN_COUNTERS)) {
      const readers = nodesOf(body, 'TReferenceValuePlayerAttribute')
        .filter((v) => v.AttributeType === attribute)
        .flatMap((v) => sidesOf(v.Target));
      // A player condition tests the player its target picks; elsewhere it could be either.
      const testing = (node: unknown) =>
        nodesOf(node, 'TPlayerConditionalAttribute').filter((c) => c.Attribute === attribute).length;
      const targets = nodesOf(body, 'TTargetPlayerRelative').filter((target) => testing(target.Conditions) > 0);
      for (const target of targets) readers.push(...sidesOf(target));
      if (testing(body) > targets.reduce((n, target) => n + testing(target.Conditions), 0)) {
        readers.push(side, other(side));
      }
      if (readers.some((reader) => players[reader][field] == null)) problems.push(reason);
    }
    // Each checks "if you have enough" when the Fight starts, before any pays, so with Gold for only some the engine
    // can't tell which pay.
    if (spendsGoldIfEnough(card) && board.some((o) => o.key !== card.key && spendsGoldIfEnough(o))) {
      problems.push(
        'more than one Item on this Board spends Gold “if you have enough”: which of them pay when there isn’t enough for all is not simulated yet',
      );
    }
    return problems;
  };
  const dealt: Record<Side, Dealt> = { player: emptyDealt(), enemy: emptyDealt() };
  const byCard: Record<string, CardStats> = {};
  const unsupported: Unsupported[] = [];
  const events: FightEvent[] = [];
  const cards: CardState[] = [];
  /** True while the Boards are set up, before every Item is in `cards`. */
  let settingUp = true;
  const cardAuras: Aura[] = [];
  const listeners: Listener[] = [];
  const playerAuras: Aura[] = [];
  /** Each Item's card before its Enchantment joined it, so a copy takes the Enchantment once. */
  const plainOf = new WeakMap<FightCard, FightCard>();

  /** The cards on a side's Board: as the Build gave them while the Board is set up, then as they are now. */
  const boardOf = (side: Side): readonly FightCard[] =>
    settingUp ? input[side].cards : cards.filter((s) => s.side === side).map((s) => s.card);

  /** What an Item in one of its forms shows conditions and targets. */
  const viewOf = (card: FightCard, side: Side): CardView => ({
    key: card.key,
    side,
    socket: card.socket,
    width: card.width,
    size: card.size ?? SIZES[card.width] ?? 'Small',
    tier: card.tier ?? 'Bronze',
    tags: card.tags ?? [],
    hiddenTags: card.hiddenTags ?? [],
    templateId: card.templateId ?? card.key,
    enchantment: card.enchantment ?? null,
    enchantable: card.enchantments ? Object.keys(card.enchantments) : null,
    heroes: card.heroes,
    canCrit:
      canCritNow(card.attributes) &&
      card.abilityIds.some((id) => crittable((card.abilities[id] as Json | undefined)?.Action)),
    attributes: { ...card.attributes },
  });

  /**
   * Wires an Item's form to it: its abilities and auras, reporting what can't run. Player auras (max Health) are
   * settled before the Fight, so a form that arrives in it can't bring one, and that is reported.
   */
  const wire = (state: CardState, midFight: boolean) => {
    const card = state.card;
    // An Item that transforms again into a form it had is reported once.
    const report = (entry: Unsupported) => {
      const known = unsupported.some(
        (u) => u.cardKey === entry.cardKey && u.ability === entry.ability && u.reason === entry.reason,
      );
      if (!known) unsupported.push(entry);
    };
    const fired: Ability[] = [];
    card.abilityIds.forEach((id, index) => {
      const ability = card.abilities[id] as Json | undefined;
      let reason = ability
        ? abilityProblem(ability, card.attributes)
        : `ability ${id} is listed for this tier but missing from the card`;
      const action = (ability?.Action ?? {}) as Json;
      if (!reason && action.$type === TRANSFORM && spawnOf(action).filter.$type === 'TSpawnFilterIdList') {
        if (!input.catalog) reason = NO_CATALOG;
      }
      if (reason || !ability) {
        report({ cardKey: card.key, ability: id, reason: reason ?? '' });
        return;
      }
      const rank = PRIORITY_RANK[String(ability.Priority)] ?? (PRIORITY_RANK.Medium as number);
      const entry = { id, action, prerequisites: ability.Prerequisites, rank };
      const trigger = ability.Trigger as Json;
      if (trigger.$type === 'TTriggerOnCardFired') fired.push(entry);
      else listeners.push({ state, ability: entry, trigger, index, form: state.form });
    });
    state.fired = fired.sort((a, b) => a.rank - b.rank);
    state.wired = new Set([
      ...fired.map((a) => a.action),
      ...listeners.filter((l) => l.state === state).map((l) => l.ability.action),
    ]);
    for (const reason of runStateProblems(card, state.side, boardOf(state.side))) {
      report({ cardKey: card.key, ability: 'run', reason });
    }
    for (const id of card.auraIds ?? []) {
      const aura = card.auras?.[id] as Json | undefined;
      if (!aura) continue;
      const player = String((aura.Action as Json | undefined)?.$type) === 'TAuraActionPlayerModifyAttribute';
      const reason =
        auraProblem(aura) ??
        (player && midFight
          ? 'a player aura from an Item that transformed or was Enchanted in the Fight is not simulated yet'
          : null);
      if (reason) {
        report({ cardKey: card.key, ability: `aura ${id}`, reason });
        continue;
      }
      (player ? playerAuras : cardAuras).push({
        source: state,
        action: aura.Action as Json,
        prerequisites: aura.Prerequisites,
      });
    }
  };

  for (const side of ['player', 'enemy'] as const) {
    for (const plain of [...input[side].cards].sort((a, b) => a.socket - b.socket)) {
      const typesProblem = runTypesProblem(plain, input[side].cards);
      if (typesProblem) unsupported.push({ cardKey: plain.key, ability: 'types', reason: typesProblem });
      const { card, problem } = enchanted(plain);
      plainOf.set(card, plain);
      if (problem) unsupported.push({ cardKey: card.key, ability: 'enchantment', reason: problem });
      const state: CardState = {
        card,
        side,
        base: { ...card.attributes },
        view: viewOf(card, side),
        charge: 0,
        hasteUntil: 0,
        slowUntil: 0,
        freezeUntil: 0,
        flyingUntil: 0,
        fired: [],
        modifiers: [],
        destroyed: false,
        ammoSpent: 0,
        ammoPending: 0,
        form: 0,
        wired: new Set(),
      };
      wire(state, false);
      cards.push(state);
      byCard[card.key] = {
        side,
        uses: 0,
        crits: 0,
        damage: 0,
        burn: 0,
        poison: 0,
        shield: 0,
        heal: 0,
        regen: 0,
        lifesteal: 0,
      };
    }
  }
  settingUp = false;
  // Listeners are checked in Board order, the player's Items before the enemy's, each Item's abilities in the order
  // the card lists them; what they set off then runs by Priority (`triggered`).
  const SIDE_ORDER: Record<Side, number> = { player: 0, enemy: 1 };
  const inOrder = (a: Listener, b: Listener) =>
    SIDE_ORDER[a.state.side] - SIDE_ORDER[b.state.side] ||
    a.state.view.socket - b.state.view.socket ||
    a.index - b.index;
  listeners.sort(inOrder);
  const stateOf = new Map(cards.map((state) => [state.view, state]));
  const views = cards.map((state) => state.view);

  /** An Item's attribute as the engine reads it, an unset one at its default (Multicast 1). */
  const attributeValue = (state: CardState, attribute: string): number =>
    state.view.attributes[attribute] ?? ATTRIBUTE_DEFAULTS[attribute] ?? 0;

  /** What an ability sees; `present` are Destroyed Items it still sees, as they were on the Board when it began. */
  const scopeOf = (
    source: CardState,
    change?: number,
    withDestroyed = false,
    about?: About,
    present: readonly CardState[] = [],
  ): Scope => ({
    triggerSource: about?.source?.view,
    triggerTarget: about?.target?.view,
    cards: withDestroyed
      ? views
      : views.filter((v) => {
          const state = stateOf.get(v) as CardState;
          return !state.destroyed || present.includes(state);
        }),
    source: source.view,
    players: { player: playerView(players.player), enemy: playerView(players.enemy) },
    runs,
    random: rng,
    change,
  });

  let unsettledReported = false;
  /** The Fight's clock, for state that attributes show, such as Flying. */
  let now = 0;

  /** A card's attributes at its tier with the changes actions made to it: adds first, then multiplies. */
  const withModifiers = (state: CardState): Record<string, number> => {
    const next = { ...state.base };
    for (const m of state.modifiers) {
      if (m.operation !== 'Multiply') {
        const start = next[m.attribute] ?? ATTRIBUTE_DEFAULTS[m.attribute] ?? 0;
        next[m.attribute] = start + (m.operation === 'Subtract' ? -m.value : m.value);
      }
    }
    for (const m of state.modifiers) {
      if (m.operation === 'Multiply')
        next[m.attribute] = (next[m.attribute] ?? ATTRIBUTE_DEFAULTS[m.attribute] ?? 0) * m.value;
    }
    if (state.flyingUntil > now) next.Flying = 1;
    return next;
  };

  /** Recomputes every card's attributes from its tier's and the auras that hold now: adds, then multiplies. */
  /**
   * A lower AmmoMax cuts Ammo but leaves no debt for a later Reload to pay off (assumed). Judged once the auras have
   * settled: a pass on the way there may see a lower AmmoMax, since Types are built up again on each update.
   */
  const settleAmmo = () => {
    for (const state of cards) {
      const ammoMax = state.view.attributes.AmmoMax ?? 0;
      if (!state.destroyed && ammoMax > 0) state.ammoSpent = Math.min(state.ammoSpent, ammoMax);
    }
  };

  const applyAuras = () => {
    // Types given by auras are built up again from each Item's own, so a Type whose giver is gone isn't kept alive
    // by two Items that take each other's (Cauldron and Cargo Shorts).
    for (const state of cards) if (!state.destroyed) state.view.tags = state.card.tags ?? [];
    for (let pass = 0; pass < AURA_PASSES; pass++) {
      const adds = new Map<CardState, Record<string, number>>();
      const multiplies = new Map<CardState, Record<string, number>>();
      const tagged = new Map<CardState, Set<string>>();
      for (const aura of cardAuras) {
        if (aura.source.destroyed) continue;
        const scope = scopeOf(aura.source);
        if (!prerequisitesHold(aura.prerequisites, scope)) continue;
        const type = String(aura.action.$type);
        if (type === ADD_TAGS || type === ADD_TAGS_BY_SOURCE) {
          // The Types given follow the Board, Types other auras gave included, until they settle (assumed).
          const given =
            type === ADD_TAGS
              ? (aura.action.Tags as unknown[]).map(String)
              : pickCards(aura.action.Source, scope, Number.POSITIVE_INFINITY).flatMap((v) => v.tags);
          for (const view of pickCards(aura.action.Target, scope, Number.POSITIVE_INFINITY)) {
            const target = stateOf.get(view) as CardState;
            const set = tagged.get(target) ?? new Set<string>();
            for (const tag of given) set.add(tag);
            tagged.set(target, set);
          }
          continue;
        }
        const each = readsEach(aura.action.Value);
        const shared = each ? 0 : (resolveValue(aura.action.Value, scope) ?? 0);
        const attribute = String(aura.action.AttributeType);
        for (const view of pickCards(aura.action.Target, scope, Number.POSITIVE_INFINITY)) {
          const target = stateOf.get(view) as CardState;
          const value = each ? (resolveValue(aura.action.Value, { ...scope, changing: view }) ?? 0) : shared;
          if (aura.action.Operation === 'Multiply') {
            const m = multiplies.get(target) ?? {};
            m[attribute] = (m[attribute] ?? 1) * value;
            multiplies.set(target, m);
          } else {
            const a = adds.get(target) ?? {};
            a[attribute] = (a[attribute] ?? 0) + (aura.action.Operation === 'Subtract' ? -value : value);
            adds.set(target, a);
          }
        }
      }
      let changed = false;
      for (const state of cards) {
        // A Destroyed Item keeps the attributes it had, so "when this is destroyed" reads them (assumed).
        if (state.destroyed) continue;
        const next = withModifiers(state);
        for (const [attribute, value] of Object.entries(adds.get(state) ?? {})) {
          next[attribute] = (next[attribute] ?? ATTRIBUTE_DEFAULTS[attribute] ?? 0) + value;
        }
        for (const [attribute, value] of Object.entries(multiplies.get(state) ?? {})) {
          next[attribute] = (next[attribute] ?? ATTRIBUTE_DEFAULTS[attribute] ?? 0) * value;
        }
        const ammoMax = next.AmmoMax ?? 0;
        if (ammoMax > 0) next.Ammo = Math.min(ammoMax, Math.max(0, ammoMax - state.ammoSpent));
        if (!sameAttributes(next, state.view.attributes)) {
          state.view.attributes = next;
          changed = true;
        }
        const tags = [...new Set([...(state.card.tags ?? []), ...(tagged.get(state) ?? [])])];
        if ([...tags].sort().join('|') !== [...state.view.tags].sort().join('|')) {
          state.view.tags = tags;
          changed = true;
        }
      }
      if (!changed) {
        settleAmmo();
        return;
      }
    }
    settleAmmo();
    if (!unsettledReported && cardAuras.length > 0) {
      unsettledReported = true;
      const first = cardAuras[0] as Aura;
      unsupported.push({
        cardKey: first.source.card.key,
        ability: 'auras',
        reason: `the auras on these Boards did not settle after ${AURA_PASSES} passes, so some values may be off`,
      });
    }
  };

  applyAuras();
  // Max Health, Rage needed and Enrage length from player auras are settled once, before the Fight starts: adds
  // first, then the percents added together ("+80% Max Health", `AdditiveMultiply`), then multiplies (assumed).
  const adds: Record<Side, Record<string, number>> = { player: {}, enemy: {} };
  const percents: Record<Side, Record<string, number>> = { player: {}, enemy: {} };
  const multiplies: Record<Side, Record<string, number>> = { player: {}, enemy: {} };
  // A player aura with prerequisites is reported, never wired, so every one here holds.
  for (const aura of playerAuras) {
    const scope = scopeOf(aura.source);
    const value = resolveValue(aura.action.Value, scope) ?? 0;
    const attribute = String(aura.action.AttributeType);
    for (const side of pickPlayers(aura.action.Target, scope, 'Self')) {
      if (aura.action.Operation === 'Multiply') {
        multiplies[side][attribute] = (multiplies[side][attribute] ?? 1) * value;
      } else if (aura.action.Operation === 'AdditiveMultiply') {
        // Belt: "+80% Max Health" is 0.8 (data), and two of them make +160%.
        percents[side][attribute] = (percents[side][attribute] ?? 0) + value;
      } else {
        const signed = aura.action.Operation === 'Subtract' ? -value : value;
        adds[side][attribute] = (adds[side][attribute] ?? 0) + signed;
      }
    }
  }
  for (const side of ['player', 'enemy'] as const) {
    const p = players[side];
    const settled = (attribute: string, start: number) =>
      (start + (adds[side][attribute] ?? 0)) *
      (1 + (percents[side][attribute] ?? 0)) *
      (multiplies[side][attribute] ?? 1);
    const next = settled('HealthMax', p.maxHealth);
    p.health += next - p.maxHealth;
    p.maxHealth = next;
    p.rageMax = settled('RageMax', p.rageMax);
    p.enragedDurationMax = Math.max(0, settled('EnragedDurationMax', p.enragedDurationMax));
  }

  const snapshots: Snapshot[] = [];
  const snapshot = (t: number) => {
    snapshots.push({
      t,
      player: view(players.player),
      enemy: view(players.enemy),
      dealt: { player: { ...dealt.player }, enemy: { ...dealt.enemy } },
    });
  };

  /**
   * Damage that Shield can absorb, each point of Shield taking `perShield` of it; Health may go below 0 until the end
   * of the step.
   */
  const hit = (side: Side, amount: number, blockable: boolean, t: number, perShield = 1, by?: CardState): number => {
    const target = players[side];
    // A reduction stops its share of every hit, before Shield (assumed for Burn, Poison and the sandstorm).
    const reduction = target.reductions.reduce((sum, r) => (r.until > t ? sum + r.percent : sum), 0);
    const landed = amount * (1 - Math.min(100, Math.max(0, reduction)) / 100);
    let rest = landed;
    if (blockable) {
      const absorbed = Math.min(target.shield * perShield, rest);
      target.shield -= absorbed / perShield;
      rest -= absorbed;
      playerChanged(side, 'Shield', 'Loss', absorbed / perShield, t, by);
    }
    target.health -= rest;
    playerChanged(side, 'Health', 'Loss', rest, t, by);
    return landed;
  };

  const amountOf = (source: CardState, action: Json, scope: Scope): number => {
    const own = action.Value ?? action.ReferenceValue;
    if (own != null) return resolveValue(own, scope) ?? 0;
    const attribute = AMOUNT_BY_ACTION[String(action.$type)];
    return attribute ? (source.view.attributes[attribute] ?? 0) : 0;
  };

  const countOf = (source: CardState, action: Json, scope: Scope): number => {
    if (action.TargetCount != null) return resolveValue(action.TargetCount, scope) ?? 1;
    const attribute = TARGETS_BY_ACTION[String(action.$type)];
    return attribute ? (source.view.attributes[attribute] ?? 1) : 1;
  };

  /**
   * The cards an action picks. "All Items to the left/right" with a count of its own (`TargetCount` or a `*Targets`
   * attribute) takes only the nearest that many (data: Tractor Beam, "Destroy the next item to the right").
   */
  const targetsOf = (
    source: CardState,
    action: Json,
    scope: Scope,
    eligible?: (card: CardView) => boolean,
  ): CardView[] => {
    const count = countOf(source, action, scope);
    const target = (action.Target ?? {}) as Json;
    const mode = String(target.TargetMode);
    const attribute = TARGETS_BY_ACTION[String(action.$type)];
    const counted = action.TargetCount != null || (attribute !== undefined && attribute in source.view.attributes);
    if (target.$type !== 'TTargetCardPositional' || !counted || (mode !== 'AllLeftCards' && mode !== 'AllRightCards'))
      return pickCards(action.Target, scope, count, eligible);
    // The nearest that many first; one the action can't affect is still the one it reaches (assumed).
    const from = originOf(action.Target, scope) ?? source.view;
    const distance = (v: CardView) => Math.abs(v.socket - from.socket);
    return pickCards(action.Target, scope, count)
      .sort((a, b) => distance(a) - distance(b))
      .slice(0, Math.max(0, Math.floor(count)))
      .filter((v) => eligible === undefined || eligible(v));
  };

  const apply = (
    source: CardState,
    action: Json,
    prerequisites: unknown,
    crit: boolean,
    t: number,
    change?: number,
    about?: About,
  ) => {
    const scope = scopeOf(source, change, false, about);
    if (!prerequisitesHold(prerequisites, scope)) return;
    // "{TempoCost}: do this": the effect happens only if its player can pay, and paying is spending (assumed).
    const cost = action.Cost as Json | null | undefined;
    if (cost != null) {
      const price = Math.max(0, resolveValue(cost.Value, scope) ?? 0);
      const payer = players[source.side];
      if (payer.tempo < price) return;
      if (price > 0) {
        payer.tempo -= price;
        // Values that read Tempo follow it within the use (data: Ticket Terra, Guzheng).
        applyAuras();
        events.push({
          t,
          kind: 'tempo',
          by: source.side,
          cardKey: source.card.key,
          target: source.side,
          amount: -price,
        });
        playerChanged(source.side, 'Tempo', 'Loss', price, t, source);
      }
    }
    const type = String(action.$type);
    if (type === AND) {
      // Each in turn, as if it were the ability, its prerequisites checked; a part with a cost of its own pays it when
      // it runs, or is skipped (data: Amp). The rest still happen when an earlier one Destroys its Item (data: Sunlight
      // Vault Destroys itself first).
      for (const part of listOf(action.Actions)) apply(source, part, null, crit, t, change, about);
      return;
    }
    // An effect never goes below 0; an attribute change may (a negative cooldown reduction lengthens a cooldown).
    const raw = amountOf(source, action, scope);
    const base = type === MODIFY ? raw : Math.max(0, raw);
    // Crit Damage adds its points to a crit's multiplier, and only for Damage (owner).
    const critPercent =
      constants.critPercentMultiplier + (type === 'TActionPlayerDamage' ? (source.view.attributes.DamageCrit ?? 0) : 0);
    const amount = crit && CRITTABLE.has(type) ? (base * critPercent) / 100 : base;
    const stats = byCard[source.card.key] as CardStats;
    const cardKey = source.card.key;
    if (FLYING_ACTIONS.has(type)) {
      const duration = action.Duration as Json | null | undefined;
      const until =
        duration?.$type === 'TCombatDuration' ? t + Number(duration.DurationInMs ?? 0) : Number.POSITIVE_INFINITY;
      // Starting a flight never targets an Item already Flying (bazaardb).
      const grounded =
        type === 'TActionCardFlyingStart'
          ? (v: CardView) => !((stateOf.get(v) as CardState).flyingUntil > t)
          : undefined;
      for (const view of targetsOf(source, action, scope, grounded)) {
        const target = stateOf.get(view) as CardState;
        const airborne = target.flyingUntil > t;
        const takeOff = type === 'TActionCardFlyingStart' || (type === 'TActionCardFlyingToggle' && !airborne);
        if (takeOff) {
          target.flyingUntil = Math.max(target.flyingUntil, until);
          if (!airborne) startedFlying(target, source, t);
        } else if (airborne) {
          stoppedFlying(target, source.side, t);
        }
      }
      return;
    }
    if (type === MODIFY) {
      const duration = action.Duration as Json | null | undefined;
      const until =
        duration?.$type === 'TCombatDuration' ? t + Number(duration.DurationInMs ?? 0) : Number.POSITIVE_INFINITY;
      const attribute = String(action.AttributeType);
      const before = new Map<CardState, number>();
      const each = readsEach(action.Value);
      for (const view of targetsOf(source, action, scope)) {
        const target = stateOf.get(view) as CardState;
        // "Equal to their Crit Chance": read from each Item as the change reaches it (data: Eagle Sigil).
        const value = each ? amountOf(source, action, { ...scope, changing: view }) : amount;
        if (!before.has(target)) before.set(target, attributeValue(target, attribute));
        target.modifiers.push({ attribute, operation: String(action.Operation), value, until });
        events.push({ t, kind: 'modify', by: source.side, cardKey, target: target.card.key, amount: value });
      }
      applyAuras();
      for (const [target, was] of before) {
        cardChanged(target, attribute, attributeValue(target, attribute) - was, t, source);
      }
      return;
    }
    if (type === DESTROY) {
      // Only Items not Destroyed and not immune can be Destroyed (data: Radiant's `DestroyImmunity`).
      const breakable = (v: CardView) => (v.attributes.DestroyImmunity ?? 0) <= 0;
      for (const view of targetsOf(source, action, scope, breakable)) {
        destroy(stateOf.get(view) as CardState, source, t);
      }
      return;
    }
    if (type === REPAIR) {
      const repairScope = scopeOf(source, change, true, about);
      const broken = (v: CardView) => (stateOf.get(v) as CardState).destroyed;
      for (const view of targetsOf(source, action, repairScope, broken)) {
        const target = stateOf.get(view) as CardState;
        target.destroyed = false;
        target.charge = 0;
        events.push({ t, kind: 'repair', by: source.side, cardKey, target: target.card.key, amount: 1 });
        applyAuras();
      }
      return;
    }
    if (type === RELOAD) {
      // Only Items with Ammo can be Reloaded (assumed; most Reloads in the data also ask for `AmmoMax` above 0).
      const loaded = (v: CardView) => (v.attributes.AmmoMax ?? 0) > 0;
      for (const view of targetsOf(source, action, scope, loaded)) {
        const target = stateOf.get(view) as CardState;
        const before = target.view.attributes.Ammo ?? 0;
        // Ammo a use under way is about to spend counts as spent, so a Reload that use sets off refills it (data:
        // Infinite Potion's "Reload this" on its own Regen).
        const restored = Math.max(0, Math.min(amount, target.ammoSpent + target.ammoPending));
        target.ammoSpent -= restored;
        applyAuras();
        const gained = (target.view.attributes.Ammo ?? 0) - before;
        events.push({ t, kind: 'reload', by: source.side, cardKey, target: target.card.key, amount: restored });
        // "When you Reload" goes off even for an Item already full, as "when you Slow" does for an immune one (assumed).
        together(t, () => {
          cardChanged(target, 'Ammo', gained, t, source);
          emit(PERFORMED_TRIGGER[type] as string, source, t, { card: target });
        });
      }
      return;
    }
    if (type === FORCE_USE) {
      // A use as if its cooldown had finished, once per Multicast, which leaves its cooldown as it was; never of a
      // Frozen Item (bazaardb), nor of one with no cooldown or out of Ammo, and a random pick is drawn only among the
      // rest (assumed).
      const usable = (v: CardView) => {
        const target = stateOf.get(v) as CardState;
        const ammo = (v.attributes.Ammo ?? 0) - target.ammoPending;
        return (
          cooldownOf(v.attributes) > 0 && target.freezeUntil <= t && ((v.attributes.AmmoMax ?? 0) <= 0 || ammo > 0)
        );
      };
      for (const view of targetsOf(source, action, scope, usable)) {
        const target = stateOf.get(view) as CardState;
        // An earlier use in this same action may have Destroyed, Frozen or emptied it.
        if (target.destroyed || !usable(target.view)) continue;
        // Items that use each other would never stop, so each use counts towards the per-moment limit.
        if (!countTrigger(target, t)) return;
        fire(target, t, true);
      }
      return;
    }
    if (type === ENCHANT || type === ENCHANT_RANDOM) {
      const choices =
        type === ENCHANT
          ? [{ name: String(action.Enchantment), weight: 1 }]
          : listOf(action.Enchantments)
              .map((e) => ({ name: String(e.Enchantment), weight: Number(e.Weight ?? 0) }))
              .filter((choice) => choice.weight > 0);
      // Only an Item that can take one of them, and one not Enchanted already where the action says so.
      const open = (v: CardView) =>
        (v.enchantable == null || choices.some((choice) => v.enchantable?.includes(choice.name))) &&
        !(action.PreventOverride === true && v.enchantment !== null);
      for (const view of targetsOf(source, action, scope, open)) {
        const target = stateOf.get(view) as CardState;
        if (target.destroyed) continue;
        if (view.enchantable == null) {
          if (!unsupported.some((u) => u.cardKey === view.key && u.reason === NO_ENCHANTMENTS)) {
            unsupported.push({ cardKey: view.key, ability: 'enchantment', reason: NO_ENCHANTMENTS });
          }
          continue;
        }
        const fits = choices.filter((choice) => view.enchantable?.includes(choice.name));
        let roll = rng() * fits.reduce((sum, choice) => sum + choice.weight, 0);
        let picked = fits[fits.length - 1];
        for (const choice of fits) {
          if (roll < choice.weight) {
            picked = choice;
            break;
          }
          roll -= choice.weight;
        }
        if (picked) enchantItem(target, picked.name, source, t);
      }
      return;
    }
    if (type === TRANSFORM) {
      const { spawn, group, filter } = spawnOf(action);
      if (!prerequisitesHold(group.Prerequisites, scope)) return;
      const behaviors = [...listOf(spawn.Behaviors), ...listOf(group.Behaviors)];
      const keepsEnchantment = !behaviors.some(
        (b) => b.$type === 'TSpawnBehaviorInheritEnchantment' && b.Inherits === false,
      );
      // A Legendary Item can't be transformed (bazaardb).
      const transformable = (v: CardView) => v.tier !== 'Legendary';
      for (const view of targetsOf(source, action, scope, transformable)) {
        const target = stateOf.get(view) as CardState;
        if (target.destroyed) continue;
        let into: FightCard | undefined;
        if (filter.$type === 'TSpawnFilterIdList') {
          const id = String(listOf(filter.Ids)[0]);
          const found = input.catalog?.(id, target.view.tier);
          if (!found) {
            const reason = `the card ${id} a transform names is not in the card data`;
            if (!unsupported.some((u) => u.reason === reason)) {
              unsupported.push({ cardKey, ability: 'transform', reason });
            }
            continue;
          }
          into = { ...found, enchantment: keepsEnchantment ? target.view.enchantment : null };
        } else {
          // A copy of the Item as it is then, its tier and Enchantment, as a transformed one now is (the user's
          // ruling); the Item a trigger names counts even once it is Destroyed (data: Grabinator).
          const named = (filter.Target as Json | undefined)?.$type;
          const copyScope =
            named === 'TTargetCardTriggerTarget' || named === 'TTargetCardTriggerSource'
              ? scopeOf(source, change, true, about)
              : scope;
          const copied = pickCards(filter.Target, copyScope, 1)[0];
          if (!copied) continue;
          const state = stateOf.get(copied) as CardState;
          into = { ...(plainOf.get(state.card) ?? state.card), enchantment: copied.enchantment };
        }
        transformInto(target, into, source, t);
      }
      return;
    }
    if (CARD_ACTIONS.has(type)) {
      const kind: EventKind =
        type === 'TActionCardHaste'
          ? 'haste'
          : type === 'TActionCardSlow'
            ? 'slow'
            : type === 'TActionCardFreeze'
              ? 'freeze'
              : 'charge';
      // Haste and Slow only target Items with a cooldown; Freeze and Charge any (bazaardb).
      const timed =
        type === 'TActionCardHaste' || type === 'TActionCardSlow'
          ? (v: CardView) => cooldownOf(v.attributes) > 0
          : undefined;
      const picked = targetsOf(source, action, scope, timed);
      for (const view of picked) {
        const target = stateOf.get(view) as CardState;
        // A Flying Item takes Freeze and Slow for half as long (researched), judged when they land (assumed), and
        // `PercentFreezeReduction` and `PercentSlowReduction` shorten them further (data: Radiant has 100 of each).
        const reduction =
          type === 'TActionCardFreeze'
            ? (target.view.attributes.PercentFreezeReduction ?? 0)
            : type === 'TActionCardSlow'
              ? (target.view.attributes.PercentSlowReduction ?? 0)
              : 0;
        const flying = target.flyingUntil > t && (type === 'TActionCardFreeze' || type === 'TActionCardSlow');
        const lasting = Math.max(0, amount * (1 - Math.min(100, reduction) / 100)) * (flying ? 0.5 : 1);
        events.push({ t, kind, by: source.side, cardKey, target: target.card.key, amount: lasting });
        // A new Haste or Slow adds to the time left (bazaardb); a new Freeze keeps the later end (assumed).
        if (type === 'TActionCardHaste') target.hasteUntil = Math.max(target.hasteUntil, t) + amount;
        else if (type === 'TActionCardSlow') target.slowUntil = Math.max(target.slowUntil, t) + lasting;
        else if (type === 'TActionCardFreeze') target.freezeUntil = Math.max(target.freezeUntil, t + lasting);
        else target.charge += amount;
        // "It was Hasted" and "you Hasted it" are told together (data: Beast Call's flag only works this way).
        const state = TIMED_STATES[type];
        together(t, () => {
          if (state) cardChanged(target, state, type === 'TActionCardHaste' ? amount : lasting, t, source);
          emit(PERFORMED_TRIGGER[type] as string, source, t, { card: target });
        });
      }
      return;
    }
    if (type === PLAYER_MODIFY) {
      const attribute = String(action.AttributeType);
      const signed = action.Operation === 'Subtract' ? -amount : amount;
      for (const side of pickPlayers(action.Target, scope, 'Self')) {
        const p = players[side];
        if (attribute === 'PercentDamageReduction') {
          const duration = action.Duration as Json | null | undefined;
          const until =
            duration?.$type === 'TCombatDuration' ? t + Number(duration.DurationInMs ?? 0) : Number.POSITIVE_INFINITY;
          p.reductions.push({ percent: signed, until });
        } else if (attribute === 'Gold') {
          // Gold gained in the Fight counts at once; Gold spent or lost leaves what was gained (owner). Gold can't go
          // below 0 (assumed).
          if (signed > 0 && p.goldGained != null) p.goldGained += signed;
          const change = p.gold == null ? signed : Math.max(0, p.gold + signed) - p.gold;
          if (p.gold != null) p.gold += change;
          applyAuras();
          playerChanged(side, 'Gold', change > 0 ? 'Gain' : 'Loss', Math.abs(change), t, source);
        } else if (attribute === 'HealthMax') {
          // A gain raises current Health by as much (bazaardb); a loss brings Health above it down to it (assumed).
          const before = p.health;
          const next = Math.max(0, p.maxHealth + signed);
          const change = next - p.maxHealth;
          p.maxHealth = next;
          p.health = change > 0 ? p.health + change : Math.min(p.health, next);
          events.push({ t, kind: 'maxHealth', by: source.side, cardKey, target: side, amount: change });
          playerChanged(side, 'HealthMax', change > 0 ? 'Gain' : 'Loss', Math.abs(change), t, source);
          playerChanged(side, 'Health', p.health > before ? 'Gain' : 'Loss', Math.abs(p.health - before), t, source);
        }
      }
      return;
    }
    for (const side of pickPlayers(action.Target, scope, OFFENSIVE.has(type) ? 'Opponent' : 'Self')) {
      const target = players[side];
      const event = (kind: EventKind, value: number) =>
        events.push({ t, kind, by: source.side, cardKey, target: side, amount: value, crit });
      const performed = PERFORMED_TRIGGER[type];
      if (type === 'TActionPlayerDamage') {
        const landed = hit(side, amount, true, t, 1, source);
        event('damage', landed);
        if (side !== source.side) {
          stats.damage += landed;
          dealt[source.side].damage += landed;
        }
        // Lifesteal restores the full Damage, Shield's share included, and only Health: it removes no Burn or Poison
        // and isn't a Heal to "when you Heal" (owner; bazaardb).
        if ((source.view.attributes.Lifesteal ?? 0) > 0) {
          const own = players[source.side];
          const restored = Math.max(0, Math.min(landed, own.maxHealth - own.health));
          own.health += restored;
          stats.lifesteal += restored;
          events.push({ t, kind: 'lifesteal', by: source.side, cardKey, target: source.side, amount: restored, crit });
          playerChanged(source.side, 'Health', 'Gain', restored, t, source);
        }
      } else if (type === 'TActionPlayerBurnApply') {
        addToStack(target.burn, amount, cardKey);
        event('burn', amount);
        playerChanged(side, 'Burn', 'Gain', amount, t, source);
      } else if (type === 'TActionPlayerPoisonApply') {
        addToStack(target.poison, amount, cardKey);
        event('poison', amount);
        playerChanged(side, 'Poison', 'Gain', amount, t, source);
      } else if (type === 'TActionPlayerShieldApply') {
        event('shield', amount);
        target.shield += amount;
        stats.shield += amount;
        playerChanged(side, 'Shield', 'Gain', amount, t, source);
      } else if (type === 'TActionPlayerHeal') {
        const healed = Math.max(0, Math.min(amount, target.maxHealth - target.health));
        target.health += healed;
        stats.heal += healed;
        event('heal', healed);
        playerChanged(side, 'Health', 'Gain', healed, t, source);
        // A Heal removes Burn and Poison worth 5% of its amount, at least 1 (bazaardb), also at full Health (assumed).
        const cleanse = amount > 0 ? Math.max(1, Math.floor((amount * HEAL_CLEANSE_PERCENT) / 100)) : 0;
        for (const [attribute, stack] of [
          ['Burn', target.burn],
          ['Poison', target.poison],
        ] as const) {
          const removed = Math.min(cleanse, stack.total);
          if (removed <= 0) continue;
          scaleStack(stack, stack.total - removed);
          playerChanged(side, attribute, 'Loss', removed, t, source);
        }
      } else if (type === 'TActionPlayerRageApply') {
        gainRage(side, amount, t, source);
      } else if (type === 'TActionPlayerTempoApply') {
        target.tempo += amount;
        applyAuras();
        event('tempo', amount);
        playerChanged(side, 'Tempo', 'Gain', amount, t, source);
      } else if (type in REMOVALS) {
        // Its amount often reads the stack itself ("Cleanse half your Burn": an aura sets it to half the player's
        // Burn), so it reads it as it is now, Burn added earlier this moment included (data: Yarrow Paste).
        applyAuras();
        const attribute = REMOVALS[type] as 'Burn' | 'Poison';
        const stack = attribute === 'Burn' ? target.burn : target.poison;
        const removed = Math.min(Math.max(0, amountOf(source, action, scope)), stack.total);
        scaleStack(stack, stack.total - removed);
        // A crit never multiplies it, so its event doesn't carry the use's crit.
        events.push({
          t,
          kind: attribute === 'Burn' ? 'burnRemove' : 'poisonRemove',
          by: source.side,
          cardKey,
          target: side,
          amount: removed,
          crit: false,
        });
        if (removed > 0) playerChanged(side, attribute, 'Loss', removed, t, source);
      } else if (type === 'TActionPlayerRegenApply') {
        event('regen', amount);
        target.regen += amount;
        stats.regen += amount;
      }
      if (performed) emit(performed, source, t, { side });
    }
  };

  /**
   * An effect to run: an ability to apply (its crit already rolled for a use, rolled when it applies for a triggered
   * one), or, without an ability, one use of an Item (each Multicast hit is one).
   */
  interface Effect {
    at: number;
    source: CardState;
    ability?: Ability;
    crit?: boolean;
    change?: number;
    /** "When this is destroyed" goes off even though its Item is gone by then. */
    lastWish?: boolean;
    /** The Items the trigger named, for its targets and values. */
    about?: About;
    /** Its prerequisites were already checked when its trigger went off. */
    checked?: boolean;
    /** Spends the Item's Ammo for the use just made, instead of using it. */
    spend?: boolean;
    /** The form of its Item it belongs to: once the Item has transformed, it is dropped. */
    form?: number;
  }
  /** Something that triggers can listen for: an Item used, a player's Health lost, an Item Destroyed. */
  interface Happening {
    type: string;
    actor: CardState | null;
    target?: { card?: CardState; side?: Side };
    change?: Change;
    /**
     * The Items it names that were on the Board when it happened. They still count for its triggers once the effect
     * that raised it has Destroyed them (Fire Bomb's use still sets off "when you use an Item").
     */
    present: CardState[];
    /** The Items it names as they were when it happened, with their forms, for one that has transformed since. */
    then: { state: CardState; form: number; view: CardView }[];
  }
  /** Maps an Item's view to how it was when a happening happened; `asIs` leaves it as it is. */
  type Was = (view: CardView) => CardView;
  const asIs: Was = (view) => view;
  /** A scope in which the Items a happening names look as they did then. */
  const asThen = (scope: Scope, was: Was): Scope =>
    was === asIs
      ? scope
      : {
          ...scope,
          cards: scope.cards.map(was),
          triggerSource: scope.triggerSource && was(scope.triggerSource),
          triggerTarget: scope.triggerTarget && was(scope.triggerTarget),
        };
  /**
   * Happenings that resolve together: usually one, but a Freeze, Slow or Haste landing on an Item tells "it changed"
   * and "you did it" at once.
   */
  type Batch = Happening[];
  /** What happens later in the Fight, in order: an effect, or happenings outside any effect (a Burn tick). */
  type Pending = Effect | { at: number; batch: Batch };
  const pending: Pending[] = [];
  /** The happenings the effect running now has raised, which resolve when it is done; null outside any effect. */
  let raised: Batch[] | null = null;
  /** The batch `together` is gathering, if any. */
  let gathering: Batch | null = null;
  /** When each triggered ability may go off again, per lane: one lane, or one per Item for attribute changes. */
  /**
   * When each triggered ability can go off again, by Item and action: an Item Enchanted in the Fight keeps them; one
   * that transforms starts afresh.
   */
  const readyAt = new Map<CardState, Map<unknown, Map<string, number>>>();

  interface Change {
    attribute: string;
    kind: 'Gain' | 'Loss';
    amount: number;
    /** The Item that caused the change, if any. */
    by?: CardState;
  }
  let triggersThisStep = 0;
  let loopReported = false;
  /** Counts one triggered effect in this moment; false, reported once, when there have been too many. */
  const countTrigger = (state: CardState, t: number): boolean => {
    triggersThisStep += 1;
    if (triggersThisStep <= TRIGGER_CAP_PER_STEP) return true;
    if (!loopReported) {
      loopReported = true;
      unsupported.push({
        cardKey: state.card.key,
        ability: 'triggers',
        reason: `more than ${TRIGGER_CAP_PER_STEP} triggered abilities went off at ${(t / 1000).toFixed(1)} s, so the engine stopped there`,
      });
    }
    return false;
  };

  const matchesTrigger = (
    trigger: Json,
    type: string,
    actor: CardState | null,
    target: { card?: CardState; side?: Side } | undefined,
    listener: CardState,
    change?: Change,
    present: readonly CardState[] = [],
    was: Was = asIs,
  ): boolean => {
    if (trigger.$type === 'TTriggerOr') {
      const inner = Array.isArray(trigger.Triggers) ? (trigger.Triggers as Json[]) : [];
      return inner.some((t) => matchesTrigger(t, type, actor, target, listener, change, present, was));
    }
    if (trigger.$type !== type) return false;
    if (type === 'TTriggerOnFightStarted') return trigger.CombatType == null || trigger.CombatType === combatType;
    const about = aboutOf(type, actor, target?.card);
    const scope = asThen(scopeOf(listener, change?.amount, DESTROY_TRIGGERS.has(type), about, present), was);
    actor = actor && { ...actor, view: was(actor.view) };
    target = target?.card ? { ...target, card: { ...target.card, view: was(target.card.view) } } : target;
    // For a Destroy, the actor is the Destroyed Item and the target its destroyer, which `Source` can ask about.
    if ((type === BEFORE_DESTROYED || type === CARD_DISABLED) && trigger.Source != null) {
      if (!target?.card || !pickCards(trigger.Source, scope, Number.POSITIVE_INFINITY).includes(target.card.view)) {
        return false;
      }
      return actor !== null && pickCards(trigger.Subject, scope, Number.POSITIVE_INFINITY).includes(actor.view);
    }
    if (type === ENRAGED || type === ENRAGE_ENDED) {
      return target?.side !== undefined && pickPlayers(trigger.Subject, scope, 'Self').includes(target.side);
    }
    if (
      type === CARD_CHANGED &&
      (trigger.AttributeChanged !== change?.attribute || trigger.ChangeType !== change?.kind)
    ) {
      return false;
    }
    if (type === PLAYER_CHANGED) {
      return (
        change !== undefined &&
        target?.side !== undefined &&
        trigger.AttributeType === change.attribute &&
        trigger.ChangeType === change.kind &&
        pickPlayers(trigger.Subject, scope, 'Self').includes(target.side)
      );
    }
    if (actor) {
      const subjects = trigger.Subject ? pickCards(trigger.Subject, scope, Number.POSITIVE_INFINITY) : [listener.view];
      if (!subjects.includes(actor.view)) return false;
    }
    if (trigger.Target != null && target?.card) {
      return pickCards(trigger.Target, scope, Number.POSITIVE_INFINITY).includes(target.card.view);
    }
    if (trigger.Target != null && target?.side)
      return pickPlayers(trigger.Target, scope, 'Opponent').includes(target.side);
    return true;
  };

  /**
   * The Items a happening names. For a flight or a Destroy the actor is the Item it happened to, and `other` the Item
   * that caused it; otherwise the actor did it and `other` had it done to them.
   */
  const aboutOf = (type: string, actor: CardState | null, other: CardState | undefined): About =>
    FLIGHT_OR_DESTROYED.has(type)
      ? { source: other, target: actor ?? undefined }
      : { source: actor ?? undefined, target: other };

  /**
   * Reports a happening. Inside an effect it resolves once that effect is done; outside one (a Burn tick, the
   * sandstorm) it waits its turn among the effects due now.
   */
  function emit(
    type: string,
    actor: CardState | null,
    t: number,
    target?: { card?: CardState; side?: Side },
    change?: Change,
  ): void {
    const named = [actor, target?.card].filter((s): s is CardState => s != null);
    const present = named.filter((s) => !s.destroyed);
    const then = named.map((state) => ({ state, form: state.form, view: { ...state.view } }));
    const happening = { type, actor, target, change, present, then };
    if (gathering) gathering.push(happening);
    else if (raised) raised.push([happening]);
    else pending.push({ at: t, batch: [happening] });
  }

  /**
   * Raises what `body` reports as one batch, so its triggers are all checked, happening by happening in the order
   * raised, before any but the Immediate ones runs.
   */
  function together(t: number, body: () => void): void {
    const batch: Batch = [];
    gathering = batch;
    body();
    gathering = null;
    if (batch.length === 0) return;
    if (raised) raised.push(batch);
    else pending.push({ at: t, batch });
  }

  /**
   * Resolves a happening depth-first: every triggered ability listening for it is checked, an Immediate one running as
   * soon as it is checked, then the rest run, each with everything it sets off, before the next happening is checked.
   * So "the first time" counts once even when several things happen in the same moment (data: Wolf Mask, Frozen
   * Flame).
   */
  function resolve(batch: Batch, t: number): void {
    // A batch's abilities are all checked first, then the rest run by Priority (data: Beast Call's flag, which "you
    // Hasted a Friend" clears at Immediate priority once "a Friend was Hasted", raised first, has been checked, and
    // before it Hastes its neighbours).
    const effects = batch.flatMap((happening) => triggered(happening, t));
    if (batch.length > 1) effects.sort((a, b) => (a.ability?.rank ?? 0) - (b.ability?.rank ?? 0));
    for (const effect of effects) {
      if (effect.at <= t) run(effect, t);
      else pending.push(effect);
    }
  }

  /** The triggered abilities a happening sets off, in order, each due now or when its internal cooldown ends. */
  function triggered({ type, actor, target, change, present, then }: Happening, t: number): Effect[] {
    const effects: Effect[] = [];
    // An Item that has transformed since is judged as it was (Quicksilver's own use is not a Weapon's, though it
    // became one), and its new form's abilities don't answer what its old form did (assumed).
    const gone = then.filter((s) => s.state.form !== s.form);
    const was: Was = gone.length === 0 ? asIs : (view) => gone.find((s) => s.state.view === view)?.view ?? view;
    // An Immediate ability that transforms its Item rewires `listeners` mid-check, so the check runs over the list as
    // it was, skipping the old form's abilities from then on; the new form's don't answer this happening.
    for (const listener of [...listeners]) {
      if (listener.form !== listener.state.form) continue;
      if (gone.some((s) => s.state === listener.state)) continue;
      // "When this is destroyed" still goes off for the Item just Destroyed.
      if (listener.state.destroyed && !(type === BEFORE_DESTROYED && listener.state === actor)) continue;
      if (!matchesTrigger(listener.trigger, type, actor, target, listener.state, change, present, was)) continue;
      // A triggered ability's prerequisites are checked when its trigger goes off, after the Immediate abilities
      // checked before it have run (data: Repair Mechanic's and Buster's counters only add up that way).
      const about = aboutOf(type, actor, target?.card);
      const scope = asThen(scopeOf(listener.state, change?.amount, false, about, present), was);
      if (!prerequisitesHold(listener.ability.prerequisites, scope)) continue;
      // Every effect has a 0.25 s internal cooldown: set off again sooner, it queues. An attribute change set off by
      // different Items is exempt, so each Item gets its own lane (bazaardb).
      const byAction = readyAt.get(listener.state) ?? new Map<unknown, Map<string, number>>();
      readyAt.set(listener.state, byAction);
      const lanes = byAction.get(listener.ability.action) ?? new Map<string, number>();
      const by = actor ?? change?.by;
      const lane = listener.ability.action.$type === MODIFY && by ? by.card.key : '';
      const at = Math.max(t, lanes.get(lane) ?? 0);
      if (at > maxMs) continue;
      if (!countTrigger(listener.state, t)) break;
      lanes.set(lane, at + constants.effectDelayMs);
      byAction.set(listener.ability.action, lanes);
      const effect: Effect = {
        at,
        source: listener.state,
        ability: listener.ability,
        change: change?.amount,
        lastWish: type === BEFORE_DESTROYED,
        about,
        checked: true,
        form: listener.state.form,
      };
      // An Immediate ability runs as soon as it is checked, so the abilities checked after it see what it did, and
      // those checked before it don't (data: Grabinator's counters, listed before its transform, which needs them;
      // every "the first time" Item lists its check before its Immediate count).
      if (listener.ability.rank === IMMEDIATE && at <= t) run(effect, t);
      else effects.push(effect);
    }
    // The rest run by Priority, then in the order they were checked (a stable sort).
    return effects.sort((a, b) => (a.ability?.rank ?? 0) - (b.ability?.rank ?? 0));
  }

  /** Takes an Item's abilities and auras out of the Fight, before it is wired as a new form or with a new Enchantment. */
  function unwire(target: CardState): void {
    for (const list of [listeners, cardAuras, playerAuras] as { state?: CardState; source?: CardState }[][]) {
      for (let i = list.length - 1; i >= 0; i--) {
        const entry = list[i] as { state?: CardState; source?: CardState };
        if (entry.state === target || entry.source === target) list.splice(i, 1);
      }
    }
  }

  /**
   * Enchants an Item in the Fight, replacing any Enchantment it had. It stays the same Item: its cooldown, Ammo, timed
   * states and Fight changes carry on, and the Enchantment's abilities, auras, attributes and tags join it (owner).
   */
  function enchantItem(target: CardState, name: string, by: CardState, t: number): void {
    const plain: FightCard = { ...(plainOf.get(target.card) ?? target.card), enchantment: name };
    const { card: into, problem } = enchanted(plain, true);
    plainOf.set(into, plain);
    if (problem && !unsupported.some((u) => u.cardKey === into.key && u.reason === problem)) {
      unsupported.push({ cardKey: into.key, ability: 'enchantment', reason: problem });
    }
    target.card = into;
    target.base = { ...into.attributes };
    unwire(target);
    const fresh = viewOf(into, target.side);
    Object.assign(target.view, {
      tags: fresh.tags,
      hiddenTags: fresh.hiddenTags,
      enchantment: fresh.enchantment,
      enchantable: fresh.enchantable,
      canCrit: fresh.canCrit,
    });
    wire(target, true);
    listeners.sort(inOrder);
    applyAuras();
    events.push({
      t,
      kind: 'enchant',
      by: by.side,
      cardKey: by.card.key,
      target: into.key,
      amount: 1,
      enchantment: name,
    });
  }

  /**
   * Turns an Item into another for the rest of the Fight (bazaardb). It keeps its place on the Board, its size and the
   * timed states on it (Haste, Slow, Freeze, Flying; assumed); everything else is the new card's: its abilities and
   * auras, its attributes without the old form's Fight changes, and a cooldown that starts again from 0 (the user's
   * ruling). What the old form had queued is dropped.
   */
  function transformInto(target: CardState, card: FightCard, by: CardState, t: number): void {
    const old = target.card;
    const plain: FightCard = { ...card, key: old.key, socket: old.socket, width: old.width, size: old.size };
    const { card: into, problem } = enchanted(plain, true);
    plainOf.set(into, plain);
    if (problem && !unsupported.some((u) => u.cardKey === into.key && u.reason === problem)) {
      unsupported.push({ cardKey: into.key, ability: 'enchantment', reason: problem });
    }
    const byKey = by.card.key;
    target.card = into;
    target.form += 1;
    readyAt.delete(target);
    target.base = { ...into.attributes };
    target.modifiers = [];
    target.charge = 0;
    target.ammoSpent = 0;
    target.ammoPending = 0;
    unwire(target);
    const fresh = viewOf(into, target.side);
    Object.assign(target.view, { ...fresh, size: target.view.size });
    wire(target, true);
    const typesProblem = runTypesProblem(
      into,
      cards.filter((s) => s.side === target.side).map((s) => s.card),
    );
    if (typesProblem && !unsupported.some((u) => u.cardKey === into.key && u.reason === typesProblem)) {
      unsupported.push({ cardKey: into.key, ability: 'types', reason: typesProblem });
    }
    // The new card may come without heroes, which the Items on its Board that compare heroes then can't read.
    for (const reader of cards.filter((s) => s.side === target.side && s !== target)) {
      for (const reason of runStateProblems(reader.card, reader.side, boardOf(reader.side))) {
        if (!unsupported.some((u) => u.cardKey === reader.card.key && u.reason === reason)) {
          unsupported.push({ cardKey: reader.card.key, ability: 'run', reason });
        }
      }
    }
    listeners.sort(inOrder);
    applyAuras();
    events.push({
      t,
      kind: 'transform',
      by: by.side,
      cardKey: byKey,
      target: into.key,
      amount: 1,
      into: {
        templateId: into.templateId ?? into.key,
        name: into.name,
        tier: into.tier ?? 'Bronze',
        enchantment: into.enchantment ?? null,
      },
    });
  }

  /**
   * Destroys an Item: "when this is destroyed" first, then it stops for the rest of the Fight unless Repaired, then
   * "when one of your Items is destroyed" and "when you destroy".
   */
  function destroy(target: CardState, by: CardState, t: number): void {
    emit(BEFORE_DESTROYED, target, t, { card: by });
    target.destroyed = true;
    target.charge = 0;
    events.push({ t, kind: 'destroy', by: by.side, cardKey: by.card.key, target: target.card.key, amount: 1 });
    applyAuras();
    emit(CARD_DISABLED, target, t, { card: by });
    emit(PERFORMED_DESTRUCTION, by, t, { card: target });
  }

  /**
   * Tells triggers that an Item's attribute went up or down, and which Item did it, if any: an effect's change, or a
   * timed one running out (data: Sitting Duck). An aura's changes don't count (assumed).
   */
  function cardChanged(target: CardState, attribute: string, delta: number, t: number, by?: CardState): void {
    if (delta === 0) return;
    const kind = delta > 0 ? 'Gain' : 'Loss';
    emit(CARD_CHANGED, target, t, undefined, { attribute, kind, amount: Math.abs(delta), by });
  }

  /** Tells triggers that a player's attribute (Health, Shield, Burn, Rage, Tempo…) went up or down, and which Item did it, if any. */
  function playerChanged(
    side: Side,
    attribute: string,
    kind: 'Gain' | 'Loss',
    amount: number,
    t: number,
    by?: CardState,
  ): void {
    if (amount > 0) emit(PLAYER_CHANGED, null, t, { side }, { attribute, kind, amount, by });
  }

  /**
   * Adds Rage; at the Rage needed the player Enrages, which clears Slow and Freeze from their Items (bazaardb, data),
   * and Rage starts again from 0. Rage gained while Enraged is lost (assumed).
   */
  function gainRage(side: Side, amount: number, t: number, by?: CardState): void {
    const p = players[side];
    if (amount <= 0 || p.enraged) return;
    p.rage += amount;
    events.push({ t, kind: 'rage', by: by?.side ?? side, cardKey: by?.card.key, target: side, amount });
    playerChanged(side, 'Rage', 'Gain', amount, t, by);
    if (p.rage < p.rageMax) return;
    const spent = p.rage;
    p.rage = 0;
    p.enraged = true;
    p.enragedUntil = t + p.enragedDurationMax;
    for (const state of cards) {
      if (state.side !== side) continue;
      state.slowUntil = Math.min(state.slowUntil, t);
      state.freezeUntil = Math.min(state.freezeUntil, t);
    }
    events.push({ t, kind: 'enrage', by: side, target: side, amount: p.enragedDurationMax });
    playerChanged(side, 'Rage', 'Loss', spent, t);
    applyAuras();
    emit(ENRAGED, null, t, { side });
  }

  function endEnrage(side: Side, t: number): void {
    players[side].enraged = false;
    events.push({ t, kind: 'enrageEnd', by: side, target: side, amount: 0 });
    applyAuras();
    emit(ENRAGE_ENDED, null, t, { side });
  }

  function startedFlying(target: CardState, source: CardState, t: number): void {
    events.push({
      t,
      kind: 'flyingStart',
      by: source.side,
      cardKey: source.card.key,
      target: target.card.key,
      amount: 1,
    });
    applyAuras();
    emit('TTriggerOnCardStartedFlying', target, t);
    cardChanged(target, 'Flying', 1, t, source);
  }

  function stoppedFlying(target: CardState, by: Side, t: number): void {
    target.flyingUntil = 0;
    events.push({ t, kind: 'flyingStop', by, target: target.card.key, amount: 1 });
    applyAuras();
    emit('TTriggerOnCardStoppedFlying', target, t);
    cardChanged(target, 'Flying', -1, t);
  }

  /** Whether a side has a Tempo card on its Board: a Tempo hidden tag, or a Tempo cost. */
  const hasTempoCard = (side: Side): boolean =>
    cards.some(
      (state) =>
        state.side === side &&
        !state.destroyed &&
        ((state.card.hiddenTags ?? []).some((tag) => TEMPO_TAGS.includes(tag)) ||
          (state.view.attributes.TempoCost ?? 0) > 0),
    );

  /** Rolls a crit for an Item's effect and counts it; only Items with a cooldown can crit (bazaardb). */
  const rollCrit = (state: CardState): boolean => {
    const attributes = state.view.attributes;
    const crit = canCritNow(attributes) && rng() * 100 < (attributes.CritChance ?? 0);
    if (crit) (byCard[state.card.key] as CardStats).crits += 1;
    return crit;
  };

  /** Runs one effect, then resolves, depth-first, the happenings it raised. */
  function run(effect: Effect, t: number): void {
    // A spend still happens for an Item Destroyed by its own use, so a Repair doesn't give it back.
    if (effect.source.destroyed && !effect.lastWish && !effect.spend) return;
    // What an Item's earlier form queued (a Multicast hit, a triggered effect, a spend) is gone with it (assumed).
    if (effect.form !== undefined && effect.form !== effect.source.form) return;
    // So is what an ability the Item has lost queued: an Enchantment's, once another replaced it (assumed).
    if (effect.ability && !effect.source.wired.has(effect.ability.action)) return;
    const outer = raised;
    const mine: Batch[] = [];
    raised = mine;
    if (effect.spend) {
      const before = effect.source.view.attributes.Ammo ?? 0;
      effect.source.ammoPending -= 1;
      effect.source.ammoSpent += 1;
      applyAuras();
      cardChanged(effect.source, 'Ammo', (effect.source.view.attributes.Ammo ?? 0) - before, t);
    } else if (!effect.ability) use(effect.source, t);
    else if (effect.crit !== undefined) {
      const prerequisites = effect.checked ? null : effect.ability.prerequisites;
      apply(effect.source, effect.ability.action, prerequisites, effect.crit, t, effect.change, effect.about);
    } else {
      // A triggered ability rolls its own crit only when its effect is one a crit multiplies (assumed), and its
      // "when it crits" triggers follow the effect.
      const crit = crittable(effect.ability.action) && rollCrit(effect.source);
      const prerequisites = effect.checked ? null : effect.ability.prerequisites;
      apply(effect.source, effect.ability.action, prerequisites, crit, t, effect.change, effect.about);
      if (crit) emit('TTriggerOnCardCritted', effect.source, t);
    }
    raised = outer;
    for (const batch of mine) resolve(batch, t);
  }

  /** Runs everything due by `t`, and what it sets off, in the order it was scheduled. */
  const settle = (t: number) => {
    pending.sort((a, b) => a.at - b.at);
    while (pending.length > 0 && (pending[0] as Pending).at <= t) {
      const next = pending.shift() as Pending;
      if ('batch' in next) resolve(next.batch, t);
      else run(next, t);
      pending.sort((a, b) => a.at - b.at);
    }
  };

  /**
   * One use of an Item: each Multicast hit is one, with its own crit roll (bazaardb). Its own abilities run first,
   * each with what it sets off, then "when an Item is used" and "when it crits".
   */
  const use = (state: CardState, t: number) => {
    const stats = byCard[state.card.key] as CardStats;
    stats.uses += 1;
    const key = state.card.key;
    const event: FightEvent = { t, kind: 'use', by: state.side, cardKey: key, target: key, amount: 1, crit: false };
    events.push(event);
    // An ability that transforms the Item ends its use: the old form's later abilities are dropped as stale, and the
    // new form's don't run for it.
    const form = state.form;
    // Raised now, while the Item is surely on the Board; it resolves once its own abilities have run.
    emit('TTriggerOnItemUsed', state, t);
    // "Before an Item is used" resolves first, in place, so what it sets off counts for this use, its crit roll
    // included (data: Ethergy Conduit's Crit Chance, Cake Batter's Shield on "when you use a Tool").
    const before: Batch[] = [];
    const outer = raised;
    raised = before;
    emit(BEFORE_USED, state, t);
    raised = outer;
    for (const batch of before) resolve(batch, t);
    // What went off before may have Destroyed or transformed it: then the use ends there (assumed).
    if (state.destroyed || state.form !== form) return;
    const crit = rollCrit(state);
    event.crit = crit;
    if (crit) emit('TTriggerOnCardCritted', state, t);
    const about = { source: state };
    // An Item Enchanted during its own use keeps on with the abilities it still has; a new Enchantment's act from its
    // next use (assumed).
    const fired = state.fired;
    for (const ability of fired) {
      if (state.fired !== fired && !state.fired.some((now) => now.action === ability.action)) continue;
      run({ at: t, source: state, ability, crit, form, about }, t);
    }
  };

  /**
   * A full cooldown: the first hit now, each further Multicast hit `CombatSimEffectDelay` later. A forced use (`now`)
   * runs its first hit in place, as part of what set it off; a finished cooldown waits its turn in Board order.
   */
  const fire = (state: CardState, t: number, now = false) => {
    const hits = Math.max(1, Math.floor(state.view.attributes.Multicast ?? 1));
    // A use spends 1 Ammo whatever its Multicast (bazaardb), once its first hit has resolved, so what that hit
    // reads is the Ammo it had (data: Tommoo Gun's "Damage equal to this item's ammo").
    const spends = (state.view.attributes.AmmoMax ?? 0) > 0;
    if (spends) state.ammoPending += 1;
    const form = state.form;
    for (let m = 1; m < hits; m++) pending.push({ at: t + m * constants.effectDelayMs, source: state, form });
    if (now) {
      run({ at: t, source: state, form }, t);
      if (spends) run({ at: t, source: state, spend: true, form }, t);
      return;
    }
    pending.push({ at: t, source: state, form });
    if (spends) pending.push({ at: t, source: state, spend: true, form });
  };

  const storm = constants.sandstorm;
  // The first hit lands in the first step after the storm starts; hits deal the base damage until their gap reaches
  // its floor, then grow (data constants, curve from bazaardb).
  let stormNext = storm.startsAtMs + STEP_MS;
  let stormTicks = 0;
  const flatStormHits =
    storm.tickDecrementMs > 0 ? Math.ceil((storm.baseTickMs - storm.tickFloorMs) / storm.tickDecrementMs) : 0;

  emit('TTriggerOnFightStarted', null, 0);
  settle(0);
  snapshot(0);
  let winner: Side | null = null;
  let endMs = maxMs;
  for (let t = STEP_MS; t <= maxMs; t += STEP_MS) {
    // 0. Expired attribute changes and timed flights end; auras follow the Board as it is at the start of the step.
    triggersThisStep = 0;
    now = t;
    for (const state of cards) {
      if (state.flyingUntil > 0 && state.flyingUntil <= t) stoppedFlying(state, state.side, t);
    }
    for (const side of ['player', 'enemy'] as const) {
      const p = players[side];
      if (p.enraged && p.enragedUntil <= t) endEnrage(side, t);
      // 1 Tempo each time the gain cooldown passes, arriving in the step after (every 1.05 s, as bazaardb saw), for
      // a player with a Tempo card on the Board (data: "Base Tempo Gain Cooldown Effect").
      if (!hasTempoCard(side)) continue;
      p.tempoTimer += STEP_MS;
      if (p.tempoTimer > p.tempoGainCooldownMax) {
        p.tempoTimer = 0;
        p.tempo += 1;
        events.push({ t, kind: 'tempo', by: side, target: side, amount: 1 });
        playerChanged(side, 'Tempo', 'Gain', 1, t);
      }
    }
    const expiring: { state: CardState; attribute: string; was: number }[] = [];
    for (const state of cards) {
      const ending = state.modifiers.filter((m) => m.until <= t);
      if (ending.length === 0) continue;
      for (const attribute of new Set(ending.map((m) => m.attribute))) {
        expiring.push({ state, attribute, was: attributeValue(state, attribute) });
      }
      state.modifiers = state.modifiers.filter((m) => m.until > t);
    }
    applyAuras();
    for (const { state, attribute, was } of expiring)
      cardChanged(state, attribute, attributeValue(state, attribute) - was, t);
    // 1. Cooldowns charge at the speed they had at the start of this step, then full ones fire. A Frozen Item
    //    waits, even when Charge filled it, and fires in the first step after its Freeze ends.
    for (const state of cards) {
      const cooldown = cooldownOf(state.view.attributes);
      if (cooldown <= 0 || state.destroyed) continue;
      const from = t - STEP_MS;
      const frozen = from < state.freezeUntil;
      const speed = frozen ? 0 : (from < state.hasteUntil ? 2 : 1) * (from < state.slowUntil ? 0.5 : 1);
      // Haste never takes an Item below the 1 s floor: a Hasted 1.5 s Item fires every 1 s (bazaardb).
      const rate = speed > 1 ? Math.min(speed, cooldown / COOLDOWN_FLOOR_MS) : speed;
      state.charge += STEP_MS * rate;
      if (!frozen && state.charge >= cooldown) {
        // An Item out of Ammo can't fire (bazaardb): it waits, full, for a Reload (assumed).
        const ammoMax = state.view.attributes.AmmoMax ?? 0;
        if (ammoMax > 0 && (state.view.attributes.Ammo ?? 0) <= 0) {
          state.charge = cooldown;
          continue;
        }
        state.charge -= cooldown;
        fire(state, t);
      }
    }
    // 2. Effects due by now, and what they trigger, in the order they were scheduled.
    settle(t);
    // 3. Burn twice a second (Shield absorbs it), Poison and Regen every second (Poison ignores Shield).
    for (const side of ['player', 'enemy'] as const) {
      const p = players[side];
      const by = other(side);
      if (t % BURN_TICK_MS === 0 && p.burn.total > 0) {
        const amount = p.burn.total;
        const landed = hit(side, amount, true, t, BURN_PER_SHIELD);
        events.push({ t, kind: 'burnTick', by, target: side, amount: landed });
        credit(p.burn, landed, (source, share) => {
          const stats = byCard[source];
          if (!stats || stats.side === side) return;
          stats.burn += share;
          dealt[stats.side].burn += share;
        });
        const decay = Math.max(1, Math.floor((amount * constants.burnDecrementPercent) / 100));
        scaleStack(p.burn, Math.max(0, amount - decay));
        playerChanged(side, 'Burn', 'Loss', Math.min(decay, amount), t);
      }
      if (t % SECOND_MS === 0) {
        if (p.poison.total > 0) {
          const amount = p.poison.total;
          const landed = hit(side, amount, false, t);
          events.push({ t, kind: 'poisonTick', by, target: side, amount: landed });
          credit(p.poison, landed, (source, share) => {
            const stats = byCard[source];
            if (!stats || stats.side === side) return;
            stats.poison += share;
            dealt[stats.side].poison += share;
          });
        }
        if (p.regen > 0) {
          const healed = Math.max(0, Math.min(p.regen, p.maxHealth - p.health));
          p.health += healed;
          events.push({ t, kind: 'regenTick', by: side, target: side, amount: healed });
          playerChanged(side, 'Health', 'Gain', healed, t);
        }
      }
    }
    // 4. The sandstorm, whose ticks fall between steps, hits both players.
    while (stormNext <= t) {
      const damage =
        stormTicks < flatStormHits
          ? storm.baseDamage
          : storm.baseDamage + storm.damageIncrement * (stormTicks - flatStormHits + 1);
      for (const side of ['player', 'enemy'] as const) {
        const landed = hit(side, damage, true, t);
        dealt[other(side)].storm += landed;
        events.push({ t, kind: 'storm', by: 'storm', target: side, amount: landed });
      }
      stormNext += Math.max(storm.tickFloorMs, storm.baseTickMs - storm.tickDecrementMs * stormTicks);
      stormTicks += 1;
    }
    // What the ticks and the sandstorm set off resolves in the same moment.
    settle(t);
    // 5. Someone down: a draw goes to the active player.
    const playerDown = players.player.health <= 0;
    const enemyDown = players.enemy.health <= 0;
    if (playerDown || enemyDown) {
      winner = enemyDown ? 'player' : 'enemy';
      endMs = t;
      snapshot(t);
      break;
    }
    if (t % SNAPSHOT_MS === 0) snapshot(t);
  }

  for (const stats of Object.values(byCard)) {
    stats.burn = Math.round(stats.burn);
    stats.poison = Math.round(stats.poison);
  }
  return {
    winner,
    endMs,
    final: { player: view(players.player), enemy: view(players.enemy) },
    dealtTotal: { player: { ...dealt.player }, enemy: { ...dealt.enemy } },
    events,
    snapshots,
    byCard,
    finalAttributes: Object.fromEntries(cards.map((state) => [state.card.key, { ...state.view.attributes }])),
    unsupported,
  };
}

function newPlayer(fighter: Fighter): Player {
  const { health } = fighter;
  return {
    health,
    maxHealth: health,
    shield: 0,
    regen: 0,
    burn: emptyStack(),
    poison: emptyStack(),
    rage: 0,
    rageMax: fighter.rageMax ?? HERO_RAGE_MAX,
    enragedDurationMax: fighter.enragedDurationMs ?? ENRAGED_DURATION_MS,
    enraged: false,
    enragedUntil: 0,
    reductions: [],
    tempo: 0,
    tempoTimer: 0,
    tempoGainCooldownMax: fighter.tempoGainCooldownMs ?? TEMPO_GAIN_COOLDOWN_MS,
    goldGained: fighter.goldGained ?? null,
    gold: fighter.gold ?? null,
    reagentsTransformed: fighter.reagentsTransformed ?? null,
    weaponsBought: fighter.weaponsBought ?? null,
  };
}

function emptyDealt(): Dealt {
  return { damage: 0, burn: 0, poison: 0, storm: 0 };
}

function view(p: Player): SideState {
  return {
    health: p.health,
    maxHealth: p.maxHealth,
    shield: p.shield,
    burn: p.burn.total,
    poison: p.poison.total,
    regen: p.regen,
    rage: p.rage,
    enraged: p.enraged,
    tempo: p.tempo,
  };
}

function playerView(p: Player): PlayerView {
  return {
    health: p.health,
    maxHealth: p.maxHealth,
    shield: p.shield,
    burn: p.burn.total,
    poison: p.poison.total,
    regen: p.regen,
    rage: p.rage,
    rageMax: p.rageMax,
    enraged: p.enraged ? 1 : 0,
    enragedDurationMax: p.enragedDurationMax,
    tempo: p.tempo,
    goldGained: p.goldGained ?? 0,
    gold: p.gold ?? 0,
    reagentsTransformed: p.reagentsTransformed ?? 0,
    weaponsBought: p.weaponsBought ?? 0,
  };
}
