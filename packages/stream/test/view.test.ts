// The streaming viewer in Chromium (internal spec, lede-lang/meta): the frame and its policy, what a `<script>` in the stream
// becomes, the Worker layout engine (none for a text-only page, one for any number of flow diagrams, the main thread where a
// Worker cannot start), the order of units when drawings resolve out of order, `reset()`, `end()`, and the two things the
// stream bench measures with: a `layout-shift` observer on the frame window and the host's next animation frame.
// `browserTest` skips without a Chromium, and fails instead when CI or LEDE_REQUIRE_CHROME is set.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { LedeStream, parse, type Diagnostic } from '@lede-lang/core';
import { render } from '@lede-lang/html';
import { resolveChrome } from '../../../bench/src/shot.ts';
import { browserTest } from '../../render-html/test/chrome.ts';
import { LedeStreamView, POLICY } from '../src/index.ts';
import { openHost, startHost, type Host, type HostWindow } from './host.ts';

const root = new URL('../../../', import.meta.url);
const TEXT = ['@title Notes', '', 'First paragraph of the page.', '', '## Section', '', '- one', '- two', '', 'Last words.', ''].join('\n');
const FLOW = [
  '# Pipeline',
  '',
  'Before the first.',
  '',
  'diagram f',
  'f: a -> b',
  'f: b -> c',
  '',
  'Between the two.',
  '',
  'diagram g',
  'g: x -> y',
  '',
  'After the second.',
  '',
].join('\n');

let host: Host | undefined;
before(async () => {
  if (resolveChrome() || process.env.CI || process.env.LEDE_REQUIRE_CHROME) host = await startHost();
});
after(async () => host?.close());

/** The host window, typed. A function passed to `page.evaluate` runs in the page, where host.ts defines the same name. */
const w = (): HostWindow => window as unknown as HostWindow;

// ---- no browser ------------------------------------------------------------------------------------------------------------------

test('the module imports without a DOM, and a stream never calls snapshot()', async () => {
  const proto = LedeStream.prototype as unknown as Record<string, unknown>;
  const real = proto.snapshot;
  let calls = 0;
  proto.snapshot = () => {
    calls++;
    throw new Error('snapshot() re-parses the page');
  };
  try {
    // The least a frame needs: an element that is never loaded, so the operations wait and nothing touches a document.
    const frame = { setAttribute() {}, removeAttribute() {}, addEventListener() {}, style: {}, title: '', srcdoc: '' };
    const container = { ownerDocument: { createElement: () => frame }, append() {} };
    const blocks: string[] = [];
    const view = new LedeStreamView(container as unknown as HTMLElement, { onBlock: (b) => blocks.push(b.type) });
    const src = readFileSync(new URL('examples/kitchen-sink.lede', root), 'utf8');
    for (let i = 0; i < src.length; i += 7) view.write(src.slice(i, i + 7));
    const end = await view.end();
    assert.equal(calls, 0);
    assert.equal(end.equal, true);
    assert.ok(blocks.includes('diagram') && blocks.includes('chart'));
    assert.match(frame.srcdoc, /<main class="doc" aria-busy="true"><\/main>/);
  } finally {
    proto.snapshot = real;
  }
});

// ---- the frame --------------------------------------------------------------------------------------------------------------------

