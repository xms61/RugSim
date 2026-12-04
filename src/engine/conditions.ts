// Targets, conditions, prerequisites and values in the game's JSON (docs/GAME_DATA.md), read during a Fight.
// Each kind has a `...Problem` check that says, before the Fight, why the engine can't read it yet.

export type Side = 'player' | 'enemy';

type Json = Record<string, unknown>;

/** A card as conditions see it, with its attributes as auras have changed them. */
export interface CardView {
  key: string;
  side: Side;
  socket: number;
  width: number;
  size: string;
  tier: string;
  tags: readonly string[];
  hiddenTags: readonly string[];
  templateId: string;
  enchantment: string | null;
  /** The heroes the card belongs to (`Common` for none); empty when the Fight wasn't given them. */
  heroes?: readonly string[];
  /** The Enchantments the card can take; null when the Fight wasn't given them. */
  enchantable?: readonly string[] | null;
  canCrit: boolean;
  attributes: Record<string, number>;
}

export interface PlayerView {
  health: number;
  maxHealth: number;
  shield: number;
  burn: number;
  poison: number;
  regen: number;
  rage: number;
  rageMax: number;
  /** 1 while Enraged, else 0. */
  enraged: number;
  enragedDurationMax: number;
  tempo: number;
  /** The Gold the player has gained this run (`Custom_3`). */
  goldGained: number;
  /** The Gold the player has. */
  gold: number;
  /** The Reagents the player has transformed this run (`Custom_9`). */
  reagentsTransformed: number;
  /** The Weapons the player has bought this run (`Custom_4`). */
  weaponsBought: number;
}

/** What a Fight knows of a player's run, from the Build: null where it wasn't given. */
export interface RunView {
  hero: string | null;
  day: number | null;
}

export interface Scope {
  cards: readonly CardView[];
  source: CardView;
  players: Record<Side, PlayerView>;
  random: () => number;
  /** How much a player attribute changed, for abilities triggered by that change. */
  change?: number;
  /** The Item that set the trigger off, for `TTargetCardTriggerSource`. */
  triggerSource?: CardView;
  /** The Item the trigger was about, for `TTargetCardTriggerTarget`. */
  triggerTarget?: CardView;
  /** The Item an attribute change or aura is landing on, which a card value with no target reads. */
  changing?: CardView;
  /** Each player's run: their hero and the day. */
  runs?: Record<Side, RunView>;
}

const PLAYER_ATTRIBUTES: Record<string, keyof PlayerView> = {
  Health: 'health',
  HealthMax: 'maxHealth',
  Shield: 'shield',
  Burn: 'burn',
  Poison: 'poison',
  HealthRegen: 'regen',
  Rage: 'rage',
  RageMax: 'rageMax',
  Enraged: 'enraged',
  EnragedDurationMax: 'enragedDurationMax',
  Tempo: 'tempo',
  // "The Gold you have gained this run" (Monocle, Cash Cannon).
  Custom_3: 'goldGained',
  // "If you have enough Gold" (Dragon Tooth).
  Gold: 'gold',
  // "For each Reagent you have transformed this run" (Calcinator, Philosopher's Stone, Retort).
  Custom_9: 'reagentsTransformed',
  // "The number of Weapons you have bought this run" (Pyg's Gym).
  Custom_4: 'weaponsBought',
};

/** What an attribute is when a card doesn't list it: one use, no multicast. */
export const ATTRIBUTE_DEFAULTS: Readonly<Record<string, number>> = { Multicast: 1 };

/**
 * The card attributes the engine reads. An aura, condition or value on any other attribute would change nothing or
 * read a state the engine keeps elsewhere (Haste, Freeze) or doesn't model (ammo), so it is reported. `Flying` can be
 * read, but only flight actions change it. `Heated` and `Chilled` are states with no effect of their own: Items react
 * to them through conditions.
 */
