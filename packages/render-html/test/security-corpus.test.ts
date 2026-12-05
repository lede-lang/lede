// D49: an adversarial corpus over every place untrusted text reaches the HTML. Data lives in
// fixtures/security-corpus.json: `strings` go into every `contexts` template (one document per string), and each
// of `cases` is its own document. Every output must pass `audit`: no script or other
// active element (a `--shell` page: exactly the data block and the hashed runtime), no event-handler attribute, no javascript:/vbscript:/data: URL (data:image only on <img src>),
// no remote fetch unless allowRemote, CSS that cannot be broken out of, and the CSP meta in place.
// The static audit is the gate. When a Chromium resolves, a second pass loads every page with the CSP removed and
// JavaScript on, and fails on any dialog or any request that leaves the page (the CSP is a backstop, not the fix).
// The editor words (spec §4.19) are in the contexts and cases: their controls pass the audit by shape (internal spec,
// lede-lang/meta, Security), and a `--shell` page is driven in Chromium with all three export formats checked against the oracle.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fieldsOf, parse, parseTheme, themeHex, type ExportFormat, type QuestionBlock } from '@lede-lang/core';
import { compile, render } from '../src/index.ts';
import { serializeExport } from '../src/export.ts';
import { browserTest, type Browser } from './chrome.ts';
import { heldValues, SNAPSHOT, type Entry } from './held.ts';
import { RUNTIME_FILE, audit, contextDoc, corpus, csp, failingFor, fieldKinds, fill, markersFor, type FieldKind } from './audit.ts';

const outputs: { label: string; html: string; allowRemote: boolean; fields: FieldKind[] }[] = [];

async function build(label: string, src: string, allowRemote = false) {
  const { html, doc } = await compile(src, { allowRemote });
  outputs.push({ label, html, allowRemote, fields: fieldKinds(doc) });
  return { html, doc };
}

test('the corpus holds at least 200 distinct payloads', () => {
  const distinct = new Set([...corpus.strings, ...corpus.cases.map((c) => c.src)]);
  assert.ok(distinct.size >= 200, `${distinct.size} distinct payloads`);
  assert.equal(new Set(corpus.cases.map((c) => c.id)).size, corpus.cases.length, 'case ids are unique');
});