browserTest('the frame is sandboxed without scripts, carries the page policy, and is busy only while streaming', async (browser) => {
  const { ctx, page } = await openHost(browser, host!);
  try {
    const r = await page.evaluate(async (src) => {
      const view = new (w().S.LedeStreamView)(document.getElementById('c')!, { title: 'Draft' });
      const f = view.frame;
      await view.ready;
      const doc = f.contentDocument!;
      const main = doc.querySelector('main')!;
      const during = { frame: f.getAttribute('aria-busy'), main: main.getAttribute('aria-busy') };
      view.write(src);
      // Before anything is awaited: the units are in the frame's document when write() returns.
      const written = main.textContent ?? '';
      const tags = [...main.children].map((e) => e.tagName.toLowerCase());
      await view.end();
      return {
        sandbox: f.getAttribute('sandbox'),
        title: f.title,
        srcdoc: f.hasAttribute('srcdoc'),
        policy: doc.querySelector('meta[http-equiv="Content-Security-Policy"]')?.getAttribute('content'),
        exported: w().S.POLICY,
        during,
        written,
        tags,
        after: { frame: f.getAttribute('aria-busy'), main: main.getAttribute('aria-busy') },
        live: doc.querySelectorAll('[aria-live]').length + document.querySelectorAll('[aria-live]').length,
        scripts: doc.querySelectorAll('script').length,
        styled: (doc.querySelector('style')?.textContent ?? '').length > 1000,
      };
    }, TEXT);
    assert.equal(r.sandbox, 'allow-same-origin allow-popups allow-popups-to-escape-sandbox');
    assert.equal(r.title, 'Draft');
    assert.equal(r.srcdoc, true);
    assert.equal(r.policy, "default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; base-uri 'none'; form-action 'none'");
    assert.equal(r.exported, POLICY);
    assert.deepEqual(r.during, { frame: 'true', main: 'true' });
    for (const text of ['Notes', 'First paragraph of the page.', 'Section', 'two', 'Last words.'])
      assert.ok(r.written.includes(text), `${text} is on the page when write() returns`);
    assert.deepEqual(r.tags, ['header', 'p', 'h2', 'ul', 'p']);
    assert.deepEqual(r.after, { frame: null, main: null });
    assert.equal(r.live, 0);
    assert.equal(r.scripts, 0);
    assert.equal(r.styled, true);
  } finally {
    await ctx.close();
  }
});

browserTest('a <script> in the stream is text as prose and absent as raw html, and nothing runs', async (browser) => {
  const { ctx, page, dialogs } = await openHost(browser, host!);
  try {
    const src = [
      '# Scripts',
      '',
      '<script>alert(1)</script> as prose.',
      '',
      '```=html',
      '<p id="kept">kept</p><script>alert(2)</script><img src="x" onerror="alert(3)">',
      '```',
      '',
    ].join('\n');
    const r = await page.evaluate(async (s) => {
      const { view } = await w().play(s, 5);
      const doc = view.frame.contentDocument!;
      await new Promise((done) => setTimeout(done, 100));
      return {
        scripts: doc.querySelectorAll('script').length,
        handlers: doc.querySelectorAll('[onerror]').length,
        kept: doc.getElementById('kept')?.textContent,
        text: doc.querySelector('main')!.textContent,
      };
    }, src);
    assert.equal(r.scripts, 0);
    assert.equal(r.handlers, 0);
    assert.equal(r.kept, 'kept');
    assert.ok(r.text?.includes('<script>alert(1)</script> as prose.'));
    assert.deepEqual(dialogs, []);
  } finally {
    await ctx.close();
  }
});

// ---- the layout engine ------------------------------------------------------------------------------------------------------------

browserTest('a text-only page starts no Worker and fetches no chunk; flow diagrams share one Worker', async (browser) => {
  const { ctx, page, requests } = await openHost(browser, host!);
  const m = host!.manifest;
  const elkFiles = new Set([m.elk!.file, m.elkApi!.file, m.worker!.file]);
  const asked = () => requests.map((u) => u.slice(u.lastIndexOf('/') + 1)).filter((f) => elkFiles.has(f));
  try {
    const text = await page.evaluate(async (s) => {
      const { view, end } = await w().play(s, 7);
      view.frame.remove();
      return { workers: w().workers.length, equal: end.equal };
    }, TEXT);
    assert.deepEqual(text, { workers: 0, equal: true });
    assert.deepEqual(asked(), [], 'no layout file was requested');

    const flow = await page.evaluate(async (s) => {
      const drawn = (d: Document) => [...d.querySelectorAll('figure.dg-fig')].filter((f) => f.querySelector('svg')).length;
      const first = await w().play(s, 7);
      const second = await w().play(s, 64);
      const doc = first.view.frame.contentDocument!;
      return {
        workers: w().workers,
        drawn: drawn(doc) + drawn(second.view.frame.contentDocument!),
        pending: doc.querySelectorAll('.pending').length,
        tags: [...doc.querySelector('main')!.children].map((e) => e.tagName.toLowerCase()),
      };
    }, FLOW);
    assert.equal(flow.workers.length, 1, 'one Worker for four diagrams in two views');
    assert.ok(flow.workers[0].endsWith(`/b/${m.worker!.file}`), 'the worker is served next to the bundle');
    assert.equal(flow.drawn, 4);
    assert.equal(flow.pending, 0);
    assert.deepEqual(flow.tags, ['header', 'p', 'figure', 'p', 'figure', 'p']);
    assert.deepEqual(asked().toSorted(), [m.elkApi!.file, m.worker!.file].toSorted(), 'the main-thread engine was not fetched');
  } finally {
    await ctx.close();
  }
});

