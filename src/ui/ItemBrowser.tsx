import { useMemo, useState } from 'react';
import { attributesAt, mainEffect, TIER_ORDER } from '../data/cards.ts';
import type { Card, Size, Tier } from '../data/gameData.ts';
import { filterItems, filterOptions } from '../data/search.ts';
import { formatSeconds } from '../engine/time.ts';
import { DRAG_ITEM } from './BoardView.tsx';

const SHOWN = 200;
const SIZE_LETTER: Record<Size, string> = { Small: 'S', Medium: 'M', Large: 'L' };

interface ItemBrowserProps {
  items: readonly Card[];
  onAdd: (itemId: string) => void;
}

/** Search and filter the game's Items; click one to add it, or drag it onto a socket. */
export function ItemBrowser({ items, onAdd }: ItemBrowserProps) {
  const [query, setQuery] = useState('');
  const [hero, setHero] = useState('');
  const [size, setSize] = useState('');
  const [tier, setTier] = useState('');
  const [tag, setTag] = useState('');
  const [special, setSpecial] = useState(false);
  const options = useMemo(() => filterOptions(items), [items]);
  const total = useMemo(() => filterItems(items, { special }).length, [items, special]);
  const matches = useMemo(
    () =>
      filterItems(items, {
        query,
        hero: hero || undefined,
        size: (size || undefined) as Size | undefined,
        tier: (tier || undefined) as Tier | undefined,
        tag: tag || undefined,
        special,
      }),
    [items, query, hero, size, tier, tag, special],
  );

  return (
    <section className="panel browser" aria-labelledby="items-heading">
      <h2 id="items-heading" className="h">
        Items
      </h2>
      <div className="field">
        <label htmlFor="item-search" className="label">
          Search
        </label>
        <input
          id="item-search"
          className="input"
          type="search"
          placeholder="Name, tag or effect"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>
      <div className="filters">
        <Filter
          id="filter-hero"
          label="Hero"
          value={hero}
          onChange={setHero}
          any="All heroes"
          options={options.heroes}
        />
        <Filter
          id="filter-size"
          label="Size"
          value={size}
          onChange={setSize}
          any="Any size"
          options={['Small', 'Medium', 'Large']}
        />
        <Filter
          id="filter-tier"
          label="Tier"
          value={tier}
          onChange={setTier}
          any="Any tier"
          options={[...TIER_ORDER]}
        />
        <Filter id="filter-tag" label="Tag" value={tag} onChange={setTag} any="Any tag" options={options.tags} />
      </div>
      <label className="check">
        <input type="checkbox" checked={special} onChange={(e) => setSpecial(e.target.checked)} />
        Include special Items, from Monsters, quests or other Items
      </label>
      <span className="caption" aria-live="polite">
        {matches.length > SHOWN
          ? `First ${SHOWN} of ${matches.length} matches · narrow the search to see more`
          : `${matches.length} of ${total} Items · click to add, or drag onto a socket`}
      </span>
      <ul className="list">
        {matches.slice(0, SHOWN).map((card) => {
          const attributes = attributesAt(card, card.startingTier);
          const effect = mainEffect(attributes);
          return (
            <li key={card.id}>
              <button
                type="button"
                className="item-row"
                data-tier={card.startingTier}
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.setData(DRAG_ITEM, card.id);
                  e.dataTransfer.effectAllowed = 'copy';
                }}
                onClick={() => onAdd(card.id)}
                aria-label={`Add ${card.name}, ${card.size}, ${card.startingTier}`}
              >
                <span className="dot" />
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{card.name}</span>
                <span className="size">{SIZE_LETTER[card.size]}</span>
                <span className="cd">
                  {attributes.CooldownMax !== undefined ? formatSeconds(attributes.CooldownMax).replace(' ', '') : '—'}
                </span>
                <span className="fx" data-fx={effect?.fx} style={{ justifySelf: 'end' }}>
                  {effect ? effect.amount : ''}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

interface FilterProps {
  id: string;
  label: string;
  value: string;
  any: string;
  options: readonly string[];
  onChange: (value: string) => void;
}

function Filter({ id, label, value, any, options, onChange }: FilterProps) {
  return (
    <div className="field">
      <label htmlFor={id} className="label">
        {label}
      </label>
      <select id={id} className="input" value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">{any}</option>
        {options.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </select>
    </div>
  );
}
