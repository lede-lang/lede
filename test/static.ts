// A static file server on 127.0.0.1 for the checks that load ES modules or start a Worker in Chromium: a `file:` page can do
// neither (internal spec, lede-lang/meta). Not a `*.test.ts`. `routes` adds or overrides paths with text made by the caller.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import type { AddressInfo } from 'node:net';

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.lede': 'text/plain; charset=utf-8',
};

export interface Static {
  /** `http://127.0.0.1:PORT`, with no trailing slash. */
  url: string;
  close(): Promise<void>;
}

export async function serveStatic(dir: string, routes: Record<string, string> = {}): Promise<Static> {
  const server = createServer((req, res) => {
    const path = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname);
    const send = (status: number, body: string | Buffer, type = 'text/plain; charset=utf-8') => {
      res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store' });
      res.end(body);
    };
    if (Object.hasOwn(routes, path)) {
      send(200, routes[path], TYPES[extname(path)] ?? 'text/html; charset=utf-8');
      return;
    }
    const file = normalize(join(dir, path));
    if (!file.startsWith(dir.endsWith(sep) ? dir : dir + sep)) {
      send(403, 'outside the served directory');
      return;
    }
    readFile(file).then(
      (body) => send(200, body, TYPES[extname(file)] ?? 'application/octet-stream'),
      () => send(404, 'not found'),
    );
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}