browserTest('drawings land in source order when their layouts resolve out of order', async (browser) => {
  const { ctx, page } = await openHost(browser, host!);
  try {
    const r = await page.evaluate(async (s) => {
      // The first layout reaches the Worker late, so the second resolves before it.
      let layouts = 0;
      w().delay = (message) => (message.cmd === 'layout' && layouts++ === 0 ? 900 : 0);
      const view = new (w().S.LedeStreamView)(document.getElementById('c')!);
      await view.ready;
      view.write(s);
      const doc = view.frame.contentDocument!;
      const figures = () => [...doc.querySelectorAll('figure.dg-fig')].map((f) => (f.classList.contains('pending') ? 'slot' : 'drawn'));
      // `register` and the second layout have been answered; the first has not been sent yet.
      for (let i = 0; w().replies.length < 2 && i < 500; i++) await new Promise((done) => setTimeout(done, 20));
      await new Promise((done) => setTimeout(done, 50));
      const early = figures();
      await view.end();
      return {
        early,
        late: figures(),
        tags: [...doc.querySelector('main')!.children].map((e) => e.tagName.toLowerCase()),
        labels: [...doc.querySelectorAll('figure.dg-fig')].map((f) => f.textContent),
      };
    }, FLOW);
    assert.deepEqual(r.early, ['slot', 'slot'], 'the second drawing waits for the first');
    assert.deepEqual(r.late, ['drawn', 'drawn']);
    assert.deepEqual(r.tags, ['header', 'p', 'figure', 'p', 'figure', 'p']);
    assert.ok(r.labels[0]?.includes('a') && r.labels[1]?.includes('x'), 'each drawing is in its own slot');
  } finally {
    await ctx.close();
  }
});

for (const [name, init, workerUrl] of [
  [
    'a Worker that cannot be constructed',
    'window.Worker = class { constructor() { throw new DOMException("no", "SecurityError"); } };',
    undefined,
  ],
  ['a Worker script that does not load', '', '/b/missing-worker.js'],
] as const) {
  browserTest(`${name}: the layout runs on the main thread`, async (browser) => {
    const { ctx, page, requests } = await openHost(browser, host!, init);
    try {
      const drawn = await page.evaluate(
        async ({ s, url }) => {
          const { view } = await w().play(s, 64, url ? { workerUrl: url } : {});
          return [...view.frame.contentDocument!.querySelectorAll('figure.dg-fig')].filter((f) => f.querySelector('svg')).length;
        },
        { s: FLOW, url: workerUrl },
      );
      assert.equal(drawn, 2);
      assert.ok(
        requests.some((u) => u.endsWith(`/${host!.manifest.elk!.file}`)),
        'the main-thread engine was fetched',
      );
    } finally {
      await ctx.close();
    }
  });
}

// ---- end(), reset(), the callbacks ------------------------------------------------------------------------------------------------

browserTest('before any settle the frame holds the page lede build writes, whatever the chunks', async (browser) => {
  const { ctx, page } = await openHost(browser, host!);
  try {
    const src = readFileSync(new URL('examples/kitchen-sink.lede', root), 'utf8');
    const whole = await render(parse(src), { fragment: true });
    const r = await page.evaluate(
      async ({ s, expected }) => {
        const norm = (html: string) => html.replace(/>\s+</g, '><').trim();
        // Both sides are read back from a document, so the comparison is of two DOM serializations.
        const t = document.createElement('template');
        t.innerHTML = expected;
        const want = norm((t.content.firstElementChild as HTMLElement).outerHTML);
        const got: string[] = [];
        const ends = [];
        for (const chunk of [1, 7, 64]) {
          const { view, end } = await w().play(s, chunk, { settle: false });
          got.push(norm(view.frame.contentDocument!.querySelector('main')!.outerHTML));
          ends.push(end);
          view.frame.remove();
        }
        return { want, got, ends };
      },
      { s: src, expected: whole },
    );
    for (const [i, html] of r.got.entries()) assert.equal(html, r.want, `chunks of ${[1, 7, 64][i]}`);
    for (const end of r.ends) {
      assert.equal(end.equal, true);
      assert.deepEqual(
        {
          settled: end.settled,
          countMismatch: end.countMismatch,
          firstDiff: end.firstDiff,
          regroups: end.regroups,
          lateMeta: end.lateMeta,
        },
        { settled: 0, countMismatch: false, firstDiff: null, regroups: 0, lateMeta: 0 },
      );
      assert.equal(typeof end.repicks, 'number');
      assert.equal(typeof end.reseals, 'number');
      assert.ok(!('ops' in end));
    }
  } finally {
    await ctx.close();
  }
});

