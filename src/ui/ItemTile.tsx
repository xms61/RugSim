import type { DragEvent, KeyboardEvent } from 'react';
import { attributesAt, mainEffect } from '../data/cards.ts';
import type { Card, Tier } from '../data/gameData.ts';
import { formatSeconds } from '../engine/time.ts';

interface ItemTileProps {
  itemKey: string;
  card: Card;
  tier: Tier;
  socket: number;
  width: number;
  selected: boolean;
  onSelect: () => void;
  onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => void;
  onDragStart: (event: DragEvent<HTMLButtonElement>) => void;
}

/** One Item on the Board: tier border, art placeholder, name, cooldown and main effect (design system ItemTile). */
export function ItemTile({
  itemKey,
  card,
  tier,
  socket,
  width,
  selected,
  onSelect,
  onKeyDown,
  onDragStart,
}: ItemTileProps) {
  const attributes = attributesAt(card, tier);
  const effect = mainEffect(attributes);
  const cooldown = attributes.CooldownMax;
  const multicast = attributes.Multicast ?? 1;
  return (
    <button
      type="button"
      className={`tile${selected ? ' is-selected' : ''}`}
      data-tier={tier}
      data-key={itemKey}
      style={{ gridColumn: `${socket + 1} / span ${width}`, gridRow: 1 }}
      draggable
      aria-pressed={selected}
      aria-label={`${card.name}, ${tier}, socket ${socket + 1}`}
      onClick={onSelect}
      onKeyDown={onKeyDown}
      onDragStart={onDragStart}
    >
      <span className="art" aria-hidden="true">
        art
      </span>
      <span className="tile-body">
        <span className="tile-name">{card.name}</span>
        <span className="tile-stats">
          {cooldown !== undefined && <span>{formatSeconds(cooldown).replace(' ', '')}</span>}
          {effect && (
            <span className="fx" data-fx={effect.fx}>
              {effect.amount}
              {multicast > 1 ? `×${multicast}` : ''}
            </span>
          )}
        </span>
      </span>
    </button>
  );
}