test('the audit catches what it claims to catch', () => {
  const page = (body: string) =>
    `<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n${csp(false)}\n<title>t</title>\n<style>a{}</style>\n</head>\n<body>${body}</body></html>`;
  assert.deepEqual(audit(page('<p>ok</p>')), []);
  for (const bad of [
    '<script>x</script>',
    '<p onclick="x">a</p>',
    '<g class="node k-x" onmouseover="alert(1)"></g>',
    '<a href="&#106;avascript:alert(1)">x</a>',
    '<a href="\u0001javascript:x">x</a>',
    '<img src="/\\xss.example/a.png">',
    '<img src="https:xss.example/a.png">',
    '<img srcset="a.png 1x, //xss.example/b.png 2x">',
    '<a href="data:text/html,x">x</a>',
    '<img src="data:image\\svg+xml,x">',
    '<img src="\u0001//xss.example/a.png">',
    '<div style="background:url(//xss.example/a.png)">x</div>',
    '<p>1 < 2</p>',
    '<svg><foreignObject></foreignObject></svg>',
    '<meta http-equiv="refresh" content="0">',
  ])
    assert.notDeepEqual(audit(page(bad)), [], bad);
  assert.notDeepEqual(audit(page('').replace(csp(false), '')), []);
  // The head tags the compiler writes pass by shape (D70, D80); a look-alike does not.
  const withHead = (tags: string) => page('').replace('<title>t</title>', `<title>t</title>\n${tags}`);
  assert.deepEqual(
    audit(
      withHead(
        [
          '<meta property="og:title" content="T &amp; &quot;U&quot;">',
          '<meta property="og:type" content="article">',
          '<meta property="og:description" content="D">',
          '<meta name="author" content="A">',
          '<meta property="article:published_time" content="2026-11-10">',
          '<meta property="og:image" content="https://x.example/a.png">',
          '<meta name="twitter:card" content="summary_large_image">',
          '<link rel="canonical" href="https://x.example/p">',
          '<meta name="lede:last-reviewed" content="2026-11-10">',
        ].join('\n'),
      ),
    ),
    [],
  );
  for (const bad of [
    '<meta property="og:image" content="//xss.example/a.png">',
    '<meta property="og:image" content="http://x.example/a.png">',
    '<meta property="og:title" content="a"><b">',
    '<meta property="og:title" content="<script>">',
    '<meta property="og:refresh" content="0">',
    '<meta name="twitter:card" content="player">',
    '<meta name="lede:Owner" content="x">',
    '<meta name="lede:a b" content="x">',
    '<meta name="refresh" content="0;url=//xss.example">',
    '<meta property="article:published_time" content="soon">',
    '<link rel="canonical" href="//xss.example/p">',
    '<link rel="canonical" href="http://x.example/p">',
    '<link rel="canonical" href="javascript:alert(1)">',
    '<link rel="canonical" href="https://x.example/p"><link rel="canonical" href="https://x.example/q">',
    '<link rel="stylesheet" href="https://x.example/a.css">',
    '<link rel="preload" href="https://x.example/a.png" as="image">',
    '<link rel="icon" href="https://x.example/a.ico">',
    '<link rel="canonical" href="https://x.example/p" onload="x">',
  ])
    assert.notDeepEqual(audit(withHead(bad)), [], bad);
  assert.notDeepEqual(audit(page('<link rel="canonical" href="https://x.example/p">')), [], 'a link in the body');
  // Question controls pass only by shape, and only as the fields the source declared.
  const ask = '<label class="q q-ask"><span class="q-t">x</span><input type="text" name="a" autocomplete="off"></label>';
  const fieldA = [{ name: 'a', kind: 'ask' }];
  assert.deepEqual(audit(page(ask), { fields: fieldA }), []);
  assert.deepEqual(audit(page(ask.replace('type="text"', 'type="TEXT"')), { fields: fieldA }), []);
  assert.notDeepEqual(audit(page(ask)), [], 'a control the source did not declare');
  assert.notDeepEqual(audit(page(ask), { fields: [{ name: 'b', kind: 'ask' }] }), [], 'a different name');
  for (const bad of [
    ask.replace('type="text"', 'type="password"'),
    ask.replace('type="text"', 'type="image" src="//xss.example/a.png"'),
    ask.replace('type="text"', 'type="submit"'),
    ask.replace('type="text"', 'type="file"'),
    ask.replace('type="text"', 'type="hidden"'),
    ask.replace('type="text" ', ''),
    ask.replace('autocomplete="off"', 'autocomplete="off" formaction="//xss.example"'),
    ask.replace('autocomplete="off"', 'autocomplete="off" onfocus="x"'),
    ask.replace('autocomplete="off"', 'autocomplete="off" list="l"'),
    ask.replace('autocomplete="off"', 'autocomplete="off" id="a"'),
    ask.replace('autocomplete="off"', ''),
    ask.replace('<label class="q q-ask">', '<label class="q q-ask" style="color:red">'),
    ask.replace('</label>', '<button type="button" class="q-copy">x</button></label>'),
    ask.replace('</label>', '<button type="submit">x</button></label>'),
    ask.replace('<label class="q q-ask">', '<form action="//xss.example"><label class="q q-ask">').replace('</label>', '</label></form>'),
    '<input type="radio" name="a" value="x" autocomplete="off">',
    '<div hidden>x</div>',
    '<figure data-x="js">x</figure>',
  ])
    assert.notDeepEqual(audit(page(bad), { fields: fieldA }), [], bad);
  assert.notDeepEqual(audit(page('').replace('a{}', ':root{--accent:red}')), []);
  for (const decl of [
    '--bg:red',
    '--surface:url(//xss.example/a.png)',
    '--c3:#fff;}body{background:url(//x)',
    '--h5:var(--bg)',
    '--info-bg:#12345',
    '--accent-line:expression(1)',
    '--tk-kw:red',
    '--tk-str:var(--bg)',
  ])
    assert.notDeepEqual(audit(page('').replace('a{}', `:root{${decl}}`)), [], decl);
  assert.notDeepEqual(audit(page('').replace('a{}', ':root{--accent:#fff;}body{background:url(//x)}')), []);
});

