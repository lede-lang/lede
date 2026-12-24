// The stream bench (D68; internal spec, lede-lang/meta): how soon a page appears while it is being written, and how much it moves.
// Each v0.4 benchmark page (bench/gen/<tier>-r6/C/<id>.lede) is streamed into the viewer (`@lede-lang/stream`) in Chromium at a
// fixed number of tokens a second, and the same task's hand-written HTML (bench/gen/<tier>/B/<id>.html) is streamed into a
// sandboxed frame with document.write at the same rate, so each task gives a Lede row and an HTML row measured the same way
// (bench/src/stream-host.html says how). The HTML frame runs no script; pages that carry one are flagged.
//   node bench/src/stream-bench.ts [--tier haiku,sonnet,opus] [--ids 71-130] [--rate 50] [--cpu 4] [--parallel 8] [--tag v04]
//                                  [--screencast]
// Writes bench/results/stream-<tag>.json and prints the gate. `--cpu N` throttles the CPU N times and narrows the viewport to
// 360 px (the phone row; the tag gains `-phone`). `--screencast` checks the paint proxy on the first ten pages against the frames
// Chromium actually presented. Not part of `pnpm test`: the 180 pages take about half an hour on four cores at the default settings.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { parse } from '@lede-lang/core';
import { render } from '@lede-lang/html';
import { bundle } from '../../scripts/bundle-browser.ts';
import { serveStatic } from '../../test/static.ts';
import { chromium, resolveChrome } from './shot.ts';

const ROOT = join(import.meta.dirname, '..', '..');
const require = createRequire(import.meta.url);
const { getTokenizer } = require('@anthropic-ai/tokenizer') as {
  getTokenizer: () => { encode(text: string, allowed: 'all'): Uint32Array; decode(tokens: Uint32Array): Uint8Array; free(): void };
};

const args = process.argv.slice(2);
const flag = (name: string): string | undefined => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const TIERS = (flag('--tier') ?? 'haiku,sonnet,opus').split(',');
const [FROM, TO] = (flag('--ids') ?? '71-130').split('-').map(Number);
const RATE = Number(flag('--rate') ?? 50);
const CPU = Number(flag('--cpu') ?? 1);
const PARALLEL = Number(flag('--parallel') ?? 8);
const SCREENCAST = args.includes('--screencast');
const TAG = (flag('--tag') ?? 'run') + (CPU > 1 ? '-phone' : '');
const MS = 1000 / RATE;
const FRAME_MS = 16.7;
const HEAP_CAP_MB = 64;

/** The text cut at token boundaries. A token can end inside a character, so bytes are decoded as a stream. */
function tokenChunks(text: string): string[] {
  const tok = getTokenizer();
  try {
    const decoder = new TextDecoder('utf-8');
    const out: string[] = [];
    const tokens = tok.encode(text, 'all');
    for (let i = 0; i < tokens.length; i++) out.push(decoder.decode(tok.decode(tokens.subarray(i, i + 1)), { stream: true }));
    out.push(decoder.decode());
    return out;
  } finally {
    tok.free();
  }
}

interface Figures {
  firstPaintMs: number | null;
  unitPaintP50: number | null;
  unitPaintP95: number | null;
  units: number;
  /** Epoch milliseconds of each measured write, for the screencast check. */
  marks: number[];
  /** How far the stream ran behind its clock by the end. */
  lateMs: number;
  cls: number;
  shifts: number;
  longTasks: number;
  workerCount: number;
}
interface LedeFigures extends Figures {
  regroups: number;
  repicks: number;
  reseals: number;
  holdMsP95: number | null;
  proseFlips: number;
  shiftAssumed: boolean;
  lateMeta: number;
  settled: number;
  countMismatch: boolean;
  firstDiff: number | null;
  settleCauses: string[];
  reportedEqual: boolean;
  domEqualPreSettle: boolean;
  placeholderErrorPx: number | null;
}
type Row = { tier: string; id: number; tokens: number; elkLoaded: boolean; heapMb: number; screencastFirstMs?: number | null } & (
  | ({ arm: 'lede' } & LedeFigures)
  | ({ arm: 'html'; scriptInHtml: boolean } & Figures)
);

interface Job {
  tier: string;
  id: number;
}

