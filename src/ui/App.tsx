import { formatSeconds } from '../engine/time';

/** Placeholder until the Workspace is built (combat simulator plan, milestone 7). */
export function App() {
  return (
    <main>
      <h1>RugSim</h1>
      <p>Katana deals 15 damage every {formatSeconds(2000)}.</p>
    </main>
  );
}