test('the audit admits a highlighted code block by shape and refuses anything else inside one', async () => {
  const { html } = await compile('```ts lines\nconst a = "<b>";\n```\n\n```diff\n+a\n-b\n```\n\n```text\n<i>\n```\n');
  assert.deepEqual(audit(html), []);
  for (const want of ['<pre class="code nums"', '<span class="ln">', '<span class="tk-kw">const</span>', '<span class="tk-add">'])
    assert.ok(html.includes(want), want);
  const refused: [string, string, RegExp][] = [
    ['a second class', html.replace('<span class="tk-kw">', '<span class="tk-kw sr">'), /is not a token or line span/],
    ['an unknown kind', html.replace('<span class="tk-kw">', '<span class="tk-zz">'), /is not a token or line span/],
    ['a style', html.replace('<span class="tk-kw">', '<span class="tk-kw" style="color:red">'), /is not a token or line span/],
    ['a title', html.replace('<span class="ln">', '<span class="ln" title="x">'), /is not a token or line span/],
    ['a bare span', html.replace('<span class="tk-kw">', '<span>'), /is not a token or line span/],
    ['a link', html.replace('<span class="tk-kw">const</span>', '<a href="#x">const</a>'), /<a> inside a code block/],
    ['bold', html.replace('<span class="tk-add">', '<span class="tk-add"><b>x</b>'), /<b> inside a code block/],
    ['an attribute on <code>', html.replace('<code>', '<code class="x">'), /<code> inside a code block/],
    ['another class on the block', html.replace('<pre class="code nums"', '<pre class="code nums wide"'), /<pre class="code nums wide">/],
  ];
  for (const [what, changed, re] of refused) {
    assert.notEqual(changed, html, what);
    assert.ok(
      audit(changed).some((m) => re.test(m)),
      `${what}: wanted ${re}, got ${JSON.stringify(audit(changed))}`,
    );
  }
});

/** Every editor word once, and the sentinel and hostile text the rules are about. */
const EDITOR_SRC = [
  'ask a | A',
  'param p unit=ms | P | 5 0 10 1',
  'toggle t | T',
  'toggle u needs=t | U',
  'bucket b | Now, Next',
  'b: one | Now',
  'b: two | Next',
  'template tpl | Tpl',
  '```text',
  '{a} {p}',
  '```',
  'preset ps | Ps | p=7',
  'export prompt',
  'export json',
  'export markdown',
].join('\n');