const READ_ATTRIBUTES = new Set([
  'CooldownMax',
  'FlatCooldownReduction',
  'PercentCooldownReduction',
  'CritChance',
  'DamageCrit',
  'Multicast',
  'DamageAmount',
  'HealAmount',
  'ShieldApplyAmount',
  'BurnApplyAmount',
  'PoisonApplyAmount',
  'RegenApplyAmount',
  'RageApplyAmount',
  'HasteAmount',
  'SlowAmount',
  'FreezeAmount',
  'ChargeAmount',
  'HasteTargets',
  'SlowTargets',
  'FreezeTargets',
  'ChargeTargets',
  'DisableTargets',
  'BuyPrice',
  'SellPrice',
  'Heated',
  'Chilled',
  'PercentSlowReduction',
  'PercentFreezeReduction',
  'DestroyImmunity',
  'EnchantTargets',
  'AmmoMax',
  'TempoCost',
  'TempoApplyAmount',
  'ReloadAmount',
  'ReloadTargets',
  'BurnRemoveAmount',
  'PoisonRemoveAmount',
  // Above 0, the Item's Damage restores its player's Health (fight.ts).
  'Lifesteal',
  // 1 while the Item is Flying; the engine sets it from the flight state.
  'Flying',
  // Ammo left: AmmoMax less what the Item has spent; only uses and Reload change it.
  'Ammo',
  // 1 for an Item made Tiny in the run, which the Build sets; unset, it is 0 (the owner's ruling). Nothing in a Fight
  // changes it.
  'Tiny',
]);

export function isReadAttribute(name: unknown): boolean {
  return READ_ATTRIBUTES.has(String(name)) || /^Custom_\d+$/.test(String(name));
}

export function attributeOf(card: CardView, name: string): number {
  return card.attributes[name] ?? ATTRIBUTE_DEFAULTS[name] ?? 0;
}

/** Board sections a Fight reads; the stash doesn't fight, so it holds no cards here. */
const SECTIONS = new Set([
  'SelfHand',
  'SelfBoard',
  'SelfHandAndStash',
  'SelfNeighbors',
  'SelfStash',
  'OpponentHand',
  'OpponentBoard',
  'OpponentHandAndStash',
  'AllHands',
  'AllBoards',
]);

const CARD_CONDITIONS = new Set([
  'TCardConditionalAttribute',
  'TCardConditionalTag',
  'TCardConditionalHiddenTag',
  'TCardConditionalSize',
  'TCardConditionalTier',
  'TCardConditionalId',
  'TCardConditionalHasEnchantment',
  'TCardConditionalEnchantmentEligible',
  'TCardConditionalPlayerHero',
  'TCardConditionalCanCrit',
  'TCardConditionalTriggerSource',
  'TCardConditionalAnd',
  'TCardConditionalOr',
]);
/** "The Item with the most or least": judged among the Items a target's other conditions keep, not one at a time. */
const EXTREMES = new Set([
  'TCardConditionalAttributeHighest',
  'TCardConditionalAttributeLowest',
  'TCardConditionalSizeLargest',
  'TCardConditionalSizeSmallest',
]);
const COMPARING_TARGETS = new Set(['TTargetCardSection', 'TTargetCardRandom', 'TTargetCardXMost']);
const EXTREME_PLACE = '"the most" or "the least" is only simulated in a target’s own conditions or their "and"';

const VALUES = new Set([
  'TFixedValue',
  'TReferenceValueCardAttribute',
  'TReferenceValueCardAttributeUnscaled',
  'TReferenceValuePlayerAttribute',
  'TReferenceValueCardCount',
  'TReferenceValueUniqueCardCount',
  'TReferenceValueCardAttributeAggregate',
  'TReferenceValueAttributeChange',
  'TReferenceValueCardTagCount',
]);

const CARD_TARGETS = new Set([
  'TTargetCardSelf',
  'TTargetCardRandom',
  'TTargetCardSection',
  'TTargetCardPositional',
  'TTargetCardTriggerSource',
  'TTargetCardTriggerTarget',
  'TTargetCardXMost',
]);
const POSITIONAL_MODES = new Set(['Neighbor', 'LeftCard', 'RightCard', 'AllLeftCards', 'AllRightCards']);
/** Where a positional target counts from: the Item itself, or one of the Items its trigger named. */
const ORIGINS = new Set(['Self', 'TriggerSource', 'TriggerTarget']);
const PLAYER_TARGETS = new Set(['TTargetPlayerRelative', 'TTargetPlayerAbsolute', 'TTargetPlayer']);

