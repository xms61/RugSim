import { describe, expect, it } from 'vitest';
import type { Card } from './gameData.ts';
import { filterItems, filterOptions } from './search.ts';

function card(id: string, name: string, extra: Partial<Card> = {}): Card {
  return {
    id,
    internalName: name,
    name,
    size: 'Small',
    heroes: ['Common'],
    tags: [],
    hiddenTags: [],
    startingTier: 'Bronze',
    tiers: { Bronze: { attributes: {}, abilityIds: [], auraIds: [], tooltipIds: [] } },
    abilities: {},
    auras: {},
    enchantments: {},
    tooltips: [],
    spawning: 'Always',
    gainsTypesInRun: false,
    givesTypesInRun: false,
    ...extra,
  };
}

const items = [
  card('3', 'Torch', { heroes: ['Karnok'], tags: ['Tool'], hiddenTags: ['Burn'] }),
  card('1', 'Katana', { size: 'Medium', heroes: ['Vanessa'], tags: ['Weapon'], hiddenTags: ['Damage'] }),
  card('2', 'Ballista', {
    size: 'Large',
    heroes: ['Vanessa'],
    tags: ['Weapon'],
    startingTier: 'Gold',
    tiers: { Gold: { attributes: {}, abilityIds: [], auraIds: [], tooltipIds: [] } },
  }),
  card('4', 'Boss Katana', { tags: ['Weapon'], spawning: 'GuidOnly' }),
  card('5', '[DEBUG] Katana', { tags: ['Weapon'], spawning: 'Never' }),
];

const names = (cards: Card[]) => cards.map((c) => c.name);

describe('filterItems', () => {
  it('lists every buyable Item by name when nothing is filtered', () => {
    expect(names(filterItems(items, {}))).toEqual(['Ballista', 'Katana', 'Torch']);
  });

  it('adds special Items on request and never shows test Items', () => {
    expect(names(filterItems(items, { query: 'katana', special: true }))).toEqual(['Boss Katana', 'Katana']);
  });

  it('matches the search text against names, tags and hidden tags, ignoring case', () => {
    expect(names(filterItems(items, { query: 'kat' }))).toEqual(['Katana']);
    expect(names(filterItems(items, { query: 'weapon' }))).toEqual(['Ballista', 'Katana']);
    expect(names(filterItems(items, { query: 'BURN' }))).toEqual(['Torch']);
  });

  it('filters by hero, size, a tier the Item has, and tag', () => {
    expect(names(filterItems(items, { hero: 'Vanessa' }))).toEqual(['Ballista', 'Katana']);
    expect(names(filterItems(items, { size: 'Large' }))).toEqual(['Ballista']);
    expect(names(filterItems(items, { tier: 'Gold' }))).toEqual(['Ballista']);
    expect(names(filterItems(items, { tag: 'Damage' }))).toEqual(['Katana']);
    expect(names(filterItems(items, { hero: 'Vanessa', size: 'Medium', query: 'k' }))).toEqual(['Katana']);
  });
});

describe('filterOptions', () => {
  it('lists the heroes and tags of every Item that can be shown, sorted, for the filter menus', () => {
    expect(filterOptions(items)).toEqual({
      heroes: ['Common', 'Karnok', 'Vanessa'],
      tags: ['Burn', 'Damage', 'Tool', 'Weapon'],
    });
  });
});