test('the audit admits the editor words by shape, in both modes, and refuses what a look-alike would add', async () => {
  const plain = await compile(EDITOR_SRC);
  const live = await compile(EDITOR_SRC, { shell: true });
  const fields = fieldKinds(plain.doc);
  assert.deepEqual(
    fields.map((f) => f.kind),
    ['ask', 'param', 'toggle', 'toggle', 'bucket', 'template'],
  );
  assert.deepEqual(audit(plain.html, { fields }), []);
  assert.deepEqual(audit(live.html, { fields, shell: true }), []);
  const html = plain.html;
  const sh = live.html;
  const has = (s: string, h: string) => assert.ok(h.includes(s), `the markup has ${s}`);
  const hasAll = [
    '<input type="range" name="p" min="0"',
    '<input type="checkbox" name="t" value="on" autocomplete="off">',
    '<label class="q q-param">',
    '<ul class="q-bk">',
    '<p class="q-cnt">',
    '<input type="radio" name="b:1" value="Next" autocomplete="off" checked>',
  ];
  for (const x of hasAll) has(x, html);
  has('<button type="button" class="q-pre" hidden>', sh);
  // Each of these is the audit's refusal for one reason, named by its message.
  const refused: [string, string, RegExp, boolean?][] = [
    ['input type=color', html.replace('type="range"', 'type="color"'), /<input type="color">/],
    [
      'type=range with no min',
      html.replace('<input type="range" name="p" min="0"', '<input type="range" name="p"'),
      /<input type="range"> min="" is not a number/,
    ],
    [
      'type=number with a handler value',
      html.replace('<input type="number" name="p" min="0"', '<input type="number" name="p" min="javascript:x"'),
      /min="javascript:x" is not a number/,
    ],
    ['type=number with no aria-label', html.replace(' aria-label="P, value"', ''), /without an aria-label/],
    [
      'a second range for one param',
      html.replace(
        '<input type="number" name="p"',
        '<input type="range" name="p" min="0" max="10" step="1" value="5" autocomplete="off"><input type="number" name="p"',
      ),
      /param p has 2 range and 1 number/,
    ],
    ['a param with no number box', html.replace(/<input type="number"[^>]*>/, ''), /param p has 1 range and 0 number/],
    [
      'a checkbox that is already invalid',
      html.replace('<input type="checkbox" name="t"', '<input type="checkbox" aria-invalid="true" name="t"'),
      /aria-invalid=…> is not an allowed control attribute/,
    ],
    [
      'aria-invalid on a label',
      html.replace('<label class="q q-param">', '<label class="q q-param" aria-invalid="true">'),
      /aria-invalid=…> is not an allowed control attribute/,
    ],
    ['a checkbox that says yes', html.replace('name="t" value="on"', 'name="t" value="yes"'), /<input type="checkbox" value="yes">/],
    ['an item radio for an item that is not there', html.replace('name="b:1"', 'name="b:7"'), /controls .* are not the declared fields/],
    ['an item radio named for no index', html.replaceAll('name="b:0"', 'name="b"'), /<input name="b">/],
    [
      'a radio outside its fieldset',
      html.replace('<fieldset class="q q-bucket">', '<div class="q q-bucket">').replace('</fieldset>', '</div>'),
      /a radio outside/,
    ],
    ['an output', html.replace('</main>', '<output>x</output></main>'), /raw <output>/],
    ['a select', html.replace('</main>', '<select><option>x</option></select></main>'), /raw <select>/],
    [
      'any button in an ordinary page',
      html.replace('</main>', '<button type="button" class="q-pre" hidden>x</button></main>'),
      /raw <button>/,
    ],
    [
      'a style on the count list',
      html.replace('<ul class="q-bk">', '<ul class="q-bk" style="color:red">'),
      /style=…> is not an allowed control attribute/,
    ],
    [
      'a handler on the count line',
      html.replace('<p class="q-cnt">', '<p class="q-cnt" onclick="x">'),
      /onclick=…> is not an allowed control attribute/,
    ],
    [
      'an id on the template figure',
      html.replace('<figure class="q q-tpl">', '<figure class="q q-tpl" id="t">'),
      /id=…> is not an allowed control attribute/,
    ],
    ['a data-x of js', html.replace('data-x="json"', 'data-x="js"'), /data-x="js"/],
    ['a shell button of another class', sh.replace('class="q-pre"', 'class="go"'), /is not a shell button/, true],
    ['a shell button with a handler', sh.replace('class="q-pre"', 'class="q-pre" onclick="x"'), /is not a shell button/, true],
    ['a preset button that is shown', sh.replace('class="q-pre" hidden', 'class="q-pre"'), /is shown before the runtime reveals it/, true],
    [
      'a preset button that submits',
      sh.replace('type="button" class="q-pre"', 'type="submit" class="q-pre"'),
      /is not a shell button/,
      true,
    ],
    ['a data block of version 1', sh.replace('{"v":2', '{"v":1'), /data block version 1/, true],
    ['a data block field with an extra key', sh.replace('{"n":"a","k":"ask"}', '{"n":"a","k":"ask","x":1}'), /data block field keys/, true],
    ['a data block with a raw <', sh.replace('{"v":2', '{"v":2,"page":"<b>"'), /raw </, true],
  ];
  for (const [what, out, re, shell] of refused) {
    assert.notEqual(out, shell ? sh : html, `${what}: the mutation changed the markup`);
    const found = audit(out, { fields, shell: !!shell });
    assert.ok(
      found.some((m) => re.test(m)),
      `${what}: wanted ${re}, got ${JSON.stringify(found)}`,
    );
  }
  assert.notDeepEqual(audit(sh, { fields }), [], 'a shell page is not an ordinary page');
});