function list(value: unknown): Json[] {
  return Array.isArray(value) ? (value as Json[]) : [];
}

export function compare(a: number, operator: unknown, b: number): boolean {
  switch (operator) {
    case 'Equal':
      return a === b;
    case 'NotEqual':
      return a !== b;
    case 'GreaterThan':
      return a > b;
    case 'GreaterThanOrEqual':
      return a >= b;
    case 'LessThan':
      return a < b;
    case 'LessThanOrEqual':
      return a <= b;
    default:
      return false;
  }
}

// ---- Checks before the Fight -------------------------------------------------------------------------------------

/**
 * Why a condition can't be simulated, or null. `place` is where it sits: a target's own conditions (`top`), directly
 * in their "and" (`and`), or deeper, where "the most" can't be judged.
 */
export function conditionProblem(condition: unknown, place: 'top' | 'and' | 'deep' = 'top'): string | null {
  const c = condition as Json | null;
  if (!c) return null;
  const type = String(c.$type);
  if (EXTREMES.has(type)) {
    if (place === 'deep') return EXTREME_PLACE;
    if (c.IsNot === true) return '"the most" or "the least" turned around (IsNot) is not simulated yet';
    if (type.startsWith('TCardConditionalAttribute') && !isReadAttribute(c.AttributeType)) {
      return `attribute ${String(c.AttributeType)} is not simulated yet`;
    }
    return null;
  }
  if (type === 'TPlayerConditionalAttribute') {
    return String(c.Attribute) in PLAYER_ATTRIBUTES
      ? valueProblem(c.ComparisonValue)
      : `player attribute ${String(c.Attribute)} is not simulated yet`;
  }
  if (!CARD_CONDITIONS.has(type)) return `condition ${type} is not simulated yet`;
  if (type === 'TCardConditionalAnd' || type === 'TCardConditionalOr') {
    const inner = type === 'TCardConditionalAnd' && place === 'top' && c.IsNot !== true ? 'and' : 'deep';
    for (const each of list(c.Conditions)) {
      const problem = conditionProblem(each, inner);
      if (problem) return problem;
    }
  }
  if (type === 'TCardConditionalAttribute') {
    if (!isReadAttribute(c.Attribute)) return `attribute ${String(c.Attribute)} is not simulated yet`;
    return valueProblem(c.ComparisonValue);
  }
  if (type === 'TCardConditionalEnchantmentEligible' && typeof c.Enchantment !== 'string') {
    return 'whether an Item can take any Enchantment is not simulated yet';
  }
  return null;
}

export function targetProblem(target: unknown, forCards: boolean): string | null {
  const t = target as Json | null;
  if (!t) return null;
  const kind = String(t.$type);
  if (!(forCards ? CARD_TARGETS : PLAYER_TARGETS).has(kind)) return `target ${kind} is not simulated yet`;
  if (kind === 'TTargetCardPositional' && !POSITIONAL_MODES.has(String(t.TargetMode))) {
    return `positional target ${String(t.TargetMode)} is not simulated yet`;
  }
  if (kind === 'TTargetCardPositional' && t.Origin != null && !ORIGINS.has(String(t.Origin))) {
    return `positional origin ${String(t.Origin)} is not simulated yet`;
  }
  if (kind === 'TTargetCardXMost' && t.TargetMode !== 'LeftMostCard' && t.TargetMode !== 'RightMostCard') {
    return `leftmost or rightmost mode ${String(t.TargetMode)} is not simulated yet`;
  }
  if (
    (kind === 'TTargetCardSection' || kind === 'TTargetCardRandom' || kind === 'TTargetCardXMost') &&
    t.TargetSection != null
  ) {
    if (!SECTIONS.has(String(t.TargetSection))) return `section ${String(t.TargetSection)} is not simulated yet`;
  }
  const problem = conditionProblem(t.Conditions);
  if (problem) return problem;
  // Self, the trigger's Items and neighbours give too few Items to compare.
  const conditions = t.Conditions as Json | null;
  const parts =
    conditions?.$type === 'TCardConditionalAnd' ? list(conditions.Conditions) : conditions ? [conditions] : [];
  if (parts.some((part) => EXTREMES.has(String(part.$type))) && !COMPARING_TARGETS.has(kind)) {
    return '"the most" or "the least" is only simulated on a section, random or leftmost/rightmost target';
  }
  return null;
}

