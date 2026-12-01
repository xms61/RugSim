import { useEffect, useState } from 'react';
import { useGameData } from './useGameData.ts';
import { Workspace } from './Workspace.tsx';

type Theme = 'dark' | 'light';
const SAVED_THEME = 'rugsim.theme';

function readTheme(): Theme {
  try {
    return localStorage.getItem(SAVED_THEME) === 'light' ? 'light' : 'dark';
  } catch {
    return 'dark';
  }
}

export function App() {
  const [theme, setTheme] = useState<Theme>(readTheme);
  const gameData = useGameData();

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem(SAVED_THEME, theme);
    } catch {
      // The theme still applies; it just won't be remembered.
    }
  }, [theme]);

  return (
    <>
      <header className="top">
        <p className="brand">RugSim</p>
        <nav className="tabs" aria-label="Screens">
          <a className="tab" href="#workspace" aria-current="page">
            Workspace
          </a>
          <span className="tab" aria-disabled="true" title="The Compare view comes after the fight engine">
            Compare view
          </span>
        </nav>
        <div className="spacer" />
        <fieldset className="seg">
          <legend className="sr-only">Theme</legend>
          <button type="button" aria-pressed={theme === 'dark'} onClick={() => setTheme('dark')}>
            Dark
          </button>
          <button type="button" aria-pressed={theme === 'light'} onClick={() => setTheme('light')}>
            Light
          </button>
        </fieldset>
      </header>
      {gameData.status === 'ready' && <Workspace data={gameData.data} />}
      {gameData.status !== 'ready' && (
        <main className="workspace">
          <section className="panel" style={{ maxWidth: 640 }}>
            <h1 className="h">
              {gameData.status === 'loading'
                ? 'Loading game data'
                : gameData.status === 'missing'
                  ? 'No game data yet'
                  : 'Could not load game data'}
            </h1>
            <p style={{ margin: 0 }}>
              {gameData.status === 'loading' && 'Reading the Items, Skills and Monsters you imported.'}
              {gameData.status === 'missing' && (
                <>
                  RugSim runs on The Bazaar's data from your own install. Run <code>npm run import-data</code> in the
                  project folder, then reload this page.
                </>
              )}
              {gameData.status === 'error' &&
                `${gameData.message}. Run npm run import-data again, then reload this page.`}
            </p>
          </section>
        </main>
      )}
    </>
  );
}
