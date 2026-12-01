// A Build as the Workspace edits and saves it: Items on Board sockets, each at a tier.
import { availableTiers } from '../data/cards.ts';
import type { Card, Tier } from '../data/gameData.ts';
import {
  canPlace,
  firstFreeSocket,
  insertAt,
  moveTo,
  type Placement,
  place,
  swapWithNeighbour,
} from '../engine/board.ts';

export interface BuildItem {
  /** Tells apart two copies of the same Item. */
  key: string;
  itemId: string;
  socket: number;
  tier: Tier;
}

export interface Build {
  name: string;
  items: BuildItem[];
}

const WIDTH: Record<Card['size'], number> = { Small: 1, Medium: 2, Large: 3 };

export function widthOf(card: Card): number {
  return WIDTH[card.size] ?? 1;
}

export function placementsOf(build: Build, cards: ReadonlyMap<string, Card>): Placement[] {
  return build.items.flatMap((item) => {
    const card = cards.get(item.itemId);
    return card ? [{ id: item.key, socket: item.socket, width: widthOf(card) }] : [];
  });
}

function tierFor(card: Card, wanted: unknown): Tier {
  const tiers = availableTiers(card);
  return tiers.includes(wanted as Tier) ? (wanted as Tier) : card.startingTier;
}

/** A Build from what the browser saved, keeping only Items that still exist and fit. */
export function restoreBuild(saved: string | null, cards: ReadonlyMap<string, Card>): Build {
  const empty: Build = { name: 'New Build', items: [] };
  if (!saved) return empty;
  let raw: unknown;
  try {
    raw = JSON.parse(saved);
  } catch {
    return empty;
  }
  const value = raw as { name?: unknown; items?: unknown };
  const build: Build = { name: typeof value.name === 'string' ? value.name : empty.name, items: [] };
  let placements: Placement[] = [];
  for (const entry of Array.isArray(value.items) ? value.items : []) {
    const item = entry as Partial<BuildItem>;
    const card = item.itemId ? cards.get(item.itemId) : undefined;
    if (!card || typeof item.key !== 'string' || typeof item.socket !== 'number') continue;
    if (!canPlace(placements, item.socket, widthOf(card))) continue;
    placements = place(placements, { id: item.key, socket: item.socket, width: widthOf(card) });
    build.items.push({ key: item.key, itemId: card.id, socket: item.socket, tier: tierFor(card, item.tier) });
  }
  return build;
}

/** The Build with one more Item at its starting tier, at `socket` or in the leftmost gap that fits. */
export function addItem(
  build: Build,
  cards: ReadonlyMap<string, Card>,
  itemId: string,
  key: string,
  socket?: number,
): Build {
  const card = cards.get(itemId);
  if (!card) throw new Error(`Unknown Item ${itemId}; run npm run import-data again if the game was updated`);
  const width = widthOf(card);
  const at = socket ?? firstFreeSocket(placementsOf(build, cards), width);
  if (at === null || !canPlace(placementsOf(build, cards), at, width)) {
    throw new RangeError(`No room for ${card.name}: it needs ${width} free sockets side by side`);
  }
  const items = [...build.items, { key, itemId, socket: at, tier: card.startingTier }];
  return { ...build, items: items.sort((a, b) => a.socket - b.socket) };
}

function withSockets(build: Build, placements: readonly Placement[]): Build {
  const sockets = new Map(placements.map((p) => [p.id, p.socket]));
  return {
    ...build,
    items: build.items
      .map((item) => ({ ...item, socket: sockets.get(item.key) ?? item.socket }))
      .sort((a, b) => a.socket - b.socket),
  };
}

/** Drops an Item at a socket: it moves into free sockets, or takes its place among the others (insertAt). */
export function moveItem(build: Build, cards: ReadonlyMap<string, Card>, key: string, socket: number): Build {
  return withSockets(build, insertAt(placementsOf(build, cards), key, socket));
}

/** The arrow-key move: one socket into free space, or past the Item it touches on that side. */
export function nudgeItem(build: Build, cards: ReadonlyMap<string, Card>, key: string, side: 'left' | 'right'): Build {
  const placements = placementsOf(build, cards);
  const item = placements.find((p) => p.id === key);
  if (!item) return build;
  const step = moveTo(placements, key, item.socket + (side === 'right' ? 1 : -1));
  const moved = step.some((p) => p.id === key && p.socket !== item.socket)
    ? step
    : swapWithNeighbour(placements, key, side);
  return withSockets(build, moved);
}