export function valueProblem(value: unknown): string | null {
  const v = value as Json | null;
  if (!v) return null;
  const type = String(v.$type);
  if (!VALUES.has(type)) return `value ${type} is not simulated yet`;
  if (type === 'TReferenceValueCardTagCount' && v.Distinct !== true) {
    return 'counting Types other than once each is not simulated yet';
  }
  if (
    type === 'TReferenceValueCardAttribute' ||
    type === 'TReferenceValueCardAttributeUnscaled' ||
    type === 'TReferenceValueCardAttributeAggregate'
  ) {
    if (!isReadAttribute(v.AttributeType)) return `attribute ${String(v.AttributeType)} is not simulated yet`;
  }
  if (type === 'TReferenceValuePlayerAttribute' && !(String(v.AttributeType) in PLAYER_ATTRIBUTES)) {
    return `player attribute ${String(v.AttributeType)} is not simulated yet`;
  }
  if (type !== 'TFixedValue' && type !== 'TReferenceValuePlayerAttribute') {
    const problem = targetProblem(v.Target, true);
    if (problem) return problem;
  }
  if (type === 'TReferenceValuePlayerAttribute') {
    const problem = targetProblem(v.Target, false);
    if (problem) return problem;
  }
  const modifier = v.Modifier as Json | null;
  return modifier ? valueProblem(modifier.Value) : null;
}

/** The day of the run, and the encounter, which in a Fight is the Fight itself. */
const RUN_CONDITIONS = new Set(['TRunConditionalCurrentDay', 'TRunConditionalCurrentEncounter']);

export function prerequisiteProblem(prerequisite: unknown): string | null {
  const p = prerequisite as Json;
  const type = String(p.$type);
  if (type === 'TPrerequisiteCardCount') return targetProblem(p.Subject, true);
  if (type === 'TPrerequisitePlayer') return targetProblem(p.Subject, false);
  if (type === 'TPrerequisiteRun') {
    const run = String((p.Conditions as Json | null)?.$type);
    return RUN_CONDITIONS.has(run) ? null : `run condition ${run} is not simulated yet`;
  }
  return `prerequisite ${type} is not simulated yet`;
}

// ---- Reading during the Fight ------------------------------------------------------------------------------------

export function matches(condition: unknown, card: CardView, scope: Scope): boolean {
  const c = condition as Json | null;
  if (!c) return true;
  const result = test(c, card, scope);
  return c.IsNot === true ? !result : result;
}

function test(c: Json, card: CardView, scope: Scope): boolean {
  switch (c.$type) {
    case 'TCardConditionalAnd':
      return list(c.Conditions).every((inner) => matches(inner, card, scope));
    case 'TCardConditionalOr':
      return list(c.Conditions).some((inner) => matches(inner, card, scope));
    case 'TCardConditionalAttribute': {
      const against = resolveValue(c.ComparisonValue, scope) ?? 0;
      return compare(attributeOf(card, String(c.Attribute)), c.ComparisonOperator, against);
    }
    case 'TCardConditionalTag':
    case 'TCardConditionalHiddenTag': {
      const have = c.$type === 'TCardConditionalTag' ? card.tags : card.hiddenTags;
      const wanted = list(c.Tags) as unknown as string[];
      if (c.Operator === 'All') return wanted.every((tag) => have.includes(tag));
      if (c.Operator === 'None') return !wanted.some((tag) => have.includes(tag));
      return wanted.some((tag) => have.includes(tag));
    }
    case 'TCardConditionalSize':
      return (list(c.Sizes) as unknown as string[]).includes(card.size);
    case 'TCardConditionalTier':
      return (list(c.Tiers) as unknown as string[]).includes(card.tier);
    case 'TCardConditionalId':
      return card.templateId === c.Id;
    case 'TCardConditionalHasEnchantment':
      // No Enchantment named means none: "a non-Enchanted item" (Bedazzler), and turned around "an Enchanted item"
      // (Covetous Raven).
      return card.enchantment === (c.Enchantment ?? null);
    case 'TCardConditionalEnchantmentEligible':
      // An Item whose Enchantments the Fight wasn't given counts as able; Enchanting it is then reported.
      return card.enchantable == null || card.enchantable.includes(String(c.Enchantment));
    case 'TCardConditionalPlayerHero': {
      // Compared with the hero of the player whose ability it is; a Common Item is neither theirs nor another
      // Hero's (owner).
      const hero = scope.runs?.[scope.source.side].hero;
      const heroes = card.heroes ?? [];
      if (hero == null) return false;
      return c.IsSameAsPlayerHero === true
        ? heroes.includes(hero)
        : heroes.length > 0 && !heroes.includes(hero) && !heroes.includes('Common');
    }
    case 'TCardConditionalCanCrit':
      return card.canCrit;
    case 'TCardConditionalTriggerSource':
      // Only where a trigger names its Item (fight.ts reports the rest).
      return scope.triggerSource !== undefined && card === scope.triggerSource;
    default:
      return false;
  }
}