test(`every string in every context: ${corpus.strings.length} strings × ${corpus.contexts.length} contexts`, async () => {
  const fails: string[] = [];
  for (const [i, p] of corpus.strings.entries()) {
    const where = `string ${i} ${JSON.stringify(p).slice(0, 60)}`;
    const { html, doc } = await build(where, contextDoc(p));
    for (const d of doc.diagnostics.filter((x) => x.severity === 'error'))
      fails.push(`${where}: unexpected error ${d.code} on line ${d.line}: ${d.message}`);
    for (const m of markersFor(p)) if (!html.includes(m)) fails.push(`${where}: marker ${m} missing, so its block did not render`);
    for (const c of failingFor(p)) {
      const label = `${where} in ${c.name}`;
      const { doc: bad } = await build(label, fill(c.lede, p));
      const codes = [...new Set(bad.diagnostics.filter((d) => d.severity === 'error').map((d) => d.code))];
      if (codes.length === 0 || codes.some((x) => !c.errors?.includes(x)))
        fails.push(`${label}: errors ${JSON.stringify(codes)}, expected only ${JSON.stringify(c.errors)}`);
    }
  }
  assert.deepEqual(fails, []);
});

test(`${corpus.cases.length} single-document cases`, async () => {
  const fails: string[] = [];
  for (const c of corpus.cases) {
    const where = `case ${c.id} ${JSON.stringify(c.src).slice(0, 60)}`;
    const { html, doc } = await build(where, c.src, c.allowRemote);
    const codes = (sev: string) => [...new Set(doc.diagnostics.filter((d) => d.severity === sev).map((d) => d.code))].toSorted();
    if (JSON.stringify(codes('error')) !== JSON.stringify((c.errors ?? []).toSorted()))
      fails.push(`${where}: errors ${JSON.stringify(codes('error'))}, expected ${JSON.stringify(c.errors ?? [])}`);
    for (const w of c.warnings ?? []) if (!codes('warning').includes(w)) fails.push(`${where}: expected warning ${w}`);
    // A shell case's `has` names shell output (the data block), so it is checked on the shell build only.
    for (const s of c.has ?? []) if (!c.shell && !html.includes(s)) fails.push(`${where}: output lacks ${JSON.stringify(s)}`);
    for (const s of c.hasNot ?? []) if (html.includes(s)) fails.push(`${where}: output has ${JSON.stringify(s)}`);
  }
  assert.deepEqual(fails, []);
});

// ------------------------------------------------------------------ brand tokens (D80)

test(`brand tokens: ${corpus.strings.length} strings in every value position of a tokens file reach no page`, async () => {
  const fails: string[] = [];
  const src = '# Brand\n\nBody text.\n\nkpi A | 1 | +1 | good\n';
  const mark = '#a0a0a0';
  for (const [i, p] of corpus.strings.entries()) {
    if (themeHex(p) !== null) continue;
    const where = `tokens ${i} ${JSON.stringify(p).slice(0, 60)}`;
    const file = JSON.stringify({
      accent: p,
      light: { bg: p, fg2: p, 'accent-line': p },
      dark: { 'info-bg': p, muted: mark },
      series: [p, '#2a78d6'],
      [p]: p,
    });
    const r = parseTheme(file);
    const errors = r.diagnostics.filter((d) => d.severity === 'error');
    if (errors.length !== 6 || errors.some((d) => d.code !== 'theme-value'))
      fails.push(`${where}: errors ${JSON.stringify(errors.map((d) => d.code))}, expected six theme-value`);
    for (const d of r.diagnostics.filter((x) => x.severity === 'warning'))
      if (!['theme-key', 'theme-adjusted'].includes(d.code)) fails.push(`${where}: unexpected warning ${d.code}`);
    // What is left is valid hex only: the one good value is kept, and nothing of the payload is in the theme.
    if (JSON.stringify(r.theme).includes(p) && p.length > 8) fails.push(`${where}: the payload is in the theme`);
    const { html } = await compile(src, { theme: r.theme });
    outputs.push({ label: where, html, allowRemote: false, fields: [] });
    if (html.includes(p)) fails.push(`${where}: the payload is in the page`);
    if (!html.includes(`--muted:${r.theme.dark.muted};`) || r.theme.dark.muted === '#9a9ea8')
      fails.push(`${where}: the valid value was not kept`);
  }
  assert.deepEqual(fails, []);
  // A theme of extreme but valid colours is a page like any other.
  const { theme } = parseTheme(
    '{"accent":"#fff","light":{"bg":"#000","surface":"#000"},"dark":{"bg":"#fff","surface":"#fff"},"series":["#000","#fff"]}',
  );
  const { html } = await compile(src, { theme });
  outputs.push({ label: 'tokens extreme', html, allowRemote: false, fields: [] });
});

