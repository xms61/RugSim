import { mkdtempSync, writeFileSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { gameDataHandler } from './serveGameData.ts';

interface Answer {
  status: number;
  type: string | undefined;
  body: string;
  passed: boolean;
}

function ask(file: string, url: string): Promise<Answer> {
  return new Promise((resolve) => {
    const res = new PassThrough() as unknown as ServerResponse & PassThrough;
    const headers: Record<string, string> = {};
    let body = '';
    res.statusCode = 200;
    Object.assign(res, {
      setHeader: (name: string, value: string) => {
        headers[name.toLowerCase()] = value;
        return res;
      },
    });
    res.on('data', (chunk: Buffer) => {
      body += chunk.toString();
    });
    res.on('end', () => resolve({ status: res.statusCode, type: headers['content-type'], body, passed: false }));
    gameDataHandler(file)({ url } as IncomingMessage, res, () =>
      resolve({ status: 0, type: undefined, body: '', passed: true }),
    );
  });
}

describe('gameDataHandler', () => {
  const dir = mkdtempSync(join(tmpdir(), 'rugsim-'));
  const file = join(dir, 'game-data.json');

  it('passes every other URL on to Vite', async () => {
    expect((await ask(file, '/src/main.tsx')).passed).toBe(true);
  });

  it('answers 404 with the command to run when nothing was imported', async () => {
    const answer = await ask(join(dir, 'missing.json'), '/game-data.json');
    expect(answer).toMatchObject({ status: 404, body: 'No game data yet. Run npm run import-data, then reload.' });
  });

  it('serves the imported file as JSON, with or without a query', async () => {
    writeFileSync(file, '{"version":2}');
    expect(await ask(file, '/game-data.json?t=1')).toEqual({
      status: 200,
      type: 'application/json',
      body: '{"version":2}',
      passed: false,
    });
  });
});