function playerMatches(condition: unknown, player: PlayerView, scope: Scope): boolean {
  const c = condition as Json | null;
  if (!c) return true;
  const field = PLAYER_ATTRIBUTES[String(c.Attribute)];
  const result =
    field !== undefined && compare(player[field], c.ComparisonOperator, resolveValue(c.ComparisonValue, scope) ?? 0);
  return c.IsNot === true ? !result : result;
}

const other = (side: Side): Side => (side === 'player' ? 'enemy' : 'player');

/** The players a player target picks, relative to the source card's owner. */
export function pickPlayers(target: unknown, scope: Scope, fallback: 'Self' | 'Opponent'): Side[] {
  const t = target as Json | null;
  const own = scope.source.side;
  const sides: Side[] =
    t?.$type === 'TTargetPlayerAbsolute'
      ? [own]
      : (t ? String(t.TargetMode) : fallback) === 'Both'
        ? [own, other(own)]
        : [(t ? String(t.TargetMode) : fallback) === 'Opponent' ? other(own) : own];
  return t?.Conditions ? sides.filter((side) => playerMatches(t.Conditions, scope.players[side], scope)) : sides;
}

/**
 * The Item a positional target counts from: the source, or the Item its trigger named (data: Beast Call, "Haste a
 * Friend and items adjacent to it"). Undefined when that Item is not there to count from.
 */
export function originOf(target: unknown, scope: Scope): CardView | undefined {
  const origin = ((target ?? {}) as Json).Origin;
  if (origin !== 'TriggerSource' && origin !== 'TriggerTarget') return scope.source;
  const named = origin === 'TriggerSource' ? scope.triggerSource : scope.triggerTarget;
  return named !== undefined && scope.cards.includes(named) ? named : undefined;
}

/**
 * The cards a card target picks; `count` limits a random pick, and `eligible` drops cards the action can't affect
 * before a random pick is drawn. Stash sections count as the Board in a Fight.
 */
