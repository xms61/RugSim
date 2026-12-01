// Reading a card's numbers the way the game shows them (docs/GAME_DATA.md: tiers, default amounts, placeholders).
import { AMOUNT_BY_ACTION, resolveOwnValue, TARGETS_BY_ACTION } from '../engine/values.ts';
import type { Card, Tier } from './gameData.ts';

export const TIER_ORDER: readonly Tier[] = ['Bronze', 'Silver', 'Gold', 'Diamond', 'Legendary'];

export type Fx = 'damage' | 'burn' | 'poison' | 'shield' | 'heal' | 'regen';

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

type Json = Record<string, unknown>;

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
      if (action.TargetCount != null) return show(resolveOwnValue(action.TargetCount, attributes), false);
      const attribute = TARGETS_BY_ACTION[type];
      return show(attribute ? attributes[attribute] : undefined, false);
    }
    const defaultAttribute = AMOUNT_BY_ACTION[type];
    const inMs = MILLISECOND_ATTRIBUTES.has(defaultAttribute ?? String(action.AttributeType));
    const own = action.Value ?? action.ReferenceValue;
    if (own != null) return show(resolveOwnValue(own, attributes), inMs);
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
