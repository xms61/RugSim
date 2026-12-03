// Reading the amounts in the game's ability JSON (docs/GAME_DATA.md, "Values").

type Json = Record<string, unknown>;

/**
 * A value a card fixes by itself: a `TFixedValue`, or one of its own attributes (no target, or the card itself with
 * no conditions), after its modifier. Null when it depends on other cards or on the Fight.
 */
export function resolveOwnValue(value: unknown, attributes: Readonly<Record<string, number>>): number | null {
  const v = value as Json | null;
  if (!v) return null;
  if (v.$type === 'TFixedValue') return Number(v.Value ?? 0);
  if (v.$type !== 'TReferenceValueCardAttribute') return null;
  const target = v.Target as Json | null;
  if (target && (target.$type !== 'TTargetCardSelf' || target.Conditions != null)) return null;
  let amount = attributes[String(v.AttributeType)] ?? Number(v.DefaultValue ?? 0);
  const modifier = v.Modifier as Json | null;
  if (modifier) {
    const by = resolveOwnValue(modifier.Value, attributes);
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

/** The attribute each action uses when it names no amount of its own. */
export const AMOUNT_BY_ACTION: Readonly<Record<string, string>> = {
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

/** The attribute holding how many cards an action picks when it names no count of its own. */
export const TARGETS_BY_ACTION: Readonly<Record<string, string>> = {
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
  TActionCardEnchantRandom: 'EnchantTargets',
  TActionCardUpgrade: 'UpgradeTargets',
  TActionCardTransform: 'TransformTargets',
};

/** The amount an action applies: its own value if it names one, else the attribute its kind of action uses. */
export function actionAmount(action: Json, attributes: Readonly<Record<string, number>>): number | null {
  const own = action.Value ?? action.ReferenceValue;
  if (own != null) return resolveOwnValue(own, attributes);
  const attribute = AMOUNT_BY_ACTION[String(action.$type)];
  return attribute === undefined ? null : (attributes[attribute] ?? null);
}

/** How many cards an action picks: its own count, else its targets attribute, else one. */
export function actionTargetCount(action: Json, attributes: Readonly<Record<string, number>>): number | null {
  if (action.TargetCount != null) return resolveOwnValue(action.TargetCount, attributes);
  const attribute = TARGETS_BY_ACTION[String(action.$type)];
  return attribute === undefined ? 1 : (attributes[attribute] ?? 1);
}
