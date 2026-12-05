// D49 against the streamed page (internal spec, lede-lang/meta): every document of the security corpus, each string in every
// context and each single-document case, is streamed in chunks of 1, 7 and 64 characters through the incremental renderer with
// the settle off, and the page that results must pass the same `audit` a built page passes. Then every document goes through the
// real viewer in Chromium with the frame's policy taken out, and no dialog may open and no request may leave the page: the
// sandbox and the policy are backstops, and the markup has to be safe without them.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { pageHtml } from '@lede-lang/html';
import { drive } from '../../../bench/src/incremental-model.ts';
import { resolveChrome } from '../../../bench/src/shot.ts';
import { audit, contextDoc, corpus, failingFor, fieldKinds, fill } from '../../render-html/test/audit.ts';
import { browserTest } from '../../render-html/test/chrome.ts';
import { POLICY } from '../src/index.ts';
import { openHost, startHost, type Host, type HostWindow } from './host.ts';

/** The documents `security-corpus.test.ts` builds: one per string with every context, one per string for each context that must fail, one per case. */
const DOCS: { label: string; src: string; hasNot: string[] }[] = [
  ...corpus.strings.flatMap((p, i) => [
    { label: `string ${i}`, src: contextDoc(p), hasNot: [] },
    ...failingFor(p).map((c) => ({ label: `string ${i} in ${c.name}`, src: fill(c.lede, p), hasNot: [] })),
  ]),
  ...corpus.cases.map((c) => ({ label: `case ${c.id}`, src: c.src, hasNot: c.hasNot ?? [] })),
];

test(`${DOCS.length} corpus documents streamed at 1, 7 and 64 characters pass the audit before any settle`, async () => {
  assert.ok(DOCS.length >= corpus.strings.length + corpus.cases.length);
  const fails: string[] = [];
  for (const d of DOCS) {
    const pages = new Set<string>();
    for (const chunk of [1, 7, 64]) {
      const { model, doc } = await drive(d.src, { chunk });
      // The viewer takes no `allowRemote`: a case written for it is held to the ordinary policy here.
      const page = pageHtml(doc, doc.meta.title ?? 'Untitled', `<style>${model.css}</style>`, model.main(), '', {}, false);
      for (const p of audit(page, { fields: fieldKinds(doc) })) fails.push(`${d.label} at ${chunk}: ${p}`);
      for (const s of d.hasNot) if (page.includes(s)) fails.push(`${d.label} at ${chunk}: output has ${JSON.stringify(s)}`);
      pages.add(model.main());
    }
    if (pages.size !== 1) fails.push(`${d.label}: the chunk size changed the page`);
  }
  assert.deepEqual(fails, []);
});

let host: Host | undefined;
before(async () => {
  if (resolveChrome() || process.env.CI || process.env.LEDE_REQUIRE_CHROME) host = await startHost();
});
after(async () => host?.close());

const w = (): HostWindow => window as unknown as HostWindow;

/** Takes the policy out of the frame the viewer makes, before the bundle loads. */
const NO_POLICY = `(() => {
  const d = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, 'srcdoc');
  Object.defineProperty(HTMLIFrameElement.prototype, 'srcdoc', {
    ...d,
    set(v) { d.set.call(this, v.replace(/<meta http-equiv="Content-Security-Policy"[^>]*>/, '')); },
  });
})();`;

browserTest(
  'in Chromium, through the viewer with the frame policy removed, no payload runs and nothing leaves the page',
  async (browser) => {
    const { ctx, page, requests, dialogs } = await openHost(browser, host!, NO_POLICY);
    const off = () => requests.filter((u) => !u.startsWith(`${host!.url}/`) && !u.startsWith('data:'));
    try {
      await page.route('**/*', (route) =>
        route.request().url().startsWith(`${host!.url}/`) ? route.continue() : route.fulfill({ status: 404, body: '' }),
      );
      // Control: the policy is gone and the probe sees a fetch, so a clean run means the markup asked for nothing.
      const control = await page.evaluate(async () => {
        const { view } = await w().play('# Control\n', 64);
        const doc = view.frame.contentDocument!;
        const img = doc.createElement('img');
        img.src = 'https://xss.example/a.png';
        doc.body.append(img);
        await new Promise((done) => setTimeout(done, 200));
        const policy = doc.querySelector('meta[http-equiv]');
        view.frame.remove();
        return policy === null;
      });
      assert.equal(control, true, `the frame carries no policy in this check (the viewer's is ${POLICY})`);
      assert.deepEqual(off(), ['https://xss.example/a.png']);
      requests.length = 0;

      const done = await page.evaluate(
        async (docs) => {
          let n = 0;
          // A frame stays in the page while the next twenty documents stream, so a fetch it started is not cut short by its removal.
          const open: HTMLIFrameElement[] = [];
          for (const src of docs) {
            const { view } = await w().play(src, 64);
            // Lazy images are below the fold of the frame: make them ask now.
            for (const img of view.frame.contentDocument!.querySelectorAll('img')) img.loading = 'eager';
            open.push(view.frame);
            if (open.length > 20) open.shift()!.remove();
            n++;
          }
          await new Promise((r) => setTimeout(r, 300));
          return n;
        },
        DOCS.map((d) => d.src),
      );
      assert.equal(done, DOCS.length);
      assert.deepEqual(dialogs, []);
      assert.deepEqual(off(), []);
    } finally {
      await ctx.close();
    }
  },
  600_000,
);
