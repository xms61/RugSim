import type { Card, Size, Tier } from './gameData.ts';

export interface ItemFilter {
  query?: string;
  hero?: string;
  size?: Size;
  /** Keep Items that can be this tier. */
  tier?: Tier;
  /** A visible tag (Weapon) or hidden tag (Burn). */
  tag?: string;
  /** Also show Items that only come from Monsters, quests or other Items. The game's test cards never show. */
  special?: boolean;
}

function isShown(card: Card, special: boolean): boolean {
  return card.spawning === 'Always' || (special && card.spawning === 'GuidOnly');
}

function matchesQuery(card: Card, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (q === '') return true;
  return [card.name, ...card.tags, ...card.hiddenTags].some((text) => text.toLowerCase().includes(q));
}

/** The Items that pass every filter given, sorted by name. */
export function filterItems(items: readonly Card[], filter: ItemFilter): Card[] {
  return items
    .filter(
      (card) =>
        isShown(card, filter.special ?? false) &&
        matchesQuery(card, filter.query ?? '') &&
        (!filter.hero || card.heroes.includes(filter.hero)) &&
        (!filter.size || card.size === filter.size) &&
        (!filter.tier || filter.tier in card.tiers) &&
        (!filter.tag || card.tags.includes(filter.tag) || card.hiddenTags.includes(filter.tag)),
    )
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** The heroes and tags the Items use, sorted, for the browser's filter menus. */
export function filterOptions(items: readonly Card[]): { heroes: string[]; tags: string[] } {
  const heroes = new Set<string>();
  const tags = new Set<string>();
  for (const card of items.filter((c) => isShown(c, true))) {
    for (const hero of card.heroes) heroes.add(hero);
    for (const tag of [...card.tags, ...card.hiddenTags]) tags.add(tag);
  }
  const sorted = (set: Set<string>) => [...set].sort((a, b) => a.localeCompare(b));
  return { heroes: sorted(heroes), tags: sorted(tags) };
}