async function main(): Promise<void> {
  const exe = resolveChrome();
  if (!exe) throw new Error('no Chromium found: set CHROME');
  const dir = join(ROOT, 'bench', 'out', 'stream');
  mkdirSync(dir, { recursive: true });
  const manifest = await bundle('lede-stream', join(dir, 'b'));
  const elkFiles = new Set([manifest.elk, manifest.elkApi, manifest.worker].flatMap((f) => (f ? [f.file] : [])));
  const server = await serveStatic(dir, { '/host.html': readFileSync(join(import.meta.dirname, 'stream-host.html'), 'utf8') });
  const browser = await chromium.launch({ executablePath: exe });

  const jobs: Job[] = TIERS.flatMap((tier) =>
    Array.from({ length: TO - FROM + 1 }, (_, i) => ({ tier, id: FROM + i })).filter((j) =>
      existsSync(join(ROOT, 'bench', 'gen', `${j.tier}-r6`, 'C', `${j.id}.lede`)),
    ),
  );
  const rows: Row[] = [];
  let taken = 0;
  let screencasts = SCREENCAST ? 10 : 0;

  /** One arm of one page in a fresh tab, so every row starts with no Worker and nothing fetched. */
  async function measure(run: 'run' | 'runHtml', chunks: string[], extra: unknown[], cast: boolean) {
    const ctx = await browser.newContext({ viewport: CPU > 1 ? { width: 360, height: 740 } : { width: 1280, height: 900 } });
    try {
      const page = await ctx.newPage();
      const asked: string[] = [];
      page.on('request', (r) => asked.push(r.url()));
      const cdp = await ctx.newCDPSession(page);
      if (CPU > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: CPU });
      await page.goto(`${server.url}/host.html`);
      await page.waitForFunction('window.ready');
      // The proxy check: the times Chromium presented a frame that differs from the one before it.
      const presented: number[] = [];
      if (cast) {
        let last = '';
        cdp.on('Page.screencastFrame', (f) => {
          if (f.data !== last) presented.push((f.metadata.timestamp ?? 0) * 1000);
          last = f.data;
          void cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId });
        });
        await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 20, everyNthFrame: 1 });
      }
      const figures = await page.evaluate(
        ([fn, c, ms, rest]) => (window as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>)[fn](c, ms, ...rest),
        [run, chunks, MS, extra] as const,
      );
      if (cast) await cdp.send('Page.stopScreencast');
      await cdp.send('Performance.enable');
      const { metrics } = await cdp.send('Performance.getMetrics');
      const f = figures as Figures;
      const first = f.marks[0];
      const shown = first === undefined ? undefined : presented.find((t) => t >= first);
      return {
        figures: f,
        heapMb: (metrics.find((m) => m.name === 'JSHeapUsedSize')?.value ?? 0) / 2 ** 20,
        elkLoaded: asked.some((u) => elkFiles.has(u.slice(u.lastIndexOf('/') + 1))),
        screencastFirstMs: cast ? (shown === undefined || first === undefined ? null : shown - first) : undefined,
      };
    } finally {
      await ctx.close();
    }
  }

  async function worker(): Promise<void> {
    for (let job = jobs[taken++]; job; job = jobs[taken++]) {
      const { tier, id } = job;
      const cast = screencasts-- > 0;
      const src = readFileSync(join(ROOT, 'bench', 'gen', `${tier}-r6`, 'C', `${id}.lede`), 'utf8');
      const chunks = tokenChunks(src);
      const whole = await render(parse(src), { fragment: true });
      const lede = await measure('run', chunks, [whole], cast);
      const base = { tier, id };
      const shot = lede.screencastFirstMs === undefined ? {} : { screencastFirstMs: lede.screencastFirstMs };
      rows.push({
        ...base,
        arm: 'lede',
        tokens: chunks.length,
        elkLoaded: lede.elkLoaded,
        heapMb: lede.heapMb,
        ...shot,
        ...(lede.figures as LedeFigures),
      });
      const file = join(ROOT, 'bench', 'gen', tier, 'B', `${String(id).padStart(2, '0')}.html`);
      if (existsSync(file)) {
        const html = readFileSync(file, 'utf8');
        const parts = tokenChunks(html);
        const b = await measure('runHtml', parts, [], false);
        const scriptInHtml = /<script\b/i.test(html);
        rows.push({ ...base, arm: 'html', tokens: parts.length, elkLoaded: b.elkLoaded, heapMb: b.heapMb, scriptInHtml, ...b.figures });
      }
      console.error(`${tier} ${id}: ${rows.length} rows`);
    }
  }

  try {
    await Promise.all(Array.from({ length: Math.min(PARALLEL, jobs.length) }, worker));
  } finally {
    await browser.close();
    await server.close();
  }
  rows.sort((a, b) => a.tier.localeCompare(b.tier) || a.id - b.id || a.arm.localeCompare(b.arm));
  const out = join(ROOT, 'bench', 'results', `stream-${TAG}.json`);
  const settings = { tiers: TIERS, ids: [FROM, TO], rate: RATE, cpu: CPU, parallel: PARALLEL, viewport: CPU > 1 ? 360 : 1280 };
  // The write times serve the screencast check above; they are most of the file's size and say nothing afterwards.
  const slim = (key: string, value: unknown) => (key === 'marks' ? undefined : value);
  writeFileSync(out, `${JSON.stringify({ settings, gate: gate(rows), rows }, slim, 1)}\n`);
  console.log(`${rows.length} rows written to ${out}\n${gateText(rows)}`);
}