export function pickCards(
  target: unknown,
  scope: Scope,
  count = 1,
  eligible?: (card: CardView) => boolean,
): CardView[] {
  const t = (target ?? { $type: 'TTargetCardSelf' }) as Json;
  const source = scope.source;
  // An Item "the most" picks that the action can't affect is still the one it picks, not the next (assumed).
  const kept = (cards: CardView[]) => keepConditions(t.Conditions, cards, scope);
  const keep = (cards: CardView[]) => kept(cards).filter((card) => eligible === undefined || eligible(card));
  const kind = String(t.$type);
  if (kind === 'TTargetCardSelf') return keep([source]);
  if (kind === 'TTargetCardTriggerSource' || kind === 'TTargetCardTriggerTarget') {
    const named = kind === 'TTargetCardTriggerSource' ? scope.triggerSource : scope.triggerTarget;
    return named !== undefined && scope.cards.includes(named) ? keep([named]) : [];
  }
  const mine = scope.cards.filter((c) => c.side === source.side);
  if (kind === 'TTargetCardPositional') {
    const origin = originOf(t, scope);
    if (origin === undefined) return [];
    const theirs = scope.cards.filter((c) => c.side === origin.side);
    const start = origin.socket;
    const end = start + origin.width;
    const left = theirs.filter((c) => c.socket + c.width === start);
    const right = theirs.filter((c) => c.socket === end);
    const mode = String(t.TargetMode);
    const picked =
      mode === 'LeftCard'
        ? left
        : mode === 'RightCard'
          ? right
          : mode === 'Neighbor'
            ? [...left, ...right]
            : mode === 'AllLeftCards'
              ? theirs.filter((c) => c.socket < start)
              : theirs.filter((c) => c.socket >= end);
    return keep(t.IncludeOrigin === true ? [origin, ...picked] : picked);
  }
  const section = String(t.TargetSection ?? 'OpponentHand');
  let pool: CardView[];
  if (section === 'SelfStash') pool = [];
  else if (section === 'SelfNeighbors') {
    pool = mine.filter((c) => c.socket + c.width === source.socket || c.socket === source.socket + source.width);
  } else if (section.startsWith('Self')) pool = [...mine];
  else if (section.startsWith('Opponent')) pool = scope.cards.filter((c) => c.side !== source.side);
  else pool = [...scope.cards];
  if (t.ExcludeSelf === true) pool = pool.filter((c) => c !== source);
  if (kind === 'TTargetCardXMost') {
    // The leftmost or rightmost of the Items its conditions keep (data: Fruit Press, "Destroy your leftmost Food");
    // one the action can't affect is still the one it picks, not the next (assumed).
    const sided = kept(pool);
    const sign = t.TargetMode === 'RightMostCard' ? -1 : 1;
    const [extreme] = sided.sort((a, b) => sign * (a.socket - b.socket));
    return extreme !== undefined && (eligible === undefined || eligible(extreme)) ? [extreme] : [];
  }
  pool = keep(pool);
  if (kind === 'TTargetCardSection') return pool;
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(scope.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j] as CardView, pool[i] as CardView];
  }
  return pool.slice(0, Math.max(0, Math.floor(count)));
}

/** Whether a value reads a card attribute with no target, so differs for each Item it changes. */
export function readsEach(value: unknown): boolean {
  const v = value as Json | null;
  if (!v) return false;
  const card = v.$type === 'TReferenceValueCardAttribute' || v.$type === 'TReferenceValueCardAttributeUnscaled';
  return (card && v.Target == null) || readsEach((v.Modifier as Json | null)?.Value);
}

/**
 * The cards a target's conditions keep. "The most" or "the least" in them (`Highest`, `Lowest`, `SizeLargest`,
 * `SizeSmallest`) is judged among the cards the other conditions keep (data: Jammer, "the fastest enemy item", is the
 * least cooldown among Items with one), and counts only cards with some of the attribute (data: Spices, "your weakest
 * Weapon's Damage", names no Weapon); every card tied for it is kept (assumed).
 */
function keepConditions(conditions: unknown, cards: CardView[], scope: Scope): CardView[] {
  const c = conditions as Json | null;
  const parts = c?.$type === 'TCardConditionalAnd' && c.IsNot !== true ? list(c.Conditions) : c ? [c] : [];
  const extremes = parts.filter((part) => EXTREMES.has(String(part.$type)));
  if (extremes.length === 0) return cards.filter((card) => matches(conditions, card, scope));
  let kept = cards.filter((card) =>
    parts.every((part) => EXTREMES.has(String(part.$type)) || matches(part, card, scope)),
  );
  for (const extreme of extremes) {
    const type = String(extreme.$type);
    const bySize = type === 'TCardConditionalSizeLargest' || type === 'TCardConditionalSizeSmallest';
    const measure = (card: CardView) => (bySize ? card.width : attributeOf(card, String(extreme.AttributeType)));
    const most = type === 'TCardConditionalAttributeHighest' || type === 'TCardConditionalSizeLargest';
    const measured = bySize ? kept : kept.filter((card) => measure(card) > 0);
    const best = measured.reduce(
      (at, card) => (most ? Math.max(at, measure(card)) : Math.min(at, measure(card))),
      most ? -Infinity : Infinity,
    );
    kept = measured.filter((card) => measure(card) === best);
  }
  return kept;
}