browserTest(
  'end() settles what the rules missed, applies late meta and reports both; diagnostics and blocks arrive as they happen',
  async (browser) => {
    const { ctx, page } = await openHost(browser, host!);
    try {
      // A late h1 is a settle case (the heading shift), `@accent` after the first block is late meta, `chart lien` is an error.
      const src = [
        '@title Release notes',
        '',
        'Opening words.',
        '',
        '## Added',
        '',
        'chart lien q',
        '',
        '@accent #0b6e4f',
        '',
        '# Appendix',
        '',
        'Closing.',
        '',
      ].join('\n');
      const whole = await render(parse(src), { fragment: true });
      const r = await page.evaluate(
        async ({ s, expected }) => {
          const norm = (html: string) => html.replace(/>\s+</g, '><').trim();
          const t = document.createElement('template');
          t.innerHTML = expected;
          const diagnostics: Diagnostic[] = [];
          const blocks: string[] = [];
          const view = new (w().S.LedeStreamView)(document.getElementById('c')!, {
            onDiagnostic: (d) => diagnostics.push(d),
            onBlock: (b) => blocks.push(b.type),
          });
          await view.ready;
          for (let i = 0; i < s.length; i += 9) view.write(s.slice(i, i + 9));
          const doc = view.frame.contentDocument!;
          const style = doc.querySelector('style')!.textContent;
          const end = await view.end();
          return {
            end,
            diagnostics,
            blocks,
            same: norm(doc.querySelector('main')!.outerHTML) === norm((t.content.firstElementChild as HTMLElement).outerHTML),
            restyled: doc.querySelector('style')!.textContent !== style,
          };
        },
        { s: src, expected: whole },
      );
      assert.equal(r.same, true, 'after the settle the frame holds the whole-page render');
      assert.ok(r.end.settled > 0);
      assert.ok(r.end.causes.includes('shift'));
      assert.equal(r.end.lateMeta, 1);
      assert.equal(r.restyled, true, 'the late @accent reached the stylesheet at end()');
      const late = r.diagnostics.find((d) => d.code === 'late-meta');
      assert.deepEqual(late && { severity: late.severity, line: late.line, detail: late.detail }, {
        severity: 'warning',
        line: 9,
        detail: { key: 'accent' },
      });
      assert.ok(r.diagnostics.some((d) => d.severity === 'error' && d.line === 7));
      assert.deepEqual(r.blocks.slice(0, 3), ['paragraph', 'heading', 'heading']);
    } finally {
      await ctx.close();
    }
  },
);

browserTest('reset() empties the frame and starts a new stream', async (browser) => {
  const { ctx, page } = await openHost(browser, host!);
  try {
    const r = await page.evaluate(
      async ({ a, b }) => {
        const view = new (w().S.LedeStreamView)(document.getElementById('c')!);
        await view.ready;
        const f = view.frame;
        const main = f.contentDocument!.querySelector('main')!;
        view.write(a);
        // The drawings of the stream that is dropped are still in flight.
        view.reset();
        const emptied = { children: main.childNodes.length, cls: main.className, busy: f.getAttribute('aria-busy') };
        view.write(b);
        await view.end();
        await new Promise((done) => setTimeout(done, 300));
        return {
          emptied,
          text: main.textContent ?? '',
          figures: main.querySelectorAll('figure').length,
          same: view.frame === f,
          busy: f.getAttribute('aria-busy'),
        };
      },
      { a: FLOW, b: TEXT },
    );
    assert.deepEqual(r.emptied, { children: 0, cls: 'doc', busy: 'true' });
    assert.ok(r.text.includes('First paragraph of the page.') && !r.text.includes('Between the two.'));
    assert.equal(r.figures, 0, 'a drawing of the dropped stream does not land in the new page');
    assert.equal(r.same, true);
    assert.equal(r.busy, null);
  } finally {
    await ctx.close();
  }
});

