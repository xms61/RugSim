// Where Items sit on a Board: ten sockets, each Item covering 1, 2 or 3 of them (docs/GLOSSARY.md).

export const BOARD_SOCKETS = 10;

/** One Item on the Board: its leftmost socket and how many sockets it covers. */
export interface Placement {
  id: string;
  socket: number;
  width: number;
}

function covers(p: Placement, socket: number): boolean {
  return socket >= p.socket && socket < p.socket + p.width;
}

export function occupiedSockets(board: readonly Placement[]): number {
  return board.reduce((sum, p) => sum + p.width, 0);
}

export function canPlace(board: readonly Placement[], socket: number, width: number): boolean {
  if (!Number.isInteger(socket) || socket < 0 || socket + width > BOARD_SOCKETS) return false;
  for (let s = socket; s < socket + width; s++) {
    if (board.some((p) => covers(p, s))) return false;
  }
  return true;
}

/** The leftmost socket where an Item of this width fits, or null when none does. */
export function firstFreeSocket(board: readonly Placement[], width: number): number | null {
  for (let socket = 0; socket + width <= BOARD_SOCKETS; socket++) {
    if (canPlace(board, socket, width)) return socket;
  }
  return null;
}

export function place(board: readonly Placement[], item: Placement): Placement[] {
  if (!canPlace(board, item.socket, item.width)) {
    throw new RangeError(
      `Cannot place ${item.id} at socket ${item.socket}: sockets ${item.socket} to ${item.socket + item.width - 1} are taken or off the Board`,
    );
  }
  return [...board, item].sort((a, b) => a.socket - b.socket);
}

/** The Board without the Item covering this socket; unchanged when the socket is empty. */
export function removeAt(board: readonly Placement[], socket: number): Placement[] {
  return board.filter((p) => !covers(p, socket));
}

/** Moves an Item to a new leftmost socket if it fits there; otherwise the Board stays as it was. */
export function moveTo(board: readonly Placement[], id: string, socket: number): Placement[] {
  const item = board.find((p) => p.id === id);
  if (!item) return [...board];
  const others = board.filter((p) => p.id !== id);
  if (!canPlace(others, socket, item.width)) return [...board];
  return place(others, { ...item, socket });
}

/**
 * Drops an Item at a socket. Into free sockets it simply moves; onto other Items it takes its place in the order and
 * the others shift as little as possible to make room, so a full Board can still be reordered.
 */
export function insertAt(board: readonly Placement[], id: string, socket: number): Placement[] {
  const item = board.find((p) => p.id === id);
  if (!item) return [...board];
  const others = board.filter((p) => p.id !== id);
  if (canPlace(others, socket, item.width)) return place(others, { ...item, socket });

  const index = others.filter((p) => p.socket + p.width / 2 <= socket).length;
  const order = [...others.slice(0, index), { ...item, socket }, ...others.slice(index)];
  // Keep each Item at or right of where it wants to be, then pull back from the right edge if that overflowed.
  let cursor = 0;
  const laid = order.map((p) => {
    const at = Math.max(p.socket, cursor);
    cursor = at + p.width;
    return { ...p, socket: at };
  });
  let limit = BOARD_SOCKETS;
  for (let i = laid.length - 1; i >= 0; i--) {
    const p = laid[i] as Placement;
    p.socket = Math.min(p.socket, limit - p.width);
    limit = p.socket;
  }
  if (limit >= 0) return laid;
  // Only reachable when the Items don't fit at all; pack them from the left in the new order.
  cursor = 0;
  return order.map((p) => {
    const at = cursor;
    cursor += p.width;
    return { ...p, socket: at };
  });
}

/** Swaps an Item with the Item touching it on that side; the Board stays as it was when there is none. */
export function swapWithNeighbour(board: readonly Placement[], id: string, side: 'left' | 'right'): Placement[] {
  const item = board.find((p) => p.id === id);
  if (!item) return [...board];
  const neighbour =
    side === 'right'
      ? board.find((p) => p.socket === item.socket + item.width)
      : board.find((p) => p.socket + p.width === item.socket);
  if (!neighbour) return [...board];
  const start = Math.min(item.socket, neighbour.socket);
  const [first, second] = side === 'right' ? [neighbour, item] : [item, neighbour];
  const moved = new Map([
    [first.id, start],
    [second.id, start + first.width],
  ]);
  return board.map((p) => ({ ...p, socket: moved.get(p.id) ?? p.socket })).sort((a, b) => a.socket - b.socket);
}
