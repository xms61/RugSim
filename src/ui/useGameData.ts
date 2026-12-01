import { useEffect, useState } from 'react';
import type { GameData } from '../data/gameData.ts';

export type GameDataState =
  | { status: 'loading' }
  | { status: 'missing' }
  | { status: 'error'; message: string }
  | { status: 'ready'; data: GameData };

/** Loads the file `npm run import-data` wrote, which the dev and preview servers serve at /game-data.json. */
export function useGameData(): GameDataState {
  const [state, setState] = useState<GameDataState>({ status: 'loading' });
  useEffect(() => {
    let cancelled = false;
    fetch('/game-data.json')
      .then(async (response) => {
        if (response.status === 404) return { status: 'missing' } as const;
        if (!response.ok) throw new Error(`the server answered ${response.status} ${response.statusText}`);
        const data = (await response.json()) as GameData;
        if (data.version !== 2) {
          throw new Error(
            `the imported game data is version ${data.version ?? 'unknown'} and this app reads version 2`,
          );
        }
        return { status: 'ready', data } as const;
      })
      .catch((error: unknown) => ({ status: 'error', message: (error as Error).message }) as const)
      .then((next) => {
        if (!cancelled) setState(next);
      });
    return () => {
      cancelled = true;
    };
  }, []);
  return state;
}