browserTest('the contents bar arrives, and gains a line, without moving the text in view (D97)', async (browser) => {
  const { ctx, page } = await openHost(browser, host!);
  // The code keeps the page out of the prose layout, whose arrival moves text for reasons of its own; the list keeps the sections out of cards.
  const words = 'This says enough to fill a few lines of a phone. '.repeat(12);
  const section = (n: number) => ['', `## Section number ${n}`, '', words, '', '- one', '- two', '', words];
  const lines = ['@title Long page', '', '```', 'npm test', '```', ...[1, 2, 3, 4, 5, 6].flatMap(section), ''].map((l) => `${l}\n`);
  try {
    // From the top of the page, where a browser anchors nothing, and scrolled down, where Chromium does and must not add to it.
    for (const start of [0, 200]) {
      const r = await page.evaluate(
        async ({ src, y }) => {
          const c = document.getElementById('c')!;
          c.replaceChildren();
          c.style.width = '360px';
          const view = new (w().S.LedeStreamView)(c);
          await view.ready;
          const win = view.frame.contentWindow!;
          const main = view.frame.contentDocument!.querySelector('main')!;
          const height = () => main.querySelector('.bar')?.getBoundingClientRect().height ?? 0;
          const frame = () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
          const text = () => main.querySelector('p')!.getBoundingClientRect().top;
          const bars: number[] = [];
          let moved = 0;
          for (const line of src) {
            const from = { bar: height(), top: main.querySelector('p') ? text() : null };
            view.write(line);
            await frame();
            if (from.top !== null) moved = Math.max(moved, Math.abs(text() - from.top));
            if (height() !== from.bar) bars.push(height());
            if (win.scrollY < y && bars.length === 0) {
              win.scrollTo(0, y);
              await frame();
            }
          }
          const last = text();
          await view.end();
          await frame();
          return { bars, moved: Math.max(moved, Math.abs(text() - last)), scrolled: win.scrollY };
        },
        { src: lines, y: start },
      );
      assert.ok(r.bars.length >= 2, `the bar came and grew: ${r.bars.join(', ')} px`);
      assert.ok(r.moved <= 1, `from ${start}: the text moved ${r.moved} px`);
      assert.ok(r.scrolled > start, 'the frame scrolled to make room for the bar');
    }
    // Handed over in one go, before the frame has loaded or after, the page has never been seen: it opens at its top.
    const tops = await page.evaluate(async (src) => {
      const c = document.getElementById('c')!;
      const out: number[] = [];
      for (const early of [true, false]) {
        c.replaceChildren();
        const view = new (w().S.LedeStreamView)(c);
        if (!early) await view.ready;
        view.write(src);
        await view.ready;
        await view.end();
        out.push(view.frame.contentDocument!.querySelectorAll('.bar').length, view.frame.contentWindow!.scrollY);
      }
      return out;
    }, lines.join(''));
    assert.deepEqual(tops, [1, 0, 1, 0]);
  } finally {
    await ctx.close();
  }
});

// ---- what the bench measures with -------------------------------------------------------------------------------------------------

browserTest('a layout-shift observer on the frame window fires, and the host frame after a write sees the unit', async (browser) => {
  const { ctx, page } = await openHost(browser, host!);
  try {
    const r = await page.evaluate(async (s) => {
      const view = new (w().S.LedeStreamView)(document.getElementById('c')!);
      await view.ready;
      const win = view.frame.contentWindow as unknown as { PerformanceObserver: typeof PerformanceObserver };
      const doc = view.frame.contentDocument!;
      let shifts = 0;
      new win.PerformanceObserver((list) => {
        shifts += list.getEntries().length;
      }).observe({ type: 'layout-shift', buffered: true });
      const frame = () => new Promise<number>((done) => requestAnimationFrame(done));
      const wrote = performance.now();
      view.write(s);
      const painted = await frame();
      const seen = doc.querySelector('main')!.children.length;
      await frame();
      const quiet = shifts;
      // A forced shift: a block pushed in above what is already drawn.
      const block = doc.createElement('div');
      block.style.height = '120px';
      doc.querySelector('main')!.prepend(block);
      await frame();
      await frame();
      await new Promise((done) => setTimeout(done, 100));
      return { shifts, quiet, seen, wait: painted - wrote };
    }, TEXT);
    assert.ok(r.shifts > r.quiet, 'the forced shift was reported to an observer made in the host realm');
    assert.ok(r.seen >= 4, 'the units were in the frame at the next animation frame of the host');
    assert.ok(r.wait < 250, `the next frame came ${r.wait} ms after the write`);
  } finally {
    await ctx.close();
  }
});
