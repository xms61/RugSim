import { describe, expect, it } from 'vitest';
import type { Card } from '../data/gameData.ts';
import { addItem, type Build, moveItem, nudgeItem, placementsOf, restoreBuild } from './build.ts';

function card(id: string, size: Card['size'], tiers: Card['startingTier'][] = ['Bronze']): Card {
  return {
    id,
    internalName: id,
    name: id,
    size,
    heroes: [],
    tags: [],
    hiddenTags: [],
    startingTier: tiers[0] ?? 'Bronze',
    tiers: Object.fromEntries(tiers.map((t) => [t, { attributes: {}, abilityIds: [], auraIds: [], tooltipIds: [] }])),
    abilities: {},
    auras: {},
    enchantments: {},
    tooltips: [],
    spawning: 'Always',
    gainsTypesInRun: false,
    givesTypesInRun: false,
  };
}

const cards = new Map([
  ['katana', card('katana', 'Medium', ['Bronze', 'Silver'])],
  ['ballista', card('ballista', 'Large', ['Gold'])],
  ['fang', card('fang', 'Small')],
]);

describe('restoreBuild', () => {
  it('starts an empty Build when nothing valid was saved', () => {
    expect(restoreBuild(null, cards)).toEqual({ name: 'New Build', items: [] });
    expect(restoreBuild('{oops', cards)).toEqual({ name: 'New Build', items: [] });
  });

  it('keeps Items that exist and fit, at a tier they have, and drops the rest', () => {
    const saved = JSON.stringify({
      name: 'Katana tempo',
      items: [
        { key: 'a', itemId: 'katana', socket: 0, tier: 'Silver' },
        { key: 'b', itemId: 'gone', socket: 3, tier: 'Bronze' },
        { key: 'c', itemId: 'fang', socket: 1, tier: 'Bronze' },
        { key: 'd', itemId: 'ballista', socket: 4, tier: 'Bronze' },
      ],
    });
    expect(restoreBuild(saved, cards)).toEqual({
      name: 'Katana tempo',
      items: [
        { key: 'a', itemId: 'katana', socket: 0, tier: 'Silver' },
        { key: 'd', itemId: 'ballista', socket: 4, tier: 'Gold' },
      ],
    });
  });
});

describe('addItem', () => {
  const empty: Build = { name: 'B', items: [] };

  it('puts an Item at its starting tier in the leftmost gap that fits, or where it is dropped', () => {
    const one = addItem(empty, cards, 'ballista', 'x1');
    expect(one.items).toEqual([{ key: 'x1', itemId: 'ballista', socket: 0, tier: 'Gold' }]);
    const two = addItem(one, cards, 'fang', 'x2', 9);
    expect(placementsOf(two, cards)).toEqual([
      { id: 'x1', socket: 0, width: 3 },
      { id: 'x2', socket: 9, width: 1 },
    ]);
  });

  it('says why an Item does not fit', () => {
    const full: Build = {
      name: 'B',
      items: [0, 3, 6].map((s, i) => ({ key: `k${i}`, itemId: 'ballista', socket: s, tier: 'Gold' as const })),
    };
    expect(() => addItem(full, cards, 'katana', 'x')).toThrow(
      'No room for katana: it needs 2 free sockets side by side',
    );
  });
});

describe('moving Items in a Build', () => {
  const full: Build = {
    name: 'B',
    items: [
      { key: 'k1', itemId: 'katana', socket: 0, tier: 'Silver' },
      { key: 'b1', itemId: 'ballista', socket: 2, tier: 'Gold' },
      { key: 'k2', itemId: 'katana', socket: 5, tier: 'Bronze' },
      { key: 'b2', itemId: 'ballista', socket: 7, tier: 'Gold' },
    ],
  };
  const layout = (build: Build) => build.items.map((i) => `${i.key}@${i.socket}`).join(' ');

  it('reorders a full Board when an Item is dropped on another, keeping tiers', () => {
    const moved = moveItem(full, cards, 'k1', 4);
    expect(layout(moved)).toBe('b1@0 k1@3 k2@5 b2@7');
    expect(moved.items.find((i) => i.key === 'k1')?.tier).toBe('Silver');
  });

  it('nudges an Item one socket into free space, or past the neighbour it touches', () => {
    const roomy: Build = { name: 'B', items: [{ key: 'f', itemId: 'fang', socket: 4, tier: 'Bronze' }] };
    expect(layout(nudgeItem(roomy, cards, 'f', 'right'))).toBe('f@5');
    expect(layout(nudgeItem(full, cards, 'k1', 'right'))).toBe('b1@0 k1@3 k2@5 b2@7');
    expect(layout(nudgeItem(full, cards, 'b2', 'right'))).toBe(layout(full));
  });
});
