import { createReadStream, existsSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';

/** A dev and preview server middleware that answers /game-data.json from the imported file. */
export function gameDataHandler(file: string) {
  return (req: IncomingMessage, res: ServerResponse, next: () => void): void => {
    if (req.url?.split('?')[0] !== '/game-data.json') {
      next();
      return;
    }
    if (!existsSync(file)) {
      res.statusCode = 404;
      res.end('No game data yet. Run npm run import-data, then reload.');
      return;
    }
    res.setHeader('Content-Type', 'application/json');
    createReadStream(file).pipe(res);
  };
}
