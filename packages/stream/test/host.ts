// The host page of the viewer's browser checks: the stream bundle built into a temp directory and served over http, since a `file:`
// page can neither import a module nor start a Worker (internal spec, lede-lang/meta). Not a `*.test.ts`.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { bundle, type BundleManifest } from '../../../scripts/bundle-browser.ts';
import { serveStatic, type Static } from '../../../test/static.ts';
import type { Browser } from '../../render-html/test/chrome.ts';
import type { LedeStreamView, LedeStreamViewOptions, StreamEnd } from '../src/index.ts';

/** What the host page's module puts on `window`, and what `SPY` records. */
export interface HostWindow {
  S: { LedeStreamView: typeof LedeStreamView; POLICY: string };
  /** Streams `src` into a new view in `#c`, in chunks of `chunk` characters, and ends it. */
  play(src: string, chunk: number, opts?: LedeStreamViewOptions): Promise<{ view: LedeStreamView; end: StreamEnd }>;
  workers: string[];
  /** The ids of the messages each Worker answered, in order. */
  replies: number[];
  /** Milliseconds to hold a message back before it reaches the Worker. */
  delay?: (message: { cmd?: string }) => number;
}

/** Counts Workers and their replies, and lets a check delay a message, before the bundle loads. `w` is what a check's page function calls (see `w` in view.test.ts). */
const SPY = `(() => {
  window.w = () => window;
  const Real = window.Worker;
  window.workers = [];
  window.replies = [];
  window.Worker = class extends Real {
    constructor(url, options) {
      super(url, options);
      window.workers.push(String(url));
      this.addEventListener('message', (e) => window.replies.push(e.data.id));
    }
    postMessage(message, transfer) {
      const ms = window.delay ? window.delay(message) : 0;
      if (ms) setTimeout(() => super.postMessage(message, transfer), ms);
      else super.postMessage(message, transfer);
    }
  };
})();`;

const HOST = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>host</title></head>
<body><div id="c" style="width:900px;height:700px"></div>
<script type="module">
import * as S from './b/lede-stream.js';
window.play = async (src, chunk, opts) => {
  const view = new S.LedeStreamView(document.getElementById('c'), opts);
  await view.ready;
  for (let i = 0; i < src.length; i += chunk) view.write(src.slice(i, i + chunk));
  return { view, end: await view.end() };
};
window.S = S;
</script></body></html>`;

export interface Host {
  url: string;
  manifest: BundleManifest;
  close(): Promise<void>;
}

/** Builds the stream bundle and serves it with the host page at `/host.html`. */
export async function startHost(): Promise<Host> {
  const dir = mkdtempSync(join(tmpdir(), 'lede-stream-'));
  const manifest = await bundle('lede-stream', join(dir, 'b'));
  const server: Static = await serveStatic(dir, { '/host.html': HOST });
  return {
    url: server.url,
    manifest,
    close: async () => {
      await server.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

/** A tab on the host page with the bundle loaded. `init` runs before the page's own script; `requests` lists every URL asked for. */
export async function openHost(browser: Browser, host: Host, init = '') {
  const ctx = await browser.newContext({ viewport: { width: 1000, height: 800 } });
  const page = await ctx.newPage();
  const requests: string[] = [];
  const dialogs: string[] = [];
  page.on('request', (r) => requests.push(r.url()));
  page.on('dialog', (d) => {
    dialogs.push(d.message());
    void d.dismiss();
  });
  await page.addInitScript(SPY + init);
  await page.goto(`${host.url}/host.html`);
  await page.waitForFunction('window.S');
  return { ctx, page, requests, dialogs };
}