test('every output passes the audit', () => {
  assert.ok(outputs.length >= corpus.strings.length + corpus.cases.length);
  const fails = outputs.flatMap((o) => audit(o.html, { allowRemote: o.allowRemote, fields: o.fields }).map((p) => `${o.label}: ${p}`));
  assert.deepEqual(fails, []);
});

test("fragment output is the page's <main>, so the audit of the page covers it (minus the CSP)", async () => {
  for (const src of [contextDoc(corpus.strings[0]), corpus.cases[0].src]) {
    const { html } = await compile(src);
    const main = html.slice(html.indexOf('<main'), html.indexOf('</main>') + '</main>'.length);
    assert.equal(await render(parse(src), { fragment: true }), main);
  }
});

/**
 * Load each page with JavaScript on, several tabs at a time, and return every dialog and every request that leaves
 * https://lede.test/. A <base> puts the page at that origin (setContent is about:blank, where `//host` would not
 * resolve and so would never be requested), and lazy images are made eager so one below the fold is requested too.
 */
const BASE = '<head><base href="https://lede.test/page.html">';
type Tab = Awaited<ReturnType<Browser['newPage']>>;
async function probe<T extends { label: string; html: string }>(
  browser: Browser,
  pages: T[],
  tabs = 8,
  after?: (page: Tab, item: T) => Promise<string[]>,
): Promise<string[]> {
  const found: string[] = [];
  const queue = [...pages];
  await Promise.all(
    Array.from({ length: tabs }, async () => {
      const page = await browser.newPage({ javaScriptEnabled: true });
      let cur = { label: '', html: '' };
      page.on('dialog', (d) => {
        found.push(`${cur.label}: a dialog opened (${d.message()})`);
        void d.dismiss();
      });
      await page.route('**/*', (route) => {
        const url = route.request().url();
        if (!url.startsWith('https://lede.test/') && !url.startsWith('data:')) found.push(`${cur.label}: request to ${url}`);
        return route.fulfill({ status: 404, body: '' });
      });
      for (let next = queue.shift(); next; next = queue.shift()) {
        const html = next.html.replaceAll('loading="lazy"', 'loading="eager"');
        cur = { label: next.label, html: html.includes('<head>') ? html.replace('<head>', BASE) : BASE + html };
        await page.setContent(cur.html, { waitUntil: 'load' });
        await page.evaluate(() => new Promise((r) => setTimeout(r, 0)));
        if (after) found.push(...(await after(page, next)));
      }
      await page.close();
    }),
  );
  return found;
}

browserTest(
  'in Chromium with the CSP removed, no payload runs and nothing leaves the page',
  async (browser) => {
    // Control: the probe must see a handler run and both spellings of a protocol-relative fetch.
    const control = '<p>x</p><img src="x" onerror="alert(1)"><img src="//xss.example/a.png"><img src="/\\xss.example/b.png">';
    const seen = (await probe(browser, [{ label: 'control', html: control }])).join('\n');
    for (const want of ['a dialog opened', 'request to https://xss.example/a.png', 'request to https://xss.example/b.png'])
      assert.ok(seen.includes(want), `control: ${want} not seen in\n${seen}`);
    // allowRemote pages are left out: remote images are what they allow.
    const pages = outputs.filter((o) => !o.allowRemote).map((o) => ({ label: o.label, html: o.html.replace(csp(false), '') }));
    assert.ok(pages.length > corpus.strings.length, 'the corpus pages were built (run the whole file, not this test alone)');
    assert.deepEqual(await probe(browser, pages), []);
  },
  600_000,
);

// ------------------------------------------------------------------ shell mode (D63)

const SHELL_SUFFIX = '\n\nask zz | z\n\nexport json\n\nexport markdown\n\nexport prompt';
const PAYLOAD = '<img src=x onerror=alert(1)>';
interface ShellOut {
  label: string;
  html: string;
  fields: FieldKind[];
  blocks: QuestionBlock[];
  payload: string;
  inert: string[];
}
const shellOutputs: ShellOut[] = [];