export function prerequisitesHold(prerequisites: unknown, scope: Scope): boolean {
  return list(prerequisites).every((p) => {
    if (p.$type === 'TPrerequisiteCardCount') {
      return compare(pickCards(p.Subject, scope, Number.POSITIVE_INFINITY).length, p.Comparison, Number(p.Amount ?? 0));
    }
    if (p.$type === 'TPrerequisitePlayer') {
      return pickPlayers(p.Subject, scope, 'Self').length > 0;
    }
    if (p.$type === 'TPrerequisiteRun') {
      // "For each day of the run" (Coral Armor). Another encounter (Galactic Translator's Merchant) never holds: a
      // Fight is its own encounter.
      const run = p.Conditions as Json | null;
      const day = scope.runs?.[scope.source.side].day;
      if (run?.$type !== 'TRunConditionalCurrentDay' || day == null) return false;
      return compare(day, run.ComparisonOperator, Number(run.CurrentDay ?? 0));
    }
    return false;
  });
}

/** A value read in the Fight: fixed, or from cards and players as they are now. Null when it can't be read. */
export function resolveValue(value: unknown, scope: Scope): number | null {
  const v = value as Json | null;
  if (!v) return null;
  let amount: number;
  switch (v.$type) {
    case 'TFixedValue':
      return Number(v.Value ?? 0);
    // "Unscaled" reads the attribute as it is now, what auras add included (owner ruling: Atlas Stone, "double this
    // item's Damage").
    case 'TReferenceValueCardAttribute':
    case 'TReferenceValueCardAttributeUnscaled': {
      // No target is the Item being changed (data: Eagle Sigil, "your items gain Damage equal to their Crit Chance"),
      // or the Item itself where nothing is.
      const [card] = v.Target == null && scope.changing ? [scope.changing] : pickCards(v.Target, scope, 1);
      amount = card ? attributeOf(card, String(v.AttributeType)) : Number(v.DefaultValue ?? 0);
      break;
    }
    case 'TReferenceValueCardAttributeAggregate':
      amount = pickCards(v.Target, scope, Number.POSITIVE_INFINITY).reduce(
        (sum, card) => sum + attributeOf(card, String(v.AttributeType)),
        0,
      );
      break;
    case 'TReferenceValueCardCount':
      amount = pickCards(v.Target, scope, Number.POSITIVE_INFINITY).length;
      break;
    case 'TReferenceValueCardTagCount':
      // Each Type once, however many of the Items have it (data: every count in the game is `Distinct`).
      amount = new Set(pickCards(v.Target, scope, Number.POSITIVE_INFINITY).flatMap((c) => c.tags)).size;
      break;
    case 'TReferenceValueUniqueCardCount':
      amount = new Set(pickCards(v.Target, scope, Number.POSITIVE_INFINITY).map((c) => c.templateId)).size;
      break;
    case 'TReferenceValueAttributeChange':
      if (scope.change === undefined) return null;
      amount = scope.change;
      break;
    case 'TReferenceValuePlayerAttribute': {
      const [side] = pickPlayers(v.Target, scope, 'Self');
      const field = PLAYER_ATTRIBUTES[String(v.AttributeType)];
      amount = side && field ? scope.players[side][field] : Number(v.DefaultValue ?? 0);
      break;
    }
    default:
      return null;
  }
  const modifier = v.Modifier as Json | null;
  if (modifier) {
    const by = resolveValue(modifier.Value, scope);
    if (by === null) return null;
    if (modifier.ModifyMode === 'Multiply') amount *= by;
    else if (modifier.ModifyMode === 'Add') amount += by;
    else if (modifier.ModifyMode === 'Subtract') amount -= by;
    else if (modifier.ModifyMode === 'Divide' && by !== 0) amount /= by;
    else return null;
    if (modifier.ShouldRound === true) amount = Math.round(amount);
  }
  return amount;
}
