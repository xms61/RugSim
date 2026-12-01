import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import { gameDataHandler } from './tools/serveGameData.ts';

const GAME_DATA_FILE = resolve(import.meta.dirname, 'data', 'game-data.json');

/**
 * Serves the git-ignored file `npm run import-data` writes at /game-data.json, in dev and preview. The data never
 * goes into the build output (docs/design-docs/game-data-stays-local.md).
 */
function serveGameData(): Plugin {
  const handler = gameDataHandler(GAME_DATA_FILE);
  return {
    name: 'rugsim-serve-game-data',
    configureServer: (server) => {
      server.middlewares.use(handler);
    },
    configurePreviewServer: (server) => {
      server.middlewares.use(handler);
    },
  };
}

export default defineConfig({
  plugins: [react(), serveGameData()],
  test: {
    include: ['src/**/*.test.{ts,tsx}', 'tools/**/*.test.ts'],
    environment: 'node',
  },
});