test('the shell audit catches what it claims to catch', async () => {
  const { html: base, doc } = await compile('ask a | q\nexport json', { shell: true });
  const fields = fieldKinds(doc);
  assert.deepEqual(audit(base, { shell: true, fields }), []);
  const runtime = `<script>${RUNTIME_FILE}</script>`;
  assert.ok(base.includes(runtime));
  const bads: [string, string][] = [
    ['a second script', base.replace('</body>', '<script>x</script></body>')],
    ['a runtime with one changed byte', base.replace(runtime, `<script>${RUNTIME_FILE} </script>`)],
    ['no runtime', base.replace(runtime, '')],
    ['a data block typed as script', base.replace('type="application/json"', 'type="text/javascript"')],
    ['a data block with a raw <', base.replace('{"v":2', '{"v":2,"page":"<b>"')],
    ['a data block with an extra key', base.replace('{"v":2', '{"v":2,"x":1')],
    ['a policy without the hash', base.replace(/; script-src '[^']*'/, '')],
    ['a policy naming another hash', base.replace(/script-src '[^']*'/, "script-src 'sha256-AAAA'")],
    ['a submit button', base.replace('type="button" class="q-copy"', 'type="submit" class="q-copy"')],
    ['a button of another class', base.replace('class="q-copy"', 'class="go"')],
    ['a handler on the copy button', base.replace('class="q-copy"', 'class="q-copy" onclick="x"')],
    ['a script URL', base.replace('</main>', '<a href="javascript:x">y</a></main>')],
    ['a hidden paragraph', base.replace('</main>', '<p hidden>x</p></main>')],
    ['an input with a handler', base.replace('autocomplete="off"', 'autocomplete="off" onfocus="x"')],
  ];
  for (const [what, html] of bads) assert.notDeepEqual(audit(html, { shell: true, fields }), [], what);
  assert.notDeepEqual(audit(base, { fields }), [], 'a shell page is not an ordinary page');
});

test(`shell mode: ${corpus.strings.length} strings in every context, plus the shell cases`, async () => {
  const fails: string[] = [];
  const check = (label: string, html: string, doc: Awaited<ReturnType<typeof compile>>['doc'], payload: string, inert: string[] = []) => {
    const fields = fieldKinds(doc);
    shellOutputs.push({ label, html, fields, blocks: fieldsOf(doc.blocks), payload, inert });
    for (const b of audit(html, { shell: true, fields })) fails.push(`${label}: ${b}`);
    if (!html.includes('id="lede-shell"')) fails.push(`${label}: no runtime was added`);
  };
  for (const [i, p] of corpus.strings.entries()) {
    const label = `shell string ${i} ${JSON.stringify(p).slice(0, 60)}`;
    const { html, doc } = await compile(contextDoc(p) + SHELL_SUFFIX, { shell: true });
    check(label, html, doc, p);
    for (const m of markersFor(p)) if (!html.includes(m)) fails.push(`${label}: marker ${m} missing`);
    for (const c of failingFor(p)) {
      const { html: h, doc: d } = await compile(fill(c.lede, p) + SHELL_SUFFIX, { shell: true });
      check(`${label} in ${c.name}`, h, d, p);
    }
  }
  for (const c of corpus.cases.filter((x) => x.shell)) {
    const label = `shell case ${c.id}`;
    const { html, doc } = await compile(c.src, { shell: true });
    check(label, html, doc, c.payload ?? PAYLOAD, c.inert);
    for (const s of c.has ?? []) if (!html.includes(s)) fails.push(`${label}: output lacks ${JSON.stringify(s)}`);
    for (const s of c.hasNot ?? []) if (html.includes(s)) fails.push(`${label}: output has ${JSON.stringify(s)}`);
    for (const s of c.inert ?? []) if (!html.includes(s)) fails.push(`${label}: the forged text ${JSON.stringify(s)} is not on the page`);
  }
  assert.deepEqual(fails, []);
  assert.ok(shellOutputs.length >= corpus.strings.length + 5);
});

/** The controls driven by a hostile reader, in the page: every text, number and range box takes the payload; every box and switch flips. */
const DRIVE = `((payload) => {
  const main = document.querySelector('main');
  for (const e of main.querySelectorAll('input[type=text], textarea, input[type=number], input[type=range]')) e.value = payload;
  for (const e of main.querySelectorAll('input[type=checkbox]')) e.checked = !e.checked;
  for (const g of new Set([...main.querySelectorAll('input[type=radio]')].map((r) => r.name))) {
    const rs = main.querySelectorAll('input[type=radio][name="' + g + '"]');
    rs[rs.length - 1].checked = true;
  }
  main.dispatchEvent(new Event('input', { bubbles: true }));
  for (const b of main.querySelectorAll('.q-copy')) b.click();
})`;
const PRESETS = `(() => { for (const b of document.querySelectorAll('main .q-pre')) b.click(); })()`;
const NUMBERS = `(() => {
  const main = document.querySelector('main');
  for (const e of main.querySelectorAll('input[type=number]')) e.value = e.max;
  for (const e of main.querySelectorAll('input[type=range]')) e.value = e.min;
  for (const g of new Set([...main.querySelectorAll('input[type=radio]')].map((r) => r.name)))
    main.querySelector('input[type=radio][name="' + g + '"]').checked = true;
  main.dispatchEvent(new Event('input', { bubbles: true }));
})()`;
const STATE = `(() => ({
  page: JSON.parse(document.querySelector('script#lede-shell').textContent).page,
  entries: ${SNAPSHOT},
  out: Object.fromEntries([...document.querySelectorAll('main figure[data-x]')].map((x) => [x.dataset.x, x.querySelector('code').textContent])),
  text: document.querySelector('main').textContent,
}))()`;

/** After a drive: each export equals the oracle's over what the controls hold, and every forged element still has its text. */
async function checkDriven(page: Tab, item: ShellOut, phase: string): Promise<string[]> {
  const got = await page.evaluate<{ page?: string; entries: Entry[]; out: Record<string, string>; text: string }>(STATE);
  const bad: string[] = [];
  if (Object.keys(got.out).length === 0) bad.push(`${item.label}: ${phase}: no export was written`);
  const held = heldValues(item.blocks, got.entries);
  for (const [fmt, text] of Object.entries(got.out))
    if (text !== serializeExport(fmt as ExportFormat, got.page, item.blocks, held))
      bad.push(`${item.label}: ${phase}: ${fmt} export differs from the reference serializer`);
  for (const t of item.inert)
    if (!got.text.includes(t)) bad.push(`${item.label}: ${phase}: the forged element ${JSON.stringify(t)} changed`);
  return bad;
}

browserTest(
  'shell pages in Chromium: the runtime runs under its policy; with the policy removed and every control driven, nothing runs or leaves',
  async (browser) => {
    assert.ok(shellOutputs.length > corpus.strings.length, 'the shell pages were built (run the whole file, not this test alone)');
    const policy = (h: string) => /<meta http-equiv="Content-Security-Policy"[^>]*>/.exec(h)![0];
    // With the policy in place the runtime runs: its copy bar is shown.
    const dark = await probe(browser, shellOutputs, 8, async (page, item) => {
      if (!(await page.locator('.q-bar').first().isVisible())) return [`${item.label}: the runtime did not run under its policy`];
      // The bar is shown before the listeners are wired, so typing must reach the export too.
      await page.locator('input[type=text], textarea').first().fill('Qx9');
      const shown = await page.locator('figure[data-x] code').first().textContent();
      return shown?.includes('Qx9') ? [] : [`${item.label}: typing did not reach the export under the policy`];
    });
    assert.deepEqual(dark, []);
    // With the policy removed, drive every control with the payload as the answer, click every preset, set the numbers, and compare each
    // export with the reference serializer over what the controls hold.
    const open = shellOutputs.map((o) => Object.assign({}, o, { html: o.html.replace(policy(o.html), '') }));
    const driven = await probe(browser, open, 8, async (page, item) => {
      const bad = await checkDriven(page, item, 'at load');
      await page.evaluate(`${DRIVE}(${JSON.stringify(item.payload)})`);
      bad.push(...(await checkDriven(page, item, 'payload')));
      await page.evaluate(PRESETS);
      bad.push(...(await checkDriven(page, item, 'presets')));
      await page.evaluate(NUMBERS);
      bad.push(...(await checkDriven(page, item, 'numbers')));
      return bad;
    });
    assert.deepEqual(driven, []);
  },
  600_000,
);
