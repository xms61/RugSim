// Reading a card's numbers the way the game shows them (docs/GAME_DATA.md: tiers, default amounts, placeholders).
import type { Card, Tier } from './gameData.ts';

export const TIER_ORDER: readonly Tier[] = ['Bronze', 'Silver', 'Gold', 'Diamond', 'Legendary'];

export type Fx = 'damage' | 'burn' | 'poison' | 'shield' | 'heal' | 'regen';

/** The attribute each action uses when it names no amount of its own. */
const AMOUNT_BY_ACTION: Record<string, string> = {
  TActionPlayerDamage: 'DamageAmount',
  TActionPlayerHeal: 'HealAmount',
  TActionPlayerShieldApply: 'ShieldApplyAmount',
  TActionPlayerBurnApply: 'BurnApplyAmount',
  TActionPlayerBurnRemove: 'BurnRemoveAmount',
  TActionPlayerPoisonApply: 'PoisonApplyAmount',
  TActionPlayerPoisonRemove: 'PoisonRemoveAmount',
  TActionPlayerRegenApply: 'RegenApplyAmount',
  TActionPlayerRageApply: 'RageApplyAmount',
  TActionPlayerTempoApply: 'TempoApplyAmount',
  TActionCardHaste: 'HasteAmount',
  TActionCardSlow: 'SlowAmount',
  TActionCardFreeze: 'FreezeAmount',
  TActionCardCharge: 'ChargeAmount',
  TActionCardReload: 'ReloadAmount',
};

/** Attributes the game stores in milliseconds (docs/GAME_DATA.md, "Attributes and their units"). */
const MILLISECOND_ATTRIBUTES = new Set([
  'CooldownMax',
  'FlatCooldownReduction',
  'HasteAmount',
  'SlowAmount',
  'FreezeAmount',
  'ChargeAmount',
]);

const FX_ATTRIBUTES: [Fx, string][] = [
  ['damage', 'DamageAmount'],
  ['burn', 'BurnApplyAmount'],
  ['poison', 'PoisonApplyAmount'],
  ['shield', 'ShieldApplyAmount'],
  ['heal', 'HealAmount'],
  ['regen', 'RegenApplyAmount'],
];

/** The tiers this card has, lowest first. */
export function availableTiers(card: Card): Tier[] {
  return TIER_ORDER.filter((tier) => tier in card.tiers);
}

/** The card's attributes at a tier: the starting tier's, overwritten in order by each later tier up to this one. */
export function attributesAt(card: Card, tier: Tier): Record<string, number> {
  const result: Record<string, number> = {};
  for (const t of availableTiers(card)) {
    Object.assign(result, card.tiers[t]?.attributes);
    if (t === tier) break;
  }
  return result;
}

function seconds(ms: number): string {
  return String(Math.round(ms / 100) / 10);
}

/** The attribute holding how many cards an action picks when it names no count of its own. */
const TARGETS_BY_ACTION: Record<string, string> = {
  TActionCardHaste: 'HasteTargets',
  TActionCardSlow: 'SlowTargets',
  TActionCardFreeze: 'FreezeTargets',
  TActionCardCharge: 'ChargeTargets',
  TActionCardReload: 'ReloadTargets',
  TActionCardFlyingStart: 'FlyingTargets',
  TActionCardDisable: 'DisableTargets',
  TActionCardDestroy: 'DestroyTargets',
  TActionCardForceUse: 'ForceUseTargets',
  TActionCardEnchant: 'EnchantTargets',
  TActionCardUpgrade: 'UpgradeTargets',
  TActionCardTransform: 'TransformTargets',
};

type Json = Record<string, unknown>;

/**
 * A value the card fixes by itself: a `TFixedValue`, or one of its own attributes (target null or the card itself),
 * after its modifier. Null when it depends on other cards or the Fight.
 */
function resolveValue(value: unknown, attributes: Record<string, number>): number | null {
  const v = value as Json | null;
  if (!v) return null;
  if (v.$type === 'TFixedValue') return Number(v.Value ?? 0);
  if (v.$type !== 'TReferenceValueCardAttribute') return null;
  const target = v.Target as Json | null;
  if (target && (target.$type !== 'TTargetCardSelf' || target.Conditions != null)) return null;
  let amount = attributes[String(v.AttributeType)] ?? Number(v.DefaultValue ?? 0);
  const modifier = v.Modifier as Json | null;
  if (modifier) {
    const by = resolveValue(modifier.Value, attributes);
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

function show(amount: number | null | undefined, inMilliseconds: boolean): string {
  if (amount === null || amount === undefined || !Number.isFinite(amount)) return '?';
  return inMilliseconds ? seconds(amount) : String(amount);
}

/**
 * A tooltip line with its placeholders filled the way the game fills them: `{ability.N}` and `{aura.N}` from the
 * action's own value or, with none, the attribute its kind of action uses; `{ability.N.targets}` from its target
 * count; `{custom_N}` from that counter. A number that depends on other Items or the Fight shows as `?`.
 */
export function fillTooltip(card: Card, tier: Tier, text: string): string {
  const attributes = attributesAt(card, tier);
  return text.replace(/\{([^}]+)\}/g, (_match, key: string) => {
    const custom = /^custom_(\d+)$/i.exec(key);
    if (custom) return show(attributes[`Custom_${custom[1]}`], false);
    const ref = /^(ability|aura)\.([^.]+)(\.targets)?$/.exec(key);
    if (!ref) return '?';
    const [, kind, id = '', targets] = ref;
    const source = kind === 'ability' ? card.abilities[id] : card.auras[id];
    const action = (source as { Action?: Json } | undefined)?.Action;
    if (!action) return '?';
    const type = String(action.$type);
    if (targets) {
      if (action.TargetCount != null) return show(resolveValue(action.TargetCount, attributes), false);
      const attribute = TARGETS_BY_ACTION[type];
      return show(attribute ? attributes[attribute] : undefined, false);
    }
    const defaultAttribute = AMOUNT_BY_ACTION[type];
    const inMs = MILLISECOND_ATTRIBUTES.has(defaultAttribute ?? String(action.AttributeType));
    const own = action.Value ?? action.ReferenceValue;
    if (own != null) return show(resolveValue(own, attributes), inMs);
    return show(defaultAttribute ? attributes[defaultAttribute] : undefined, inMs);
  });
}

/** The first effect an Item deals, shown on its tile. */
export function mainEffect(attributes: Record<string, number>): { fx: Fx; amount: number } | null {
  for (const [fx, attribute] of FX_ATTRIBUTES) {
    const amount = attributes[attribute];
    if (amount !== undefined && amount > 0) return { fx, amount };
  }
  return null;
}