type LedeRow = Extract<Row, { arm: 'lede' }>;
const name = (r: Row) => `${r.tier}/${r.id}`;

/** The acceptance gate of D68 over the Lede rows: every figure, and the pages that miss each bar. */
function gate(rows: Row[]) {
  const lede = rows.filter((r): r is LedeRow => r.arm === 'lede');
  const over = (f: (r: LedeRow) => boolean) => lede.filter(f).map(name);
  const causes: Record<string, number> = {};
  for (const r of lede) for (const c of r.settleCauses) causes[c] = (causes[c] ?? 0) + 1;
  const equal = lede.filter((r) => r.domEqualPreSettle).length;
  const casts = rows.filter((r) => typeof r.screencastFirstMs === 'number' && r.firstPaintMs !== null);
  return {
    pages: lede.length,
    firstPaintOver: over((r) => r.firstPaintMs === null || r.firstPaintMs > FRAME_MS),
    unitPaintP95Over: over((r) => r.unitPaintP95 !== null && r.unitPaintP95 > FRAME_MS),
    clsOver: over((r) => r.cls >= 0.05),
    equalPreSettle: equal,
    equalRate: lede.length ? equal / lede.length : 0,
    notEqual: over((r) => !r.domEqualPreSettle),
    reportDisagrees: over((r) => r.reportedEqual !== r.domEqualPreSettle),
    settleCauses: causes,
    regroups: lede.reduce((a, r) => a + r.regroups, 0),
    repicks: lede.reduce((a, r) => a + r.repicks, 0),
    reseals: lede.reduce((a, r) => a + r.reseals, 0),
    lateMetaPages: over((r) => r.lateMeta > 0),
    elkPages: over((r) => r.elkLoaded).length,
    longTaskPages: over((r) => r.longTasks > 0),
    heapOver: over((r) => r.heapMb > HEAP_CAP_MB),
    ranLate: over((r) => r.lateMs > 1000),
    scriptHtmlPages: rows.filter((r) => r.arm === 'html' && r.scriptInHtml).map(name),
    /** Mean of (first changed frame Chromium presented) minus (the proxy), over the screencast sample. */
    proxyMinusScreencastMs: casts.length
      ? casts.reduce((a, r) => a + ((r.firstPaintMs ?? 0) - (r.screencastFirstMs ?? 0)), 0) / casts.length
      : null,
  };
}

function gateText(rows: Row[]): string {
  const g = gate(rows);
  const mean = (xs: number[]) => (xs.length ? xs.reduce((a, x) => a + x, 0) / xs.length : Number.NaN);
  const arm = (a: Row['arm']) => {
    const rs = rows.filter((r) => r.arm === a);
    const paints = rs.flatMap((r) => (r.firstPaintMs === null ? [] : [r.firstPaintMs]));
    const p95 = rs.flatMap((r) => (r.unitPaintP95 === null ? [] : [r.unitPaintP95]));
    const cls = rs.map((r) => r.cls);
    return `${a}: ${rs.length} pages, first paint mean ${mean(paints).toFixed(1)} ms (max ${Math.max(...paints).toFixed(1)}), unit p95 mean ${mean(p95).toFixed(1)} ms, shift mean ${mean(cls).toFixed(4)} (max ${Math.max(...cls).toFixed(4)})`;
  };
  const list = (label: string, xs: string[]) => `${label}: ${xs.length}${xs.length ? ` (${xs.join(', ')})` : ''}`;
  return [
    arm('lede'),
    arm('html'),
    list(`first paint over ${FRAME_MS} ms`, g.firstPaintOver),
    list(`unit paint p95 over ${FRAME_MS} ms`, g.unitPaintP95Over),
    list('layout shift 0.05 or more', g.clsOver),
    `equal to lede build before the settle: ${g.equalPreSettle}/${g.pages} (${(g.equalRate * 100).toFixed(1)}%, bar 95%), causes ${JSON.stringify(g.settleCauses)}`,
    list('the renderer report disagrees with the DOM', g.reportDisagrees),
    `regroups ${g.regroups} (bar 0), repicks ${g.repicks}, reseals ${g.reseals}, pages with late meta ${g.lateMetaPages.length}, pages that loaded the layout engine ${g.elkPages}`,
    list('pages with a long task', g.longTaskPages),
    list(`heap over ${HEAP_CAP_MB} MB`, g.heapOver),
    list('ran more than a second behind the clock', g.ranLate),
    list('HTML pages that carry a script (run with script off)', g.scriptHtmlPages),
    g.proxyMinusScreencastMs === null ? '' : `paint proxy minus screencast, mean: ${g.proxyMinusScreencastMs.toFixed(1)} ms`,
  ]
    .filter(Boolean)
    .join('\n');
}

if (import.meta.main) await main();
