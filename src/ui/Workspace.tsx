import { useEffect, useMemo, useState } from 'react';
import type { Card, GameData, Tier } from '../data/gameData.ts';
import { BoardView } from './BoardView.tsx';
import { addItem, type Build, moveItem, nudgeItem, restoreBuild } from './build.ts';
import { Inspector } from './Inspector.tsx';
import { ItemBrowser } from './ItemBrowser.tsx';

const SAVED_BUILD = 'rugsim.build.v1';

function readSaved(): string | null {
  try {
    return localStorage.getItem(SAVED_BUILD);
  } catch {
    return null;
  }
}

function newKey(): string {
  return typeof crypto?.randomUUID === 'function' ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`;
}

/** Layout A: Board and Enemy on top, the Item browser and the Item or Results below. */
export function Workspace({ data }: { data: GameData }) {
  const cards = useMemo(() => new Map<string, Card>(data.items.map((card) => [card.id, card])), [data]);
  const [build, setBuild] = useState<Build>(() => restoreBuild(readSaved(), cards));
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [notice, setNotice] = useState('');

  useEffect(() => {
    try {
      localStorage.setItem(SAVED_BUILD, JSON.stringify(build));
    } catch {
      // Storage can be off (private window); the Build still works until the page closes.
    }
  }, [build]);

  const add = (itemId: string, socket?: number) => {
    try {
      const key = newKey();
      setBuild(addItem(build, cards, itemId, key, socket));
      setSelectedKey(key);
      setNotice('');
    } catch (error) {
      setNotice((error as Error).message);
    }
  };

  const move = (key: string, socket: number) => setBuild(moveItem(build, cards, key, socket));
  const nudge = (key: string, side: 'left' | 'right') => setBuild(nudgeItem(build, cards, key, side));

  const remove = (key: string) => {
    setBuild({ ...build, items: build.items.filter((item) => item.key !== key) });
    if (selectedKey === key) setSelectedKey(null);
  };

  const setTier = (key: string, tier: Tier) => {
    setBuild({ ...build, items: build.items.map((item) => (item.key === key ? { ...item, tier } : item)) });
  };

  const selected = build.items.find((item) => item.key === selectedKey);

  return (
    <main className="workspace">
      <div className="row" style={{ alignItems: 'stretch' }}>
        <BoardView
          build={build}
          cards={cards}
          selectedKey={selectedKey}
          onSelect={setSelectedKey}
          onMove={move}
          onNudge={nudge}
          onRemove={remove}
          onDropItem={(itemId, socket) => add(itemId, socket)}
        />
        <section className="panel" style={{ flex: '1 1 280px' }} aria-labelledby="enemy-heading">
          <h2 id="enemy-heading" className="h">
            Enemy
          </h2>
          <p className="caption" style={{ margin: 0 }}>
            Archetypes and Monsters arrive with the fight engine (milestones 3 to 5). What each Archetype does still
            needs deciding.
          </p>
        </section>
      </div>
      {notice && (
        <p className="notice" role="status">
          {notice}
        </p>
      )}
      <div className="row">
        <ItemBrowser items={data.items} onAdd={(itemId) => add(itemId)} />
        <div style={{ flex: '999 1 560px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 24 }}>
          <Inspector
            card={selected ? cards.get(selected.itemId) : undefined}
            item={selected}
            onTier={(tier) => selected && setTier(selected.key, tier)}
            onRemove={() => selected && remove(selected.key)}
          />
          <section className="panel" aria-labelledby="results-heading">
            <h2 id="results-heading" className="h">
              Results
            </h2>
            <p className="caption" style={{ margin: 0 }}>
              Time to kill, damage per second and the Fight chart appear here once the fight engine runs (milestone 3).
              The rules it will use are in docs/design-docs/combat-rules.md.
            </p>
          </section>
        </div>
      </div>
    </main>
  );
}
