import { attributesAt, availableTiers, fillTooltip } from '../data/cards.ts';
import type { Card, Tier } from '../data/gameData.ts';
import { formatSeconds } from '../engine/time.ts';
import type { BuildItem } from './build.ts';

const TIME_ATTRIBUTES = new Set(['CooldownMax', 'HasteAmount', 'SlowAmount', 'FreezeAmount', 'ChargeAmount']);

/** Readable names for the attributes players look at; others show their game name. */
const ATTRIBUTE_NAMES: Record<string, string> = {
  CooldownMax: 'Cooldown',
  DamageAmount: 'Damage',
  BurnApplyAmount: 'Burn',
  PoisonApplyAmount: 'Poison',
  ShieldApplyAmount: 'Shield',
  HealAmount: 'Heal',
  RegenApplyAmount: 'Regen',
  CritChance: 'Crit chance %',
  Multicast: 'Multicast',
  HasteAmount: 'Haste',
  SlowAmount: 'Slow',
  FreezeAmount: 'Freeze',
  ChargeAmount: 'Charge',
  AmmoMax: 'Ammo',
};

interface InspectorProps {
  card: Card | undefined;
  item: BuildItem | undefined;
  onTier: (tier: Tier) => void;
  onRemove: () => void;
}

/** The selected Item: its tooltip with numbers filled in, its attributes at the chosen tier, and the tier switch. */
export function Inspector({ card, item, onTier, onRemove }: InspectorProps) {
  if (!card || !item) {
    return (
      <section className="panel inspector" aria-labelledby="inspector-heading">
        <h2 id="inspector-heading" className="h">
          Item
        </h2>
        <p className="caption" style={{ margin: 0 }}>
          Select an Item on the Board to see its tooltip, change its tier or remove it.
        </p>
      </section>
    );
  }
  const attributes = attributesAt(card, item.tier);
  const shown = Object.entries(attributes).filter(([name]) => name in ATTRIBUTE_NAMES);
  return (
    <section className="panel inspector" aria-labelledby="inspector-heading">
      <div className="panel-head">
        <h2 id="inspector-heading" className="h" style={{ fontSize: 20, lineHeight: '26px' }}>
          {card.name}
        </h2>
        <span className="caption">
          {[card.heroes.join(', '), card.size, ...card.tags].filter(Boolean).join(' · ')} · socket {item.socket + 1}
        </span>
      </div>
      <fieldset className="field plain">
        <legend className="label">Tier</legend>
        <div className="seg">
          {availableTiers(card).map((tier) => (
            <button key={tier} type="button" aria-pressed={item.tier === tier} onClick={() => onTier(tier)}>
              {tier}
            </button>
          ))}
        </div>
      </fieldset>
      {card.tooltips.length > 0 && (
        <div className="tooltip">
          <span className="label">Tooltip</span>
          {card.tooltips.map((tip) => (
            <span key={`${tip.type}-${tip.text}`}>{fillTooltip(card, item.tier, tip.text)}</span>
          ))}
          <span className="caption">
            A ? stands for a number that depends on other Items, the Fight, or the run outside Fights.
          </span>
        </div>
      )}
      {shown.length > 0 && (
        <div className="stats">
          {shown.map(([name, value]) => (
            <div key={name}>
              <div className="caption">{ATTRIBUTE_NAMES[name]}</div>
              <div style={{ fontSize: 18, lineHeight: '24px', fontWeight: 600 }}>
                {TIME_ATTRIBUTES.has(name) ? formatSeconds(value) : value}
              </div>
            </div>
          ))}
        </div>
      )}
      <div>
        <button type="button" className="btn" onClick={onRemove}>
          Remove from Board
        </button>
      </div>
    </section>
  );
}
