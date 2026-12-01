import { describe, expect, it } from 'vitest';
import {
  BOARD_SOCKETS,
  canPlace,
  firstFreeSocket,
  insertAt,
  moveTo,
  occupiedSockets,
  type Placement,
  place,
  removeAt,
  swapWithNeighbour,
} from './board';

const katana: Placement = { id: 'katana', socket: 0, width: 2 };
const lighter: Placement = { id: 'lighter', socket: 4, width: 1 };

describe('Board placement', () => {
  it('has ten sockets', () => {
    expect(BOARD_SOCKETS).toBe(10);
  });

  it('counts the sockets each Item covers', () => {
    expect(occupiedSockets([katana, lighter])).toBe(3);
  });

  it('allows a placement only on free sockets inside the Board', () => {
    expect(canPlace([katana], 2, 3)).toBe(true);
    expect(canPlace([katana], 1, 1)).toBe(false);
    expect(canPlace([katana], 8, 3)).toBe(false);
    expect(canPlace([katana], -1, 1)).toBe(false);
  });

  it('finds the leftmost run of free sockets wide enough', () => {
    expect(firstFreeSocket([katana, lighter], 2)).toBe(2);
    expect(firstFreeSocket([katana, lighter], 3)).toBe(5);
    expect(
      firstFreeSocket(
        [
          { id: 'wide', socket: 0, width: 3 },
          { ...lighter, socket: 3 },
        ],
        7,
      ),
    ).toBeNull();
  });

  it('places an Item and keeps the Board in socket order', () => {
    const board = place([lighter], { id: 'katana', socket: 0, width: 2 });
    expect(board.map((p) => p.id)).toEqual(['katana', 'lighter']);
  });

  it('refuses a placement that overlaps or runs off the Board, saying where', () => {
    expect(() => place([katana], { id: 'fang', socket: 1, width: 1 })).toThrow(
      'Cannot place fang at socket 1: sockets 1 to 1 are taken or off the Board',
    );
  });

  it('removes the Item covering a socket', () => {
    expect(removeAt([katana, lighter], 1).map((p) => p.id)).toEqual(['lighter']);
    expect(removeAt([katana, lighter], 3)).toEqual([katana, lighter]);
  });

  it('moves an Item to a new socket when it fits there, ignoring its own old sockets', () => {
    expect(moveTo([katana, lighter], 'katana', 1)).toEqual([{ id: 'katana', socket: 1, width: 2 }, lighter]);
    expect(moveTo([katana, lighter], 'katana', 3)).toEqual([katana, lighter]);
  });
});

describe('Reordering a Board', () => {
  // A full Board: A A B B C D D E E E
  const full: Placement[] = [
    { id: 'A', socket: 0, width: 2 },
    { id: 'B', socket: 2, width: 2 },
    { id: 'C', socket: 4, width: 1 },
    { id: 'D', socket: 5, width: 2 },
    { id: 'E', socket: 7, width: 3 },
  ];
  const layout = (board: Placement[]) => board.map((p) => `${p.id}${p.socket}`).join(' ');

  it('inserts a dragged Item where it is dropped on a full Board and shifts the others', () => {
    expect(layout(insertAt(full, 'A', 4))).toBe('B0 A2 C4 D5 E7');
    expect(layout(insertAt(full, 'A', 6))).toBe('B0 C2 D3 A5 E7');
    expect(layout(insertAt(full, 'E', 0))).toBe('E0 A3 B5 C7 D8');
  });

  it('moves a dragged Item into free sockets without touching the others', () => {
    const roomy: Placement[] = [
      { id: 'A', socket: 0, width: 2 },
      { id: 'C', socket: 4, width: 1 },
    ];
    expect(layout(insertAt(roomy, 'A', 7))).toBe('C4 A7');
  });

  it('swaps an Item with the neighbour it touches, so arrow keys can pass it', () => {
    expect(layout(swapWithNeighbour(full, 'A', 'right'))).toBe('B0 A2 C4 D5 E7');
    expect(layout(swapWithNeighbour(full, 'E', 'left'))).toBe('A0 B2 C4 E5 D8');
    expect(layout(swapWithNeighbour(full, 'A', 'left'))).toBe(layout(full));
  });
});
