import { type DragEvent, useEffect, useRef, useState } from 'react';
import type { Card } from '../data/gameData.ts';
import { BOARD_SOCKETS, occupiedSockets } from '../engine/board.ts';
import { type Build, placementsOf, widthOf } from './build.ts';
import { ItemTile } from './ItemTile.tsx';

export const DRAG_ITEM = 'text/x-rugsim-item';
const DRAG_TILE = 'text/x-rugsim-tile';
const PITCH = 92; // socket width 88 + gap 4, as in styles.css
const PADDING = 8;

interface BoardViewProps {
  build: Build;
  cards: ReadonlyMap<string, Card>;
  selectedKey: string | null;
  onSelect: (key: string) => void;
  onMove: (key: string, socket: number) => void;
  onNudge: (key: string, side: 'left' | 'right') => void;
  onRemove: (key: string) => void;
  onDropItem: (itemId: string, socket: number) => void;
}

/** The ten-socket Board: drop Items from the browser, drag tiles to reorder, or use the arrow keys and Delete. */
export function BoardView({
  build,
  cards,
  selectedKey,
  onSelect,
  onMove,
  onNudge,
  onRemove,
  onDropItem,
}: BoardViewProps) {
  const boardRef = useRef<HTMLElement>(null);
  // A keyboard move re-sorts the tiles, which can drop focus; put it back on the moved tile.
  const refocus = useRef<string | null>(null);
  useEffect(() => {
    if (!refocus.current) return;
    boardRef.current?.querySelector<HTMLElement>(`[data-key="${refocus.current}"]`)?.focus();
    refocus.current = null;
  });
  const [target, setTarget] = useState<number | null>(null);
  const placements = placementsOf(build, cards);
  const covered = new Set(placements.flatMap((p) => Array.from({ length: p.width }, (_, i) => p.socket + i)));

  const socketAt = (clientX: number) => {
    const left = boardRef.current?.getBoundingClientRect().left ?? 0;
    return Math.max(0, Math.min(BOARD_SOCKETS - 1, Math.floor((clientX - left - PADDING) / PITCH)));
  };

  const onDragOver = (event: DragEvent) => {
    if (!event.dataTransfer.types.includes(DRAG_ITEM) && !event.dataTransfer.types.includes(DRAG_TILE)) return;
    event.preventDefault();
    setTarget(socketAt(event.clientX));
  };

  const onDrop = (event: DragEvent) => {
    event.preventDefault();
    setTarget(null);
    const socket = socketAt(event.clientX);
    const itemId = event.dataTransfer.getData(DRAG_ITEM);
    if (itemId) return onDropItem(itemId, socket);
    const [key, grabbed] = event.dataTransfer.getData(DRAG_TILE).split('|');
    if (key) onMove(key, socket - Number(grabbed ?? 0));
  };

  return (
    <div className="panel" style={{ flex: '1 1 966px' }}>
      <div className="panel-head" style={{ maxWidth: 934 }}>
        <span className="label" id="board-label">
          Board
        </span>
        <span className="caption">
          {occupiedSockets(placements)} of {BOARD_SOCKETS} sockets filled · drag to reorder, or select and use ← →
        </span>
      </div>
      <div className="board-scroll">
        <section
          ref={boardRef}
          className="board"
          aria-labelledby="board-label"
          onDragOver={onDragOver}
          onDragLeave={() => setTarget(null)}
          onDrop={onDrop}
        >
          {Array.from({ length: BOARD_SOCKETS }, (_, socket) =>
            covered.has(socket) ? null : (
              <div
                // biome-ignore lint/suspicious/noArrayIndexKey: sockets are fixed positions
                key={`socket-${socket}`}
                className={`socket${target === socket ? ' is-target' : ''}`}
                style={{ gridColumn: socket + 1, gridRow: 1 }}
              >
                {socket + 1}
              </div>
            ),
          )}
          {build.items.map((item) => {
            const card = cards.get(item.itemId);
            if (!card) return null;
            return (
              <ItemTile
                key={item.key}
                itemKey={item.key}
                card={card}
                tier={item.tier}
                socket={item.socket}
                width={widthOf(card)}
                selected={selectedKey === item.key}
                onSelect={() => onSelect(item.key)}
                onKeyDown={(event) => {
                  if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
                    refocus.current = item.key;
                    onNudge(item.key, event.key === 'ArrowLeft' ? 'left' : 'right');
                  } else if (event.key === 'Delete' || event.key === 'Backspace') onRemove(item.key);
                  else return;
                  event.preventDefault();
                }}
                onDragStart={(event) => {
                  const grabbed = Math.floor(event.nativeEvent.offsetX / PITCH);
                  event.dataTransfer.setData(DRAG_TILE, `${item.key}|${grabbed}`);
                  event.dataTransfer.effectAllowed = 'move';
                  onSelect(item.key);
                }}
              />
            );
          })}
        </section>
      </div>
    </div>
  );
}
